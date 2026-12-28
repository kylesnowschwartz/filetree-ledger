import type { BuiltinToolResults, Next, ToolCallInput } from 'claude-code'

import type { FileTree, Tone } from '../../types'
import type { createActivityLog } from '../activity/log'
import { EDIT_TOOL, editedFile, editResultOf, isStaged } from '../edits/result'
import type { createFlasher } from '../flash/flash'
import type { Io } from '../io'
import { dirname, inside, join, posix, rootOfDisk, underAny } from '../paths/posix'
import type { Change } from '../repo/parse'
import { type createRefresher, detectRepo, gitPaths, headOf } from '../repo/repo'
import { type GitAction, gitActions } from '../shell/git-actions'
import { commandPaths } from '../shell/dirs'
import { readOnly, readTargets } from '../shell/reads'
import type { createRepoFinder } from '../repo/below'
import { pruneArgs } from '../paths/prune'
import type { Host } from '../host/host'
import type { createLister } from '../tree/listing'
import { BRANCH_ROW, openDirs } from '../tree/model'
import { failAll, outcomes, type Pending, proven } from './outcomes'

const NO_REPO_DEPTH = 4
const DEEP_FOLDER_LIMIT = 6
const FIND_LIMIT = 200
const READ_REVEAL_LIMIT = 12
const OUTSIDE_DEPTH = 6
const OUTSIDE_PATH_LIMIT = 4
// The file that marks when a command started.
const MARK_FILE = /\/filetree-[^/]*\.mark$/
// The most files of one Grep or Glob result that the tree reveals and flashes.
export const MATCH_REVEAL_LIMIT = 60

export type Since = { ms: number; mark: string; os: 'linux' | 'darwin' | 'win32' }
// paths holds the folders and files the command names, the folder the command ran in first.
export type Job = { actions: GitAction[]; since: Since; initRepo: boolean; readOnly: boolean; paths: string[] }
// The most folders one batch searches as work folders.
const WORK_FOLDER_LIMIT = 4
type Background = { p: Pending | null; job: Job; reads: string[] }

export type ScanDeps = {
  lister: ReturnType<typeof createLister>
  refresher: ReturnType<typeof createRefresher>
  repos: ReturnType<typeof createRepoFinder>
  flasher: ReturnType<typeof createFlasher>
  activityLog: ReturnType<typeof createActivityLog>
  host: Host
  shows: () => { reads: boolean; writes: boolean }
  follows: () => boolean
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
  // The latest repo below the root that the commands name; '' when the root is in a repo or they name none.
  repo: string
  // The folders and files the commands name.
  paths: string[]
  // The folders the commands ran in that git ignores, such as a subagent's worktree. Their files
  // show although git ignores them.
  workFolders: string[]
}

function taskEnds(text: string): [string, string][] {
  return [...text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)].flatMap(m => {
    const id = /<task-id>([^<]*)<\/task-id>/.exec(m[1] ?? '')?.[1]?.trim()
    const status = /<status>([^<]*)<\/status>/.exec(m[1] ?? '')?.[1]?.trim()
    return id && status ? [[id, status] as [string, string]] : []
  })
}

export function createScanner(deps: ScanDeps) {
  const { lister, refresher, flasher, activityLog } = deps
  let markId = 0
  const background = new Map<string, Background>()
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

  // The paths at or below root that changed since the commands started; with filesOnly, the files
  // among them, root included.
  async function changedSince(io: Pick<Io, 'process'>, root: string, since: Since, depth: number, ignored: string[] = [], filesOnly = false): Promise<string[]> {
    if (rootOfDisk(root)) return []
    const test = [...(since.mark ? ['-newer', since.mark] : ['-newermt', `@${(since.ms / 1000).toFixed(3)}`]), ...(filesOnly ? ['-type', 'f'] : [])]
    try {
      const run = await io.process.run(['find', '-H', root, '-xdev', ...(depth ? ['-maxdepth', String(depth)] : []), ...pruneArgs(root, deps.host.home, ignored.filter(p => inside(root, p)).slice(0, 40)), ...test, '-print0'], { timeoutMs: 8_000 })
      return run.stdout.split('\0').filter(p => p && (filesOnly || p !== root))
    } catch {
      return []
    }
  }

  // Outside a repo the search from the root stops NO_REPO_DEPTH levels down. Each open folder
  // directly under the root, up to DEEP_FOLDER_LIMIT of them, and each repo the tree reads below
  // the root is searched to any depth, without the paths git ignores.
  async function changedOutsideRepo(io: Pick<Io, 'process'>, t: FileTree, since: Since): Promise<string[]> {
    const open = new Set(t.expanded)
    const folders = t.nodes.filter(n => n.parent === t.root && n.kind === 'dir' && open.has(n.id)).slice(0, DEEP_FOLDER_LIMIT).map(n => n.id)
    const deep = [...folders, ...t.repos.filter(r => !folders.some(f => inside(f, r)))]
    const found = await Promise.all([changedSince(io, t.root, since, NO_REPO_DEPTH), ...deep.map(dir => changedSince(io, dir, since, 0, t.ignored))])
    return [...new Set(found.flat())]
  }

  // The repo of the last of paths that is in one, below a root that is in none.
  async function repoIn(io: Pick<Io, 'fs'>, paths: string[], root: string): Promise<string> {
    for (const p of [...paths].reverse()) {
      const top = await deps.repos.repoOf(io, p, root)
      if (top) return top
    }
    return ''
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
  async function toneWrites(io: Io, scan: Scan, tones: Record<string, Tone>): Promise<void> {
    const { root, fresh, ignored, since, before, actions } = scan
    const found = fresh.top
      ? await changedInRepo(io, root, since, before, fresh.ignored)
      : { hits: since.os === 'win32' ? [] : await changedOutsideRepo(io, fresh, since), gone: [] }
    const worked = since.os === 'win32' ? [] : (await Promise.all(scan.workFolders.map(dir => changedSince(io, dir, since, 0, [], true)))).flat()
    const hits = [...new Set([...found.hits.filter(x => inside(root, x) && !underAny(x, ignored, root)), ...worked])].slice(0, FIND_LIMIT)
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
    if ((await deps.repos.note(io, hits)).gained) await refresher.refresh(io)
    const touchTone = actions.find(a => !['commit', 'push', 'add'].includes(a.verb))?.tone ?? 'orange'
    if (deps.shows().writes) for (const id of hits) if (present.has(id)) tones[id] = touchTone
    if (deps.shows().writes && since.os !== 'win32') for (const id of await changedOutsideRoot(io, root, scan.paths, since)) tones[id] = touchTone
  }

  // Files the commands changed outside the tree's folder: the changed files at or below each path
  // the commands name there, to OUTSIDE_DEPTH levels. A path that holds the tree's folder, the
  // home folder and a disk root are not searched.
  async function changedOutsideRoot(io: Pick<Io, 'process'>, root: string, paths: string[], since: Since): Promise<string[]> {
    const named = [...new Set(paths)].filter(p => !inside(root, p) && !inside(p, root) && p !== deps.host.home && !rootOfDisk(p)).slice(0, OUTSIDE_PATH_LIMIT)
    const found = await Promise.all(named.map(p => changedSince(io, p, since, OUTSIDE_DEPTH, [], true)))
    return [...new Set(found.flat())].filter(p => !MARK_FILE.test(p)).slice(0, READ_REVEAL_LIMIT)
  }

  // The paths outside the tree's folder that are files.
  async function filesOutside(io: Pick<Io, 'fs'>, root: string, paths: string[]): Promise<string[]> {
    const outside = [...new Set(paths)].filter(p => !inside(root, p)).slice(0, READ_REVEAL_LIMIT)
    const kinds = await Promise.all(outside.map(p => io.fs.stat(p).then(s => s.kind, () => 'other')))
    return outside.filter((_, i) => kinds[i] === 'file')
  }

  // Files the commands read, flashed purple unless a write already toned them.
  async function toneReads(io: Io, scan: Scan, tones: Record<string, Tone>): Promise<void> {
    const { root, ignored, reads, workFolders } = scan
    const found: string[] = []
    for (const r of reads) {
      if (found.length >= READ_REVEAL_LIMIT) break
      if (r !== root && inside(root, r) && (!underAny(r, ignored, root) || workFolders.some(dir => inside(dir, r))) && (await io.fs.exists(r))) found.push(r)
    }
    if (found.length) {
      await lister.revealPaths(io, found)
      const shown = new Set((await io.tree.get()).nodes.map(n => n.id))
      for (const r of found) if (shown.has(r) && !tones[r]) tones[r] = 'purple'
    }
    for (const r of await filesOutside(io, root, reads)) if (!tones[r]) tones[r] = 'purple'
  }

  // Files a commit or an add named, flashed green, and the branch row for git actions that move it.
  async function toneGit(io: Io, scan: Scan, tones: Record<string, Tone>): Promise<void> {
    const { ignored, actions } = scan
    const final = await io.tree.get()
    const committed = actions.some(a => a.verb === 'commit')
    // The repo the commands ran git in: the root's repo, or the latest repo below the root that
    // the commands name.
    const repo = final.top ? { dir: final.root, prefix: final.prefix } : scan.repo ? { dir: scan.repo, prefix: '' } : null
    if ((committed || actions.some(a => a.verb === 'add')) && repo) {
      const paths = (await gitPaths(io, repo.dir, repo.prefix, committed)).filter(x => !underAny(x, ignored, final.root)).slice(0, READ_REVEAL_LIMIT)
      await lister.revealPaths(io, paths)
      const shown = new Set((await io.tree.get()).nodes.map(n => n.id))
      for (const x of paths) if (shown.has(x)) tones[x] = 'green'
    }
    const pushLike = actions.find(a => ['push', 'pull', 'fetch', 'checkout', 'switch', 'branch', 'merge', 'rebase', 'tag'].includes(a.verb) || a.kind.tool === 'gh')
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
    const paths = jobs.flatMap(j => j.paths)
    const noted = await deps.repos.note(io, paths)
    const probed = await io.tree.get()
    if ((probed.top || probed.repos.length) && (writes || probed.top !== t.top || noted.gained)) await refresher.refresh(io)
    const fresh = await io.tree.get()
    const ignored = new Set(fresh.ignored)
    const workFolders = [...new Set(jobs.map(j => j.paths[0] ?? ''))].filter(dir => dir && dir !== t.root && inside(t.root, dir) && underAny(dir, ignored, t.root)).slice(0, WORK_FOLDER_LIMIT)
    const scan: Scan = { root: t.root, fresh, ignored, since, before, actions, reads, repo: noted.tops[noted.tops.length - 1] ?? '', paths, workFolders }
    const tones: Record<string, Tone> = {}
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

  // Lists, reveals and flashes paths a tool touched; purple is a read, any other tone a write. A
  // file outside the tree's folder is flashed without a listing.
  async function touched(io: Io, paths: string[], tone: Tone, show: boolean): Promise<void> {
    if (await io.tree.followCwd()) return
    const t = await io.tree.get()
    if (!t.root) return
    const all = paths.map(posix)
    const within = all.filter(p => inside(t.root, p))
    const outside = await filesOutside(io, t.root, all)
    if (within.length === 0 && outside.length === 0) return
    if (within.length) {
      const noted = await deps.repos.note(io, within)
      if (tone !== 'purple') {
        await lister.revealPaths(io, within.map(dirname))
        await lister.loadDirs(io, [...new Set(within.map(dirname))].filter(d => inside(t.root, d)))
        await refresher.refresh(io)
      } else {
        await lister.revealPaths(io, within)
        if (noted.gained) await refresher.refresh(io)
      }
    }
    if (!show) return
    const tones: Record<string, Tone> = {}
    for (const p of [...within, ...outside]) tones[p] = tone
    await flasher.flash(io, tones)
  }

  async function sinceNow(io: Io, writes: boolean): Promise<Since> {
    const ms = await io.clock.now()
    const os = await io.os()
    if (os !== 'darwin' || !writes) return { ms, mark: '', os }
    const mark = `${((await io.env.TMPDIR()) || '/tmp').replace(/\/+$/, '')}/filetree-${await io.session.id()}-${++markId}.mark`
    try {
      await io.process.run(['touch', mark], { timeoutMs: 3_000 })
      return { ms, mark, os }
    } catch {
      return { ms, mark: '', os }
    }
  }

  async function settleBackground(io: Io, text: string): Promise<void> {
    if (background.size === 0 || !text.includes('<task-notification>')) return
    for (const [id, status] of taskEnds(text)) {
      const task = background.get(id)
      if (!task) continue
      background.delete(id)
      const ok = status === 'completed'
      const results = task.p ? await outcomes(io, task.p, ok, undefined) : []
      if (task.p) await activityLog.finish(io, task.p, results)
      if (deps.shows().reads) queueReads(task.reads)
      schedule(io, { ...task.job, actions: proven(task.p, results) })
    }
  }

  async function afterToolCall(io: Io, e: ToolCallInput, next: Next<'tool.call'>) {
    // PowerShell is not in every build's tool types, so its name is compared as a string.
    const tool: string = e.tool
    const shell = tool === 'Bash' || tool === 'PowerShell'
    if (!EDIT_TOOL.test(tool) && !shell) return next(e)
    const command = e.tool === 'Bash' ? e.command : shell && 'command' in e && typeof e.command === 'string' ? e.command : ''
    const cwd = shell ? await io.session.cwd() : ''
    const actions = gitActions(command)
    const quiet = !actions.length && readOnly(command)
    const since = await sinceNow(io, shell && !quiet)
    const paths = shell ? commandPaths(command, cwd, deps.host.home) : []
    const before = actions.some(a => a.verb === 'commit') ? await io.tree.get() : null
    const dir = before ? (before.top ? before.root : await repoIn(io, paths, before.root)) : ''
    const head = dir ? await headOf(io, dir) : ''
    const pending: Pending | null = actions.length ? { actions, ids: await activityLog.start(io, actions), command, head, dir } : null
    let result: Awaited<ReturnType<typeof next>>
    try {
      result = await next(e)
    } catch (err) {
      if (pending) await activityLog.finish(io, pending, failAll(pending))
      if (since.mark) void io.process.run(['rm', '-f', since.mark], { timeoutMs: 3_000 }).catch(() => undefined)
      throw err
    }
    if (pending && result.deny) {
      const ids = pending.ids
      void activityLog.drop(io, ids)
    }
    if (result.deny || (result.isError && !shell)) {
      if (since.mark) void io.process.run(['rm', '-f', since.mark], { timeoutMs: 3_000 }).catch(() => undefined)
      return result
    }
    if (shell) {
      const out: Partial<BuiltinToolResults['Bash']> = !result.isError && result.result && typeof result.result === 'object' ? (result.result as Partial<BuiltinToolResults['Bash']>) : {}
      const reads = deps.shows().reads ? readTargets(command, cwd, typeof out.stdout === 'string' ? out.stdout : '', deps.host.home) : []
      const job: Job = { actions: [], since, initRepo: actions.some(a => a.init), readOnly: quiet || result.isReadOnly === true, paths }
      if (out.backgroundTaskId) background.set(out.backgroundTaskId, { p: pending, job, reads })
      else void (async () => {
        const results = pending ? await outcomes(io, pending, !result.isError, out.gitOperation) : []
        if (pending) await activityLog.finish(io, pending, results)
        queueReads(reads)
        schedule(io, { ...job, actions: proven(pending, results) })
      })()
      if (deps.follows() && /(^|[;&|\s])(cd|pushd|popd)(\s|$)/.test(command)) io.clock.after(400, () => void io.tree.followCwd())
    } else {
      // An edit tool does not change the session's directory, so it is read after the call, where
      // a failure cannot reach the call. A staged edit leaves the file unchanged until review.
      const edit = editResultOf(tool, result.result)
      if (edit && !isStaged(edit))
        void (async () => {
          const file = editedFile(edit, await io.session.cwd())
          if (file) await touched(io, [file], 'orange', deps.shows().writes)
        })().catch(err => io.ui.toast(`could not show the ${tool} in the tree: ${err instanceof Error ? err.message : String(err)}`))
    }
    return result
  }

  return { afterToolCall, settleBackground, touched }
}
