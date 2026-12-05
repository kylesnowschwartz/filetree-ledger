# filetree

filetree is a Claude Code mod, a plugin that changes Claude Code's own interface. It puts a file tree in the right sidebar. The tree shows git status and line changes. It colors each file that Claude reads, edits or commits, and it lists the edits Claude made in the session.

![Claude edits two files and commits them; their rows change color in the tree and show the lines the session changed](media/filetree-session.gif)

This repository is a maintained copy of [claude-code-filetree](https://github.com/data-goblin/claude-code-filetree) by Kurt Buhler (data-goblin). This copy adds the list of session edits. It also shows lines added and removed beside each changed file, and a git status letter on each folder.

## Requirements

| Requirement | Value |
|---|---|
| Claude Code | 2.1.337. The mod's tests pass on this version |
| Terminal layout | Fullscreen: run `/tui fullscreen` |
| Terminal width | At least 110 columns |
| Icons | A [Nerd Font](https://www.nerdfonts.com) for file icons. Without one the pane uses plain Unicode symbols |

- On older versions the list of session edits may not work. Its tests fail on Claude Code 2.1.287, and the tests for the tree pass.
- The mod's tests run on macOS, Linux and Windows.
- The Claude desktop app shows the pane beside the chat and does not need the fullscreen step.

## Install

```bash
claude plugin marketplace add kylesnowschwartz/filetree-ledger
claude plugin install filetree@claude-code-filetree
```

Start a new session after the install. The marketplace and the plugin keep the names of the original, `claude-code-filetree` and `filetree`. If you have the original installed, remove it first.

## Use

The pane opens when a session starts and follows the session's working directory.

| Action | How |
|---|---|
| Open the pane, or show another folder | `/filetree` or `/filetree <path>` |
| Tell Claude which file you mean | Click a file. Claude gets its path with your next prompt |
| Find a file | Type in the search box. Enter jumps to the first match |
| Open a file | Double-click it or press Enter. On macOS, Space shows it in Quick Look |
| Copy a path | `y` copies the path relative to the folder the tree shows. `Y` copies the full path |
| Change the right column | The column button in the header cycles line changes, dates and sizes |
| List the session's edits | `/ledger` |
| Change the width | Drag the pane's left edge |

`/ledger` opens a second tab with one row per edit. A row shows which prompt caused the edit (`T1` is the first prompt), the tool, and the lines added and removed. Click a row, or press the number or letter at its start, to jump to that edit in the conversation.

![The Session edits tab lists three edits in two files, each with its prompt number and line counts](media/filetree-session-edits.png)

To show these counts on file rows in the tree too, set **Session edits** to `on` in `/config`, in the filetree section. The recording at the top has this setting on.

## Colors

| Color on a row | Meaning |
|---|---|
| Purple | Claude read or searched the file |
| Orange | Claude edited or created the file |
| Green | Claude committed the file |

The line at the bottom of the pane shows the last `git` or `gh` operation, such as `committed a05fbe7`. [docs/reference.md](docs/reference.md) lists every color, setting and key.

## Limits

- The session edits list counts changes made with the Edit, Write, MultiEdit and NotebookEdit tools. It does not count files that a shell command changed.
- In a terminal, the pane shows only in the fullscreen layout and at 110 columns or wider.
- Line counts for new files cover text files up to 256 KB and the first 200 new files.
- The mod keeps a session's edit list for 14 days after the session ends. A resumed session shows its earlier edits.

## Contributing

Turn on the pre-commit hook once per clone. It runs `claude plugin validate` and `claude plugin test .` before each commit that touches the plugin.

```bash
git config core.hooksPath .githooks
```

## Credits and license

[MIT](LICENSE), copyright Kurt Buhler. Kurt Buhler wrote the original mod, inspired by his app [FileBlade](https://github.com/data-goblin/fileblade). [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) lists the people who contributed features to the original.
