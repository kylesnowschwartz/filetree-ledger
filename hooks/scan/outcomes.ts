import type { BuiltinToolResults } from 'claude-code'

import type { Outcome } from '../activity/log'
import type { Io } from '../io'
import { headOf } from '../repo/repo'
import { type GitAction, kindText } from '../shell/git-actions'
import { chainOf } from '../shell/segments'

// dir is the folder git ran in and head its HEAD before the command; both '' when no repo is known.
export type Pending = { actions: GitAction[]; ids: number[]; command: string; head: string; dir: string }
export type GitOperation = NonNullable<BuiltinToolResults['Bash']['gitOperation']>

const PROOF: Record<string, (op: GitOperation) => boolean> = {
  push: op => Boolean(op.push),
  merge: op => op.branch?.action === 'merged',
  rebase: op => op.branch?.action === 'rebased',
  'pr create': op => op.pr?.action === 'created',
  'pr merge': op => op.pr?.action === 'merged',
  'pr comment': op => op.pr?.action === 'commented',
}

export async function outcomes(io: Pick<Io, 'process' | 'session' | 'tree'>, p: Pending, ok: boolean, op: GitOperation | undefined): Promise<Outcome[]> {
  const chain = chainOf(p.command)
  const after = p.actions.some(a => a.verb === 'commit') && !op?.commit ? await headOf(io, p.dir || (await io.tree.get()).root || (await io.session.cwd())) : ''
  return p.actions.map(a => {
    if (a.verb === 'commit') {
      const sha = op?.commit?.sha || (after && after !== p.head ? after : '')
      return sha ? { state: 'done', label: a.done, detail: sha.slice(0, 7) } : { state: 'failed', label: `${a.verb} failed`, detail: '' }
    }
    if ((op && PROOF[a.verb]?.(op)) || (ok && chain.and)) return { state: 'done', label: a.done, detail: '' }
    if (!ok && chain.and && chain.size === 1) return { state: 'failed', label: `${a.verb} failed`, detail: '' }
    return { state: 'done', label: `ran ${kindText(a.kind)}`, detail: '' }
  })
}

export function failAll(p: Pending): Outcome[] {
  return p.actions.map(a => ({ state: 'failed', label: `${a.verb} failed`, detail: '' }))
}

export function proven(p: Pending | null, results: Outcome[]): GitAction[] {
  return p ? p.actions.filter((_, i) => results[i]?.state !== 'failed') : []
}
