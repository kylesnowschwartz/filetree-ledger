import type { FileNode } from '../../types'
import type { Io } from '../io'
import { ancestorsOf, join } from '../paths/posix'
import { replaceChildren, toNodes } from './model'

export function createLister() {
  let listSeq = 0
  const listLatest = new Map<string, number>()
  const unreadable = new Set<string>()

  async function list(io: Pick<Io, 'fs' | 'ui'>, dir: string): Promise<FileNode[] | null> {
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
      return toNodes(dir, resolved)
    } catch (err) {
      if (!(await io.fs.exists(dir))) return []
      if (!unreadable.has(dir)) {
        unreadable.add(dir)
        io.ui.toast(`could not list ${io.ui.shortPath(dir)}: ${err instanceof Error ? err.message : String(err)}`)
      }
      return null
    }
  }

  async function loadDirs(io: Io, dirs: string[]): Promise<Map<string, FileNode[]>> {
    const root = (await io.tree.get()).root
    const seq = ++listSeq
    for (const dir of dirs) listLatest.set(dir, seq)
    const results = await Promise.all(dirs.map(async dir => [dir, await list(io, dir)] as const))
    const listed = new Map<string, FileNode[]>()
    for (const [dir, kids] of results) {
      if (listLatest.get(dir) !== seq) continue
      listLatest.delete(dir)
      if (kids) listed.set(dir, kids)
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
    }
  }

  return { list, loadDirs, revealPaths }
}
