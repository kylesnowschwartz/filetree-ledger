import { expect, test } from 'claude-code/testing'

import { keepTop, keepWindow, placeRows, roomFor, scrollBar, scrolledBy, scrolledTo } from '../hooks/pane/viewport'
import { emptyTree, type Row } from '../hooks/tree/model'

const row = (id: string): Row => ({ node: { id, parent: '/r', name: id.slice(3), kind: 'file', hidden: false, mtime: 0, size: 0, loaded: false }, depth: 0, open: false })
const rows = Array.from({ length: 30 }, (_, i) => row(`/r/${String(i).padStart(2, '0')}`))
const ids = (list: Row[]) => list.map(r => r.node.id.slice(3))
const none = () => false

test('room: every row when the engine scrolls the body, else the body less its fixed lines, at least five', async () => {
  expect(roomFor(30, 20, 3, true)).toBe(30)
  expect(roomFor(0, 20, 3, true)).toBe(1)
  expect(roomFor(30, 20, 3, false)).toBe(17)
  expect(roomFor(30, undefined, 3, false)).toBe(37)
  expect(roomFor(30, 4, 3, false)).toBe(5)
})

test('the window centres the focused row and stops at either end', async () => {
  const at = (focus: string) => placeRows(rows, { room: 10, focus, isLit: none, following: false, pinning: false, scroll: null })
  expect(at('/r/15')).toMatchObject({ from: 10, max: 20 })
  expect(ids(at('/r/15').shown)).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18', '19'])
  expect(at('/r/02').from).toBe(0)
  expect(at('/r/29').from).toBe(20)
  expect(at('/r/missing').from).toBe(0)
})

test('a chosen scroll position wins, is clamped, and drops pinned rows', async () => {
  const lit = (id: string) => id === '/r/01'
  const placed = placeRows(rows, { room: 10, focus: '/r/25', isLit: lit, following: true, pinning: true, scroll: 99 })
  expect(placed.from).toBe(20)
  expect(placed.pinned).toEqual([])
  expect(placed.shown).toHaveLength(10)
})

test('while following a flash, the window starts just above the first flashed row when the focus fits below it', async () => {
  const lit = (id: string) => id === '/r/12' || id === '/r/15'
  const placed = placeRows(rows, { room: 10, focus: '/r/15', isLit: lit, following: true, pinning: true, scroll: null })
  expect(placed.from).toBe(11)
  expect(placed.pinned).toEqual([])
})

test('flashed rows above the window are pinned, at most a third of the room', async () => {
  const lit = (id: string) => ['/r/01', '/r/02', '/r/03', '/r/04', '/r/28'].includes(id)
  const placed = placeRows(rows, { room: 9, focus: '/r/28', isLit: lit, following: true, pinning: true, scroll: null })
  expect(ids(placed.pinned)).toEqual(['02', '03', '04'])
  expect(placed.from + placed.shown.length).toBe(30)
  expect(placed.shown.length).toBe(6)
  const unpinned = placeRows(rows, { room: 9, focus: '/r/28', isLit: lit, following: true, pinning: false, scroll: null })
  expect(unpinned.pinned).toEqual([])
})

test('scroll bar: the thumb is the shown share of the drawn rows, at the window position', async () => {
  expect(scrollBar(10, 10, 30, 0, 20)).toEqual({ pos: 0, size: 3 })
  expect(scrollBar(10, 10, 30, 20, 20)).toEqual({ pos: 7, size: 3 })
  expect(scrollBar(10, 10, 30, 10, 0)).toEqual({ pos: 0, size: 3 })
  expect(scrollBar(10, 0, 30, 0, 20).size).toBe(1)
})

test('wheel and drag positions: three rows a turn at least, clamped to the view', async () => {
  const view = { from: 5, max: 20 }
  expect(scrolledBy(view, null, 1)).toBe(8)
  expect(scrolledBy(view, 10, -5)).toBe(5)
  expect(scrolledBy(view, 19, 4)).toBe(20)
  expect(scrolledBy(view, 1, -1)).toBe(0)
  expect(scrolledTo(view, 0.5)).toBe(10)
  expect(scrolledTo(view, 2)).toBe(20)
  expect(scrolledTo(view, -1)).toBe(0)
})

test('keepTop holds the top row when folders open above it, and lets go while following Claude', async () => {
  const dir = (id: string, loaded = true) => ({ id, parent: id.slice(0, id.lastIndexOf('/')) || '/', name: id.slice(id.lastIndexOf('/') + 1), kind: 'dir' as const, hidden: false, mtime: 0, size: 0, loaded })
  const file = (id: string) => ({ ...dir(id), kind: 'file' as const, loaded: false })
  const t = { ...emptyTree('/r'), nodes: [dir('/r/a'), file('/r/a/x'), file('/r/a/y'), file('/r/b'), file('/r/c')] }
  expect(keepTop(t, ['/r/a'], true, 0)).toEqual({ scroll: null })
  expect(keepTop(t, ['/r/a'], false, 1)).toEqual({ scroll: 3 })
  expect(keepTop({ ...t, scroll: 2 }, ['/r/a'], false, 0)).toEqual({ scroll: 4 })
  expect(keepTop(t, [], false, 9)).toEqual({})
})

test('keepWindow holds the drawn first row when a followed flash clears, only where the pane scrolls itself and no position was chosen', async () => {
  const t = emptyTree('/r')
  expect(keepWindow(t, true, false, 12)).toEqual({ scroll: 12 })
  expect(keepWindow({ ...t, scroll: 4 }, true, false, 12)).toEqual({})
  expect(keepWindow(t, false, false, 12)).toEqual({})
  expect(keepWindow(t, true, true, 0)).toEqual({})
})
