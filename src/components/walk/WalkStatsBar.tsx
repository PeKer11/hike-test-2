import { paceBarTone, type PaceTone } from "@/lib/walk/walk-stats";
import { convertKm, distanceUnitLabel, speedUnitLabel } from "@/lib/utils/geo";
import { useUnits } from "@/lib/utils/use-units";
import { walkCopy } from "@/lib/walk/walk-copy";
import { etaClock } from "@/components/walk/WalkTurnDeck";
import { locateCopy } from "@/lib/geo/locate-copy";
import type { SpeedState } from "@/lib/walk/speed-estimator";

export interface WalkStatsData {
  /** Measured speed; null until known. */
  kmh: number | null;
  speedState: SpeedState;
  plannedPaceMinPerKm: number;
  timeToFinishMin: number | null;
  elapsedMin: number;
  /** True when elapsed + remaining overshoots the time the walker allowed. */
  overBudget: boolean;
  distanceToFinishKm: number | null;
  walkedM: number;
  remainingM: number;
  /** The minutes the walker allowed in total, when known (for the "over plan" line). */
  allowedMin?: number;
  /** Really at the end of the route: close, on a good fix, for a few seconds (`RouteEndDetector`). */
  atRouteEnd?: boolean;
  /** Location accuracy is low (median over 30 s above 50 m, or network-only): a chip, and the speed is approximate. */
  lowAccuracy?: boolean;
  /** The speed comes from positions, not the device: shown with an ≈. */
  speedApprox?: boolean;
}

const TONE_DOT: Record<PaceTone, string> = {
  good: "bg-forest",
  warn: "bg-warn",
  bad: "bg-terra",
};

/** A stop is not "too slow": grey, never the red of the pace tone. */
const STOPPED_DOT = "bg-charcoal/30";

function Stat({
  label,
  value,
  unit,
  dot,
  tone,
}: {
  label: string;
  value: string;
  unit?: string;
  /** A coloured dot before the number (pace). */
  dot?: string;
  tone?: string;
}) {
  return (
    <div className="min-w-0 flex-1 px-2 text-center">
      <p className={`flex items-center justify-center gap-1.5 text-[28px] font-light leading-[30px] tabular-nums ${tone ?? "text-tk-ink"}`}>
        {dot ? <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} /> : null}
        <span dir="ltr">
          {value}
          {unit ? <span className="ms-1 text-[13px] font-medium text-charcoal/60">{unit}</span> : null}
        </span>
      </p>
      <p className="truncate text-[13px] font-medium leading-[18px] text-charcoal/60 md:overflow-visible md:whitespace-normal">{label}</p>
    </div>
  );
}

/**
 * The three live numbers (distance left, time left, speed), one progress bar (walked of the whole walk),
 * and a single line only when the walk is running over its time.
 */
export function WalkStatsBar({ stats, lang = "en", journey = true }: { stats: WalkStatsData; lang?: "he" | "en"; /** Round 59: the opened sheet lists the stops instead of the progress line. */ journey?: boolean }) {
  const t = lang === "he" ? walkCopy.statsHe : walkCopy.stats;
  const units = useUnits();
  const sheet = walkCopy.hud.sheet[lang];
  const tone = paceBarTone(stats.kmh, stats.plannedPaceMinPerKm);
  const approx = stats.lowAccuracy || stats.speedApprox ? "≈" : "";
  const paceValue =
    stats.speedState === "paused" ? t.paused : stats.kmh === null ? t.unknown : approx + convertKm(stats.kmh, units).toFixed(1);
  const showPaceUnit = stats.speedState === "moving" && stats.kmh !== null;
  const totalM = stats.walkedM + stats.remainingM;
  const pct = totalM > 0 ? Math.round(Math.min(1, Math.max(0, stats.walkedM / totalM)) * 100) : 0;
  const overBy = stats.overBudget && stats.timeToFinishMin !== null ? Math.max(1, Math.round(stats.elapsedMin + stats.timeToFinishMin - plannedTotalMin(stats))) : null;

  const arrival = stats.timeToFinishMin === null ? null : etaClock(stats.timeToFinishMin);
  const unitKm = units === "miles" ? distanceUnitLabel(lang, units) : t.distanceUnit;
  const item = (label: string, value: string, unit?: string, tone?: string) => (
    <div>
      <span className="r58-quiet">{label}</span>
      <strong className={tone}><bdi dir="ltr">{value}</bdi>{unit ? <span className="unit">{unit}</span> : null}</strong>
    </div>
  );
  return (
    <div data-testid="walk-stats" className="r58-livestats">
      {stats.lowAccuracy ? (
        <p className="mx-auto w-fit rounded-full bg-warn/15 px-3 py-0.5 text-center text-[15px] font-medium text-tk-ink">
          {locateCopy[lang].lowAccuracy}
        </p>
      ) : null}
      <div className="r58-stats">
        {item(t.distanceToFinish, stats.distanceToFinishKm === null ? t.unknown : convertKm(stats.distanceToFinishKm, units).toFixed(1), stats.distanceToFinishKm === null ? undefined : unitKm)}
        {item(t.timeToFinish, stats.timeToFinishMin === null ? t.unknown : String(Math.max(0, Math.round(stats.timeToFinishMin))), stats.timeToFinishMin === null ? undefined : t.timeUnit, stats.overBudget ? "r58-over" : undefined)}
        {item(sheet.arrive, arrival ?? t.unknown)}
      </div>
      {journey ? (
        <div className="r58-journey" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ ["--progress" as string]: `${pct}%` }}>
          <i />
          <span />
          <span />
          <span />
        </div>
      ) : null}
      {/* No reading yet and not paused: the line would only say "—", so it waits for a number. */}
      {stats.speedState !== "paused" && stats.kmh === null ? null : <p className="r58-pacemeta" data-testid="walk-pace">
        <span aria-hidden className={`r58-dot ${stats.speedState === "paused" ? "paused" : tone}`} />
        <bdi>{t.pace}: {paceValue}{showPaceUnit ? ` ${units === "miles" ? speedUnitLabel(lang, units) : t.paceUnit}` : ""}</bdi>
      </p>}
      {overBy !== null ? <p className="text-center text-[15px] font-medium text-terra">{sheet.overBudget(overBy)}</p> : null}
    </div>
  );
}

/** The time the walker allowed is not carried on the stats; the overshoot is what overBudget already means. */
function plannedTotalMin(stats: WalkStatsData): number {
  return stats.allowedMin ?? stats.elapsedMin + (stats.timeToFinishMin ?? 0) - 1;
}
