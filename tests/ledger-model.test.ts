import { expect, test } from 'claude-code/testing'

import { editText, fileText, treeBadges, turnsText } from '../hooks/ledger/badge'
import { contentLines, countChange } from '../hooks/ledger/diff'
import { addPromptAwaitingTurn, currentTurn, emptyLedger, filesOf, headline, jumpTargetOf, ledgerFrom, rootCallOf, startTurn, turnForAuthor } from '../hooks/ledger/model'
import { editedFile, editResultOf } from '../hooks/ledger/result'
import type { AgentCall, EditAuthor, Ledger, LedgerEdit } from '../types'

const hunk = (lines: string[]) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, lines })
const MAIN: EditAuthor = { kind: 'main' }
const sub = (agentId: string): EditAuthor => ({ kind: 'subagent', agentId })
const edit = (id: string, author: EditAuthor = MAIN): LedgerEdit => ({ id, turn: 1, author, tool: 'Edit', file: '/f', lines: { added: 1, removed: 0 } })
// The person types a prompt and the turn that carries it starts.
const typedTurn = (ledger: Ledger, text: string) => startTurn(addPromptAwaitingTurn(ledger, text), text)

test('line counts come from the diff the tool applied, not from its arguments', () => {
  expect(contentLines('')).toBe(0)
  expect(contentLines('one')).toBe(1)
  expect(contentLines('one\ntwo\n')).toBe(2)
  expect(contentLines('one\ntwo')).toBe(2)
  expect(countChange({ tool: 'Edit', result: { structuredPatch: [hunk([' ctx', '-a', '-b', '+c', ' ctx'])] } })).toEqual({ added: 1, removed: 2 })
  expect(countChange({ tool: 'MultiEdit', result: { structuredPatch: [hunk(['-x', '+y']), hunk([' c', '+z', '\\ No newline at end of file'])] } })).toEqual({ added: 2, removed: 1 })
  expect(countChange({ tool: 'Write', result: { type: 'create', content: 'a\nb\nc\n', structuredPatch: [] } })).toEqual({ added: 3, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'create', content: 'a\nb\nc', structuredPatch: [] } })).toEqual({ added: 3, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'n\n', originalFile: 'o\n', structuredPatch: [hunk(['-o', '+n'])] } })).toEqual({ added: 1, removed: 1 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'same\n', originalFile: 'same\n', structuredPatch: [] } })).toEqual({ added: 0, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'big', originalFile: null, structuredPatch: [] } })).toBe(null)
  expect(countChange({ tool: 'Edit', result: { structuredPatch: [] } })).toBe(null)
  expect(countChange({ tool: 'NotebookEdit', result: { new_source: 'x', old_source: 'y' } })).toBe(null)
})

test('an edit names its file by the path in the result, a relative one under the session directory, and a result without one names none', () => {
  const cwd = '/home/k/proj'
  const edited = editResultOf('Edit', { filePath: '/home/k/other/b.ts', structuredPatch: [] })
  expect(edited && editedFile(edited, cwd)).toBe('/home/k/other/b.ts')
  const relative = editResultOf('Write', { type: 'create', filePath: 'notes/rel.txt', content: 'x' })
  expect(relative && editedFile(relative, cwd)).toBe('/home/k/proj/notes/rel.txt')
  const notebook = editResultOf('NotebookEdit', { notebook_path: 'n.ipynb' })
  expect(notebook && editedFile(notebook, cwd)).toBe('/home/k/proj/n.ipynb')
  const unnamed = editResultOf('Write', { type: 'create', content: 'x' })
  expect(unnamed && editedFile(unnamed, cwd)).toBeUndefined()
  expect(editResultOf('Bash', {})).toBeUndefined()
})

test('a headline is the first non-blank line of the prompt, trimmed and cut to 60 characters', () => {
  expect(headline('\n  Fix the login bug  \nwith details')).toBe('Fix the login bug')
  expect(headline('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`)
})

test('turns number from one, keep a headline of each prompt, and clear the prompts they carried', () => {
  const l = typedTurn(typedTurn(emptyLedger(), 'first'), 'second')
  expect(currentTurn(l)).toBe(2)
  expect(l.prompts).toEqual(['first', 'second'])
  expect(l.promptsAwaitingTurn).toEqual([])
})

const twoTurnsOfEdits = (): Ledger => ({
  ...typedTurn(typedTurn(emptyLedger(), 'first'), 'second'),
  edits: [{ ...edit('a'), turn: 1, file: '/x' }, { ...edit('b'), turn: 2, file: '/y', lines: null }, { ...edit('c'), turn: 2, file: '/x', lines: { added: 4, removed: 2 } }],
})

test('files group their edits, the file changed last leads, and each lists the turns that changed it', () => {
  const files = filesOf(twoTurnsOfEdits())
  expect(files.map(f => f.file)).toEqual(['/x', '/y'])
  expect(files[0]).toMatchObject({ counted: { added: 5, removed: 2 }, uncountedEdits: 0, turns: [1, 2] })
})

test('a tree badge shows the line counts and turns of each file, and no ledger gives no badges', () => {
  expect(treeBadges(twoTurnsOfEdits())).toEqual({ '/x': '+5 −2 T1,T2', '/y': '±? T2' })
  expect(treeBadges(ledgerFrom(undefined))).toEqual({})
})

test('a file with counted and uncounted edits shows the counted lines and a ±? for the rest', () => {
  const l: Ledger = { ...emptyLedger(), edits: [{ ...edit('a'), file: '/x', lines: { added: 2, removed: 1 } }, { ...edit('b'), file: '/x', lines: null }] }
  const [file] = filesOf(l)
  expect(file && fileText(file)).toBe('+2 −1 ±? T1')
})

test('up to three turns are listed one by one, more show as the first to the last', () => {
  expect(turnsText([1, 2, 3])).toBe('T1,T2,T3')
  expect(turnsText([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe('T1…T9')
  expect(turnsText([2, 5, 7, 9])).toBe('T2…T9')
})

test('an edit row says its turn, who made it, the tool and its line counts', () => {
  expect(editText({ ...edit('a'), turn: 3 })).toBe('T3 main Edit +1 −0')
  expect(editText({ ...edit('b', sub('a1b2c3d4e5f6')), turn: 2, tool: 'Write', lines: null })).toBe('T2 sub:a1b2c3 Write ±?')
})

test('only a turn carrying a typed prompt counts; an empty or untyped turn keeps the last count', () => {
  let l = startTurn(addPromptAwaitingTurn(emptyLedger(), '  Fix it \n'), 'Fix it')
  expect(currentTurn(l)).toBe(1)
  l = startTurn(l, '')
  l = startTurn(l, '<task-notification>done</task-notification>')
  expect(currentTurn(l)).toBe(1)
  l = startTurn(startTurn(addPromptAwaitingTurn(addPromptAwaitingTurn(l, 'folded into the running turn'), 'next'), 'next'), 'folded into the running turn')
  expect([currentTurn(l), l.prompts[1], l.promptsAwaitingTurn]).toEqual([2, 'next', []])
})

test('a subagent edit jumps to and takes the turn of the Agent call that spawned it, walking up nested agents', () => {
  const spawnedBy = { sub1: { id: 'agentCall1', turn: 1 }, sub2: { id: 'agentCall2', spawnedIn: 'sub1', turn: 3 } }
  const l = { ...emptyLedger(), prompts: ['p1', 'p2', 'p3', 'p4'], spawnedBy }
  expect([turnForAuthor(l, MAIN), turnForAuthor(l, sub('sub1')), turnForAuthor(l, sub('sub2')), turnForAuthor(l, sub('unknown'))]).toEqual([4, 1, 1, 4])
  expect(jumpTargetOf(edit('e-main'), spawnedBy)).toBe('e-main')
  expect(jumpTargetOf(edit('e-sub', sub('sub1')), spawnedBy)).toBe('agentCall1')
  expect(jumpTargetOf(edit('e-nested', sub('sub2')), spawnedBy)).toBe('agentCall1')
  expect(jumpTargetOf(edit('e-orphan', sub('unknown')), spawnedBy)).toBe(undefined)
})

// sub1 is spawned by the main loop; each later one by the one before it.
function nestedAgents(depth: number): Record<string, AgentCall> {
  const spawnedBy: Record<string, AgentCall> = { sub1: { id: 'agentCall1', turn: 1 } }
  for (let n = 2; n <= depth; n++) spawnedBy[`sub${n}`] = { id: `agentCall${n}`, spawnedIn: `sub${n - 1}`, turn: n }
  return spawnedBy
}

test('a subagent nested 16 deep still finds the Agent call the main loop made', () => {
  expect(rootCallOf('sub16', nestedAgents(16))?.id).toBe('agentCall1')
})

test('a subagent nested deeper than 16, or in a loop of agents, finds no Agent call', () => {
  expect(rootCallOf('sub17', nestedAgents(17))).toBeUndefined()
  expect(rootCallOf('a', { a: { id: 'callA', spawnedIn: 'b', turn: 1 }, b: { id: 'callB', spawnedIn: 'a', turn: 1 } })).toBeUndefined()
})

test('a stored ledger in the shape an older version wrote reads as empty', () => {
  const older = { turn: 2, headlines: ['a', 'b'], typed: [], edits: [{ id: 'e', turn: 1, agentId: '', tool: 'Edit', file: '/x', added: 1, removed: 0 }], agents: {} }
  expect(ledgerFrom(older)).toEqual(emptyLedger())
  expect(ledgerFrom('not a ledger')).toEqual(emptyLedger())
  const current = typedTurn(emptyLedger(), 'first')
  expect(ledgerFrom(current)).toEqual(current)
})
