import { type EngineInterface, type Register, update } from 'claude-code'
import type { ButtonProps } from './button'

import type { Activity, FileNode, FileTree, Theme } from '../types'
import { FONT_SCRIPT } from './glyphs/font'
import { createFlasher } from './flash/flash'
import { createActivityLog, storedActivities } from './activity/log'
import { createScanner } from './scan/scan'
import { createSizer } from './sizes/sizes'
import { createSearcher, SEARCH_REVEAL_LIMIT } from './search/search'
import { createPreviewer } from './preview/preview'
import { createThemeWatcher, DEFAULT_THEME } from './theme/theme'
import { createOpener } from './open/open'
import { createHost } from './host/host'
import { readSettings, type Settings } from './settings/settings'
import { createViewport, keepTop, keepWindow } from './pane/viewport'
import { createPaneInput, type PaneActions } from './pane/input'
import { type PaneInput, renderPane } from './pane/view'
import { badgesFor, LEDGER_COMMAND, registerLedger } from './ledger/register'
import type { Io } from './io'
import { createLister } from './tree/listing'
import { createRefresher, detectRepo } from './repo/repo'
import { createGitWatch } from './repo/watch'
import { createSyncer } from './sync/sync'
import { createRootChoice } from './tree/root'
import { createAgeTick } from './pane/age-tick'
import { dropBelow, emptyTree, nextColumn, storedTree } from './tree/model'
import { ancestorsOf, dirname, inside, posix, resolve, useDrives } from './paths/posix'

const TREE = { plugin: 'filetree', key: 'tree' } as const
const THEME = { plugin: 'filetree', key: 'theme' } as const
const ACTIVITY = { plugin: 'filetree', key: 'activity' } as const
// The engine takes a state key only as a literal in the reading file; the tree reads the ledger
// here so a change to it redraws the badges, and hands the value to the ledger to interpret.
const LEDGER = { plugin: 'filetree', key: 'ledger' } as const
const PANE = 'filetree'

// Replaced by the options when the hooks module registers.
let settings: Settings = readSettings(undefined)
const host = createHost()
const rootChoice = createRootChoice()
const ageTick = createAgeTick()
const lister = createLister()
const refresher = createRefresher()
const viewport = createViewport()
const flasher = createFlasher(
  (cur, expanded) => keepTop(cur, expanded, settings.followClaude, viewport.view.from),
  cur => keepWindow(cur, settings.followClaude, viewport.nativeScroll, viewport.view.from),
  () => settings.followClaude,
)
const activityLog = createActivityLog()
const sizer = createSizer()
const searcher = createSearcher({ lister, host })
const syncer = createSyncer({ lister, refresher, searcher })
const gitWatch = createGitWatch({ syncer })
const previewer = createPreviewer()
const themeWatcher = createThemeWatcher()
const opener = createOpener({ previewer, openWith: () => settings.openWith })
const paneInput = createPaneInput({ lister, previewer, opener, viewport, pane: PANE })
const scanner = createScanner({
  lister,
  refresher,
  flasher,
  host,
  sizer,
  searcher,
  previewer,
  shows: () => ({ reads: settings.showReads, writes: settings.showWrites }),
  activityLog,
  follows: () => rootChoice.followsCwd,
})

function osName($: EngineInterface): Promise<'linux' | 'darwin' | 'win32'> {
  host.platform ??= (async () => {
    if ((await $.env.get('OS')) === 'Windows_NT') return 'win32'
    try {
      return (await $.process.run(['uname', '-s'], { timeoutMs: 3_000 })).stdout.trim() === 'Darwin' ? 'darwin' : 'linux'
    } catch {
      return 'linux'
    }
  })()
  return host.platform
}

async function cwdOf($: EngineInterface): Promise<string> {
  return posix(await $.session.cwd())
}

async function get($: EngineInterface): Promise<FileTree> {
  return storedTree((await $.state.get(TREE)).value, settings.columnDefault)
}

async function put($: EngineInterface, fn: (t: FileTree) => FileTree): Promise<void> {
  await update($, TREE, cur => fn(storedTree(cur, settings.columnDefault)))
}

function patch($: EngineInterface, fn: (t: FileTree) => Partial<FileTree>) {
  return put($, t => ({ ...t, ...fn(t) }))
}

async function activities($: EngineInterface): Promise<Activity[]> {
  return storedActivities((await $.state.get(ACTIVITY)).value)
}

async function setActivities($: EngineInterface, fn: (list: Activity[]) => Activity[]): Promise<void> {
  await update($, ACTIVITY, cur => fn(storedActivities(cur)).slice(-6))
}

function paneActionsFor($: EngineInterface): PaneActions {
  return { pressHeader: id => pressHeader($, id), sync: () => syncer.sync(ioFor($)), openNode: n => openNode($, n) }
}

function ioFor($: EngineInterface): Io {
  return {
    fs: { list: dir => $.fs.list(dir), stat: path => $.fs.stat(path), read: path => $.fs.read(path), exists: path => exists($, path) },
    process: { run: (argv, init) => $.process.run(argv, init) },
    clock: { now: () => $.clock.now(), after: (ms, fn) => $.clock.after(ms, fn), every: (ms, fn) => $.clock.every(ms, fn) },
    activity: { get: () => activities($), update: fn => setActivities($, fn) },
    theme: {
      set: async theme => {
        await $.state.set(THEME, theme)
      },
    },
    ui: { toast: text => $.ui.toast(text), copy: args => $.ui.copy(args), redraw: () => $.ui.invalidate('ui.render'), shortPath },
    session: { cwd: () => cwdOf($), id: () => $.session.id() },
    env: { TMPDIR: () => $.env.get('TMPDIR'), HOME: () => $.env.get('HOME') },
    os: () => osName($),
    tree: { get: () => get($), patch: fn => patch($, fn), followCwd: () => followCwd($) },
  }
}

async function reset($: EngineInterface, root: string, focus = false): Promise<void> {
  const prev = await get($)
  flasher.stop()
  rootChoice.last = root
  searcher.forget()
  sizer.cancel()
  await put($, () => ({ ...emptyTree(root), showHidden: prev.showHidden, column: prev.root ? prev.column : settings.columnDefault }))
  const title = `Files: ${root.split('/').pop() || root}`
  if (focus) await $.ui.open({ id: PANE, title, focus: true })
  else if (rootChoice.docks) await $.ui.open({ id: PANE, title })
  await lister.loadDirs(ioFor($), [root])
  await detectRepo(ioFor($))
  await refresher.refresh(ioFor($))
  await watchRepo($)
}

// Polls the git index and HEAD of the repo the tree shows, and nothing outside a repo.
async function watchRepo($: EngineInterface): Promise<void> {
  await gitWatch.restart(ioFor($), (await get($)).top, host.home)
}

async function followCwd($: EngineInterface): Promise<boolean> {
  if (!rootChoice.followsCwd) return false
  const cwd = await cwdOf($)
  const t = await get($)
  if (t.root === cwd) return false
  await reset($, cwd)
  return true
}

// Builds the tree and theme again, on the root the person chose, once per /clear: the engine
// empties the session's values as the clear ends the old session.
async function rebuildAfterClear($: EngineInterface): Promise<void> {
  if (!rootChoice.owesRebuild) return
  rootChoice.owesRebuild = false
  themeWatcher.forget()
  await themeWatcher.load(ioFor($))
  themeWatcher.watch(ioFor($))
  await reset($, rootChoice.followsCwd || !rootChoice.last ? await cwdOf($) : rootChoice.last)
}

async function exists($: EngineInterface, path: string): Promise<boolean> {
  try {
    await $.fs.stat(path)
    return true
  } catch {
    return false
  }
}

async function reveal($: EngineInterface, paths: string[]): Promise<void> {
  if (await followCwd($)) return
  await lister.revealPaths(ioFor($), paths)
  await patch($, cur => {
    const open = new Set(cur.expanded)
    for (const p of paths) for (const a of ancestorsOf(p, cur.root)) open.add(a)
    return { expanded: [...open], cursor: paths[paths.length - 1] ?? cur.cursor, scroll: null }
  })
}

async function fontState($: EngineInterface, charset: string): Promise<'ok' | 'stale' | 'missing'> {
  try {
    const out = (await $.process.run(['sh', '-c', FONT_SCRIPT, 'sh', charset], { timeoutMs: 5_000 })).stdout.trim()
    return out === 'stale' || out === 'missing' ? out : 'ok'
  } catch {
    return 'missing'
  }
}

async function finePointerOk($: EngineInterface): Promise<boolean> {
  if (!(await $.env.get('HERDR_ENV'))) return true
  try {
    const out = (await $.process.run([(await $.env.get('HERDR_BIN_PATH')) || 'herdr', '--version'], { timeoutMs: 3_000 })).stdout
    const [major = 0, minor = 0, fix = 0] = (/(\d+)\.(\d+)\.(\d+)/.exec(out) ?? []).slice(1).map(Number)
    return major * 1e6 + minor * 1e3 + fix >= 9_001
  } catch {
    return false
  }
}

async function openNode($: EngineInterface, n: FileNode): Promise<void> {
  if (n.kind === 'dir') {
    rootChoice.followsCwd = false
    await reset($, n.id)
  } else await opener.openFile(ioFor($), n.id)
}

async function pressHeader($: EngineInterface, id: string): Promise<void> {
  const t = await get($)
  if (id === 'up') {
    rootChoice.followsCwd = false
    await reset($, dirname(t.root))
  } else if (id === 'cwd') {
    rootChoice.followsCwd = true
    await reset($, await cwdOf($))
  } else if (id === 'refresh') {
    searcher.forget()
    await sizer.stale(ioFor($))
    await lister.loadDirs(ioFor($), [t.root, ...t.expanded])
    await detectRepo(ioFor($))
    await refresher.refresh(ioFor($))
    await watchRepo($)
    if (t.query.trim()) await searcher.search(ioFor($), t.query)
  } else if (id === 'hidden') await patch($, cur => ({ showHidden: !cur.showHidden }))
  else if (id === 'size') {
    await patch($, cur => ({ column: nextColumn(cur.column) }))
    if ((await get($)).column === 'diff') await refresher.refresh(ioFor($))
  } else if (id === 'collapse') await patch($, cur => ({ expanded: [], nodes: dropBelow(cur.nodes, cur.nodes.filter(x => x.parent === cur.root && x.kind === 'dir').map(x => x.id)) }))
  else if (id === 'unselect') await patch($, () => ({ selected: '' }))
  else if (id === 'external' && t.preview) await opener.openFile(ioFor($), t.preview, true)
}

function shortPath(path: string): string {
  return host.home && inside(host.home, path) ? `~${path.slice(host.home.length)}` : path
}

export const register: Register = (on, options) => {
  settings = readSettings(options)
  rootChoice.docks = settings.opensAtStart
  registerLedger(on)
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'filetree', description: 'Show the file tree; args: [path] (no path = cwd)' })
    await $.command.register(LEDGER_COMMAND)
    const windows = (await $.env.get('OS')) === 'Windows_NT'
    useDrives(windows)
    host.home = posix(((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '').replace(/[\\/]+$/, ''))
    await activityLog.resumeIds(ioFor($))
    void (async () => {
      host.pointer = await finePointerOk($)
      try {
        const remote = Boolean((await $.env.get('SSH_CONNECTION')) || (await $.env.get('SSH_TTY')))
        host.noNerd = !remote && (windows || (await fontState($, 'f04eb')) !== 'ok')
      } catch {
        host.noNerd = true
      }
      await themeWatcher.load(ioFor($))
      themeWatcher.watch(ioFor($))
      ageTick.restart(ioFor($), settings.showAge)
      const t = await get($)
      if (t.flash) await patch($, () => ({ flash: null }))
      if (t.preview) await patch($, () => ({ preview: '', previewTop: 0 }))
      await activityLog.interrupt(ioFor($))
      const cwd = await cwdOf($)
      if (!t.root || t.nodes.length === 0 || (rootChoice.followsCwd && t.root !== cwd)) await reset($, cwd)
      else {
        if (rootChoice.docks) await $.ui.open({ id: PANE, title: `Files: ${t.root.split('/').pop() || t.root}` })
        await watchRepo($)
      }
    })()
    return next(e)
  })

  on('command.run', { command: 'filetree' }, async ($, e) => {
    // The layout checks are the terminal's: the desktop app docks the pane itself and
    // reports no fullscreen layout, so a session no terminal draws skips them.
    const terminal = await $.session.surfaces().then(s => s.includes('terminal'), () => true)
    if (terminal && !e.presentation.isFullscreen) return { text: 'filetree shows in the sidebar, which needs the fullscreen layout. Run /tui fullscreen, then /filetree.' }
    if (terminal && e.presentation.columns < 110) return { text: 'filetree shows in the sidebar, which needs a terminal at least 110 columns wide. Widen it, then run /filetree.' }
    rootChoice.docks = true
    const arg = (e.args ?? '').trim()
    const cwd = await cwdOf($)
    rootChoice.followsCwd = !arg
    const root = arg ? resolve(cwd, arg, host.home) : cwd
    await reset($, root, true)
    return { text: `File tree on ${shortPath(root)}${rootChoice.followsCwd ? ' (follows the cwd)' : ''}.` }
  })

  on('tool.call', async ($, e, next) => scanner.afterToolCall(ioFor($), e, next))

  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny || result.isError || e.tool !== 'Read' || !settings.showReads) return result
    void scanner.touched(ioFor($), [posix(e.file_path)], 'purple', true)
    return result
  })

  // Grep and Glob are not in every build's tool types, so the matcher is a pattern on the name.
  on('tool.call', { tool: /^(?:Grep|Glob)$/ }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny || result.isError || !settings.showReads) return result
    const names = (result.result as { filenames?: string[] } | undefined)?.filenames
    if (!Array.isArray(names) || names.length === 0) return result
    const cwd = await cwdOf($)
    void scanner.touched(ioFor($), names.slice(0, SEARCH_REVEAL_LIMIT).map(f => resolve(cwd, posix(f), host.home)), 'purple', true)
    return result
  })

  // The worktree tools move the session's directory; the scan slice follows a shell cd. A subagent's
  // call reads the subagent's directory, which the tree does not follow. The session can take the
  // new directory just after the tool returns, so a call that finds it unchanged looks again shortly
  // after. The worktree tools are not in every build's tool types, so the matcher is a pattern.
  on('tool.call', { tool: /^(?:EnterWorktree|ExitWorktree)$/ }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny || result.isError || e.agentId) return result
    void followCwd($).then(moved => {
      if (!moved) $.clock.after(400, () => void followCwd($))
    })
    return result
  })

  on('ui.message', async ($, e, next) => paneInput.onMessage(ioFor($), paneActionsFor($), e, next))

  // A /clear starts a session in the same process with no session.start. The engine empties the
  // session's values once the session.end hooks are done, and draws the pane again; that draw finds
  // the tree without a root and rebuilds it, as does the next prompt when no pane draws. The draw
  // asked for here covers values emptied before these hooks run.
  on('session.end', { reason: 'clear' }, async ($, e, next) => {
    rootChoice.owesRebuild = true
    const result = await next(e)
    $.ui.invalidate('ui.render')
    return result
  })

  on('classic.CwdChanged', async ($, e, next) => {
    const result = await next(e)
    void followCwd($)
    return result
  })

  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const result = await next(e)
    void syncer.sync(ioFor($))
    return result
  })

  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => paneInput.onScroll(ioFor($), e, next))

  on('prompt.submit', async ($, e, next) => {
    void scanner.settleBackground(ioFor($), e.text)
    if (rootChoice.owesRebuild) await rebuildAfterClear($)
    else if (!(await followCwd($))) void syncer.sync(ioFor($))
    const t = await get($)
    const context = [...(e.context ?? [])]
    if (t.selected && (await exists($, t.selected))) context.push(`The user has this file selected in the file tree; "this" or "it" in the prompt likely refers to it: ${t.selected}`)
    // A mention is relative to where the session runs, which a pinned tree root need not be.
    const cwd = await cwdOf($)
    const mentions = [...e.text.matchAll(/@([^\s"'`]+)/g)]
      .map(m => (m[1] ?? '').replace(/[.,;:!?)]+$/, ''))
      .filter(Boolean)
      .map(p => resolve(cwd, p, host.home))
      .filter(p => inside(t.root, p))
    if (mentions.length) {
      void (async () => {
        const found: string[] = []
        for (const p of mentions) {
          try {
            await $.fs.stat(p)
            found.push(p.replace(/\/$/, ''))
          } catch {
            continue
          }
        }
        if (found.length) await reveal($, found)
      })()
    }
    return next(context.length ? { ...e, context } : e)
  })

  // A task notification is a delivery row; an organization's security mod skips user mods on prompt.attachment.
  on('session.append', { door: 'delivery' }, async ($, e, next) => {
    const text = e.message.content.map(block => (block.type === 'text' ? block.text : '')).join('')
    void scanner.settleBackground(ioFor($), text)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    if (e.surface === 'terminal' && e.props.placement === 'inline') {
      rootChoice.docks = false
      void $.ui.close({ id: PANE }).catch(() => undefined)
      const { Box: Empty } = $.ui.resolve(e)
      return <Empty />
    }
    const unicode = settings.glyphs === 'plain' || (settings.glyphs === 'auto' && (host.noNerd || e.surface === 'desktop'))
    const el = $.ui.resolve(e)
    const { Client } = el
    const t = await get($)
    // Drawing is pure, so the rebuild runs once this draw is done.
    if (rootChoice.owesRebuild && !t.root) $.clock.after(0, () => void rebuildAfterClear($).catch(() => undefined))
    const theme: Theme = (await $.state.get(THEME)).value ?? DEFAULT_THEME
    // With the setting off the rows draw no badges, so the pane has no reason to read the ledger.
    const edited = settings.showEdits ? badgesFor((await $.state.get(LEDGER)).value) : {}
    // The desktop tab never hands the wheel or the scrollbar drag to the pane, so
    // there it draws every row and lets the engine scroll the body.
    viewport.nativeScroll = e.surface === 'desktop'
    const input: PaneInput = {
      t,
      theme,
      edited,
      unicode,
      surface: e.surface,
      bodyColumns: e.props.bodyColumns,
      bodyRows: e.props.scroll?.bodyRows,
      hovered: viewport.hovered,
      nativeScroll: viewport.nativeScroll,
      followClaude: settings.followClaude,
      follow: rootChoice.followsCwd,
      showHints: settings.showHints,
      showAge: settings.showAge,
      pointer: host.pointer,
      shortPath,
      button: b => <Client key={`button-${b.id}`} module="./button.tsx" props={{ id: b.id, label: b.label, dim: b.dim } satisfies ButtonProps} />,
      rows: props => <Client key="rows" module="./rows.tsx" props={props} />,
      onSearch: v => void searcher.search(ioFor($), v),
      onJump: v => void searcher.jump(ioFor($), v),
      onClosePreview: () => void previewer.close(ioFor($)),
      wantSizes: dirs => sizer.want(ioFor($), dirs, t.dirSizes),
      onPlaced: placed => {
        viewport.view = placed
      },
    }
    if (t.preview) return renderPane(el, input, { preview: await previewer.windowOf(ioFor($), t.preview, t.previewTop, e.props.scroll?.bodyRows, viewport.nativeScroll) })
    const now = await $.clock.now()
    return renderPane(el, input, { now, live: await activityLog.live(ioFor($), now) })
  })
}
