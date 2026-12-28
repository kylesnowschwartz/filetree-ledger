import type { FileNode } from '../../types'
import type { Io } from '../io'
import { ancestorsOf, join } from '../paths/posix'
import { replaceChildren, toNodes } from './model'

// A folder's listing: its entries; gone when the folder no longer exists, so its rows go too;
// unreadable when listing it failed, so the rows it had stay.
export type Listing = { kind: 'listed'; nodes: FileNode[] } | { kind: 'gone' } | { kind: 'unreadable' }

export function createLister() {
  let listSeq = 0
  const listLatest = new Map<string, number>()
  const unreadable = new Set<string>()

  async function list(io: Pick<Io, 'fs' | 'ui'>, dir: string): Promise<Listing> {
    try {
      const entries = await io.fs.list(dir)
      const resolved = await Promise.all(
        entries.map(async e => {
          if (!e.isLink) return { name: e.name, kind: e.kind, mtimeMs: e.mtimeMs, size: e.size, isLink: false }
          try {
            const target = await io.fs.stat(join(dir, e.name))
            return target.kind === 'dir'
              ? { name: e.name, kind: 'dir' as const, mtimeMs: target.mtimeMs, size: 0, isLink: false }
              : { name: e.name, kind: 'file' as const, mtimeMs: target.mtimeMs, size: target.size, isLink: true }
          } catch {
            return { name: e.name, kind: 'other' as const, mtimeMs: 0, size: 0, isLink: true }
          }
        }),
      )
      unreadable.delete(dir)
      return { kind: 'listed', nodes: toNodes(dir, resolved) }
    } catch (err) {
      if (!(await io.fs.exists(dir))) return { kind: 'gone' }
      if (!unreadable.has(dir)) {
        unreadable.add(dir)
        io.ui.toast(`could not list ${io.ui.shortPath(dir)}: ${err instanceof Error ? err.message : String(err)}`)
      }
      return { kind: 'unreadable' }
    }
  }

  // The latest call that lists each folder, while it runs.
  const listing = new Map<string, Promise<unknown>>()

  function loadDirs(io: Io, dirs: string[]): Promise<Map<string, FileNode[]>> {
    const run = listDirs(io, dirs)
    const done = run.catch(() => undefined)
    for (const dir of dirs) listing.set(dir, done)
    void done.then(() => {
      for (const dir of dirs) if (listing.get(dir) === done) listing.delete(dir)
    })
    return run
  }

  async function listDirs(io: Io, dirs: string[]): Promise<Map<string, FileNode[]>> {
    const root = (await io.tree.get()).root
    const seq = ++listSeq
    for (const dir of dirs) listLatest.set(dir, seq)
    const results = await Promise.all(dirs.map(async dir => [dir, await list(io, dir)] as const))
    const listed = new Map<string, FileNode[]>()
    for (const [dir, listing] of results) {
      if (listLatest.get(dir) !== seq) continue
      listLatest.delete(dir)
      if (listing.kind === 'listed') listed.set(dir, listing.nodes)
      else if (listing.kind === 'gone') listed.set(dir, [])
    }
    await io.tree.patch(t => (t.root === root ? { nodes: replaceChildren(t.nodes, listed) } : {}))
    return listed
  }

  async function revealPaths(io: Io, paths: string[]): Promise<void> {
    const tried = new Set<string>()
    for (let pass = 0; pass < 32; pass++) {
      const t = await io.tree.get()
      const loaded = new Set(t.nodes.filter(n => n.loaded).map(n => n.id))
      if (t.nodes.some(n => n.parent === t.root)) loaded.add(t.root)
      const need = new Set<string>()
      for (const p of paths) {
        for (const dir of [t.root, ...ancestorsOf(p, t.root).reverse()]) {
          if (!loaded.has(dir)) {
            if (!tried.has(dir)) need.add(dir)
            break
          }
        }
      }
      if (need.size === 0) return
      for (const dir of need) tried.add(dir)
      await loadDirs(io, [...need])
      // A newer call that lists one of these folders stores it in place of this call's listing.
      await Promise.all([...need].map(dir => listing.get(dir)))
    }
  }

  return { list, loadDirs, revealPaths }
}
