import type { Branch, FileCounts, GitLetter, LineCounts } from '../../types'
import { dirname, join } from '../paths/posix'

export type GitStatus = {
  git: Record<string, GitLetter>
  folderStatus: Record<string, GitLetter>
  ignored: string[]
  untrackedDirs: string[]
  branch: Branch | null
  files: Record<string, Change>
}

export type Change = 'new' | 'mod' | 'del'

export function parseBranch(record: string): Branch {
  const body = record.replace(/^## /, '')
  if (body.startsWith('HEAD (no branch)')) return { head: 'detached', upstream: '', ahead: 0, behind: 0 }
  const head = body.match(/^(?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.|\s|$)/)?.[1] ?? body
  const upstream = body.match(/\.\.\.(\S+)/)?.[1] ?? ''
  const ahead = Number(body.match(/ahead (\d+)/)?.[1] ?? 0)
  const behind = Number(body.match(/behind (\d+)/)?.[1] ?? 0)
  return { head, upstream, ahead, behind }
}

export function mapper(root: string, prefix: string): (rel: string) => string | null {
  return rel => (rel.startsWith(prefix) ? join(root, rel.slice(prefix.length).replace(/\/$/, '')).replace(/\/$/, '') : null)
}

export function parseGit(stdout: string, root: string, prefix: string): GitStatus {
  const map = mapper(root, prefix)
  const git: Record<string, GitLetter> = {}
  const folderStatus: Record<string, GitLetter> = {}
  const ignored: string[] = []
  const untrackedDirs: string[] = []
  const files: Record<string, Change> = {}
  let branch: Branch | null = null
  const parts = stdout.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i] ?? ''
    if (rec.startsWith('## ')) {
      branch = parseBranch(rec)
      continue
    }
    if (rec.length < 4) continue
    const xy = rec.slice(0, 2)
    const raw = rec.slice(3)
    if (xy[0] === 'R' || xy[0] === 'C') i++
    const path = map(raw)
    if (!path) continue
    if (xy === '!!') {
      ignored.push(path)
      continue
    }
    if (xy === '??' && raw.endsWith('/')) untrackedDirs.push(path)
    else files[path] = xy === '??' || (xy.includes('A') && !xy.includes('D')) ? 'new' : xy.includes('D') && !/U/.test(xy) ? 'del' : 'mod'
    const letter: GitLetter | '' =
      xy === '??'
        ? '?'
        : /U/.test(xy) || xy === 'AA' || xy === 'DD'
          ? 'U'
          : ((['D', 'M', 'R', 'C', 'A', 'T'] as const).find(c => xy.includes(c)) ?? '')
    if (!letter) continue
    git[path] = stronger(git[path], letter)
    folderStatus[path] = stronger(folderStatus[path], letter, FOLDER_PRIORITY)
    let dir = dirname(path)
    while (dir.length >= root.length && (dir !== '/' || root === '/')) {
      git[dir] = stronger(git[dir], letter)
      folderStatus[dir] = stronger(folderStatus[dir], letter, FOLDER_PRIORITY)
      if (dir === root) break
      dir = dirname(dir)
    }
  }
  return { git, folderStatus, ignored, untrackedDirs, branch, files }
}

export function parseNumstat(stdout: string, root: string, prefix: string, into: Record<string, LineCounts>): void {
  const map = mapper(root, prefix)
  const parts = stdout.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const rec = parts[i] ?? ''
    if (!rec) continue
    const m = rec.match(/^(-|\d+)\t(-|\d+)\t(.*)$/s)
    if (!m) continue
    let path = m[3] ?? ''
    if (path === '') {
      i += 2
      path = parts[i] ?? ''
    }
    if (!path) continue
    const add = m[1] === '-' ? 0 : Number(m[1])
    const del = m[2] === '-' ? 0 : Number(m[2])
    const abs = map(path)
    if (!abs) continue
    const prev = into[abs] ?? { added: 0, removed: 0 }
    into[abs] = { added: prev.added + add, removed: prev.removed + del }
  }
}

export function rollUp(diff: Record<string, LineCounts>, root: string): Record<string, LineCounts> {
  const out: Record<string, LineCounts> = { ...diff }
  for (const [path, { added, removed }] of Object.entries(diff)) {
    let dir = dirname(path)
    while (dir.length >= root.length && (dir !== '/' || root === '/')) {
      const prev = out[dir] ?? { added: 0, removed: 0 }
      out[dir] = { added: prev.added + added, removed: prev.removed + removed }
      if (dir === root) break
      dir = dirname(dir)
    }
  }
  return out
}

export function rollCounts(files: Record<string, Change>, root: string): Record<string, FileCounts> {
  const out: Record<string, FileCounts> = {}
  const slot = { new: 'added', mod: 'modified', del: 'deleted' } as const
  for (const [path, change] of Object.entries(files)) {
    let dir = dirname(path)
    while (dir.length >= root.length && (dir !== '/' || root === '/')) {
      const cur = out[dir] ?? { added: 0, modified: 0, deleted: 0 }
      cur[slot[change]] += 1
      out[dir] = cur
      if (dir === root) break
      dir = dirname(dir)
    }
  }
  return out
}

const PRIORITY: GitLetter[] = ['U', 'D', 'M', 'T', 'R', 'C', 'A', '?']
// The order a folder's one letter is picked in: conflicts first, then untracked files, then edits.
const FOLDER_PRIORITY: GitLetter[] = ['U', '?', 'M', 'A', 'D', 'T', 'R', 'C']

export function stronger(a: GitLetter | undefined, b: GitLetter, order = PRIORITY): GitLetter {
  if (!a) return b
  return order.indexOf(b) < order.indexOf(a) ? b : a
}
