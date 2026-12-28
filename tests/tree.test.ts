import { expect, test } from 'claude-code/testing'

import type { FileNode, FileTree } from '../types'
import { TRACE_LIMIT, TRACE_MS, withTouched } from '../hooks/flash/trace'
import { emptyTree, replaceChildren, toNodes, visibleRows } from '../hooks/tree/model'

const at = (id: string, kind: FileNode['kind'] = 'file'): FileNode => ({ id, parent: id.slice(0, id.lastIndexOf('/')), name: id.slice(id.lastIndexOf('/') + 1), kind, hidden: false, mtime: 0, size: 0, loaded: kind === 'dir' })
const files = (dir: string, names: string[]) => names.map(n => at(`${dir}/${n}`))
// /r holds four files and the folder a; a holds three files and the folder b; b holds four files.
const tree = (over: Partial<FileTree> = {}): FileTree => ({
  ...emptyTree('/r'),
  nodes: [at('/r/a', 'dir'), ...files('/r', ['w', 'x', 'y', 'z']), at('/r/a/b', 'dir'), ...files('/r/a', ['p', 'q', 's']), ...files('/r/a/b', ['f', 'g', 'h', 'i'])],
  expanded: ['/r/a', '/r/a/b'],
  ...over,
})
const drawn = (t: FileTree) => visibleRows(t).map(r => `${'  '.repeat(r.depth)}${r.path ?? r.node.name}${r.hides ? ' ⋯' : ''}`)
const touch = (id: string) => ({ id, tone: 'purple' as const, at: 0 })

test('before the first touch every row of the open folders shows', async () => {
  expect(drawn(tree()).length).toBe(13)
  // A lit branch row or a trace of a file the tree does not hold hides nothing.
  expect(drawn(tree({ flash: { bright: ['#branch'], dimmed: [], tones: {}, steady: [] }, trace: [touch('/r/gone')] })).length).toBe(13)
})

test('after a touch a folder hides its quiet rows, and a folder left with one open folder joins it', async () => {
  const t = tree({ trace: [touch('/r/a/b/g')] })
  expect(drawn(t)).toEqual(['a/b ⋯', '  g'])
  const [joined, file] = visibleRows(t)
  expect(joined).toMatchObject({ depth: 0, open: true, within: '/r', hides: '/r/a/b' })
  expect(joined?.node.id).toBe('/r/a/b')
  expect(file?.depth).toBe(1)
  // A lit file counts as a traced one does.
  expect(drawn(tree({ flash: { bright: ['/r/a/b/g'], dimmed: ['/r/a', '/r/a/b'], tones: {}, steady: [] } }))).toEqual(['a/b ⋯', '  g'])
})

test('a git letter, the cursor and the selected file keep a row', async () => {
  const t = tree({ trace: [touch('/r/a/b/g')], git: { '/r/x': 'M' }, cursor: '/r/a/q', selected: '/r/a/b/i' })
  expect(drawn(t)).toEqual(['a ⋯', '  b ⋯', '    g', '    i', '  q', 'x'])
  expect(drawn(tree({ trace: [touch('/r/w')], folderStatus: { '/r/a': 'M' }, expanded: [] }))).toEqual(['a', 'w'])
})

test('a folder in the show-all list shows every row and stays in sight, as does every folder when touched-only is off', async () => {
  const t = tree({ trace: [touch('/r/a/b/g')] })
  // The joined row keeps its mark while a, the other folder it stands for, hides rows.
  expect(drawn({ ...t, showsAll: ['/r/a/b'] })).toEqual(['a/b ⋯', '  f', '  g', '  h', '  i'])
  expect(drawn({ ...t, showsAll: ['/r/a'] })).toEqual(['a', '  b ⋯', '    g', '  p', '  q', '  s'])
  expect(drawn(tree({ trace: [touch('/r/w')], showsAll: ['/r/a/b'] }))).toEqual(['a/b ⋯', '  f', '  g', '  h', '  i', 'w'])
  expect(drawn({ ...t, touchedOnly: false }).length).toBe(13)
})

test('folders that hold one open folder each share a row in every view; the row names the path', async () => {
  const t: FileTree = { ...emptyTree('/r'), nodes: [at('/r/a', 'dir'), at('/r/a/b', 'dir'), at('/r/a/b/c', 'dir'), at('/r/a/b/c/f'), at('/r/k')], expanded: ['/r/a', '/r/a/b'] }
  expect(drawn(t)).toEqual(['a/b', '  c', 'k'])
  expect(drawn({ ...t, expanded: ['/r/a', '/r/a/b', '/r/a/b/c'] })).toEqual(['a/b/c', '  f', 'k'])
})

test('the trace: a touched file moves to the end, a read keeps a write tone, a touch ten minutes later drops the older files, and at most forty stay', async () => {
  const trace = withTouched([], { '/r/a': 'orange', '/r/b': 'purple' }, 1_000)
  expect(trace).toEqual([{ id: '/r/a', tone: 'orange', at: 1_000 }, { id: '/r/b', tone: 'purple', at: 1_000 }])
  const later = withTouched(trace, { '/r/a': 'purple' }, 5_000)
  expect(later).toEqual([{ id: '/r/b', tone: 'purple', at: 1_000 }, { id: '/r/a', tone: 'orange', at: 5_000 }])
  expect(withTouched(later, { '/r/b': 'green' }, 6_000).at(-1)).toEqual({ id: '/r/b', tone: 'green', at: 6_000 })
  expect(withTouched(later, {}, 1_000 + TRACE_MS * 9)).toEqual(later)
  expect(withTouched(later, { '/r/c': 'purple' }, 1_000 + TRACE_MS - 1).map(e => e.id)).toEqual(['/r/b', '/r/a', '/r/c'])
  expect(withTouched(later, { '/r/c': 'purple' }, 1_000 + TRACE_MS).map(e => e.id)).toEqual(['/r/a', '/r/c'])
  const many = Object.fromEntries(Array.from({ length: TRACE_LIMIT + 5 }, (_, i) => [`/r/f${i}`, 'purple' as const]))
  const full = withTouched(later, many, 7_000)
  expect(full.length).toBe(TRACE_LIMIT)
  expect(full[0]?.id).toBe('/r/f5')
})

test('replacing many folders in one batch keeps unchanged nodes and drops what vanished', async () => {
  const dir = (id: string, loaded: boolean) => ({ id, parent: id.slice(0, id.lastIndexOf('/')) || '/', name: id.slice(id.lastIndexOf('/') + 1), kind: 'dir' as const, hidden: false, mtime: 0, size: 0, loaded })
  const file = (id: string) => ({ ...dir(id, false), kind: 'file' as const })
  const nodes = [dir('/r/a', true), dir('/r/b', true), file('/r/a/x'), dir('/r/b/y', true), file('/r/b/y/z')]
  const out = replaceChildren(nodes, new Map([
    ['/r/a', toNodes('/r/a', [{ name: 'w', kind: 'file', mtimeMs: 0, size: 0, isLink: false }])],
    ['/r/b', []],
    ['/r/b/y', toNodes('/r/b/y', [{ name: 'z', kind: 'file', mtimeMs: 0, size: 0, isLink: false }])],
  ]))
  expect(out.map(n => n.id).sort()).toEqual(['/r/a', '/r/a/w', '/r/b'])
  expect(out.find(n => n.id === '/r/b')?.loaded).toBe(true)
})
