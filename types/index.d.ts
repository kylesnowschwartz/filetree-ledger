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

// What the tree's right column shows: dates or ages, sizes, or lines changed against HEAD.
export type Column = 'time' | 'size' | 'diff'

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

export type FileTree = {
  // The layout the storing build wrote; a reader with another layout reads the tree as empty.
  shape: number
  root: string
  nodes: FileNode[]
  expanded: string[]
  cursor: string
  selected: string
  query: string
  showHidden: boolean
  column: Column
  dirSizes: Record<string, number>
  git: Record<string, GitLetter>
  // The one letter a folder shows: the most pressing status among it and everything below it.
  folderStatus: Record<string, GitLetter>
  // Lines added and removed against HEAD, per file and summed into each folder above it.
  diff: Record<string, LineCounts>
  // Lines of new files, per file and summed into each folder above it; counted only while the column shows line changes.
  newLines: Record<string, number>
  ignored: string[]
  untrackedDirs: string[]
  top: string
  prefix: string
  branch: Branch | null
  // A folder's changed files below it, by kind of change.
  counts: Record<string, FileCounts>
  // The rows lit after a tool touched them, shimmering then steady; null when none are.
  flash: Flash | null
  scroll: number | null
  preview: string
  previewTop: number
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

export type EditTool = 'Edit' | 'Write' | 'MultiEdit' | 'NotebookEdit'

export type EditAuthor = { kind: 'main' } | { kind: 'subagent'; agentId: string }

export type LedgerEdit = {
  id: string
  turn: number
  author: EditAuthor
  tool: EditTool
  file: string
  // Null when the tool's result carries no diff to count.
  lines: LineCounts | null
  // The main transcript row a press on the edit scrolls to: a main edit's own call; a subagent's,
  // the main loop's call that started the agent the edit came from as the edit landed. Null when
  // no such call is known.
  jumpTarget: string | null
}

// A call that started a subagent, an Agent call or a SendMessage that woke it: its tool_use_id,
// the agent that made it (absent for the main loop), and its turn.
export type AgentCall = { id: string; spawnedIn?: string; turn: number }

export type Ledger = {
  // The headline of each turn's prompt, in turn order; the current turn is their count.
  prompts: string[]
  promptsAwaitingTurn: string[]
  edits: LedgerEdit[]
  // The latest call that started each subagent, by the subagent's id.
  spawnedBy: Record<string, AgentCall>
}

declare module 'claude-code' {
  interface PluginState {
    filetree: {
      tree: FileTree
      theme: Theme
      activity: Activity[]
      ledger: Ledger
    }
  }
}
