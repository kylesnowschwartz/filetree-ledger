// What the hooks learn about the machine and the terminal once per session start; session start runs
// again after a reload of this code, so these need not outlive the module.
export type Session = {
  // The home folder in the tree's path form, '' until session start reads it.
  home: string
  // The operating system, asked once.
  platform: Promise<'linux' | 'darwin' | 'win32'> | null
  // True when the terminal has no Nerd Font, so the pane draws plain glyphs.
  noNerd: boolean
  // False inside a herdr older than 0.9.1, where the rows leave pointer events to the terminal.
  pointer: boolean
}

export function createSession(): Session {
  return { home: '', platform: null, noNerd: false, pointer: true }
}
