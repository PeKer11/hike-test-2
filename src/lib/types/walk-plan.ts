import type { Coordinates } from "./waypoint";

export type AttractionCategory =
  | "landmark"
  | "museum"
  | "park"
  | "food"
  | "viewpoint"
  | "religious"
  | "shopping"
  | "entertainment"
  | "nature"
  | "other";

export interface Attraction {
  id: string;
  name: string;
  coordinates: Coordinates;
  category: AttractionCategory;
  avgVisitMinutes: number;
  /** The walker's own pace (min/km) for the leg that arrives at this stop; absent = the walk's pace. */
  legPaceMinPerKm?: number;
  tags: Record<string, string>;
  distanceFromOriginMeters?: number;
  score?: number;
  // Set by the ranker when this stop was included DESPITE not matching the
  // walker's preferences, to learn something new about them. Post-walk feedback
  // on such a stop is a real new signal, not a confirmation of what we assumed.
  isExplorationPick?: boolean;
}

export interface WalkPlanRequest {
  origin: Coordinates;
  availableMinutes: number;
  walkingPaceMinPerKm: number;
  radiusMeters: number;
  preferredCategories?: AttractionCategory[];
  explicitAttractions?: Attraction[];
  /** Visit `explicitAttractions` in exactly the given order; the planner does not reorder them. */
  fixedOrder?: boolean;
  /** The walk ends back at the origin, so the way home counts in order and budget. */
  returnToStart?: boolean;
  /** The way home may not reuse the way out: it will be longer than the shortest way back. */
  noRepeat?: boolean;
  /** Where a `returnToStart` walk closes. Defaults to the origin; mid-walk the origin is the walker's position, so this is the real start. */
  returnTo?: { lat: number; lng: number };
  // Attractions the user pinned as "must keep". Never dropped by the planner,
  // even when they push the plan over the time budget (`feasible` goes false instead).
  pinnedAttractionIds?: string[];
  /**
   * How far from the start the walk is allowed to *finish*, straight-line —
   * "don't strand me from my car/hotel". Distinct from `radiusMeters`, which
   * only bounds where candidate attractions are looked for: a walk built
   * entirely from POIs within 2 km of the origin can still end 2 km away on
   * the far side of it. Undefined means no constraint, which is the behaviour
   * every caller had before this existed.
   */
  maxEndDistanceFromOriginMeters?: number;
  /**
   * Where `maxEndDistanceFromOriginMeters` is measured from. Defaults to
   * `origin`, which is the same thing for a walk planned from a standing start.
   *
   * A mid-walk rebuild is where they come apart: it re-plans from wherever the
   * walker is now, so `origin` moves with them — and the constraint means "near
   * my car", which does not. Without this, walking two kilometres and hitting a
   * pace-triggered rebuild would quietly re-anchor "finish within 500 m of the
   * start" to a point 2 km from the start.
   */
  endAnchor?: Coordinates;
}

export interface WalkSegment {
  from: Attraction | { name: "origin"; coordinates: Coordinates };
  to: Attraction;
  distanceMeters: number;
  walkingMinutes: number;
}

export interface WalkPlan {
  orderedAttractions: Attraction[];
  segments: WalkSegment[];
  totalDistanceMeters: number;
  totalMinutes: number;
  feasible: boolean;
  droppedAttractions: Attraction[];
  geometry?: Coordinates[];
  warnings?: string[];
}
