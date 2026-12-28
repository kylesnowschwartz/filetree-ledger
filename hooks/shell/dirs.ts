import { posix, resolve } from '../paths/posix'
import { segments, stripGlobals } from './segments'

// The most paths one command contributes.
const PATH_LIMIT = 12

// The folders and files a shell command works on, in the order it names them: the session's
// folder, each folder a cd moves to, each folder a git -C names, and each argument that holds a
// slash. Relative paths resolve against the folder the command is in at that point.
export function commandPaths(command: string, sessionCwd: string, home = ''): string[] {
  let cwd = sessionCwd
  const out = new Set<string>([cwd])
  for (const raw of segments(command)) {
    const tokens = stripGlobals(raw).map(posix)
    const head = tokens[0]?.split('/').pop() ?? ''
    if ((head === 'cd' || head === 'pushd') && tokens[1] && !tokens[1].startsWith('-')) {
      cwd = resolve(cwd, tokens[1], home)
      out.add(cwd)
      continue
    }
    for (let i = 1; i < tokens.length && out.size < PATH_LIMIT; i++) {
      const t = tokens[i] ?? ''
      if (head === 'git' && t === '-C' && tokens[i + 1]) out.add(resolve(cwd, tokens[++i] ?? '', home))
      else if (!t.startsWith('-') && t.includes('/') && !/[*?$<>={}()]|:\/\//.test(t)) out.add(resolve(cwd, t, home))
    }
  }
  return [...out]
}
