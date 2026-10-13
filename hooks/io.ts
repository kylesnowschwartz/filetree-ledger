import type { FsEntry, FsStat, ProcessRunInit, ProcessRunResult, Timer, UiCopyArgs, UiCopyResult } from 'claude-code'

import type { Activity, FileTree, Theme } from '../types'

// What a slice may do to the world: closures the hook file builds over the engine.
export type Io = {
  fs: {
    list(dir: string): Promise<FsEntry[]>
    stat(path: string): Promise<FsStat>
    read(path: string): Promise<string>
    exists(path: string): Promise<boolean>
  }
  clock: {
    now(): Promise<number>
    after(ms: number, fn: () => void): Timer
    every(ms: number, fn: () => void): Timer
  }
  process: {
    run(argv: readonly string[], init?: ProcessRunInit): Promise<ProcessRunResult>
  }
  ui: {
    toast(text: string): void
    copy(args: UiCopyArgs): Promise<UiCopyResult>
    // Draws the pane again.
    redraw(): void
    shortPath(path: string): string
  }
  activity: {
    get(): Promise<Activity[]>
    update(fn: (list: Activity[]) => Activity[]): Promise<void>
  }
  session: {
    // The session directory, with forward slashes.
    cwd(): Promise<string>
    id(): Promise<string>
  }
  // One closure per variable: the engine takes an environment variable name only as a literal.
  env: {
    tmpDir(): Promise<string | undefined> // TMPDIR
    home(): Promise<string | undefined> // HOME
  }
  os(): Promise<'linux' | 'darwin' | 'win32'>
  theme: {
    set(theme: Theme): Promise<void>
  }
  tree: {
    get(): Promise<FileTree>
    patch(fn: (t: FileTree) => Partial<FileTree>): Promise<void>
    // Moves the tree to the session directory when it follows it; true when the tree moved.
    followCwd(): Promise<boolean>
  }
}
