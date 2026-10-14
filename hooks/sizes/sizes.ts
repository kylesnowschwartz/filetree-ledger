import type { Io } from '../io'
import { inside, join, rootOfDisk } from '../paths/posix'

const SIZE_TIMEOUT_MS = 15_000
const SIZE_JOBS = 2
const SIZE_WALK_LIMIT = 50_000

// Folder sizes for the size column, measured in the background a few at a time.
export function createSizer() {
  let sizeEpoch = 0
  let sizeActive = 0
  let sizeQueue: string[] = []
  const sizing = new Set<string>()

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
      sizing.add(dir)
      sizeActive += 1
      void dirSize(io, dir)
        .then(async bytes => {
          if (epoch === sizeEpoch) return io.tree.patch(cur => (inside(cur.root, dir) ? { dirSizes: { ...cur.dirSizes, [dir]: bytes } } : {}))
          const cur = await io.tree.get()
          if (cur.column === 'size' && inside(cur.root, dir) && !(dir in cur.dirSizes) && !sizeQueue.includes(dir)) sizeQueue.push(dir)
        })
        .catch(() => undefined)
        .finally(() => {
          sizing.delete(dir)
          sizeActive -= 1
          pump(io)
        })
    }
  }

  function want(io: Pick<Io, 'fs' | 'os' | 'process' | 'tree'>, dirs: string[]): void {
    for (const dir of dirs) if (!sizing.has(dir) && !sizeQueue.includes(dir)) sizeQueue.push(dir)
    pump(io)
  }

  // Drops the queued folders; a measurement already running stores nothing and queues again if still wanted.
  function cancel(): void {
    sizeEpoch += 1
    sizeQueue = []
  }

  async function stale(io: Pick<Io, 'tree'>, paths?: string[]): Promise<void> {
    cancel()
    await io.tree.patch(cur => {
      if (!paths) return { dirSizes: {} }
      const keep: Record<string, number> = {}
      for (const [dir, bytes] of Object.entries(cur.dirSizes)) if (!paths.some(p => inside(dir, p))) keep[dir] = bytes
      return { dirSizes: keep }
    })
  }

  return { want, cancel, stale }
}
