import type { FileNode, FileTree } from '../../types'
import { ancestorsOf, dirname, inside, join } from '../paths/posix'

export type Entry = { name: string; kind: 'file' | 'dir' | 'other'; mtimeMs: number; size: number; isLink: boolean }
export type Row = {
  node: FileNode
  depth: number
  open: boolean
  // A row that joins a run of folders: the run's names as a path, ending in the row's node.
  path?: string
  // The folder that holds a joined row's first folder.
  within?: string
  // The deepest folder of the row that hides its quiet rows.
  hides?: string
}

// The folder a row sits in.
export function holderOf(r: Row): string {
  return r.within ?? r.node.parent
}

// The id of the header row that shows the git branch; it is not a path.
export const BRANCH_ROW = '#branch'

// The layout of the trees this build stores.
export const TREE_SHAPE = 10

// A folder with this many quiet rows hides them.
const QUIET_LIMIT = 1

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function emptyTree(root: string): FileTree {
  return {
    shape: TREE_SHAPE,
    root,
    nodes: [],
    expanded: [],
    cursor: '',
    selected: '',
    showHidden: true,
    git: {},
    folderStatus: {},
    diff: {},
    newLines: {},
    ignored: [],
    untrackedDirs: [],
    top: '',
    prefix: '',
    repos: [],
    branch: null,
    counts: {},
    flash: null,
    trace: [],
    touchedOnly: true,
    showsAll: [],
    scroll: null,
  }
}

// The tree a stored value holds, with any missing key filled in. A tree of another layout reads
// as an empty tree on its root that keeps the person's choice to hide hidden files, where that is
// a boolean.
export function storedTree(value: FileTree | undefined): FileTree {
  if (value && value.shape !== TREE_SHAPE) {
    const fresh = emptyTree(typeof value.root === 'string' ? value.root : '')
    return { ...fresh, showHidden: typeof value.showHidden === 'boolean' ? value.showHidden : fresh.showHidden }
  }
  return { ...emptyTree(''), ...value }
}

export function openDirs(t: FileTree): string[] {
  const open = new Set(t.expanded)
  return t.nodes.filter(n => n.kind === 'dir' && n.loaded && open.has(n.id)).map(n => n.id)
}

export function dropBelow(nodes: FileNode[], dirs: string[]): FileNode[] {
  if (dirs.length === 0) return nodes
  const under = (id: string) => dirs.some(d => id !== d && inside(d, id))
  const gone = new Set(dirs)
  return nodes.filter(n => !under(n.id)).map(n => (gone.has(n.id) && n.loaded ? { ...n, loaded: false } : n))
}

export function toNodes(dir: string, list: Entry[]): FileNode[] {
  return list
    .map(e => ({
      id: join(dir, e.name),
      parent: dir,
      name: e.name,
      kind: e.isLink ? ('link' as const) : e.kind === 'dir' ? ('dir' as const) : ('file' as const),
      hidden: e.name.startsWith('.'),
      mtime: e.mtimeMs,
      size: e.size,
      loaded: false,
    }))
    .sort((a, b) => (a.kind === 'dir' ? 0 : 1) - (b.kind === 'dir' ? 0 : 1) || collator.compare(a.name, b.name))
}

export function replaceChildren(nodes: FileNode[], listed: Map<string, FileNode[]>): FileNode[] {
  if (listed.size === 0) return nodes
  const keep = new Map<string, FileNode>()
  for (const n of nodes) if (listed.has(n.parent)) keep.set(n.id, n)
  const freshIds = new Set<string>()
  for (const kids of listed.values()) for (const k of kids) freshIds.add(k.id)
  const gone = new Set([...keep.keys()].filter(id => !freshIds.has(id)))
  const under = (id: string) => {
    if (gone.size === 0) return false
    for (let dir = dirname(id), prev = id; dir !== prev; prev = dir, dir = dirname(dir)) if (gone.has(dir)) return true
    return false
  }
  const fresh: FileNode[] = []
  for (const kids of listed.values()) {
    for (const k of kids) {
      if (under(k.id)) continue
      const old = keep.get(k.id)
      fresh.push(old && old.kind === 'dir' && k.kind === 'dir' ? { ...k, loaded: old.loaded } : k)
    }
  }
  const out = nodes.filter(n => !listed.has(n.parent) && !under(n.id))
  return [...out.map(n => (listed.has(n.id) ? { ...n, loaded: true } : n)), ...fresh]
}

// The rows of the open folders, top to bottom. Once a file in the tree is lit or traced, and while
// touchedOnly is true, a folder with QUIET_LIMIT or more quiet rows hides them, unless it is in
// showsAll. A row is quiet when it has no git status letter and is none of these, nor above one of
// them: a lit or traced file, the cursor row, the selected file, an open folder in showsAll. A
// folder whose one shown row is an open folder joins it on one row, which stands for the deepest
// folder.
export function visibleRows(t: FileTree): Row[] {
  const kids = new Map<string, FileNode[]>()
  const present = new Set<string>()
  for (const n of t.nodes) {
    if (!t.showHidden && n.hidden) continue
    present.add(n.id)
    const list = kids.get(n.parent)
    if (list) list.push(n)
    else kids.set(n.parent, [n])
  }
  const touched = [...(t.flash?.bright ?? []), ...t.trace.map(e => e.id)].filter(id => present.has(id))
  const hiding = t.touchedOnly && touched.length > 0
  const loud = new Set<string>()
  const full = new Set(t.showsAll)
  const open = new Set(t.expanded)
  if (hiding) for (const id of [...touched, t.cursor, t.selected, ...t.showsAll.filter(dir => open.has(dir))]) if (id) for (const a of [id, ...ancestorsOf(id, t.root)]) loud.add(a)
  const isQuiet = (n: FileNode) => !loud.has(n.id) && !t.git[n.id] && !t.folderStatus[n.id]
  const shownIn = (dir: string): { list: FileNode[]; hides: boolean } => {
    const all = kids.get(dir) ?? []
    if (!hiding || full.has(dir)) return { list: all, hides: false }
    const loudOnes = all.filter(n => !isQuiet(n))
    return all.length - loudOnes.length >= QUIET_LIMIT ? { list: loudOnes, hides: true } : { list: all, hides: false }
  }
  const rows: Row[] = []
  const walk = (list: FileNode[], dir: string, depth: number) => {
    for (const first of list) {
      const isOpen = first.kind === 'dir' && open.has(first.id)
      const names = [first.name]
      let n = first
      let inner = isOpen ? shownIn(n.id) : null
      let hides = inner?.hides ? n.id : ''
      while (inner && inner.list.length === 1) {
        const only = inner.list[0]
        if (!only || only.kind !== 'dir' || !open.has(only.id)) break
        n = only
        names.push(n.name)
        inner = shownIn(n.id)
        if (inner.hides) hides = n.id
      }
      rows.push({ node: n, depth, open: isOpen, ...(names.length > 1 ? { path: names.join('/'), within: dir } : {}), ...(hides ? { hides } : {}) })
      if (inner) walk(inner.list, n.id, depth + 1)
    }
  }
  walk(shownIn(t.root).list, t.root, 0)
  return rows
}
