// Where the tree's root comes from and whether moving it opens the pane, for the life of the hooks module.
export type RootChoice = {
  // True while the root follows the session directory.
  followsCwd: boolean
  // The root the tree last moved to; '' before the first move.
  last: string
  // False while the pane stays closed until /filetree opens it.
  docks: boolean
}

export function createRootChoice(): RootChoice {
  return { followsCwd: true, last: '', docks: true }
}
