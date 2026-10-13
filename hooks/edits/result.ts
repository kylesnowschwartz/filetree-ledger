import type { BuiltinToolResults } from 'claude-code'

import { resolve } from '../paths/posix'

// The tools that change a file's content; each one's result reads as an EditResult. A hook's
// matcher spells this pattern out, since validate lists only a literal matcher.
export const EDIT_TOOL = /^(Edit|Write|MultiEdit|NotebookEdit)$/

// An edit tool's result; a field the tool left out stays absent.
export type EditResult =
  | { tool: 'Write'; result: Partial<BuiltinToolResults['Write']> }
  | { tool: 'Edit' | 'MultiEdit'; result: Partial<BuiltinToolResults['Edit']> }
  | { tool: 'NotebookEdit'; result: Partial<BuiltinToolResults['NotebookEdit']> }

// A built-in tool's result is trusted to hold the fields its type declares, any of them absent.
function fieldsOf(result: unknown): object {
  return result && typeof result === 'object' ? result : {}
}

export function editResultOf(tool: string, result: unknown): EditResult | undefined {
  const fields = fieldsOf(result)
  if (tool === 'Write') return { tool, result: fields }
  if (tool === 'Edit' || tool === 'MultiEdit') return { tool, result: fields }
  if (tool === 'NotebookEdit') return { tool, result: fields }
  return undefined
}

// A staged edit waits for the machine owner's review and leaves the file unchanged.
export function isStaged(edit: EditResult): boolean {
  return edit.tool !== 'NotebookEdit' && edit.result.staged === true
}

// The result spells the path as the call gave it, so a relative one is under the directory the
// session ran the call in; the tree's ids are absolute.
export function editedFile(edit: EditResult, cwd: string): string | undefined {
  const path = edit.tool === 'NotebookEdit' ? edit.result.notebook_path : edit.result.filePath
  return typeof path === 'string' && path !== '' ? resolve(cwd, path) : undefined
}
