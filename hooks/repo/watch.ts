import type { Io } from '../io'
import { dirname, inside, join, resolve } from '../paths/posix'

// The git dir above cwd: a .git folder, or the one a .git file points to; '' when there is none.
async function gitDir(io: Pick<Io, 'fs'>, cwd: string, home: string): Promise<string> {
  for (let dir = cwd, i = 0; i < 64; i++) {
    try {
      const dot = join(dir, '.git')
      const st = await io.fs.stat(dot)
      if (st.kind === 'dir') return dot
      const ref = /^gitdir:\s*(.+)$/m.exec(String(await io.fs.read(dot)))?.[1]?.trim()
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

// The git dir whose index and HEAD session start asks the engine to watch.
export function createGitWatch() {
  let watched = ''

  // The paths to watch for the repo above cwd; none outside a repo.
  async function watch(io: Pick<Io, 'fs'>, cwd: string, home: string): Promise<string[]> {
    watched = await gitDir(io, cwd, home)
    return watched ? [join(watched, 'index'), join(watched, 'HEAD')] : []
  }

  // True when a change to file can change git status.
  function covers(file: string): boolean {
    return /\/\.git\//.test(file) || (watched !== '' && inside(watched, file))
  }

  return { watch, covers }
}
