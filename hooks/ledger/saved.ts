import type { Ledger } from '../../types'
import { emptyLedger, ledgerFrom } from './model'

// A session's ledger is saved under its session id: a resume or a continue keeps the id and
// finds it; a new session, a fork or a /clear gets a new id and finds nothing.
const SAVED_KEY_PREFIX = 'ledger:'
export const KEEP_SAVED_FOR_MS = 14 * 24 * 60 * 60 * 1000

export type SavedLedger = { savedAt: number; ledger: Ledger }

export function savedKeyOf(sessionId: string): string {
  return `${SAVED_KEY_PREFIX}${sessionId}`
}

export function savedLedgerOf(ledger: Ledger, now: number): SavedLedger {
  return { savedAt: now, ledger }
}

// Nothing saved, a value in a shape an older build wrote, or a malformed one reads as an empty ledger.
export function savedLedgerFrom(stored: unknown): Ledger {
  if (!stored || typeof stored !== 'object' || !('ledger' in stored)) return emptyLedger()
  return ledgerFrom(stored.ledger)
}

// A ledger without edits shows nothing, and saving it would overwrite the session's saved ledger
// before that one is restored.
export function isWorthSaving(ledger: Ledger): boolean {
  return ledger.edits.length > 0
}

// The ledger a session starts from: the one its state already holds when that has edits, as after
// a reload of this code; else the saved one when that has edits; else the state's own.
export function restoredLedger(held: unknown, saved: unknown): Ledger {
  const current = ledgerFrom(held)
  if (isWorthSaving(current)) return current
  const restored = savedLedgerFrom(saved)
  return isWorthSaving(restored) ? restored : current
}

export function isSavedKey(key: string): boolean {
  return key.startsWith(SAVED_KEY_PREFIX)
}

// The saved ledgers to delete: every one but the session's own saved more than KEEP_SAVED_FOR_MS
// before now, or carrying no save time.
export function staleSavedKeys(saved: readonly (readonly [string, unknown])[], now: number, ownKey: string): string[] {
  const isFresh = (value: unknown) => {
    const savedAt = savedAtOf(value)
    return savedAt !== undefined && now - savedAt <= KEEP_SAVED_FOR_MS
  }
  return saved.filter(([key, value]) => isSavedKey(key) && key !== ownKey && !isFresh(value)).map(([key]) => key)
}

function savedAtOf(value: unknown): number | undefined {
  const savedAt = value && typeof value === 'object' && 'savedAt' in value ? value.savedAt : undefined
  return typeof savedAt === 'number' ? savedAt : undefined
}
