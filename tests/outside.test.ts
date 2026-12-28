import { expect, test } from 'claude-code/testing'

import { TONES } from '../hooks/flash/tones'
import { OUTSIDE_ROWS, outsideFolders } from '../hooks/outside/rows'
import { paneProps, type Ran, type World, world } from './world'

const ROOT = '/home/k/code'
const DOTS = '/home/k/dotfiles'

// A root that holds one project, beside a folder that the tree does not hold.
function places(on: any, ran: Ran, over: Partial<World> = {}) {
  const dirs = {
    [ROOT]: [['proj', 'dir']],
    [`${ROOT}/proj`]: [['a.ts', 'file'], ['b.ts', 'file']],
    [DOTS]: [['zshrc', 'file'], ['claude', 'dir']],
    [`${DOTS}/claude`]: [['CLAUDE.md', 'file']],
  } as World['dirs']
  return world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: ROOT, top: '', dirs, status: '', numstat: '', ...over }, ran)
}

async function started($: any, on: any, ran: Ran, over: Partial<World> = {}) {
  const clock = places(on, ran, over)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  return { clock, ui }
}

type Drawn = { id: string; left: { text: string; color?: string; shimmer?: string }[] }
const rowsOf = async (ui: any) => ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as Drawn[]
const line = (r: Drawn | undefined) => r?.left.map(s => s.text).join('')

test('a file that Claude reads outside the tree\'s folder shows below the tree under its folder, shimmers, then keeps a dim shade', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const { clock, ui } = await started($, on, ran)
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/proj/a.ts` } as any)
  await $.tool.call({ tool: 'Read', file_path: `${DOTS}/claude/CLAUDE.md` } as any)
  await clock.settle()
  let rows = await rowsOf(ui)
  expect(rows.map(r => r.id)).toEqual([`${ROOT}/proj`, `${ROOT}/proj/a.ts`, '', `${DOTS}/claude/CLAUDE.md`])
  expect(line(rows[2])).toBe('~/dotfiles/claude/')
  expect(rows[3]?.left.at(-1)).toMatchObject({ text: 'CLAUDE.md', shimmer: 'purple' })
  await clock.advance(16_000)
  await clock.settle()
  rows = await rowsOf(ui)
  expect(rows[3]?.left.at(-1)).toMatchObject({ text: 'CLAUDE.md', color: TONES.purple.dim[3] })
  // A folder and a missing path outside the tree's folder show nothing.
  await $.tool.call({ tool: 'Read', file_path: `${DOTS}/claude` } as any)
  await $.tool.call({ tool: 'Read', file_path: `${DOTS}/gone.txt` } as any)
  await clock.settle()
  expect((await rowsOf(ui)).map(r => r.id)).toEqual([`${ROOT}/proj`, `${ROOT}/proj/a.ts`, '', `${DOTS}/claude/CLAUDE.md`])
  await ui.unmount()
})

test('an edit and a shell write outside the tree\'s folder show there in the write tone', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const { clock, ui } = await started($, on, ran, { find: `${DOTS}/zshrc\0` })
  await $.tool.call({ tool: 'Edit', file_path: `${DOTS}/claude/CLAUDE.md` } as any)
  await clock.settle()
  let rows = await rowsOf(ui)
  expect(rows.map(r => r.id)).toEqual([`${ROOT}/proj`, '', `${DOTS}/claude/CLAUDE.md`])
  expect(rows[2]?.left.at(-1)).toMatchObject({ shimmer: 'orange' })
  await $.tool.call({ tool: 'Bash', command: `echo x >> ${DOTS}/zshrc` } as any)
  await clock.settle()
  rows = await rowsOf(ui)
  expect(rows.map(r => line(r))).toContain('~/dotfiles/')
  expect(rows.find(r => r.id === `${DOTS}/zshrc`)?.left.at(-1)).toMatchObject({ shimmer: 'orange' })
  // The search outside the tree's folder starts at the path the command names and takes files only.
  const outside = ran.filter(a => a[0] === 'find' && a[2] === `${DOTS}/zshrc`)
  expect(outside.length).toBe(1)
  expect(outside[0]).toContain('-type')
  await ui.unmount()
})

test('the group outside the tree\'s folder keeps the files touched last, by folder, in a fixed count of rows', async () => {
  const trace = [
    { id: '/r/in.ts', tone: 'purple' as const },
    { id: '/o/a/1', tone: 'purple' as const },
    { id: '/o/b/2', tone: 'orange' as const },
    { id: '/o/a/3', tone: 'purple' as const },
  ]
  expect(outsideFolders(trace, '/r')).toEqual([
    { folder: '/o/b', files: [trace[2]] },
    { folder: '/o/a', files: [trace[1], trace[3]] },
  ])
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `/o/d${i % 3}/f${i}`, tone: 'purple' as const }))
  const kept = outsideFolders(many, '/r')
  expect(kept.reduce((n, f) => n + 1 + f.files.length, 0)).toBeLessThanOrEqual(OUTSIDE_ROWS)
  expect(kept.at(-1)?.files.at(-1)?.id).toBe('/o/d1/f19')
})
