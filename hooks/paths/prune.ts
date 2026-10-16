// Folders a find or a walk does not descend into.
export const PRUNE = ['.git', 'node_modules', 'target', '.venv', '__pycache__', 'dist', '.next']
const HOME_PRUNE = ['Library', 'AppData', '.Trash']

// The home folder or a disk root, where the system folders are pruned too.
function broad(root: string, home: string): boolean {
  return root === home || root === '/' || /^[A-Za-z]:\/$/.test(root)
}

function prunedNames(root: string, home: string): string[] {
  return broad(root, home) ? [...PRUNE, ...HOME_PRUNE] : PRUNE
}

// Whether a find from root skips dir: dir, root or a folder between them has a pruned name.
export function prunedUnder(root: string, home: string, dir: string): boolean {
  const names = prunedNames(root, home)
  return dir.split('/').slice(Math.max(0, root.split('/').length - 1)).some(name => names.includes(name))
}

// The find arguments that skip the pruned folders under root and the ignored paths.
export function pruneArgs(root: string, home: string, ignored: string[] = []): string[] {
  const names = prunedNames(root, home)
  return ['(', ...names.flatMap((name, i) => (i === 0 ? ['-name', name] : ['-o', '-name', name])), ...ignored.flatMap(p => ['-o', '-path', p]), ')', '-prune', '-o']
}
