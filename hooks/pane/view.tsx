import type { Elements, RenderElement } from 'claude-code'

import type { Activity, FileTree, LineCounts, Theme } from '../../types'
import type { ButtonProps } from '../button'
import { SHIMMER, TONES } from '../flash/tones'
import { BRANCH_ICON } from '../glyphs/git'
import { inside, relative } from '../paths/posix'
import type { RowsProps } from '../rows'
import { BRANCH_ROW, nextColumn, type Row, visibleRows } from '../tree/model'
import { ADD_COLOR, countSegs, DEL_COLOR, focusOf, leftEdge, rowContext, rowModel } from './row-model'
import { placeRows, roomFor, scrollBar, type View } from './viewport'

// The column button's icon for the mode the right column is in: Octicons diff, Material Design
// clock outline and harddisk.
const COLUMN_ICON = {
  diff: { plain: '±', nerd: '\u{f440}' },
  time: { plain: '◷', nerd: '\u{f0150}' },
  size: { plain: 'Σ', nerd: '\u{f02ca}' },
} as const

// The preview text the pane shows, as the previewer cut it.
export type PreviewWindow = { note: string | undefined; text: string; top: number; markdown: boolean }

export type PaneInput = {
  t: FileTree
  theme: Theme
  // Line counts and turns of files this session changed, by path.
  edited: Record<string, string>
  unicode: boolean
  surface: 'terminal' | 'desktop'
  bodyColumns: number
  bodyRows: number | undefined
  // The header button under the pointer.
  hovered: string
  nativeScroll: boolean
  followClaude: boolean
  follow: boolean
  showHints: boolean
  showAge: boolean
  pointer: boolean
  shortPath: (path: string) => string
  // The surface modules are named in the hooks module, so it draws them.
  button: (b: ButtonProps) => RenderElement
  rows: (props: RowsProps) => RenderElement
  onSearch: (query: string) => void
  onJump: (query: string) => void
  onClosePreview: () => void
  // Hands over the shown folders; the sizer measures those with no size or a stale one.
  wantSizes: (dirs: string[]) => void
  onPlaced: (view: View) => void
}

// What the pane draws: the preview when one is open, else the tree with its header, search box and footer.
export type PaneContent = { preview: PreviewWindow } | { now: number; live: Activity[] }

function faint(hex: string): string {
  const v = parseInt(hex.slice(1), 16)
  const ch = (shift: number) => Math.round(0x26 + (((v >> shift) & 255) - 0x26) * 0.3)
  return `#${[16, 8, 0].map(x => ch(x).toString(16).padStart(2, '0')).join('')}`
}

export function renderPane(el: Elements['terminal'] | Elements['desktop'], input: PaneInput, content: PaneContent) {
  const { Box, Text, Button, Input } = el
  const { t, theme, edited, unicode, nativeScroll, followClaude, showHints, pointer, shortPath, button } = input
  // What the hovered header button does, left of the buttons, when it fits beside a title that
  // long; the buttons are Clients only so that they can say when the pointer is over them.
  const hint = (buttons: { id: string; hint: string }[], title: number) => {
    const text = buttons.find(b => b.id === input.hovered)?.hint
    if (!text) return null
    const room = input.bodyColumns - title - buttons.length * (input.surface === 'desktop' ? 3 : 2) - 2
    return text.length <= room ? <Text color={theme.muted}>{`${text} `}</Text> : null
  }
  if ('preview' in content) {
    const win = content.preview
    const name = t.preview !== t.root && inside(t.root, t.preview) ? relative(t.root, t.preview) : shortPath(t.preview)
    const external = { id: 'external', label: unicode ? '↗' : '\u{f08e}', dim: true, hint: 'open in default app' }
    return (
      <Box flexDirection="column" minHeight={Math.max(1, input.bodyRows ?? 1)} backgroundColor={theme.bg || undefined}>
        <Box flexDirection="row">
          <Button key="back" plain label={unicode ? '← files' : '\u{f004d} files'} onPress={() => input.onClosePreview()} />
          <Text> </Text>
          <Box flexShrink={1} flexGrow={1}>
            <Text bold wrap="truncate-start">{name}</Text>
          </Box>
          {hint([external], 8 + name.length)}
          {button(external)}
        </Box>
        {win.note ? <Text dimColor>{win.note}</Text> : null}
        {input.rows({ rows: [], active: '', activeBg: theme.selection, hoverBg: faint(theme.selection), tones: SHIMMER, pointer: false, preview: { text: win.text, path: t.preview, startLine: win.top + 1, markdown: win.markdown } })}
      </Box>
    )
  }
  const { now, live } = content
  const latest = [...live].reverse().find(a => a.state === 'running') ?? live[live.length - 1]
  const ctx = rowContext(t, { theme, edited, unicode, width: Math.max(24, input.bodyColumns), now, showAge: input.showAge })
  const { bright, dimmed } = ctx
  const rows = visibleRows(t)
  const fixed = 2 + (t.top ? (t.branch ? 1 : 0) : showHints ? 1 : 0) + (t.selected || latest ? 1 : 0)
  const room = roomFor(rows.length, input.bodyRows, fixed, nativeScroll)
  const isLit = (id: string) => bright.has(id) || dimmed.has(id)
  const focus = focusOf(t, followClaude)
  const following = followClaude && t.flash !== null
  const place = (rowsFree: number) => placeRows(rows, { room: rowsFree, focus, isLit, following, pinning: !nativeScroll && following, scroll: t.scroll })
  // Where the engine scrolls the body every row is drawn, so the rows start at the root. Elsewhere
  // rows that share a folder below the root start at the left edge, under a line that names the
  // folder; the line takes one of the tree's rows.
  const edgeOf = (p: { pinned: Row[]; shown: Row[] }) => (nativeScroll ? { folder: t.root, leftDepth: 0 } : leftEdge([...p.pinned, ...p.shown], t.root))
  let placed = place(room)
  let edge = edgeOf(placed)
  if (edge.folder !== t.root) {
    placed = place(room - 1)
    edge = edgeOf(placed)
  }
  const { from, max, pinned, shown } = placed
  input.onPlaced({ from, max })
  if (t.column === 'size') input.wantSizes([...pinned, ...shown].filter(r => r.node.kind === 'dir').map(r => r.node.id))
  const totals: LineCounts = (t.top ? t.diff[t.root] : undefined) ?? { added: 0, removed: 0 }
  const rootCounts = t.top ? countSegs(t.counts[t.root], theme) : []
  const columnName = { time: input.showAge ? 'ages' : 'dates', size: 'sizes', diff: 'line changes' }
  const buttons = [
    { id: 'up', label: unicode ? '↑' : '\u{f005d}', dim: true, hint: 'parent folder' },
    { id: 'cwd', label: unicode ? '⌂' : '\u{f02dc}', dim: !input.follow, hint: 'follow the cwd' },
    { id: 'refresh', label: unicode ? '↻' : '\u{f0450}', dim: true, hint: 'reload tree and git' },
    { id: 'hidden', label: unicode ? (t.showHidden ? '◉' : '○') : t.showHidden ? '\u{f0208}' : '\u{f0209}', dim: !t.showHidden, hint: t.showHidden ? 'hide hidden files' : 'show hidden files' },
    { id: 'size', label: COLUMN_ICON[t.column][unicode ? 'plain' : 'nerd'], dim: false, hint: `${columnName[t.column]} · show ${columnName[nextColumn(t.column)]}` },
    { id: 'collapse', label: unicode ? '⊟' : '\u{eac5}', dim: true, hint: 'collapse all' },
    ...(t.selected ? [{ id: 'unselect', label: unicode ? '⊘' : '\u{f0777}', dim: false, hint: 'clear selection' }] : []),
  ]
  const header = t.top ? [t.top.split('/').pop() ?? t.top, t.prefix.replace(/\/$/, '')].filter(Boolean).join('/') : t.root.split('/').pop() || t.root

  const specs = rowModel({ ...ctx, leftDepth: edge.leftDepth }, rows.length, pinned, shown, nativeScroll)
  const bar = !nativeScroll && rows.length > shown.length + pinned.length ? { ...scrollBar(specs.length, shown.length, rows.length, from, max), thumb: theme.accent, track: theme.muted } : undefined

  const branchRow = () => {
    if (!t.top || !t.branch) return null
    const b = t.branch
    const isFlash = bright.has(BRANCH_ROW)
    const tone = t.flash?.tones[BRANCH_ROW] ?? 'teal'
    const label = b.head
    return (
      <Box flexDirection="row" height={1} overflow="hidden">
        <Box flexDirection="row" flexShrink={0}>
          <Text color={isFlash ? (TONES[tone]?.solid ?? theme.accent) : theme.accent}>{(unicode ? BRANCH_ICON.plain : BRANCH_ICON.nerd) + ' '}</Text>
          <Text bold color={isFlash ? (TONES[tone]?.solid ?? (theme.fg || undefined)) : theme.fg || undefined}>
            {label}
          </Text>
          {b.ahead > 0 && <Text color={TONES.teal?.solid}>{` ↑${b.ahead}`}</Text>}
          {b.behind > 0 && <Text color={TONES.blue?.solid}>{` ↓${b.behind}`}</Text>}
        </Box>
        {b.upstream && (
          <Box flexShrink={1} overflow="hidden">
            <Text color={theme.muted} wrap="truncate-end">
              {` ${b.upstream}`}
            </Text>
          </Box>
        )}
        <Box flexGrow={1} />
        <Box flexDirection="row" flexShrink={0}>
          {totals.added > 0 && <Text color={ADD_COLOR}>{` +${totals.added}`}</Text>}
          {totals.removed > 0 && <Text color={DEL_COLOR}>{` -${totals.removed}`}</Text>}
          {rootCounts.map(c => (
            <Text color={c.color}>{c.text}</Text>
          ))}
          {rootCounts.length === 0 && totals.added === 0 && totals.removed === 0 && <Text color={theme.muted}> clean</Text>}
        </Box>
      </Box>
    )
  }

  const chip = (a: Activity) => {
    const tone = a.state === 'failed' ? 'red' : a.tone
    const color = TONES[tone]?.solid ?? theme.accent
    const icon = unicode ? a.plain : a.nerd
    const hash = a.state === 'done' && a.kind.tool === 'git' && a.kind.command === 'commit' ? a.detail.split(' ')[0] ?? '' : ''
    return (
      <Box flexDirection="row" marginLeft={2}>
        <Text color={color}>{icon + ' '}</Text>
        <Text bold={a.state === 'running'} color={color}>
          {a.state === 'running' ? `${a.label}…` : a.label}
        </Text>
        {hash && <Text color={theme.muted}>{` ${hash}`}</Text>}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" minHeight={Math.max(1, input.bodyRows ?? 1)} backgroundColor={theme.bg || undefined}>
      <Box flexDirection="row">
        <Text bold color={theme.accent} wrap="truncate-start">
          {header}
        </Text>
        <Box flexGrow={1} />
        {hint(buttons, header.length)}
        <Box flexDirection="row" gap={1}>
          {buttons.map(button)}
          <Text> </Text>
        </Box>
      </Box>
      {branchRow()}
      {!t.top && showHints && <Text color={theme.muted} wrap="truncate-end">{unicode ? '± ' : '\u{e702} '}no git repo · git status starts after git init</Text>}
      <Box flexDirection="row">
        <Box flexGrow={1}>
          <Input
            key="q"
            label="/ "
            placeholder="search"
            submitLabel="jump"
            autoFocus
            value={t.query}
            onInput={(v: string) => input.onSearch(v)}
            onSubmit={(v: string) => input.onJump(v)}
          />
        </Box>
        {t.query ? <Button key="clear" plain dimColor label={unicode ? '×' : '\u{f0156}'} onPress={() => input.onSearch('')} /> : null}
      </Box>
      {edge.folder !== t.root && (
        <Text color={theme.muted} wrap="truncate-start">
          {`${relative(t.root, edge.folder)}/`}
        </Text>
      )}
      {input.rows({ rows: specs, active: t.cursor, activeBg: theme.selection, hoverBg: faint(theme.selection), tones: SHIMMER, pointer, ...(bar ? { bar } : {}) })}
      <Box flexGrow={1} />
      {(t.selected || latest) && (
        <Box flexDirection="row">
          {t.selected ? (
            <Box flexShrink={1}>
              <Text dimColor wrap="truncate-start">
                selected: {t.selected !== t.root && inside(t.root, t.selected) ? t.selected.slice(t.root.endsWith('/') ? t.root.length : t.root.length + 1) : shortPath(t.selected)}
              </Text>
            </Box>
          ) : null}
          <Box flexGrow={1} />
          {latest && chip(latest)}
        </Box>
      )}
    </Box>
  )
}
