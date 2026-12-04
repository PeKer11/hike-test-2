# Phone round 2026-12-04 — plan

Source: owner's phone walk on preview `e508d0b` (feat/design-r13-port). Opus planned and checked the code read-only.
Builder: Sonnet. Reviewer: Opus. No paid API, no billing change, no push without the owner's yes (a push makes a Vercel preview).

## 0. Keep as is

Deviation replanning ("תכנון מסלול מחדש" each time) worked well on the phone. Do not touch the off-route flow.

---

## A. The pins nobody dares to tap

**What they are.** The cream circles with a thick green ring and a generic pin glyph come from the "places" layer,
`src/components/map/RoutePlacesLayer.tsx:171-176`. They are optional places near the route, from free sources:
route candidates not in the walk, Wikidata "notable" places (`NEXT_PUBLIC_MAP_NOTABLE=1` in `.env.local`), and
Traike community picks. A tap opens a Google InfoWindow (name, kind, distance, "להוסיף להליכה"). It never ends the walk.

**Why it fails.** Every pin uses the same glyph, with no name and no category. In a cluster they overlap (the screenshot shows 4).
They also look as heavy as real stops, and nothing on screen says a tap is safe.

**Changes**
1. **Category glyph per pin** (food, museum, viewpoint, nature, holy site, sight) from the existing icon set. Smaller
   (22 px), thinner ring, slightly translucent: they must read as "optional", unlike the numbered 3D stop markers.
2. **Declutter**: pins closer than ~32 screen px merge into one bubble with a count ("3"). A tap on the bubble zooms in.
   At most 12 pins in view, nearest to the route first.
3. **Name label** under the pin from zoom 17, short and truncated, for the 5 pins nearest the route only.
4. **One-time hint** (once per user, stored): a chip above the sheet the first time the layer shows during a walk:
   he "מקומות ליד המסלול. לחיצה רק מראה פרטים, ההליכה ממשיכה" / en "Places near your route. Tapping only shows details."
5. **Wikidata**: the owner said "no Wikidata" (2026-12-01), but `.env.local` still has `NEXT_PUBLIC_MAP_NOTABLE=1`.
   The code default is already off (`src/lib/social/flag.ts:43`). Owner step: confirm, then remove the flag locally and in the Vercel preview env.
6. **Tests**: e2e at 390×844: a pin shows its category glyph; tapping a pin leaves the walk HUD up (no end screen);
   overlapping pins render one count bubble.

---

## B. A companion suggestion covered the route

**What it is.** Companion questions (coffee habit `q.habit-coffee`, shaded bench `q.rest`, water in heat, and others in
`src/lib/walk/companion-copy.ts`) render as `WalkAlertCard` inside the walk sheet (`src/components/walk/WalkHud.tsx:250`).
On a phone the map ends where the sheet starts (`--hud-h`, published by a ResizeObserver, `WalkHud.tsx:149-163`).

**Why it hides the route.** A question with 3 answers stacks them in a column (`WalkAlertCard.tsx`, `flex-col` when
`actions.length > 2`). That makes the sheet tall and the map short. The camera keeps the walker dot centred but does not re-aim at the route
ahead, so the next part of the route can fall under the sheet. This gets worse when the sheet is already at half, or follow is paused.
Frequency is not the problem: the arbiter already spaces questions (`SAME_KIND_GAP_MS` 12 min, `MAX_PER_HOUR`,
`IGNORED_LIMIT` in `companion-arbiter.ts`).

**Changes**
1. **Compact question card**: title on one line, answers in one row (at most 2 buttons plus ✕). No stacked column.
   Card height capped at about 120 px.
2. **The sheet does not grow for a question**: if the sheet is at peek it becomes peek plus the card. If it is at half or full it
   keeps its height, and the card takes the slot of the content under it.
3. **Re-aim when the map shrinks**: during a walk with follow on, a change of `--hud-h` refits the camera to the dot plus the next
   ~150 m of route, with padding (not just the centre).
4. **Leave quietly**: an unanswered question folds away after 45 s (logged as "ignored", which the arbiter already counts).
   A swipe down dismisses it.
5. **Test**: e2e at 390×844 with the sheet at peek and at half: show the coffee question, then assert that the next route segment's
   bounding box is inside the visible map rectangle.

---

## C. "For some reason there is one stop and I don't know what it means"

**Not reproduced.** Today's walk is not in `saved_walks` or `walk_runs` (latest rows are 2026-12-02, Pattaya).
**Owner step:** the stop's name or a screenshot.

Candidate seen in the data: the walk "Kokotel Pattaya South Beach" (12-02). Ariel asked to walk to the hotel, and the hotel was stored
as a **stop** with category `other` instead of as the finish.

**Small fix to build once the stop is named** (so we don't fix the wrong thing):
1. Every stop card shows a one-line reason: "ביקשת" / "בדרך" / "מתאים למה שאתה אוהב" / the type label.
   A stop with category `other` never appears without a type line.
2. A named destination ("to the hotel X") becomes the **finish**, not a stop.

---

## D. Fewer alleys and back yards (long term)

**Findings**
- Walking routes come from ORS `foot-walking` (`src/lib/api/ors-client.ts`, api.heigit.org). A hedged fallback goes to
  OSRM foot at routing.openstreetmap.de (`ors-client.ts:127`, `275-282`), which ignores every option.
- ORS foot profiles can avoid only steps, fords and ferries. Weightings `green` and `quiet` exist, `avoid_polygons`
  works, and `custom_model` is not available on the public API.
- **Do not use `quiet`.** It prefers quiet streets, which pushes routes **into** back streets.
- Valhalla's pedestrian costing has exactly these controls: `alley_factor` (default 2), `driveway_factor` (default 5),
  `walkway_factor`, `sidewalk_factor`, `use_living_streets`, `use_lit`. Defaults come from third-party docs; check them against the official reference.
- The Pattaya walks ran at night (about 02:00 local). Alleys matter more at night, and lit streets matter.

**Phases**
- **D1. Measure (free).** For each built route, get its OSM ways (Overpass, already used, cached by tile, inside the existing caps).
  Sum the "back-way metres": `highway=service` with `service=alley|driveway|parking_aisle`; `access=private|no|customers|destination`;
  `highway=corridor`, `indoor=yes`, `covered=yes`. Log only the share per route (no location, no user) and show a debug line in dev.
  Gate: know how often this happens before changing routing.
- **D2. Avoid (free).** If back-way metres exceed 80 m or 10% of the route (40 m / 5% after sunset, `sun.ts`), re-request **once** from ORS
  with `avoid_polygons` buffering those segments by about 8 m. Keep the new route if it is at most 12% and 4 min longer; otherwise keep the original.
  At most 1 extra ORS call per build. The OSRM fallback is already skipped when `avoid_polygons` is set.
  Check the ORS free daily quota before turning it on.
- **D3. Engine (costs money, needs a yes).** Valhalla pedestrian with `alley_factor` ~8, `driveway_factor` ~10,
  `sidewalk_factor` 0.8, and `use_lit` at night. Either self-hosted (a server plus tiles for Israel and Thailand) or a hosted provider.
  Prices not checked (the web-search limit was hit). Present costs first, and build nothing until the owner says yes.
- **D4. Preference (later).** A remembered fact or chip "רחובות ראשיים בלבד" that lowers the D2 thresholds.
- **Deeper plan (Valhalla and what makes an alley uneasy):** `docs/COMFORT-STREETS-VALHALLA-PLAN-2026-12-04.md`.

---

## Order

1. A and B (Sonnet builds, Opus reviews), then D1 and D2, then C once the owner names the stop.
2. Unit + e2e: `npx playwright test e2e/walk-sheet-layout.spec.ts e2e/walk-hud.spec.ts e2e/rtl-walk.spec.ts e2e/walk-chat-map.spec.ts`
   plus the new specs.
3. Backup on touch: commit, then a zip in ~/Downloads. Push (= preview) only after the owner's yes.

## Owner steps
- Name or screenshot the unclear stop (C).
- Wikidata layer: confirm it is off and remove `NEXT_PUBLIC_MAP_NOTABLE` (A5).
- Approve the build of A, B, D1 and D2. D3 is a separate decision with costs.
