import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, STAMP, texts, world } from './world'

test('size column: the button moves from dates to sizes, folders are sized with du, an edit re-sizes its folders, then line changes and dates follow', { timeoutMs: 20_000, options: { column: 'date' } }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root,
    dirs: { [root]: [['src', 'dir'], ['README.md', 'file']], [`${root}/src`]: [['a.ts', 'file']] },
    status: '## main\0', numstat: '',
    du: { [`${root}/src`]: `2048\t${root}/src\n` },
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  expect(await texts(ui)).toMatch(STAMP)
  expect(ran.some(a => a[0] === 'du')).toBe(false)
  await ui.press({ key: 'size' })
  await clock.settle()
  const sized = await texts(ui)
  expect(sized).not.toMatch(STAMP)
  expect(sized).toContain(' 1 B')
  expect(sized).toContain(' 2.0 M')
  expect(ran).toContainEqual(['du', '-skxH', `${root}/src`])
  const before = ran.filter(a => a[0] === 'du').length
  await $.tool.call({ tool: 'Edit', file_path: `${root}/src/a.ts`, old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  await ui.press({ key: 'refresh' })
  await clock.settle()
  expect(ran.filter(a => a[0] === 'du').length).toBeGreaterThan(before)
  await ui.press({ key: 'size' })
  await clock.settle()
  const changes = await texts(ui)
  expect(changes).not.toMatch(STAMP)
  expect(changes).not.toContain(' 2.0 M')
  await ui.press({ key: 'size' })
  await clock.settle()
  expect(await texts(ui)).toMatch(STAMP)
  await ui.unmount()
})

test('size column on Windows sums file sizes with fs.list instead of du', { timeoutMs: 20_000, options: { column: 'size' } }, async ($, on) => {
  const ran: Ran = []
  const root = 'C:/Users/k/proj'
  const clock = world(on, {
    os: 'win32', env: { OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\k' }, cwd: root, top: '',
    dirs: { [root]: [['src', 'dir']], [`${root}/src`]: [['a.ts', 'file'], ['b.ts', 'file'], ['lib', 'dir']], [`${root}/src/lib`]: [['c.ts', 'file']] },
    status: '', numstat: '',
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  expect(await texts(ui)).toContain(' 3 B')
  expect(ran.some(a => a[0] === 'du')).toBe(false)
  await ui.unmount()
})

test('a folder whose size job goes stale mid-run is sized again instead of waiting forever', { timeoutMs: 20_000, options: { column: 'size' } }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root,
    dirs: { [root]: [['src', 'dir']], [`${root}/src`]: [['a.ts', 'file']] },
    status: '## main\0', numstat: '',
    du: { [`${root}/src`]: `2048\t${root}/src\n` },
    duDelays: [1_000],
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  await $.tool.call({ tool: 'Edit', file_path: `${root}/src/a.ts`, old_string: 'a', new_string: 'b' } as any)
  await clock.settle()
  await clock.advance(1_500)
  await clock.settle()
  expect(await texts(ui)).toContain(' 2.0 M')
  await ui.unmount()
})

test('on Windows a folder size does not walk into linked folders, like du', { timeoutMs: 20_000, options: { column: 'size' } }, async ($, on) => {
  const ran: Ran = []
  const root = 'C:/Users/k/proj'
  const clock = world(on, {
    os: 'win32', env: { OS: 'Windows_NT', USERPROFILE: 'C:\\Users\\k' }, cwd: root, top: '',
    dirs: { [root]: [['src', 'dir']], [`${root}/src`]: [['a.ts', 'file'], ['b.ts', 'file'], ['back', 'dir']], [`${root}/src/back`]: [['x', 'file'], ['y', 'file'], ['z', 'file'], ['w', 'file']] },
    links: ['/Users/k/proj/src/back'],
    status: '', numstat: '',
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain(' 2 B')
  expect(shown).not.toContain(' 6 B')
  await ui.unmount()
})

test('age column: files show how long ago they changed, the button cycles ages, sizes, line changes and back, and the ages move on with the clock', { timeoutMs: 20_000, options: { column: 'age' } }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const now = 1_800_000_000_000
  const clock = world(on, {
    os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: root,
    dirs: { [root]: [['fresh.md', 'file'], ['recent.ts', 'file'], ['README.md', 'file']] },
    mtimes: { [`${root}/fresh.md`]: now - 30_000, [`${root}/recent.ts`]: now - 12 * 60_000 },
    status: '## main\0', numstat: '',
  }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  let shown = await texts(ui)
  expect(shown).not.toMatch(STAMP)
  for (const label of [' now', ' 12m', ' 2023']) expect(shown).toContain(label)
  await ui.press({ key: 'size' })
  await clock.settle()
  shown = await texts(ui)
  expect(shown).toContain(' 1 B')
  expect(shown).not.toContain(' 12m')
  await ui.press({ key: 'size' })
  await clock.settle()
  expect(await texts(ui)).not.toContain(' 12m')
  await ui.press({ key: 'size' })
  await clock.settle()
  expect(await texts(ui)).toContain(' 12m')
  await clock.advance(3 * 60_000)
  await clock.settle()
  shown = await texts(ui)
  expect(shown).toContain(' 3m')
  expect(shown).toContain(' 15m')
  await ui.unmount()
})

test('line changes column by default: unchanged files show nothing, changed files their counts, a new file its lines, folders the sums', { timeoutMs: 20_000 }, async ($, on) => {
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
  await ui.post({ press: `${root}/src` }, { in: 'rows' })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).not.toMatch(STAMP)
  expect(shown).not.toContain(' 1 B')
  expect(shown).toContain('"text":" +3","color"')
  expect(shown).toContain('"text":" +2","color"')
  expect(shown).toContain('"text":" +4","color"')
  expect(shown).toContain('"text":" +9","color"')
  expect(ran.some(a => a[0] === 'du')).toBe(false)
  await ui.unmount()
})

test('line changes column outside a repo leaves the column empty', { timeoutMs: 20_000, options: { column: 'diff' } }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/scratch'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('a.ts')
  expect(shown).not.toMatch(STAMP)
  expect(shown).not.toContain(' +')
  await ui.unmount()
})

test('the column a person picked stays when the tree moves to another folder', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const root = '/home/k/proj'
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']], '/home/k': [['proj', 'dir'], ['notes.md', 'file']] }, status: '', numstat: '' }, ran)
  await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  await clock.settle()
  expect(await texts(ui)).not.toMatch(STAMP)
  await ui.press({ key: 'size' })
  await clock.settle()
  expect(await texts(ui)).toMatch(STAMP)
  await ui.press({ key: 'up' })
  await clock.settle()
  const shown = await texts(ui)
  expect(shown).toContain('notes.md')
  expect(shown).toMatch(STAMP)
  await ui.unmount()
})

for (const glyphs of ['plain', 'nerd'] as const) {
  test(`column button with ${glyphs} glyphs: its icon shows the current mode and its hint names that mode and the next`, { timeoutMs: 20_000, options: { glyphs } }, async ($, on) => {
    const ran: Ran = []
    const root = '/home/k/proj'
    const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: root, top: '', dirs: { [root]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
    await $.session.start({ cwd: root, surface: 'terminal', isInteractive: true })
    await clock.settle()
    const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
    await clock.settle()
    await ui.pointer({ type: 'enter', x: 0, y: 0, in: 'button-size' })
    const modes = [
      { plain: '±', nerd: '\u{f440}', hint: 'line changes · show dates' },
      { plain: '◷', nerd: '\u{f0150}', hint: 'dates · show sizes' },
      { plain: 'Σ', nerd: '\u{f02ca}', hint: 'sizes · show line changes' },
      { plain: '±', nerd: '\u{f440}', hint: 'line changes · show dates' },
    ]
    for (const [i, mode] of modes.entries()) {
      if (i > 0) await ui.press({ key: 'size' })
      await clock.settle()
      const shown = await texts(ui)
      expect(shown).toContain(`"id":"size","label":"${mode[glyphs]}","dim":false`)
      expect(shown).toContain(`"${mode.hint} "`)
    }
    await ui.unmount()
  })
}
