# Phone round 2026-12-04, round 2: owner answers and plan (Opus)

The owner's answers to the open items after A+B (`dc476fe`):
1. The unclear stop: "פשוט בדוק עם opus בעיות כאלה". Find this class of problem in the code and fix it.
2. Wikidata: "טוב אם לא משתמשים". Done: the flag is commented out in `.env.local`. Vercel never had it, and the code default is off.
3. P0/P1 (measure + soft preference + setting): approved, **with conditions**: no new problems, no forced longer walks, and good places must not be lost.
4. Local Valhalla pilot: approved, Opus plans first.
5. Next.js security upgrade: approved, Opus plans first.

Order: 5 → C → P0/P1, one after another in this worktree. The Valhalla pilot runs in parallel in a separate folder.

---

## 5. Next.js 16.4.3 → 16.4.6

`npm audit` lists 7 advisories for `next` 16.0.0–16.4.4 (cache leaks with `use cache`, the image-optimizer SVG bypass, an HttpOnly cookie on Edge, response injection on self-hosted).
All are fixed from 16.4.5. Take **16.4.6** (a same-minor patch, no codemods). Bump `eslint-config-next` and any `@next/*` packages to the same version.
Do not use `next upgrade --agent=…`: it launches an outside coding agent. Do it by hand: `npm install next@16.4.6 …`, then tsc, vitest, the walk e2e specs, and build.

## C. Stops nobody can explain

Findings (code read, Opus):
- **C-a. Every searched place is "other".** `search_place` (`src/lib/assistant/tools.ts` ~1190) adds every Google text-search result as `category: "other"`.
  Google already returns `primaryType`/`types` (`google-places-client.ts` FIELD_MASK), so mapping them costs nothing extra.
  The chat then labels the stop "אחר" (`AssistantChat.tsx:222`), with the 📍 glyph.
- **C-b. The place the walker walks *to* is a visit.** `set_stop_order end_at` keeps the destination as an ordinary stop, with a visit time, a number on the map
  and the "other" type. A hotel the walker asked to walk to looks like an attraction to spend 20 minutes at. This is the likely "one stop, no idea why"
  (walk "Kokotel Pattaya South Beach", 12-02).
- **C-c. Live adds from the chat** (`WalkPlannerApp.tsx` ~1724, ~2296, ~2439) also fall back to `other` with 15–20 min.

Fixes:
1. Map Google `primaryType`/`types` to our categories wherever a Google place becomes a candidate or stop (search_place, the live adds). Reuse an existing mapping if one exists.
   Suggested table: cafe/coffee_shop/restaurant/bakery/bar/food court → food; museum/art_gallery → museum; park/garden/national_park → park;
   tourist_attraction/historical_landmark/monument/historical_place → landmark; place_of_worship/church/mosque/synagogue/hindu_temple/buddhist_temple → religious;
   observation_deck/scenic_spot → viewpoint; shopping_mall/market/store kinds → shopping; beach/nature_reserve/hiking_area → nature;
   lodging/hotel/hostel/resort_hotel → stays `other` but is marked as lodging (see 2). Anything else → `other`.
2. **A destination is not a visit.** When the walk ends at a stop (`end_at`, or `last` with no loop) and that stop is lodging, an address or `other`:
   visit time 0, a finish flag instead of a number on the map and in the stop list, and the label "סיום: <name>" / "Finish: <name>".
3. **No stop without a type line.** Never show "אחר"/"Other" alone. Use the Google type when known ("מלון", "Hotel"). When the walker asked for it, say "ביקשת" / "You asked for this".
   Otherwise say "מקום" / "Place".
4. Tests for the mapping, the destination rule (visit 0 + finish label), and that no stop card shows "אחר" alone.

---

## P0/P1. Fewer alleys, under the owner's conditions

The owner's conditions, turned into rules the build must keep:

| Condition | Rule |
|---|---|
| No forced longer walks | Default level "מאוזן": accept a detour only if it adds **≤ 8% and ≤ 4 min**. "רחובות ראשיים ומוארים": ≤ 15% and ≤ 8 min. "הכי קצר": no detour at all. The walk must still fit the walker's own time limit / end time; otherwise keep the original. The summary always offers "לדרך הקצרה" (one tap back to the original). |
| Good places are not lost | Comfort is applied **after** the stops are chosen: same stops, same order, it only re-routes the legs between them. It never drops, adds or reorders a stop, and never feeds the stop-selection budget. Avoid-areas never come within **40 m of any stop, the start or the finish**, so a café down an alley is still reached. |
| No new problems | The first route shows exactly as today, at today's speed. The measure (P0) runs in the background with a 6 s timeout. On any failure (Overpass down, ORS error, quota) nothing changes. At most **1 extra ORS call per build**. Swapping in the comfortable route happens only before the walk starts; never during a walk. The off-route replan flow is untouched. Never the `quiet` weighting. The OSRM fallback is already skipped when avoid_polygons is set; if ORS fails, keep the original. |

**P0. Measure.** After a route is built, fetch the OSM ways along it (Overpass, the existing client/caps, one query around the route line) and sum the back-way metres (plan section 3 / phone plan D1):
`highway=service` with `service=alley|driveway|parking_aisle`; `access=private|no|customers|destination`; `highway=corridor`; `indoor=yes`; `covered=yes`; `tunnel=yes` on footways.
Log only the share per route (no location, no user id). Show a dev-only debug line.

**P1. Soft compare.** If back-way metres > 80 m or > 10% of the route (night: 40 m / 5%; night = from 30 min after sunset to sunrise via `sun.ts`, when "בלילה להעדיף מוארים" is on), make **one** ORS call
with `avoid_polygons` (an ~8 m buffer around those segments, minus the 40 m circles around stops/start/finish). Keep it only under the caps above, and only if it actually has fewer back-way metres.
Then show one line in the plan summary: "עקפנו N סמטאות (+M דק׳)" with a "לדרך הקצרה" button. No wording with "מסוכן"/"בטוח".

**Setting "הדרך עצמה"** (AssistantSettings): street preference "הכי קצר" / "מאוזן" (default) / "רחובות ראשיים ומוארים", plus "בלילה להעדיף רחובות מוארים" (on).
Profile when signed in, localStorage otherwise. The learning toggles (P2) and community (P3) are **not** in this round.

Tests: the classifier on sample tags; the cap logic (accept / reject by % and minutes and by the time limit); polygons never near stops; on Overpass or ORS failure the original stays; "הכי קצר" never calls ORS twice.

---

## 4. Local Valhalla pilot (free; owner said yes)

- Install: `pyvalhalla` 3.9.3 from PyPI has a macOS arm64 wheel (25 MB) that ships `valhalla_build_tiles` and `valhalla_service`. No Docker, no Homebrew, nothing system-wide:
  a venv in `~/Documents/test/valhalla-pilot/`. Removing that folder removes everything.
- Data: Geofabrik `asia/thailand` (331 MB) and `asia/israel-and-palestine` (122 MB). Tiles about 1–3 GB. 11 GB free disk.
- Run `valhalla_service` on localhost only.
- Compare: about 30 origin–destination pairs, 0.5–2 km apart, in central Pattaya and Tel Aviv/Jerusalem. Route each with ORS foot-walking (free key, ≤ 60 calls) and with Valhalla pedestrian
  (day and night values from the comfort plan, section 5). Measure the back-way metres of **both** with Valhalla `trace_attributes` (`edge.use`: alley/driveway/parking_aisle/service; plus `edge.lit` if present).
  That is local and free, with no Overpass.
- Gate: ≥ 50% fewer back-way metres at ≤ +8% length.
- Report: `docs/VALHALLA-PILOT-2026-12-04.md` with a table, 3 sample routes as GeoJSON (viewable at geojson.io), and whether the gate passed.
  Production hosting (self-host or Stadia) stays a separate decision with exact costs.
