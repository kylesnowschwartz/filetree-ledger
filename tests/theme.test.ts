import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, texts, type World, world } from './world'

test('the pane takes its background from the Omarchy theme and follows a theme switch', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const w: World = { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '', theme: { toml: 'background = "#1e1e2e"\ndark_background = "#161622"\n', mtimeMs: 1 } }
  const clock = world(on, w, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  expect(await texts(ui)).toContain('"backgroundColor":"#161622"')
  w.theme = { toml: 'background = "#fafafa"\n', mtimeMs: 2 }
  await clock.advance(2_000)
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('"backgroundColor":"#fafafa"')
  expect(shown).not.toContain('#161622')
  await ui.unmount()
})

test('without an Omarchy theme the pane keeps the terminal background and nothing polls', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const stats = ran.filter(a => a[0] === 'theme-stat').length
  await clock.advance(10_000)
  await clock.settle()
  expect(ran.filter(a => a[0] === 'theme-stat').length).toBe(stats)
  expect(await texts(ui)).not.toContain('"backgroundColor":"#')
  await ui.unmount()
})
