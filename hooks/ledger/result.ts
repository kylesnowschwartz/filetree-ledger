import type { BuiltinToolResults, ToolCallInput } from 'claude-code'

import { posix } from '../tree'

// An edit tool's result as the ledger reads it; a field the tool left out stays absent.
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

// The id of the subagent an Agent call spawned; a remote launch's result carries none.
export function spawnedAgentId(result: unknown): string | undefined {
  const fields: { agentId?: unknown } = fieldsOf(result)
  return typeof fields.agentId === 'string' && fields.agentId ? fields.agentId : undefined
}

// A staged edit waits for the machine owner's review and leaves the file unchanged.
export function isStaged(edit: EditResult): boolean {
  return edit.tool !== 'NotebookEdit' && edit.result.staged === true
}

// The result's path is absolute where the argument may be relative, and the tree's ids are absolute.
export function editedFile(edit: EditResult, e: ToolCallInput): string | undefined {
  const named = edit.tool === 'NotebookEdit' ? edit.result.notebook_path : edit.result.filePath
  const argued = ['file_path' in e ? e.file_path : undefined, 'notebook_path' in e ? e.notebook_path : undefined]
  const path = [named, ...argued].find((p): p is string => typeof p === 'string' && p !== '')
  return path === undefined ? undefined : posix(path)
}
