import type { Timer } from 'claude-code'

import type { FileTree, Tone, Touch } from '../../types'
import type { Io } from '../io'
import { ancestorsOf } from '../paths/posix'
import { BRANCH_ROW } from '../tree/model'
import { TRACE_MS, unexpired, withTouched } from './trace'

// A flashed row shimmers for SHIMMER_MS, then holds its tone steady; the whole flash clears
// HOLD_MS after the latest flash's shimmer ends.
const SHIMMER_MS = 3000
const HOLD_MS = 12_000

// The open folders a flash that opened folders keeps open: the root, lit folders, and folders
// above a lit row, a traced file, the cursor row or the selected file.
function keptOpen(cur: FileTree, lit: string[], trace: Touch[]): Set<string> {
  const kept = new Set([cur.root, ...lit])
  for (const id of [...lit, ...trace.map(e => e.id), cur.cursor, cur.selected]) if (id && id !== BRANCH_ROW) for (const a of ancestorsOf(id, cur.root)) kept.add(a)
  return kept
}

// keepTop says how the scroll position follows when the flash opens folders; keepWindow says
// where the scroll position goes when the flash clears. While followsClaude is true, a flash that
// opens a folder closes the other open folders it does not keep. Each flashed file joins the
// trace in the flash's own state update, and a timer drops a file from the trace TRACE_MS later.
export function createFlasher(
  keepTop: (cur: FileTree, expanded: string[]) => Partial<FileTree>,
  keepWindow: (cur: FileTree) => Partial<FileTree>,
  followsClaude: () => boolean,
) {
  let hold: Timer | null = null
  const shimmers = new Set<Timer>()
  // The flash that last made each row shimmer.
  const flashedBy = new Map<string, number>()
  let generation = 0
  let expiry: Timer | null = null

  // Drops the files whose time in the trace is over, then waits for the next oldest one. The rows
  // change when a file leaves, so the scroll position goes back to the focused row.
  async function expireTrace(io: Pick<Io, 'clock' | 'tree'>): Promise<void> {
    expiry?.cancel()
    expiry = null
    const now = await io.clock.now()
    await io.tree.patch(cur => {
      const trace = unexpired(cur.trace, now)
      return trace.length === cur.trace.length ? {} : { trace, scroll: null }
    })
    const oldest = (await io.tree.get()).trace[0]
    if (oldest && !expiry) expiry = io.clock.after(Math.max(1000, oldest.at + TRACE_MS - now), () => void expireTrace(io))
  }

  function stop(): void {
    generation += 1
    expiry?.cancel()
    expiry = null
    hold?.cancel()
    hold = null
    for (const t of shimmers) t.cancel()
    shimmers.clear()
    flashedBy.clear()
  }

  async function flash(io: Pick<Io, 'clock' | 'tree'>, tones: Record<string, Tone>): Promise<void> {
    const unique = Object.keys(tones)
    if (unique.length === 0) return
    const mine = ++generation
    const root = (await io.tree.get()).root
    const now = await io.clock.now()
    hold?.cancel()
    hold = null
    for (const id of unique) flashedBy.set(id, mine)
    await io.tree.patch(cur => {
      if (cur.root !== root) return {}
      const open = new Set(cur.expanded)
      const bright = new Set([...(cur.flash?.bright.filter(id => !unique.includes(id)) ?? []), ...unique])
      const dim = new Set(cur.flash?.dimmed)
      const all: Record<string, Tone> = { ...cur.flash?.tones }
      let opened = false
      for (const id of unique) {
        const tone = tones[id] ?? 'orange'
        all[id] = tone
        if (id === BRANCH_ROW) continue
        const chain = ancestorsOf(id, cur.root)
        if (!chain.some(a => !open.has(a))) continue
        opened = true
        for (const a of chain) {
          if (!open.has(a)) {
            dim.add(a)
            flashedBy.set(a, mine)
            all[a] = all[a] ?? tone
          }
          open.add(a)
        }
      }
      for (const id of bright) dim.delete(id)
      const steady = cur.flash?.steady.filter(id => !unique.includes(id)) ?? []
      const folders = new Set(cur.nodes.filter(n => n.kind === 'dir').map(n => n.id))
      const files = Object.fromEntries(unique.filter(id => id !== BRANCH_ROW && !folders.has(id)).map(id => [id, tones[id] ?? 'orange']))
      const trace = withTouched(cur.trace, files, now)
      const kept = opened && followsClaude() ? keptOpen(cur, [...bright, ...dim], trace) : null
      const expanded = kept ? [...open].filter(dir => kept.has(dir)) : [...open]
      return {
        flash: { bright: [...bright], dimmed: [...dim], tones: all, steady },
        trace,
        expanded,
        showsAll: cur.showsAll.filter(dir => expanded.includes(dir)),
        ...keepTop(cur, expanded),
      }
    })
    if (generation !== mine) return
    if (!expiry) void expireTrace(io)
    const shimmer = io.clock.after(SHIMMER_MS, () => {
      shimmers.delete(shimmer)
      void io.tree.patch(cur => {
        if (!cur.flash) return {}
        const held = new Set(cur.flash.steady)
        const steady = [...cur.flash.bright, ...cur.flash.dimmed].filter(id => held.has(id) || (flashedBy.get(id) ?? Infinity) <= mine)
        return { flash: { ...cur.flash, steady } }
      })
    })
    shimmers.add(shimmer)
    hold = io.clock.after(SHIMMER_MS + HOLD_MS, () => {
      if (generation !== mine) return
      hold = null
      flashedBy.clear()
      void io.tree.patch(cur => (generation === mine ? { flash: null, ...keepWindow(cur) } : {}))
    })
  }

  return { flash, stop, expireTrace }
}
