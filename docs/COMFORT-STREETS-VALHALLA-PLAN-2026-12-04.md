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

## 4. Owner decisions (2026-12-04)

1. **Learning: personal and community too.** Yes.
2. **Prefer, don't forbid.** By default the cost is a soft preference. A hard rule applies only to places that are really bad (section 4.3).
3. **A setting** that controls it (section 4.4).

### 4.1 Soft preference: a "comfort tax" in minutes

Every way on the route pays a tax: `length × cost × k`. The tax works like extra metres. Cost 1 with k = 1.5 counts a 100 m alley as 250 m.
The route chosen is the one with the lowest **time + tax**, within the setting's cap on added length.

- k by setting level: "הכי קצר" 0 · "מאוזן" 1.5 (default) · "רחובות ראשיים" 4.
- At night (when "בלילה להעדיף מוארים" is on, the default): k ×2.
- Cap on added length versus the shortest route: 0 / +15% / +30%.
- **With ORS (now):** "soft" means building two routes and comparing them. The second is built with `avoid_polygons` around the high-cost segments.
  ORS has only hard avoidance, so the comparison is what makes it soft: the detour is taken only if it saves more tax than it costs in time.
  At most 1 extra call.
- **With Valhalla:** `alley_factor`/`driveway_factor`/`use_lit` are soft by nature (they multiply the cost; nothing is forbidden).
  Flagged ways (personal and community) use the same compare: a route with `exclude_polygons` versus one without.
  When self-hosting, the comfort cost can be baked into the tiles as tags, so it becomes a fully soft cost.
- **Transparency:** when the route detoured, one line in the summary: "עקפנו 2 סמטאות (+3 דק׳)", with a "לדרך הקצרה" button.
  When there is no way around a stretch with a high cost, the route goes through it and describes it **physically** from the tags
  ("קטע צר ולא מואר, 80 מ׳"). Never a quote of community data, and never "מסוכן".

### 4.2 Learning

**Personal (per walker, on by default, can be turned off in settings):**
- **During a walk:** a quick chip, "לא נעים פה", marks the ways of the last ~30 m. **After a walk:** an optional question, "היה קטע לא נעים?",
  with a tap on the route map. Reasons in one tap: "חשוך" · "צר / סגור" · "מוזנח" · "לא הרגשתי בנוח" · "חסום".
- Two strengths: "לא נעים" (+0.5 to that way's cost for that walker) and "לעולם לא דרך כאן" (hard, for that walker only).
- **Implicit signal (weak, personal only):** a walker who leaves the route to skip a stretch and rejoins after it. It counts only after
  2 such times on the same way. It is never sent to the community: it's noisy, and it's location data.
- **Personal tolerance:** someone who often takes the "לדרך הקצרה" button, or walks into alleys, gets a lower k. Someone who flags a lot gets a higher one.
  At most one step from the level they chose: the explicit setting always wins.
- "הקטעים שסימנתי" in settings: a list on a map, removable one by one.
- Stored as OSM way ids + day/night + strength + reason. **Not** GPS traces.

**Community (reuses the existing social infrastructure, `20261012110000_social_aggregates.sql`):**
- The same single toggle as the community opt-in (`community_optin`). Taking part = contributing + benefiting. The 48-hour delay applies to flags and to the opt-in.
- **k-anonymity as in the existing layer:** a way counts only when **≥ 5 different** opted-in walkers flagged it. Your own flag doesn't count toward your k.
  Returned in buckets only (5+, 10+). A `SECURITY DEFINER` RPC with a fixed return table: `(way_id, bucket, day|night)`.
  No user id, no time, no coordinate. At most 200 way ids per call, and only the ways of the route being built.
- **Rate**, not just a count: flags out of the walkers who walked that way. The walk count is an anonymous counter (`way_id, bucket, n`),
  incremented by the server at the end of a walk and only for opted-in walkers, with no user id.
- Day and night counted separately (an alley can be fine by day and unpleasant at night). Half-life of 6 months: places change.
- Soft effect only: bucket 5+ → +0.3 cost; 10+ → +0.5.
- Anti-abuse: only accounts with a verified email that are at least 7 days old count. One flag per way per walker per 30 days.
- **Needs a privacy review before it's turned on** (as with the existing social layer), plus a line in the privacy text.

**Learned weights (later):** at ≥ 300 flagged ways, a logistic regression on the section 2 traits replaces the hand weights,
but only if it predicts held-out flags better. It stays explainable.

### 4.3 When it is hard (only "really bad")

A way is forbidden only if one of these holds:
1. **Not for people at all:** `access=private/no`, `foot=no`, `highway=construction`, a road without a sidewalk where walking is barred (ORS already excludes most of these).
2. **The walker said "לעולם לא דרך כאן":** hard for them only.
3. **A broad community consensus, plus a human check:** ≥ 10 different walkers, a rate of ≥ 30% of the walkers who passed through it,
   at least 2 flags in the last 90 days (it is still true), **and the owner approved it** in a review list (Supabase view → later a small admin screen).
   Without approval, it remains a strong soft cost.
4. **"חסום" (blocked):** hard for 30 days, then it expires by itself.

Even a hard rule has a way out: if there is no route without it, use it, and say so physically (section 4.1, transparency).

### 4.4 Setting

In the settings screen (`AssistantSettings.tsx`, next to pace and attraction types), a new section, **"הדרך עצמה"**:

| Control | Options | Default |
|---|---|---|
| Street preference | "הכי קצר" · "מאוזן" · "רחובות ראשיים ומוארים" | מאוזן |
| At night, prefer lit streets | On / off | On |
| Learn from my flags | On / off + "הקטעים שסימנתי" | On |
| Community (existing toggle) | One line of explanation: "סימונים בעילום שם, נספרים רק כשחמישה לפחות מסכימים" | As today (off until opt-in) |

- The planner chat can change it for one walk ("קח אותי דרך רחובות ראשיים"), as with stroller mode: a fact for that walk,
  and a question before it's remembered for good.
- The setting is stored in the profile. Without sign-in, in localStorage.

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

## 10. Order (all planning; each phase needs a yes)

| Phase | What | Cost |
|---|---|---|
| P0 | Measure back-way metres (D1) + the section 3 rule cost | Free |
| P1 | Soft compare with ORS + the "הדרך עצמה" setting + night + the transparency line | Free (≤ 1 extra ORS call per route) |
| P2 | Personal flags (chip, post-walk question, "never", list in settings) + personal tolerance | Free; new table + migration |
| P3 | Community: RPC, k ≥ 5, 48 h, anonymous counter, anti-abuse | Free; **privacy review first** |
| P4 | Local Valhalla pilot (section 7) → production choice with exact costs | Free (pilot); production = a decision with costs |
| P5 | Hard rule via owner approval (4.3.3) + learned weights | Free |

## 11. Open owner decisions

1. Approve the local Valhalla pilot (installing software on the Mac).
2. Production direction after the pilot: self-hosted (D) or Stadia (C), with exact costs.
3. Privacy review before P3 (community).
4. Wording of the levels ("הכי קצר / מאוזן / רחובות ראשיים ומוארים") and of the flag reasons: approve or change.
