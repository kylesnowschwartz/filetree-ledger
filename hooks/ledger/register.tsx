import { type AgentSpawnInput, type CommandSpec, type EngineInterface, type On, type ToolCallInput, type ToolCallResult, update } from 'claude-code'

import type { EditAuthor, Ledger } from '../../types'
import { countChange } from '../edits/diff'
import { editedFile, editResultOf, isStaged } from '../edits/result'
import { posix } from '../paths/posix'
import { treeBadges } from './badge'
import { addEdit, addPromptAwaitingTurn, addSpawn, authorOf, emptyLedger, ledgerFrom, startTurn, turnForAuthor } from './model'
import { ledgerView } from './view'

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
// An edit tool does not change the session's directory, so reading it after the call is reading
// it at the call.
async function noteCall($: EngineInterface, e: ToolCallInput, call: ToolCallResult): Promise<void> {
  if (call.deny || call.isError || !e.tool_use_id) return
  const cwd = posix(await $.session.cwd())
  await recordEdit($, e.tool_use_id, authorOf(e.agentId), e, call.result, cwd)
}

// Recorded once the subagent started, before any of its edits: a foreground Agent call answers
// only after its subagent finished.
async function recordSpawn($: EngineInterface, e: AgentSpawnInput, agentId: string): Promise<void> {
  const author = authorOf(e.parentAgentId)
  const spawnedIn = author.kind === 'subagent' ? { spawnedIn: author.agentId } : {}
  await changeLedger($, l => addSpawn(l, agentId, { id: e.tool_use_id, ...spawnedIn, turn: turnForAuthor(l, author) }))
}

async function recordEdit($: EngineInterface, id: string, author: EditAuthor, e: ToolCallInput, result: unknown, cwd: string): Promise<void> {
  const edit = editResultOf(String(e.tool), result)
  if (!edit || isStaged(edit)) return
  const file = editedFile(edit, cwd)
  if (!file) return
  const lines = countChange(edit)
  await changeLedger($, l => addEdit(l, { id, turn: turnForAuthor(l, author), author, tool: edit.tool, file, lines }))
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

// The engine scrolls the transcript only for a person's press, so this runs from onPress alone.
function jump($: EngineInterface, target: string | undefined): Promise<void> {
  if (!target) {
    $.ui.toast('This edit has no row in the main transcript to jump to')
    return Promise.resolve()
  }
  return $.ui.scroll({ to: { requestId: target }, block: 'center' }).then(
    r => {
      if (r.deny) $.ui.toast(`Could not jump to the edit: ${r.deny}`)
    },
    err => $.ui.toast(`Could not jump to the edit: ${reasonOf(err)}`),
  )
}

export function registerLedger(on: On): void {
  on('turn.start', async ($, e, next) => {
    // Awaited so an edit early in the turn already reads the new turn number.
    await changeLedger($, l => startTurn(l, e.text))
    return next(e)
  })

  on('prompt.submit', { origin: { kind: /^(composer|bridge)$/ } }, async ($, e, next) => {
    await changeLedger($, l => addPromptAwaitingTurn(l, e.text))
    return next(e)
  })

  on('tool.call', { tool: /^(Edit|Write|MultiEdit|NotebookEdit)$/ }, async ($, e, next) => {
    const call = await next(e)
    void noteCall($, e, call).catch(err => $.ui.toast(`The session ledger could not record ${String(e.tool)}: ${reasonOf(err)}`))
    return call
  })

  // Awaited so the subagent's first edit already finds its spawn. A remote agent has no local
  // loop, so no edit names its id and it needs no record.
  on('agent.spawn', async ($, e, next) => {
    const spawn = await next(e)
    const agentId = spawn.deny === undefined ? spawn.agentId : undefined
    if (agentId && e.tool_use_id) {
      await recordSpawn($, e, agentId).catch(err => $.ui.toast(`The session ledger could not record a subagent: ${reasonOf(err)}`))
    }
    return spawn
  })

  // A cleared or resumed conversation no longer draws the rows the old edits point at.
  on('classic.SessionStart', { source: ['clear', 'resume'] }, async ($, e, next) => {
    const result = await next(e)
    void changeLedger($, () => emptyLedger()).catch(err => $.ui.toast(`The session ledger could not clear: ${reasonOf(err)}`))
    return result
  })

  on('command.run', { command: LEDGER_COMMAND.name }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE, focus: true })
    return { text: 'Session edits opened; press a row or its key to jump to the edit.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const view = ledgerView(await readLedger($), posix(await $.session.cwd()))
    return (
      <Box flexDirection="column">
        <Text dimColor>{view.summary}</Text>
        {view.files.map(file => (
          <Box key={file.key} flexDirection="column" marginTop={1}>
            <Box flexDirection="row">
              <Box flexShrink={1}>
                <Text bold wrap="truncate-start">
                  {file.label}
                </Text>
              </Box>
              <Box flexGrow={1} />
              <Text dimColor>{` ${file.totals}`}</Text>
            </Box>
            {file.edits.map(row => (
              <Button key={row.key} plain {...(row.hotkey ? { hotkey: row.hotkey } : {})} onPress={() => void jump($, row.jumpTarget)}>
                {row.text}
                {row.headline ? <Text dimColor>{` ${row.headline}`}</Text> : null}
              </Button>
            ))}
          </Box>
        ))}
      </Box>
    )
  })
}
