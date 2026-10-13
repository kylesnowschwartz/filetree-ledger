import type { AgentCall, Ledger, LedgerEdit } from '../../types'

const HOTKEYS = '123456789abcdefghijklmnopqrstuvwxyz'
const HEADLINE_CHARS = 60
const AGENT_NESTING_LIMIT = 16

export type LineCounts = { added: number; removed: number }
export type FileEdits = { file: string; edits: LedgerEdit[]; added: number; removed: number; unknown: boolean; turns: number[] }
type Hunk = { lines?: unknown }

export function emptyLedger(): Ledger {
  return { turn: 0, headlines: [], edits: [], agents: {} }
}

// Lines a file holds: a final newline ends the last line rather than starting another.
export function contentLines(text: string): number {
  if (!text) return 0
  const lines = text.split('\n').length
  return text.endsWith('\n') ? lines - 1 : lines
}

export function patchCounts(hunks: readonly Hunk[]): LineCounts {
  let added = 0
  let removed = 0
  for (const hunk of hunks) {
    for (const line of Array.isArray(hunk.lines) ? hunk.lines : []) {
      if (typeof line !== 'string') continue
      if (line.startsWith('+')) added += 1
      else if (line.startsWith('-')) removed += 1
    }
  }
  return { added, removed }
}

// Counts come from the diff the tool applied, never from its arguments: an old_string carries
// context lines the model quoted, so it overstates what changed. Null when the result has no diff.
export function countChange(tool: string, result: unknown): LineCounts | null {
  const out = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
  if (tool === 'Write' && out.type === 'create' && typeof out.content === 'string') return { added: contentLines(out.content), removed: 0 }
  const hunks = Array.isArray(out.structuredPatch) ? (out.structuredPatch as Hunk[]) : null
  if (hunks?.length) return patchCounts(hunks)
  // A Write whose diff is empty either changed nothing or timed out diffing; only the first is known.
  if (tool === 'Write' && hunks && typeof out.originalFile === 'string' && out.originalFile === out.content) return { added: 0, removed: 0 }
  return null
}

export function headline(text: string): string {
  const line = text.split('\n').map(l => l.trim()).find(Boolean) ?? ''
  return line.length > HEADLINE_CHARS ? `${line.slice(0, HEADLINE_CHARS - 1)}…` : line
}

export function addEdit(ledger: Ledger, edit: LedgerEdit): Ledger {
  return { ...ledger, edits: [...ledger.edits, edit] }
}

export function addAgent(ledger: Ledger, agentId: string, call: AgentCall): Ledger {
  return { ...ledger, agents: { ...ledger.agents, [agentId]: call } }
}

export function startTurn(ledger: Ledger, text: string): Ledger {
  const turn = ledger.turn + 1
  const headlines = [...ledger.headlines]
  headlines[turn - 1] = headline(text)
  return { ...ledger, turn, headlines }
}

export function headlineOf(ledger: Ledger, turn: number): string {
  return ledger.headlines[turn - 1] ?? ''
}

// A subagent's own tool rows are not drawn in the main transcript, so its edit lands on the
// Agent call that spawned it; a nested subagent walks up to the call the main loop made.
export function jumpTargetOf(edit: LedgerEdit, agents: Record<string, AgentCall>): string | undefined {
  let target = edit.id
  let loop = edit.agentId
  for (let depth = 0; loop && depth < AGENT_NESTING_LIMIT; depth++) {
    const call = agents[loop]
    if (!call) return undefined
    target = call.id
    loop = call.agentId
  }
  return loop ? undefined : target
}

// Files with the latest change first; each file's edits stay in the order they happened.
export function filesOf(ledger: Ledger): FileEdits[] {
  const byFile = new Map<string, { edits: LedgerEdit[]; lastAt: number }>()
  ledger.edits.forEach((edit, at) => {
    const group = byFile.get(edit.file) ?? { edits: [], lastAt: at }
    group.edits.push(edit)
    group.lastAt = at
    byFile.set(edit.file, group)
  })
  return [...byFile.entries()]
    .sort(([, a], [, b]) => b.lastAt - a.lastAt)
    .map(([file, { edits }]) => ({
      file,
      edits,
      added: edits.reduce((n, e) => n + (e.added ?? 0), 0),
      removed: edits.reduce((n, e) => n + (e.removed ?? 0), 0),
      unknown: edits.some(e => e.added === null || e.removed === null),
      turns: [...new Set(edits.map(e => e.turn))].sort((a, b) => a - b),
    }))
}

export function hotkeyAt(index: number): string | undefined {
  return HOTKEYS[index]
}
