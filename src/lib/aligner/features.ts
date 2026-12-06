import type { Candidate } from "@/lib/assistant/state";
import type { Verdict } from "@/lib/walk/rule-verdict";

/** What the walker asked for, in the few fields the detectors need. */
export interface RouteRequest {
  askedMin?: number;
  loop?: boolean;
  /** An exact stop count the walker gave. */
  count?: number;
  /** "Route to X": a walk from A to B with nothing extra. */
  directTo?: boolean;
  night?: boolean;
  /** The walker's "the way itself" setting; absent = balanced. */
  streetLevel?: "shortest" | "balanced" | "main";
  /** Kinds the walker chose (or a theme such as food); strict = only these. */
  focusKinds?: string[];
  focusStrict?: boolean;
  excludeCategories?: string[];
  excludePlaceIds?: string[];
  /** Benchmark only (never set by the product build): public names of the stops the walker asked for. */
  askedStops?: string[];
  /** Benchmark only: a vague amount ("one or two more") as [min, max]. */
  vagueCount?: [number, number];
  /** Benchmark only: the walk ends at a destination the walker named. */
  destination?: boolean;
}

export interface StopFeature {
  id: string;
  category: string;
  asked: boolean;
  pinned: boolean;
  visited: boolean;
  lodging: boolean;
  excluded: boolean;
  /** Extra minutes this stop adds to the walk (leg in + out - direct), when known. */
  detourMin?: number;
  /** How notable the place is from its OSM tags (osmInterest), 0..1, when known. Never a Google value. */
  interest?: number;
  /** -1 / 0 / +1 from the walker's earlier votes on this place. */
  vote?: -1 | 0 | 1;
  /** Back-way metres on the leg into this stop, when measured. */
  legBackWayM?: number;
  /** Minutes spent at the stop, when known (summary v2). */
  visitMin?: number;
  /** "finish" for the destination the walk ends at (summary v2). */
  role?: "visit" | "finish";
}

/** One candidate walk as plain numbers: no coordinates, no names. Pure data, no network. */
export interface RouteFeatures {
  request: RouteRequest;
  stops: StopFeature[];
  totalMin: number;
  km: number;
  repeatedKm: number;
  endGapM: number;
  backWayM?: number;
  backWayShare?: number;
  /** Metres along ways closed to the public. */
  privateM?: number;
  /** Back-ways were looked for and could not be checked. */
  alleysUnchecked?: boolean;
  /** Rule statuses from the same verdict build_walk used. */
  rules: Array<{ rule: string; status: string }>;
}

export interface BuildInput {
  stops: Candidate[];
  verdict: Pick<Verdict, "totalMin" | "walkKm" | "rules">;
  request: RouteRequest;
  pinnedIds?: string[];
  visitedIds?: string[];
  votes?: Record<string, -1 | 0 | 1>;
  detourMin?: Record<string, number>;
  legBackWayM?: Record<string, number>;
  backWayM?: number;
  /** Minutes at each stop. */
  visitMin?: Record<string, number>;
}

export function routeFeatures(b: BuildInput): RouteFeatures {
  const ruleValue = (id: string) => b.verdict.rules.find((r) => r.rule === id)?.value ?? 0;
  const pinned = new Set(b.pinnedIds ?? []);
  const visited = new Set(b.visitedIds ?? []);
  const exCats = new Set(b.request.excludeCategories ?? []);
  const exIds = new Set(b.request.excludePlaceIds ?? []);
  const km = b.verdict.walkKm;
  return {
    request: b.request,
    stops: b.stops.map((c) => ({
      id: c.id,
      category: c.category,
      asked: c.asked === true,
      pinned: pinned.has(c.id),
      visited: visited.has(c.id),
      lodging: c.lodging === true || c.addressLike === true,
      excluded: exCats.has(c.category) || exIds.has(c.placeId),
      ...(b.detourMin?.[c.id] !== undefined ? { detourMin: b.detourMin[c.id] } : {}),
      ...(b.votes?.[c.id] !== undefined ? { vote: b.votes[c.id] } : {}),
      ...(b.legBackWayM?.[c.id] !== undefined ? { legBackWayM: b.legBackWayM[c.id] } : {}),
      ...(b.visitMin?.[c.id] !== undefined ? { visitMin: b.visitMin[c.id] } : {}),
    })),
    totalMin: b.verdict.totalMin,
    km,
    repeatedKm: ruleValue("no_repeat"),
    endGapM: Math.round(ruleValue("loop") * 1000),
    ...(b.backWayM !== undefined ? { backWayM: b.backWayM, backWayShare: km > 0 ? b.backWayM / (km * 1000) : 0 } : {}),
    rules: b.verdict.rules.map((r) => ({ rule: r.rule, status: r.status })),
  };
}
