import type { Timer } from 'claude-code'

import type { FileTree, Tone } from '../../types'
import type { Io } from '../io'
import { ancestorsOf } from '../paths/posix'
import { BRANCH_ROW } from '../tree/model'

const FLASH_MS = 2700

// keepTop says how the scroll position follows when the flash opens folders.
export function createFlasher(keepTop: (cur: FileTree, expanded: string[]) => Partial<FileTree>) {
  let blink: Timer | null = null
  let generation = 0

  function stop(): void {
    generation += 1
    blink?.cancel()
    blink = null
  }

  async function flash(io: Pick<Io, 'clock' | 'tree'>, tones: Record<string, Tone>): Promise<void> {
    const unique = Object.keys(tones)
    if (unique.length === 0) return
    const mine = ++generation
    const root = (await io.tree.get()).root
    blink?.cancel()
    blink = null
    await io.tree.patch(cur => {
      if (cur.root !== root) return {}
      const open = new Set(cur.expanded)
      const bright = new Set([...(cur.flashOn ? cur.flash.filter(id => !unique.includes(id)) : []), ...unique])
      const dim = new Set<string>()
      const all: Record<string, Tone> = cur.flashOn ? { ...cur.flashTones } : {}
      if (cur.flashOn) {
        for (const id of cur.flashDim) dim.add(id)
      }
      for (const id of unique) {
        const tone = tones[id] ?? 'orange'
        all[id] = tone
        if (id === BRANCH_ROW) continue
        const chain = ancestorsOf(id, cur.root)
        if (!chain.some(a => !open.has(a))) continue
        for (const a of chain) {
          if (!open.has(a)) {
            dim.add(a)
            all[a] = all[a] ?? tone
          }
          open.add(a)
        }
      }
      for (const id of bright) dim.delete(id)
      return {
        flash: [...bright],
        flashDim: [...dim],
        flashOn: true,
        flashTones: all,
        expanded: [...open],
        ...keepTop(cur, [...open]),
      }
    })
    if (generation !== mine) return
    blink = io.clock.after(FLASH_MS, () => {
      if (generation !== mine) return
      blink = null
      void io.tree.patch(cur => (generation === mine ? { flash: [], flashDim: [], flashOn: false, flashTones: {} } : {}))
    })
  }

  return { flash, stop }
}
