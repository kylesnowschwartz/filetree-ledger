import type { Timer } from 'claude-code'

import type { Io } from '../io'

const AGE_TICK_MS = 60_000

// Redraws the pane each minute while the right column shows ages, so they move on with the clock.
export function createAgeTick() {
  let timer: Timer | null = null

  function restart(io: Pick<Io, 'clock' | 'ui'>, on: boolean): void {
    timer?.cancel()
    timer = on ? io.clock.every(AGE_TICK_MS, () => io.ui.redraw()) : null
  }

  return { restart }
}
