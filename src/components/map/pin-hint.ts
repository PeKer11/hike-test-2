/** The line a stop's info window shows about pinning, in the walker's language. */
export function pinHint(lang: string, pinned: boolean): string {
  if (lang === "he") {
    return pinned
      ? "נעוץ — יישאר כשהמסלול ייבנה מחדש. הקישו שוב לביטול."
      : "הקישו כדי לנעוץ — העצירה תישאר גם כשהמסלול ייבנה מחדש.";
  }
  return pinned
    ? "Pinned — kept when the walk is rebuilt. Tap again to unpin."
    : "Tap to pin — keeps this stop when the walk is rebuilt.";
}

/** The popup button that takes a stop off the walk. */
export function removeStopLabel(lang: string): string {
  return lang === "he" ? "הסרה מהמסלול" : "Remove from walk";
}

/** A stop can be removed unless it is the finish or already visited. */
export function canRemoveStop(stop: { id: string; destination?: boolean }, visitedIds: string[] = [], finishStopId?: string): boolean {
  return stop.destination !== true && stop.id !== finishStopId && !visitedIds.includes(stop.id);
}
