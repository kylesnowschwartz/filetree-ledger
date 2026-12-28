import type { Tone, Touch } from '../../types'

// A touch leaves the trace when a newer touch comes TRACE_MS or more after it; the trace holds at
// most TRACE_LIMIT files.
export const TRACE_MS = 600_000
export const TRACE_LIMIT = 40

// The trace after tools touched files at now: each touched file moves to the end with the new
// time, and the files touched TRACE_MS or more before now leave. A read of a file that holds a
// write's tone keeps that tone.
export function withTouched(trace: Touch[], touched: Record<string, Tone>, now: number): Touch[] {
  const held = new Map(trace.map(e => [e.id, e.tone]))
  const added = Object.entries(touched).map(([id, tone]) => ({ id, tone: tone === 'purple' ? (held.get(id) ?? tone) : tone, at: now }))
  if (added.length === 0) return trace
  return [...trace.filter(e => now - e.at < TRACE_MS && !(e.id in touched)), ...added].slice(-TRACE_LIMIT)
}
