import { z } from "zod";

import type { Defect, DefectCode } from "./detectors";
import type { RouteFeatures } from "./features";

export const MAX_OPS = 2;

const reason = z.string().max(40);
const OpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("replace_stop"), index: z.number().int().min(0), with: z.object({ candidate_id: z.string().max(40) }).strict(), reason }).strict(),
  z.object({ op: z.literal("remove_stop"), index: z.number().int().min(0), reason }).strict(),
  z.object({ op: z.literal("reorder"), order: z.array(z.number().int().min(0)).max(20), reason }).strict(),
  z.object({ op: z.literal("avoid_segment"), leg: z.number().int().min(0), reason }).strict(),
  z.object({ op: z.literal("set_finish"), index: z.number().int().min(0), reason }).strict(),
  z.object({ op: z.literal("noop"), reason }).strict(),
]);
export type Op = z.infer<typeof OpSchema>;

/** A place the walk could use instead of a stop (already found; ops never add a new search). */
export interface PoolPlace {
  id: string;
  category: string;
  excluded?: boolean;
  vote?: -1 | 0 | 1;
  rating?: number;
  /** Minutes a visit there takes, when known. */
  visitMin?: number;
}

export interface OpContext {
  features: RouteFeatures;
  pool: PoolPlace[];
}

/**
 * Keeps the valid ops, at most MAX_OPS. Rejected: extra keys, unknown candidate ids, a target that is pinned, asked or
 * visited (replace / remove / reorder), indexes out of range. Anything invalid is dropped, never repaired.
 */
export function validateOps(raw: unknown, ctx: OpContext): { ops: Op[]; rejected: string[] } {
  const ops: Op[] = [];
  const rejected: string[] = [];
  const list = Array.isArray(raw) ? raw : [];
  const stops = ctx.features.stops;
  const poolIds = new Set(ctx.pool.map((p) => p.id));
  const protectedAt = (i: number) => stops[i]?.pinned || stops[i]?.asked || stops[i]?.visited;
  for (const item of list) {
    if (ops.length >= MAX_OPS) {
      rejected.push("too_many_ops");
      break;
    }
    const parsed = OpSchema.safeParse(item);
    if (!parsed.success) {
      rejected.push("invalid_op");
      continue;
    }
    const op = parsed.data;
    if (op.op === "noop") continue;
    if ((op.op === "replace_stop" || op.op === "remove_stop" || op.op === "set_finish") && !stops[op.index]) rejected.push("bad_index");
    else if ((op.op === "replace_stop" || op.op === "remove_stop") && protectedAt(op.index)) rejected.push("protected_stop");
    else if (op.op === "replace_stop" && (!poolIds.has(op.with.candidate_id) || stops.some((s) => s.id === op.with.candidate_id))) rejected.push("unknown_candidate");
    else if (op.op === "avoid_segment" && op.leg >= stops.length) rejected.push("bad_index");
    else if (op.op === "reorder" && (op.order.length !== stops.length || new Set(op.order).size !== stops.length || op.order.some((k) => k >= stops.length))) rejected.push("bad_order");
    else if (op.op === "reorder" && stops.some((_, k) => protectedAt(k))) rejected.push("protected_stop");
    else ops.push(op);
  }
  return { ops, rejected };
}

/** The best unused pool place for a slot: allowed, not disliked, no longer a visit than the slot, chosen kinds first, highest rating. */
function bestSpare(f: RouteFeatures, pool: PoolPlace[], opts: { notFood?: boolean; maxVisitMin?: number } = {}): PoolPlace | undefined {
  const used = new Set(f.stops.map((s) => s.id));
  const focus = f.request.focusKinds ?? [];
  const ok = pool.filter((p) => !used.has(p.id) && !p.excluded && p.vote !== -1 && !(f.request.excludeCategories ?? []).includes(p.category) && !(opts.notFood && p.category === "food") && !(opts.maxVisitMin !== undefined && (p.visitMin ?? 0) > opts.maxVisitMin) && (!f.request.focusStrict || !focus.length || focus.includes(p.category)));
  return ok.sort((a, b) => Number(focus.includes(b.category)) - Number(focus.includes(a.category)) || (b.rating ?? 0) - (a.rating ?? 0))[0];
}

const REASON: Record<DefectCode, string> = {
  excluded_category: "excluded_category",
  off_theme: "off_theme",
  off_preference: "off_preference",
  time_overshoot: "time_overshoot",
  time_undershoot: "time_undershoot",
  retrace_on_loop: "retrace_on_loop",
  back_way: "back_way",
  destination_as_visit: "destination_as_visit",
  unasked_stop: "unasked_stop",
  count_mismatch: "count_mismatch",
  meal_doubling: "meal_doubling",
  disliked_place: "disliked_place",
};

/** The deterministic defect -> op map (most severe first, at most MAX_OPS, one op per stop). Validated before use. */
export function proposeOps(defects: Defect[], ctx: OpContext): Op[] {
  const out: Op[] = [];
  const touched = new Set<number>();
  for (const d of [...defects].sort((a, b) => b.severity - a.severity)) {
    if (out.length >= MAX_OPS) break;
    const reason = REASON[d.code];
    const i = d.stopIndex;
    if ((d.code === "excluded_category" || d.code === "off_theme" || d.code === "off_preference" || d.code === "disliked_place" || d.code === "meal_doubling") && i !== undefined && !touched.has(i)) {
      const spare = bestSpare(ctx.features, ctx.pool, { notFood: d.code === "meal_doubling", maxVisitMin: ctx.features.stops[i].visitMin });
      if (spare) {
        out.push({ op: "replace_stop", index: i, with: { candidate_id: spare.id }, reason });
        touched.add(i);
      }
    } else if ((d.code === "time_overshoot" || d.code === "count_mismatch" || d.code === "unasked_stop") && i !== undefined && !touched.has(i)) {
      out.push({ op: "remove_stop", index: i, reason });
      touched.add(i);
    } else if (d.code === "retrace_on_loop" && ctx.features.stops.length > 1) {
      out.push({ op: "reorder", order: ctx.features.stops.map((_, k) => ctx.features.stops.length - 1 - k), reason });
    } else if (d.code === "back_way" && d.leg !== undefined) {
      out.push({ op: "avoid_segment", leg: d.leg, reason });
    } else if (d.code === "destination_as_visit" && i !== undefined) {
      out.push({ op: "set_finish", index: i, reason });
    }
  }
  return out;
}

export interface Applied {
  stopIds: string[];
  /** The stop that is the finish (visit 0), when set_finish was applied. */
  finishId?: string;
  /** Legs (into stop index) the router should steer around. */
  avoidLegs: number[];
}

/** Applies validated ops to the ordered stop ids. Pure; the caller re-routes and re-judges the result. */
export function applyOps(stopIds: string[], ops: Op[]): Applied {
  let ids = [...stopIds];
  const res: Applied = { stopIds: ids, avoidLegs: [] };
  const replaced = new Map<number, string>();
  const removed = new Set<number>();
  for (const op of ops) {
    if (op.op === "replace_stop") replaced.set(op.index, op.with.candidate_id);
    else if (op.op === "remove_stop") removed.add(op.index);
    else if (op.op === "avoid_segment") res.avoidLegs.push(op.leg);
    else if (op.op === "set_finish") res.finishId = stopIds[op.index];
  }
  ids = ids.map((id, i) => replaced.get(i) ?? id);
  const reorder = ops.find((o): o is Extract<Op, { op: "reorder" }> => o.op === "reorder");
  if (reorder) ids = reorder.order.map((i) => ids[i]);
  const gone = new Set([...removed].map((i) => stopIds[i]));
  res.stopIds = ids.filter((id) => !gone.has(id));
  return res;
}
