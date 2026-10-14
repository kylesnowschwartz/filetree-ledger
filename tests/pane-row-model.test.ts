import { expect, test } from 'claude-code/testing'

import type { FileNode } from '../types'
import { TONES } from '../hooks/flash/tones'
import { GIT_COLOR } from '../hooks/glyphs/icons'
import { ADD_COLOR, clean, countSegs, DEL_COLOR, focusOf, rowContext, rowModel, rowSpec } from '../hooks/pane/row-model'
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

test('a folder row shows its caret and counts; an ignored file is muted with the ignored badge', async () => {
  const ctx = context({ counts: { '/r/src': { added: 1, modified: 2, deleted: 0 } }, ignored: ['/r/dist'] })
  const dir = rowSpec(row(node('/r/src', 'dir'), 0, true), ctx)
  expect(text(dir.left)).toBe('▾ ■ src')
  expect(text(dir.right)).toBe(' ?:1 M:2')
  const ignored = rowSpec(row(node('/r/dist/x.js')), ctx)
  expect(ignored.left[3]).toMatchObject({ color: theme.muted })
  expect(text(ignored.right)).toBe(' ⊘')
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
