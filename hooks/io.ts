import type { FsEntry, FsStat, ProcessRunInit, ProcessRunResult, Timer } from 'claude-code'

import type { FileTree } from '../types'

// What a slice may do to the world: closures the hook file builds over the engine.
export type Io = {
  fs: {
    list(dir: string): Promise<FsEntry[]>
    stat(path: string): Promise<FsStat>
    exists(path: string): Promise<boolean>
  }
  clock: {
    after(ms: number, fn: () => void): Timer
  }
  process: {
    run(argv: readonly string[], init?: ProcessRunInit): Promise<ProcessRunResult>
  }
  ui: {
    toast(text: string): void
    shortPath(path: string): string
  }
  tree: {
    get(): Promise<FileTree>
    patch(fn: (t: FileTree) => Partial<FileTree>): Promise<void>
  }
}
