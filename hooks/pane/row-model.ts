import type { FileCounts, FileTree, GitLetter, Theme, Tone } from '../../types'
import { TONES } from '../flash/tones'
import { CHEVRON_CLOSED, CHEVRON_OPEN, fileIcon, GIT_COLOR } from '../glyphs/icons'
import { dirname, inside, underAny } from '../paths/posix'
import type { RowSpec, Seg } from '../rows'
import { BRANCH_ROW, holderOf, type Row } from '../tree/model'

const ROWS_BUDGET = 80_000
export const ADD_COLOR = '#98c379'
export const DEL_COLOR = '#e06c75'

// What drawing one tree row depends on beyond the row itself.
export type RowContext = {
  t: FileTree
  theme: Theme
  unicode: boolean
  width: number
  // The depth of the rows that draw with no indent.
  leftDepth: number
  bright: Set<string>
  dimmed: Set<string>
  steady: Set<string>
  // The tone of each traced file.
  traced: Map<string, Tone>
  ignored: Set<string>
  untracked: Set<string>
}

export function rowContext(t: FileTree, o: Pick<RowContext, 'theme' | 'unicode' | 'width'>): RowContext {
  return {
    t,
    ...o,
    leftDepth: 0,
    bright: new Set(t.flash?.bright),
    dimmed: new Set(t.flash?.dimmed),
    steady: new Set(t.flash?.steady),
    traced: new Map(t.trace.map(e => [e.id, e.tone])),
    ignored: new Set(t.ignored),
    untracked: new Set(t.untrackedDirs),
  }
}

// The row the window centres on: the last flashed file in the tree's folder while the view follows
// Claude, else the cursor.
export function focusOf(t: FileTree, followClaude: boolean): string {
  return followClaude && t.flash ? ([...t.flash.bright].reverse().find(id => id !== BRANCH_ROW && inside(t.root, id)) ?? t.cursor) : t.cursor
}

export function clean(segs: Seg[]): Seg[] {
  for (const seg of segs) for (const k of Object.keys(seg) as (keyof Seg)[]) if (seg[k] === undefined) delete seg[k]
  return segs
}

// A folder's new, modified and deleted file counts.
export function countSegs(c: FileCounts | undefined, theme: Theme): Seg[] {
  if (!c) return []
  const out: Seg[] = []
  if (c.added > 0) out.push({ text: ` ?:${c.added}`, color: GIT_COLOR['?'] ?? ADD_COLOR })
  if (c.modified > 0) out.push({ text: ` M:${c.modified}`, color: GIT_COLOR.M ?? '#e5c07b' })
  if (c.deleted > 0) out.push({ text: ` D:${c.deleted}`, color: theme.urgent })
  return out
}

// A joined row's path cut to cols columns: the start of the path, then the last folder. The last
// folder is whole where that leaves the first folder half the columns or more; else each gets half.
export function fitPath(path: string, cols: number): string {
  if (path.length <= cols) return path
  const room = cols - 2
  if (room < 4) return '…' + path.slice(1 - cols)
  const last = path.slice(path.lastIndexOf('/') + 1)
  const head = Math.max(room - last.length, Math.min(path.indexOf('/'), Math.floor(room / 2)))
  const tail = room - head
  return `${path.slice(0, head)}…/${last.length > tail ? last.slice(0, tail - 1) + '…' : last}`
}

export function rowSpec(r: Row, ctx: RowContext): RowSpec {
  const { t, theme, unicode, width, leftDepth, bright, dimmed, steady, traced, ignored, untracked } = ctx
  const n = r.node
  const own = t.git[n.id]
  const status = own ?? (underAny(dirname(n.id), untracked, t.root) ? '?' : undefined)
  // A folder is coloured by its folder letter, open or closed; it shows the letter and its line totals only while closed.
  const mark = n.kind === 'dir' ? (t.folderStatus[n.id] ?? status) : status
  const isIgnored = !mark && underAny(n.id, ignored, t.root)
  const colorOf = (l: GitLetter | undefined) => (l === 'D' || l === 'U' ? theme.urgent : l ? (GIT_COLOR[l] ?? theme.muted) : undefined)
  const gitColor = colorOf(mark)
  const shut = n.kind !== 'dir' || !r.open
  const letter = shut ? mark : undefined
  const isBright = bright.has(n.id)
  const isDim = !isBright && dimmed.has(n.id)
  const tone = t.flash?.tones[n.id] ?? 'orange'
  const iconColor = isIgnored ? theme.muted : (gitColor ?? (n.hidden ? theme.muted : n.kind === 'dir' ? theme.accent : theme.muted))
  const nameColor = isIgnored ? theme.muted : (gitColor ?? (n.hidden ? theme.muted : theme.fg || undefined))
  const fresh = shut ? (t.newLines[n.id] ?? 0) : 0
  const changed = shut ? t.diff[n.id] : undefined
  const loc = fresh ? { added: (changed?.added ?? 0) + fresh, removed: changed?.removed ?? 0 } : changed
  const locText = loc ? `${loc.added ? ` +${loc.added}` : ''}${loc.removed ? ` -${loc.removed}` : ''}` : ''
  const badge = letter ? ` ${letter}` : isIgnored ? (unicode ? ' ⊘' : ' \u{f05e}') : '  '
  const indent = Math.max(0, r.depth - leftDepth) * 2
  const more = r.hides ? ' ⋯' : ''
  const cols = Math.max(4, width - indent - 6 - locText.length - badge.length - more.length)
  const name = r.path ? fitPath(r.path, cols) : n.name.length > cols ? n.name.slice(0, cols - 1) + '…' : n.name
  const caret = n.kind === 'dir' ? (unicode ? (r.open ? '▾' : '▸') : r.open ? CHEVRON_OPEN : CHEVRON_CLOSED) + ' ' : '  '
  const isRepo = n.kind === 'dir' && (n.id === t.top || t.repos.includes(n.id))
  const glyph = unicode ? (n.kind === 'dir' ? '■' : '·') : fileIcon(n, r.open, isRepo)
  const lit = isBright || isDim
  // A lit row whose shimmer has ended holds one colour of its tone; a traced file that is not lit
  // holds the lightest dim shade of its tone.
  const trace = traced.get(n.id)
  const held = lit ? (steady.has(n.id) ? (isDim ? TONES[tone].dim[1] : TONES[tone].solid) : undefined) : trace ? TONES[trace].dim[3] : undefined
  const left: Seg[] = [
    { text: ' '.repeat(indent) },
    { text: caret, color: theme.muted },
    held ? { text: glyph + ' ', color: held } : lit ? { text: glyph + ' ', shimmer: tone, dim: isDim, whole: true } : { text: glyph + ' ', color: iconColor },
    held
      ? { text: name, color: held, bold: isBright }
      : lit
        ? { text: name, shimmer: tone, dim: isDim, bold: isBright }
        : { text: name, color: nameColor, bold: n.id === t.selected, strike: status === 'D' && n.kind !== 'dir' },
    ...(more ? [{ text: more, color: theme.muted }] : []),
  ]
  const right: Seg[] = []
  if (loc && loc.added > 0) right.push({ text: ` +${loc.added}`, color: ADD_COLOR })
  if (loc && loc.removed > 0) right.push({ text: ` -${loc.removed}`, color: DEL_COLOR })
  if (badge) right.push({ text: badge, color: colorOf(letter) ?? theme.muted, bold: true })
  return { id: n.id, left: clean(left), right: clean(right) }
}

// Where the drawn rows start at the left: the folder that holds every one of them, and the depth
// of the rows that draw with no indent. The folder is the root when the rows share nothing deeper.
// When no drawn row sits directly inside the folder, the rows keep one level of indent.
export function leftEdge(drawn: Row[], root: string): { folder: string; leftDepth: number } {
  const first = drawn[0]
  if (!first) return { folder: root, leftDepth: 0 }
  let folder = holderOf(first)
  while (folder !== root && inside(root, folder) && !drawn.every(r => inside(folder, holderOf(r)))) folder = dirname(folder)
  if (folder === root || !inside(root, folder)) return { folder: root, leftDepth: 0 }
  const shallowest = Math.min(...drawn.map(r => r.depth))
  return { folder, leftDepth: drawn.some(r => holderOf(r) === folder) ? shallowest : shallowest - 1 }
}

// The rows the pane draws: a note for an empty tree, the pinned rows and a gap row, then the window;
// when every row is drawn, rows past the serialized budget become one note.
export function rowModel(ctx: RowContext, rowCount: number, pinned: Row[], shown: Row[], nativeScroll: boolean): RowSpec[] {
  const note = (text: string): RowSpec => ({ id: '', left: [{ text, color: ctx.theme.muted }], right: [] })
  const specs: RowSpec[] = [
    ...(rowCount === 0 ? [note('empty')] : []),
    ...pinned.map(r => rowSpec(r, ctx)),
    ...(pinned.length > 0 ? [note('  ⋮')] : []),
    ...shown.map(r => rowSpec(r, ctx)),
  ]
  if (nativeScroll) {
    let size = 0
    const cut = specs.findIndex(r => (size += JSON.stringify(r).length + 1) > ROWS_BUDGET)
    if (cut >= 0) specs.splice(cut, specs.length - cut, { ...note(`  … ${specs.length - cut} more rows, collapse folders`), standsFor: specs.length - cut })
  }
  return specs
}
