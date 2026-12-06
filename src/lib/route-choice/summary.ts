import type { DefectCode } from "@/lib/aligner/detectors";
import type { RouteFeatures } from "@/lib/aligner/features";
import { cleanUntrustedText } from "@/lib/llm/sanitize";

/** What the judge sees of one walk. No coordinates, origin, user text or ids; lodging and address stops are "<destination>". */
export interface JudgeSummary {
  label: string;
  stops: Array<{ kind: string; name: string; asked: boolean; pinned: boolean }>;
  totalMin: number;
  km: number;
  endGapM: number;
  repeatedKm: number;
  backWayM?: number;
  verdict: Array<{ rule: string; status: string }>;
  flags: DefectCode[];
}

export interface JudgeRequestSummary {
  askedMin?: number;
  loop?: boolean;
  count?: number;
  night?: boolean;
  focusKinds?: string[];
  excludeKinds?: string[];
}

export const requestSummary = (f: RouteFeatures): JudgeRequestSummary => ({
  askedMin: f.request.askedMin,
  loop: f.request.loop,
  count: f.request.count,
  night: f.request.night,
  focusKinds: f.request.focusKinds,
  excludeKinds: f.request.excludeCategories,
});

/** `names` are the stops' own names in order (public place names, cleaned; only fed to the judge inside a data fence). */
export function summarize(label: string, f: RouteFeatures, names: string[], flags: DefectCode[]): JudgeSummary {
  return {
    label,
    stops: f.stops.map((s, i) => ({ kind: s.category, name: s.lodging ? "<destination>" : cleanUntrustedText(names[i] ?? "", 60), asked: s.asked, pinned: s.pinned })),
    totalMin: Math.round(f.totalMin),
    km: Math.round(f.km * 10) / 10,
    endGapM: Math.round(f.endGapM),
    repeatedKm: Math.round(f.repeatedKm * 100) / 100,
    ...(f.backWayM !== undefined ? { backWayM: Math.round(f.backWayM) } : {}),
    verdict: f.rules,
    flags,
  };
}
