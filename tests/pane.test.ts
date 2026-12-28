import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, shimmer, texts, type World, world } from './world'

test('macOS app: every header button works on the desktop surface', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/Users/k/proj'
  const clock = world(on, {
    os: 'darwin', env: { HOME: '/Users/k' }, cwd: root, top: root,
    dirs: { [root]: [['src', 'dir'], ['.env', 'file'], ['README.md', 'file']], [`${root}/src`]: [['a.ts', 'file']], '/Users/k': [['proj', 'dir']] },
    status: '## main\0', numstat: '',
  }, ran)
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  expect(await texts(ui)).toContain('.env')
  await ui.press({ key: 'hidden' })
  await clock.settle()
  expect(await texts(ui)).not.toContain('.env')
  await ui.press({ key: 'hidden' })
  await ui.post({ press: `${root}/src` }, { in: 'rows' })
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/src/a.ts"`)
  await ui.press({ key: 'collapse' })
  await clock.settle()
  expect(await texts(ui)).not.toContain(`"id":"${root}/src/a.ts"`)
  await ui.press({ key: 'up' })
  await clock.settle()
  expect(await texts(ui)).toContain('"proj"')
  await ui.press({ key: 'cwd' })
  await clock.settle()
  expect(await texts(ui)).toContain('README.md')
  await ui.unmount()
})

test('hovering a header button says what it does left of the buttons where it fits, and the buttons sit a column apart', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/Users/k/proj'
  const clock = world(on, { os: 'darwin', env: { HOME: '/Users/k' }, cwd: root, top: root, dirs: { [root]: [['.env', 'file'], ['a.ts', 'file']] }, status: '## main\0', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  await clock.settle()
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'filetree', surface, component: 'Pane', requestId: 'filetree', props: paneProps(60) })
    await clock.settle()
    expect(JSON.stringify(await ui.drawn())).toContain('"gap":1')
    expect(await texts(ui)).not.toContain('reload tree and git')
    await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'button-refresh' })
    await clock.settle()
    expect(await texts(ui)).toContain('"reload tree and git "')
    await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'button-refresh' })
    await clock.settle()
    expect(await texts(ui)).not.toContain('reload tree and git')
    await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'button-hidden' })
    await clock.settle()
    expect(await texts(ui)).toContain('"hide hidden files "')
    await ui.press({ key: 'hidden' })
    await clock.settle()
    expect(await texts(ui)).toContain('"show hidden files "')
    await ui.press({ key: 'hidden' })
    await ui.pointer({ type: 'leave', x: 0, y: 0, in: 'button-hidden' })
    await clock.settle()
    await ui.unmount()
  }
  const narrow = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(24) })
  await clock.settle()
  await narrow.pointer({ type: 'enter', x: 0, y: 0, in: 'button-refresh' })
  await clock.settle()
  expect(await texts(narrow)).not.toContain('reload tree and git')
  await narrow.pointer({ type: 'leave', x: 0, y: 0, in: 'button-refresh' })
  await narrow.unmount()
})

test('long trees scroll: wheel, scrollbar drag, and a click does not jump the view', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/big'
  const names = Array.from({ length: 60 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, 'file'] as [string, 'file'])
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: names }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const props = { ...paneProps(60), scroll: { offset: 0, bodyRows: 20 } }
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props })
  await clock.settle()
  const rowsOf = async () => ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props
  let p = await rowsOf()
  expect(p.bar).toBeDefined()
  expect(p.rows[0].id).toBe(`${root}/f00.txt`)
  expect(JSON.stringify(p.rows)).not.toContain('below')
  await $.ui.scroll({ component: 'Pane', requestId: 'filetree', by: 1 } as any)
  await clock.settle()
  p = await rowsOf()
  expect(p.rows[0].id).toBe(`${root}/f03.txt`)
  await ui.post({ scrollTo: 1 }, { in: 'rows' })
  await clock.settle()
  p = await rowsOf()
  expect(p.rows.at(-1).id).toBe(`${root}/f59.txt`)
  const first = p.rows[0].id
  await ui.post({ press: p.rows[5].id }, { in: 'rows' })
  await clock.settle()
  p = await rowsOf()
  expect(p.rows[0].id).toBe(first)
  expect(p.active).toBe(p.rows[5].id)
  await ui.unmount()
})

test('desktop: a long tree draws every row and leaves the wheel to the app', { timeoutMs: 20_000 }, async ($, on) => {
  const root = '/Users/k/big'
  const names = Array.from({ length: 60 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, 'file'] as [string, 'file'])
  const clock = world(on, { os: 'darwin', env: { HOME: '/Users/k', TMPDIR: '/var/folders/x/T/' }, cwd: root, top: '', dirs: { [root]: names }, status: '', numstat: '' }, [])
  const appScrolls: number[] = []
  on('ui.scroll', (_$: any, e: any) => (appScrolls.push(e.by), {}))
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  await clock.settle()
  const props = { ...paneProps(60), scroll: { offset: 0, bodyRows: 20 } }
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props })
  await clock.settle()
  const rowsOf = async () => ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props
  let p = await rowsOf()
  expect(p.bar).toBeUndefined()
  expect(p.rows.length).toBe(60)
  expect(p.rows.at(-1).id).toBe(`${root}/f59.txt`)
  const wheel = { component: 'Pane', requestId: 'filetree', by: 1, offset: 1, bodyRows: 20, contentRows: 64, origin: { kind: 'person' } }
  expect(await $.ui.scroll(wheel as any)).toEqual({})
  expect(appScrolls).toEqual([1])
  await clock.settle()
  p = await rowsOf()
  expect(p.rows.length).toBe(60)
  expect(p.rows[0].id).toBe(`${root}/f00.txt`)
  await ui.unmount()
})

test('desktop: a very large open tree is cut with a note so the drawn tree stays within the engine bounds', { timeoutMs: 30_000 }, async ($, on) => {
  const root = '/Users/k/huge'
  const names = Array.from({ length: 5000 }, (_, i) => [`file-number-${String(i).padStart(5, '0')}.txt`, 'file'] as [string, 'file'])
  const clock = world(on, { os: 'darwin', env: { HOME: '/Users/k', TMPDIR: '/var/folders/x/T/' }, cwd: root, top: '', dirs: { [root]: names }, status: '', numstat: '' }, [])
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props: { ...paneProps(60), scroll: { offset: 0, bodyRows: 20 } } })
  await clock.settle()
  const client = ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client')
  const rows = client.props.props.rows as any[]
  expect(JSON.stringify(client.props.props).length).toBeLessThan(100_000)
  expect(rows.length).toBeLessThan(5000)
  expect(rows.at(-1).id).toBe('')
  expect(rows.at(-1).left[0].text).toContain('more rows')
  await ui.unmount()
})

test('desktop: the note under a cut tree counts every tree row it leaves out, whichever budget cuts', { timeoutMs: 30_000 }, async ($, on) => {
  const root = '/Users/kyle/Code/my-projects/filetree-ledger/hooks/pane'
  const names = Array.from({ length: 600 }, (_, i) => [`component-${String(i).padStart(3, '0')}.tsx`, 'file'] as [string, 'file'])
  const clock = world(on, { os: 'darwin', env: { HOME: '/Users/kyle' }, cwd: root, top: '', dirs: { [root]: names }, status: '', numstat: '' }, [])
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const drawn = (await ui.drawn({ in: 'rows' })) as any
  const rowsDrawn = drawn.children.filter((c: any) => c.type === 'Box').length
  expect(rowsDrawn).toBeGreaterThan(0)
  expect(rowsDrawn).toBeLessThan(600)
  expect(drawn.children.at(-1).children).toEqual([`  … ${600 - rowsDrawn} more rows, collapse folders`])
  await ui.unmount()
})

async function scrolledTree($: any, on: any) {
  const root = '/home/k/big'
  const files = Array.from({ length: 60 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, 'file'] as [string, 'file'])
  const kids = Array.from({ length: 5 }, (_, i) => [`a${i}.txt`, 'file'] as [string, 'file'])
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a', 'dir'], ...files], [`${root}/a`]: kids }, status: '', numstat: '' }, [])
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: { ...paneProps(60), scroll: { offset: 0, bodyRows: 20 } } })
  await clock.settle()
  // The window stories run with every row shown.
  await ui.press({ key: 'touched' })
  await clock.settle()
  await $.ui.scroll({ component: 'Pane', requestId: 'filetree', by: 1 } as any)
  await clock.settle()
  const ids = async () => (((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string }[]).map(r => r.id)
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  return { root, clock, ui, ids }
}

test('follow on: the tree scrolls to the file Claude reads', { timeoutMs: 20_000 }, async ($, on) => {
  const { root, clock, ui, ids } = await scrolledTree($, on)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f55.txt` } as any)
  await clock.settle()
  expect(await ids()).toContain(`${root}/f55.txt`)
  expect((await ids())[0]).not.toBe(`${root}/f02.txt`)
  await ui.unmount()
})

test('follow on: when the flash clears the window stays on the flashed rows, and a later flash scrolls to its own file', { timeoutMs: 20_000 }, async ($, on) => {
  const { root, clock, ui, ids } = await scrolledTree($, on)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f55.txt` } as any)
  await clock.settle()
  const followed = await ids()
  expect(followed).toContain(`${root}/f55.txt`)
  await clock.advance(15_000)
  await clock.settle()
  expect(await texts(ui)).not.toContain('"shimmer"')
  const held = await ids()
  expect(held[0]).toBe(followed[0])
  expect(held).toContain(`${root}/f55.txt`)
  await $.tool.call({ tool: 'Read', file_path: `${root}/a/a3.txt` } as any)
  await clock.settle()
  expect(await ids()).toContain(`${root}/a/a3.txt`)
  expect(await ids()).not.toContain(`${root}/f55.txt`)
  await ui.unmount()
})

test('follow on: a position the person scrolls to during a flash is kept when the flash clears', { timeoutMs: 20_000 }, async ($, on) => {
  const { root, clock, ui, ids } = await scrolledTree($, on)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f55.txt` } as any)
  await clock.settle()
  await $.ui.scroll({ component: 'Pane', requestId: 'filetree', by: -10 } as any)
  await clock.settle()
  const chosen = (await ids())[0]
  expect(chosen).not.toBe((await ids()).find(id => id.endsWith('f55.txt')))
  await clock.advance(15_000)
  await clock.settle()
  expect((await ids())[0]).toBe(chosen)
  await ui.unmount()
})

test('follow off: a flash clearing leaves the window where the person put it', { timeoutMs: 20_000, options: { follow: 'off' } }, async ($, on) => {
  const { root, clock, ui, ids } = await scrolledTree($, on)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f05.txt` } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  await clock.advance(15_000)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  await ui.unmount()
})

test('follow off: reads, writes and folders Claude opens above the view never move it', { timeoutMs: 20_000, options: { follow: 'off' } }, async ($, on) => {
  const { root, clock, ui, ids } = await scrolledTree($, on)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f55.txt` } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  expect(await ids()).not.toContain(`${root}/f55.txt`)
  await $.tool.call({ tool: 'Read', file_path: `${root}/f05.txt` } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  expect(await texts(ui)).toContain(shimmer('f05.txt', 'purple'))
  await $.tool.call({ tool: 'Read', file_path: `${root}/a/a3.txt` } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  await $.tool.call({ tool: 'Edit', file_path: `${root}/f40.txt`, old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f02.txt`)
  await $.ui.scroll({ component: 'Pane', requestId: 'filetree', by: 1 } as any)
  await clock.settle()
  expect((await ids())[0]).toBe(`${root}/f05.txt`)
  await ui.unmount()
})

test('copies paths, Home and End, and a commit made outside Claude refreshes git status', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['.git', 'dir'], ['a.txt', 'file'], ['b.txt', 'file'], ['c.txt', 'file']], [`${root}/.git`]: [['index', 'file'], ['HEAD', 'file']] }, status: '## main\0', numstat: '', mtimes: {} }
  const clock = world(on, w, ran)
  const copied: string[] = []
  on('ui.copy', (_$: any, e: any) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await ui.post({ copy: `${root}/b.txt` }, { in: 'rows' })
  await ui.post({ copy: `${root}/b.txt`, shift: true }, { in: 'rows' })
  await clock.settle()
  expect(copied).toEqual(['b.txt', `${root}/b.txt`])
  await ui.post({ key: 'end' }, { in: 'rows' })
  await clock.settle()
  const rowsOf = async () => ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props
  expect((await rowsOf()).active).toBe(`${root}/c.txt`)
  await ui.post({ key: 'home' }, { in: 'rows' })
  await clock.settle()
  expect((await rowsOf()).active).toBe(`${root}/.git`)
  const statuses = () => ran.filter(a => a.includes('status')).length
  await clock.advance(4_000)
  const before = statuses()
  w.mtimes![`${root}/.git/index`] = 1_800_000_001_000
  await clock.advance(2_100)
  expect(statuses()).toBeGreaterThan(before)
  const after = statuses()
  await clock.advance(4_000)
  expect(statuses()).toBe(after)
  w.mtimes![`${root}/.git/HEAD`] = 1_800_000_002_000
  await clock.advance(2_100)
  expect(statuses()).toBeGreaterThan(after)
  await ui.unmount()
})

test('a file named HEAD or index in the project does not sync git; the git dir a .git file points to does', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const gitdir = '/home/k/gitdirs/proj'
  const w: World = {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, status: '## main\0', numstat: '', mtimes: {},
    dirs: { [root]: [['.git', 'file'], ['HEAD', 'file'], ['docs', 'dir']], [`${root}/docs`]: [['index', 'file']], [gitdir]: [['index', 'file'], ['HEAD', 'file']] },
    files: { [`${root}/.git`]: `gitdir: ${gitdir}\n` },
  }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.advance(3_000)
  const statuses = () => ran.filter(a => a.includes('status')).length
  const before = statuses()
  w.mtimes![`${root}/HEAD`] = 1_800_000_001_000
  w.mtimes![`${root}/docs/index`] = 1_800_000_001_000
  await clock.advance(4_100)
  expect(statuses()).toBe(before)
  w.mtimes![`${gitdir}/HEAD`] = 1_800_000_001_000
  await clock.advance(2_100)
  expect(statuses()).toBeGreaterThan(before)
})

test('the git poll survives the index going missing, and stops once the tree leaves the repo', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const other = '/home/k/notes'
  const w: World = {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, status: '## main\0', numstat: '', mtimes: {},
    dirs: { [root]: [['.git', 'dir'], ['a.txt', 'file']], [`${root}/.git`]: [['index', 'file'], ['HEAD', 'file']], [other]: [['n.md', 'file']] },
  }
  const clock = world(on, w, ran)
  on('classic.CwdChanged', () => ({}))
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.advance(3_000)
  const statuses = () => ran.filter(a => a.includes('status')).length
  const before = statuses()
  w.dirs[`${root}/.git`] = [['HEAD', 'file']]
  await clock.advance(6_100)
  expect(statuses()).toBe(before + 1)
  w.dirs[`${root}/.git`] = [['index', 'file'], ['HEAD', 'file']]
  await clock.advance(2_100)
  expect(statuses()).toBe(before + 2)
  expect(ran.filter(a => a[0] === 'toast')).toEqual([])
  w.cwd = other
  w.top = ''
  await $.classic.CwdChanged({ old_cwd: root, new_cwd: other } as any)
  await clock.advance(3_000)
  const moved = statuses()
  w.mtimes![`${root}/.git/index`] = 1_800_000_009_000
  await clock.advance(4_100)
  expect(statuses()).toBe(moved)
})

test('sidebar only: no pane in the default layout, and an inline pane closes itself', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const opened: unknown[] = []
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.txt', 'file']] }, status: '', numstat: '' }, ran, { opens: opened })
  const closed: unknown[] = []
  on('ui.close', (_$: any, e: any) => {
    closed.push(e)
    return { value: undefined }
  })
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const before = opened.length
  const r = await $.command.run({ command: 'filetree', args: '', origin: { kind: 'person' }, presentation: { isFullscreen: false, columns: 200 } } as any)
  expect(JSON.stringify(r)).toContain('/tui fullscreen')
  expect(opened.length).toBe(before)
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: { ...paneProps(60), placement: 'inline' } })
  await clock.settle()
  expect(closed.length).toBeGreaterThan(0)
  await ui.unmount()
})

test('in the desktop app /filetree opens the pane without the terminal layout checks', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const opens: unknown[] = []
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.txt', 'file']] }, status: '', numstat: '' }, ran, { opens })
  on('session.surfaces', () => ({ value: ['desktop'] }))
  await $.session.start({ cwd: root, surface: null, isInteractive: false })
  await clock.settle()
  const before = opens.length
  const r = await $.command.run({ command: 'filetree', args: '', origin: { kind: 'sdk' }, presentation: { isFullscreen: false, columns: 80 } } as any)
  await clock.settle()
  expect(JSON.stringify(r)).toContain('File tree on')
  expect(opens.length).toBeGreaterThan(before)
  expect(opens.at(-1)).toMatchObject({ id: 'filetree', focus: true })
})

for (const hints of ['on', 'off'] as const) {
  test(`hints ${hints}: outside a repo the git init line ${hints === 'on' ? 'shows' : 'is hidden and the tree takes its row'}`, { timeoutMs: 20_000, options: { hints } }, async ($, on) => {
    const root = '/home/k/big'
    const names = Array.from({ length: 60 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, 'file'] as [string, 'file'])
    const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: names }, status: '', numstat: '' }, [])
    await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
    await clock.settle()
    const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: { ...paneProps(60), scroll: { offset: 0, bodyRows: 20 } } })
    await clock.settle()
    const drawn = (await ui.drawn()) as any
    expect(JSON.stringify(drawn).includes('git init')).toBe(hints === 'on')
    expect(drawn.children.find((c: any) => c.type === 'Client').props.props.rows.length).toBe(hints === 'on' ? 18 : 19)
    await ui.unmount()
  })
}

test('after a touch the pane shows the touched files, their folders and rows with a git letter; a click shows a folder in full, the next click closes it', { timeoutMs: 20_000 }, async ($, on) => {
  const root = '/home/k/code'
  const tui = `${root}/app/packages/tui`
  const many = (n: number, ext: string) => Array.from({ length: n }, (_, i) => [`f${i}.${ext}`, 'file'] as [string, 'file'])
  const dirs = {
    [root]: [['app', 'dir'], ['other', 'dir'], ...many(5, 'md')],
    [`${root}/app`]: [['packages', 'dir'], ...many(4, 'json')],
    [`${root}/app/packages`]: [['tui', 'dir'], ['web', 'dir']],
    [tui]: [['scripts', 'dir'], ['src', 'dir'], ...many(3, 'toml')],
    [`${tui}/scripts`]: [['run.sh', 'file'], ...many(6, 'sh')],
    [`${tui}/src`]: [['tiers.ts', 'file'], ...many(8, 'ts')],
    [`${root}/other`]: [],
    [`${root}/app/packages/web`]: [],
  } as World['dirs']
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs, status: '', numstat: '' }, [])
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(40) })
  await clock.settle()
  const lines = async () =>
    (((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { left: { text: string }[] }[]).map(r => r.left.map(s => s.text).join(''))
  // Before the first touch every row of the root shows.
  expect((await lines()).length).toBe(7)
  await $.tool.call({ tool: 'Read', file_path: `${tui}/scripts/run.sh` } as any)
  await $.tool.call({ tool: 'Edit', file_path: `${tui}/src/tiers.ts`, old_string: 'a', new_string: 'b' } as any)
  await clock.advance(16_000)
  await clock.settle()
  // app and packages each show one row, an open folder, so the three folders share a row.
  expect(await lines()).toEqual(['▾ ■ app/packages/tui ⋯', '  ▾ ■ scripts ⋯', '      · run.sh', '  ▾ ■ src ⋯', '      · tiers.ts'])
  const shown = await texts(ui)
  expect(shown).toContain('"text":"run.sh","color":"#a874d6"')
  expect(shown).toContain('"text":"tiers.ts","color":"#d29267"')
  await ui.post({ press: `${tui}/scripts` }, { in: 'rows' })
  await clock.settle()
  expect((await lines()).slice(1, 9)).toEqual(['  ▾ ■ scripts', '      · f0.sh', '      · f1.sh', '      · f2.sh', '      · f3.sh', '      · f4.sh', '      · f5.sh', '      · run.sh'])
  await ui.post({ press: `${tui}/scripts` }, { in: 'rows' })
  await clock.settle()
  expect((await lines()).slice(1, 3)).toEqual(['  ▸ ■ scripts', '  ▾ ■ src ⋯'])
  // Each press on the joined row shows the rows of the deepest folder of the row that hides some.
  await ui.post({ press: tui }, { in: 'rows' })
  await clock.settle()
  expect(await lines()).toEqual(['▾ ■ app/packages/tui ⋯', '  ▸ ■ scripts', '  ▾ ■ src ⋯', '      · tiers.ts', '    · f0.toml', '    · f1.toml', '    · f2.toml'])
  await ui.post({ press: tui }, { in: 'rows' })
  await clock.settle()
  expect((await lines()).slice(0, 3)).toEqual(['▾ ■ app/packages ⋯', '  ▾ ■ tui', '    ▸ ■ scripts'])
  expect(await lines()).toContain('  ▸ ■ web')
  await ui.press({ key: 'touched' })
  await clock.settle()
  expect((await lines()).length).toBe(7 + 5 + 2 + 5 + 9)
  expect(await texts(ui)).toContain('"text":"tiers.ts","color":"#d29267"')
  // The touched files keep their rows and colors until a later touch, however long that takes;
  // a touch ten minutes after them takes their place.
  await ui.press({ key: 'touched' })
  await clock.advance(3_600_000)
  await clock.settle()
  expect(await texts(ui)).toContain('"text":"tiers.ts","color":"#d29267"')
  await $.tool.call({ tool: 'Read', file_path: `${root}/f0.md` } as any)
  await clock.advance(16_000)
  await clock.settle()
  expect(await lines()).toEqual(['▾ ■ app/packages ⋯', '  ▾ ■ tui', '    ▸ ■ scripts', '    ▾ ■ src ⋯', '      · f0.toml', '      · f1.toml', '      · f2.toml', '  ▸ ■ web', '  · f0.md'])
  expect(await texts(ui)).not.toContain('"text":"tiers.ts"')
  await ui.unmount()
})

test('a narrow pane: rows that share a folder below the root start at the left edge under a line that names the folder; the desktop app indents from the root', { timeoutMs: 20_000 }, async ($, on) => {
  const root = '/home/k/code'
  const src = `${root}/app/packages/tui/src`
  const files = Array.from({ length: 30 }, (_, i) => [`f${String(i).padStart(2, '0')}.ts`, 'file'] as [string, 'file'])
  const dirs = { [root]: [['app', 'dir']], [`${root}/app`]: [['packages', 'dir']], [`${root}/app/packages`]: [['tui', 'dir']], [`${root}/app/packages/tui`]: [['src', 'dir']], [src]: files } as World['dirs']
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs, status: '', numstat: '' }, [])
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const props = { ...paneProps(26), scroll: { offset: 0, bodyRows: 16 } }
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props })
  await clock.settle()
  const rowsOf = async (pane: any) => ((await pane.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string; left: { text: string }[] }[]
  expect(JSON.stringify(await ui.drawn())).not.toContain('packages/tui/src/')
  expect((await rowsOf(ui)).length).toBe(1)
  await ui.press({ key: 'touched' })
  await $.tool.call({ tool: 'Read', file_path: `${src}/f20.ts` } as any)
  await clock.advance(16_000)
  await clock.settle()
  const rows = await rowsOf(ui)
  expect(JSON.stringify(await ui.drawn())).toContain('"app/packages/tui/src/"')
  // The folder line takes one of the 14 rows the tree has.
  expect(rows.length).toBe(13)
  expect(rows.every(r => r.id.startsWith(`${src}/`) && r.left[0]?.text === '')).toBe(true)
  expect(JSON.stringify(await ui.drawn())).toContain('"wrap":"truncate-end"')
  await ui.unmount()
  const desktop = await $.ui.mount({ plugin: 'filetree', surface: 'desktop', component: 'Pane', requestId: 'filetree', props })
  await clock.settle()
  expect(JSON.stringify(await desktop.drawn())).not.toContain('"app/packages/tui/src/"')
  // The four folders above the file share one row, so the file sits one level in.
  expect((await rowsOf(desktop)).find(r => r.id === `${src}/f20.ts`)?.left[0]?.text).toBe('  ')
  await desktop.unmount()
})

test('the branch row says clean when the repo has no changed files and no changed lines, and shows the totals otherwise', { timeoutMs: 20_000 }, async ($, on) => {
  const root = '/home/k/repo'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['src', 'dir']], [`${root}/src`]: [['a.ts', 'file']] }, status: '## main\0', numstat: '' }
  const clock = world(on, w, [])
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const pane = async () => JSON.stringify(await ui.drawn())
  expect(await pane()).toContain('"main"')
  expect(await pane()).toContain('" clean"')
  w.status = '## main\0 M src/a.ts\0'
  w.numstat = '3\t1\tsrc/a.ts\0'
  await ui.press({ key: 'refresh' })
  await clock.settle()
  const dirty = await pane()
  expect(dirty).not.toContain('" clean"')
  expect(dirty).toContain('" +3"')
  expect(dirty).toContain('" M:1"')
  const rows = JSON.stringify(await ui.drawn({ in: 'rows' }))
  expect(rows).toContain('"children":[" M"]')
  expect(rows).not.toContain('M:1')
  await ui.unmount()
})
