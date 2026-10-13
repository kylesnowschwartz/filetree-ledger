import { expect, test } from 'claude-code/testing'

import { contentLines, countChange } from '../hooks/edits/diff'
import { editedFile, editResultOf } from '../hooks/edits/result'

const hunk = (lines: string[]) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, lines })

test('line counts come from the diff the tool applied, not from its arguments', () => {
  expect(contentLines('')).toBe(0)
  expect(contentLines('one')).toBe(1)
  expect(contentLines('one\ntwo\n')).toBe(2)
  expect(contentLines('one\ntwo')).toBe(2)
  expect(countChange({ tool: 'Edit', result: { structuredPatch: [hunk([' ctx', '-a', '-b', '+c', ' ctx'])] } })).toEqual({ added: 1, removed: 2 })
  expect(countChange({ tool: 'MultiEdit', result: { structuredPatch: [hunk(['-x', '+y']), hunk([' c', '+z', '\\ No newline at end of file'])] } })).toEqual({ added: 2, removed: 1 })
  expect(countChange({ tool: 'Write', result: { type: 'create', content: 'a\nb\nc\n', structuredPatch: [] } })).toEqual({ added: 3, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'create', content: 'a\nb\nc', structuredPatch: [] } })).toEqual({ added: 3, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'n\n', originalFile: 'o\n', structuredPatch: [hunk(['-o', '+n'])] } })).toEqual({ added: 1, removed: 1 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'same\n', originalFile: 'same\n', structuredPatch: [] } })).toEqual({ added: 0, removed: 0 })
  expect(countChange({ tool: 'Write', result: { type: 'update', content: 'big', originalFile: null, structuredPatch: [] } })).toBe(null)
  expect(countChange({ tool: 'Edit', result: { structuredPatch: [] } })).toBe(null)
  expect(countChange({ tool: 'NotebookEdit', result: { new_source: 'x', old_source: 'y' } })).toBe(null)
})

test('an edit names its file by the path in the result, a relative one under the session directory, and a result without one names none', () => {
  const cwd = '/home/k/proj'
  const edited = editResultOf('Edit', { filePath: '/home/k/other/b.ts', structuredPatch: [] })
  expect(edited && editedFile(edited, cwd)).toBe('/home/k/other/b.ts')
  const relative = editResultOf('Write', { type: 'create', filePath: 'notes/rel.txt', content: 'x' })
  expect(relative && editedFile(relative, cwd)).toBe('/home/k/proj/notes/rel.txt')
  const notebook = editResultOf('NotebookEdit', { notebook_path: 'n.ipynb' })
  expect(notebook && editedFile(notebook, cwd)).toBe('/home/k/proj/n.ipynb')
  const unnamed = editResultOf('Write', { type: 'create', content: 'x' })
  expect(unnamed && editedFile(unnamed, cwd)).toBeUndefined()
  expect(editResultOf('Bash', {})).toBeUndefined()
})
