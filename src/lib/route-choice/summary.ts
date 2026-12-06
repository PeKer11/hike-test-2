import type { DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";
import { cleanUntrustedText } from "@/lib/llm/sanitize";

/** What the judge sees of one walk. No coordinates, origin, user text or ids; lodging and address stops are "<destination>". */
export interface JudgeSummary {
  label: string;
  stops: Array<{ kind: string; name: string; asked: boolean; pinned: boolean; visitMin?: number; role?: "visit" | "finish" }>;
  totalMin: number;
  km: number;
  endGapM: number;
  repeatedKm: number;
  backWayM?: number;
  alleys?: "not checked";
  verdict: Array<{ rule: string; status: string }>;
  flags: DefectCode[];
  /** v2: facts, not verdicts. */
  timeFitPct?: number;
  stopCount?: number;
  meals?: number;
}

export interface JudgeRequestSummary {
  askedMin?: number;
  loop?: boolean;
  count?: number;
  night?: boolean;
  focusKinds?: string[];
  excludeKinds?: string[];
  /** v2 */
  directTo?: boolean;
  focusStrict?: boolean;
  askedStops?: string[];
  destination?: boolean;
  vagueCount?: [number, number];
}

export interface SummaryOptions {
  /** 1 (default) is the product format, byte-identical to before. 2 adds explicit facts for the benchmark. */
  version?: 1 | 2;
  /** false hides the detectors' flags (the benchmark's "flags off" condition). */
  withFlags?: boolean;
}

export const requestSummary = (f: RouteFeatures, opts: SummaryOptions = {}): JudgeRequestSummary => {
  const r = f.request;
  return {
    askedMin: r.askedMin,
    loop: r.loop,
    count: r.count,
    night: r.night,
    focusKinds: r.focusKinds,
    excludeKinds: r.excludeCategories,
    ...(opts.version === 2
      ? {
          directTo: r.directTo,
          focusStrict: r.focusStrict,
          askedStops: r.askedStops?.map((n) => cleanUntrustedText(n, 60)),
          ...(r.destination ? { destination: true } : {}),
          vagueCount: r.vagueCount,
        }
      : {}),
  };
};

/** `names` are the stops' own names in order (public place names, cleaned; only fed to the judge inside a data fence). */
export function summarize(label: string, f: RouteFeatures, names: string[], flags: DefectCode[], opts: SummaryOptions = {}): JudgeSummary {
  const v2 = opts.version === 2;
  return {
    label,
    stops: f.stops.map((s, i) => ({
      kind: s.category,
      name: s.lodging ? "<destination>" : cleanUntrustedText(names[i] ?? "", 60),
      asked: s.asked,
      pinned: s.pinned,
      ...(v2 ? { ...(s.visitMin !== undefined ? { visitMin: s.visitMin } : {}), role: s.role ?? (s.lodging ? "finish" : "visit") } : {}),
    })),
    totalMin: Math.round(f.totalMin),
    km: Math.round(f.km * 10) / 10,
    endGapM: Math.round(f.endGapM),
    repeatedKm: Math.round(f.repeatedKm * 100) / 100,
    ...(f.backWayM !== undefined ? { backWayM: Math.round(f.backWayM) } : {}),
    ...(f.alleysUnchecked ? { alleys: "not checked" as const } : {}),
    verdict: f.rules,
    flags: opts.withFlags === false ? [] : flags,
    ...(v2
      ? {
          ...(f.request.askedMin ? { timeFitPct: Math.round((f.totalMin / f.request.askedMin) * 100) } : {}),
          stopCount: f.stops.length,
          meals: f.stops.filter((s) => s.category === "food").length,
        }
      : {}),
  };
}

/** Public place names only: letters, digits, spaces and a few marks, so a name cannot carry markup or JSON into a definition. */
const plainName = (name: string): string => cleanUntrustedText(name, 40).replace(/[^\p{L}\p{N} '&.,()-]/gu, "").trim();

/** One plain-English line for a walk (Jev format J1). Needs a v2 summary; names are reduced to plain characters. */
export function summaryLine(s: JudgeSummary, req: JudgeRequestSummary = {}): string {
  const stops = s.stops.length
    ? s.stops.map((x) => `${plainName(x.name) || "stop"} (${x.kind}${x.visitMin !== undefined ? `, ${x.visitMin} min` : ""}${x.role === "finish" ? ", finish" : ""})`).join(", ")
    : "no stops";
  const loop = s.verdict.find((v) => v.rule === "loop");
  const parts = [
    `${s.stops.length} stop${s.stops.length === 1 ? "" : "s"}: ${stops}`,
    req.askedMin ? `${s.totalMin} of ${req.askedMin} min (${s.timeFitPct ?? Math.round((s.totalMin / req.askedMin) * 100)}%)` : `${s.totalMin} min`,
    `${s.km} km`,
    ...(loop ? [loop.status === "met" ? "loop closed" : `loop open (ends ${s.endGapM} m from the start)`] : []),
    `${s.repeatedKm.toFixed(1)} km of street repeated`,
    s.alleys ? "alleys: not checked" : `${s.backWayM ?? 0} m back ways`,
    `flags: ${s.flags.length ? s.flags.join(", ") : "none"}`,
  ];
  return `Walk ${s.label}: ${parts.join("; ")}`;
}
