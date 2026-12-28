import type { Timer } from 'claude-code'

import type { FileTree, LineCounts } from '../../types'
import type { Io } from '../io'
import { join } from '../paths/posix'
import { type Change, mapper, parseGit, parseNumstat, rollCounts, rollUp } from './parse'

// New untracked files have their lines counted only up to these limits: how many files, how
// large a file, how many read at once, and how long the whole count may take.
const NEW_FILES_COUNTED = 200
const NEW_FILE_MAX_BYTES = 256 * 1024
const NEW_FILE_READS = 8
const NEW_LINES_BUDGET_MS = 1_000

type Counted = { mtimeMs: number; size: number; lines: number }

// The lines in a text file no larger than NEW_FILE_MAX_BYTES; 0 for anything else.
async function linesOf(io: Pick<Io, 'fs'>, path: string, known: Map<string, Counted>, seen: Map<string, Counted>): Promise<number> {
  try {
    const st = await io.fs.stat(path)
    if (st.kind !== 'file' || st.size > NEW_FILE_MAX_BYTES) return 0
    const prev = known.get(path)
    const lines =
      prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size
        ? prev.lines
        : await io.fs.read(path).then(text => (text.includes('\0') || text.length === 0 ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0)))
    seen.set(path, { mtimeMs: st.mtimeMs, size: st.size, lines })
    return lines
  } catch {
    return 0
  }
}

// The lines of each of the first NEW_FILES_COUNTED paths that is counted within the time budget;
// a file whose size and modification time match the last count is not read again.
async function countNewLines(io: Pick<Io, 'fs' | 'clock'>, paths: string[], known: Map<string, Counted>): Promise<{ lines: Record<string, number>; seen: Map<string, Counted> }> {
  const lines: Record<string, number> = {}
  const seen = new Map<string, Counted>()
  const queue = paths.slice(0, NEW_FILES_COUNTED)
  let open = true
  const worker = async () => {
    for (let path = queue.shift(); path !== undefined && open; path = queue.shift()) {
      const n = await linesOf(io, path, known, seen)
      if (open && n > 0) lines[path] = n
    }
  }
  let timer: Timer | undefined
  const budget = new Promise<void>(resolve => {
    timer = io.clock.after(NEW_LINES_BUDGET_MS, resolve)
  })
  await Promise.race([Promise.all(Array.from({ length: NEW_FILE_READS }, worker)), budget])
  open = false
  timer?.cancel()
  return { lines, seen }
}

export async function git(io: Pick<Io, 'process'>, cwd: string, args: string[], timeoutMs = 20_000) {
  return io.process.run(['git', '--no-optional-locks', '-C', cwd, ...args], { timeoutMs, env: { GIT_OPTIONAL_LOCKS: '0' } })
}

export async function detectRepo(io: Pick<Io, 'process' | 'tree'>): Promise<void> {
  const t = await io.tree.get()
  if (!t.root) return
  let top = ''
  let prefix = ''
  try {
    const run = await git(io, t.root, ['rev-parse', '--show-prefix', '--show-toplevel'], 5_000)
    const [p = '', tl = ''] = run.exitCode === 0 ? run.stdout.split('\n') : []
    prefix = p.trim()
    top = tl.trim()
  } catch {
    top = ''
  }
  await io.tree.patch(cur => (cur.root === t.root ? { top, prefix } : {}))
}

export async function headOf(io: Pick<Io, 'process'>, cwd: string): Promise<string> {
  try {
    const run = await git(io, cwd, ['rev-parse', 'HEAD'], 5_000)
    return run.exitCode === 0 ? run.stdout.trim() : ''
  } catch {
    return ''
  }
}

export async function gitPaths(io: Pick<Io, 'process'>, root: string, prefix: string, committed: boolean): Promise<string[]> {
  const map = mapper(root, prefix)
  try {
    const run = committed
      ? await git(io, root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', 'HEAD'], 5_000)
      : await git(io, root, ['diff', '--cached', '--name-only', '-z'], 5_000)
    return run.exitCode === 0 ? run.stdout.split('\0').filter(Boolean).flatMap(rel => map(rel) ?? []) : []
  } catch {
    return []
  }
}

export function createRefresher() {
  let gitRun: Promise<void> | null = null
  let gitNext: Promise<void> | null = null
  let changes: { root: string; files: Record<string, Change> } = { root: '', files: {} }
  let counted = new Map<string, Counted>()

  // Git status and line counts of the files under dir, a folder in a repo; prefix is dir's path
  // from the repo's top. Letters and counts roll up to dir. null when git cannot read it.
  async function readRepo(io: Pick<Io, 'process' | 'fs' | 'clock'>, dir: string, prefix: string, known: Map<string, Counted>): Promise<(Partial<FileTree> & { files: Record<string, Change>; seen: Map<string, Counted> }) | null> {
    try {
      const status = await git(io, dir, ['status', '--porcelain=v1', '-b', '-z', '--ignored=traditional', '--untracked-files=normal', '--', '.'])
      if (status.exitCode !== 0) return null
      const parsed = parseGit(status.stdout, dir, prefix)
      const diff: Record<string, LineCounts> = {}
      const head = await git(io, dir, ['diff', 'HEAD', '--numstat', '-z', '--', '.'])
      if (head.exitCode === 0) parseNumstat(head.stdout, dir, prefix, diff)
      const files = { ...parsed.files }
      if (parsed.untrackedDirs.length) {
        const others = await git(io, dir, ['ls-files', '-o', '--exclude-standard', '-z', '--', ...parsed.untrackedDirs.map(d => d.slice(dir.length + 1) || '.')])
        if (others.exitCode === 0) for (const rel of others.stdout.split('\0').filter(Boolean)) files[join(dir, rel)] = 'new'
      }
      const staged: Record<string, number> = {}
      for (const [path, c] of Object.entries(diff)) {
        if (files[path] !== 'new') continue
        staged[path] = c.added
        delete diff[path]
      }
      const fresh = await countNewLines(io, Object.keys(files).filter(p => files[p] === 'new' && !(p in staged)), known)
      const newLines = rollUp(Object.fromEntries(Object.entries({ ...staged, ...fresh.lines }).map(([p, n]) => [p, { added: n, removed: 0 }])), dir)
      return {
        files,
        seen: fresh.seen,
        git: parsed.git,
        folderStatus: parsed.folderStatus,
        ignored: parsed.ignored,
        untrackedDirs: parsed.untrackedDirs,
        branch: parsed.branch,
        counts: rollCounts(files, dir),
        diff: rollUp(diff, dir),
        newLines: Object.fromEntries(Object.entries(newLines).map(([p, c]) => [p, c.added])),
      }
    } catch {
      return null
    }
  }

  // Reads the repo that holds the root, or each repo below a root that is in none, and stores the
  // result as one set of maps. The branch is that of the root's repo, or of the latest repo below.
  async function readGit(io: Pick<Io, 'process' | 'tree' | 'fs' | 'clock'>): Promise<void> {
    const t = await io.tree.get()
    if (!t.root) return
    const root = t.root
    const dirs = t.top ? [root] : t.repos
    if (dirs.length === 0) return
    const read = await Promise.all(dirs.map(dir => readRepo(io, dir, t.top ? t.prefix : '', counted)))
    if (t.top && !read[0]) return
    const files: Record<string, Change> = {}
    const seen = new Map<string, Counted>()
    const all = { git: {}, folderStatus: {}, counts: {}, diff: {}, newLines: {}, ignored: [] as string[], untrackedDirs: [] as string[], branch: null as FileTree['branch'] }
    for (const repo of read) {
      if (!repo) continue
      Object.assign(files, repo.files)
      for (const [path, c] of repo.seen) seen.set(path, c)
      Object.assign(all.git, repo.git)
      Object.assign(all.folderStatus, repo.folderStatus)
      Object.assign(all.counts, repo.counts)
      Object.assign(all.diff, repo.diff)
      Object.assign(all.newLines, repo.newLines)
      all.ignored.push(...(repo.ignored ?? []))
      all.untrackedDirs.push(...(repo.untrackedDirs ?? []))
      all.branch = repo.branch ?? null
    }
    if (!read[read.length - 1]) all.branch = null
    counted = seen
    changes = { root, files }
    await io.tree.patch(cur => (cur.root === root ? all : {}))
  }

  function refresh(io: Pick<Io, 'process' | 'tree' | 'fs' | 'clock'>): Promise<void> {
    if (!gitRun) {
      gitRun = readGit(io).finally(() => {
        gitRun = null
      })
      return gitRun
    }
    const rerun = () => {
      gitNext = null
      return refresh(io)
    }
    gitNext ??= gitRun.then(rerun, rerun)
    return gitNext
  }

  // The changed files the last git read found under root; null when it read another root or none yet.
  function changesIn(root: string): Record<string, Change> | null {
    return changes.root === root ? changes.files : null
  }

  return { refresh, changesIn }
}
