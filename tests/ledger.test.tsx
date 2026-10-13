import { type Engine, expect, mock, test } from 'claude-code/testing'

const ROOT = '/home/k/proj'
const hunk = (lines: string[]) => ({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, lines })
const paneProps = (bodyColumns: number) => ({ title: 'x', isFocused: true, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }) as any

type Answer = (e: any) => unknown

// The engine beneath the plugin: a small repo, and tool results the test chooses per call; while
// session.isCwdDown holds, reads of the session directory go unanswered.
function world(on: any, answer: Answer, toasts: string[] = [], session = { isCwdDown: false }) {
  mock.env(on, { HOME: '/home/k' })
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  const dirs: Record<string, [string, 'file' | 'dir'][]> = { [ROOT]: [['src', 'dir'], ['notes', 'dir'], ['README.md', 'file']], [`${ROOT}/src`]: [['a.ts', 'file'], ['b.ts', 'file']], [`${ROOT}/notes`]: [['rel.txt', 'file']] }
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => {
    if (session.isCwdDown) throw new Error('session directory unavailable')
    return { value: ROOT }
  })
  on('session.id', () => ({ value: 'test-session' }))
  on('command.register', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_$: any, e: any) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  on('turn.start', (_$: any, e: any) => ({ turnId: e.turnId }))
  on('prompt.submit', (_$: any, e: any) => ({ text: e.text, context: e.context }))
  on('fs.read', () => {
    throw new Error('no file')
  })
  on('fs.list', (_$: any, e: any) => {
    const kids = dirs[e.path]
    if (!kids) throw new Error(`ENOENT ${e.path}`)
    return { value: kids.map(([name, kind]) => ({ name, kind, size: 1, mtimeMs: 1_700_000_000_000, isLink: false })) }
  })
  on('fs.stat', (_$: any, e: any) => {
    const p: string = e.path
    const parent = dirs[p.slice(0, p.lastIndexOf('/'))]
    const kind = dirs[p] ? 'dir' : parent?.find(([n]) => n === p.slice(p.lastIndexOf('/') + 1))?.[1]
    if (!kind) throw new Error(`ENOENT ${p}`)
    return { value: { kind, size: 1, mtimeMs: 1_700_000_000_000, isLink: false } }
  })
  on('process.run', (_$: any, e: any) => {
    const argv: string[] = [...e.argv]
    const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (argv[0] === 'uname') return ok('Linux\n')
    if (argv[0] === 'sh') return ok('missing\n')
    if (argv[0] === 'git') {
      const verb = argv.slice(4).find(a => !a.startsWith('-'))
      if (verb === 'rev-parse') return ok(`\n${ROOT}\n`)
      if (verb === 'status') return ok('## main\0')
    }
    return ok('')
  })
  on('tool.call', (_$: any, e: any) => answer(e) as any)
  on('agent.spawn', (_$: any, e: any) => ({ model: 'm', agentId: `ab12cd${e.tool_use_id}0123456789` }))
  on('classic.SessionStart', () => ({}))
  return clock
}

// Results shaped like the built-in tools' records: the Agent's spawned id, and each edit's applied diff.
const builtins: Answer = e => {
  if (e.tool === 'Agent') return { result: { agentId: `ab12cd${e.tool_use_id}0123456789` } }
  if (e.tool === 'Write') return { result: { type: 'create', filePath: e.file_path, content: e.content, structuredPatch: [], originalFile: null } }
  return { result: { filePath: e.file_path, structuredPatch: [hunk([' keep', '-old', '+new', '+more'])], originalFile: 'keep\nold\n' } }
}

// The engine starting a subagent for an Agent call, in the loop parentAgentId names (main when absent).
function spawned($: Engine, tool_use_id: string, parentAgentId?: string) {
  return $.agent.spawn({ tool_use_id, prompt: 'go', description: 'work', subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'm', background: false, fork: false, ...(parentAgentId ? { parentAgentId } : {}) })
}

// A prompt typed at the composer, then the turn that carries it.
async function typed($: Engine, text: string, turnId: string) {
  await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } } as any)
  await $.turn.start({ text, turnId })
}

function ledgerPane($: Engine) {
  return $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree-ledger', props: paneProps(80) })
}

test('main and subagent edits land in the ledger tab by file, with turn, author, counts, prompt and hotkeys', { timeoutMs: 20_000 }, async ($, on) => {
  const toasts: string[] = []
  const clock = world(on, builtins, toasts)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const r = await $.command.run({ command: 'ledger', args: '', origin: { kind: 'person' }, presentation: { isFullscreen: true, columns: 200 } } as any)
  expect(JSON.stringify(r)).toContain('Session edits opened')
  const empty = await ledgerPane($)
  expect(await empty.find({ text: /No files changed/ })).toBeDefined()
  await empty.unmount()

  await typed($, 'Create the readme\nplease', 't1')
  const written = await $.tool.call({ tool: 'Write', tool_use_id: 'w1', file_path: `${ROOT}/README.md`, content: 'a\nb\nc\n' } as any)
  expect(written).toMatchObject({ result: { type: 'create' } })
  await typed($, 'Delegate the refactor', 't2')
  await spawned($, 'ag1')
  await $.tool.call({ tool: 'Agent', tool_use_id: 'ag1', description: 'refactor', prompt: 'go' } as any)
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e-sub', agentId: 'ab12cdag10123456789', file_path: `${ROOT}/src/a.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e-orphan', agentId: 'never-spawned', file_path: `${ROOT}/src/a.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await $.tool.call({ tool: 'Bash', tool_use_id: 'b1', command: 'true' } as any)
  await clock.settle()

  const pane = await ledgerPane($)
  expect(await pane.find({ text: '3 edits in 2 files · turn 2' })).toBeDefined()
  const buttons = await pane.findAll({ type: 'Button' })
  expect(buttons.map(b => [b.key, b.props.hotkey])).toEqual([
    ['edit:e-sub', '1'],
    ['edit:e-orphan', '2'],
    ['edit:w1', '3'],
  ])
  expect(buttons[0]?.text).toBe('T2 sub:ab12cd Edit +2 −1 Delegate the refactor')
  expect(buttons[2]?.text).toBe('T1 main Write +3 −0 Create the readme')
  expect(await pane.find({ text: 'src/a.ts' })).toBeDefined()
  expect(await pane.find({ text: ' +4 −2 T2' })).toBeDefined()

  await pane.press({ key: 'edit:e-orphan' })
  expect(toasts.at(-1)).toBe('This edit has no row in the main transcript to jump to')
  await pane.unmount()
})

test('denied, failed and staged edits are not recorded, and /clear empties the ledger', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = world(on, e => {
    if (e.tool_use_id === 'denied') return { deny: 'no' }
    if (e.tool_use_id === 'failed') return { result: 'boom', isError: true }
    if (e.tool_use_id === 'staged') return { result: { filePath: e.file_path, structuredPatch: [hunk(['+x'])], staged: true } }
    return builtins(e)
  })
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  for (const id of ['denied', 'failed', 'staged', 'kept']) await $.tool.call({ tool: 'Edit', tool_use_id: id, file_path: `${ROOT}/src/b.ts`, old_string: 'o', new_string: 'n' } as any)
  await clock.settle()
  const pane = await ledgerPane($)
  expect((await pane.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['edit:kept'])
  await $.classic.SessionStart({ source: 'clear', cwd: ROOT } as any)
  await clock.settle()
  expect(await pane.find({ text: /No files changed/ })).toBeDefined()
  await pane.unmount()
})

test('only the first 35 edits get hotkeys; the rest stay pressable', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = world(on, builtins)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  for (let i = 0; i < 37; i++) await $.tool.call({ tool: 'Edit', tool_use_id: `e${i}`, file_path: `${ROOT}/src/a.ts`, old_string: 'o', new_string: 'n' } as any)
  await clock.settle()
  const pane = await ledgerPane($)
  const keys = (await pane.findAll({ type: 'Button' })).map(b => b.props.hotkey ?? '-').join('')
  expect(keys).toBe('123456789abcdefghijklmnopqrstuvwxyz--')
  await pane.unmount()
})

test('the tree badges a file the session changed with its counts and turns, and leaves the others alone', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = world(on, builtins)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(70) })
  await clock.settle()
  await typed($, 'edit a', 't1')
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e1', file_path: `${ROOT}/src/a.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await clock.settle()
  const rows = (((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string; right: { text: string }[] }[])
  const right = (id: string) => {
    const row = rows.find(r => r.id === id)
    expect(row, `${id} is drawn`).toBeDefined()
    return row?.right.map(s => s.text).join('') ?? ''
  }
  expect(right(`${ROOT}/src/a.ts`)).toContain(' +2 −1 T1')
  expect(right(`${ROOT}/src/b.ts`)).not.toContain('−')
  expect(right(`${ROOT}/README.md`)).not.toContain('−')
  expect(right(`${ROOT}/src`)).not.toContain('T1')
  await ui.unmount()
})

test('a background agent edit landing turns later keeps its spawn turn, and only typed prompts count as turns', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = world(on, builtins)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  await typed($, 'Spawn a background agent', 't1')
  await spawned($, 'ag1')
  await $.tool.call({ tool: 'Agent', tool_use_id: 'ag1', description: 'bg', prompt: 'go', run_in_background: true } as any)
  const notice = '<task-notification><task-id>x</task-id><status>completed</status></task-notification>'
  await $.prompt.submit({ text: notice, wait: false, origin: { kind: 'task-notification' } } as any)
  await $.turn.start({ text: notice, turnId: 't-notice' })
  await $.turn.start({ text: '', turnId: 't-continue' })
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e-untyped', file_path: `${ROOT}/src/b.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await typed($, 'Something else', 't2')
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e-late', agentId: 'ab12cdag10123456789', file_path: `${ROOT}/src/a.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await clock.settle()
  const pane = await ledgerPane($)
  expect(await pane.find({ text: '2 edits in 2 files · turn 2' })).toBeDefined()
  expect((await pane.find({ key: 'edit:e-late' }))?.text).toBe('T1 sub:ab12cd Edit +2 −1 Spawn a background agent')
  expect((await pane.find({ key: 'edit:e-untyped' }))?.text).toBe('T1 main Edit +2 −1 Spawn a background agent')
  await pane.unmount()
})

test('a relative write badges and lists the file under the session directory', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = world(on, builtins)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ plugin: 'filetree', surface: 'terminal', component: 'Pane', requestId: 'filetree', props: paneProps(70) })
  await clock.settle()
  await ui.post({ press: `${ROOT}/notes` }, { in: 'rows' })
  await typed($, 'write notes', 't1')
  await $.tool.call({ tool: 'Write', tool_use_id: 'w1', file_path: 'notes/rel.txt', content: 'a\nb\n' } as any)
  await clock.settle()
  const rows = ((await ui.drawn()) as any).children.find((c: any) => c.type === 'Client').props.props.rows as { id: string; right: { text: string }[] }[]
  expect(rows.find(r => r.id === `${ROOT}/notes/rel.txt`)?.right.map(s => s.text).join('')).toContain(' +2 −0 T1')
  await ui.unmount()
  const pane = await ledgerPane($)
  expect(await pane.find({ key: `file:${ROOT}/notes/rel.txt` })).toBeDefined()
  await pane.unmount()
})

test('a nested subagent edit made while its Agent calls still run has a row to jump to', { timeoutMs: 20_000 }, async ($, on) => {
  const toasts: string[] = []
  // A foreground Agent call answers only once the test lets it, after its subagent ran.
  const answers: Record<string, () => void> = {}
  const clock = world(on, e => (e.tool === 'Agent' ? new Promise(done => (answers[e.tool_use_id] = () => done(builtins(e)))) : builtins(e)), toasts)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  await typed($, 'Delegate the refactor', 't1')
  const outer = 'ab12cdag10123456789'
  const inner = 'ab12cdag20123456789'
  const outerCall = $.tool.call({ tool: 'Agent', tool_use_id: 'ag1', description: 'refactor', prompt: 'go' } as any)
  await spawned($, 'ag1')
  const innerCall = $.tool.call({ tool: 'Agent', tool_use_id: 'ag2', agentId: outer, description: 'nested', prompt: 'go' } as any)
  await spawned($, 'ag2', outer)
  await $.tool.call({ tool: 'Edit', tool_use_id: 'e-nested', agentId: inner, file_path: `${ROOT}/src/a.ts`, old_string: 'old', new_string: 'new\nmore' } as any)
  await clock.settle()

  const pane = await ledgerPane($)
  expect((await pane.find({ key: 'edit:e-nested' }))?.text).toBe('T1 sub:ab12cd Edit +2 −1 Delegate the refactor')
  // The harness answers no transcript scroll, so a press that found its target reports the move it could not make.
  await pane.press({ key: 'edit:e-nested' })
  expect(toasts).toEqual(['Could not jump to the edit: no implementation for ui.scroll'])
  await pane.unmount()
  answers.ag2?.()
  await innerCall
  answers.ag1?.()
  await outerCall
})

test('an edit still answers with its result when the session directory cannot be read, and the ledger says why it skipped it', { timeoutMs: 20_000 }, async ($, on) => {
  const toasts: string[] = []
  const session = { isCwdDown: false }
  const clock = world(on, builtins, toasts, session)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await clock.settle()
  session.isCwdDown = true
  const call = await $.tool.call({ tool: 'Write', tool_use_id: 'w1', file_path: 'notes/rel.txt', content: 'a\n' } as any)
  await clock.settle()
  expect(call).toMatchObject({ result: { type: 'create', filePath: 'notes/rel.txt' } })
  expect(toasts).toContainEqual(expect.stringMatching(/^The session ledger could not record Write: /))
})
