import { expect, test } from 'claude-code/testing'

import { addPromptAwaitingTurn, emptyLedger, startTurn } from '../hooks/ledger/model'
import { ledgerView } from '../hooks/ledger/view'
import type { Ledger, LedgerEdit } from '../types'

const CWD = '/home/k/proj'
const edit = (id: string, file: string, more: Partial<LedgerEdit> = {}): LedgerEdit => ({ id, turn: 1, author: { kind: 'main' }, tool: 'Edit', file, lines: { added: 1, removed: 0 }, ...more })
const typedTurn = (ledger: Ledger, text: string) => startTurn(addPromptAwaitingTurn(ledger, text), text)

test('an empty ledger draws only the line saying nothing changed', () => {
  expect(ledgerView(emptyLedger(), CWD)).toEqual({ summary: 'No files changed in this session yet.', files: [] })
})

test('the summary counts edits and files and names the turn', () => {
  const l: Ledger = { ...typedTurn(typedTurn(emptyLedger(), 'first'), 'second'), edits: [edit('a', `${CWD}/x`), edit('b', `${CWD}/y`), edit('c', `${CWD}/x`)] }
  expect(ledgerView(l, CWD).summary).toBe('3 edits in 2 files · turn 2')
})

test('a file inside the cwd is labelled relative to it; the cwd itself and files outside keep their absolute path', () => {
  const l: Ledger = { ...emptyLedger(), edits: [edit('a', '/elsewhere/z'), edit('b', CWD), edit('c', `${CWD}/src/a.ts`)] }
  expect(ledgerView(l, CWD).files.map(f => f.label)).toEqual(['src/a.ts', CWD, '/elsewhere/z'])
})

test('a file shows its totals and an edit row its text, prompt headline and jump target', () => {
  const l: Ledger = {
    ...typedTurn(emptyLedger(), 'Fix the bug'),
    edits: [edit('e-main', `${CWD}/x`, { lines: { added: 2, removed: 1 } }), edit('e-sub', `${CWD}/x`, { author: { kind: 'subagent', agentId: 'sub1a2b3c4' }, lines: null })],
    spawnedBy: { sub1a2b3c4: { id: 'agentCall1', turn: 1 } },
  }
  const [file] = ledgerView(l, CWD).files
  expect(file).toMatchObject({ key: `file:${CWD}/x`, totals: '+2 −1 ±? T1' })
  expect(file?.edits).toEqual([
    { key: 'edit:e-main', text: 'T1 main Edit +2 −1', headline: 'Fix the bug', hotkey: '1', jumpTarget: 'e-main' },
    { key: 'edit:e-sub', text: 'T1 sub:sub1a2 Edit ±?', headline: 'Fix the bug', hotkey: '2', jumpTarget: 'agentCall1' },
  ])
})

test('an edit from an unknown subagent has no jump target, and a turn with no prompt has no headline', () => {
  const [file] = ledgerView({ ...emptyLedger(), edits: [edit('e', `${CWD}/x`, { author: { kind: 'subagent', agentId: 'never-spawned' } })] }, CWD).files
  expect(file?.edits[0]).toMatchObject({ headline: '', jumpTarget: undefined })
})

test('hotkeys run on across files in the order drawn and stop after the 35th row', () => {
  const edits = [...Array.from({ length: 30 }, (_, n) => edit(`x${n}`, `${CWD}/x`)), ...Array.from({ length: 7 }, (_, n) => edit(`y${n}`, `${CWD}/y`))]
  const hotkeys = ledgerView({ ...emptyLedger(), edits }, CWD).files.map(f => f.edits.map(r => r.hotkey ?? '-').join(''))
  expect(hotkeys).toEqual(['1234567', '89abcdefghijklmnopqrstuvwxyz--'])
})
