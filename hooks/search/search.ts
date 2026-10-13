import type { FileTree } from '../../types'
import type { Io } from '../io'
import { ancestorsOf, dirname, inside, isAbsolute, join, relative, rootOfDisk } from '../paths/posix'
import { PRUNE, pruneArgs } from '../paths/prune'
import { git } from '../repo/repo'
import type { Host } from '../host/host'
import type { createLister } from '../tree/listing'

export const SEARCH_REVEAL_LIMIT = 60

export type SearchDeps = {
  lister: ReturnType<typeof createLister>
  host: Host
}

// The search box: every file under the root, listed once per root and filtered by the query.
export function createSearcher(deps: SearchDeps) {
  const { lister } = deps
  let searchIndex: { root: string; paths: Promise<string[]> } | null = null

  async function walk(io: Io, root: string, depth: number, limit: number): Promise<string[]> {
    const out: string[] = []
    let level = [root]
    for (let d = 0; d < depth && level.length && out.length < limit; d++) {
      const next: string[] = []
      for (const dir of level) {
        const listing = await lister.list(io, dir)
        for (const n of listing.kind === 'listed' ? listing.nodes : []) {
          if (n.kind === 'dir') {
            if (!PRUNE.includes(n.name)) next.push(n.id)
          } else out.push(n.id)
        }
        if (out.length >= limit) break
      }
      level = next
    }
    return out
  }

  async function listAll(io: Io, t: FileTree): Promise<string[] | null> {
    try {
      if (!t.top && (await io.os()) === 'win32') return await walk(io, t.root, rootOfDisk(t.root) ? 3 : 6, 20_000)
      const run = t.top
        ? await git(io, t.root, ['ls-files', '-co', '--exclude-standard', '-z'], 10_000)
        : await io.process.run(['find', '-H', t.root, '-xdev', '-maxdepth', rootOfDisk(t.root) ? '3' : '6', ...pruneArgs(t.root, deps.host.home), '-type', 'f', '-print0'], { timeoutMs: 10_000 })
      if (t.top && run.exitCode !== 0) return null
      const paths = run.stdout.split('\0').filter(Boolean)
      if (run.isStdoutTruncated) paths.pop()
      return paths.map(p => (isAbsolute(p) ? p : join(t.root, p)))
    } catch {
      return null
    }
  }

  function indexPaths(io: Io, t: FileTree): Promise<string[]> {
    if (searchIndex?.root !== t.root) {
      const index: { root: string; paths: Promise<string[]> } = {
        root: t.root,
        paths: listAll(io, t).then(paths => {
          if (paths === null && searchIndex === index) searchIndex = null
          return paths ?? []
        }),
      }
      searchIndex = index
    }
    return searchIndex.paths
  }

  async function search(io: Io, query: string): Promise<string[]> {
    if (!(await io.tree.get()).query.trim()) searchIndex = null
    await io.tree.patch(() => ({ query }))
    const q = query.trim().toLowerCase()
    if (!q) return []
    const t = await io.tree.get()
    const hits = (await indexPaths(io, t)).filter(p => relative(t.root, p).toLowerCase().includes(q)).slice(0, SEARCH_REVEAL_LIMIT)
    if ((await io.tree.get()).query !== query) return []
    await lister.revealPaths(io, hits)
    const shown = await io.tree.get()
    const ids = new Set(shown.nodes.map(n => n.id))
    const stale = [...new Set(hits.filter(p => !ids.has(p)).map(dirname))].filter(d => inside(shown.root, d))
    if (stale.length) await lister.loadDirs(io, stale)
    return hits
  }

  async function jump(io: Io, query: string): Promise<void> {
    const hits = (await search(io, query)).slice(0, 10)
    await io.tree.patch(cur => {
      const open = new Set(cur.expanded)
      for (const p of hits) for (const a of ancestorsOf(p, cur.root)) open.add(a)
      return { query: '', expanded: [...open], cursor: hits[0] ?? cur.cursor, scroll: null }
    })
  }

  // Drops the file list, so the next search lists the files again.
  function forget(): void {
    searchIndex = null
  }

  return { search, jump, forget }
}
