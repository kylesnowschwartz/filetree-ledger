import type { Io } from '../io'
import { ancestorsOf, inside, join } from '../paths/posix'

// The most repos below the root that the tree reads git status for.
const REPO_LIMIT = 8

// Finds the repos below a root that is not in a repo itself, from the paths tools touch.
export function createRepoFinder() {
  // The repo found for each folder looked up.
  const found = new Map<string, string>()

  // The top folder of the repo that holds path: the nearest folder at or above it, below root,
  // that holds a .git entry; '' when there is none.
  async function repoOf(io: Pick<Io, 'fs'>, path: string, root: string): Promise<string> {
    if (!root || path === root || !inside(root, path)) return ''
    for (const dir of [path, ...ancestorsOf(path, root)]) {
      const top = found.get(dir) ?? ((await io.fs.exists(join(dir, '.git'))) ? dir : '')
      if (!top) continue
      found.set(path, top)
      return top
    }
    return ''
  }

  // Adds the repos that hold paths to the tree's list, the latest last, where the root is not in a
  // repo. Gives the repos of the paths, and whether the list gained one.
  async function note(io: Pick<Io, 'fs' | 'tree'>, paths: string[]): Promise<{ tops: string[]; gained: boolean }> {
    const t = await io.tree.get()
    if (!t.root || t.top || paths.length === 0) return { tops: [], gained: false }
    const tops = new Set<string>()
    for (const p of new Set(paths)) {
      const top = await repoOf(io, p, t.root)
      if (top) tops.add(top)
    }
    if (tops.size === 0) return { tops: [], gained: false }
    let gained = false
    await io.tree.patch(cur => {
      if (cur.root !== t.root || cur.top) return {}
      gained = [...tops].some(top => !cur.repos.includes(top))
      const repos = [...cur.repos.filter(r => !tops.has(r)), ...tops].slice(-REPO_LIMIT)
      return repos.join('\n') === cur.repos.join('\n') ? {} : { repos }
    })
    return { tops: [...tops], gained }
  }

  return { repoOf, note }
}
