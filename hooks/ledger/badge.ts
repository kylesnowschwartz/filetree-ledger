import type { Ledger, LedgerEdit } from '../../types'
import { emptyLedger, type FileEdits, filesOf } from './model'

const TURNS_LISTED = 3

// U+2212 keeps the session's counts apart from git's ASCII `-N` on the same row.
export function countsText(added: number | null, removed: number | null): string {
  return added === null || removed === null ? '±?' : `+${added} −${removed}`
}

export function turnsText(turns: number[]): string {
  if (turns.length <= TURNS_LISTED) return turns.map(t => `T${t}`).join(',')
  return `T${turns[0]}…T${turns[turns.length - 1]}`
}

export function fileText(f: FileEdits): string {
  const known = f.edits.some(e => e.added !== null && e.removed !== null)
  const counts = [known ? countsText(f.added, f.removed) : '', f.unknown ? '±?' : ''].filter(Boolean).join(' ')
  return `${counts} ${turnsText(f.turns)}`
}

export function editText(edit: LedgerEdit): string {
  const who = edit.agentId ? `sub:${edit.agentId.slice(0, 6)}` : 'main'
  return `T${edit.turn} ${who} ${edit.tool} ${countsText(edit.added, edit.removed)}`
}

// The tree's badge per absolute file path, for the files this session changed.
export function treeBadges(ledger: Partial<Ledger> | undefined): Record<string, string> {
  return Object.fromEntries(filesOf({ ...emptyLedger(), ...ledger }).map(f => [f.file, fileText(f)]))
}
