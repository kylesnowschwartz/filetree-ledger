import { expect, test } from 'claude-code/testing'

import { paneProps, type Ran, type World, world } from './world'

const ROOT = '/home/k/repo'
const TREE = `${ROOT}/.claude/worktrees/agent-1`

// A repo whose ignored .claude folder holds a subagent's worktree.
function repo(ran: Ran): World {
  return {
    os: 'linux',
    env: { HOME: '/home/k' },
    cwd: ROOT,
    top: ROOT,
    dirs: {
      [ROOT]: [['.claude', 'dir'], ['src', 'dir']],
      [`${ROOT}/.claude`]: [['worktrees', 'dir']],
      [`${ROOT}/.claude/worktrees`]: [['agent-1', 'dir']],
      [TREE]: [['src', 'dir']],
      [`${TREE}/src`]: [['a.ts', 'file'], ['b.ts', 'file'], ['c.ts', 'file']],
      [`${ROOT}/src`]: [['a.ts', 'file'], ['b.ts', 'file'], ['c.ts', 'file']],
    },
    status: '## main\0!! .claude/\0',
    numstat: '',
    find: `${TREE}/src/c.ts\0`,
  }
}

const rowIds = async (ui: any) => (((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string }[]).map(r => r.id)

test('a subagent in a worktree leaves the tree on its folder and lights the files it reads and writes in the worktree', { timeoutMs: 20_000 }, async ($, on) => {
  const ran: Ran = []
  const w = repo(ran)
  const clock = world(on, w, ran)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(80) })
  await clock.settle()
  // A subagent's call reads the subagent's directory as the session's.
  w.cwd = TREE
  await $.tool.call({ tool: 'Read', file_path: 'src/a.ts', agentId: 'agent-1' } as any)
  await clock.settle()
  expect(await rowIds(ui)).toContain(`${TREE}/src/a.ts`)
  await $.tool.call({ tool: 'Bash', command: 'cat src/b.ts && echo x > src/c.ts', agentId: 'agent-1' } as any)
  await clock.settle()
  const ids = await rowIds(ui)
  expect(ids).toContain(`${TREE}/src/b.ts`)
  expect(ids).toContain(`${TREE}/src/c.ts`)
  expect(ids).not.toContain(`${ROOT}/src/b.ts`)
  expect(ran.some(a => a[0] === 'find' && a[2] === TREE)).toBe(true)
  // The main conversation's next call follows the session's directory as before.
  await $.tool.call({ tool: 'Read', file_path: `${TREE}/src/a.ts` } as any)
  await clock.settle()
  expect(await rowIds(ui)).toEqual([`${TREE}/src`])
  await ui.unmount()
})
