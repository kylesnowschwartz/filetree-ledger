import type { Tone, Touch } from '../../types'

// How long a touched file stays in the trace, and the most files the trace holds.
export const TRACE_MS = 600_000
export const TRACE_LIMIT = 40

export function unexpired(trace: Touch[], now: number): Touch[] {
  return trace.filter(e => now - e.at < TRACE_MS)
}

// The trace after tools touched files at now: each touched file moves to the end with the new
// time. A read of a file that holds a write's tone keeps that tone.
export function withTouched(trace: Touch[], touched: Record<string, Tone>, now: number): Touch[] {
  const held = new Map(trace.map(e => [e.id, e.tone]))
  const added = Object.entries(touched).map(([id, tone]) => ({ id, tone: tone === 'purple' ? (held.get(id) ?? tone) : tone, at: now }))
  return [...unexpired(trace, now).filter(e => !(e.id in touched)), ...added].slice(-TRACE_LIMIT)
}
