export type FileNode = {
  id: string
  parent: string
  name: string
  kind: 'dir' | 'file' | 'link'
  hidden: boolean
  mtime: number
  size: number
  loaded: boolean
}

export type Branch = {
  head: string
  upstream: string
  ahead: number
  behind: number
}

// A git status letter: U unmerged, D deleted, M modified, T type changed, R renamed, C copied, A added, ? untracked.
export type GitLetter = 'U' | 'D' | 'M' | 'T' | 'R' | 'C' | 'A' | '?'

// A flash colour; each has a bright and a dim palette.
export type Tone = 'orange' | 'green' | 'teal' | 'blue' | 'purple' | 'cyan' | 'red'

// The command an activity runs: the tool and the words after it, as in git commit or gh pr create.
export type ActivityKind = { tool: 'git' | 'gh'; command: string }

export type Activity = {
  id: number
  kind: ActivityKind
  label: string
  state: 'running' | 'done' | 'failed'
  detail: string
  at: number
  tone: Tone
  nerd: string
  plain: string
}

export type Flash = {
  // The rows a tool touched, lit in full.
  bright: string[]
  // Folders the flash opened to show a touched row, lit dim.
  dimmed: string[]
  // Each lit row's tone.
  tones: Record<string, Tone>
  // Lit rows whose shimmer has ended; they hold their tone steady until the flash clears.
  steady: string[]
}

// A file a tool touched, the tone of the touch and when it happened.
export type Touch = { id: string; tone: Tone; at: number }

export type FileTree = {
  // The layout the storing build wrote; a reader with another layout reads the tree as empty.
  shape: number
  root: string
  nodes: FileNode[]
  expanded: string[]
  cursor: string
  selected: string
  showHidden: boolean
  git: Record<string, GitLetter>
  // The one letter a folder shows: the most pressing status among it and everything below it.
  folderStatus: Record<string, GitLetter>
  // Lines added and removed against HEAD, per file and summed into each folder above it.
  diff: Record<string, LineCounts>
  // Lines of new files, per file and summed into each folder above it.
  newLines: Record<string, number>
  ignored: string[]
  untrackedDirs: string[]
  // The top folder of the repo that holds the root; '' when the root is not in a repo.
  top: string
  prefix: string
  // Where the root is not in a repo: the top folders of the repos below it that tools touched,
  // the latest last. Git status is read for these.
  repos: string[]
  // The branch of the repo that holds the root, or of the latest repo below it.
  branch: Branch | null
  // A folder's changed files below it, by kind of change.
  counts: Record<string, FileCounts>
  // The rows lit after a tool touched them, shimmering then steady; null when none are.
  flash: Flash | null
  // The files tools touched lately, oldest first; each keeps the dim shade of its tone.
  trace: Touch[]
  // True hides quiet rows once a file is lit or traced; false shows every row.
  touchedOnly: boolean
  // Open folders that show every row while touchedOnly is true.
  showsAll: string[]
  scroll: number | null
}

export type Theme = {
  fg: string
  accent: string
  muted: string
  urgent: string
  selection: string
  bg: string
}

export type LineCounts = { added: number; removed: number }

// Changed files by kind: added counts new files, untracked or staged.
export type FileCounts = { added: number; modified: number; deleted: number }

declare module 'claude-code' {
  interface PluginState {
    filetree: {
      tree: FileTree
      activity: Activity[]
    }
  }
}
