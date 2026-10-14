import { expect, test } from 'claude-code/testing'

import { age, formatSize, nextColumn, replaceChildren, toNodes } from '../hooks/tree/model'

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

test('formatSize: bytes, binary units, one decimal under 100, ? for unknown', async () => {
  expect(formatSize(0)).toBe('0 B')
  expect(formatSize(1023)).toBe('1023 B')
  expect(formatSize(1536)).toBe('1.5 K')
  expect(formatSize(412 * 1024)).toBe('412 K')
  expect(formatSize(6.2 * 1024 * 1024)).toBe('6.2 M')
  expect(formatSize(-1)).toBe('?')
})

test('age: now, minutes, hours and days, then the day past a week and the year past a year', async () => {
  const now = new Date(2026, 9, 12, 10, 42).getTime()
  const ago = (s: number) => now - s * 1000
  expect(age(0, now)).toBe('')
  expect(age(ago(30), now)).toBe('now')
  expect(age(now + 20_000, now)).toBe('now')
  expect(age(ago(12 * 60), now)).toBe('12m')
  expect(age(ago(3600 - 1), now)).toBe('59m')
  expect(age(ago(3 * 3600 + 59), now)).toBe('3h')
  expect(age(ago(5 * 86_400), now)).toBe('5d')
  expect(age(new Date(2026, 9, 3, 9).getTime(), now)).toBe('Oct 3')
  expect(age(new Date(2025, 10, 20).getTime(), now)).toBe('Nov 20')
  expect(age(new Date(2025, 9, 9).getTime(), now)).toBe('2025')
  expect(age(new Date(2027, 0, 1).getTime(), now)).toBe('Jan 1')
})

test('the size button cycles the column from dates or ages to sizes to line changes and back', async () => {
  expect(nextColumn('time')).toBe('size')
  expect(nextColumn('size')).toBe('diff')
  expect(nextColumn('diff')).toBe('time')
})
