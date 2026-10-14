import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, shimmer, texts, type World, world } from './world'

test('outside a repo only git rev-parse runs, never status, diff or ls-files', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['c.txt', 'file']] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.tool.call({ tool: 'Bash', command: 'echo hi > c.txt' } as any)
  await $.tool.call({ tool: 'Edit', file_path: `${root}/c.txt`, old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  const gits = ran.filter(a => a[0] === 'git').map(a => a.slice(4).find(x => !x.startsWith('-')))
  expect(gits.length).toBeGreaterThan(0)
  expect(gits.every(v => v === 'rev-parse')).toBe(true)
})

test('NotebookEdit refreshes git and lists the notebook folder', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['nb', 'dir']], [`${root}/nb`]: [['a.ipynb', 'file']] }, status: '## main\0 M nb/a.ipynb\0', numstat: '4\t2\tnb/a.ipynb\0' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const before = ran.filter(a => a[0] === 'git' && a.includes('status')).length
  await $.tool.call({ tool: 'NotebookEdit', notebook_path: `${root}/nb/a.ipynb`, new_source: 'x' } as any)
  await clock.settle()
  expect(ran.filter(a => a[0] === 'git' && a.includes('status')).length).toBeGreaterThan(before)
  const shown = await texts(ui)
  expect(shown).toContain('a.ipynb')
  expect(shown).toContain('+4')
  await ui.unmount()
})

test('an edit whose result names a relative path refreshes git and lists that file under the session directory', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['src', 'dir']], [`${root}/src`]: [['a.ts', 'file']] }, status: '## main\0 M src/a.ts\0', numstat: '3\t1\tsrc/a.ts\0',
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const before = ran.filter(a => a[0] === 'git' && a.includes('status')).length
  await $.tool.call({ tool: 'Edit', file_path: 'src/a.ts', old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  expect(ran.filter(a => a[0] === 'git' && a.includes('status')).length).toBeGreaterThan(before)
  const shown = await texts(ui)
  expect(shown).toContain('a.ts')
  expect(shown).toContain('+3')
  await ui.unmount()
})

test('an edit still answers with its result when the session directory cannot be read, and the tree says why it skipped it', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.txt', 'file']] }, status: '', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  w.cwdOutages = [0, 0, 0, 0]
  const call = await $.tool.call({ tool: 'Edit', tool_use_id: 'e1', file_path: 'a.txt', old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  expect(call).toEqual({ result: { filePath: 'a.txt' } })
  expect(ran).toContainEqual(['toast', expect.stringMatching(/^could not show the Edit in the tree: ./)])
})

test('a failed scan says why, and a command that ran during it is still scanned', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const w: World = {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['c.txt', 'file']] }, status: '', numstat: '',
    // The first command's scan fails on its first read of the session directory, after a while.
    tool: e => {
      if (e.command === 'touch a') w.cwdOutages = [500]
      return { result: { stdout: '', stderr: '' } }
    },
  }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const finds = () => ran.filter(a => a[0] === 'find').length
  const before = finds()
  await $.tool.call({ tool: 'Bash', command: 'touch a' } as any)
  await $.tool.call({ tool: 'Bash', command: 'touch b' } as any)
  await clock.advance(1_000)
  expect(ran).toContainEqual(['toast', expect.stringMatching(/^could not update the tree after a command: ./)])
  expect(finds()).toBe(before + 1)
})

test('a background git push stays running until its task notification arrives', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['a.txt', 'file']] }, status: '## main\0', numstat: '',
    tool: e => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: e.command === 'git push' ? 'b1' : 'b2' } }),
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await $.tool.call({ tool: 'Bash', command: 'git push', run_in_background: true } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('pushing…')
  expect(await texts(ui)).not.toContain('pushed')
  await $.prompt.submit({ text: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>Background command "git push" completed (exit code 0)</summary>\n</task-notification>', wait: false } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('pushed')
  await $.tool.call({ tool: 'Bash', command: 'git pull', run_in_background: true } as any)
  await clock.settle()
  await $.prompt.submit({ text: '<task-notification>\n<task-id>b2</task-id>\n<status>failed</status>\n<summary>Background command "git pull" failed with exit code 1</summary>\n</task-notification>', wait: false } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('pull failed')
  await ui.unmount()
})

test('a failed Bash command still refreshes what it changed before failing', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['a.txt', 'file'], ['b.txt', 'file']] }, status: '## main\0', numstat: '', tool: () => ({ isError: true, result: 'Exit code 1' }) }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  expect(await texts(ui)).toContain(`"id":"${root}/a.txt"`)
  const before = ran.filter(a => a.includes('status')).length
  w.dirs[root] = [['b.txt', 'file']]
  await $.tool.call({ tool: 'Bash', command: 'rm a.txt && false' } as any)
  await clock.settle()
  expect(ran.filter(a => a.includes('status')).length).toBeGreaterThan(before)
  expect(await texts(ui)).not.toContain(`"id":"${root}/a.txt"`)
  await ui.unmount()
})

test('git activity is only certified by evidence: HEAD for commits, the exit code only for plain && chains', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['a.txt', 'file']] }, status: '## main\0', numstat: '', heads: ['abc1234def0'] }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await $.tool.call({ tool: 'Bash', command: 'git commit -m test || true' } as any)
  await clock.settle()
  let shown = await texts(ui)
  expect(shown).toContain('commit failed')
  expect(shown).not.toContain('committed')
  expect(ran.some(a => a.includes('diff-tree'))).toBe(false)
  w.heads = ['abc1234def0', 'fed4321cba9']
  await $.tool.call({ tool: 'Bash', command: 'git commit -m real' } as any)
  await clock.settle()
  shown = await texts(ui)
  expect(shown).toContain('committed')
  expect(shown).toContain('fed4321')
  await $.tool.call({ tool: 'Bash', command: 'git push; echo done' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('ran git push')
  await $.tool.call({ tool: 'Bash', command: 'git fetch && git status' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('fetched')
  await ui.unmount()
})

test('unknown git verbs count as writers and read-only commands skip git work', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['README.md', 'file'], ['gone.txt', 'file']] }, status: '## main\0', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  const statuses = () => ran.filter(a => a[0] === 'git' && a.includes('status')).length
  let before = statuses()
  await $.tool.call({ tool: 'Bash', command: 'cat README.md' } as any)
  await $.tool.call({ tool: 'Bash', command: 'git status' } as any)
  await clock.settle()
  expect(statuses()).toBe(before)
  expect(ran.some(a => a[0] === 'find')).toBe(false)
  w.dirs[root] = [['README.md', 'file']]
  before = statuses()
  await $.tool.call({ tool: 'Bash', command: 'git clean -fd' } as any)
  await clock.settle()
  expect(statuses()).toBeGreaterThan(before)
  expect(ran.some(a => a[0] === 'find')).toBe(true)
  expect(await texts(ui)).not.toContain('gone.txt')
  await ui.unmount()
})

test('a written file whose name holds a newline still shimmers', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a\nb.ts', 'file'], ['c.txt', 'file']] }, status: '', numstat: '', find: `${root}/a\nb.ts\0` }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await $.tool.call({ tool: 'Bash', command: 'touch "a\nb.ts"' } as any)
  await clock.settle()
  expect(ran.find(a => a[0] === 'find')).toContain('-print0')
  expect(await texts(ui)).toContain(shimmer('a\nb.ts', 'orange'))
  await ui.unmount()
})

test('a MultiEdit shimmers the file it changed', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }
  w.tool = e => (e.tool === 'MultiEdit' ? { result: { filePath: e.file_path } } : undefined)
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await $.tool.call({ tool: 'MultiEdit', file_path: `${root}/a.ts`, edits: [{ old_string: 'a', new_string: 'b' }] } as any)
  await clock.settle()
  expect(await texts(ui)).toContain(shimmer('a.ts', 'orange'))
  await ui.unmount()
})

test('an edit staged for review leaves the file unchanged, so it does not shimmer', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file'], ['b.ts', 'file']] }, status: '', numstat: '' }
  w.tool = e => (e.tool === 'Edit' ? { result: { filePath: e.file_path, staged: e.file_path.endsWith('a.ts') } } : undefined)
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await $.tool.call({ tool: 'Edit', file_path: `${root}/a.ts`, old_string: 'a', new_string: 'b' } as any)
  await $.tool.call({ tool: 'Edit', file_path: `${root}/b.ts`, old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain(shimmer('b.ts', 'orange'))
  expect(shown).not.toContain(shimmer('a.ts', 'orange'))
  await ui.unmount()
})

test('Windows: a commit run through the PowerShell tool shows as git activity', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = 'C:/Users/k/proj'
  const w: World = { os: 'win32', env: { OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\k' }, cwd: 'C:\\Users\\k\\proj', top: root, dirs: { [root]: [['a.txt', 'file']] }, status: '## main\0', numstat: '', heads: ['abc1234def0', 'fed4321cba9'] }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: 'C:\\Users\\k\\proj', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await $.tool.call({ tool: 'PowerShell', command: 'git commit -m real' } as any)
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('committed')
  expect(shown).toContain('fed4321')
  await ui.unmount()
})

test('files a Grep or Glob search returns shimmer as reads, relative names resolved against the cwd', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file'], ['sub', 'dir']], [`${root}/sub`]: [['b.ts', 'file']] }, status: '', numstat: '' }
  w.tool = e => (e.tool === 'Grep' ? { result: { numFiles: 1, filenames: ['sub/b.ts'] } } : e.tool === 'Glob' ? { result: { numFiles: 1, filenames: [`${root}/a.ts`] } } : undefined)
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await $.tool.call({ tool: 'Grep', pattern: 'x' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain(shimmer('b.ts', 'purple'))
  await $.tool.call({ tool: 'Glob', pattern: '*.ts' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain(shimmer('a.ts', 'purple'))
  await ui.unmount()
})

test('a flashed row shimmers for three seconds, holds its tone steady, and clears twelve seconds after the latest shimmer ends', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file'], ['sub', 'dir']], [`${root}/sub`]: [['b.ts', 'file']] }, status: '', numstat: '' }
  w.tool = e => (e.tool === 'Grep' ? { result: { numFiles: 1, filenames: ['sub/b.ts'] } } : e.tool === 'Glob' ? { result: { numFiles: 1, filenames: [`${root}/a.ts`] } } : undefined)
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const steady = (name: string, color: string) => `"text":"${name}","color":"${color}"`
  const after = async (ms: number) => {
    await clock.advance(ms)
    await clock.settle()
    return texts(ui)
  }
  await $.tool.call({ tool: 'Grep', pattern: 'x' } as any)
  let shown = await after(0)
  expect(shown).toContain(shimmer('b.ts', 'purple'))
  expect(shown).toContain(shimmer('sub', 'purple'))
  shown = await after(3_000)
  expect(shown).not.toContain('"shimmer"')
  expect(shown).toContain(steady('b.ts', '#c084fc'))
  expect(shown).toContain(steady('sub', '#6b21a8'))
  await $.tool.call({ tool: 'Glob', pattern: '*.ts' } as any)
  shown = await after(0)
  expect(shown).toContain(shimmer('a.ts', 'purple'))
  expect(shown).toContain(steady('b.ts', '#c084fc'))
  expect(shown).not.toContain(shimmer('b.ts', 'purple'))
  shown = await after(3_000)
  expect(shown).toContain(steady('a.ts', '#c084fc'))
  await $.tool.call({ tool: 'Grep', pattern: 'x' } as any)
  shown = await after(0)
  expect(shown).toContain(shimmer('b.ts', 'purple'))
  expect(shown).toContain(steady('a.ts', '#c084fc'))
  shown = await after(14_000)
  expect(shown).not.toContain('"shimmer"')
  expect(shown).toContain(steady('a.ts', '#c084fc'))
  expect(shown).toContain(steady('b.ts', '#c084fc'))
  shown = await after(1_000)
  expect(shown).not.toContain('"shimmer"')
  expect(shown).not.toContain(steady('a.ts', '#c084fc'))
  expect(shown).not.toContain(steady('b.ts', '#c084fc'))
  expect(shown).not.toContain(steady('sub', '#6b21a8'))
  await ui.unmount()
})

// A tree with three closed folders, a, b and c, each holding two files.
async function threeFolders($: any, on: any) {
  const ran: Ran = []
  const root = '/home/k/many'
  const kids = (d: string) => [[`${d}1.ts`, 'file'], [`${d}2.ts`, 'file']] as [string, 'file'][]
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a', 'dir'], ['b', 'dir'], ['c', 'dir']], [`${root}/a`]: kids('a'), [`${root}/b`]: kids('b'), [`${root}/c`]: kids('c') }, status: '', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const press = async (id: string) => {
    await ui.post({ press: `${root}/${id}` }, { in: 'rows' })
    await clock.settle()
    await clock.advance(1_000)
    await clock.settle()
  }
  const read = async (id: string) => {
    await $.tool.call({ tool: 'Read', file_path: `${root}/${id}` } as any)
    await clock.settle()
  }
  const shows = async (id: string) => (await texts(ui)).includes(`"id":"${root}/${id}"`)
  return { ui, press, read, shows }
}

test('follow on: a read that opens a folder closes the open folders that hold nothing lit', { timeoutMs: 20_000 }, async ($, on) => {
  const { ui, press, read, shows } = await threeFolders($, on)
  await press('a')
  await press('b')
  expect(await shows('a/a1.ts')).toBe(true)
  expect(await shows('b/b1.ts')).toBe(true)
  await read('c/c1.ts')
  expect(await shows('c/c1.ts')).toBe(true)
  expect(await shows('a/a1.ts')).toBe(false)
  expect(await shows('b/b1.ts')).toBe(false)
  await ui.unmount()
})

test('follow on: a folder holding a row still lit from an earlier flash stays open', { timeoutMs: 20_000 }, async ($, on) => {
  const { ui, press, read, shows } = await threeFolders($, on)
  await read('b/b1.ts')
  await press('a')
  expect(await shows('a/a1.ts')).toBe(true)
  await read('c/c1.ts')
  expect(await shows('b/b1.ts')).toBe(true)
  expect(await shows('c/c1.ts')).toBe(true)
  expect(await shows('a/a1.ts')).toBe(false)
  await ui.unmount()
})

test('follow on: the folder holding the selected file and the cursor stays open', { timeoutMs: 20_000 }, async ($, on) => {
  const { ui, press, read, shows } = await threeFolders($, on)
  await press('a')
  await press('b')
  await press('a/a2.ts')
  await read('c/c1.ts')
  expect(await shows('a/a1.ts')).toBe(true)
  expect(await shows('b/b1.ts')).toBe(false)
  expect(await shows('c/c1.ts')).toBe(true)
  await ui.unmount()
})

test('follow off: a read that opens a folder closes nothing', { timeoutMs: 20_000, options: { follow: 'off' } }, async ($, on) => {
  const { ui, press, read, shows } = await threeFolders($, on)
  await press('a')
  await press('b')
  await read('c/c1.ts')
  for (const id of ['a/a1.ts', 'b/b1.ts', 'c/c1.ts']) expect(await shows(id)).toBe(true)
  await ui.unmount()
})

test('follow on: a read of a file already in sight opens nothing and closes nothing', { timeoutMs: 20_000 }, async ($, on) => {
  const { ui, press, read, shows } = await threeFolders($, on)
  await press('a')
  await press('b')
  await read('a/a1.ts')
  expect(await shows('a/a1.ts')).toBe(true)
  expect(await shows('b/b1.ts')).toBe(true)
  await ui.unmount()
})
