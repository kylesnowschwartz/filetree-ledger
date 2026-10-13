import type { Io } from '../io'
import { dirname } from '../paths/posix'
import type { createPreviewer } from '../preview/preview'
import { LINUX_LAUNCH, openCommand, openWithCommand } from './commands'

export type OpenDeps = {
  previewer: ReturnType<typeof createPreviewer>
  // The open-with setting: empty for the default app, preview, or a command.
  openWith: () => string
}

// Opening a file outside the tree: the open-with command, the default app, or Quick Look.
export function createOpener(deps: OpenDeps) {
  async function openFile(io: Pick<Io, 'fs' | 'os' | 'process' | 'tree' | 'ui'>, path: string, external = false): Promise<void> {
    if (!external && deps.openWith().trim() === 'preview') return deps.previewer.show(io, path)
    const os = await io.os()
    const native = (p: string) => (os === 'win32' ? p.replace(/\//g, '\\') : p)
    const custom = external ? null : openWithCommand(deps.openWith(), native(path), native(dirname(path)))
    const { argv, init } = custom ? { argv: os === 'linux' ? ['sh', '-c', LINUX_LAUNCH, 'sh', ...custom] : custom, init: { timeoutMs: 10_000 } } : openCommand(os, path)
    try {
      const run = await io.process.run(argv, init)
      if (run.exitCode !== 0) io.ui.toast(`could not open ${path} with ${custom?.[0] ?? argv[0]}: ${run.stderr.trim().split('\n')[0] || `exit ${run.exitCode}`}`)
    } catch {
      io.ui.toast(`could not open ${path} with ${custom?.[0] ?? argv[0]}`)
    }
  }

  async function quickLook(io: Pick<Io, 'process' | 'ui'>, path: string): Promise<void> {
    try {
      await io.process.run(['sh', '-c', '(nohup qlmanage -p "$1" >/dev/null 2>&1 &); sleep 0.4; osascript -e \'tell application "System Events" to set frontmost of first process whose name is "qlmanage" to true\' >/dev/null 2>&1 || true', 'sh', path], { timeoutMs: 10_000 })
    } catch {
      io.ui.toast(`could not preview ${path} with Quick Look`)
    }
  }

  return { openFile, quickLook }
}
