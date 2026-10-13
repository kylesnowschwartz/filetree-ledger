import type { FsEntry, FsStat, ProcessRunInit, ProcessRunResult, Timer } from 'claude-code'

import type { Activity, FileTree } from '../types'

// What a slice may do to the world: closures the hook file builds over the engine.
export type Io = {
  fs: {
    list(dir: string): Promise<FsEntry[]>
    stat(path: string): Promise<FsStat>
    exists(path: string): Promise<boolean>
  }
  clock: {
    now(): Promise<number>
    after(ms: number, fn: () => void): Timer
  }
  process: {
    run(argv: readonly string[], init?: ProcessRunInit): Promise<ProcessRunResult>
  }
  ui: {
    toast(text: string): void
    shortPath(path: string): string
  }
  activity: {
    get(): Promise<Activity[]>
    update(fn: (list: Activity[]) => Activity[]): Promise<void>
  }
  session: {
    // The session directory, with forward slashes.
    cwd(): Promise<string>
  }
  tree: {
    get(): Promise<FileTree>
    patch(fn: (t: FileTree) => Partial<FileTree>): Promise<void>
    // Moves the tree to the session directory when it follows it; true when the tree moved.
    followCwd(): Promise<boolean>
  }
}
