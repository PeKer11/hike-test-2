import type { RouteFeatures, RouteRequest, StopFeature } from "@/lib/aligner/features";

export const stop = (id: string, category = "park", over: Partial<StopFeature> = {}): StopFeature => ({ id, category, asked: false, pinned: false, visited: false, lodging: false, excluded: false, ...over });

export const feat = (stops: StopFeature[], over: Partial<RouteFeatures> = {}, request: RouteRequest = {}): RouteFeatures => ({
  request,
  stops,
  totalMin: 60,
  km: 3,
  repeatedKm: 0,
  endGapM: 0,
  rules: [],
  ...over,
});
