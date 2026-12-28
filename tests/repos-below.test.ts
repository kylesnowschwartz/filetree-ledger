import { expect, test } from 'claude-code/testing'

import { commandPaths } from '../hooks/shell/dirs'
import { paneProps, type Ran, texts, type World, world } from './world'

const ROOT = '/home/k/code'
const PROJ = `${ROOT}/proj`

// A root that is in no repo and holds two projects; proj is a repo with one modified file.
function projects(on: any, ran: Ran, over: Partial<World> = {}) {
  const dirs = {
    [ROOT]: [['proj', 'dir'], ['plain', 'dir']],
    [PROJ]: [['.git', 'dir'], ['src', 'dir'], ['README.md', 'file']],
    [`${PROJ}/.git`]: [],
    [`${PROJ}/src`]: [['a.ts', 'file'], ['b.ts', 'file']],
    [`${ROOT}/plain`]: [['notes.txt', 'file']],
  } as World['dirs']
  return world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: ROOT, top: '', dirs, status: '## main...origin/main\0 M src/b.ts\0', numstat: '4\t1\tsrc/b.ts\0', ...over }, ran)
}

async function started($: any, on: any, ran: Ran, over: Partial<World> = {}) {
  const clock = projects(on, ran, over)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  return { clock, ui }
}

const statusRuns = (ran: Ran) => ran.filter(a => a[0] === 'git' && a.includes('status')).map(a => a[a.indexOf('-C') + 1])

test('a root in no repo reads no git until a tool touches a file in a repo below it, then shows that repo\'s letters, line counts and branch', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const { clock, ui } = await started($, on, ran)
  expect(statusRuns(ran)).toEqual([])
  expect(await texts(ui)).toContain('no git repo')
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/plain/notes.txt` } as any)
  await clock.settle()
  expect(statusRuns(ran)).toEqual([])
  await $.tool.call({ tool: 'Read', file_path: `${PROJ}/src/a.ts` } as any)
  await clock.advance(16_000)
  await clock.settle()
  expect(statusRuns(ran)).toEqual([PROJ])
  const shown = await texts(ui)
  expect(shown).not.toContain('no git repo')
  expect(shown).toContain('"main"')
  expect(shown).toContain('" proj"')
  expect(shown).not.toContain('origin/main')
  // The modified file keeps its row beside the file that was read, with its letter and counts.
  const rows = ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string; right: { text: string }[] }[]
  expect(rows.find(r => r.id === `${PROJ}/src/b.ts`)?.right.map(s => s.text)).toEqual([' +4', ' -1', ' M'])
  expect(rows.map(r => r.id)).toEqual([`${ROOT}/plain`, `${ROOT}/plain/notes.txt`, `${PROJ}/src`, `${PROJ}/src/a.ts`, `${PROJ}/src/b.ts`])
  await ui.unmount()
})

test('a shell command that names a repo below the root is searched there to any depth, and its commit is proven by that repo\'s HEAD', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const { clock, ui } = await started($, on, ran, { heads: ['aaaaaaa1', 'bbbbbbb2'], find: '' })
  await $.tool.call({ tool: 'Bash', command: 'cd proj && git commit -m x' } as any)
  await clock.settle()
  expect(ran.filter(a => a[0] === 'git' && a.at(-1) === 'HEAD' && a.includes('rev-parse')).every(a => a[a.indexOf('-C') + 1] === PROJ)).toBe(true)
  expect(statusRuns(ran)).toContain(PROJ)
  const finds = ran.filter(a => a[0] === 'find')
  expect(finds.map(f => [f[2], f.includes('-maxdepth')])).toEqual([[ROOT, true], [PROJ, false]])
  expect(await texts(ui)).toContain('bbbbbbb')
  await ui.unmount()
})

test('the paths a command names: the session folder, cd targets, git -C folders and arguments with a slash', async () => {
  expect(commandPaths('ls', '/w')).toEqual(['/w'])
  expect(commandPaths('cd proj && npm test', '/w')).toEqual(['/w', '/w/proj'])
  expect(commandPaths('git -C a/b commit -m "x/y"', '/w')).toEqual(['/w', '/w/a/b', '/w/x/y'])
  expect(commandPaths('FOO=1 touch proj/src/new.ts ~/n/x.md --flag=a/b', '/w', '/home/k')).toEqual(['/w', '/w/proj/src/new.ts', '/home/k/n/x.md'])
  expect(commandPaths('curl https://example.com/a > out.txt; cat src/*.ts', '/w')).toEqual(['/w'])
})
