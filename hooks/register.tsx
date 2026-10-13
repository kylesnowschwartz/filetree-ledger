import { type EngineInterface, type Register, type Timer, update } from 'claude-code'
import type { ButtonProps } from './button'

import type { Activity, FileNode, FileTree, Theme } from '../types'
import { FONT_SCRIPT } from './glyphs/font'
import { createFlasher } from './flash/flash'
import { createActivityLog } from './activity/log'
import { createScanner } from './scan/scan'
import { createSizer } from './sizes/sizes'
import { createSearcher, SEARCH_REVEAL_LIMIT } from './search/search'
import { createPreviewer } from './preview/preview'
import { createThemeWatcher, DEFAULT_THEME } from './theme/theme'
import { createOpener } from './open/open'
import { keepTop, scrolledBy, scrolledTo, type View } from './pane/viewport'
import { type PaneInput, renderPane } from './pane/view'
import { badgesFor, LEDGER_COMMAND, registerLedger } from './ledger/register'
import type { Io } from './io'
import { createLister } from './tree/listing'
import { createRefresher, detectRepo } from './repo/repo'
import {
  emptyTree,
  openDirs,
  dropBelow,
  visibleRows,
} from './tree/model'
import { ancestorsOf, dirname, inside, join, posix, resolve, useDrives } from './paths/posix'

const TREE = { plugin: 'filetree', key: 'tree' } as const
const THEME = { plugin: 'filetree', key: 'theme' } as const
const ACTIVITY = { plugin: 'filetree', key: 'activity' } as const
// The engine takes a state key only as a literal in the reading file; the tree reads the ledger
// here so a change to it redraws the badges, and hands the value to the ledger to interpret.
const LEDGER = { plugin: 'filetree', key: 'ledger' } as const
const PANE = 'filetree'
const DOUBLE_MS = 450
const PRUNE = ['.git', 'node_modules', 'target', '.venv', '__pycache__', 'dist', '.next']
const HOME_PRUNE = ['Library', 'AppData', '.Trash']
const AGE_TICK_MS = 60_000

let ageTick: Timer | null = null
let lastPress = { key: '', at: 0 }
let noNerd = false
let glyphSetting = 'auto'
let openWithSetting = ''
let follow = true
let followClaude = true
let showReads = true
let showWrites = true
let pointer = true
let hovered = ''
let view: View = { from: 0, max: 0 }
let nativeScroll = false
let lastSync = 0
let noDock = false
let home = ''
let platform: Promise<'linux' | 'darwin' | 'win32'> | null = null
let lastRoot = ''
// The git dir whose index and HEAD SessionStart asked to watch; empty when it found none.
let watchedGitDir = ''
let sizeDefault = false
let showAge = false
let showHints = true
const lister = createLister()
const refresher = createRefresher()
const flasher = createFlasher((cur, expanded) => keepTop(cur, expanded, followClaude, view.from))
const activityLog = createActivityLog()
const sizer = createSizer()
const searcher = createSearcher({ lister, pruneArgs, prune: PRUNE })
const previewer = createPreviewer()
const themeWatcher = createThemeWatcher()
const opener = createOpener({ previewer, openWith: () => openWithSetting })
const scanner = createScanner({
  lister,
  refresher,
  flasher,
  pruneArgs,
  sizer,
  searcher,
  previewer,
  shows: () => ({ reads: showReads, writes: showWrites }),
  activityLog,
  home: () => home,
  follows: () => follow,
})

function osName($: EngineInterface): Promise<'linux' | 'darwin' | 'win32'> {
  platform ??= (async () => {
    if ((await $.env.get('OS')) === 'Windows_NT') return 'win32'
    try {
      return (await $.process.run(['uname', '-s'], { timeoutMs: 3_000 })).stdout.trim() === 'Darwin' ? 'darwin' : 'linux'
    } catch {
      return 'linux'
    }
  })()
  return platform
}

async function cwdOf($: EngineInterface): Promise<string> {
  return posix(await $.session.cwd())
}

async function get($: EngineInterface): Promise<FileTree> {
  return { ...emptyTree(''), ...(await $.state.get(TREE)).value }
}

async function put($: EngineInterface, fn: (t: FileTree) => FileTree): Promise<void> {
  await update($, TREE, cur => fn({ ...emptyTree(''), ...cur }))
}

function patch($: EngineInterface, fn: (t: FileTree) => Partial<FileTree>) {
  return put($, t => ({ ...t, ...fn(t) }))
}

async function activities($: EngineInterface): Promise<Activity[]> {
  return (await $.state.get(ACTIVITY)).value ?? []
}

async function setActivities($: EngineInterface, fn: (list: Activity[]) => Activity[]): Promise<void> {
  await update($, ACTIVITY, cur => fn(cur ?? []).slice(-6))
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
    ui: { toast: text => $.ui.toast(text), shortPath },
    session: { cwd: () => cwdOf($), id: () => $.session.id() },
    env: { tmpDir: () => $.env.get('TMPDIR'), home: () => $.env.get('HOME') },
    os: () => osName($),
    tree: { get: () => get($), patch: fn => patch($, fn), followCwd: () => followCwd($) },
  }
}

async function reset($: EngineInterface, root: string, focus = false): Promise<void> {
  const prev = await get($)
  flasher.stop()
  lastRoot = root
  searcher.forget()
  sizer.cancel()
  await put($, () => ({ ...emptyTree(root), showHidden: prev.showHidden, showSize: prev.root ? prev.showSize : sizeDefault }))
  const title = `Files: ${root.split('/').pop() || root}`
  if (focus) await $.ui.open({ id: PANE, title, focus: true })
  else if (!noDock) await $.ui.open({ id: PANE, title })
  await lister.loadDirs(ioFor($), [root])
  await detectRepo(ioFor($))
  await refresher.refresh(ioFor($))
}

function pruneArgs(root: string, ignored: string[] = []): string[] {
  const names = broad(root) ? [...PRUNE, ...HOME_PRUNE] : PRUNE
  return ['(', ...names.flatMap((name, i) => (i === 0 ? ['-name', name] : ['-o', '-name', name])), ...ignored.flatMap(p => ['-o', '-path', p]), ')', '-prune', '-o']
}

function broad(root: string): boolean {
  return root === home || root === '/' || /^[A-Za-z]:\/$/.test(root)
}

async function followCwd($: EngineInterface): Promise<boolean> {
  if (!follow) return false
  const cwd = await cwdOf($)
  const t = await get($)
  if (t.root === cwd) return false
  await reset($, cwd)
  return true
}


async function gitDir($: EngineInterface, cwd: string): Promise<string> {
  for (let dir = cwd, i = 0; i < 64; i++) {
    try {
      const dot = join(dir, '.git')
      const st = await $.fs.stat(dot)
      if (st.kind === 'dir') return dot
      const ref = /^gitdir:\s*(.+)$/m.exec(String(await $.fs.read(dot)))?.[1]?.trim()
      if (ref) return resolve(dir, ref, home)
    } catch {
      const up = dirname(dir)
      if (up === dir) return ''
      dir = up
      continue
    }
    return ''
  }
  return ''
}

async function sync($: EngineInterface, force = false): Promise<void> {
  const now = await $.clock.now()
  if (!force && now - lastSync < 2_000) return
  lastSync = now
  searcher.forget()
  const t = await get($)
  if (!t.root) return
  await lister.loadDirs(ioFor($), [t.root, ...openDirs(t)])
  if (t.top) await refresher.refresh(ioFor($))
}

async function copyPath($: EngineInterface, id: string, absolute: boolean, surface?: string): Promise<void> {
  const t = await get($)
  const text = !absolute && id !== t.root && inside(t.root, id) ? id.slice(t.root.endsWith('/') ? t.root.length : t.root.length + 1) : id
  const done = await $.ui.copy({ text, ...(surface ? { surface: surface as 'terminal' } : {}) })
  $.ui.toast(done.isCopied ? `Copied ${text}` : 'Could not copy the path')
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

async function toggle($: EngineInterface, n: FileNode): Promise<void> {
  if (n.kind === 'dir' && !(await get($)).expanded.includes(n.id)) await lister.loadDirs(ioFor($), [n.id])
  await patch($, t => {
    const open = new Set(t.expanded)
    if (n.kind === 'dir') open.has(n.id) ? open.delete(n.id) : open.add(n.id)
    return { expanded: [...open], cursor: n.id, selected: n.kind === 'dir' ? t.selected : n.id }
  })
}

async function press($: EngineInterface, n: FileNode): Promise<void> {
  const now = await $.clock.now()
  const isDouble = lastPress.key === n.id && now - lastPress.at < DOUBLE_MS
  lastPress = { key: isDouble ? '' : n.id, at: now }
  if (!isDouble) {
    await toggle($, n)
    return
  }
  await openNode($, n)
}

async function openNode($: EngineInterface, n: FileNode): Promise<void> {
  if (n.kind === 'dir') {
    follow = false
    await reset($, n.id)
  } else await opener.openFile(ioFor($), n.id)
}

async function pressHeader($: EngineInterface, id: string): Promise<void> {
  const t = await get($)
  if (id === 'up') {
    follow = false
    await reset($, dirname(t.root))
  } else if (id === 'cwd') {
    follow = true
    await reset($, await cwdOf($))
  } else if (id === 'refresh') {
    searcher.forget()
    await sizer.stale(ioFor($))
    await lister.loadDirs(ioFor($), [t.root, ...t.expanded])
    await detectRepo(ioFor($))
    await refresher.refresh(ioFor($))
    if (t.query.trim()) await searcher.search(ioFor($), t.query)
  } else if (id === 'hidden') await patch($, cur => ({ showHidden: !cur.showHidden }))
  else if (id === 'size') await patch($, cur => ({ showSize: !cur.showSize }))
  else if (id === 'collapse') await patch($, cur => ({ expanded: [], nodes: dropBelow(cur.nodes, cur.nodes.filter(x => x.parent === cur.root && x.kind === 'dir').map(x => x.id)) }))
  else if (id === 'unselect') await patch($, () => ({ selected: '' }))
  else if (id === 'external' && t.preview) await opener.openFile(ioFor($), t.preview, true)
}

function shortPath(path: string): string {
  return home && inside(home, path) ? `~${path.slice(home.length)}` : path
}

export const register: Register = (on, options) => {
  glyphSetting = typeof options?.glyphs === 'string' ? options.glyphs : 'auto'
  const activity = typeof options?.activity === 'string' ? options.activity : 'reads and writes'
  showReads = activity.includes('reads')
  showWrites = activity.includes('writes')
  followClaude = options?.follow !== 'off'
  sizeDefault = options?.column === 'size'
  showAge = options?.column === 'age'
  showHints = options?.hints !== 'off'
  openWithSetting = typeof options?.open === 'string' ? options.open : ''
  noDock = options?.start === 'off'
  registerLedger(on)
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'filetree', description: 'Show the file tree; args: [path] (no path = cwd)' })
    await $.command.register(LEDGER_COMMAND)
    const windows = (await $.env.get('OS')) === 'Windows_NT'
    useDrives(windows)
    home = posix(((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '').replace(/[\\/]+$/, ''))
    await activityLog.resumeIds(ioFor($))
    void (async () => {
      pointer = await finePointerOk($)
      try {
        const remote = Boolean((await $.env.get('SSH_CONNECTION')) || (await $.env.get('SSH_TTY')))
        noNerd = !remote && (windows || (await fontState($, 'f04eb')) !== 'ok')
      } catch {
        noNerd = true
      }
      await themeWatcher.load(ioFor($))
      themeWatcher.watch(ioFor($))
      ageTick?.cancel()
      ageTick = showAge ? $.clock.every(AGE_TICK_MS, () => $.ui.invalidate('ui.render')) : null
      const t = await get($)
      if (t.flashOn) await patch($, () => ({ flash: [], flashDim: [], flashOn: false, flashTones: {} }))
      if (t.preview) await patch($, () => ({ preview: '', previewTop: 0 }))
      await activityLog.interrupt(ioFor($))
      const cwd = await cwdOf($)
      if (!t.root || t.nodes.length === 0 || (follow && t.root !== cwd)) await reset($, cwd)
      else if (!noDock) await $.ui.open({ id: PANE, title: `Files: ${t.root.split('/').pop() || t.root}` })
    })()
    return next(e)
  })

  on('command.run', { command: 'filetree' }, async ($, e) => {
    // The layout checks are the terminal's: the desktop app docks the pane itself and
    // reports no fullscreen layout, so a session no terminal draws skips them.
    const terminal = await $.session.surfaces().then(s => s.includes('terminal'), () => true)
    if (terminal && !e.presentation.isFullscreen) return { text: 'filetree shows in the sidebar, which needs the fullscreen layout. Run /tui fullscreen, then /filetree.' }
    if (terminal && e.presentation.columns < 110) return { text: 'filetree shows in the sidebar, which needs a terminal at least 110 columns wide. Widen it, then run /filetree.' }
    noDock = false
    const arg = (e.args ?? '').trim()
    const cwd = await cwdOf($)
    follow = !arg
    const root = arg ? resolve(cwd, arg, home) : cwd
    await reset($, root, true)
    return { text: `File tree on ${shortPath(root)}${follow ? ' (follows the cwd)' : ''}.` }
  })

  on('tool.call', async ($, e, next) => scanner.afterToolCall(ioFor($), e, next))

  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny || result.isError || e.tool !== 'Read' || !showReads) return result
    void scanner.touched(ioFor($), [posix(e.file_path)], 'purple', true)
    return result
  })

  // Grep and Glob are not in every build's tool types, so the matcher is a pattern on the name.
  on('tool.call', { tool: /^(?:Grep|Glob)$/ }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny || result.isError || !showReads) return result
    const names = (result.result as { filenames?: string[] } | undefined)?.filenames
    if (!Array.isArray(names) || names.length === 0) return result
    const cwd = await cwdOf($)
    void scanner.touched(ioFor($), names.slice(0, SEARCH_REVEAL_LIMIT).map(f => resolve(cwd, posix(f), home)), 'purple', true)
    return result
  })

  on('ui.message', async ($, e, next) => {
    if (e.requestId === PANE && e.element.startsWith('button-') && e.data && typeof e.data === 'object') {
      const id = e.element.slice('button-'.length)
      const data = e.data as { over?: unknown; press?: unknown }
      if (data.press) await pressHeader($, id)
      else if (data.over === true || hovered === id) {
        hovered = data.over === true ? id : ''
        void $.ui.invalidate('ui.render')
      }
      return {}
    }
    if (e.requestId !== PANE || e.element !== 'rows' || !e.data || typeof e.data !== 'object') return next(e)
    const data = e.data as { press?: unknown; key?: unknown; ctrl?: unknown; shift?: unknown; scrollTo?: unknown; copy?: unknown }
    void sync($)
    const t = await get($)
    if (typeof data.copy === 'string') {
      await copyPath($, data.copy, Boolean(data.shift), e.surface)
      return {}
    }
    if (typeof data.scrollTo === 'number') {
      const to = scrolledTo(view, data.scrollTo)
      if (to !== t.scroll) await patch($, () => ({ scroll: to }))
      return {}
    }
    if (typeof data.press === 'string') {
      const n = t.nodes.find(x => x.id === data.press)
      if (!n) return {}
      if (t.scroll === null) await patch($, () => ({ scroll: view.from }))
      if (data.ctrl || data.shift) await openNode($, n)
      else await press($, n)
      return {}
    }
    if (typeof data.key !== 'string') return {}
    if (t.preview) {
      const page = Math.max(1, previewer.rows() - 2)
      const by: Record<string, number> = { up: -1, k: -1, down: 1, j: 1, pageup: -page, pagedown: page, home: -Infinity, end: Infinity }
      if (data.key === 'left' || data.key === 'h') await previewer.close(ioFor($))
      else if (data.key in by) await previewer.scroll(ioFor($), by[data.key] ?? 0)
      return {}
    }
    const rows = visibleRows(t)
    const at = rows.findIndex(r => r.node.id === t.cursor)
    const cur = rows[at]?.node
    const move = (d: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, (at < 0 ? 0 : at) + d))]
      return target ? patch($, () => ({ cursor: target.node.id, scroll: null })) : Promise.resolve()
    }
    if (data.key === 'up' || data.key === 'k') await move(-1)
    else if (data.key === 'down' || data.key === 'j') await move(1)
    else if (data.key === 'pageup') await move(-10)
    else if (data.key === 'pagedown') await move(10)
    else if (data.key === 'home') await move(-rows.length)
    else if (data.key === 'end') await move(rows.length)
    else if (cur && (data.key === 'y' || data.key === 'Y')) await copyPath($, cur.id, data.key === 'Y' || Boolean(data.shift), e.surface)
    else if (cur && (data.key === 'right' || data.key === 'l') && cur.kind === 'dir' && !t.expanded.includes(cur.id)) await toggle($, cur)
    else if (cur && (data.key === 'left' || data.key === 'h')) {
      if (cur.kind === 'dir' && t.expanded.includes(cur.id)) await toggle($, cur)
      else if (cur.parent !== t.root) await patch($, () => ({ cursor: cur.parent }))
    } else if (cur && data.key === 'return') await (cur.kind !== 'dir' ? openNode($, cur) : toggle($, cur))
    else if (cur && (data.key === ' ' || data.key === 'space')) await (cur.kind !== 'dir' && (await osName($)) === 'darwin' ? opener.quickLook(ioFor($), cur.id) : toggle($, cur))
    return {}
  })

  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    if (e.source === 'clear' || e.source === 'resume' || e.source === 'fork') {
      void (async () => {
        await themeWatcher.load(ioFor($))
        const root = follow || !lastRoot ? await cwdOf($) : lastRoot
        const t = await get($)
        if (t.root !== root || t.nodes.length === 0) await reset($, root)
      })()
    }
    const gd = await gitDir($, posix(e.cwd))
    watchedGitDir = gd
    return gd ? { ...result, watchPaths: [...(result.watchPaths ?? []), join(gd, 'index'), join(gd, 'HEAD')] } : result
  })

  on('classic.CwdChanged', async ($, e, next) => {
    const result = await next(e)
    void followCwd($)
    return result
  })

  on('classic.FileChanged', async ($, e, next) => {
    const result = await next(e)
    const file = posix(e.file_path)
    if (/\/\.git\//.test(file) || (watchedGitDir !== '' && inside(watchedGitDir, file))) $.clock.after(300, () => void sync($, true))
    return result
  })

  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const result = await next(e)
    void sync($)
    return result
  })

  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (nativeScroll) return next(e)
    const t = await get($)
    if (t.preview) {
      await previewer.scroll(ioFor($), Math.sign(e.by) * Math.max(3, Math.abs(e.by)))
      return {}
    }
    const to = scrolledBy(view, t.scroll, e.by)
    if (to !== t.scroll) await patch($, () => ({ scroll: to }))
    return {}
  })

  on('prompt.submit', async ($, e, next) => {
    void scanner.settleBackground(ioFor($), e.text)
    if (!(await followCwd($))) void sync($)
    const t = await get($)
    const context = [...(e.context ?? [])]
    if (t.selected && (await exists($, t.selected))) context.push(`The user has this file selected in the file tree; "this" or "it" in the prompt likely refers to it: ${t.selected}`)
    // A mention is relative to where the session runs, which a pinned tree root need not be.
    const cwd = await cwdOf($)
    const mentions = [...e.text.matchAll(/@([^\s"'`]+)/g)]
      .map(m => (m[1] ?? '').replace(/[.,;:!?)]+$/, ''))
      .filter(Boolean)
      .map(p => resolve(cwd, p, home))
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

  on('prompt.attachment', async ($, e, next) => {
    void scanner.settleBackground(ioFor($), e.text)
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    if (e.surface === 'terminal' && e.props.placement === 'inline') {
      noDock = true
      void $.ui.close({ id: PANE }).catch(() => undefined)
      const { Box: Empty } = $.ui.resolve(e)
      return <Empty />
    }
    const unicode = glyphSetting === 'plain' || (glyphSetting === 'auto' && (noNerd || e.surface === 'desktop'))
    const el = $.ui.resolve(e)
    const { Client } = el
    const t = await get($)
    const theme: Theme = (await $.state.get(THEME)).value ?? DEFAULT_THEME
    const edited = badgesFor((await $.state.get(LEDGER)).value)
    // The desktop tab never hands the wheel or the scrollbar drag to the pane, so
    // there it draws every row and lets the engine scroll the body.
    nativeScroll = e.surface === 'desktop'
    const input: PaneInput = {
      t,
      theme,
      edited,
      unicode,
      surface: e.surface,
      bodyColumns: e.props.bodyColumns,
      bodyRows: e.props.scroll?.bodyRows,
      hovered,
      nativeScroll,
      followClaude,
      follow,
      showHints,
      showAge,
      pointer,
      shortPath,
      button: b => <Client key={`button-${b.id}`} module="./button.tsx" props={{ id: b.id, label: b.label, dim: b.dim } satisfies ButtonProps} />,
      rows: props => <Client key="rows" module="./rows.tsx" props={props} />,
      onSearch: v => void searcher.search(ioFor($), v),
      onJump: v => void searcher.jump(ioFor($), v),
      onClosePreview: () => void previewer.close(ioFor($)),
      wantSizes: dirs => sizer.want(ioFor($), dirs),
      onPlaced: placed => {
        view = placed
      },
    }
    if (t.preview) return renderPane(el, input, { preview: await previewer.windowOf(ioFor($), t.preview, t.previewTop, e.props.scroll?.bodyRows, nativeScroll) })
    const now = await $.clock.now()
    return renderPane(el, input, { now, live: await activityLog.live(ioFor($), now) })
  })
}
