import { expect, test } from 'claude-code/testing'

import { parseBranch, parseGit, parseNumstat, rollCounts, rollUp } from '../hooks/repo/parse'

const ROOT = '/r'
type LineCounts = Record<string, { added: number; removed: number }>

test('a branch line gives the head, its upstream, and how far ahead and behind it is', () => {
  expect(parseBranch('## main...origin/main [ahead 2, behind 1]')).toEqual({ head: 'main', upstream: 'origin/main', ahead: 2, behind: 1 })
  expect(parseBranch('## feature/x...origin/feature/x [gone]')).toEqual({ head: 'feature/x', upstream: 'origin/feature/x', ahead: 0, behind: 0 })
})

test('a branch with no upstream has an empty upstream and no counts', () => {
  expect(parseBranch('## main')).toEqual({ head: 'main', upstream: '', ahead: 0, behind: 0 })
})

test('a detached HEAD reads as detached', () => {
  expect(parseBranch('## HEAD (no branch)')).toEqual({ head: 'detached', upstream: '', ahead: 0, behind: 0 })
})

test('a branch with no commits yet is named without the git preamble', () => {
  expect(parseBranch('## No commits yet on main').head).toBe('main')
  expect(parseBranch('## Initial commit on dev').head).toBe('dev')
})

test('git status letters land on each file and the strongest one rolls up to every folder above it', () => {
  const status = parseGit('## main\0 M src/a.ts\0 M src/lib/b.ts\0?? notes.md\0', ROOT, '')
  expect(status.branch).toEqual({ head: 'main', upstream: '', ahead: 0, behind: 0 })
  expect(status.git).toEqual({ '/r/src/a.ts': 'M', '/r/src/lib/b.ts': 'M', '/r/src/lib': 'M', '/r/src': 'M', '/r/notes.md': '?', '/r': 'M' })
  expect(status.files).toEqual({ '/r/src/a.ts': 'mod', '/r/src/lib/b.ts': 'mod', '/r/notes.md': 'new' })
})

test('a conflict outranks every other letter on the folders above it', () => {
  const status = parseGit(' M a.ts\0UU conflict.ts\0', ROOT, '')
  expect(status.git['/r/conflict.ts']).toBe('U')
  expect(status.git['/r']).toBe('U')
  expect(status.files['/r/conflict.ts']).toBe('mod')
})

test('each folder takes one letter from what is below it: a conflict, then untracked, modified, added, deleted', () => {
  const status = parseGit(' D a/gone.ts\0A  a/b/new.ts\0 M a/b/c/x.ts\0?? a/b/c/d/y.ts\0UU a/b/c/d/e/z.ts\0', ROOT, '')
  expect(status.folderStatus).toMatchObject({ '/r': 'U', '/r/a/b/c/d/e': 'U', '/r/a/b/c/d/y.ts': '?' })
  const plain = parseGit(' D a/gone.ts\0A  a/b/new.ts\0 M a/b/c/x.ts\0?? a/b/c/d/y.ts\0', ROOT, '')
  expect(plain.folderStatus).toMatchObject({ '/r/a': '?', '/r/a/b/c/d': '?' })
  expect(parseGit(' D a/gone.ts\0A  a/b/new.ts\0 M a/b/c/x.ts\0', ROOT, '').folderStatus).toMatchObject({ '/r/a': 'M', '/r/a/b/c': 'M' })
  expect(parseGit(' D a/gone.ts\0A  a/b/new.ts\0', ROOT, '').folderStatus).toMatchObject({ '/r/a': 'A', '/r/a/b': 'A' })
  expect(parseGit(' D a/gone.ts\0R  a/b.ts\0old.ts\0', ROOT, '').folderStatus['/r/a']).toBe('D')
  expect(plain.git['/r/a']).toBe('D')
})

test('added files count as new, deleted files as deleted, and an added file deleted again as deleted', () => {
  const status = parseGit('A  c.ts\0 D gone.ts\0AD x.ts\0', ROOT, '')
  expect(status.files).toEqual({ '/r/c.ts': 'new', '/r/gone.ts': 'del', '/r/x.ts': 'del' })
  expect(status.git['/r/c.ts']).toBe('A')
  expect(status.git['/r/x.ts']).toBe('D')
})

test('a rename takes the new path and skips the old path record that follows it', () => {
  const status = parseGit('R  new.ts\0old.ts\0 M a.ts\0', ROOT, '')
  expect(status.git['/r/new.ts']).toBe('R')
  expect(status.git['/r/old.ts']).toBeUndefined()
  expect(status.git['/r/a.ts']).toBe('M')
})

test('an untracked folder is listed as untracked without a file entry, and ignored paths are listed apart', () => {
  const status = parseGit('?? new/\0!! dist/\0', ROOT, '')
  expect(status.untrackedDirs).toEqual(['/r/new'])
  expect(status.ignored).toEqual(['/r/dist'])
  expect(status.files).toEqual({})
  expect(status.git['/r/new']).toBe('?')
  expect(status.git['/r/dist']).toBeUndefined()
})

test('in a tree rooted below the repo top, only paths under the prefix map into the tree', () => {
  const status = parseGit(' M sub/a.ts\0 M other/b.ts\0', '/r/sub', 'sub/')
  expect(status.git).toEqual({ '/r/sub/a.ts': 'M', '/r/sub': 'M' })
  expect(status.branch).toBeNull()
})

test('numstat adds line counts per file, binary files count as zero, and a rename counts on its new path', () => {
  const counts: LineCounts = {}
  parseNumstat('3\t1\tsrc/a.ts\0-\t-\timg.png\0' + '2\t0\t\0old.ts\0new.ts\0' + '1\t1\tsrc/a.ts\0', ROOT, '', counts)
  expect(counts).toEqual({ '/r/src/a.ts': { added: 4, removed: 2 }, '/r/img.png': { added: 0, removed: 0 }, '/r/new.ts': { added: 2, removed: 0 } })
})

test('numstat skips records outside the prefix and records it cannot read', () => {
  const counts: LineCounts = {}
  parseNumstat('3\t1\tsub/a.ts\0 4\t4\tother/b.ts\0garbage\0', '/r/sub', 'sub/', counts)
  expect(counts).toEqual({ '/r/sub/a.ts': { added: 3, removed: 1 } })
})

test('rolling up line counts sums every file into each folder above it, up to the tree root', () => {
  const rolled = rollUp({ '/r/src/a.ts': { added: 3, removed: 1 }, '/r/src/lib/b.ts': { added: 2, removed: 2 }, '/r/c.ts': { added: 1, removed: 0 } }, ROOT)
  expect(rolled).toEqual({ '/r/src/a.ts': { added: 3, removed: 1 }, '/r/src/lib/b.ts': { added: 2, removed: 2 }, '/r/c.ts': { added: 1, removed: 0 }, '/r/src/lib': { added: 2, removed: 2 }, '/r/src': { added: 5, removed: 3 }, '/r': { added: 6, removed: 3 } })
})

test('rolling up leaves the file counts it was given unchanged', () => {
  const counts: LineCounts = { '/r/a.ts': { added: 1, removed: 1 } }
  rollUp(counts, ROOT)
  expect(counts).toEqual({ '/r/a.ts': { added: 1, removed: 1 } })
})

test('a tree rooted at the file system root rolls totals, counts and letters up to the root itself', () => {
  expect(rollUp({ '/a.ts': { added: 1, removed: 1 }, '/src/b.ts': { added: 2, removed: 0 } }, '/')).toEqual({ '/a.ts': { added: 1, removed: 1 }, '/src/b.ts': { added: 2, removed: 0 }, '/src': { added: 2, removed: 0 }, '/': { added: 3, removed: 1 } })
  expect(rollCounts({ '/a.ts': 'mod', '/src/b.ts': 'new' }, '/')).toEqual({ '/': { added: 1, modified: 1, deleted: 0 }, '/src': { added: 1, modified: 0, deleted: 0 } })
  expect(parseGit(' M a.ts\0', '/', '').git).toEqual({ '/a.ts': 'M', '/': 'M' })
})
