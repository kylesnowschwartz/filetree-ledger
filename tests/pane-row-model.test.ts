import { expect, test } from 'claude-code/testing'

import type { FileNode } from '../types'
import { TONES } from '../hooks/flash/tones'
import { GIT_COLOR } from '../hooks/glyphs/icons'
import { ADD_COLOR, clean, countSegs, DEL_COLOR, focusOf, leftEdge, rowContext, rowModel, rowSpec } from '../hooks/pane/row-model'
import { parseGit } from '../hooks/repo/parse'
import { DEFAULT_THEME } from '../hooks/theme/theme'
import { BRANCH_ROW, emptyTree, type Row } from '../hooks/tree/model'

const theme = { ...DEFAULT_THEME, fg: '#ffffff' }
const node = (id: string, kind: FileNode['kind'] = 'file', extra: Partial<FileNode> = {}): FileNode => ({ id, parent: id.slice(0, id.lastIndexOf('/')), name: id.slice(id.lastIndexOf('/') + 1), kind, hidden: false, mtime: 0, size: 0, loaded: false, ...extra })
const row = (n: FileNode, depth = 0, open = false): Row => ({ node: n, depth, open })
const text = (segs: { text: string }[]) => segs.map(s => s.text).join('')
const context = (tree: Partial<ReturnType<typeof emptyTree>> = {}, o: { edited?: Record<string, string>; unicode?: boolean; width?: number; showAge?: boolean } = {}) =>
  rowContext({ ...emptyTree('/r'), ...tree }, { theme, edited: o.edited ?? {}, unicode: o.unicode ?? true, width: o.width ?? 60, now: 0, showAge: o.showAge ?? false })

test('focus: the cursor, or the last flashed file while following Claude, never the branch row', async () => {
  const t = { ...emptyTree('/r'), cursor: '/r/c', flash: { bright: ['/r/a', '/r/b', BRANCH_ROW], dimmed: [], tones: {}, steady: [] } }
  expect(focusOf(t, true)).toBe('/r/b')
  expect(focusOf(t, false)).toBe('/r/c')
  expect(focusOf({ ...t, flash: null }, true)).toBe('/r/c')
  expect(focusOf({ ...t, flash: { ...t.flash, bright: [BRANCH_ROW] } }, true)).toBe('/r/c')
})

test('clean drops undefined fields, and folder counts show only the kinds present', async () => {
  expect(clean([{ text: 'a', color: undefined, bold: true }])).toEqual([{ text: 'a', bold: true }])
  expect(countSegs(undefined, theme)).toEqual([])
  expect(countSegs({ added: 2, modified: 0, deleted: 1 }, theme)).toEqual([{ text: ' ?:2', color: GIT_COLOR['?'] ?? ADD_COLOR }, { text: ' D:1', color: theme.urgent }])
})

test('a file row: indent, caret space, glyph, name, then its edit badge, line counts and git status', async () => {
  const ctx = context({ git: { '/r/src/a.ts': 'M' }, diff: { '/r/src/a.ts': { added: 3, removed: 1 } } }, { edited: { '/r/src/a.ts': '+3 -1 t2' } })
  const spec = rowSpec(row(node('/r/src/a.ts'), 1), ctx)
  expect(spec.id).toBe('/r/src/a.ts')
  expect(text(spec.left)).toBe('    · a.ts')
  expect(spec.left[3]).toEqual({ text: 'a.ts', color: GIT_COLOR.M, bold: false, strike: false })
  expect(spec.right).toEqual([
    { text: ' +3 -1 t2', color: theme.muted },
    { text: ' +3', color: ADD_COLOR },
    { text: ' -1', color: DEL_COLOR },
    { text: ' M', color: GIT_COLOR.M, bold: true },
  ])
})

test('a folder row shows its caret and one git letter; an ignored file is muted with the ignored badge', async () => {
  const ctx = context({ git: { '/r/src': 'M' }, folderStatus: { '/r/src': '?' }, counts: { '/r/src': { added: 1, modified: 2, deleted: 0 } }, ignored: ['/r/dist'] })
  const dir = rowSpec(row(node('/r/src', 'dir')), ctx)
  expect(text(dir.left)).toBe('▸ ■ src')
  expect(text(dir.right)).toBe(' ?')
  const ignored = rowSpec(row(node('/r/dist/x.js')), ctx)
  expect(ignored.left[3]).toMatchObject({ color: theme.muted })
  expect(text(ignored.right)).toBe(' ⊘')
})

test('a closed folder shows one letter for what is below it, coloured to match: untracked over modified, a conflict over everything', async () => {
  const mixed = parseGit(' M src/a.ts\0?? src/b.ts\0', '/r', '')
  const src = rowSpec(row(node('/r/src', 'dir')), context({ git: mixed.git, folderStatus: mixed.folderStatus }))
  expect(src.right).toEqual([{ text: ' ?', color: GIT_COLOR['?'], bold: true }])
  expect(src.left[2]).toEqual({ text: '■ ', color: GIT_COLOR['?'] })
  expect(src.left[3]).toMatchObject({ text: 'src', color: GIT_COLOR['?'] })
  const gone = parseGit(' D old/a.ts\0', '/r', '')
  expect(rowSpec(row(node('/r/old', 'dir')), context({ git: gone.git, folderStatus: gone.folderStatus })).left[3]).toEqual({ text: 'old', color: theme.urgent, bold: false, strike: false })
  const conflicted = parseGit(' M src/a.ts\0?? src/b.ts\0 D src/c.ts\0UU src/lib/d.ts\0', '/r', '')
  const ctx = context({ git: conflicted.git, folderStatus: conflicted.folderStatus })
  expect(rowSpec(row(node('/r/src', 'dir')), ctx).right).toEqual([{ text: ' U', color: theme.urgent, bold: true }])
  expect(text(rowSpec(row(node('/r/src/lib', 'dir'), 1), ctx).right)).toBe(' U')
  const fresh = parseGit('?? new/\0', '/r', '')
  const untracked = context({ git: fresh.git, folderStatus: fresh.folderStatus, untrackedDirs: fresh.untrackedDirs })
  expect(text(rowSpec(row(node('/r/new', 'dir')), untracked).right)).toBe(' ?')
  expect(text(rowSpec(row(node('/r/new/sub', 'dir'), 1), untracked).right)).toBe(' ?')
})

test('an open folder shows no letter and no line totals while its files keep theirs; a closed one shows both', async () => {
  const ctx = context({
    column: 'diff',
    git: { '/r/src/a.ts': 'M', '/r/src/b.ts': '?', '/r/src': 'M' },
    folderStatus: { '/r/src/a.ts': 'M', '/r/src/b.ts': '?', '/r/src': '?' },
    diff: { '/r/src/a.ts': { added: 3, removed: 1 }, '/r/src': { added: 3, removed: 1 } },
    newLines: { '/r/src/b.ts': 2, '/r/src': 2 },
  })
  const closed = rowSpec(row(node('/r/src', 'dir')), ctx)
  expect(text(closed.right)).toBe(' +5 -1 ?')
  const open = rowSpec(row(node('/r/src', 'dir'), 0, true), ctx)
  expect(open.right).toEqual([{ text: '  ', color: theme.muted, bold: true }])
  expect(open.left.slice(2)).toEqual(closed.left.slice(2))
  expect(open.left[3]).toMatchObject({ text: 'src', color: GIT_COLOR['?'] })
  expect(text(rowSpec(row(node('/r/src/a.ts'), 1), ctx).right)).toBe(' +3 -1 M')
  expect(text(rowSpec(row(node('/r/src/b.ts'), 1), ctx).right)).toBe(' +2 ?')
  const sized = context({ column: 'size', dirSizes: { '/r/src': 2048 }, folderStatus: { '/r/src': 'M' }, diff: { '/r/src': { added: 3, removed: 1 } } })
  expect(text(rowSpec(row(node('/r/src', 'dir')), sized).right)).toBe(' 2.0 K +3 -1 M')
  expect(text(rowSpec(row(node('/r/src', 'dir'), 0, true), sized).right)).toBe(' 2.0 K  ')
})

test('a folder letter takes its share of the width, so a long folder name is cut to fit', async () => {
  const ctx = context({ folderStatus: { [`/r/${'n'.repeat(40)}`]: 'M' }, diff: { [`/r/${'n'.repeat(40)}`]: { added: 12, removed: 3 } } }, { width: 24 })
  const spec = rowSpec(row(node(`/r/${'n'.repeat(40)}`, 'dir')), ctx)
  expect(text(spec.right)).toBe(' +12 -3 M')
  expect(spec.left[3]?.text).toBe(`${'n'.repeat(8)}…`)
})

test('a file under an untracked folder reads as untracked; size mode shows sizes and … for an unmeasured folder', async () => {
  const ctx = context({ untrackedDirs: ['/r/new'], column: 'size', dirSizes: { '/r/sized': 2048 } })
  expect(text(rowSpec(row(node('/r/new/a.txt', 'file', { size: 10 })), ctx).right)).toBe(' 10 B ?')
  expect(text(rowSpec(row(node('/r/sized', 'dir')), ctx).right)).toBe(' 2.0 K  ')
  expect(text(rowSpec(row(node('/r/later', 'dir')), ctx).right)).toBe(' …  ')
})

test('a flashed row shimmers in its tone; a dimmed ancestor shimmers dim; a long name is cut to the width', async () => {
  const ctx = context({ flash: { bright: ['/r/a/b.ts'], dimmed: ['/r/a'], tones: { '/r/a/b.ts': 'purple' }, steady: [] } }, { width: 24 })
  const lit = rowSpec(row(node('/r/a/b.ts')), ctx)
  expect(lit.left[3]).toEqual({ text: 'b.ts', shimmer: 'purple', dim: false, bold: true })
  const dim = rowSpec(row(node('/r/a', 'dir')), ctx)
  expect(dim.left[2]).toEqual({ text: '■ ', shimmer: 'orange', dim: true, whole: true })
  const long = rowSpec(row(node(`/r/${'n'.repeat(40)}.ts`)), ctx)
  expect(long.left[3]?.text).toBe(`${'n'.repeat(15)}…`)
})

test('a lit row whose shimmer has ended holds its tone steady: solid and bold when bright, a dim shade when dimmed', async () => {
  const ctx = context({ flash: { bright: ['/r/a/b.ts', '/r/c.ts'], dimmed: ['/r/a'], tones: { '/r/a/b.ts': 'purple', '/r/c.ts': 'orange', '/r/a': 'purple' }, steady: ['/r/a/b.ts', '/r/a'] } })
  const held = rowSpec(row(node('/r/a/b.ts')), ctx)
  expect(held.left[2]).toEqual({ text: '· ', color: TONES.purple.solid })
  expect(held.left[3]).toEqual({ text: 'b.ts', color: TONES.purple.solid, bold: true })
  const folder = rowSpec(row(node('/r/a', 'dir')), ctx)
  expect(folder.left[2]).toEqual({ text: '■ ', color: TONES.purple.dim[1] })
  expect(folder.left[3]).toEqual({ text: 'a', color: TONES.purple.dim[1], bold: false })
  expect([...held.left, ...folder.left].some(s => 'shimmer' in s)).toBe(false)
  expect(rowSpec(row(node('/r/c.ts')), ctx).left[3]).toEqual({ text: 'c.ts', shimmer: 'orange', dim: false, bold: true })
})

test('line changes column: an unchanged row shows no date or size, a changed one its counts, a new file its lines, a folder the sum', async () => {
  const ctx = context({
    column: 'diff',
    dirSizes: { '/r/src': 2048 },
    diff: { '/r/src/a.ts': { added: 3, removed: 1 }, '/r/src': { added: 3, removed: 1 } },
    newLines: { '/r/src/new.ts': 7, '/r/src': 7 },
  })
  const plain = rowSpec(row(node('/r/src/b.ts', 'file', { size: 10, mtime: 1_700_000_000_000 })), ctx)
  expect(text(plain.right)).toBe('  ')
  expect(text(plain.left)).toBe('  · b.ts')
  expect(text(rowSpec(row(node('/r/src/a.ts')), ctx).right)).toBe(' +3 -1  ')
  expect(text(rowSpec(row(node('/r/src/new.ts')), ctx).right)).toBe(' +7  ')
  expect(text(rowSpec(row(node('/r/src', 'dir')), ctx).right)).toBe(' +10 -1  ')
  const dated = context({ column: 'time', newLines: { '/r/src/new.ts': 7 } })
  expect(text(rowSpec(row(node('/r/src/new.ts', 'file', { mtime: 1_700_000_000_000 })), dated).right)).toMatch(/^ \d{4}-\d{2}-\d{2} \d{2}:\d{2} {2}$/)
})

test('the left edge: the folder that holds every drawn row, and the depth that draws with no indent', async () => {
  const file = (id: string, depth: number) => row(node(id), depth)
  expect(leftEdge([], '/r')).toEqual({ folder: '/r', leftDepth: 0 })
  expect(leftEdge([file('/r/a/b/c.ts', 2), file('/r/x.ts', 0)], '/r')).toEqual({ folder: '/r', leftDepth: 0 })
  expect(leftEdge([file('/r/a/b/c.ts', 2), file('/r/a/b/d.ts', 2)], '/r')).toEqual({ folder: '/r/a/b', leftDepth: 2 })
  // An open folder and the rows below it: the folder itself starts at the edge, under its parent's name.
  expect(leftEdge([row(node('/r/a/b', 'dir'), 1, true), file('/r/a/b/c.ts', 2)], '/r')).toEqual({ folder: '/r/a', leftDepth: 1 })
  // Rows in two folders with none directly inside the shared one keep one level of indent.
  expect(leftEdge([file('/r/a/b/c.ts', 2), file('/r/a/d/e.ts', 2)], '/r')).toEqual({ folder: '/r/a', leftDepth: 1 })
  expect(leftEdge([file('/r/a/b/c/d.ts', 3), row(node('/r/a/e', 'dir'), 1), file('/r/a/f.ts', 1)], '/r')).toEqual({ folder: '/r/a', leftDepth: 1 })
})

test('a row indents two columns per level below the left edge, and its name takes the columns the indent frees', async () => {
  const deep = row(node(`/r/a/b/c/d/${'n'.repeat(40)}.ts`), 4)
  const atRoot = rowSpec(deep, context({}, { width: 26 }))
  expect(atRoot.left[0]?.text).toBe(' '.repeat(8))
  expect(atRoot.left[3]?.text).toBe(`${'n'.repeat(9)}…`)
  const atEdge = rowSpec(deep, { ...context({}, { width: 26 }), leftDepth: 4 })
  expect(atEdge.left[0]?.text).toBe('')
  expect(atEdge.left[3]?.text).toBe(`${'n'.repeat(17)}…`)
  expect(rowSpec(deep, { ...context({}, { width: 26 }), leftDepth: 3 }).left[0]?.text).toBe('  ')
  expect(rowSpec(row(node('/r/a', 'dir')), { ...context(), leftDepth: 3 }).left[0]?.text).toBe('')
})

test('the row model: a note for an empty tree, pinned rows above a gap row, and a budget note when every row is drawn', async () => {
  const ctx = context()
  expect(rowModel(ctx, 0, [], [], false).map(r => text(r.left))).toEqual(['empty'])
  const a = row(node('/r/a'))
  const b = row(node('/r/b'))
  expect(rowModel(ctx, 5, [a], [b], false).map(r => r.id || text(r.left))).toEqual(['/r/a', '  ⋮', '/r/b'])
  const many = Array.from({ length: 2_000 }, (_, i) => row(node(`/r/${'f'.repeat(30)}${i}`)))
  const drawn = rowModel(ctx, many.length, [], many, true)
  expect(drawn.length).toBeLessThan(many.length)
  expect(text(drawn[drawn.length - 1]?.left ?? [])).toMatch(/^ {2}… \d+ more rows, collapse folders or use search$/)
  expect(rowModel(ctx, many.length, [], many, false)).toHaveLength(many.length)
})
