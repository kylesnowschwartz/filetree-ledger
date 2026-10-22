import { expect, test } from 'claude-code/testing'

import { ancestorsOf } from '../hooks/paths/posix'
import { clearsState, fullscreen, paneProps, type Ran, texts, type World, world } from './world'

const cleared = { reason: 'clear', sessionId: 'test-session', resume: { id: 'test-session' } } as any

test('after /clear the tree and theme rebuild, a pinned folder stays, and later draws do not rebuild again', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const theme = { toml: 'dark_background = "#161622"\n', mtimeMs: 1 }
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file'], ['sub', 'dir']], [`${root}/sub`]: [['b.ts', 'file']] }, status: '', numstat: '', theme }, ran)
  const state = clearsState(on)
  expect(ancestorsOf('/repo/a.ts', '')).toEqual([])
  expect(ancestorsOf('/repo2/a.ts', '/repo')).toEqual([])
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await $.session.end(cleared)
  state.empty()
  await ui.redraw()
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain(`"id":"${root}/a.ts"`)
  expect(shown).toContain('"backgroundColor":"#161622"')
  const writes = state.writes.length
  await ui.redraw()
  await ui.redraw()
  await clock.settle()
  expect(state.writes.length).toBe(writes)
  await $.command.run(fullscreen(`${root}/sub`))
  await clock.settle()
  await $.session.end(cleared)
  state.empty()
  await ui.redraw()
  await clock.settle()
  const pinned = await texts(ui)
  expect(pinned).toContain(`"id":"${root}/sub/b.ts"`)
  expect(pinned).not.toContain(`"id":"${root}/a.ts"`)
  await ui.unmount()
})

test('the tree rebuilds after /clear when the values are emptied before the session ends too', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  const state = clearsState(on)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  state.empty()
  await ui.redraw()
  await clock.settle()
  expect(await texts(ui)).not.toContain(`"id":"${root}/a.ts"`)
  await $.session.end(cleared)
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/a.ts"`)
  await ui.unmount()
})

test('with no pane drawn, the prompt after /clear rebuilds the tree and theme on the pinned folder', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const theme = { toml: 'dark_background = "#161622"\n', mtimeMs: 1 }
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file'], ['sub', 'dir']], [`${root}/sub`]: [['b.ts', 'file']] }, status: '', numstat: '', theme }, ran)
  const state = clearsState(on)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  await $.command.run(fullscreen(`${root}/sub`))
  await clock.settle()
  await $.session.end(cleared)
  state.empty()
  await clock.settle()
  await $.prompt.submit({ text: 'next', wait: false } as any)
  await clock.settle()
  expect(state.writes).toContain('theme')
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain(`"id":"${root}/sub/b.ts"`)
  expect(shown).toContain('"backgroundColor":"#161622"')
  await ui.unmount()
})

test('an older directory listing never overwrites a newer one', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['old.txt', 'file']] }, status: '', numstat: '', delays: {} }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  w.delays = { [root]: [1_000] }
  await ui.press({ key: 'refresh' })
  w.dirs[root] = [['new.txt', 'file']]
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(await texts(ui)).toContain('new.txt')
  await clock.advance(1_500)
  const shown = await texts(ui)
  expect(shown).toContain('new.txt')
  expect(shown).not.toContain('old.txt')
  await ui.unmount()
})

test('a listing error keeps the cached rows and says so', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.txt', 'file']] }, status: '', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  w.denied = [root]
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/a.txt"`)
  expect(ran.some(a => a[0] === 'toast' && (a[1] ?? '').includes('could not list'))).toBe(true)
  await ui.unmount()
})

test('a cwd change moves the tree and drops the old selection before the next prompt', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const a = '/home/k/repo-a'
  const b = '/home/k/repo-b'
  const c = '/home/k/repo-c'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: a, top: '', dirs: { [a]: [['a.txt', 'file']], [b]: [['b.txt', 'file']], [c]: [['c.txt', 'file']] }, status: '', numstat: '' }
  const clock = world(on, w, ran)
  on('classic.CwdChanged', () => ({}))
  await $.session.start({ cwd: a, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await ui.post({ press: `${a}/a.txt` }, { in: 'rows' })
  await clock.settle()
  w.cwd = b
  const sent = await $.prompt.submit({ text: 'what is this?', wait: false } as any)
  expect(JSON.stringify(sent)).not.toContain(`${a}/a.txt`)
  await clock.settle()
  expect(await texts(ui)).toContain('b.txt')
  w.cwd = c
  await $.classic.CwdChanged({ old_cwd: b, new_cwd: c } as any)
  await clock.settle()
  expect(await texts(ui)).toContain('c.txt')
  await ui.unmount()
})

test('the worktree tools move the tree, as the call returns or just after it, and a subagent call does not', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const a = '/home/k/repo'
  const wt = `${a}/.claude/worktrees/x`
  const sub = `${a}/.claude/worktrees/y`
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: a, top: '', dirs: { [a]: [['a.txt', 'file']], [wt]: [['x.txt', 'file']], [sub]: [['y.txt', 'file']] }, status: '', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: a, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  w.tool = e => {
    if (e.tool !== 'EnterWorktree') return undefined
    w.cwd = wt
    return { result: { worktreePath: wt, message: '' } }
  }
  await $.tool.call({ tool: 'EnterWorktree', name: 'x' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${wt}/x.txt"`)
  w.tool = e => {
    if (e.tool !== 'ExitWorktree') return undefined
    void clock.sleep(100).then(() => {
      w.cwd = a
    })
    return { result: { action: 'keep', originalCwd: a, worktreePath: wt, message: '' } }
  }
  await $.tool.call({ tool: 'ExitWorktree', action: 'keep' } as any)
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${wt}/x.txt"`)
  await clock.advance(500)
  expect(await texts(ui)).toContain(`"id":"${a}/a.txt"`)
  w.tool = e => {
    if (e.tool !== 'EnterWorktree') return undefined
    w.cwd = sub
    return { result: { worktreePath: sub, message: '' } }
  }
  await $.tool.call({ tool: 'EnterWorktree', name: 'y', agentId: 'ab12cdag10123456789' } as any)
  await clock.advance(500)
  const shown = await texts(ui)
  expect(shown).toContain(`"id":"${a}/a.txt"`)
  expect(shown).not.toContain('y.txt')
  await ui.unmount()
})

test('open at start off: no pane at start, on a cwd change or a prompt, until /filetree opens it', { timeoutMs: 20_000, options: { start: 'off' } }, async ($, on) => {
  const ran: Ran = []
  const a = '/home/k/repo-a'
  const b = '/home/k/repo-b'
  const c = '/home/k/repo-c'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: a, top: '', dirs: { [a]: [['a.txt', 'file']], [b]: [['b.txt', 'file']], [c]: [['c.txt', 'file']] }, status: '', numstat: '' }
  const opens: unknown[] = []
  const clock = world(on, w, ran, { opens })
  on('classic.CwdChanged', () => ({}))
  const before = opens.length
  await $.session.start({ cwd: a, surface: 'terminal', isInteractive: true })
  await clock.settle()
  w.cwd = b
  await $.prompt.submit({ text: 'look at @b.txt', wait: false } as any)
  await clock.settle()
  w.cwd = c
  await $.classic.CwdChanged({ old_cwd: b, new_cwd: c } as any)
  await clock.settle()
  await $.session.start({ cwd: c, surface: 'terminal', isInteractive: true })
  await clock.settle()
  expect(opens.length).toBe(before)
  await $.command.run(fullscreen(''))
  await clock.settle()
  expect(opens.slice(before)).toContainEqual(expect.objectContaining({ id: 'filetree', focus: true }))
  const shown = opens.length
  w.cwd = a
  await $.classic.CwdChanged({ old_cwd: c, new_cwd: a } as any)
  await clock.settle()
  expect(opens.length).toBeGreaterThan(shown)
})

test('an @mention resolves against the session directory, not the tree root', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const home = '/home/k'
  const cwd = `${home}/proj`
  const dirs: World['dirs'] = { [home]: [['proj', 'dir'], ['src', 'dir']], [`${home}/src`]: [['a.ts', 'file']], [cwd]: [['src', 'dir']], [`${cwd}/src`]: [['a.ts', 'file']] }
  const clock = world(on, { os: 'linux', env: { HOME: home }, cwd, top: '', dirs, status: '', numstat: '' }, ran)
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await $.command.run(fullscreen('..'))
  await clock.settle()
  await $.prompt.submit({ text: 'look at @src/a.ts', wait: false } as any)
  await clock.settle()
  const rows = (((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string }[]).map(r => r.id)
  expect(rows).toContain(`${cwd}/src/a.ts`)
  expect(rows).not.toContain(`${home}/src/a.ts`)
  await ui.unmount()
})

test('search matches relative paths, and a refresh or a click in the tree picks up files added since the index was built', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root, dirs: { [root]: [['src', 'dir'], ['alpha.txt', 'file']], [`${root}/src`]: [['a.ts', 'file']] }, status: '## main\0', numstat: '' }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await ui.input({ key: 'q', text: 'src/a.ts', kind: 'change' })
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/src/a.ts"`)
  await ui.input({ key: 'q', text: 'alpha', kind: 'change' })
  await clock.settle()
  w.dirs[`${root}/src`] = [['a.ts', 'file'], ['beta.ts', 'file']]
  await ui.press({ key: 'refresh' })
  await ui.input({ key: 'q', text: 'beta', kind: 'change' })
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/src/beta.ts"`)
  w.dirs[`${root}/src`] = [['a.ts', 'file'], ['beta.ts', 'file'], ['gamma.ts', 'file']]
  await clock.advance(2_500)
  await ui.post({ key: 'down' }, { in: 'rows' })
  await clock.settle()
  await ui.input({ key: 'q', text: 'gamma', kind: 'change' })
  await clock.settle()
  expect(await texts(ui)).toContain(`"id":"${root}/src/gamma.ts"`)
  await ui.unmount()
})

test('a pinned path with dot segments resolves to the same folder', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: '/home/k', top: '', dirs: { [root]: [['a.ts', 'file']], [`${root}/src`]: [] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: '/home/k', surface: 'terminal', isInteractive: true })
  await clock.settle()
  const r = await $.command.run(fullscreen(`${root}/./src/..`))
  expect(JSON.stringify(r)).toContain('File tree on ~/proj.')
})
