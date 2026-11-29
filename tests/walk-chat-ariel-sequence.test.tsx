/**
 * The exact sequence Ariel hit on his phone (docs/MEMORY-RECSYS-REDESIGN-PLAN-2026-11-29.md, P0).
 * The real WalkPlannerApp walks a real SimulatedWalkTracker; `fetch` is the only fake. /api/walk-plan echoes the
 * stops it is asked to keep, and says the walk closes the loop when it is asked to end at the start.
 *
 * Step 1 is the walk itself (two stops, A and B). Steps 2-4 (loop, the same places, no garden) are on since P4: the
 * device reads the walker's words, so a model that misreads them cannot lose them. Step 5 (a stated budget is a hard
 * limit) is enforced on the device since P3.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Attraction, Coordinates, WalkPlan, WalkSegment } from "@/lib/types";
import { DEFAULT_WALK_SETTINGS } from "@/lib/types/walk-settings";

function raiseSheet() {
  if (screen.getByTestId("walk-hud").getAttribute("data-sheet") === "peek") fireEvent.click(screen.getByRole("button", { name: /^(Expand or collapse|הרחבה או כיווץ)$/ }));
}

vi.mock("@/components/map", () => ({ DynamicMap: () => <div data-testid="map" /> }));
let signedIn = false;
vi.mock("@/lib/hooks/useIsSignedIn", () => ({ useIsSignedIn: () => signedIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
let solChat: { onBuild: (build: Record<string, unknown>) => unknown } | null = null;
vi.mock("@/components/assistant/AssistantChat", () => ({
  AssistantChat: (props: { onBuild: (build: Record<string, unknown>) => unknown }) => {
    solChat = props;
    return null;
  },
}));

const { WalkPlannerApp } = await import("@/components/planner/WalkPlannerApp");

const ORIGIN: Coordinates = { lat: 32.08, lng: 34.78 };
const ROUTE: Coordinates[] = [ORIGIN, { lat: 32.116, lng: 34.78 }];
/** A clean loop from where the walker stands: on along their street, and home along another one. */
const roundFrom = (here: Coordinates): Coordinates[] => [here, { lat: 32.116, lng: 34.78 }, { lat: 32.116, lng: 34.783 }, { lat: 32.08, lng: 34.783 }, ORIGIN];
/** What the router really did on his phone: out and back on one street. */
const OUT_AND_BACK: Coordinates[] = [ORIGIN, { lat: 32.116, lng: 34.78 }, ORIGIN];
let loopLine: Coordinates[] | null;
/** Scripted answers for the next rebuilds: the walk's length, how many of the asked stops stay, and what is filled in. */
let scripted: Array<{ minutes: number; keep: number; fill?: Attraction[] }>;
let assistantCalls: number;
/** Rebuild requests after this many never get an answer. */
let hangAfter: number;
/**
 * A planner that really works to the minutes asked: it keeps stops while they and the way home it expects fit, and the
 * answer then carries the longer way home the router really takes.
 */
let honest: { cost: Record<string, number>; home: number; extraHome: number } | null;
const stop = (id: string, name: string, lat: number, category: Attraction["category"] = "museum"): Attraction => ({
  id,
  name,
  coordinates: { lat, lng: 34.78 },
  category,
  avgVisitMinutes: 5,
  tags: {},
});
const A = stop("a1", "City Museum", 32.09);
const B = stop("a2", "Old Cathedral", 32.11);
const segmentTo = (to: Attraction): WalkSegment => ({ from: { name: "origin", coordinates: ORIGIN }, to, distanceMeters: 900, walkingMinutes: 13 });
const planOf = (stops: Attraction[], over: Partial<WalkPlan> = {}): WalkPlan => ({
  orderedAttractions: stops,
  segments: stops.map(segmentTo),
  totalDistanceMeters: 2000,
  totalMinutes: 40,
  feasible: true,
  droppedAttractions: [],
  geometry: ROUTE,
  ...over,
});

type Body = Record<string, unknown>;
let walkPlanCalls: Body[];
let assistantAnswer: { reply: string; proposal?: unknown };
/** Minutes the next rebuild / dry run answers with (the first build is always 40). */
let rebuildMinutes: number;
let settingsStore: Record<string, string>;

async function flush() {
  await act(async () => {});
}
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
}

async function startSimulatedWalk() {
  render(<WalkPlannerApp />);
  await flush();
  fireEvent.change(screen.getByPlaceholderText("Latitude"), { target: { value: String(ORIGIN.lat) } });
  fireEvent.change(screen.getByPlaceholderText("Longitude"), { target: { value: String(ORIGIN.lng) } });
  fireEvent.click(screen.getByRole("button", { name: "Build walking route" }));
  await flush();
  fireEvent.click(screen.getByLabelText(/Simulate this walk|הדמיית הליכה/));
  fireEvent.click(screen.getByRole("button", { name: "Start Walk" }));
  await flush();
  raiseSheet();
  signedIn = true;
  await advance(2_000);
}

async function say(text: string) {
  const ask = screen.queryByRole("button", { name: "Ask" });
  if (ask) fireEvent.click(ask);
  const box = within(screen.getByTestId("walk-chat")).getByRole("textbox");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest("form")!);
  await flush();
  await advance(500);
}

const chatBox = () => within(screen.getByTestId("walk-chat"));

beforeEach(() => {
  vi.useFakeTimers();
  // A walk's chat is kept per walk start for a reload (R6-3); walks here start at the same fake instant.
  sessionStorage.clear();
  signedIn = false;
  walkPlanCalls = [];
  assistantAnswer = { reply: "ok" };
  rebuildMinutes = 40;
  loopLine = null;
  scripted = [];
  assistantCalls = 0;
  honest = null;
  solChat = null;
  hangAfter = Number.POSITIVE_INFINITY;
  settingsStore = { "walk-settings": JSON.stringify({ ...DEFAULT_WALK_SETTINGS, deviationMode: "ask" }) };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => settingsStore[key] ?? null,
      setItem: (key: string, value: string) => void (settingsStore[key] = value),
      removeItem: (key: string) => void delete settingsStore[key],
      clear: () => void (settingsStore = {}),
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (typeof url === "string" && url.startsWith("/api/walk-plan")) {
        const body = JSON.parse(String(init?.body)) as Body;
        walkPlanCalls.push(body);
        if (walkPlanCalls.length > hangAfter) await new Promise(() => undefined);
        const kept = body.explicitAttractions as Attraction[] | undefined;
        if (walkPlanCalls.length === 1 || (!kept?.length && scripted.length === 0)) return { ok: true, json: async () => planOf([A, B]) };
        const loop = body.maxEndDistanceFromOriginMeters === 0;
        if (honest && walkPlanCalls.length > 1) {
          const model = honest;
          const pinned = (body.pinnedAttractionIds as string[] | undefined) ?? [];
          let used = 0;
          const stops = (kept ?? []).filter((a) => {
            const cost = model.cost[a.id] ?? 99;
            const fits = pinned.includes(a.id) || used + cost + model.home <= (body.availableMinutes as number);
            if (fits) used += cost;
            return fits;
          });
          const total = stops.length ? used + model.home + model.extraHome : 0;
          return { ok: true, json: async () => planOf(stops, { totalMinutes: total, totalDistanceMeters: total * 60, geometry: loop ? (loopLine ?? roundFrom({ lat: body.lat as number, lng: body.lng as number })) : ROUTE }) };
        }
        const next = scripted.shift();
        if (next) {
          const stops = [...(kept ?? []).slice(0, next.keep), ...(body.fillRemainingTime === true ? (next.fill ?? []) : [])];
          return { ok: true, json: async () => planOf(stops, { totalMinutes: next.minutes, totalDistanceMeters: next.minutes * 60, geometry: loop ? (loopLine ?? roundFrom({ lat: body.lat as number, lng: body.lng as number })) : ROUTE }) };
        }
        return {
          ok: true,
          json: async () => ({
            ...planOf(kept!, { totalMinutes: rebuildMinutes, totalDistanceMeters: rebuildMinutes * 35 }),
            ...(loop ? { geometry: loopLine ?? roundFrom({ lat: body.lat as number, lng: body.lng as number }), routeQuality: { endGapM: 0, closesLoop: true, repeatedKm: 0, forbiddenKm: 0 } } : {}),
          }),
        };
      }
      if (url === "/api/walk-assistant") {
        assistantCalls += 1;
        return { ok: true, status: 200, json: async () => assistantAnswer };
      }
      if (url === "/api/nearby") return { ok: true, json: async () => ({ places: [] }) };
      return { ok: false, status: 404, json: async () => ({ error: "not stubbed here" }) };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Ariel's sequence (Binyamina, 2026-11-29)", () => {
  // P4: the loop is read on the device; approving rebuilds the same two stops as a loop through the real start.
  it("2. 'make it circular' (with a stray last word) keeps A and B and closes the loop", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    assistantAnswer = { reply: "נראה שההודעה נקטעה" }; // the model misreading the stray word must not matter
    await say("אפשר שהמסלול יהיה מעגלי אני");
    expect(chatBox().getByText(/City Museum.*Old Cathedral/)).toBeTruthy();
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    const loop = walkPlanCalls[walkPlanCalls.length - 1];
    expect((loop.explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(loop.maxEndDistanceFromOriginMeters).toBe(0);
    expect(loop.returnTo).toEqual(ORIGIN);
  });

  // P4: keep_same_places restores the walk's own stops; no discovery call.
  it("3. 'the same places as before, just circular' rebuilds A and B, with no discovery", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    await say("אני רוצה את אותם מקומות כמו קודם, רק מעגלי");
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    const last = walkPlanCalls[walkPlanCalls.length - 1];
    expect((last.explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(last.fillRemainingTime).not.toBe(true);
  });

  // P4 + P5: the proposed place carries its category, and a park is refused once gardens are excluded.
  it("4. 'I don't want a garden' never offers an approvable garden", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    assistantAnswer = { reply: "", proposal: { adds: [{ name: "גן סמטת החרוב", coordinates: { lat: 32.1, lng: 34.7805 }, distM: 300, category: "park" }], skipStopIndexes: [], headBack: false } };
    await say("לא בא לי גן בעצם");
    expect(chatBox().queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("5. 'I have half an hour' + a 69-minute change: no Approve, an honest drop offer, nothing asked over 30", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    const callsBefore = walkPlanCalls.length;
    rebuildMinutes = 69;
    assistantAnswer = { reply: "", proposal: { adds: [{ name: "Corner Kiosk", coordinates: { lat: 32.1, lng: 34.7805 }, distM: 300 }], skipStopIndexes: [], headBack: false } };
    await say("יש לי חצי שעה, תוסיף קיוסק");
    await advance(500);

    // The card says what is wrong and offers the fix; it never offers to approve a 69-minute walk.
    expect(chatBox().queryByRole("button", { name: "Approve" })).toBeNull();
    expect(chatBox().getByText(/This needs 69 min, you have (29|30)\. Drop Old Cathedral\?/)).toBeTruthy();
    expect(chatBox().getByRole("button", { name: /Old Cathedral/ })).toBeTruthy();
    // Every route asked for after the walker said 30 minutes was asked for within 30 minutes.
    const after = walkPlanCalls.slice(callsBefore);
    expect(after.length).toBeGreaterThan(0);
    for (const call of after) expect(call.availableMinutes as number).toBeLessThanOrEqual(30);

    // A typed yes cannot approve it either.
    const before = walkPlanCalls.length;
    await say("yes");
    expect(walkPlanCalls.length).toBe(before);
  });

  it("5b. the card's 'Drop Old Cathedral' asks again without it, and that one can be approved within 30", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    rebuildMinutes = 69;
    assistantAnswer = { reply: "", proposal: { adds: [{ name: "Corner Kiosk", coordinates: { lat: 32.1, lng: 34.7805 }, distM: 300 }], skipStopIndexes: [], headBack: false } };
    await say("יש לי חצי שעה, תוסיף קיוסק");
    rebuildMinutes = 26;
    fireEvent.click(chatBox().getByRole("button", { name: "Drop Old Cathedral" }));
    await flush();
    await advance(500);
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    const built = walkPlanCalls[walkPlanCalls.length - 1];
    expect((built.explicitAttractions as Attraction[]).map((a) => a.id)).not.toContain("a2");
    expect(built.availableMinutes as number).toBeLessThanOrEqual(30);
  });

  it("5c. 'Approve 69 min' is the walker choosing to go over: it builds, and the limit is dropped", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    rebuildMinutes = 69;
    assistantAnswer = { reply: "", proposal: { adds: [{ name: "Corner Kiosk", coordinates: { lat: 32.1, lng: 34.7805 }, distM: 300 }], skipStopIndexes: [], headBack: false } };
    await say("יש לי חצי שעה, תוסיף קיוסק");
    const before = walkPlanCalls.length;
    fireEvent.click(chatBox().getByRole("button", { name: "Approve 69 min" }));
    await flush();
    expect(walkPlanCalls.length).toBe(before + 1);
    const kioskId = `chat-${Math.round(32.1 * 1e5)}-${Math.round(34.7805 * 1e5)}`;
    expect((walkPlanCalls[before].explicitAttractions as Attraction[]).map((a) => a.id)).toContain(kioskId);
  });
});

describe("the owner's loop sentences (R6-2)", () => {
  it("the exact sentence asks for a loop with no street twice, and an approved clean loop reads 'Updated', never 'Approved'", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    await say("תעשה שהמסלול יחזור לאותו מקום שהתחלתי וגם שלא נחזור על אותו רחוב פעמיים");
    const asked = walkPlanCalls[walkPlanCalls.length - 1];
    expect(asked.maxEndDistanceFromOriginMeters).toBe(0);
    expect(asked.noRepeat).toBe(true);
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    await advance(500);
    expect(chatBox().getByText(/✓ Updated/)).toBeTruthy();
    expect(chatBox().queryByText(/Approved/)).toBeNull();
  });

  it("'the route should come back to where I started' alone is a loop", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    await say("תעשה שהמסלול יחזור לאותו מקום שהתחלתי");
    expect(walkPlanCalls[walkPlanCalls.length - 1].maxEndDistanceFromOriginMeters).toBe(0);
  });
});

describe("a loop that is only a loop on the card (round 5)", () => {
  it("an out-and-back gets no Approve, only the honest line and 'approve anyway'", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    loopLine = OUT_AND_BACK;
    await say("עכשיו בא לי שהמסלול יהיה מעגלי");
    expect(walkPlanCalls[walkPlanCalls.length - 1].noRepeat).toBe(true);
    expect(chatBox().getByText(/I couldn't find a way back without \d\.\d km on the same street\./)).toBeTruthy();
    expect(chatBox().queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(chatBox().getByRole("button", { name: "Approve anyway" }));
    await flush();
    await advance(500);
    expect(walkPlanCalls[walkPlanCalls.length - 1].noRepeat).toBe(false);
    expect(chatBox().getByText(/✓ Updated · 40 min · ends \d\d:\d\d/)).toBeTruthy();
  });

  it("'not the same street there and back' asks the router for exactly that, with the street already walked", async () => {
    await startSimulatedWalk();
    await advance(20_000);
    await say("אני לא רוצה אבל ללכת באותו רחוב הלוך וחזור");
    const asked = walkPlanCalls[walkPlanCalls.length - 1];
    expect(asked.noRepeat).toBe(true);
    // "No street twice" alone: the walk was one-way and stays one-way (the planner's rule too).
    expect(asked.maxEndDistanceFromOriginMeters).toBeUndefined();
    expect((asked.avoidTrack as Coordinates[]).length).toBeGreaterThan(1);
  });

  it("a built change reads 'Updated' with its numbers, never just 'Approved'", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    await say("make it a loop");
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    await advance(500);
    expect(chatBox().getByText(/✓ Updated · 40 min · ends \d\d:\d\d/)).toBeTruthy();
    expect(chatBox().queryByText(/Approved/)).toBeNull();
  });

  it("a build the gate refuses reads 'Not updated' and why", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    await say("make it a loop");
    // The dry run was clean; the real build comes back along the same street. (The walker moved on a little, so the line is built again.)
    loopLine = OUT_AND_BACK;
    await advance(12_000);
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    await advance(500);
    expect(chatBox().getByText(/Not updated: I couldn't find a way back/)).toBeTruthy();
    expect(chatBox().queryByText(/✓/)).toBeNull();
  });
});

describe("'I need half an hour' (round 5)", () => {
  const hebrew = () => {
    settingsStore["walk-settings"] = JSON.stringify({ ...DEFAULT_WALK_SETTINGS, deviationMode: "ask", uiLanguage: "he" });
  };
  async function startAtNoon() {
    vi.setSystemTime(new Date(2026, 10, 29, 12, 8, 0));
    hebrew();
    render(<WalkPlannerApp />);
    await flush();
    fireEvent.change(screen.getByPlaceholderText(/Latitude|קו רוחב/), { target: { value: String(ORIGIN.lat) } });
    fireEvent.change(screen.getByPlaceholderText(/Longitude|קו אורך/), { target: { value: String(ORIGIN.lng) } });
    fireEvent.click(screen.getByRole("button", { name: /Build walking route|בנה מסלול הליכה/ }));
    await flush();
    fireEvent.click(screen.getByLabelText(/Simulate this walk|הדמיית הליכה/));
    fireEvent.click(screen.getByRole("button", { name: /Start Walk|התחל הליכה/ }));
    await flush();
    raiseSheet();
    signedIn = true;
    await advance(2_000);
  }
  async function sayHe(text: string) {
    const ask = screen.queryByRole("button", { name: "שאלו" });
    if (ask) fireEvent.click(ask);
    const box = within(screen.getByTestId("walk-chat")).getByRole("textbox");
    fireEvent.change(box, { target: { value: text } });
    fireEvent.submit(box.closest("form")!);
    await flush();
    await advance(500);
  }
  const card = () => screen.getByTestId("walk-chat").textContent ?? "";

  it("asks no model, sends 30 minutes without pinning the walk's stops, and shows the new walk's totals", async () => {
    await startAtNoon();
    const before = walkPlanCalls.length;
    scripted = [{ minutes: 28, keep: 1 }];
    await sayHe("צריך חצי שעה");
    expect(assistantCalls).toBe(0);
    expect(walkPlanCalls.length).toBe(before + 1);
    expect(walkPlanCalls[before].availableMinutes).toBe(30);
    expect(walkPlanCalls[before].pinnedAttractionIds).toEqual([]);
    expect(walkPlanCalls[before].fillRemainingTime).not.toBe(true);
    expect(card()).toContain("28 דק׳ מעכשיו");
    expect(card()).toContain("סיום 12:36");
    expect(card()).toContain("ביקשת 30");
    expect(card()).toContain("− Old Cathedral");
    expect(card()).not.toMatch(/−\s?\d/);
    fireEvent.click(chatBox().getByRole("button", { name: "אשר" }));
    await flush();
    const built = walkPlanCalls[walkPlanCalls.length - 1];
    expect((built.explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1"]);
  });

  it("far short of the time, it fills what is left, and the fuller walk wins", async () => {
    await startAtNoon();
    const before = walkPlanCalls.length;
    scripted = [
      { minutes: 14, keep: 1 },
      { minutes: 29, keep: 1, fill: [stop("n1", "Corner Gallery", 32.095)] },
    ];
    await sayHe("צריך חצי שעה");
    expect(walkPlanCalls.length).toBe(before + 2);
    expect(walkPlanCalls[before + 1].fillRemainingTime).toBe(true);
    expect((walkPlanCalls[before + 1].explicitAttractions as Attraction[]).map((a) => a.id)).toEqual(["a1"]);
    expect(card()).toContain("29 דק׳ מעכשיו");
    expect(card()).toContain("+ Corner Gallery");
    expect(card()).not.toContain("הכי קרוב");
  });

  it("when the real way home pushes it over, it asks again for less and offers a walk that fits", async () => {
    await startAtNoon();
    const before = walkPlanCalls.length;
    // Both stops look like they fit (12 + 9 + 8 home), but the way home really takes 10 minutes more.
    honest = { cost: { a1: 12, a2: 9 }, home: 8, extraHome: 10 };
    await sayHe("צריך חצי שעה, מעגלי");
    const asked = walkPlanCalls.slice(before).map((c) => c.availableMinutes);
    expect(asked).toEqual([30, 21]);
    expect(card()).toContain("30 דק׳ מעכשיו");
    fireEvent.click(chatBox().getByRole("button", { name: "אשר" }));
    await flush();
    await advance(500);
    expect(card()).toContain("✓ עודכן");
  });

  it("a card approved minutes later is judged against the time left when it was shown", async () => {
    await startAtNoon();
    scripted = [{ minutes: 28, keep: 1 }];
    await sayHe("צריך חצי שעה");
    // Six minutes pass on the clock (the walk itself is not moved on).
    vi.setSystemTime(Date.now() + 6 * 60_000);
    scripted = [{ minutes: 28, keep: 1 }];
    fireEvent.click(chatBox().getByRole("button", { name: "אשר" }));
    await flush();
    await advance(500);
    expect(card()).toContain("✓ עודכן");
    expect(card()).not.toContain("לא עודכן");
  });

  it("when nothing gets near the time, it says this is the closest", async () => {
    await startAtNoon();
    scripted = [
      { minutes: 14, keep: 1 },
      { minutes: 20, keep: 1, fill: [stop("n1", "Corner Gallery", 32.095)] },
    ];
    await sayHe("צריך חצי שעה");
    expect(card()).toContain("הכי קרוב: 20 דק׳ (ביקשת 30), אין עוד מקום מתאים קרוב");
    expect(chatBox().getByRole("button", { name: "אשר" })).toBeTruthy();
  });

  it("when even the way back is longer than the time, it says so and has no Approve", async () => {
    await startAtNoon();
    // About 700 m out: at 15 min/km the way back alone is far over 5 minutes.
    await advance(60_000);
    scripted = [
      { minutes: 0, keep: 0 },
      { minutes: 0, keep: 0 },
    ];
    await sayHe("צריך 5 דקות, מעגלי");
    expect(card()).toMatch(/רק החזרה לוקחת \d+ דק׳/);
    expect(chatBox().queryByRole("button", { name: "אשר" })).toBeNull();
  });
});

describe("a loop back down the street just walked (round 5, review)", () => {
  it("gets no Approve and never reads 'Updated'", async () => {
    await startSimulatedWalk();
    await advance(30_000);
    // On a little and back down the same street to the start: the new line itself never repeats.
    loopLine = [{ lat: 32.0832, lng: 34.78 }, { lat: 32.0832, lng: 34.781 }, { lat: 32.0825, lng: 34.781 }, { lat: 32.0825, lng: 34.78 }, ORIGIN];
    await say("make it a loop");
    expect(chatBox().getByText(/I couldn't find a way back without/)).toBeTruthy();
    expect(chatBox().queryByRole("button", { name: "Approve" })).toBeNull();
  });
});

describe("round 5, final review", () => {
  it("a walk the planner chat rebuilds mid-walk is judged against the street already walked too", async () => {
    await startSimulatedWalk();
    await advance(30_000);
    // The walk is a loop from here on; the router then answers with a line back down the street just walked.
    await say("make it a loop");
    fireEvent.click(chatBox().getByRole("button", { name: "Approve" }));
    await flush();
    await advance(1_000);
    await advance(20_000);
    loopLine = [{ lat: 32.0852, lng: 34.78 }, { lat: 32.0852, lng: 34.781 }, { lat: 32.0825, lng: 34.781 }, { lat: 32.0825, lng: 34.78 }, ORIGIN];
    expect(solChat).not.toBeNull();
    let built: unknown;
    await act(async () => {
      built = await solChat!.onBuild({ origin: ORIGIN, availableMinutes: 60, walkingPaceMinPerKm: 15, radiusMeters: 2000, stops: [B] });
    });
    expect(built).toBe(false);
  });

  it("a fitted card whose later routes hang still offers the first one", async () => {
    vi.setSystemTime(new Date(2026, 10, 29, 12, 8, 0));
    await startSimulatedWalk();
    await advance(2_000);
    scripted = [{ minutes: 14, keep: 1 }];
    hangAfter = walkPlanCalls.length + 1;
    await say("I have half an hour");
    await advance(21_000);
    expect(chatBox().getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.getByTestId("walk-chat").textContent).toContain("Closest: 14 min (you asked for 30)");
    expect(screen.getByTestId("walk-chat").textContent).not.toContain("nothing else");
  });

  it("the second try never asks the planner for less than its floor", async () => {
    await startSimulatedWalk();
    await advance(5_000);
    const before = walkPlanCalls.length;
    honest = { cost: { a1: 8, a2: 4 }, home: 8, extraHome: 12 };
    await say("I have 20 minutes, loop");
    await advance(500);
    expect(walkPlanCalls.slice(before).map((c) => c.availableMinutes)).toEqual([20, 15]);
  });
});
