import { beforeEach, describe, expect, it, vi } from "vitest";

const getMatrix = vi.fn();
vi.mock("@/lib/api/ors-client", () => ({ getMatrix: (...a: unknown[]) => getMatrix(...a) }));

import { buildWalkPlan } from "@/lib/optimization/tsp-planner";
import type { Attraction } from "@/lib/types";

const stop: Attraction = { id: "a", name: "A", coordinates: { lat: 32.001, lng: 34 }, category: "museum", avgVisitMinutes: 5, tags: {} };
const origin = { lat: 32, lng: 34 };
const returnTo = { lat: 32, lng: 34.001 };
const request = { origin, availableMinutes: 37, walkingPaceMinPerKm: 15, radiusMeters: 2000, explicitAttractions: [stop], returnToStart: true, returnTo };

beforeEach(() => {
  getMatrix.mockReset();
  // By street, everything is 1 km apart, far more than as the crow flies.
  getMatrix.mockImplementation(async ({ locations }: { locations: unknown[] }) => ({ distances: locations.map((_, i) => locations.map((__, j) => (i === j ? 0 : 1000))) }));
});

describe("a loop that closes somewhere else than it starts", () => {
  it("asks the distance table for the way home too, and budgets the street distance", async () => {
    const plan = await buildWalkPlan(request, [stop]);
    expect(getMatrix.mock.calls[0][0].locations).toHaveLength(3);
    expect(plan.orderedAttractions).toHaveLength(1);
    expect(plan.totalMinutes).toBeCloseTo(35, 5);
    expect(plan.totalDistanceMeters).toBe(2000);
  });

  it("without street twice, keeps room for a longer way home when deciding what fits, but does not charge it", async () => {
    const tight = await buildWalkPlan({ ...request, noRepeat: true }, [stop]);
    expect(tight.orderedAttractions).toHaveLength(0);
    const roomy = await buildWalkPlan({ ...request, noRepeat: true, availableMinutes: 40 }, [stop]);
    expect(roomy.orderedAttractions).toHaveLength(1);
    expect(roomy.totalMinutes).toBeCloseTo(35, 5);
  });
});
