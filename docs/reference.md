# filetree reference

Every color, setting and key of the filetree pane. The [README](../README.md) covers install and first use.

## Colors

| Where | Color | Meaning |
|---|---|---|
| Row | Purple | Claude read or searched the file |
| Row | Orange | Claude wrote the file |
| Row | Green | Claude committed the file. The branch name in the header turns green too |
| Bottom line (last git operation) | Green | commit, add, init |
| Bottom line (last git operation) | Teal | push |
| Bottom line (last git operation) | Blue | pull, fetch, clone, checkout, switch, branch |
| Bottom line (last git operation) | Purple | merge, rebase, cherry-pick, tag, and `gh` pull request, release and issue commands |
| Bottom line (last git operation) | Orange | stash, mv |
| Bottom line (last git operation) | Red | reset, restore, revert, rm, and any operation that failed |
| Name and letter (git status) | Green | `A` added, `?` untracked |
| Name and letter (git status) | Yellow | `M` modified, `T` type changed |
| Name and letter (git status) | Blue | `R` renamed, `C` copied |
| Name and letter (git status) | Red | `D` deleted (the file's name has a line through it), `U` merge conflict |
| Name and letter (git status) | Grey | Git-ignored or hidden |
| Right column | Green | `+N` lines added |
| Right column | Red | `-N` lines removed |
| Header (whole repo) | Green | `?:N` new files, untracked or staged |
| Header (whole repo) | Yellow | `M:N` modified files |
| Header (whole repo) | Red | `D:N` deleted files |

- A row shimmers when Claude reads, searches or writes it, then holds its color for 12 seconds.
- After that the file keeps a dim shade of the color. It loses the shade when Claude touches another file 10 minutes or more later. The tree keeps the 40 files touched last. A file that Claude wrote keeps orange when Claude reads it again.
- A folder takes one git letter for the files inside it: the first of `U`, `?`, `M`, `A`, `D`, `T`, `R`, `C` that any file inside has.
- A closed folder shows its letter and its `+N -N`. An open folder shows neither, because its files show their own.
- The header shows the branch, its upstream, and `↑N` and `↓N` for commits ahead and behind.
- A folder that is not in a git repo can hold repos. The tree reads git status for a repo below it once Claude touches a file there or names it in a shell command, and for the 8 repos touched last. The header then shows the branch of the latest repo and that repo's folder in place of the upstream.
- A commit that you make outside Claude in a repo below the tree's folder shows at your next prompt.
- In a terminal, when every row on screen is inside one folder, the rows start at the left edge and a grey line above them names that folder.

## Touched rows

From the first file that Claude touches in a session, the tree shows touched rows only. Before that, it shows every row.

| Row | Shown in the touched view |
|---|---|
| A file that Claude touched, and each folder above it | Yes |
| A row with a git status letter | Yes |
| The cursor row, the selected file, and each folder above them | Yes |
| A folder that you opened with a click, and each folder above it | Yes |
| Any other row | No |

- A folder that hides rows ends in a grey `⋯`.
- Folders that each show one open folder share a row, named with the path, such as `app/packages/tui`. A path too long for the pane keeps the start of its first folder and its whole last folder, such as `tail-cl…/tui`.
- The filter button in the header switches between touched rows and every row. Files keep their colors in both views.

## Subagents

- The tree stays on its folder while a subagent works, also when the subagent works in a git worktree.
- A subagent's worktree is a folder in the tree, such as `.claude/worktrees/agent-1`. The files that the subagent reads and writes there show in the tree, also when git ignores the folder.
- A worktree outside the tree's folder shows below the tree, as the next section says.

## Files outside the tree's folder

A file that Claude touches outside the tree's folder shows below the tree. A grey line names its folder, such as `~/Code/dotfiles/claude/`, and the file sits under that line.

- The file shimmers and keeps its dim shade by the same rules as a file in the tree.
- The group takes 8 rows at most, a folder line included. The files touched last win the rows.
- These files show no git status. A click on one does nothing, and a right-click copies its path.
- After a shell command, the tree looks for changed files at each path outside the tree's folder that the command names, 6 levels down. It does not look in the home folder, a disk root, or a folder that holds the tree's folder.

## Right column

The right column shows `+N -N` against HEAD for changed files and closed folders. A new file shows its line count. Unchanged rows show nothing.

## Settings

All settings are in `/config` under filetree.

| Setting | Values (default first) | What it does |
|---|---|---|
| Claude activity | `reads and writes`, `writes`, `reads`, `none` | Sets which activity colors rows. Git status, line counts and the bottom line always show |
| Follow Claude | `on`, `off` | `on` scrolls the tree to what Claude reads, writes or commits. `off` keeps the view where you put it |
| Open at start | `on`, `off` | `on` opens the pane when a session starts. `off` keeps it closed until you run `/filetree` |
| Hints | `on`, `off` | `on` shows a line under the header, while the tree reads no git repo, that says git status starts after `git init` |
| Glyphs | `auto`, `nerd`, `plain` | `auto` uses Nerd Font icons when the machine has a Nerd Font. On Windows and in the desktop app it uses plain Unicode. `nerd` or `plain` forces one |

## Keys and mouse

| Input | Action |
|---|---|
| Click on a file | Selects the file |
| Click on a closed folder | Opens the folder with every row shown |
| Click on an open folder that ends in `⋯` | Shows the hidden rows. On a row of several folders, each click shows the rows of one folder, the deepest first |
| Click on any other open folder | Closes the folder |
| Enter or Space | Does what a click does |
| `↑` `↓` or `k` `j` | Move the cursor |
| `→` `←` or `l` `h` | Open or close a folder |
| `y`, `Y` | Copies the path from the tree's folder, or the full path |
| Right-click, Shift-right-click | Copies the row's path from the tree's folder, or the full path |
| Page Up, Page Down, Home, End | Move ten rows, or to either end |

Header buttons, left to right: parent folder, follow the working directory, reload, show hidden files, touched rows or every row, collapse all. Hover a button to see what it does.

An `@path` in a prompt opens the tree at that file.

## Terminals

- **herdr:** row clicks need herdr 0.9.1 or later. On older versions the rows ignore the mouse and the rest of the pane works.
- **SSH:** `auto` glyphs use Nerd Font icons over SSH, because the mod cannot see the fonts on your own machine.
