import type { Ledger, LedgerEdit, LineCounts } from '../../types'
import { type FileEdits, filesOf } from './model'

const TURNS_LISTED = 3
const AGENT_ID_CHARS = 6
const UNCOUNTED = '±?'

// U+2212 keeps the session's counts apart from git's ASCII `-N` on the same row.
export function countsText(lines: LineCounts | null): string {
  return lines ? `+${lines.added} −${lines.removed}` : UNCOUNTED
}

export function turnsText(turns: number[]): string {
  if (turns.length <= TURNS_LISTED) return turns.map(t => `T${t}`).join(',')
  return `T${turns[0]}…T${turns[turns.length - 1]}`
}

// The counted lines, then a mark when some edits could not be counted.
function totalsText(f: FileEdits): string {
  if (!f.counted) return UNCOUNTED
  return f.uncountedEdits > 0 ? `${countsText(f.counted)} ${UNCOUNTED}` : countsText(f.counted)
}

export function fileText(f: FileEdits): string {
  return `${totalsText(f)} ${turnsText(f.turns)}`
}

export function editText(edit: LedgerEdit): string {
  const who = edit.author.kind === 'main' ? 'main' : `sub:${edit.author.agentId.slice(0, AGENT_ID_CHARS)}`
  return `T${edit.turn} ${who} ${edit.tool} ${countsText(edit.lines)}`
}

// Keyed by absolute file path, as the tree's node ids are.
export function treeBadges(ledger: Ledger): Record<string, string> {
  return Object.fromEntries(filesOf(ledger).map(f => [f.file, fileText(f)]))
}
