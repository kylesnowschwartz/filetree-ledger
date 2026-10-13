import type { Activity } from '../../types'
import type { Io } from '../io'
import { type GitAction, kindText } from '../shell/git-actions'

const RUNNING_MAX_MS = 600_000
const ACTIVITY_TTL_MS = 45_000

export type Outcome = { state: 'done' | 'failed'; label: string; detail: string }

type ActivityIo = Pick<Io, 'activity' | 'clock'>

// The activity list a stored value holds; a list an earlier build stored, with each kind as one
// string, reads as empty.
export function storedActivities(value: Activity[] | undefined): Activity[] {
  const list = value ?? []
  return list.every(a => typeof (a.kind as unknown) === 'object' && a.kind !== null) ? list : []
}

export function createActivityLog() {
  let lastId = 0

  // Ids keep counting past the ones the stored log already holds.
  async function resumeIds(io: Pick<Io, 'activity'>): Promise<void> {
    lastId = Math.max(lastId, ...(await io.activity.get()).map(a => a.id))
  }

  async function start(io: ActivityIo, actions: GitAction[]): Promise<number[]> {
    const now = await io.clock.now()
    const ids = actions.map(() => ++lastId)
    await io.activity.update(cur => [
      ...cur.filter(a => a.state === 'running' || now - a.at < ACTIVITY_TTL_MS),
      ...actions.map((a, i) => ({
        id: ids[i] ?? 0,
        kind: a.kind,
        label: a.running,
        state: 'running' as const,
        detail: '',
        at: now,
        tone: a.tone,
        nerd: a.icon.nerd,
        plain: a.icon.plain,
      })),
    ])
    return ids
  }

  async function finish(io: ActivityIo, p: { ids: number[] }, results: Outcome[]): Promise<void> {
    const now = await io.clock.now()
    await io.activity.update(cur =>
      cur.map(a => {
        const i = p.ids.indexOf(a.id)
        const result = i < 0 ? undefined : results[i]
        return result ? { ...a, ...result, at: now } : a
      }),
    )
    io.clock.after(ACTIVITY_TTL_MS + 500, () => void io.activity.update(cur => cur.filter(a => a.state === 'running' || a.at > now)))
  }

  function drop(io: Pick<Io, 'activity'>, ids: number[]): Promise<void> {
    return io.activity.update(cur => cur.filter(a => !ids.includes(a.id)))
  }

  function interrupt(io: Pick<Io, 'activity'>): Promise<void> {
    return io.activity.update(cur => cur.map(a => (a.state === 'running' ? { ...a, state: 'failed', label: `${kindText(a.kind)} interrupted` } : a)))
  }

  async function live(io: Pick<Io, 'activity'>, now: number): Promise<Activity[]> {
    return (await io.activity.get()).filter(a => now - a.at < (a.state === 'running' ? RUNNING_MAX_MS : ACTIVITY_TTL_MS))
  }

  return { resumeIds, start, finish, drop, interrupt, live }
}
