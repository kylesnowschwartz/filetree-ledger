import type { FileNode, Tone } from '../../types'
import { TONES } from '../flash/tones'
import { fileIcon } from '../glyphs/icons'
import type { RowContext } from '../pane/row-model'
import { dirname, inside } from '../paths/posix'
import type { RowSpec } from '../rows'

// The most rows the group takes: one line per folder and one per file.
export const OUTSIDE_ROWS = 8

export type OutsideFolder = { folder: string; files: { id: string; tone: Tone }[] }

// The traced files outside the tree's folder, by folder, each folder at its latest touch and the
// latest folder last. The files touched last win the rows.
export function outsideFolders(trace: { id: string; tone: Tone }[], root: string): OutsideFolder[] {
  const folders: OutsideFolder[] = []
  let rows = 0
  for (const e of [...trace].reverse()) {
    if (!root || inside(root, e.id)) continue
    const folder = dirname(e.id)
    const held = folders.find(f => f.folder === folder)
    if (rows + (held ? 1 : 2) > OUTSIDE_ROWS) break
    rows += held ? 1 : 2
    if (held) held.files.unshift(e)
    else folders.unshift({ folder, files: [e] })
  }
  return folders
}

function cutStart(text: string, cols: number): string {
  return text.length > cols ? `…${text.slice(1 - cols)}` : text
}

// The rows below the tree for the files Claude touched outside the tree's folder: a muted line
// that names each folder, then its files. A lit file shimmers and then holds its tone; a traced
// file holds the lightest dim shade of its tone.
export function outsideRows(ctx: RowContext, shortPath: (path: string) => string): RowSpec[] {
  const { t, theme, unicode, width, bright, steady } = ctx
  return outsideFolders(t.trace, t.root).flatMap(({ folder, files }) => [
    { id: '', left: [{ text: cutStart(`${shortPath(folder).replace(/\/$/, '')}/`, Math.max(4, width - 1)), color: theme.muted }], right: [] },
    ...files.map(({ id, tone: traced }): RowSpec => {
      const name = id.slice(id.lastIndexOf('/') + 1)
      const node: FileNode = { id, parent: folder, name, kind: 'file', hidden: false, mtime: 0, size: 0, loaded: false }
      const glyph = `${unicode ? '·' : fileIcon(node, false, false)} `
      const cols = Math.max(4, width - 6)
      const text = name.length > cols ? `${name.slice(0, cols - 1)}…` : name
      const lit = bright.has(id)
      const tone = t.flash?.tones[id] ?? traced
      const held = lit ? (steady.has(id) ? TONES[tone].solid : undefined) : TONES[traced].dim[3]
      return {
        id,
        left: held
          ? [{ text: '  ' }, { text: glyph, color: held }, { text, color: held, ...(lit ? { bold: true } : {}) }]
          : [{ text: '  ' }, { text: glyph, shimmer: tone, whole: true }, { text, shimmer: tone, bold: true }],
        right: [],
      }
    }),
  ])
}
