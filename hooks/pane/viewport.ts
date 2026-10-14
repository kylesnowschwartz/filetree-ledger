import type { FileTree } from '../../types'
import { type Row, visibleRows } from '../tree/model'

// Where the tree's rows sit in the pane: the first row drawn and the furthest it can scroll.
export type View = { from: number; max: number }

export type Placement = View & {
  // Flashed rows above the window, kept in sight above a gap row.
  pinned: Row[]
  shown: Row[]
}

// Rows the pane has for the tree: every row when the engine scrolls the body, else the body less its fixed lines.
export function roomFor(rowCount: number, bodyRows: number | undefined, fixed: number, nativeScroll: boolean): number {
  return nativeScroll ? Math.max(1, rowCount) : Math.max(5, (bodyRows ?? 40) - fixed)
}

// The window around the focused row, or around the first flashed row while the view follows a flash,
// with flashed rows above it pinned; a scroll position the person chose wins and drops the pins.
export function placeRows(rows: Row[], o: { room: number; focus: string; isLit: (id: string) => boolean; following: boolean; pinning: boolean; scroll: number | null }): Placement {
  const { room, isLit } = o
  const at = Math.max(0, rows.findIndex(r => r.node.id === o.focus))
  const lit = o.following ? rows.findIndex(r => isLit(r.node.id)) : -1
  const cap = Math.max(1, Math.floor(room / 3))
  let from = Math.max(0, Math.min(lit >= 0 && at - lit < room - 2 ? Math.max(0, lit - 1) : at - Math.floor(room / 2), rows.length - room))
  let pinned = o.pinning ? rows.slice(0, from).filter(r => isLit(r.node.id)).slice(-cap) : []
  if (pinned.length) {
    const rest = Math.max(3, room - pinned.length)
    from = Math.max(0, Math.min(at - Math.floor(rest / 2), rows.length - rest))
    pinned = rows.slice(0, from).filter(r => isLit(r.node.id)).slice(-cap)
  }
  const max = Math.max(0, rows.length - room)
  if (o.scroll !== null) {
    from = Math.max(0, Math.min(o.scroll, max))
    pinned = []
  }
  const shown = rows.slice(from, from + room - pinned.length)
  return { from, max, pinned, shown }
}

// The scroll bar thumb over the drawn rows, for a window that does not show every row.
export function scrollBar(drawn: number, shown: number, rowCount: number, from: number, max: number): { pos: number; size: number } {
  const size = Math.max(1, Math.round((drawn * shown) / Math.max(1, rowCount)))
  return { pos: max ? Math.round((from / max) * (drawn - size)) : 0, size }
}

// The scroll position after a wheel turn of by rows, at least three rows per turn.
export function scrolledBy(view: View, scroll: number | null, by: number): number {
  return Math.max(0, Math.min(view.max, (scroll ?? view.from) + Math.sign(by) * Math.max(3, Math.abs(by))))
}

// The scroll position a drag on the scroll bar points at, as a fraction of the track.
export function scrolledTo(view: View, fraction: number): number {
  return Math.round(Math.max(0, Math.min(1, fraction)) * view.max)
}

// The scroll position that keeps the top row in place when folders open above or below it;
// a view that follows Claude drops the position instead.
export function keepTop(cur: FileTree, expanded: string[], followClaude: boolean, viewFrom: number): Partial<FileTree> {
  if (followClaude) return { scroll: null }
  const top = visibleRows(cur)[cur.scroll ?? viewFrom]?.node.id
  const at = top ? visibleRows({ ...cur, expanded }).findIndex(r => r.node.id === top) : -1
  return at < 0 ? {} : { scroll: at }
}

// The scroll position that holds the window on its drawn first row when a flash the view followed
// clears, where the pane scrolls itself; a position the person chose stays.
export function keepWindow(cur: FileTree, followClaude: boolean, nativeScroll: boolean, viewFrom: number): Partial<FileTree> {
  return followClaude && !nativeScroll && cur.scroll === null ? { scroll: viewFrom } : {}
}

// What the pane's render and input handlers share between calls: the placed window, whether the
// engine scrolls the body, the header button under the pointer, and the last row press.
export type Viewport = { view: View; nativeScroll: boolean; hovered: string; lastPress: { key: string; at: number } }

export function createViewport(): Viewport {
  return { view: { from: 0, max: 0 }, nativeScroll: false, hovered: '', lastPress: { key: '', at: 0 } }
}
