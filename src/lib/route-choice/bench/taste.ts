import type { RouteFeatures } from "@/lib/aligner/features";

import type { Side } from "./pairs";

/**
 * Synthetic pairs for the owner's taste labels: both walks keep every rule, and they differ only on what is a matter of
 * taste. Deterministic: no clock, no randomness. Public place names, no user data.
 */
export type Axis = "time" | "count" | "mix" | "distance" | "visits" | "known" | "end";
export interface TastePair {
  id: string;
  axes: Axis[];
  a: Side;
  b: Side;
}

const KINDS = ["park", "landmark", "museum", "viewpoint", "shopping"] as const;
type Kind = (typeof KINDS)[number];

const FAMOUS: Record<Kind, string[]> = {
  park: ["Yarkon Park", "Charles Clore Park", "Independence Park"],
  landmark: ["Jaffa Clock Tower", "Dizengoff Circle", "Habima Square"],
  museum: ["Tel Aviv Museum of Art", "Eretz Israel Museum", "ANU Museum"],
  viewpoint: ["Azrieli Observatory", "Jaffa Hill Lookout", "Herbert Samuel Promenade"],
  shopping: ["Carmel Market", "Jaffa Flea Market", "Sarona Market"],
};
const LESSER: Record<Kind, string[]> = {
  park: ["Dubnov Garden", "Meir Park", "Sheinkin Garden"],
  landmark: ["Pagoda House", "Bialik Square", "Founders Monument"],
  museum: ["Bialik House", "Rubin Museum", "Gutman Museum"],
  viewpoint: ["Wishing Bridge", "Givat Aliyah Lookout", "Reading Lighthouse Point"],
  shopping: ["Nachalat Binyamin", "Levinsky Market", "Tikva Market"],
};

interface Walk {
  stops: Array<{ kind: Kind; visit: number }>;
  total: number;
  endGapM: number;
  lesser: boolean;
}
interface Seed {
  asked: number;
  kinds: [Kind, Kind, Kind];
  /** A normal visit, minutes. */
  v: number;
}

const stops = (visit: number, ...kinds: Kind[]) => kinds.map((kind) => ({ kind, visit }));

/** Each axis changes the two walks of a pair. The order here is the order they are applied in. */
const AXES: Record<Axis, (a: Walk, b: Walk, s: Seed, i: number) => void> = {
  count: (a, b, { v, kinds: [k1, k2, k3] }, i) => {
    a.stops = i % 2 ? stops(v, k1, k2) : stops(2 * v, k1);
    b.stops = stops(v, k1, k2, k3);
  },
  visits: (a, b, { v, kinds: [k1, k2, k3] }) => {
    a.stops = stops(3 * v, k1);
    b.stops = stops(v, k1, k2, k3);
  },
  mix: (a, b, { v, kinds: [k1, , k3] }) => {
    a.stops = stops(v, k1, k1);
    b.stops = stops(v, k1, k3);
  },
  // The same time with shorter visits is more walking.
  distance: (_a, b) => {
    b.stops = b.stops.map((x) => ({ ...x, visit: Math.round(x.visit / 3) }));
  },
  time: (a, b, { asked }) => {
    a.total = Math.ceil(asked * 0.85);
    b.total = asked;
  },
  known: (_a, b) => {
    b.lesser = true;
  },
  end: (_a, b) => {
    b.endGapM = 400;
  },
};
const ORDER = Object.keys(AXES) as Axis[];

const SINGLES: Axis[][] = ORDER.map((x) => [x]);
const DOUBLES: Axis[][] = [
  ["count", "time"], ["count", "known"], ["count", "end"], ["mix", "time"],
  ["mix", "known"], ["mix", "end"], ["mix", "distance"], ["distance", "known"],
  ["distance", "end"], ["time", "known"], ["time", "end"], ["known", "end"],
  ["visits", "known"], ["visits", "time"], ["visits", "end"], ["count", "distance"],
];

function side(w: Walk, asked: number, i: number): Side {
  const seen: Partial<Record<Kind, number>> = {};
  const names = w.stops.map(({ kind }) => {
    const n = seen[kind] ?? 0;
    seen[kind] = n + 1;
    const list = (w.lesser ? LESSER : FAMOUS)[kind];
    return list[(i + n) % list.length];
  });
  const visiting = w.stops.reduce((sum, x) => sum + x.visit, 0);
  const features: RouteFeatures = {
    request: { askedMin: asked },
    stops: w.stops.map((x, k) => ({ id: `p${k + 1}`, category: x.kind, asked: false, pinned: false, visited: false, lodging: false, excluded: false, visitMin: x.visit })),
    totalMin: w.total,
    km: Math.round(((w.total - visiting) / 12) * 10) / 10,
    repeatedKm: 0,
    endGapM: w.endGapM,
    rules: [{ rule: "time", status: "met" }],
  };
  return { features, names };
}

/** 72 pairs (8 per single axis, 16 on two axes), so at least 60 labels remain after "same" answers. */
export function buildTastePairs(): TastePair[] {
  const plan: Array<{ axes: Axis[]; i: number }> = [];
  for (let i = 0; i < 8; i += 1) for (const axes of SINGLES) plan.push({ axes, i });
  DOUBLES.forEach((axes, k) => plan.push({ axes, i: 8 + (k % 7) }));
  return plan.map(({ axes, i }, n) => {
    const asked = [60, 90, 120][i % 3];
    const kind = (k: number) => KINDS[(i + k) % KINDS.length];
    const seed: Seed = { asked, kinds: [kind(0), kind(1), kind(2)], v: Math.round(asked * 0.15) };
    const base = (): Walk => ({ stops: stops(seed.v, seed.kinds[0], seed.kinds[1]), total: Math.round(asked * 0.95), endGapM: 0, lesser: false });
    const a = base();
    const b = base();
    // In AXES order: "distance" shortens whatever stops an earlier axis gave b.
    for (const axis of ORDER.filter((x) => axes.includes(x))) AXES[axis](a, b, seed, i);
    return { id: `TS${String(n + 1).padStart(2, "0")}`, axes, a: side(a, asked, i), b: side(b, asked, i) };
  });
}

/** The committed file format: one JSON object per line, trailing newline. */
export const serializeTastePairs = (pairs: TastePair[]): string => `${pairs.map((p) => JSON.stringify(p)).join("\n")}\n`;
