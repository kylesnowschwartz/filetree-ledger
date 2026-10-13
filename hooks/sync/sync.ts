import type { Io } from '../io'
import type { createRefresher } from '../repo/repo'
import type { createSearcher } from '../search/search'
import type { createLister } from '../tree/listing'
import { openDirs } from '../tree/model'

const SYNC_GAP_MS = 2_000

type SyncDeps = {
  lister: ReturnType<typeof createLister>
  refresher: ReturnType<typeof createRefresher>
  searcher: ReturnType<typeof createSearcher>
}

// Lists the root and open folders again and rereads git status, at most once per gap unless forced.
export function createSyncer(deps: SyncDeps) {
  let lastSync = 0

  async function sync(io: Io, force = false): Promise<void> {
    const now = await io.clock.now()
    if (!force && now - lastSync < SYNC_GAP_MS) return
    lastSync = now
    deps.searcher.forget()
    const t = await io.tree.get()
    if (!t.root) return
    await deps.lister.loadDirs(io, [t.root, ...openDirs(t)])
    if (t.top) await deps.refresher.refresh(io)
  }

  return { sync }
}
