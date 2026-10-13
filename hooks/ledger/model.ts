import type { AgentCall, Ledger, LedgerEdit } from '../../types'

const HEADLINE_CHARS = 60
const AGENT_NESTING_LIMIT = 16
const TYPED_WAITING_LIMIT = 8

export type FileEdits = { file: string; edits: LedgerEdit[]; added: number; removed: number; unknown: boolean; turns: number[] }

export function emptyLedger(): Ledger {
  return { turn: 0, headlines: [], typed: [], edits: [], agents: {} }
}

// What the state store holds is whatever an earlier load of this code wrote, or nothing yet.
export function ledgerFrom(stored: unknown): Ledger {
  return stored && typeof stored === 'object' ? { ...emptyLedger(), ...(stored as Partial<Ledger>) } : emptyLedger()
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

// A prompt the person typed, waiting for the turn that carries it. One typed mid-turn may be
// folded into the running turn instead and never start one, so the oldest give way.
export function addTyped(ledger: Ledger, text: string): Ledger {
  return { ...ledger, typed: [...ledger.typed, text.trim()].slice(-TYPED_WAITING_LIMIT) }
}

// turn.start carries no origin, so a turn counts only when its text is a prompt the person typed;
// the turns /ledger, a background task's notification or a continuation start do not.
export function startTurn(ledger: Ledger, text: string): Ledger {
  const at = text.trim() ? ledger.typed.indexOf(text.trim()) : -1
  if (at < 0) return ledger
  const turn = ledger.turn + 1
  const headlines = [...ledger.headlines]
  headlines[turn - 1] = headline(text)
  return { ...ledger, turn, headlines, typed: ledger.typed.slice(at + 1) }
}

export function headlineOf(ledger: Ledger, turn: number): string {
  return ledger.headlines[turn - 1] ?? ''
}

// The Agent call the main loop made that a subagent descends from, through nested agents.
export function rootCallOf(agentId: string, agents: Record<string, AgentCall>): AgentCall | undefined {
  let call: AgentCall | undefined
  let loop = agentId
  for (let depth = 0; loop && depth < AGENT_NESTING_LIMIT; depth++) {
    call = agents[loop]
    if (!call) return undefined
    loop = call.agentId
  }
  return loop ? undefined : call
}

// A subagent's own tool rows are not drawn in the main transcript, so its edit lands on the
// Agent call that spawned it.
export function jumpTargetOf(edit: LedgerEdit, agents: Record<string, AgentCall>): string | undefined {
  return edit.agentId ? rootCallOf(edit.agentId, agents)?.id : edit.id
}

// A background subagent's edit can land turns after its spawn; it belongs to the turn that spawned it.
export function turnOf(ledger: Ledger, agentId: string): number {
  return (agentId ? rootCallOf(agentId, ledger.agents)?.turn : undefined) ?? ledger.turn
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
      added: edits.reduce((n, e) => n + (e.added ?? 0), 0),
      removed: edits.reduce((n, e) => n + (e.removed ?? 0), 0),
      unknown: edits.some(e => e.added === null || e.removed === null),
      turns: [...new Set(edits.map(e => e.turn))].sort((a, b) => a - b),
    }))
}
