/** The one stop row that is "picked" (its place is shown on the map). A second tap on the same row unpicks it. */
export function togglePick(current: string | null, tapped: string): string | null {
  return current === tapped ? null : tapped;
}

/** Removing the picked stop clears the pick; removing any other stop leaves it. */
export function dropPickIfRemoved(current: string | null, removed: string): string | null {
  return current === removed ? null : current;
}
