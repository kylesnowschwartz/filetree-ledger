import type { Io } from '../io'
import { dirname, inside, join, rootOfDisk } from '../paths/posix'

const SIZE_TIMEOUT_MS = 15_000
const SIZE_JOBS = 2
const SIZE_WALK_LIMIT = 50_000

// Each path and every folder above it.
function withAncestors(paths: string[]): Set<string> {
  const out = new Set<string>()
  for (const p of paths)
    for (let cur = p; !out.has(cur); cur = dirname(cur)) {
      out.add(cur)
      if (dirname(cur) === cur) break
    }
  return out
}

// Folder sizes for the size column, measured in the background a few at a time. A stale folder
// keeps its last size on screen until a measurement started after it went stale replaces it.
export function createSizer() {
  let sizeEpoch = 0
  let sizeActive = 0
  let sizeQueue: string[] = []
  const sizing = new Set<string>()
  // Counts the stale marks; staleAt holds the count at each stale folder's latest mark.
  let marks = 0
  const staleAt = new Map<string, number>()

  const needs = (dir: string, sized: Record<string, number>) => !(dir in sized) || staleAt.has(dir)

  async function walkSize(io: Pick<Io, 'fs'>, dir: string): Promise<number> {
    let total = 0
    let seen = 0
    let level = [dir]
    while (level.length) {
      const next: string[] = []
      for (const d of level) {
        let entries
        try {
          entries = await io.fs.list(d)
        } catch {
          continue
        }
        for (const e of entries) {
          if (++seen > SIZE_WALK_LIMIT) return -1
          if (e.kind === 'dir' && !e.isLink) next.push(join(d, e.name))
          else if (e.kind === 'file') total += e.size
        }
      }
      level = next
    }
    return total
  }

  async function dirSize(io: Pick<Io, 'fs' | 'os' | 'process'>, dir: string): Promise<number> {
    if (rootOfDisk(dir)) return -1
    if ((await io.os()) === 'win32') return walkSize(io, dir)
    try {
      const run = await io.process.run(['du', '-skxH', dir], { timeoutMs: SIZE_TIMEOUT_MS })
      const kb = Number(run.stdout.trim().split(/\s/)[0] || NaN)
      return Number.isFinite(kb) ? kb * 1024 : -1
    } catch {
      return -1
    }
  }

  function pump(io: Pick<Io, 'fs' | 'os' | 'process' | 'tree'>): void {
    while (sizeActive < SIZE_JOBS && sizeQueue.length) {
      const dir = sizeQueue.shift() ?? ''
      const epoch = sizeEpoch
      const started = marks
      const current = () => epoch === sizeEpoch && (staleAt.get(dir) ?? 0) <= started
      sizing.add(dir)
      sizeActive += 1
      void dirSize(io, dir)
        .then(async bytes => {
          let stored = false
          if (current())
            await io.tree.patch(cur => {
              stored = current() && inside(cur.root, dir)
              return stored ? { dirSizes: { ...cur.dirSizes, [dir]: bytes } } : {}
            })
          if (stored && current()) {
            staleAt.delete(dir)
            return
          }
          const cur = await io.tree.get()
          if (cur.column === 'size' && inside(cur.root, dir) && needs(dir, cur.dirSizes) && !sizeQueue.includes(dir)) sizeQueue.push(dir)
        })
        .catch(() => undefined)
        .finally(() => {
          sizing.delete(dir)
          sizeActive -= 1
          pump(io)
        })
    }
  }

  // Queues the shown folders that have no size yet or a stale one.
  function want(io: Pick<Io, 'fs' | 'os' | 'process' | 'tree'>, dirs: string[], sized: Record<string, number>): void {
    for (const dir of dirs) if (needs(dir, sized) && !sizing.has(dir) && !sizeQueue.includes(dir)) sizeQueue.push(dir)
    pump(io)
  }

  // Drops the queued folders and the stale marks; a measurement already running stores nothing and queues again if still wanted.
  function cancel(): void {
    sizeEpoch += 1
    sizeQueue = []
    staleAt.clear()
  }

  // Marks stale the sized or measuring folders that hold any of paths, and every one with no
  // paths. A folder blind names is marked with the folders above it.
  async function stale(io: Pick<Io, 'tree' | 'ui'>, paths?: string[], blind?: (dir: string) => boolean): Promise<void> {
    const mark = ++marks
    await io.tree.patch(cur => {
      const dirs = [...new Set([...Object.keys(cur.dirSizes), ...sizing])]
      const held = paths && withAncestors([...paths, ...(blind ? dirs.filter(blind) : [])])
      for (const dir of dirs) if (!held || held.has(dir)) staleAt.set(dir, mark)
      return {}
    })
    io.ui.redraw()
  }

  return { want, cancel, stale }
}
