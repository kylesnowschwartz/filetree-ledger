import { expect, test } from 'claude-code/testing'

import { gitActions, kindText } from '../hooks/shell/git-actions'
import { readOnly, readTargets } from '../hooks/shell/reads'
import { chainOf } from '../hooks/shell/segments'

const kinds = (command: string) => gitActions(command).map(a => kindText(a.kind))

test('git and gh commands that change something become activities, one per command in a chain', () => {
  expect(kinds('git commit -m x')).toEqual(['git commit'])
  expect(kinds('git push && gh pr create --fill')).toEqual(['git push', 'gh pr create'])
  expect(gitActions('git commit -m x')[0]).toMatchObject({ verb: 'commit', running: 'committing', done: 'committed', tone: 'green' })
})

test('git options before the verb, environment assignments and a full path to git do not hide the verb', () => {
  expect(kinds('git -C /x push')).toEqual(['git push'])
  expect(kinds('git -c x=y commit')).toEqual(['git commit'])
  expect(kinds('FOO=1 git pull')).toEqual(['git pull'])
  expect(kinds('env A=1 git fetch')).toEqual(['git fetch'])
  expect(kinds('/usr/bin/git merge x')).toEqual(['git merge'])
})

test('read-only git commands, and verbs the activity table does not know, make no activity', () => {
  for (const command of ['git status', 'git stash list', 'git branch', 'git branch -a', 'git tag', 'git tag -l', 'git frobnicate']) expect(kinds(command)).toEqual([])
})

test('a stash, a new branch or a new tag is an activity, unlike listing them', () => {
  expect(kinds('git stash')).toEqual(['git stash'])
  expect(kinds('git branch new')).toEqual(['git branch'])
  expect(kinds('git tag v1')).toEqual(['git tag'])
})

test('checkout with -- restores files, checkout of a branch switches', () => {
  expect(gitActions('git checkout -- a.ts')[0]).toMatchObject({ kind: { tool: 'git', command: 'checkout' }, verb: 'restore', done: 'restored' })
  expect(gitActions('git checkout main')[0]).toMatchObject({ kind: { tool: 'git', command: 'checkout' }, verb: 'checkout', done: 'checked out' })
})

test('init and clone are marked as making a repo', () => {
  for (const command of ['git init', 'git clone u', 'gh repo clone a/b']) expect(gitActions(command)[0]?.init).toBe(true)
  expect(gitActions('git commit')[0]?.init).toBeUndefined()
})

test('git words inside quotes are an argument, not a command', () => {
  expect(kinds('echo "git commit"')).toEqual([])
  expect(kinds('git commit -m "a; git push"')).toEqual(['git commit'])
})

test('readers, navigation and read-only git commands are read-only', () => {
  for (const command of ['cat a', 'sed -n 1p a', 'find . -name x', 'cd x && ls', 'echo hi', 'rg foo | head', 'jq . a.json', 'git status', 'git stash list']) expect(readOnly(command)).toBe(true)
})

test('discarding output to /dev/null stays read-only', () => {
  for (const command of ['ls 2>/dev/null', 'ls >/dev/null 2>&1', 'ls &> /dev/null']) expect(readOnly(command)).toBe(true)
})

test('a redirect into a file, an in-place sed, a find that deletes, a git write or an unknown program is not read-only', () => {
  for (const command of ['cat a > b', 'cat a >> b', 'sed -i s/a/b/ a', 'find . -delete', 'git commit', 'git branch -d x', 'npm test']) expect(readOnly(command)).toBe(false)
})

test('an empty command is read-only', () => {
  expect(readOnly('')).toBe(true)
})

test('a chain counts its commands and says whether every link is &&', () => {
  expect(chainOf('a')).toEqual({ size: 1, and: true })
  expect(chainOf('a && b')).toEqual({ size: 2, and: true })
  expect(chainOf('a 2>&1 && b')).toEqual({ size: 2, and: true })
  expect(chainOf('a && "b && c"')).toEqual({ size: 2, and: true })
})

test('any ;, newline, pipe, || or background & makes the chain not a plain && chain', () => {
  expect(chainOf('a && b || c')).toEqual({ size: 3, and: false })
  expect(chainOf('a; b')).toEqual({ size: 2, and: false })
  expect(chainOf('a\nb')).toEqual({ size: 2, and: false })
  expect(chainOf('a | b')).toEqual({ size: 2, and: false })
  expect(chainOf('a && b &')).toEqual({ size: 2, and: false })
})

test('an unterminated quote splits the command on separators and is not a plain && chain', () => {
  expect(chainOf('echo "unterminated && x')).toEqual({ size: 2, and: false })
})

test('the files a reader names resolve against the cwd, the home folder and any cd before them', () => {
  expect(readTargets('cat a.ts b/c.ts', '/r', '')).toEqual(['/r/a.ts', '/r/b/c.ts'])
  expect(readTargets('cat ~/notes', '/r', '', '/home/k')).toEqual(['/home/k/notes'])
  expect(readTargets('cd sub && cat x', '/r', '')).toEqual(['/r/sub/x'])
})

test('a search tool skips its pattern but not a path after grep -e; fd -e names an extension', () => {
  expect(readTargets('grep foo a.ts', '/r', '')).toEqual(['/r/a.ts'])
  expect(readTargets('fd ts src', '/r', '')).toEqual(['/r/src'])
  expect(readTargets('fdfind ts src', '/r', '')).toEqual(['/r/src'])
  expect(readTargets('fd -e ts foo src', '/r', '')).toEqual(['/r/src'])
  expect(readTargets('grep -e foo a.ts', '/r', '')).toEqual(['/r/a.ts'])
})

test('a tool that prints paths adds the paths in its output, without line numbers and without names holding a space', () => {
  expect(readTargets('rg foo src', '/r', 'src/a.ts:3:foo\nsrc/b.ts:1:foo\n')).toEqual(['/r/src', '/r/src/a.ts', '/r/src/b.ts'])
  expect(readTargets('find . -name "*.ts"', '/r', './a.ts\n./b c.ts\n')).toEqual(['/r', '/r/a.ts'])
  expect(readTargets('rg -g "*.ts" foo', '/r', 'x.ts:1:foo')).toEqual(['/r/x.ts'])
})

test('globs, writers, in-place sed and programs that are not readers give no read targets', () => {
  expect(readTargets('ls *.ts', '/r', '')).toEqual([])
  expect(readTargets('sed -i s/a/b/ a.ts', '/r', '')).toEqual([])
  expect(readTargets('npm test', '/r', '')).toEqual([])
})

test('the value of an option that takes one is not read as a path, and the same letter on another reader is a flag', () => {
  expect(readTargets('head -n 5 a.ts', '/r', '')).toEqual(['/r/a.ts'])
  expect(readTargets('tail -c 100 a.ts', '/r', '')).toEqual(['/r/a.ts'])
  expect(readTargets('tree -L 2 src', '/r', '')).toEqual(['/r/src'])
  expect(readTargets('fd -d 3 -e ts', '/r', '')).toEqual([])
  expect(readTargets('grep -n foo a.ts', '/r', '')).toEqual(['/r/a.ts'])
  expect(readTargets('wc -c a.ts', '/r', '')).toEqual(['/r/a.ts'])
})
