import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** Hard run cap: the experiment aborts when estimated spend (Sonnet metering + Jev estimate) reaches it. */
export class SpendTracker {
  private micros = 0;
  constructor(readonly capMicros: number) {}
  add(micros: number): void {
    this.micros += micros;
  }
  get spentMicros(): number {
    return this.micros;
  }
  get remainingMicros(): number {
    return Math.max(0, this.capMicros - this.micros);
  }
  get reached(): boolean {
    return this.micros >= this.capMicros;
  }
}

export interface Correction {
  id: string;
  request_he: string;
  context: { loop?: boolean; timeMin?: number; exclude?: string[]; theme?: string; focus?: string; count?: number; night?: boolean };
  defect: string[];
  rules: string[];
}

const THEME_KINDS: Record<string, string[]> = { "food+markets": ["food", "shopping"], food: ["food"], "chosen kinds": ["museum", "landmark"] };

/** One correction case as a fresh AI-build request (no kept stops, so best-of-N applies). */
export function requestForCase(c: Correction, origin: { lat: number; lng: number }) {
  const kinds = THEME_KINDS[c.context.theme ?? c.context.focus ?? ""] ?? [];
  return {
    origin,
    reason: "a new walk",
    params: { timeMinutes: c.context.timeMin ?? 90, ...(c.context.loop ? { endDistanceKm: 0, noRepeat: true } : {}) },
    keep: [],
    pinnedIds: [],
    visitedIds: [],
    preferredCategories: kinds,
    stopCount: c.context.count,
    excludeCategories: c.context.exclude ?? [],
  };
}

export function appendRow(path: string, row: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(row)}\n`);
}
