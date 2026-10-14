import { expect, test } from 'claude-code/testing'

import { emptyLedger } from '../hooks/ledger/model'
import { KEEP_SAVED_FOR_MS, restoredLedger, savedKeyOf, savedLedgerFrom, savedLedgerOf, staleSavedKeys } from '../hooks/ledger/saved'
import type { Ledger } from '../types'

const NOW = 1_800_000_000_000
const withEdit = (id: string): Ledger => ({ ...emptyLedger(), edits: [{ id, turn: 0, author: { kind: 'main' }, tool: 'Edit', file: '/f', lines: null, jumpTarget: id }] })

test('a saved ledger reads back as the ledger it holds; anything else reads as empty', () => {
  expect(savedLedgerFrom(savedLedgerOf(withEdit('a'), NOW))).toEqual(withEdit('a'))
  for (const stored of [undefined, null, 'x', 3, withEdit('a'), { savedAt: NOW }, { savedAt: NOW, ledger: { edits: [] } }]) expect(savedLedgerFrom(stored)).toEqual(emptyLedger())
})

test('the state keeps a ledger that already has edits, and otherwise takes a saved one that has', () => {
  const saved = savedLedgerOf(withEdit('saved'), NOW)
  expect(restoredLedger(withEdit('held'), saved)).toEqual(withEdit('held'))
  expect(restoredLedger(undefined, saved)).toEqual(withEdit('saved'))
  const turnsOnly = { ...emptyLedger(), prompts: ['ask'] }
  expect(restoredLedger(turnsOnly, savedLedgerOf(emptyLedger(), NOW))).toEqual(turnsOnly)
  expect(restoredLedger(turnsOnly, 'garbage')).toEqual(turnsOnly)
})

test('saved ledgers past 14 days or without a save time are stale; the session\'s own and other keys never are', () => {
  const at = (savedAt: number) => ({ savedAt, ledger: emptyLedger() })
  const own = savedKeyOf('own')
  const saved: [string, unknown][] = [
    [own, at(0)],
    [savedKeyOf('edge'), at(NOW - KEEP_SAVED_FOR_MS)],
    [savedKeyOf('past'), at(NOW - KEEP_SAVED_FOR_MS - 1)],
    [savedKeyOf('undated'), { ledger: emptyLedger() }],
    [savedKeyOf('text-date'), { savedAt: String(NOW), ledger: emptyLedger() }],
    ['settings', at(0)],
  ]
  expect(staleSavedKeys(saved, NOW, own)).toEqual(['ledger:past', 'ledger:undated', 'ledger:text-date'])
})
