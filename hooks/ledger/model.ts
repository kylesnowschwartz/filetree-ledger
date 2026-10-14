import type { AgentCall, EditAuthor, Ledger, LedgerEdit, LineCounts } from '../../types'

const HEADLINE_CHARS = 60
const AGENT_NESTING_LIMIT = 16
const PROMPTS_AWAITING_LIMIT = 8

export type FileEdits = { file: string; edits: LedgerEdit[]; counted: LineCounts | null; uncountedEdits: number; turns: number[] }

export function emptyLedger(): Ledger {
  return { prompts: [], promptsAwaitingTurn: [], edits: [], spawnedBy: {} }
}

// An edit as stored: one kept without a jump target reads with the one its agent's latest call gives.
type StoredEdit = Omit<LedgerEdit, 'jumpTarget'> & Partial<Pick<LedgerEdit, 'jumpTarget'>>
type StoredLedger = Omit<Ledger, 'edits'> & { edits: StoredEdit[] }

// $.state outlives a reload of this code, so it can hold nothing yet or a ledger in a shape an
// older version wrote; either reads as an empty ledger.
export function ledgerFrom(stored: unknown): Ledger {
  if (!isLedger(stored)) return emptyLedger()
  const { edits } = stored
  if (edits.every(isTargeted)) return { ...stored, edits }
  return { ...stored, edits: edits.map(e => (isTargeted(e) ? e : { ...e, jumpTarget: jumpTargetOf(stored, e.id, e.author) })) }
}

function isTargeted(edit: StoredEdit): edit is LedgerEdit {
  return edit.jumpTarget !== undefined
}

function isLedger(stored: unknown): stored is StoredLedger {
  if (!stored || typeof stored !== 'object') return false
  const { prompts, promptsAwaitingTurn, edits, spawnedBy }: Partial<Record<keyof Ledger, unknown>> = stored
  return Array.isArray(prompts) && Array.isArray(promptsAwaitingTurn) && Array.isArray(edits) && Boolean(spawnedBy) && typeof spawnedBy === 'object'
}

export function authorOf(agentId: string | undefined): EditAuthor {
  return agentId ? { kind: 'subagent', agentId } : { kind: 'main' }
}

export function currentTurn(ledger: Ledger): number {
  return ledger.prompts.length
}

export function headline(text: string): string {
  const line = text.split('\n').map(l => l.trim()).find(Boolean) ?? ''
  return line.length > HEADLINE_CHARS ? `${line.slice(0, HEADLINE_CHARS - 1)}…` : line
}

export function addEdit(ledger: Ledger, edit: LedgerEdit): Ledger {
  return { ...ledger, edits: [...ledger.edits, edit] }
}

export function addSpawn(ledger: Ledger, agentId: string, call: AgentCall): Ledger {
  return { ...ledger, spawnedBy: { ...ledger.spawnedBy, [agentId]: call } }
}

// A prompt the person typed, waiting for the turn that carries it. One typed mid-turn may be
// folded into the running turn instead and never start one, so the oldest give way.
export function addPromptAwaitingTurn(ledger: Ledger, text: string): Ledger {
  return { ...ledger, promptsAwaitingTurn: [...ledger.promptsAwaitingTurn, text.trim()].slice(-PROMPTS_AWAITING_LIMIT) }
}

// turn.start carries no origin, so a turn counts only when its text is a prompt the person typed;
// the turns /ledger, a background task's notification or a continuation start do not.
export function startTurn(ledger: Ledger, text: string): Ledger {
  const at = text.trim() ? ledger.promptsAwaitingTurn.indexOf(text.trim()) : -1
  if (at < 0) return ledger
  return { ...ledger, prompts: [...ledger.prompts, headline(text)], promptsAwaitingTurn: ledger.promptsAwaitingTurn.slice(at + 1) }
}

export function headlineOf(ledger: Ledger, turn: number): string {
  return ledger.prompts[turn - 1] ?? ''
}

// The Agent call the main loop made that a subagent descends from, through nested agents.
export function rootCallOf(agentId: string, spawnedBy: Record<string, AgentCall>): AgentCall | undefined {
  let call: AgentCall | undefined
  let parentId: string | undefined = agentId
  for (let depth = 0; parentId && depth < AGENT_NESTING_LIMIT; depth++) {
    call = spawnedBy[parentId]
    if (!call) return undefined
    parentId = call.spawnedIn
  }
  return parentId ? undefined : call
}

// A subagent's own tool rows are not drawn in the main transcript, so its edit lands on the main
// loop's call that started it. Read as the edit is recorded, so a later SendMessage that wakes the
// agent again leaves the edit on the call it came from.
export function jumpTargetOf(ledger: Pick<Ledger, 'spawnedBy'>, id: string, author: EditAuthor): string | null {
  return author.kind === 'main' ? id : (rootCallOf(author.agentId, ledger.spawnedBy)?.id ?? null)
}

// A background subagent's edit can land turns after its spawn; it belongs to the turn that spawned it.
export function turnForAuthor(ledger: Ledger, author: EditAuthor): number {
  const spawn = author.kind === 'subagent' ? rootCallOf(author.agentId, ledger.spawnedBy) : undefined
  return spawn?.turn ?? currentTurn(ledger)
}

// The file changed last leads, so in a long session the current work holds the low hotkeys.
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
      counted: sumOf(edits.flatMap(e => (e.lines ? [e.lines] : []))),
      uncountedEdits: edits.filter(e => !e.lines).length,
      turns: [...new Set(edits.map(e => e.turn))].sort((a, b) => a - b),
    }))
}

// Null when there is nothing to add up, so a file none of whose edits were counted shows no total.
function sumOf(counts: LineCounts[]): LineCounts | null {
  if (counts.length === 0) return null
  return { added: counts.reduce((n, c) => n + c.added, 0), removed: counts.reduce((n, c) => n + c.removed, 0) }
}
