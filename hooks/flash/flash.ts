import type { Timer } from 'claude-code'

import type { FileTree, Tone } from '../../types'
import type { Io } from '../io'
import { ancestorsOf } from '../paths/posix'
import { BRANCH_ROW } from '../tree/model'

// A flashed row shimmers for SHIMMER_MS, then holds its tone steady; the whole flash clears
// HOLD_MS after the latest flash's shimmer ends.
const SHIMMER_MS = 3000
const HOLD_MS = 12_000

// keepTop says how the scroll position follows when the flash opens folders; keepWindow says
// where the scroll position goes when the flash clears.
export function createFlasher(keepTop: (cur: FileTree, expanded: string[]) => Partial<FileTree>, keepWindow: (cur: FileTree) => Partial<FileTree>) {
  let hold: Timer | null = null
  const shimmers = new Set<Timer>()
  // The flash that last made each row shimmer.
  const flashedBy = new Map<string, number>()
  let generation = 0

  function stop(): void {
    generation += 1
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
    hold?.cancel()
    hold = null
    for (const id of unique) flashedBy.set(id, mine)
    await io.tree.patch(cur => {
      if (cur.root !== root) return {}
      const open = new Set(cur.expanded)
      const bright = new Set([...(cur.flash?.bright.filter(id => !unique.includes(id)) ?? []), ...unique])
      const dim = new Set(cur.flash?.dimmed)
      const all: Record<string, Tone> = { ...cur.flash?.tones }
      for (const id of unique) {
        const tone = tones[id] ?? 'orange'
        all[id] = tone
        if (id === BRANCH_ROW) continue
        const chain = ancestorsOf(id, cur.root)
        if (!chain.some(a => !open.has(a))) continue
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
      return {
        flash: { bright: [...bright], dimmed: [...dim], tones: all, steady },
        expanded: [...open],
        ...keepTop(cur, [...open]),
      }
    })
    if (generation !== mine) return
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

  return { flash, stop }
}
