# filetree

filetree is a Claude Code mod, a plugin that changes Claude Code's own interface. It puts a file tree in the right sidebar. The tree shows git status and line changes. It colors each file that Claude reads, edits or commits, and hides the rows that Claude did not touch.

![Claude edits two files and commits them; their rows change color in the tree](media/filetree-session.gif)

This repository is a maintained copy of [claude-code-filetree](https://github.com/data-goblin/claude-code-filetree) by Kurt Buhler (data-goblin). This copy shows lines added and removed beside each changed file, and a git status letter on each folder.

## Requirements

| Requirement | Value |
|---|---|
| Claude Code | 2.1.337 or later |
| Terminal layout | Fullscreen: run `/tui fullscreen` |
| Terminal width | At least 110 columns |
| Icons | A [Nerd Font](https://www.nerdfonts.com) for file icons. Without one the pane uses plain Unicode symbols |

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
| Copy a path | `y` copies the path relative to the folder the tree shows. `Y` copies the full path |
| Change the width | Drag the pane's left edge |

## Colors

| Color on a row | Meaning |
|---|---|
| Purple | Claude read or searched the file |
| Orange | Claude edited or created the file |
| Green | Claude committed the file |

A touched file keeps a dim shade of its color until Claude moves on to other files. From the first touch, the tree shows only the touched files, their folders, and rows with a git status letter. A file that Claude touches outside the tree's folder shows below the tree, under a line that names its folder.

| To see | Do |
|---|---|
| The other rows of one folder | Click a folder that ends in `⋯` |
| Every row | Click the filter button in the header |

The line at the bottom of the pane shows the last `git` or `gh` operation, such as `committed a05fbe7`. [docs/reference.md](docs/reference.md) lists every color, setting and key.

## Limits

- In a terminal, the pane shows only in the fullscreen layout and at 110 columns or wider.
- Line counts for new files cover text files up to 256 KB and the first 200 new files.

## Contributing

Turn on the pre-commit hook once per clone. It runs `claude plugin validate` and `claude plugin test .` before each commit that touches the plugin.

```bash
git config core.hooksPath .githooks
```

## Credits and license

[MIT](LICENSE), copyright Kurt Buhler. Kurt Buhler wrote the original mod, inspired by his app [FileBlade](https://github.com/data-goblin/fileblade). [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md) lists the people who contributed features to the original.
