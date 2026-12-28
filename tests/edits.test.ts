import { expect, test } from 'claude-code/testing'

import { editedFile, editResultOf } from '../hooks/edits/result'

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
