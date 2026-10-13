import { expect, test } from 'claude-code/testing'

import { treeBadges } from '../hooks/ledger/badge'
import { addTyped, contentLines, countChange, emptyLedger, filesOf, headline, jumpTargetOf, startTurn, turnOf } from '../hooks/ledger/model'

const hunk = (lines: string[]) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, lines })
const edit = (id: string, agentId = '') => ({ id, turn: 1, agentId, tool: 'Edit', file: '/f', added: 1, removed: 0 })

test('line counts come from the diff the tool applied, not from its arguments', () => {
  expect(contentLines('')).toBe(0)
  expect(contentLines('one')).toBe(1)
  expect(contentLines('one\ntwo\n')).toBe(2)
  expect(contentLines('one\ntwo')).toBe(2)
  expect(countChange('Edit', { structuredPatch: [hunk([' ctx', '-a', '-b', '+c', ' ctx'])] })).toEqual({ added: 1, removed: 2 })
  expect(countChange('MultiEdit', { structuredPatch: [hunk(['-x', '+y']), hunk([' c', '+z', '\\ No newline at end of file'])] })).toEqual({ added: 2, removed: 1 })
  expect(countChange('Write', { type: 'create', content: 'a\nb\nc\n', structuredPatch: [] })).toEqual({ added: 3, removed: 0 })
  expect(countChange('Write', { type: 'create', content: 'a\nb\nc', structuredPatch: [] })).toEqual({ added: 3, removed: 0 })
  expect(countChange('Write', { type: 'update', content: 'n\n', originalFile: 'o\n', structuredPatch: [hunk(['-o', '+n'])] })).toEqual({ added: 1, removed: 1 })
  expect(countChange('Write', { type: 'update', content: 'same\n', originalFile: 'same\n', structuredPatch: [] })).toEqual({ added: 0, removed: 0 })
  expect(countChange('Write', { type: 'update', content: 'big', originalFile: null, structuredPatch: [] })).toBe(null)
  expect(countChange('Edit', { structuredPatch: [] })).toBe(null)
  expect(countChange('NotebookEdit', { new_source: 'x', old_source: 'y' })).toBe(null)
})

test('turns number from one, keep a headline of the prompt, and group a file by the turns that changed it', () => {
  expect(headline('\n  Fix the login bug  \nwith details')).toBe('Fix the login bug')
  expect(headline('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`)
  let l = startTurn(addTyped(startTurn(addTyped(emptyLedger(), 'first'), 'first'), 'second'), 'second')
  expect(l.turn).toBe(2)
  expect(l.headlines).toEqual(['first', 'second'])
  expect(l.typed).toEqual([])
  l = { ...l, edits: [{ ...edit('a'), turn: 1, file: '/x' }, { ...edit('b'), turn: 2, file: '/y', added: null, removed: null }, { ...edit('c'), turn: 2, file: '/x', added: 4, removed: 2 }] }
  const files = filesOf(l)
  expect(files.map(f => f.file)).toEqual(['/x', '/y'])
  expect(files[0]).toMatchObject({ added: 5, removed: 2, unknown: false, turns: [1, 2] })
  expect(treeBadges(l)).toEqual({ '/x': '+5 −2 T1,T2', '/y': '±? T2' })
  expect(treeBadges(undefined)).toEqual({})
})

test('only a turn carrying a typed prompt counts; an empty or untyped turn keeps the last count', () => {
  let l = startTurn(addTyped(emptyLedger(), '  Fix it \n'), 'Fix it')
  expect(l.turn).toBe(1)
  l = startTurn(l, '')
  l = startTurn(l, '<task-notification>done</task-notification>')
  expect(l.turn).toBe(1)
  l = startTurn(startTurn(addTyped(addTyped(l, 'folded into the running turn'), 'next'), 'next'), 'folded into the running turn')
  expect([l.turn, l.headlines[1], l.typed]).toEqual([2, 'next', []])
})

test('a subagent edit jumps to and takes the turn of the Agent call that spawned it, walking up nested agents', () => {
  const agents = { sub1: { id: 'agentCall1', agentId: '', turn: 1 }, sub2: { id: 'agentCall2', agentId: 'sub1', turn: 3 } }
  const l = { ...emptyLedger(), turn: 4, agents }
  expect([turnOf(l, ''), turnOf(l, 'sub1'), turnOf(l, 'sub2'), turnOf(l, 'unknown')]).toEqual([4, 1, 1, 4])
  expect(jumpTargetOf(edit('e-main'), agents)).toBe('e-main')
  expect(jumpTargetOf(edit('e-sub', 'sub1'), agents)).toBe('agentCall1')
  expect(jumpTargetOf(edit('e-nested', 'sub2'), agents)).toBe('agentCall1')
  expect(jumpTargetOf(edit('e-orphan', 'unknown'), agents)).toBe(undefined)
})
