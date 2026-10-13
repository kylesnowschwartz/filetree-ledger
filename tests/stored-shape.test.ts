import { expect, test } from 'claude-code/testing'

import { emptyTree } from '../hooks/tree/model'
import { paneProps, type Ran, storedEarlier, texts, world } from './world'

const ROOT = '/home/k/proj'
const ghost = { id: `${ROOT}/ghost.ts`, parent: ROOT, name: 'ghost.ts', kind: 'file', hidden: false, mtime: 0, size: 0, loaded: false }

async function shownAfterStart($: any, on: any, stored: unknown): Promise<string> {
  const ran: Ran = []
  const clock = world(on, { os: 'linux', env: { HOME: '/home/k' }, cwd: ROOT, top: '', dirs: { [ROOT]: [['a.ts', 'file']] }, status: '', numstat: '' }, ran)
  storedEarlier(on, 'tree', stored)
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
