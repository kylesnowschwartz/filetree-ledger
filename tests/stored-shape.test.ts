import { expect, test } from 'claude-code/testing'

import { emptyTree } from '../hooks/tree/model'
import { paneProps, type Ran, STAMP, storedEarlier, texts, world } from './world'

const ROOT = '/home/k/proj'
const ghost = { id: `${ROOT}/ghost.ts`, parent: ROOT, name: 'ghost.ts', kind: 'file', hidden: false, mtime: 0, size: 0, loaded: false }

async function shownAfterStart($: any, on: any, stored: unknown, key = 'tree'): Promise<string> {
  const ran: Ran = []
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: ROOT, top: '', dirs: { [ROOT]: [['.env', 'file'], ['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  storedEarlier(on, key, stored)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(60) })
  const shown = await texts(ui)
  await ui.unmount()
  return shown
}

test('a tree an earlier build stored without a shape reads as empty, so the pane lists the cwd again', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, { root: ROOT, nodes: [ghost], expanded: [] })
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('ghost.ts')
})

test('a tree stored in the current layout is kept as stored', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, { ...emptyTree(ROOT), nodes: [ghost] })
  expect(shown).toContain('ghost.ts')
})

test('a tree stored with counts as number lists reads as empty', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, { ...emptyTree(ROOT), shape: 1, nodes: [ghost], counts: { [ROOT]: [1, 0, 0] }, diff: { [ghost.id]: [2, 1] } })
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('ghost.ts')
})

test('a tree stored with the flash as four separate fields reads as empty', { timeoutMs: 20_000 }, async ($, on) => {
  const { flash: _, ...rest } = emptyTree(ROOT)
  const shown = await shownAfterStart($, on, { ...rest, shape: 2, nodes: [ghost], flash: [], flashDim: [], flashOn: false, flashTones: {} })
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('ghost.ts')
})

test('a tree stored with a flash that has no steady rows reads as empty', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, { ...emptyTree(ROOT), shape: 3, nodes: [ghost], flash: { bright: [ghost.id], dimmed: [], tones: {} } })
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('ghost.ts')
})

test('a tree stored with the size column as a boolean reads as empty', { timeoutMs: 20_000 }, async ($, on) => {
  const { column: _, ...rest } = emptyTree(ROOT)
  const shown = await shownAfterStart($, on, { ...rest, shape: 4, nodes: [ghost], showSize: false })
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('ghost.ts')
})

// A tree in the layout before the flash record, holding the person's view choices.
const olderWith = (choices: Record<string, unknown>) => {
  const { flash: _, ...rest } = emptyTree(ROOT)
  return { ...rest, shape: 2, nodes: [ghost], flash: [], flashDim: [], flashOn: false, flashTones: {}, ...choices }
}

test('a tree of an older layout keeps the size column the person chose', { timeoutMs: 20_000, options: { column: 'size' } }, async ($, on) => {
  const shown = await shownAfterStart($, on, olderWith({ showSize: true }))
  expect(shown).not.toContain('ghost.ts')
  expect(shown).toContain('"text":" 1 B"')
  expect(shown).not.toMatch(STAMP)
})

test('a tree of an older layout keeps hidden files hidden when the person hid them', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, olderWith({ showHidden: false }))
  expect(shown).toContain(`"id":"${ROOT}/a.ts"`)
  expect(shown).not.toContain('.env')
})

test('view choices of the wrong type in an older layout fall back to the defaults', { timeoutMs: 20_000, options: { column: 'size' } }, async ($, on) => {
  const shown = await shownAfterStart($, on, olderWith({ showHidden: 'no', showSize: 'yes' }))
  expect(shown).toContain(`"id":"${ROOT}/.env"`)
  expect(shown).toContain('"text":" 1 B"')
})

const pushing = { id: 1, label: 'pushing', state: 'running', detail: '', at: 1_800_000_000_000, tone: 'teal', nerd: 'x', plain: 'x' }

test('an activity list stored with each kind as one string reads as empty', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, [{ ...pushing, kind: 'git push' }], 'activity')
  expect(shown).not.toContain('interrupted')
})

test('an activity list stored in the current layout is kept, and a running push reads as interrupted', { timeoutMs: 20_000 }, async ($, on) => {
  const shown = await shownAfterStart($, on, [{ ...pushing, kind: { tool: 'git', command: 'push' } }], 'activity')
  expect(shown).toContain('git push interrupted')
})
