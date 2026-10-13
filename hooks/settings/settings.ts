import type { PluginOptions } from 'claude-code'

// The user's plugin options, read once when the hooks module registers.
export type Settings = Readonly<{
  // 'auto', 'nerd' or 'plain': which icon set the rows draw.
  glyphs: string
  // What opening a file runs: '' for the default app, 'preview' for the pane, else a command.
  openWith: string
  // True when the view scrolls to what Claude reads, writes or commits.
  followClaude: boolean
  showReads: boolean
  showWrites: boolean
  // True when a new tree starts on the size column.
  sizeDefault: boolean
  // True when the right column shows ages instead of dates.
  showAge: boolean
  showHints: boolean
  // False when the pane stays closed at session start until /filetree opens it.
  opensAtStart: boolean
}>

export function readSettings(options: PluginOptions | undefined): Settings {
  const activity = typeof options?.activity === 'string' ? options.activity : 'reads and writes'
  return Object.freeze({
    glyphs: typeof options?.glyphs === 'string' ? options.glyphs : 'auto',
    openWith: typeof options?.open === 'string' ? options.open : '',
    followClaude: options?.follow !== 'off',
    showReads: activity.includes('reads'),
    showWrites: activity.includes('writes'),
    sizeDefault: options?.column === 'size',
    showAge: options?.column === 'age',
    showHints: options?.hints !== 'off',
    opensAtStart: options?.start !== 'off',
  })
}
