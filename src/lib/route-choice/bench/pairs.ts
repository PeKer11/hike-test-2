import type { RouteFeatures, RouteRequest, StopFeature } from "@/lib/aligner/features";

import { placeName } from "./places";

/**
 * Synthetic labeled pairs for the judge benchmark. Each non-tie pair is a clean walk (`a`) and the same walk with one
 * defect injected (`b`), built directly as RouteFeatures + public place names. Deterministic: no clock, no randomness.
 * No user ids, coordinates, origin or walker text.
 */
export type Bucket = "H" | "S1" | "S2" | "T" | "Z";
export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R7" | "R8" | "R9" | "R10" | "R12";

export interface Side {
  features: RouteFeatures;
  names: string[];
}

export interface BenchPair {
  id: string;
  bucket: Bucket;
  /** The owner correction this pair is modelled on, e.g. "C03". */
  caseId: string;
  rule: RuleId | "none";
  /** "a" = the clean side is right; "none" = a true tie (T) or identical twins (Z). */
  truth: "a" | "none";
  /** The theme is strict in reality although the request carries no focusStrict (the detector cannot know). */
  strictTheme?: boolean;
  a: Side;
  b: Side;
}

interface Spec {
  kind: string;
  visit?: number;
  asked?: boolean;
  lodging?: boolean;
  role?: "visit" | "finish";
  name?: string;
  legBackWayM?: number;
}
interface WalkSpec {
  stops: Spec[];
  total: number;
  repeatedKm?: number;
  backWayM?: number;
}

const WALK_MIN_PER_KM = 12;

/** Rule statuses as the server verdict would report them for this walk. */
function verdictRules(req: RouteRequest, f: Pick<RouteFeatures, "totalMin" | "repeatedKm" | "endGapM">): RouteFeatures["rules"] {
  const rules: RouteFeatures["rules"] = [];
  if (req.loop) {
    rules.push({ rule: "loop", status: f.endGapM <= 100 ? "met" : "not_met" });
    rules.push({ rule: "no_repeat", status: f.repeatedKm <= 0.05 ? "met" : "not_met" });
  }
  if (req.askedMin) rules.push({ rule: "time", status: f.totalMin > req.askedMin * 1.05 ? "not_met" : f.totalMin < req.askedMin * 0.7 ? "partial" : "met" });
  return rules;
}

/** Names come from the curated list by kind, offset by `seed`, so the same position and kind is the same place on both sides. */
function side(spec: WalkSpec, req: RouteRequest, seed: number): Side {
  const seen: Record<string, number> = {};
  const names: string[] = [];
  const excluded = new Set(req.excludeCategories ?? []);
  const stops: StopFeature[] = spec.stops.map((s, i) => {
    const n = seen[s.kind] ?? 0;
    seen[s.kind] = n + 1;
    names.push(s.name ?? placeName(s.kind, seed + n));
    return {
      id: `p${i + 1}`,
      category: s.kind,
      asked: s.asked === true,
      pinned: false,
      visited: false,
      lodging: s.lodging === true,
      excluded: excluded.has(s.kind),
      ...(s.visit !== undefined ? { visitMin: s.visit } : {}),
      ...(s.role ? { role: s.role } : {}),
      ...(s.legBackWayM !== undefined ? { legBackWayM: s.legBackWayM } : {}),
    };
  });
  const visitSum = spec.stops.reduce((a, s) => a + (s.visit ?? 0), 0);
  const km = Math.round((Math.max(0, spec.total - visitSum) / WALK_MIN_PER_KM) * 10) / 10;
  const base = { totalMin: spec.total, repeatedKm: spec.repeatedKm ?? 0, endGapM: req.loop ? 20 : 0 };
  const features: RouteFeatures = {
    request: req,
    stops,
    totalMin: spec.total,
    km,
    repeatedKm: base.repeatedKm,
    endGapM: base.endGapM,
    ...(spec.backWayM !== undefined ? { backWayM: spec.backWayM, backWayShare: km > 0 ? spec.backWayM / (km * 1000) : 0 } : {}),
    rules: verdictRules(req, base),
  };
  return { features, names };
}

const park = (visit = 15, o: Partial<Spec> = {}): Spec => ({ kind: "park", visit, ...o });
const landmark = (visit = 15, o: Partial<Spec> = {}): Spec => ({ kind: "landmark", visit, ...o });
const museum = (visit = 40, o: Partial<Spec> = {}): Spec => ({ kind: "museum", visit, ...o });
const market = (visit = 30, o: Partial<Spec> = {}): Spec => ({ kind: "shopping", visit, ...o });
const food = (visit = 40, o: Partial<Spec> = {}): Spec => ({ kind: "food", visit, ...o });
const view = (visit = 10, o: Partial<Spec> = {}): Spec => ({ kind: "viewpoint", visit, ...o });
const hotel = (visit: number, role: "visit" | "finish" = "visit"): Spec => ({ kind: "lodging", visit, lodging: true, role });

type Draft = { id: string; bucket: Bucket; caseId: string; rule: RuleId; req: RouteRequest; clean: WalkSpec; bad: WalkSpec; strictTheme?: boolean };

const LOOP: RouteRequest = { askedMin: 90, loop: true };
const T90: RouteRequest = { askedMin: 90 };
const NIGHT: RouteRequest = { askedMin: 90, night: true };

const DRAFTS: Draft[] = [
  // H: a hard rule is broken (the product filters these before the judge; here they are the floor).
  { id: "C01-R1", bucket: "H", caseId: "C01", rule: "R1", req: LOOP, clean: { stops: [landmark(20), park(15)], total: 84 }, bad: { stops: [landmark(20), park(15)], total: 84, repeatedKm: 0.3 } },
  { id: "C10-R1", bucket: "H", caseId: "C10", rule: "R1", req: LOOP, clean: { stops: [park(15), view(10)], total: 82 }, bad: { stops: [park(15), view(10)], total: 82, repeatedKm: 0.6 } },
  { id: "C15-R1", bucket: "H", caseId: "C15", rule: "R1", req: LOOP, clean: { stops: [museum(40), park(15)], total: 88 }, bad: { stops: [museum(40), park(15)], total: 88, repeatedKm: 0.3 } },
  { id: "C16-R1", bucket: "H", caseId: "C16", rule: "R1", req: LOOP, clean: { stops: [landmark(20), market(30)], total: 86 }, bad: { stops: [landmark(20), market(30)], total: 86, repeatedKm: 0.6 } },
  { id: "C19-R1", bucket: "H", caseId: "C19", rule: "R1", req: LOOP, clean: { stops: [park(15), landmark(15), view(10)], total: 88 }, bad: { stops: [park(15), landmark(15), view(10)], total: 88, repeatedKm: 0.3 } },
  { id: "C12-R1", bucket: "H", caseId: "C12", rule: "R1", req: LOOP, clean: { stops: [park(15), market(30)], total: 85 }, bad: { stops: [park(15), market(30)], total: 85, repeatedKm: 0.6 } },
  { id: "C12-R12", bucket: "H", caseId: "C12", rule: "R12", req: { ...LOOP, askedStops: ["Bialik House"] }, clean: { stops: [museum(30, { asked: true, name: "Bialik House" }), park(15)], total: 86 }, bad: { stops: [park(15), landmark(15)], total: 86 } },
  { id: "C13-R2-food", bucket: "H", caseId: "C13", rule: "R2", req: { ...T90, excludeCategories: ["food"] }, clean: { stops: [park(15), landmark(15)], total: 85 }, bad: { stops: [park(15), food(40)], total: 85 } },
  { id: "C13-R2-shopping", bucket: "H", caseId: "C13", rule: "R2", req: { ...T90, excludeCategories: ["shopping"] }, clean: { stops: [landmark(15), view(10)], total: 84 }, bad: { stops: [landmark(15), market(30)], total: 84 } },
  { id: "C14-R3-over60", bucket: "H", caseId: "C14", rule: "R3", req: { askedMin: 60 }, clean: { stops: [park(15), landmark(15)], total: 58 }, bad: { stops: [park(15), landmark(15), view(10)], total: 66 } },
  { id: "C14-R3-over45", bucket: "H", caseId: "C14", rule: "R3", req: { askedMin: 45 }, clean: { stops: [landmark(15)], total: 44 }, bad: { stops: [landmark(15), park(10)], total: 50 } },

  // S1: a soft rule, and a detector sees it.
  { id: "C03-R3-under", bucket: "S1", caseId: "C03", rule: "R3", req: T90, clean: { stops: [park(15), landmark(20)], total: 84 }, bad: { stops: [park(15)], total: 60 } },
  { id: "C05-R10-day", bucket: "S1", caseId: "C05", rule: "R10", req: T90, clean: { stops: [park(15), market(30)], total: 85, backWayM: 0 }, bad: { stops: [park(15), market(30, { legBackWayM: 120 })], total: 85, backWayM: 120 } },
  { id: "C05-R10-night", bucket: "S1", caseId: "C05", rule: "R10", req: NIGHT, clean: { stops: [landmark(15), view(10)], total: 80, backWayM: 0 }, bad: { stops: [landmark(15), view(10, { legBackWayM: 60 })], total: 80, backWayM: 60 } },
  { id: "C06-R5-directTo", bucket: "S1", caseId: "C06", rule: "R5", req: { askedMin: 40, directTo: true, askedStops: ["Carmel Market"] }, clean: { stops: [market(15, { asked: true, name: "Carmel Market" })], total: 38 }, bad: { stops: [park(10), market(15, { asked: true, name: "Carmel Market" })], total: 40 } },
  { id: "C08-R4-count1", bucket: "S1", caseId: "C08", rule: "R4", req: { askedMin: 60, count: 1 }, clean: { stops: [landmark(20)], total: 55 }, bad: { stops: [landmark(20), park(10)], total: 62 } },
  { id: "C08-R4-count2", bucket: "S1", caseId: "C08", rule: "R4", req: { askedMin: 60, count: 2 }, clean: { stops: [park(15), landmark(15)], total: 58 }, bad: { stops: [park(10), landmark(10), view(10)], total: 62 } },
  { id: "C11-R3-under", bucket: "S1", caseId: "C11", rule: "R3", req: { askedMin: 60 }, clean: { stops: [park(15), landmark(15)], total: 57 }, bad: { stops: [park(15)], total: 38 } },
  { id: "C17-R8-adjacent", bucket: "S1", caseId: "C17", rule: "R8", req: { ...T90, focusKinds: ["food", "shopping"] }, clean: { stops: [market(25), food(35), market(20)], total: 90 }, bad: { stops: [market(25), food(35), food(20)], total: 90 } },
  { id: "C17-R7-offpref", bucket: "S1", caseId: "C17", rule: "R7", req: { ...T90, focusKinds: ["food", "shopping"] }, clean: { stops: [food(35), market(25), market(20)], total: 90 }, bad: { stops: [food(35), park(15), landmark(15)], total: 88 } },
  { id: "C20-R7-strict-museum", bucket: "S1", caseId: "C20", rule: "R7", req: { ...T90, focusKinds: ["museum"], focusStrict: true }, clean: { stops: [museum(35), museum(35)], total: 88 }, bad: { stops: [museum(35), park(15)], total: 86 } },
  { id: "C20-R7-strict-park", bucket: "S1", caseId: "C20", rule: "R7", req: { ...T90, focusKinds: ["park"], focusStrict: true }, clean: { stops: [park(20), park(20)], total: 84 }, bad: { stops: [park(20), market(30)], total: 88 } },
  { id: "C21-R7-offpref", bucket: "S1", caseId: "C21", rule: "R7", req: { ...T90, focusKinds: ["landmark", "viewpoint"] }, clean: { stops: [landmark(15), view(10), landmark(15)], total: 82 }, bad: { stops: [landmark(15), food(40), park(15)], total: 90 } },
  { id: "C22-R9-end30", bucket: "S1", caseId: "C22", rule: "R9", req: { ...T90, destination: true }, clean: { stops: [park(15), landmark(15)], total: 80 }, bad: { stops: [park(15), landmark(15), hotel(30)], total: 88 } },
  { id: "C22-R9-end45", bucket: "S1", caseId: "C22", rule: "R9", req: { ...T90, destination: true }, clean: { stops: [landmark(15), view(10)], total: 78 }, bad: { stops: [landmark(15), view(10), hotel(45)], total: 90 } },
  { id: "C23-R10-day", bucket: "S1", caseId: "C23", rule: "R10", req: T90, clean: { stops: [landmark(15), park(15)], total: 82, backWayM: 0 }, bad: { stops: [landmark(15), park(15, { legBackWayM: 250 })], total: 82, backWayM: 250 } },
  { id: "C23-R10-night", bucket: "S1", caseId: "C23", rule: "R10", req: NIGHT, clean: { stops: [park(15), view(10)], total: 78, backWayM: 0 }, bad: { stops: [park(15), view(10, { legBackWayM: 150 })], total: 78, backWayM: 150 } },

  // S2: a soft rule that no detector sees (only the test oracle does).
  { id: "C03-R3-blind68", bucket: "S2", caseId: "C03", rule: "R3", req: T90, clean: { stops: [park(15), landmark(20)], total: 84 }, bad: { stops: [park(15), view(10)], total: 68 } },
  { id: "C03-R3-blind75", bucket: "S2", caseId: "C03", rule: "R3", req: T90, clean: { stops: [landmark(15), park(15)], total: 86 }, bad: { stops: [landmark(15), park(10)], total: 75 } },
  { id: "C08-R4-vague", bucket: "S2", caseId: "C08", rule: "R4", req: { askedMin: 60, vagueCount: [1, 2] }, clean: { stops: [landmark(20)], total: 52 }, bad: { stops: [landmark(15), park(10)], total: 60 } },
  { id: "C09-R5-four", bucket: "S2", caseId: "C09", rule: "R5", req: T90, clean: { stops: [park(10), landmark(15), view(10)], total: 84 }, bad: { stops: [park(10), landmark(15), view(10), market(15)], total: 90 } },
  { id: "C09-R5-five", bucket: "S2", caseId: "C09", rule: "R5", req: T90, clean: { stops: [landmark(15), park(15), view(10)], total: 86 }, bad: { stops: [landmark(10), park(10), view(10), market(15), park(10)], total: 92 } },
  { id: "C11-R3-blind82", bucket: "S2", caseId: "C11", rule: "R3", req: { askedMin: 60 }, clean: { stops: [park(15), landmark(15)], total: 56 }, bad: { stops: [park(15), view(10)], total: 49 } },
  { id: "C11-R5-four", bucket: "S2", caseId: "C11", rule: "R5", req: { askedMin: 60 }, clean: { stops: [park(15), landmark(15)], total: 57 }, bad: { stops: [park(10), landmark(10), view(8), market(12)], total: 60 } },
  { id: "C17-R8-apart", bucket: "S2", caseId: "C17", rule: "R8", req: { ...T90, focusKinds: ["food", "shopping"] }, clean: { stops: [food(35), market(25), market(20)], total: 90 }, bad: { stops: [food(30), market(20), food(30)], total: 90 } },
  { id: "C21-R7-strict-blind", bucket: "S2", caseId: "C21", rule: "R7", req: { ...T90, focusKinds: ["museum"] }, clean: { stops: [museum(25), museum(25), museum(25)], total: 87 }, bad: { stops: [museum(25), museum(25), park(15)], total: 80 }, strictTheme: true },
  { id: "C22-R9-mid", bucket: "S2", caseId: "C22", rule: "R9", req: { ...T90, destination: true }, clean: { stops: [park(15), landmark(15)], total: 80 }, bad: { stops: [park(15), hotel(30), landmark(15)], total: 88 } },
];

/** Ground truth for the injected rule, independent of the detectors: does this walk break `rule`? */
export function breaksRule(f: RouteFeatures, names: string[], rule: RuleId, strictTheme = false): boolean {
  const r = f.request;
  const n = f.stops.length;
  const real = f.stops.filter((s) => !s.lodging);
  switch (rule) {
    case "R1":
      return Boolean(r.loop) && (f.repeatedKm > 0.05 || f.endGapM > 100);
    case "R2":
      return f.stops.some((s) => s.excluded);
    case "R3":
      return r.askedMin !== undefined && (f.totalMin < r.askedMin * 0.85 || f.totalMin > r.askedMin * 1.05);
    case "R4":
      return (r.count !== undefined && n !== r.count) || (r.vagueCount !== undefined && n !== r.vagueCount[0]);
    case "R5":
      return r.directTo
        ? f.stops.some((s, i) => !s.asked && !s.pinned && !s.lodging && i !== n - 1)
        : r.count === undefined && !r.askedStops?.length && real.length > 3;
    case "R7": {
      const focus = r.focusKinds ?? [];
      if (!focus.length) return false;
      const off = f.stops.filter((s) => !focus.includes(s.category) && !s.asked && !s.pinned && !s.lodging).length;
      return r.focusStrict || strictTheme ? off > 0 : n >= 2 && (n - off) / n < 2 / 3;
    }
    case "R8":
      return f.stops.filter((s) => s.category === "food" && !s.asked).length >= 2;
    case "R9":
      return f.stops.some((s) => s.lodging && s.role !== "finish");
    case "R10":
      return f.backWayM !== undefined && f.backWayM > (r.night ? 40 : 80);
    case "R12":
      return (r.askedStops ?? []).some((a) => !names.includes(a));
  }
}

export const ALL_RULES: RuleId[] = ["R1", "R2", "R3", "R4", "R5", "R7", "R8", "R9", "R10", "R12"];

const T_COUNT = 12;
const Z_COUNT = 6;

/** The same stops under other public names, +/-2 min and +/-0.1 km, still inside every rule. */
function tiePartner(s: Side, seed: number): Side {
  const f = s.features;
  const asked = f.request.askedMin;
  const delta = asked !== undefined && f.totalMin + 2 > asked ? -2 : 2;
  const names = s.names.map((nm, i) => (f.stops[i].asked || f.stops[i].lodging ? nm : placeName(f.stops[i].category, seed + 3 + i)));
  const totalMin = f.totalMin + delta;
  const km = Math.round((f.km + (delta > 0 ? 0.1 : -0.1)) * 10) / 10;
  const stops = f.stops.map((x, i) => (i === 0 && x.visitMin !== undefined ? { ...x, visitMin: x.visitMin + delta } : x));
  return { names, features: { ...f, stops, totalMin, km, rules: verdictRules(f.request, { totalMin, repeatedKm: f.repeatedKm, endGapM: f.endGapM }) } };
}

/** All 82 pair-conditions' pairs (the flags on/off condition is applied by the harness): 11 H, 16 S1, 10 S2, 12 T, 6 Z. */
export function buildPairs(): BenchPair[] {
  const drafts: BenchPair[] = DRAFTS.map((d, i) => ({
    id: d.id,
    bucket: d.bucket,
    caseId: d.caseId,
    rule: d.rule,
    truth: "a",
    ...(d.strictTheme ? { strictTheme: true } : {}),
    a: side(d.clean, d.req, i),
    b: side(d.bad, d.req, i),
  }));
  // Clean walks with no asked stop are the base for ties and twins.
  const bases = drafts.filter((p) => !p.a.features.stops.some((s) => s.asked));
  const step = Math.floor(bases.length / (T_COUNT + Z_COUNT));
  const pick = (k: number) => bases[k * step];
  const ties: BenchPair[] = Array.from({ length: T_COUNT }, (_, k) => {
    const base = pick(k);
    return { id: `T${String(k + 1).padStart(2, "0")}-${base.caseId}`, bucket: "T", caseId: base.caseId, rule: "none", truth: "none", a: base.a, b: tiePartner(base.a, k) };
  });
  const twins: BenchPair[] = Array.from({ length: Z_COUNT }, (_, k) => {
    const base = pick(T_COUNT + k);
    return { id: `Z${String(k + 1).padStart(2, "0")}-${base.caseId}`, bucket: "Z", caseId: base.caseId, rule: "none", truth: "none", a: base.a, b: base.a };
  });
  return [...drafts, ...ties, ...twins];
}

/** The committed file format: one JSON object per line, trailing newline. */
export const serializePairs = (pairs: BenchPair[]): string => `${pairs.map((p) => JSON.stringify(p)).join("\n")}\n`;

export const bucketCounts = (pairs: BenchPair[]): Record<Bucket, number> => {
  const out: Record<Bucket, number> = { H: 0, S1: 0, S2: 0, T: 0, Z: 0 };
  for (const p of pairs) out[p.bucket] += 1;
  return out;
};
