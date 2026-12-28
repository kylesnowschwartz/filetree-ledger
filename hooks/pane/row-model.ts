import type { FileCounts, FileTree, GitLetter, Theme } from '../../types'
import { TONES } from '../flash/tones'
import { CHEVRON_CLOSED, CHEVRON_OPEN, fileIcon, GIT_COLOR } from '../glyphs/icons'
import { dirname, inside, underAny } from '../paths/posix'
import type { RowSpec, Seg } from '../rows'
import { age, BRANCH_ROW, formatSize, type Row, stamp } from '../tree/model'

const ROWS_BUDGET = 80_000
export const ADD_COLOR = '#98c379'
export const DEL_COLOR = '#e06c75'

// What drawing one tree row depends on beyond the row itself.
export type RowContext = {
  t: FileTree
  theme: Theme
  // Line counts and turns of files this session changed, by path.
  edited: Record<string, string>
  unicode: boolean
  width: number
  now: number
  showAge: boolean
  // The depth of the rows that draw with no indent.
  leftDepth: number
  bright: Set<string>
  dimmed: Set<string>
  steady: Set<string>
  ignored: Set<string>
  untracked: Set<string>
}

export function rowContext(t: FileTree, o: Pick<RowContext, 'theme' | 'edited' | 'unicode' | 'width' | 'now' | 'showAge'>): RowContext {
  return {
    t,
    ...o,
    leftDepth: 0,
    bright: new Set(t.flash?.bright),
    dimmed: new Set(t.flash?.dimmed),
    steady: new Set(t.flash?.steady),
    ignored: new Set(t.ignored),
    untracked: new Set(t.untrackedDirs),
  }
}

// The row the window centres on: the last flashed file while the view follows Claude, else the cursor.
export function focusOf(t: FileTree, followClaude: boolean): string {
  return followClaude && t.flash ? ([...t.flash.bright].reverse().find(id => id !== BRANCH_ROW) ?? t.cursor) : t.cursor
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

export function rowSpec(r: Row, ctx: RowContext): RowSpec {
  const { t, theme, edited, unicode, width, now, showAge, leftDepth, bright, dimmed, steady, ignored, untracked } = ctx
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
  const fresh = shut && t.column === 'diff' ? (t.newLines[n.id] ?? 0) : 0
  const changed = shut ? t.diff[n.id] : undefined
  const loc = fresh ? { added: (changed?.added ?? 0) + fresh, removed: changed?.removed ?? 0 } : changed
  const size = () =>
    n.kind === 'dir' ? (n.id in t.dirSizes ? formatSize(t.dirSizes[n.id] ?? -1) : '…') : n.kind === 'file' || (n.kind === 'link' && n.size > 0) ? formatSize(n.size) : ''
  const time = () => (loc || n.kind !== 'file' ? '' : showAge ? age(n.mtime, now) : stamp(n.mtime))
  const meta = t.column === 'size' ? size() : t.column === 'time' ? time() : ''
  const locText = loc ? `${loc.added ? ` +${loc.added}` : ''}${loc.removed ? ` -${loc.removed}` : ''}` : ''
  const badge = letter ? ` ${letter}` : isIgnored ? (unicode ? ' ⊘' : ' \u{f05e}') : '  '
  const session = n.kind === 'dir' ? '' : edited[n.id] ? ` ${edited[n.id]}` : ''
  const indent = Math.max(0, r.depth - leftDepth) * 2
  const cols = Math.max(4, width - indent - 6 - (meta ? meta.length + 1 : 0) - locText.length - badge.length - session.length)
  const name = n.name.length > cols ? n.name.slice(0, cols - 1) + '…' : n.name
  const caret = n.kind === 'dir' ? (unicode ? (r.open ? '▾' : '▸') : r.open ? CHEVRON_OPEN : CHEVRON_CLOSED) + ' ' : '  '
  const isRepo = n.kind === 'dir' && n.id === t.top
  const glyph = unicode ? (n.kind === 'dir' ? '■' : '·') : fileIcon(n, r.open, isRepo)
  const lit = isBright || isDim
  // A lit row whose shimmer has ended holds one colour of its tone.
  const held = lit && steady.has(n.id) ? (isDim ? TONES[tone].dim[1] : TONES[tone].solid) : undefined
  const left: Seg[] = [
    { text: ' '.repeat(indent) },
    { text: caret, color: theme.muted },
    held ? { text: glyph + ' ', color: held } : lit ? { text: glyph + ' ', shimmer: tone, dim: isDim, whole: true } : { text: glyph + ' ', color: iconColor },
    held
      ? { text: name, color: held, bold: isBright }
      : lit
        ? { text: name, shimmer: tone, dim: isDim, bold: isBright }
        : { text: name, color: nameColor, bold: n.id === t.selected, strike: status === 'D' && n.kind !== 'dir' },
  ]
  const right: Seg[] = []
  if (session) right.push({ text: session, color: theme.muted })
  if (meta) right.push({ text: ` ${meta}`, color: theme.muted })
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
  let folder = first.node.parent
  while (folder !== root && inside(root, folder) && !drawn.every(r => inside(folder, r.node.parent))) folder = dirname(folder)
  if (folder === root || !inside(root, folder)) return { folder: root, leftDepth: 0 }
  const shallowest = Math.min(...drawn.map(r => r.depth))
  return { folder, leftDepth: drawn.some(r => r.node.parent === folder) ? shallowest : shallowest - 1 }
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
    if (cut >= 0) specs.splice(cut, specs.length - cut, { ...note(`  … ${specs.length - cut} more rows, collapse folders or use search`), standsFor: specs.length - cut })
  }
  return specs
}
