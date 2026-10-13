import type { FileTree } from '../../types'
import type { createFlasher } from '../flash/flash'
import type { Io } from '../io'
import { dirname, inside, join, rootOfDisk, underAny } from '../paths/posix'
import type { Change } from '../repo/parse'
import { type createRefresher, detectRepo, gitPaths } from '../repo/repo'
import type { GitAction } from '../shell/git-actions'
import type { createLister } from '../tree/listing'
import { BRANCH_ROW, openDirs } from '../tree/model'

const NO_REPO_DEPTH = 4
const FIND_LIMIT = 200
const READ_REVEAL_LIMIT = 12

export type Since = { ms: number; mark: string; os: 'linux' | 'darwin' | 'win32' }
export type Job = { actions: GitAction[]; since: Since; initRepo: boolean; readOnly: boolean }

export type ScanDeps = {
  lister: ReturnType<typeof createLister>
  refresher: ReturnType<typeof createRefresher>
  flasher: ReturnType<typeof createFlasher>
  // The find arguments that skip heavy folders under root and the ignored paths.
  pruneArgs: (root: string, ignored?: string[]) => string[]
  staleSizes: (io: Pick<Io, 'tree'>) => Promise<void>
  forgetSearch: () => void
  shows: () => { reads: boolean; writes: boolean }
}

// What one batch of finished commands knows when it starts gathering the rows to flash.
type Scan = {
  root: string
  fresh: FileTree
  ignored: Set<string>
  since: Since
  // The changed files git reported before this batch.
  before: Record<string, Change>
  actions: GitAction[]
  reads: string[]
}

export function createScanner(deps: ScanDeps) {
  const { lister, refresher, flasher } = deps
  let scanning: Promise<void> | null = null
  let scanJobs: Job[] = []
  let queuedReads: string[] = []

  async function newer(io: Pick<Io, 'fs'>, paths: string[], sinceMs: number): Promise<string[]> {
    const stats = await Promise.all(
      paths.map(async p => {
        try {
          return (await io.fs.stat(p)).mtimeMs > sinceMs ? p : ''
        } catch {
          return ''
        }
      }),
    )
    return stats.filter(Boolean)
  }

  async function changedSince(io: Pick<Io, 'process'>, root: string, since: Since, depth: number, ignored: string[] = []): Promise<string[]> {
    if (rootOfDisk(root)) return []
    const test = since.mark ? ['-newer', since.mark] : ['-newermt', `@${(since.ms / 1000).toFixed(3)}`]
    try {
      const run = await io.process.run(['find', '-H', root, '-xdev', ...(depth ? ['-maxdepth', String(depth)] : []), ...deps.pruneArgs(root, ignored.filter(p => inside(root, p)).slice(0, 40)), ...test, '-print0'], { timeoutMs: 8_000 })
      return run.stdout.split('\0').filter(p => p && p !== root)
    } catch {
      return []
    }
  }

  async function changedInRepo(io: Pick<Io, 'fs' | 'process'>, root: string, since: Since, before: Record<string, Change>, ignored: string[]): Promise<{ hits: string[]; gone: string[] }> {
    if (since.os !== 'win32') return { hits: await changedSince(io, root, since, 0, ignored), gone: [] }
    const files = refresher.changesIn(root)
    if (!files) return { hits: [], gone: [] }
    const entries = Object.entries(files)
    const gone = entries.filter(([p, c]) => c === 'del' && before[p] !== 'del').map(([p]) => p)
    const live = entries.filter(([, c]) => c !== 'del').map(([p]) => p)
    return { hits: await newer(io, live.slice(0, 4_000), since.ms), gone }
  }

  // Files the commands changed: found by git or find, listed again and flashed in the command's tone.
  async function toneWrites(io: Io, scan: Scan, tones: Record<string, string>): Promise<void> {
    const { root, fresh, ignored, since, before, actions } = scan
    const found = fresh.top
      ? await changedInRepo(io, root, since, before, fresh.ignored)
      : { hits: since.os === 'win32' ? [] : await changedSince(io, root, since, NO_REPO_DEPTH), gone: [] }
    const hits = found.hits.filter(x => inside(root, x) && !underAny(x, ignored, root)).slice(0, FIND_LIMIT)
    await lister.revealPaths(io, hits)
    const loaded = await io.tree.get()
    const dirs = [...new Set([loaded.root, ...openDirs(loaded), ...hits.map(dirname), ...found.gone.map(dirname)])].filter(d => inside(loaded.root, d))
    const listed = await lister.loadDirs(io, dirs)
    if (!fresh.top && since.os === 'win32')
      for (const kids of listed.values()) for (const n of kids) if (n.mtime > since.ms && hits.length < FIND_LIMIT) hits.push(n.id)
    await io.tree.patch(cur => {
      const ids = new Set(cur.nodes.map(n => n.id))
      return { expanded: cur.expanded.filter(id => ids.has(id)) }
    })
    const present = new Set((await io.tree.get()).nodes.map(n => n.id))
    const touchTone = actions.find(a => !['commit', 'push', 'add'].includes(a.verb))?.tone ?? 'orange'
    if (deps.shows().writes) for (const id of hits) if (present.has(id)) tones[id] = touchTone
  }

  // Files the commands read, flashed purple unless a write already toned them.
  async function toneReads(io: Io, scan: Scan, tones: Record<string, string>): Promise<void> {
    const { root, ignored, reads } = scan
    const found: string[] = []
    for (const r of reads) {
      if (found.length >= READ_REVEAL_LIMIT) break
      if (r !== root && inside(root, r) && !underAny(r, ignored, root) && (await io.fs.exists(r))) found.push(r)
    }
    if (found.length) {
      await lister.revealPaths(io, found)
      const shown = new Set((await io.tree.get()).nodes.map(n => n.id))
      for (const r of found) if (shown.has(r) && !tones[r]) tones[r] = 'purple'
    }
  }

  // Files a commit or an add named, flashed green, and the branch row for git actions that move it.
  async function toneGit(io: Io, scan: Scan, tones: Record<string, string>): Promise<void> {
    const { ignored, actions } = scan
    const final = await io.tree.get()
    const committed = actions.some(a => a.verb === 'commit')
    if ((committed || actions.some(a => a.verb === 'add')) && final.top) {
      const paths = (await gitPaths(io, final.root, final.prefix, committed)).filter(x => !underAny(x, ignored, final.root)).slice(0, READ_REVEAL_LIMIT)
      await lister.revealPaths(io, paths)
      const shown = new Set((await io.tree.get()).nodes.map(n => n.id))
      for (const x of paths) if (shown.has(x)) tones[x] = 'green'
    }
    const pushLike = actions.find(a => ['push', 'pull', 'fetch', 'checkout', 'switch', 'branch', 'merge', 'rebase', 'tag'].includes(a.verb) || a.kind.startsWith('gh '))
    if (pushLike) tones[BRANCH_ROW] = pushLike.tone
    else if (committed) tones[BRANCH_ROW] = 'green'
  }

  async function afterBash(io: Io, jobs: Job[]): Promise<void> {
    const reads = queuedReads
    queuedReads = []
    if (await io.tree.followCwd()) return
    const t = await io.tree.get()
    if (!t.root) return
    const actions = jobs.flatMap(j => j.actions)
    const writers = jobs.filter(j => !j.readOnly)
    const since = (writers.length ? writers : jobs).reduce((a, j) => (j.since.ms < a.ms ? j.since : a), (writers[0] ?? jobs[0])?.since ?? { ms: 0, mark: '', os: 'linux' as const })
    const writes = !jobs.every(j => j.readOnly)
    const before = refresher.changesIn(t.root) ?? {}
    if (jobs.some(j => j.initRepo)) await detectRepo(io)
    else if (!t.top && (await io.fs.exists(join(t.root, '.git')))) await detectRepo(io)
    const probed = await io.tree.get()
    if (probed.top && (writes || probed.top !== t.top)) await refresher.refresh(io)
    if (writes) {
      deps.forgetSearch()
      await deps.staleSizes(io)
    }
    const fresh = await io.tree.get()
    const scan: Scan = { root: t.root, fresh, ignored: new Set(fresh.ignored), since, before, actions, reads }
    const tones: Record<string, string> = {}
    if (writes) await toneWrites(io, scan, tones)
    if (deps.shows().reads) await toneReads(io, scan, tones)
    if (deps.shows().writes && actions.length) await toneGit(io, scan, tones)
    await flasher.flash(io, tones)
  }

  function queueReads(reads: string[]): void {
    queuedReads.push(...reads)
  }

  function schedule(io: Io, job: Job): void {
    scanJobs.push(job)
    if (scanning) return
    scanning = (async () => {
      while (scanJobs.length) {
        const jobs = scanJobs
        scanJobs = []
        // A batch that fails is reported and dropped; the jobs queued behind it still run.
        try {
          await afterBash(io, jobs)
        } catch (err) {
          io.ui.toast(`could not update the tree after a command: ${err instanceof Error ? err.message : String(err)}`)
        } finally {
          const marks = jobs.map(j => j.since.mark).filter(Boolean)
          if (marks.length) await io.process.run(['rm', '-f', ...marks], { timeoutMs: 3_000 }).catch(() => undefined)
        }
      }
    })().finally(() => {
      scanning = null
    })
  }

  return { queueReads, schedule }
}
