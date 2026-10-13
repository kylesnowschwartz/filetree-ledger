import type { Next, UiMessageArgument, UiScrollInput } from 'claude-code'

import type { FileNode } from '../../types'
import type { Io } from '../io'
import type { createOpener } from '../open/open'
import { inside } from '../paths/posix'
import type { createPreviewer } from '../preview/preview'
import type { createLister } from '../tree/listing'
import { visibleRows } from '../tree/model'
import { scrolledBy, scrolledTo, type Viewport } from './viewport'

const DOUBLE_MS = 450

// What a press can do that the hooks module still owns.
export type PaneActions = {
  pressHeader: (id: string) => Promise<void>
  sync: () => Promise<void>
  openNode: (n: FileNode) => Promise<void>
}

export type PaneInputDeps = {
  lister: ReturnType<typeof createLister>
  previewer: ReturnType<typeof createPreviewer>
  opener: ReturnType<typeof createOpener>
  viewport: Viewport
  // The pane's request id; messages for other panes pass on.
  pane: string
}

// The pane's pointer, key and wheel handling: header buttons, row presses, keys and the scroll bar.
export function createPaneInput(deps: PaneInputDeps) {
  const { lister, previewer, opener, viewport, pane } = deps

  async function copyPath(io: Pick<Io, 'tree' | 'ui'>, id: string, absolute: boolean, surface?: string): Promise<void> {
    const t = await io.tree.get()
    const text = !absolute && id !== t.root && inside(t.root, id) ? id.slice(t.root.endsWith('/') ? t.root.length : t.root.length + 1) : id
    const done = await io.ui.copy({ text, ...(surface ? { surface: surface as 'terminal' } : {}) })
    io.ui.toast(done.isCopied ? `Copied ${text}` : 'Could not copy the path')
  }

  async function toggle(io: Io, n: FileNode): Promise<void> {
    if (n.kind === 'dir' && !(await io.tree.get()).expanded.includes(n.id)) await lister.loadDirs(io, [n.id])
    await io.tree.patch(t => {
      const open = new Set(t.expanded)
      if (n.kind === 'dir') open.has(n.id) ? open.delete(n.id) : open.add(n.id)
      return { expanded: [...open], cursor: n.id, selected: n.kind === 'dir' ? t.selected : n.id }
    })
  }

  async function press(io: Io, actions: PaneActions, n: FileNode): Promise<void> {
    const now = await io.clock.now()
    const isDouble = viewport.lastPress.key === n.id && now - viewport.lastPress.at < DOUBLE_MS
    viewport.lastPress = { key: isDouble ? '' : n.id, at: now }
    if (!isDouble) {
      await toggle(io, n)
      return
    }
    await actions.openNode(n)
  }

  async function onMessage(io: Io, actions: PaneActions, e: UiMessageArgument, next: Next<'ui.message'>) {
    if (e.requestId === pane && e.element.startsWith('button-') && e.data && typeof e.data === 'object') {
      const id = e.element.slice('button-'.length)
      const data = e.data as { over?: unknown; press?: unknown }
      if (data.press) await actions.pressHeader(id)
      else if (data.over === true || viewport.hovered === id) {
        viewport.hovered = data.over === true ? id : ''
        void io.ui.redraw()
      }
      return {}
    }
    if (e.requestId !== pane || e.element !== 'rows' || !e.data || typeof e.data !== 'object') return next(e)
    const data = e.data as { press?: unknown; key?: unknown; ctrl?: unknown; shift?: unknown; scrollTo?: unknown; copy?: unknown }
    void actions.sync()
    const t = await io.tree.get()
    if (typeof data.copy === 'string') {
      await copyPath(io, data.copy, Boolean(data.shift), e.surface)
      return {}
    }
    if (typeof data.scrollTo === 'number') {
      const to = scrolledTo(viewport.view, data.scrollTo)
      if (to !== t.scroll) await io.tree.patch(() => ({ scroll: to }))
      return {}
    }
    if (typeof data.press === 'string') {
      const n = t.nodes.find(x => x.id === data.press)
      if (!n) return {}
      if (t.scroll === null) await io.tree.patch(() => ({ scroll: viewport.view.from }))
      if (data.ctrl || data.shift) await actions.openNode(n)
      else await press(io, actions, n)
      return {}
    }
    if (typeof data.key !== 'string') return {}
    if (t.preview) {
      const page = Math.max(1, previewer.rows() - 2)
      const by: Record<string, number> = { up: -1, k: -1, down: 1, j: 1, pageup: -page, pagedown: page, home: -Infinity, end: Infinity }
      if (data.key === 'left' || data.key === 'h') await previewer.close(io)
      else if (data.key in by) await previewer.scroll(io, by[data.key] ?? 0)
      return {}
    }
    const rows = visibleRows(t)
    const at = rows.findIndex(r => r.node.id === t.cursor)
    const cur = rows[at]?.node
    const move = (d: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, (at < 0 ? 0 : at) + d))]
      return target ? io.tree.patch(() => ({ cursor: target.node.id, scroll: null })) : Promise.resolve()
    }
    if (data.key === 'up' || data.key === 'k') await move(-1)
    else if (data.key === 'down' || data.key === 'j') await move(1)
    else if (data.key === 'pageup') await move(-10)
    else if (data.key === 'pagedown') await move(10)
    else if (data.key === 'home') await move(-rows.length)
    else if (data.key === 'end') await move(rows.length)
    else if (cur && (data.key === 'y' || data.key === 'Y')) await copyPath(io, cur.id, data.key === 'Y' || Boolean(data.shift), e.surface)
    else if (cur && (data.key === 'right' || data.key === 'l') && cur.kind === 'dir' && !t.expanded.includes(cur.id)) await toggle(io, cur)
    else if (cur && (data.key === 'left' || data.key === 'h')) {
      if (cur.kind === 'dir' && t.expanded.includes(cur.id)) await toggle(io, cur)
      else if (cur.parent !== t.root) await io.tree.patch(() => ({ cursor: cur.parent }))
    } else if (cur && data.key === 'return') await (cur.kind !== 'dir' ? actions.openNode(cur) : toggle(io, cur))
    else if (cur && (data.key === ' ' || data.key === 'space')) await (cur.kind !== 'dir' && (await io.os()) === 'darwin' ? opener.quickLook(io, cur.id) : toggle(io, cur))
    return {}
  }

  async function onScroll(io: Io, e: UiScrollInput, next: Next<'ui.scroll'>) {
    if (viewport.nativeScroll) return next(e)
    const t = await io.tree.get()
    if (t.preview) {
      await previewer.scroll(io, Math.sign(e.by) * Math.max(3, Math.abs(e.by)))
      return {}
    }
    const to = scrolledBy(viewport.view, t.scroll, e.by)
    if (to !== t.scroll) await io.tree.patch(() => ({ scroll: to }))
    return {}
  }

  return { onMessage, onScroll }
}
