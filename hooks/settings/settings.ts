import type { PluginOptions } from 'claude-code'

import type { Column } from '../../types'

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
  // What the right column of a new tree shows.
  columnDefault: Column
  // True when the right column shows ages instead of dates.
  showAge: boolean
  showHints: boolean
  // True when file rows show the lines and prompts of Claude's edits this session.
  showEdits: boolean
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
    columnDefault: options?.column === 'size' ? 'size' : options?.column === 'date' || options?.column === 'age' ? 'time' : 'diff',
    showAge: options?.column === 'age',
    showHints: options?.hints !== 'off',
    showEdits: options?.edits === 'on',
    opensAtStart: options?.start !== 'off',
  })
}
