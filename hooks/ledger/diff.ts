import type { BuiltinToolResults } from 'claude-code'

import type { EditResult } from './result'

export type LineCounts = { added: number; removed: number }
type Hunk = BuiltinToolResults['Edit']['structuredPatch'][number]

// Lines a file holds: a final newline ends the last line rather than starting another.
export function contentLines(text: string): number {
  if (!text) return 0
  const lines = text.split('\n').length
  return text.endsWith('\n') ? lines - 1 : lines
}

export function patchCounts(hunks: readonly Hunk[]): LineCounts {
  let added = 0
  let removed = 0
  for (const line of hunks.flatMap(hunk => hunk.lines)) {
    if (line.startsWith('+')) added += 1
    else if (line.startsWith('-')) removed += 1
  }
  return { added, removed }
}

// Counts come from the diff the tool applied, never from its arguments: an old_string carries
// context lines the model quoted, so it overstates what changed. Null when the result has no diff.
export function countChange(edit: EditResult): LineCounts | null {
  if (edit.tool === 'NotebookEdit') return null
  if (edit.tool !== 'Write') return edit.result.structuredPatch?.length ? patchCounts(edit.result.structuredPatch) : null
  const { type, content, originalFile, structuredPatch } = edit.result
  if (type === 'create' && typeof content === 'string') return { added: contentLines(content), removed: 0 }
  if (structuredPatch?.length) return patchCounts(structuredPatch)
  // A Write whose diff is empty either changed nothing or timed out diffing; only the first is known.
  if (structuredPatch && typeof originalFile === 'string' && originalFile === content) return { added: 0, removed: 0 }
  return null
}
