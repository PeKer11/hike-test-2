# Comfortable streets: what is an "uneasy alley", and Valhalla — plan (planning only)

Opus, 2026-12-04. Status: **planning only**. Nothing here gets built, installed, or paid for without the owner's yes.
Follows up on section D of `PHONE-ROUND-2026-12-04-PLAN.md` (D1 measure, D2 avoid_polygons retry), which can go ahead on its own.

## 1. Goal and wording

Routes should prefer main, lit and lively streets, and pass through alleys, driveways and back yards only when that saves real time.
This matters more at night: both Pattaya walks ran at about 02:00 local time.

**Wording rule.** Never call a place "dangerous" or a route "safe", in the UI, in the model's replies, or in stored data.
We don't know that, the claim carries legal risk, and labels like these turn into prejudice about neighbourhoods. The UI says
"פחות סמטאות", "רחובות ראשיים ומוארים". Internally it is a **comfort cost**, not "danger".

## 2. What makes an alley feel uneasy (the definition we build on)

Background: urban-safety design ("crime prevention through environmental design") and walkability research. Feeling safe on foot comes
from **physical** traits, not from who lives there:

| Trait | Why it matters | What data gives it (free, OSM) | Coverage |
|---|---|---|---|
| Way kind | Alleys, driveways and parking aisles are built for cars or service, not for people | `highway=service` + `service=alley/driveway/parking_aisle`; an unnamed `footway`/`path` between buildings inside `landuse=residential` | High |
| Private or semi-private access | Back yards and building grounds | `access=private/no` (should already be excluded), `customers`, `destination`, `permissive` | Medium |
| Lighting | At night, the strongest signal | `lit=yes/no` | **Low in Thailand**; unknown ≠ dark |
| Enclosure | Underpasses, covered passages, corridors | `tunnel=yes`, `covered=yes`, `highway=corridor`, `indoor=yes` | Medium |
| Escape routes | An alley with one exit, a long stretch without a junction | Graph topology: junction degree, metres between junctions | Computed, full |
| "Eyes on the street" | Open shops and cafés mean people around | Density of `shop`/`amenity` within 25 m; `opening_hours` at walk time | Medium (hours partial) |
| Surrounding land use | Industrial areas, building sites, railways, large parking lots | `landuse=industrial/construction/railway/brownfield`, `amenity=parking` | High |
| Width | A narrow passage | `width` | Very low |

**Never used:** crime statistics, demographics, neighbourhood names or reputation, income, religion. That is bias, it is legally risky, it isn't comparable
across countries, and it would teach the system to avoid people rather than physical conditions.

## 3. The comfort cost (version 1: transparent rules, no ML)

For each OSM way, a score from 0 to 1 = the sum of the components, capped at 1:

- Way kind: `service=alley` 0.5 · `driveway` 0.7 · `parking_aisle` 0.6 · `service` with no subtype 0.3 ·
  unnamed footway/path between buildings 0.3 · `access=customers/destination` 0.4 · `tunnel/covered/corridor/indoor` 0.4
- Industrial / building site / railway / parking land around it: +0.2
- One exit (dead end), or more than 150 m with no junction: +0.2
- **Night** (from 30 min after sunset to sunrise; `sun.ts` already exists): the way-kind component ×2; `lit=no` +0.4; `lit=yes` −0.2
- At least 3 places open right now along it: −0.2. At night with nothing open: +0.2

The route's "back-way metres" is the sum of lengths where the score is ≥ 0.5. Section D1 of the phone plan measures exactly this.
The weights are a starting point. Section 4 is how they get learned.

## 4. Learning what is uneasy

- **L1, personal (first).** After a walk, one optional question: "היה קטע לא נעים?". A tap marks a stretch on the route map. During a walk
  there's a quick chip, "לא נעים פה", that marks the current way. Stored per user as OSM way ids plus a time-of-day bucket, **not** a GPS trace.
  That user's future routes avoid those ways. We also learn personal tolerance: someone who always accepts a detour gets lower thresholds.
- **L2, community (later, needs a privacy review).** A way affects other users only after ≥ 3 different users flagged it within 12 months.
  It acts as a soft penalty that fades over time. Users never see who flagged what.
- **L3, learned weights (once there's enough data).** At ≥ 300 flagged ways, plus walked ways that were not flagged, fit a logistic regression on
  the section 2 traits. It replaces the hand weights only if it predicts held-out flags better. It stays explainable: no black box.
- Built on the existing memory infrastructure (`standing_facts`, `walked_places`), with a new table only if needed. The privacy text must be updated to cover stretch flags.

## 5. How the cost reaches routing

**Now, with ORS (free, partial):** ORS foot profiles avoid only steps, fords and ferries. There is no custom model on the public API, and
`quiet` pushes routes **into** back streets, so never use it. What remains is section D2: one retry with `avoid_polygons` around segments with a high cost.
It is limited (it doesn't learn the network) but free.

**With Valhalla (the real solution):** the pedestrian costing has exactly the knobs we need (official API reference; defaults in parentheses):
`alley_factor` (2) · `driveway_factor` (5) · `walkway_factor` (1) · `sidewalk_factor` (1) · `use_living_streets` (0.6) ·
`use_lit` (0) · `service_penalty` / `service_factor` · `use_tracks` · `use_hills`, plus `exclude_polygons`.
Factors range from 0.1 to 100000.

Suggested starting values (to tune in the pilot):

| | Day | Night | "Main streets" (D4) |
|---|---|---|---|
| alley_factor | 4 | 10 | 15 |
| driveway_factor | 8 | 15 | 20 |
| use_lit | 0.3 | 1 | 1 |
| use_living_streets | 0.6 | 0.3 | 0.2 |
| sidewalk_factor | 0.9 | 0.8 | 0.8 |
| walkway_factor | 1 | 1.5 | 1.5 |

Flagged ways (L1/L2) go in as `exclude_polygons` (a narrow buffer around the way). The verbatim API page still has to confirm
the exact key and the limit on the number of polygons and locations (error 157).

Valhalla also has a matrix (`sources_to_targets`) with the same costing, so stop ordering would see the same cost as the route.
Today the ORS matrix doesn't know about alleys at all.

## 6. Where Valhalla runs: options and costs

| Option | Cost | Notes |
|---|---|---|
| **A. Local on the Mac (pilot only)** | **Free** | Docker/Colima (not installed) or `brew` (to check). 16 GB RAM, 13 GB free disk: enough for Israel + Thailand tiles. Not for users. |
| B. Stadia Maps, Free | $0, 200,000 credits/month; a route = 20 credits (~10,000 routes) | **"Commercial use not allowed"**: not for a product. |
| C. Stadia Maps, Starter | $20/month, 1,000,000 credits (~50,000 routes) | Extra credits are billed after the fact (3¢ per 1,000). **Postpay**: allowed only if overage can be turned off or a hard cap set. Check before any yes. |
| D. Self-hosted on a small server | Server rent (estimate, prices not checked) | No per-request cost and no surprise bills; needs maintenance and a weekly map-data refresh. Option: write the comfort cost into the map tags before the tile build. |
| E. FOSSGIS public server | — | Usage policy not found (the page returned 404). Not for production. |

Recommendation: **A for the pilot (free) → D or C for production**, decided after the pilot, with an exact cost and a yes.

## 7. Pilot (planning; do not run without a yes)

1. Install Valhalla locally (A) with Israel + Thailand data. Free, but it installs software on the Mac: ask first.
2. Take the owner's own ~30 routes (from `saved_walks`: start, stops, finish). Route each one with ORS and with Valhalla (day and night).
3. Compare back-way metres (section 3), length and time. **Gate:** at least a 50% drop in back-way metres, at most +8% length.
4. Also check: Hebrew turn instructions. The turn deck relies on ORS steps (`types/ors.ts`, `walk-copy.ts`), so we need an adapter
   from Valhalla maneuvers to the same types. Check how Valhalla's `polyline6` geometry is decoded.
5. A short report with screenshots of 3 sample routes, ORS next to Valhalla.

## 8. Switching later (after the pilot and a yes)

- `src/lib/api/valhalla-client.ts` with the same interface as `getDirections`/`getMatrix`. An env flag picks the engine; ORS stays as the fallback.
- OSRM (the current fallback) knows no comfort cost. At night, prefer failing over to ORS + D2 rather than OSRM.
- Terms: Google coordinates are not sent to Valhalla either (the same open item as with ORS/OSM; owner review).

## 9. Risks

- Sparse OSM data in Thailand (`lit` especially): the cost must work even when data is missing.
- Detours: a cap on added length (+12% in D2, +8% in the pilot gate). It's always possible to say "take me the short way".
- Over-avoiding: a city centre made of alleys (an old city) means a much longer route. Use a factor, never a hard ban.
- Privacy: stretch flags are location data. Store way ids, not traces; collect community flags only after a privacy review.
- Legal: no "safe" or "dangerous" wording; a line in the terms saying it's a preference, not a promise.

## 10. Owner decisions

1. Approve the free pilot (A), including installing software on the Mac.
2. Collect "לא נעים פה" flags: personal only (L1) or community too (L2, after a privacy review)?
3. Production direction after the pilot: self-hosted (D) or Stadia (C), with exact costs.
