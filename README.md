<h1 align="center">Claude Code Filetree</h1>

<p align="center">
  An IDE-style file tree for Claude Code that shows what Claude is doing and where in files
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude_Code-%E2%89%A5_2.1.287-D97757?logo=claude&logoColor=fff" alt="Claude Code 2.1.287 or newer">
  <img src="https://img.shields.io/badge/version-0.2.25-blue" alt="Version">
  <img src="https://img.shields.io/badge/type-mod-6f42c1" alt="Claude Code mod">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License">
</p>

<p align="center">
  <img src="media/filetree-shimmer.gif" alt="filetree shimmering the file Claude is editing" width="900">
</p>

## Requirements

filetree is a Claude Code **mod**. It shows in the right sidebar.

| Requirement | Value |
|---|---|
| Claude Code | 2.1.287 or newer |
| Terminal layout | Fullscreen (`/tui fullscreen`) |
| Terminal width | At least 110 columns |
| Desktop app | Docks the pane on its own; `/filetree` reopens it after you close it |
| Platforms | Linux, macOS and Windows; mods don't load in WSL sessions of the Desktop app |

## Installation

The repo is its own plugin marketplace. Run this in the terminal:

```bash
claude plugin marketplace add data-goblin/claude-code-filetree
claude plugin install filetree@claude-code-filetree
```

Or inside a Claude Code session:

```text
/plugin marketplace add data-goblin/claude-code-filetree
/plugin install filetree@claude-code-filetree
```

## Features

| Feature | What it does |
|---|---|
| File tree | Shows the working directory. It follows the cwd, or `/filetree <path>` pins another folder |
| Search | Finds files, including in folders you have not opened |
| Git status | Colors each file and folder, and shows branch, upstream and ahead/behind in the header |
| Claude activity | Shimmers a row when Claude reads, searches, writes or commits it, and opens collapsed folders to show the file |
| Git operations | Shows `git` and `gh` operations (commit, push, pull, checkout, merge, PR and more) as a status at the bottom of the pane |
| Selection context | Passes the selected file to Claude through a `prompt.submit` hook. An `@path` mention in a prompt reveals that file in the tree |
| Right column | The `Σ` header button cycles line changes, dates and sizes |
| Session edits | With the Session edits setting on, a file Claude changed in this session shows `+N −N T1,T3` in the tree: lines added, lines removed, and the prompts that changed it. `/ledger` lists each edit by file, and a row jumps to it in the transcript |
| Open a file | Double-click opens the default app. On macOS, Space shows the file in Quick Look |
| Navigation | Click to select and arrow keys to move. Hover a header button to see what it does |
| Icons | Nerd Font icons, with a plain Unicode fallback |
| Omarchy | The pane takes its colors and background from the current theme and follows theme switches |

- Line changes show `+N -N` against HEAD for changed files and closed folders, and nothing for unchanged rows
- A new file shows its line count: text files up to 256 KB, the first 200 new files, counted within a second
- Folder sizes show disk usage (`du`, or a summed listing on Windows), worked out in the background for the rows on screen and refreshed after Claude writes
- The ledger counts only changes made with Edit, Write, MultiEdit and NotebookEdit. Changes made through shell commands are excluded
- Outside a repo the pane checks once whether one exists, and every git call is scoped to the cwd

### Examples

Claude reads and searches turn files purple:

<img src="media/filetree-read.gif" alt="Files shimmer purple while Claude reads and searches them" width="800">

A commit turns the committed file green and shows in the footer:

<img src="media/filetree-git.gif" alt="A committed file shimmers green and the footer shows the commit" width="800">

The selected file goes to Claude as context:

<img src="media/filetree-ask.gif" alt="Selecting config.yaml in the tree and asking Claude what it changed there" width="800">

### Resizing the pane

Drag the pane edge with the mouse, or set `pane:grow` or `pane:shrink` keybindings in `keybindings.json`.

<p align="center">
  <img src="media/filetree-resize.gif" alt="Dragging the filetree pane edge to resize it" width="900">
</p>

## Colors in the pane

| Where | Color | Meaning |
|---|---|---|
| Row shimmer | Purple | Claude read or searched the file |
| Row shimmer | Orange | Claude wrote the file |
| Row shimmer | Green | A commit, on the committed files and the branch name in the header |
| Footer (last git operation) | Green | commit |
| Footer (last git operation) | Teal | push |
| Footer (last git operation) | Blue | pull, fetch, checkout, switch, branch |
| Footer (last git operation) | Purple | merge, rebase, cherry-pick |
| Footer (last git operation) | Orange | stash |
| Footer (last git operation) | Red | An operation that failed |
| Name and badge (git status) | Green | `A` added, `?` untracked |
| Name and badge (git status) | Yellow | `M` modified, `T` type changed |
| Name and badge (git status) | Blue | `R` renamed, `C` copied |
| Name and badge (git status) | Red | `D` deleted (a file's name is struck through), `U` merge conflict |
| Name and badge (git status) | Grey | Git-ignored or hidden |
| Name and badge (git status) | Accent (blue by default) | Folder with no git status |
| Right column | Green | `+N` lines added |
| Right column | Red | `-N` lines removed |
| Header (whole repo) | Green | `?:N` new files, untracked or staged |
| Header (whole repo) | Yellow | `M:N` modified files |
| Header (whole repo) | Red | `D:N` deleted files |

- A folder takes one git letter for all the files inside it: the first of `U`, `?`, `M`, `A`, `D`, `T`, `R`, `C` that any file inside has. Its name and icon use that letter's color
- A closed folder shows the letter and its `+N -N`. An open folder shows neither, because its files show their own, and keeps the letter's color on its name
- A row shimmers when Claude reads, searches or writes it, then holds its color until the shimmer clears
- The newest shimmer is bright and bold, and older shimmers still on screen are dim

## Settings

| Setting | Values (default first) | What it does |
|---|---|---|
| Claude activity | `reads and writes`, `writes`, `reads`, `none` | Sets what shimmers. Git status, line counts and the footer status always show |
| Follow Claude | `on`, `off` | `on` scrolls the tree to what Claude reads, writes or commits. `off` keeps the view where you put it, and highlights still show |
| Open at start | `on`, `off` | `on` opens the pane when a session starts. `off` keeps it closed until you run `/filetree` |
| Right column | `diff`, `date`, `age`, `size` | Sets what the right column shows when a session starts |
| Hints | `on`, `off` | `on` shows a line under the header outside a git repo saying git status starts after `git init` |
| Session edits | `off`, `on` | `on` shows the lines added and removed by Claude's Edit, Write, MultiEdit and NotebookEdit calls, and the prompts that made them, on file rows in the tree. `/ledger` lists every edit either way |
| Open with | empty, `preview`, or a command | Sets what double-click and Enter do |
| Glyphs | `auto`, `nerd`, `plain` | `auto` uses Nerd Font icons when a Nerd Font is installed and your terminal started after it was installed, plain Unicode in the desktop app, and Nerd Font over SSH. `nerd` or `plain` forces one |

- All settings are in `/config` under filetree
- `diff` shows lines added and removed against HEAD, and new files as their line count, so unchanged rows give the name the width
- `age` shows `now`, `12m`, `3h`, `5d`, then the day (`Oct 9`) past a week and the year past a year
- The `Σ` button in the header cycles dates or ages, sizes, then line changes
- Open with empty opens a double-clicked file in its default app
- Open with `preview` shows the file in the pane: Markdown rendered, code highlighted, arrow keys, Page Up/Down and the wheel to scroll, `←`/`h` or `← files` back to the tree, `↗` the default app
- Open with a command runs that command on double-click and Enter. `{path}` is the file and `{dir}` its folder, and without `{path}` the path goes last
- The command runs without a shell, so quote a word that holds spaces. It should start the viewer and return rather than wait for it
- Examples: `zed {path}`, `code -g {path}`, or in herdr a tab running [herdr-file-viewer](https://github.com/smarzban/herdr-file-viewer) on the file: `herdr plugin pane open --plugin herdr-file-viewer --entrypoint file-viewer --placement tab --focus --env HERDR_FILE_VIEWER_OPEN={path}`

## herdr

Row clicks need herdr 0.9.1 or later. On older versions the rows ignore the mouse, and the rest of the pane and session keep working. Run `herdr update` to get row clicks.

## Contributing

Turn on the pre-commit hook once per clone. It runs `claude plugin validate` and the plugin tests before each commit that touches the plugin:

```bash
git config core.hooksPath .githooks
```

The same checks run on macOS, Windows and Linux in CI on every push that touches the plugin.

## License

[MIT](LICENSE)

*This project is inspired by my Omarchy app [FileBlade](https://github.com/data-goblin/fileblade)*
