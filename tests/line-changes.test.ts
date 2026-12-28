import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, texts, world } from './world'

test('the right column: unchanged files show nothing, changed files their counts, a new file its lines, closed folders the sums', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root,
    dirs: { [root]: [['src', 'dir'], ['README.md', 'file']], [`${root}/src`]: [['a.ts', 'file'], ['new.ts', 'file'], ['staged.ts', 'file'], ['blob.bin', 'file']] },
    status: '## main\0 M src/a.ts\0A  src/staged.ts\0?? src/new.ts\0?? src/blob.bin\0', numstat: '3\t1\tsrc/a.ts\0' + '4\t0\tsrc/staged.ts\0',
    files: { [`${root}/src/new.ts`]: 'one\ntwo\n', [`${root}/src/blob.bin`]: 'x\0y\n' },
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const closed = await texts(ui)
  expect(closed).toContain('"text":" +9","color"')
  expect(closed).toContain('"text":" ?","color"')
  await ui.post({ press: `${root}/src` }, { in: 'rows' })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('"text":" +3","color"')
  expect(shown).toContain('"text":" +2","color"')
  expect(shown).toContain('"text":" +4","color"')
  expect(shown).not.toContain(' +9')
  await ui.unmount()
})

test('the right column outside a repo is empty', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('a.ts')
  expect(shown).not.toContain(' +')
  await ui.unmount()
})
