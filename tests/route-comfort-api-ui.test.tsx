import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetDirections = vi.fn();
const mockOverpass = vi.fn();

vi.mock("@/lib/api/ors-client", () => ({ getDirections: (...a: unknown[]) => mockGetDirections(...a) }));
vi.mock("@/lib/attractions/overpass-client", () => ({ runOverpassQuery: (...a: unknown[]) => mockOverpass(...a) }));

import { POST } from "@/app/api/route-comfort/route";
import { AssistantSettings } from "@/components/assistant/AssistantSettings";
import { WalkPlanResults } from "@/components/route/WalkPlanResults";
import type { WalkPlan } from "@/lib/types";
import { at } from "./helpers/discovery";

function encodeValue(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = "";
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return out + String.fromCharCode(v + 63);
}
function encode(points: Array<{ lat: number; lng: number }>): string {
  let prevLat = 0;
  let prevLng = 0;
  let out = "";
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    out += encodeValue(lat - prevLat) + encodeValue(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

const ROUTE = [at(0, 0), at(500, 0), at(1000, 0)];
const AROUND = [at(0, 0), at(190, 0), at(200, 30), at(400, 30), at(410, 0), at(500, 0), at(1000, 0)];
const alleyElement = {
  type: "way",
  tags: { highway: "service", service: "alley" },
  geometry: [at(200, 0), at(400, 0)].map((c) => ({ lat: c.lat, lon: c.lng })),
};

function request(body: unknown, ip = "7.7.7.7"): Request {
  return new Request("http://localhost/api/route-comfort", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}
const body = { waypoints: ROUTE, geometry: ROUTE, level: "balanced", night: false };

beforeEach(() => {
  cleanup();
  mockGetDirections.mockReset();
  mockOverpass.mockReset();
  delete process.env.ROUTE_COMFORT_OFF;
});

describe("POST /api/route-comfort", () => {
  it("measures, makes one router call, and returns the alternative", async () => {
    mockOverpass.mockResolvedValue([alleyElement]);
    mockGetDirections.mockResolvedValue({ routes: [{ summary: { distance: 1043, duration: 600 }, geometry: encode(AROUND), segments: [], way_points: [] }] });
    const res = await POST(request(body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.candidate.backWayM).toBeLessThan(json.backWayM);
    expect(mockOverpass).toHaveBeenCalledTimes(1);
    expect(mockGetDirections).toHaveBeenCalledTimes(1);
  });

  it('makes no router call for "shortest"', async () => {
    mockOverpass.mockResolvedValue([alleyElement]);
    const res = await POST(request({ ...body, level: "shortest" }));
    expect(res.status).toBe(200);
    expect(mockGetDirections).not.toHaveBeenCalled();
  });

  it("is a 502, and asks the router nothing, when Overpass is down", async () => {
    mockOverpass.mockRejectedValue(new Error("down"));
    expect((await POST(request(body))).status).toBe(502);
    expect(mockGetDirections).not.toHaveBeenCalled();
  });

  it("is a 502 when the router fails", async () => {
    mockOverpass.mockResolvedValue([alleyElement]);
    mockGetDirections.mockRejectedValue(new Error("quota"));
    expect((await POST(request(body))).status).toBe(502);
    expect(mockGetDirections).toHaveBeenCalledTimes(1);
  });

  it("refuses bad input, and does nothing when switched off", async () => {
    expect((await POST(request({ ...body, level: "quiet" }))).status).toBe(400);
    expect((await POST(request({ ...body, waypoints: [at(0, 0)] }))).status).toBe(400);
    expect((await POST(request({ ...body, night: "yes" }))).status).toBe(400);
    process.env.ROUTE_COMFORT_OFF = "1";
    expect((await POST(request(body))).status).toBe(503);
    expect(mockOverpass).not.toHaveBeenCalled();
  });
});

const plan: WalkPlan = {
  orderedAttractions: [{ id: "a", name: "Cafe", coordinates: at(500, 0), category: "food", avgVisitMinutes: 10, tags: {} }],
  segments: [],
  totalDistanceMeters: 1000,
  totalMinutes: 30,
  feasible: true,
  droppedAttractions: [],
};

describe("plan summary line", () => {
  it("shows the skipped alleys and one tap back to the shortest way", () => {
    const onRestore = vi.fn();
    render(<WalkPlanResults plan={plan} error={null} lang="he" comfort={{ alleys: 2, extraMin: 2.4, onRestore }} />);
    expect(screen.getByTestId("comfort-line").textContent).toContain("עקפנו 2 סמטאות (+2 דק׳)");
    fireEvent.click(screen.getByRole("button", { name: "לדרך הקצרה" }));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when there is no comfortable route", () => {
    render(<WalkPlanResults plan={plan} error={null} lang="he" comfort={null} />);
    expect(screen.queryByTestId("comfort-line")).toBeNull();
  });
});

describe("the way itself, in settings", () => {
  it("offers three levels, balanced by default, and a night toggle that is on", () => {
    const onChange = vi.fn();
    render(<AssistantSettings defaults={{}} onChange={onChange} lang="he" />);
    expect(screen.getByRole("button", { name: "מאוזן" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "הכי קצר" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "רחובות ראשיים ומוארים" }));
    expect(onChange).toHaveBeenCalledWith({ streetLevel: "main" });
    const night = screen.getByRole("checkbox", { name: "בלילה להעדיף רחובות מוארים" }) as HTMLInputElement;
    expect(night.checked).toBe(true);
    fireEvent.click(night);
    expect(onChange).toHaveBeenCalledWith({ nightLit: false });
  });

  it("speaks English too", () => {
    render(<AssistantSettings defaults={{ streetLevel: "shortest", nightLit: false }} onChange={vi.fn()} lang="en" />);
    expect(screen.getByRole("button", { name: "Shortest" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("checkbox", { name: "At night, prefer lit streets" }) as HTMLInputElement).checked).toBe(false);
  });
});
