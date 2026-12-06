import { detectDefects } from "./detectors";
import type { RouteFeatures } from "./features";
import { applyOps, proposeOps, validateOps, type Applied, type Op, type PoolPlace } from "./ops";

export { detectDefects, hasBrokenRule, type Defect, type DefectCode } from "./detectors";
export { routeFeatures, type RouteFeatures, type RouteRequest } from "./features";
export { applyOps, proposeOps, validateOps, type Applied, type Op, type PoolPlace } from "./ops";
export { handScore } from "./scorer";

/** Variant C: the detectors' ops applied to walk A. Null when no detector fires or no valid op results (0 LLM calls). */
export function variantC(a: RouteFeatures, pool: PoolPlace[]): { applied: Applied; ops: Op[] } | null {
  const ctx = { features: a, pool };
  const { ops } = validateOps(proposeOps(detectDefects(a), ctx), ctx);
  if (ops.length === 0) return null;
  return { applied: applyOps(a.stops.map((s) => s.id), ops), ops };
}
