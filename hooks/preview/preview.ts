import type { Io } from '../io'
import { posix } from '../paths/posix'
import { formatSize } from '../tree/model'

const PREVIEW_CHARS = 90_000
const PREVIEW_LINE = 2_000

function fitSerialized(lines: string[], max: number): string[] {
  let size = 0
  for (let i = 0; i < lines.length; i++) {
    size += JSON.stringify(lines[i]).length
    if (size > max) return lines.slice(0, i)
  }
  return lines
}

function previewLines(text: string, top: number, rows: number, markdown: boolean): { text: string; top: number } {
  const lines = text.split('\n')
  const from = Math.max(0, Math.min(top, lines.length - 1))
  let shown = lines.slice(from, from + rows)
  if (markdown) {
    // Reopen a code fence the window starts inside, so the rest is not read as prose.
    let fence = ''
    let opener = ''
    for (const line of lines.slice(0, from)) {
      const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (!m) continue
      const mark = m[1] ?? ''
      if (!fence) {
        fence = mark
        opener = line.trimStart()
      } else if (mark[0] === fence[0] && mark.length >= fence.length && !(m[2] ?? '').trim()) fence = ''
    }
    if (fence) shown = [opener, ...shown]
  }
  return { text: shown.join('\n'), top: from }
}

// The file preview in the pane: the text read once per file and the window of it on screen.
export function createPreviewer() {
  let previewed: { path: string; text: string; note: string } | null = null
  let previewRows = 20

  async function loadPreview(io: Pick<Io, 'fs'>, path: string): Promise<void> {
    let text = ''
    let note = ''
    try {
      const stat = await io.fs.stat(path)
      if (stat.size > 4_000_000) note = `${formatSize(stat.size)}, too large to preview`
      else {
        text = await io.fs.read(path)
        if (text.slice(0, 8000).includes('\0')) {
          text = ''
          note = `binary file, ${formatSize(stat.size)}`
        }
      }
    } catch (err) {
      note = `could not read: ${String((err as Error)?.message ?? err).split('\n')[0]}`
    }
    const total = text.length
    let lines = text.slice(0, PREVIEW_CHARS).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').split('\n')
    if (total > PREVIEW_CHARS && lines.length > 1) lines.pop()
    lines = lines.map(l => (l.length > PREVIEW_LINE ? `${l.slice(0, PREVIEW_LINE)}…` : l))
    const fit = fitSerialized(lines, PREVIEW_CHARS)
    if (total > PREVIEW_CHARS || fit.length < lines.length) note = `first ${fit.length.toLocaleString('en')} lines of ${total.toLocaleString('en')} characters`
    previewed = { path, text: fit.join('\n'), note }
  }

  async function show(io: Pick<Io, 'fs' | 'tree'>, path: string): Promise<void> {
    await loadPreview(io, path)
    await io.tree.patch(() => ({ preview: path, previewTop: 0, selected: path }))
  }

  async function close(io: Pick<Io, 'tree'>): Promise<void> {
    await io.tree.patch(() => ({ preview: '', previewTop: 0 }))
  }

  async function scroll(io: Pick<Io, 'tree'>, by: number): Promise<void> {
    const t = await io.tree.get()
    const last = Math.max(0, (previewed?.text.split('\n').length ?? 1) - previewRows)
    const top = Math.max(0, Math.min(last, t.previewTop + by))
    if (top !== t.previewTop) await io.tree.patch(() => ({ previewTop: top }))
  }

  // The rows the preview showed when the pane last drew it.
  function rows(): number {
    return previewRows
  }

  // A changed file is read again the next time it is previewed.
  function forget(paths: string[]): void {
    if (previewed && paths.map(posix).includes(previewed.path)) previewed = null
  }

  // The part of path the pane shows: from top, as many rows as fit, all of it when the engine scrolls the body.
  async function windowOf(io: Pick<Io, 'fs'>, path: string, top: number, bodyRows: number | undefined, nativeScroll: boolean) {
    if (previewed?.path !== path) await loadPreview(io, path)
    const p = previewed
    const markdown = /\.(md|markdown|mdx)$/i.test(path)
    const all = (p?.text ?? '').split('\n').length
    previewRows = nativeScroll ? all : Math.max(4, (bodyRows ?? 40) - (p?.note ? 2 : 1))
    const win = previewLines(p?.text ?? '', nativeScroll ? 0 : Math.min(top, Math.max(0, all - previewRows)), previewRows, markdown)
    return { note: p?.note, text: win.text, top: win.top, markdown }
  }

  return { show, close, scroll, rows, forget, windowOf }
}
