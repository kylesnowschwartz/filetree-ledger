import type { Next, UiMessageArgument, UiScrollInput } from 'claude-code'

import type { FileNode } from '../../types'
import type { Io } from '../io'
import { inside } from '../paths/posix'
import type { createLister } from '../tree/listing'
import { visibleRows } from '../tree/model'
import { scrolledBy, scrolledTo, type Viewport } from './viewport'

// What a press can do that the hooks module still owns.
export type PaneActions = {
  pressHeader: (id: string) => Promise<void>
  sync: () => Promise<void>
}

export type PaneInputDeps = {
  lister: ReturnType<typeof createLister>
  viewport: Viewport
  // The pane's request id; messages for other panes pass on.
  pane: string
}

// The pane's pointer, key and wheel handling: header buttons, row presses, keys and the scroll bar.
export function createPaneInput(deps: PaneInputDeps) {
  const { lister, viewport, pane } = deps

  async function copyPath(io: Pick<Io, 'tree' | 'ui'>, id: string, absolute: boolean, surface?: string): Promise<void> {
    const t = await io.tree.get()
    const text = !absolute && id !== t.root && inside(t.root, id) ? id.slice(t.root.endsWith('/') ? t.root.length : t.root.length + 1) : id
    const done = await io.ui.copy({ text, ...(surface ? { surface: surface as 'terminal' } : {}) })
    io.ui.toast(done.isCopied ? `Copied ${text}` : 'Could not copy the path')
  }

  // A press on a file moves the cursor to it; a press on the cursor's file clears the cursor. A press on a closed folder opens it with every row shown; on an
  // open row that hides rows it shows the rows of the deepest folder that hides some, unless shut
  // is true; on any other open folder it closes the folder.
  async function toggle(io: Io, n: FileNode, shut = false): Promise<void> {
    if (n.kind === 'dir' && !(await io.tree.get()).expanded.includes(n.id)) await lister.loadDirs(io, [n.id])
    await io.tree.patch(t => {
      if (n.kind !== 'dir') return { cursor: t.cursor === n.id ? '' : n.id }
      const open = new Set(t.expanded)
      const full = new Set(t.showsAll)
      const hider = shut ? undefined : visibleRows(t).find(r => r.node.id === n.id)?.hides
      if (!open.has(n.id)) {
        open.add(n.id)
        full.add(n.id)
      } else if (hider) full.add(hider)
      else {
        open.delete(n.id)
        full.delete(n.id)
      }
      return { expanded: [...open], showsAll: [...full], cursor: n.id }
    })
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
      await toggle(io, n)
      return {}
    }
    if (typeof data.key !== 'string') return {}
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
      if (cur.kind === 'dir' && t.expanded.includes(cur.id)) await toggle(io, cur, true)
      else if (cur.parent !== t.root) await io.tree.patch(() => ({ cursor: cur.parent }))
    } else if (cur && (data.key === 'return' || data.key === ' ' || data.key === 'space')) await toggle(io, cur)
    return {}
  }

  async function onScroll(io: Io, e: UiScrollInput, next: Next<'ui.scroll'>) {
    if (viewport.nativeScroll) return next(e)
    const t = await io.tree.get()
    const to = scrolledBy(viewport.view, t.scroll, e.by)
    if (to !== t.scroll) await io.tree.patch(() => ({ scroll: to }))
    return {}
  }

  return { onMessage, onScroll }
}
