import { type CommandSpec, type EngineInterface, type On, type ToolCallInput, type ToolCallResult, update } from 'claude-code'

import type { AgentCall, Ledger, LedgerEdit } from '../../types'
import { inside, posix, relative } from '../tree'
import { editText, fileText, treeBadges } from './badge'
import { addAgent, addEdit, addTyped, countChange, emptyLedger, filesOf, headlineOf, hotkeyAt, jumpTargetOf, ledgerFrom, startTurn, turnOf } from './model'

const LEDGER = { plugin: 'filetree', key: 'ledger' } as const
const PANE = 'filetree-ledger'
const TITLE = 'Session edits'

// Commands register in session.start, which allows one unmatched hook per module: the tree's
// hook registers this one.
export const LEDGER_COMMAND: CommandSpec = {
  name: 'ledger',
  description: 'List the files this session changed, by turn; a row jumps to the edit',
  immediate: true,
}

async function readLedger($: EngineInterface): Promise<Ledger> {
  return ledgerFrom((await $.state.get(LEDGER)).value)
}

async function changeLedger($: EngineInterface, fn: (l: Ledger) => Ledger): Promise<void> {
  await update($, LEDGER, cur => fn(ledgerFrom(cur)))
}

// The tree's badge text for each file this session changed, by absolute path, from the value
// the tree read under the ledger's state key.
export function badgesFor(stored: unknown): Record<string, string> {
  return treeBadges(ledgerFrom(stored))
}

// Bookkeeping runs after the call answered and never holds or changes it: the ledger observes.
async function noteCall($: EngineInterface, e: ToolCallInput, call: ToolCallResult): Promise<void> {
  if (call.deny || call.isError || !e.tool_use_id) return
  const out = call.result && typeof call.result === 'object' ? (call.result as Record<string, unknown>) : {}
  const tool = String(e.tool)
  const id = e.tool_use_id
  const loop = e.agentId ?? ''
  if (tool === 'Agent') {
    const agentId = out.agentId
    if (typeof agentId === 'string' && agentId) await changeLedger($, l => addAgent(l, agentId, { id, agentId: loop, turn: turnOf(l, loop) }))
    return
  }
  // A staged edit waits for the machine owner's review and leaves the file unchanged.
  if (out.staged === true) return
  // The result's path is absolute where the argument may be relative, and the tree's ids are absolute.
  const args = e as unknown as Record<string, unknown>
  const path = [out.filePath, out.notebook_path, args.file_path, args.notebook_path].find((p): p is string => typeof p === 'string' && p !== '')
  if (!path) return
  const counts = countChange(tool, out)
  await changeLedger($, l =>
    addEdit(l, { id, turn: turnOf(l, loop), agentId: loop, tool, file: posix(path), added: counts?.added ?? null, removed: counts?.removed ?? null }),
  )
}

// The engine scrolls the transcript only for a person's press, so this runs from onPress alone.
function jump($: EngineInterface, edit: LedgerEdit, agents: Record<string, AgentCall>): Promise<void> {
  const target = jumpTargetOf(edit, agents)
  if (!target) {
    $.ui.toast('This edit has no row in the main transcript to jump to')
    return Promise.resolve()
  }
  return $.ui.scroll({ to: { requestId: target }, block: 'center' }).then(
    r => {
      if (r.deny) $.ui.toast(`Could not jump to the edit: ${r.deny}`)
    },
    err => $.ui.toast(`Could not jump to the edit: ${err instanceof Error ? err.message : String(err)}`),
  )
}

export function registerLedger(on: On): void {
  on('turn.start', async ($, e, next) => {
    // Awaited so an edit early in the turn already reads the new turn number.
    await changeLedger($, l => startTurn(l, e.text))
    return next(e)
  })

  on('prompt.submit', { origin: { kind: /^(composer|bridge)$/ } }, async ($, e, next) => {
    await changeLedger($, l => addTyped(l, e.text))
    return next(e)
  })

  on('tool.call', { tool: /^(Edit|Write|MultiEdit|NotebookEdit|Agent)$/ }, async ($, e, next) => {
    const call = await next(e)
    void noteCall($, e, call).catch(err => $.ui.toast(`The session ledger could not record ${String(e.tool)}: ${err instanceof Error ? err.message : String(err)}`))
    return call
  })

  // A cleared or resumed conversation no longer draws the rows the old edits point at.
  on('classic.SessionStart', { source: ['clear', 'resume'] }, async ($, e, next) => {
    const result = await next(e)
    void changeLedger($, () => emptyLedger()).catch(err => $.ui.toast(`The session ledger could not clear: ${err instanceof Error ? err.message : String(err)}`))
    return result
  })

  on('command.run', { command: LEDGER_COMMAND.name }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE, focus: true })
    return { text: 'Session edits opened; press a row or its key to jump to the edit.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const ledger = await readLedger($)
    const cwd = posix(await $.session.cwd())
    const files = filesOf(ledger)
    if (files.length === 0) return <Text dimColor>No files changed in this session yet.</Text>
    let index = 0
    return (
      <Box flexDirection="column">
        <Text dimColor>{`${ledger.edits.length} edits in ${files.length} files · turn ${ledger.turn}`}</Text>
        {files.map(f => (
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row">
              <Box flexShrink={1}>
                <Text bold wrap="truncate-start">
                  {f.file !== cwd && inside(cwd, f.file) ? relative(cwd, f.file) : f.file}
                </Text>
              </Box>
              <Box flexGrow={1} />
              <Text dimColor>{` ${fileText(f)}`}</Text>
            </Box>
            {f.edits.map(edit => {
              const hotkey = hotkeyAt(index++)
              const prompt = headlineOf(ledger, edit.turn)
              return (
                <Button key={`edit:${edit.id}`} plain {...(hotkey ? { hotkey } : {})} onPress={() => void jump($, edit, ledger.agents)}>
                  {editText(edit)}
                  {prompt ? <Text dimColor>{` ${prompt}`}</Text> : null}
                </Button>
              )
            })}
          </Box>
        ))}
      </Box>
    )
  })
}
