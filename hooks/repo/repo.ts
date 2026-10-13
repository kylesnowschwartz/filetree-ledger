import type { LineCounts } from '../../types'
import type { Io } from '../io'
import { join } from '../paths/posix'
import { type Change, mapper, parseGit, parseNumstat, rollCounts, rollUp } from './parse'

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

  async function readGit(io: Pick<Io, 'process' | 'tree'>): Promise<void> {
    const t = await io.tree.get()
    if (!t.root || !t.top) return
    const root = t.root
    try {
      const status = await git(io, root, ['status', '--porcelain=v1', '-b', '-z', '--ignored=traditional', '--untracked-files=normal', '--', '.'])
      if (status.exitCode !== 0) return
      const parsed = parseGit(status.stdout, root, t.prefix)
      const diff: Record<string, LineCounts> = {}
      const head = await git(io, root, ['diff', 'HEAD', '--numstat', '-z', '--', '.'])
      if (head.exitCode === 0) parseNumstat(head.stdout, root, t.prefix, diff)
      const files = { ...parsed.files }
      if (parsed.untrackedDirs.length) {
        const others = await git(io, root, ['ls-files', '-o', '--exclude-standard', '-z', '--', ...parsed.untrackedDirs.map(d => d.slice(root.length + 1) || '.')])
        if (others.exitCode === 0) for (const rel of others.stdout.split('\0').filter(Boolean)) files[join(root, rel)] = 'new'
      }
      for (const path of Object.keys(diff)) if (files[path] === 'new') delete diff[path]
      changes = { root, files }
      await io.tree.patch(cur =>
        cur.root === root
          ? {
              git: parsed.git,
              ignored: parsed.ignored,
              untrackedDirs: parsed.untrackedDirs,
              branch: parsed.branch,
              counts: rollCounts(files, root),
              diff: rollUp(diff, root),
            }
          : {},
      )
    } catch {
      return
    }
  }

  function refresh(io: Pick<Io, 'process' | 'tree'>): Promise<void> {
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
