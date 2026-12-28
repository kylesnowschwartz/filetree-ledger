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

- A row shimmers when Claude reads, searches or writes it, then holds its color.
- The newest activity is bright and bold. Older activity still on screen is dim.
- A folder takes one git letter for the files inside it: the first of `U`, `?`, `M`, `A`, `D`, `T`, `R`, `C` that any file inside has.
- A closed folder shows its letter and its `+N -N`. An open folder shows neither, because its files show their own.
- The header shows the branch, its upstream, and `↑N` and `↓N` for commits ahead and behind.
- In a terminal, when every row on screen is inside one folder, the rows start at the left edge and a grey line above them names that folder.

## Right column

| Mode | Shows |
|---|---|
| Line changes (default) | `+N -N` against HEAD for changed files and closed folders. A new file shows its line count. Unchanged rows show nothing |
| Dates or ages | Last modified. Ages read `now`, `12m`, `3h`, `5d`, then the day (`Oct 9`) past a week and the year past a year |
| Sizes | Files in bytes. Folders as disk usage, worked out in the background for the rows on screen |

With the Session edits setting on, a file that Claude changed in this session also shows `+N −N T1,T3`. These are the lines added, the lines removed, and the numbers of the prompts that changed the file.

## Settings

All settings are in `/config` under filetree.

| Setting | Values (default first) | What it does |
|---|---|---|
| Claude activity | `reads and writes`, `writes`, `reads`, `none` | Sets which activity colors rows. Git status, line counts and the bottom line always show |
| Follow Claude | `on`, `off` | `on` scrolls the tree to what Claude reads, writes or commits. `off` keeps the view where you put it |
| Open at start | `on`, `off` | `on` opens the pane when a session starts. `off` keeps it closed until you run `/filetree` |
| Right column | `diff`, `date`, `age`, `size` | Sets what the right column shows when a session starts |
| Hints | `on`, `off` | `on` shows a line under the header outside a git repo that says git status starts after `git init` |
| Session edits | `off`, `on` | `on` shows the session's line counts and prompt numbers on file rows. `/ledger` lists every edit either way |
| Open with | empty, `preview`, or a command | Sets what double-click and Enter do with a file |
| Glyphs | `auto`, `nerd`, `plain` | `auto` uses Nerd Font icons when the machine has a Nerd Font. On Windows and in the desktop app it uses plain Unicode. `nerd` or `plain` forces one |

Open with:

- Empty opens the file in its default app.
- `preview` shows the file in the pane, with Markdown rendered and code highlighted. Arrow keys, Page Up, Page Down and the wheel scroll. `←` or `h` goes back to the tree.
- A command runs in place of the default app. `{path}` is the file and `{dir}` its folder. Without `{path}` the path goes last. Examples: `zed {path}`, `code -g {path}`.
- The command runs without a shell, so quote a word that holds spaces. It should start the viewer and return.

## Keys and mouse

| Input | Action |
|---|---|
| Click | Selects a file, or opens and closes a folder |
| Double-click, or Ctrl-click or Shift-click | Opens a file. On a folder, shows that folder as the tree |
| `↑` `↓` or `k` `j` | Move the cursor |
| `→` `←` or `l` `h` | Open or close a folder |
| Enter | Opens a file, or opens and closes a folder |
| Space | Shows a file in Quick Look on macOS |
| `y`, `Y` | Copies the path from the tree's folder, or the full path |
| Page Up, Page Down, Home, End | Move ten rows, or to either end |

Header buttons, left to right: parent folder, follow the working directory, reload, show hidden files, right column, collapse all. Hover a button to see what it does.

An `@path` in a prompt opens the tree at that file.

## Terminals and themes

- **herdr:** row clicks need herdr 0.9.1 or later. On older versions the rows ignore the mouse and the rest of the pane works.
- **Omarchy:** the pane takes its colors and background from the current Omarchy theme and follows theme switches.
- **SSH:** `auto` glyphs use Nerd Font icons over SSH, because the mod cannot see the fonts on your own machine.
