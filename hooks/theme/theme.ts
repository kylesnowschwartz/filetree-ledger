import type { Timer } from 'claude-code'

import type { Theme } from '../../types'
import type { Io } from '../io'

const THEME_FILE = '.local/state/omarchy/current/theme/colors.toml'
const THEME_POLL_MS = 2000

export const DEFAULT_THEME: Theme = {
  fg: '',
  accent: '#5b9bd5',
  muted: '#808a96',
  urgent: '#d0605e',
  selection: '#6b7280',
  bg: '',
}

export function parseTheme(toml: string): Theme {
  const get = (k: string) => toml.match(new RegExp(`^${k}\\s*=\\s*"(#[0-9a-fA-F]{6})"`, 'm'))?.[1]
  return {
    fg: get('foreground') ?? get('color7') ?? DEFAULT_THEME.fg,
    accent: get('accent') ?? get('color4') ?? DEFAULT_THEME.accent,
    muted: get('muted') ?? get('color8') ?? DEFAULT_THEME.muted,
    urgent: get('red') ?? get('color1') ?? DEFAULT_THEME.urgent,
    selection: get('selection') ?? DEFAULT_THEME.selection,
    bg: get('dark_background') ?? get('background') ?? DEFAULT_THEME.bg,
  }
}

// The pane colors from the desktop theme file, read again while the file exists.
export function createThemeWatcher() {
  let themePoll: Timer | null = null
  let themeMtime: number | null = null

  async function load(io: Pick<Io, 'env' | 'fs' | 'theme'>): Promise<void> {
    const path = `${(await io.env.HOME()) ?? ''}/${THEME_FILE}`
    try {
      const stat = await io.fs.stat(path)
      if (stat.kind !== 'file') throw new Error('no theme file')
      if (stat.mtimeMs === themeMtime) return
      await io.theme.set(parseTheme(String(await io.fs.read(path))))
      themeMtime = stat.mtimeMs
    } catch {
      if (themeMtime === 0) return
      await io.theme.set(DEFAULT_THEME)
      themeMtime = 0
    }
  }

  // Polls the file when the last load found it, and stops polling when it did not.
  function watch(io: Pick<Io, 'clock' | 'env' | 'fs' | 'theme'>): void {
    themePoll?.cancel()
    themePoll = themeMtime ? io.clock.every(THEME_POLL_MS, () => void load(io)) : null
  }

  // Drops what the last load found, so the next one sets the theme even when the file is unchanged.
  function forget(): void {
    themeMtime = null
  }

  return { load, watch, forget }
}
