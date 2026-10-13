import type { Ledger, LedgerEdit } from '../../types'
import { inside, relative } from '../paths/posix'
import { editText, fileText } from './badge'
import { currentTurn, type FileEdits, filesOf, headlineOf, jumpTargetOf } from './model'

const HOTKEYS = '123456789abcdefghijklmnopqrstuvwxyz'

export type EditRow = { key: string; text: string; headline: string; hotkey: string | undefined; jumpTarget: string | undefined }
export type FileView = { key: string; label: string; totals: string; edits: EditRow[] }
export type LedgerView = { summary: string; files: FileView[] }

// What the /ledger tab draws: a summary line, then each changed file with a row per edit.
export function ledgerView(ledger: Ledger, cwd: string): LedgerView {
  const files = filesOf(ledger)
  if (files.length === 0) return { summary: 'No files changed in this session yet.', files: [] }
  return {
    summary: `${ledger.edits.length} edits in ${files.length} files · turn ${currentTurn(ledger)}`,
    files: files.map((file, at) => fileView(ledger, file, cwd, rowsAbove(files, at))),
  }
}

// Rows number in one run down the tab, so a file's first row follows the rows of the files above it.
function rowsAbove(files: FileEdits[], at: number): number {
  return files.slice(0, at).reduce((rows, file) => rows + file.edits.length, 0)
}

function fileView(ledger: Ledger, file: FileEdits, cwd: string, firstRow: number): FileView {
  return {
    key: `file:${file.file}`,
    label: labelOf(file.file, cwd),
    totals: fileText(file),
    edits: file.edits.map((edit, at) => editRow(ledger, edit, firstRow + at)),
  }
}

function labelOf(file: string, cwd: string): string {
  return file !== cwd && inside(cwd, file) ? relative(cwd, file) : file
}

function editRow(ledger: Ledger, edit: LedgerEdit, row: number): EditRow {
  return {
    key: `edit:${edit.id}`,
    text: editText(edit),
    headline: headlineOf(ledger, edit.turn),
    hotkey: HOTKEYS[row],
    jumpTarget: jumpTargetOf(edit, ledger.spawnedBy),
  }
}
