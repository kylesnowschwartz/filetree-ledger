import type { Timer } from 'claude-code'

import type { Io } from '../io'
import { dirname, join, resolve } from '../paths/posix'
import type { createSyncer } from '../sync/sync'

const GIT_POLL_MS = 2_000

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

// The index's and HEAD's modification times as one value; a file that cannot be read counts as missing.
async function stamp(io: Pick<Io, 'fs'>, dir: string): Promise<string> {
  const times = await Promise.all(['index', 'HEAD'].map(name => io.fs.stat(join(dir, name)).then(st => String(st.mtimeMs), () => 'missing')))
  return times.join(':')
}

type GitWatchDeps = {
  syncer: ReturnType<typeof createSyncer>
}

// Polls the git index and HEAD of the tree's repo and syncs the tree when either changes, so a
// commit, checkout or stash made outside Claude shows without waiting for a tool call.
export function createGitWatch(deps: GitWatchDeps) {
  let poll: Timer | null = null
  let generation = 0

  function stop(): void {
    generation += 1
    poll?.cancel()
    poll = null
  }

  // Polls the repo whose top level is top; polls nothing when top is '' or holds no git dir.
  async function restart(io: Io, top: string, home: string): Promise<void> {
    stop()
    const mine = generation
    const dir = top ? await gitDir(io, top, home) : ''
    if (mine !== generation || !dir) return
    let last = await stamp(io, dir)
    if (mine !== generation) return
    let ticking = false
    poll = io.clock.every(GIT_POLL_MS, () => {
      if (ticking) return
      ticking = true
      void (async () => {
        const now = await stamp(io, dir)
        if (mine !== generation || now === last) return
        last = now
        await deps.syncer.sync(io, true)
      })()
        .catch(() => undefined)
        .finally(() => {
          ticking = false
        })
    })
  }

  return { restart }
}
