/**
 * Was this a walk the walker really finished? Confetti and the "completed" mark are for that only, not for
 * a walk ended by hand after two minutes. At least 5 minutes and 300 m, and then one of: the end of the route
 * with every stop seen, every stop seen, or most (80%) of the planned distance walked.
 */
export function isRealCompletion(w: {
  elapsedMin: number;
  walkedM: number;
  plannedStops: number;
  visitedStops: number;
  atRouteEnd: boolean;
  plannedM: number;
}): boolean {
  if (w.elapsedMin < 5 || w.walkedM < 300) return false;
  const allVisited = w.visitedStops >= w.plannedStops;
  return (w.atRouteEnd && allVisited) || (w.plannedStops > 0 && allVisited) || (w.plannedM > 0 && w.walkedM >= 0.8 * w.plannedM);
}
