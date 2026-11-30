# Phone round 2026-12-01: plan (planning only, nothing changed)

Branch `feat/design-r13-port`, HEAD `9afa0d0` (the tested preview). Screens img19-img24. Real place and street names from the screenshots are left out of this file on purpose ("the stop" = the one restaurant stop).
Attraction-type preferences are covered in `ATTRACTION-PREFS-PLAN-2026-12-01.md` (another agent), not here.

## Summary in plain words

- **A. Planner chat "full screen" is not really full.** The chat's title bar, the whole start-from block and a framed box all stay inside it. That chrome takes about 40% of the screen, against about 15% in the walk chat. The Start / Simulate buttons sit at the end of the scrolling message list, so after a long reply they are cut off.
- **B. During a walk the chat is hidden.** In the default (peek) sheet there is no chat button and no End walk button, only a faint 36x4 px handle. You can't tell you have to drag.
- **C. Markers.** There is no start marker and no finish marker. Stops are flat Tailwind red/green/blue circles, and the first stop gets the "start" red. On a phone the map's button column covers the end of the route. Which "point" the owner meant is an owner decision (see the decisions list).
- **D. Toilets: partly.** On the device, the source is OpenStreetMap public toilets mapped as single points within 250 m of the route. That data is sparse: about 1,000 toilets in all of Israel+Palestine, and the 16% mapped as buildings are ignored. For the owner's account the chip skips that data. It goes to the AI with a Google text search instead, one model call per tap. Google's `public_bathroom` type exists but is not used.
- **E. "Why not a loop?"** The "1.6 km on the same street" figure is true of the route the app built. img24 shows an out-and-back with arrows both ways, and 3.6 km = 1.8 km there plus 1.8 km back. "I found no other way" is a limit of the search, not a fact about the streets. Three proven gaps:
  1. With stroller/wheelchair mode on, the loop search never runs. Strong hint it was on: the planner talked about stones and a stroller.
  2. Otherwise the search drops all avoidance after one failed call and tries only one side for a different way home.
  3. A rate-limit or timeout error is treated as "no way through".
  The offline reproduction confirms all three.

---

## A. Planner chat full screen (img19 vs img20)

**Root cause (PROVEN)**
- Full screen is a CSS switch on the chat's own root (`globals.css:563-566`). Everything the chat renders stays inside it:
  - the title bar with chats / new / clear / preferences, which wraps (`AssistantChat.tsx:850`)
  - the whole `StartLocationPicker`: "המיקום שלי" pill, address input and the "מתחילים מ:" line (`AssistantChat.tsx:891`)
  - a framed box with 12 px margins and a 1.5 px border (`:924`)
  - the exit button as a row inside the box (`:927-939`)
  - the type pill (`:1112-1126`)
  - a two-row composer (`:1127-1193`)
- The walk chat full screen is a portal with one slim header row ("חזרה למפה"), the list and the input (`WalkChatScreen.tsx:33-50`). That is the look the owner wants.
- Start / Simulate are the last children of the scrolling list (`AssistantChat.tsx:1058-1065`). A long reply opens at its first line on purpose (`:556-566`), so the list is not at the bottom and its edge clips the buttons (img19).

**Fix design**
1. In full screen, render a slim header shaped like `WalkChatScreen`: [exit "חזרה" with the collapse icon] [title] [⋯ menu: chats, new chat, clear, preferences]. Move the exit button out of the box into this header.
2. Hide `StartLocationPicker` in full screen. Show a one-line chip "📍 המיקום שלי" in the header instead; a tap opens the picker over the chat.
3. `.tk-chat-full .tk-chat-box`: no border, radius or margin. The list gets all remaining height.
4. Move Start / Simulate out of the list into a fixed action row between the list and the composer, in both modes. Put the type pill at the start of that row.
5. Optional: a one-row composer (image and mic as icons inside the input row, language toggle in ⋯). This saves about 50 px.

**Red tests**
- `tests/assistant-chat-fullscreen.test.tsx`:
  - in full screen, the start-address input is not rendered and the start chip is
  - the exit button is not inside `[data-testid=assistant-chat-box]`
  - with `walkReady`, the Start button is not inside `[data-testid=assistant-messages]`
- New e2e `e2e/planner-chat-full.spec.ts` at 360x740:
  - in full screen the message area is at least 70% of the viewport height
  - after a long stubbed reply, Start's box is fully inside the viewport and `elementFromPoint` at its centre is the button

**Phone check:** Open the planner chat, go full screen and put it next to the walk chat full screen: same slim header, no frame. Ask for a walk: Start and Simulate are fully visible above the input without scrolling. Phone Back leaves full screen.

## B. Walk sheet: no visible way to the chat (img21)

**Root cause (PROVEN)**
- The sheet starts in peek (`WalkHud.tsx:65`).
- The chat pill and End walk render only when `sheetState !== "peek"` (`WalkHud.tsx:218-237`).
- The only cue is a 36x4 px bar at 50% cream on the orange deck (`WalkSheet.tsx:322-325`), and only the handle reacts to a tap (`:312-321`).

**Fix design**
1. Peek gets an "ask bar" right under the deck. It is one 48 px glossy pill that looks like an input: chat glyph + "שאלו את Traike…". A tap opens the existing full-screen `WalkChatScreen` (`setChatOpen(true)`), with no drag.
2. A bigger, higher-contrast handle (48x6 with a small ▲), and a tap anywhere on the deck toggles peek / half.
3. A one-time nudge per device on the first walk: the sheet rises 24 px and settles, to show it moves.
4. End walk stays in half, out of reach of a stray tap.

**Red tests**
- New `tests/walk-hud-ask.test.tsx`: in peek, a button named /שאלו/ is present; clicking it shows `[data-testid=walk-chat-screen]`.
- `e2e/walk-hud.spec.ts` at 360x740: the ask bar is visible with no drag.
- Update `tests/walk-sheet.test.tsx` for the deck tap.

**Phone check:** Start a walk and don't touch the sheet. Within a second, a first-time user can see where to talk. Tap the ask bar to open the chat; Back returns to the map in peek.

## C. Start / attraction / finish markers (img21, img24)

**Root cause (PROVEN)**
- Plan stops get `isStart: i === 0` and `isEnd: last` (`WalkPlannerApp.tsx:1485-1492`).
- Markers colour by those flags: `#dc2626` start, `#16a34a` end, `#2563eb` other (`GoogleMarkers.tsx:39`, `MapMarkers.tsx:55-60`). So stop 1 is painted "start" red, and a single stop is red although it is also the end.
- The real start has no marker; only the walker dot happens to be there at first. Neither map draws a finish marker (grep).
- Phone fit padding is 24 px on the right (`route-overview.ts:19-22`). The right-hand button column (about 60 px) therefore covers the end of the route: the stop marker sits under the layers / star buttons in img21 and img24.

**What "a point like this" means: INFERRED, owner decision.** Two candidates:
- the glossy 3D pin in the deck (`/images/traike/3d/pin.png`: green teardrop, cream ring, orange centre; `WalkTurnDeck.tsx:57`)
- the orange glowing dot at the start, which is the walker marker (`WalkerMarker.tsx`, `#d2602f` with a beam)

**Fix design** (one HTML-string marker family, used by Google `AdvancedMarker` and Leaflet `divIcon` alike)
- **Attractions:** the 3D pin, resized to a 2x marker of about 64x86 px webp (<10 KB; the 232 KB original is too heavy for many markers). The number sits in the cream ring. The next stop is one size larger with a soft sunset halo, replacing today's yellow box-shadow ring. Visited stops are desaturated. Tip anchored on the point.
- **Finish:** the same pin in sunset orange with a small checkered flag on the ring. This is a new asset the owner generates. One-way walk: at the line's end. Loop: one combined start/finish flag pin at the start.
- **Start:** a small glossy cream disc with a forest ring. It is never orange, so it can't merge with the walker dot. Drawn once the walker is more than 40 m away, and in the planner.
- **Map padding:** phones get right padding = button column + 12 px (about 72) so the end of the route is never under a button. The name chip only for the next stop, placed away from the button column.

**Red tests**
- `tests/map-markers.test.tsx`:
  - the kinds start / stop / next / visited / finish / loop-finish give distinct HTML, with no `#dc2626` / `#16a34a` / `#2563eb`
  - a one-stop one-way walk gives a stop pin plus a finish flag at the line's end
  - a loop puts the finish at the start
- `fitPadding(true, true).right >= 72`.

**Phone check:** Plan a walk and walk 50 m. You see the start disc, numbered 3D pins, the flag at the end, and nothing under the map buttons. Check light and dark, and Google and Leaflet if both are still shipped.

## D. "שירותים" chip: do we have the data? (img22)

**Answer (PROVEN from code, coverage from public taginfo)**
- **Source on the device:** one Overpass discovery scan per route, `node["amenity"~"drinking_water|toilets"]` in the 250 m corridor (`overpass-client.ts:410`, `walk-cadence.ts:74`). The results are kept apart as amenities (`discovery-loader.ts:545-548`).
- **On a tap (keyword path):** `parseIntent` maps "שירותים" to find/toilets (`intent.ts:36`). `resolveChat` picks the nearest collected toilet within 600 m and answers "שירותים הכי קרוב: …, בערך N מ׳ מכאן" with a "קחו אותי לשם" detour. If there is none, it says "עוד לא רואה שירותים ליד המסלול." (`reply.ts:66, 139-156`).
- **But for the owner's account the chip goes to the AI first.** With free chat on for `LLM_OWNER_USER_IDS` (`useWalkChat.ts:542, 567`; `walk-assistant/route.ts:111-112`), the chip text goes to `/api/walk-assistant`. The model calls `find_places`, which is a Google text search (`walk-turn.ts:49-60, 342-345`), and may offer the toilet as a new stop through the general proposal card. The device's OSM toilet list is never sent to the model. That is one model call plus one place search per tap, for a fixed question.
- **Coverage** (Geofabrik taginfo, Israel+Palestine, data to 2026-11-29):
  - `amenity=toilets`: 1,011 objects (850 nodes / 159 ways / 2 relations). The node-only query misses about 16%.
  - Only 5.7% have `opening_hours`; 3.2% are `access=customers`.
  - 274 other places carry `toilets=yes`; the app ignores them.
  - `amenity=drinking_water`: 2,703, nearly all nodes.
  - In a small town, expect 0 to 2 mapped toilets.
- **Google:** Places (New) Table A has `public_bathroom` (Facilities), usable in Nearby Search `includedTypes`. Google has no restroom, toilet or drinking-water type.
- **Does the chip over-promise?** Somewhat. It always shows. In most places the honest answer will be "not seen", and nothing says that cafés and malls usually have toilets.

**Fix design**
1. The four quick chips always resolve on the device (keyword path), for every account: no model call.
2. Toilets source:
   - OSM `nwr["amenity"="toilets"]` with `out center`, plus `nwr["toilets"="yes"]` labelled "ללקוחות"
   - drop `access=private|no`, show `fee=yes`
   - on a tap only, if the decision says yes: Google Nearby `includedTypes:["public_bathroom"]`, rank by distance, 800 m, cached per walk, under the existing daily place-search cap
3. An honest fallback line: "אין שירותים ציבוריים מסומנים קרוב. בית קפה X ב-120 מ׳ (בדרך כלל יש שירותים ללקוחות)" with "קחו אותי לשם".

**Red tests**
- `useWalkChat`: a chip tap never calls `/api/walk-assistant`, even with `freeChat` and signed in.
- `tests/overpass-nearby.test.ts`: the corridor query asks for toilet ways and `toilets=yes`, and a private toilet is dropped.
- `reply.ts`: with no toilet but a café at 120 m, it gives the fallback line and a detour action.
- A mocked Google `public_bathroom` result is found when OSM has none.

**Phone check:** On a walk, tap שירותים: the answer is instant, with no "thinking", and states a distance or the café fallback. "קחו אותי לשם" draws the detour.

## E. "Why didn't it make it circular?" (img19, img20/23, img24)

**How a loop is built today (PROVEN)**
1. The walk-chat card dry-runs `/api/walk-plan` from the walker's position:
   - `returnTo` = the real start (`plan-request.ts:57`, `planner-actions.ts:596-599`)
   - `noRepeat` comes from `set_loop` (`plan-state.ts:175`)
   - `avoidTrack` = the walked track (`WalkPlannerApp.tsx:2480-2493`)
   - `routeRules` are spread into the body, including `access` (`plan-request.ts:63`)
2. The server takes `buildLoopRoute` **only if no `access`**; with a stroller or wheelchair it takes `buildCleanRoute` (`walk-plan/route.ts:815-829`). The planner chat does the same (`route-check.ts:172-177`).
3. Inside `buildLoopRoute` (`clean-route.ts:102-172`):
   - The way out is routed (with its own no-repeat retry).
   - The way home is routed **with avoid strips**: 20 m each side of the way out, with 80 m disks kept open round the stop and the start (`:148-156`).
   - **If that call throws for any reason, `avoid = null`** (`:153-154`), and the plain way home is taken, which retraces (`:158`).
   - Then via points, at most `LOOP_MAX_CALLS = 4` calls in all (`:66, 140, 162`). There are two candidates (`viaPoints`, `:83-90`), always left side first. They are routed **with `avoid` (null by now)** (`:164`), and any error is "that side has no way through" (`:166-168`).
   - After out + failed avoid + plain home, only one call is left: **one via, one side.**
4. Judging: `analyzeRoute` counts street walked again (15 m, after a 150 m gap, the first and last 60 m ignored; `route-quality.ts:7-15`). If more than 0.15 km is repeated, the gate makes the card "violates" (`plan-validator.ts:25, 52-54`), with "לאשר בכל זאת" (`proposal.ts:146-148`).

**What the screens show (PROVEN)**
- **Before approval (img21):** the one-way line to the stop, 1.8 km. The card's line is not drawn anywhere; no code draws proposal geometry (grep: `OptionPreviewLines` is the only preview layer, and it is used only in Leaflet's `MapView.tsx` for direction options).
- **After "approve anyway" (img24):** the same streets out and back, with arrows both ways on one line. 3.6 km = 2 x 1.8 km.
- **The count is right for that line.** An exact retrace of 1.8 km, minus the ignored ends, is about 1.6 km. Overlap is not miscounted, and "no extra attractions" does not block via points: they are routing points added inside `buildLoopRoute`, separate from stops.

**Root causes, most likely first**
1. **Stroller / wheelchair mode skips the loop search** (PROVEN code path). Whether it was on is INFERRED, with three hints:
   - img19 says the street is "מרוצפת באבנים, וזה לא נוח לעגלה". Surface data is only requested in access mode (`ors-route.ts:63`), and "cobbled ground" is the access rule's wording (`access-rules.ts:60`).
   - The deck's 29 min for about 1.8 km is about 16.5 min/km, which matches the stroller pace factor of 1.1.
   - The model turns a stroller in the remembered facts into `access` automatically (`prompt.ts:18`), and nothing on screen shows the mode is on (`active-access.ts` only feeds request bodies).
   The whole-route retry blocks the street in both directions, so both legs move together. The repo's own test documents this failure (`tests/clean-route.test.ts:44-47`).
2. **One failed call drops all avoidance, and only one via side is tried** (PROVEN). Any start or stop whose only access runs more than 80 m along the way out (a short dead-end street, a single rail crossing) makes the avoid leg "no route". The search then retraces.
3. **Transient errors count as "no way"** (PROVEN). `fetchOrs` retries a 429/5xx once, then throws a plain `Error` (`ors-client.ts:106-118`). The loop builder swallows that the same way as `OrsNoRouteError` (2009/2010), and also the planner's `BudgetExceeded`. The card then claims there is no other way.
4. Minor (INFERRED): the ladder test router blocks an edge only if its midpoint is inside a strip (`tests/helpers/ladder.ts`), which is softer than ORS, which drops any edge that touches one. `touch: true` exists but most loop tests don't use it.

Is the claim true on the real streets? INFERRED no. The map in img21 shows a dense grid with parallel streets on both sides of the zig-zag way out. This can't be proven offline without the street data, which was not fetched (privacy).

**Offline reproduction (project functions, synthetic streets only)**
`/Users/arielshorpacker/.claude/jobs/1bfe5ba0/tmp/repro/loop.repro.test.ts`; run with `node_modules/.bin/vitest run --config <that dir>/vitest.repro.config.mjs`.

| Case | Today | Untried / fixed variant |
|---|---|---|
| E1 start on a 190 m dead-end street, parallel street to the north | 1.0 km repeated (full retrace). Calls: out, avoid-home **fails**, plain home, one via (south, useless). | North via (never reached): 0.1 km repeated (only the unavoidable spur), 2.62 km |
| E1b same, strips start 250 m along the way out | – | Home routes: 0.1 km repeated |
| E2 ladder, stroller path (`buildCleanRoute`) | 0.8 km repeated (also with 2 stops) | `buildLoopRoute`: 0 km |
| E3 ladder, ORS-like touch blocking | 0 km (OK) | – |
| E4 ladder, one 429/timeout on the avoid leg | 0.7 km repeated, reported as "no other way" | – |

**Fix design**
1. **One loop builder for all modes.**
   - `walk-plan/route.ts:815` and `route-check.ts:175` call `buildLoopRoute` with access too. The `route` function already carries the access mode.
   - Add `joinRouteDetail(out, home, joined)` in `ors-route.ts`, which owns the WeakMap. It concatenates `named`, `stateRoads`, `steps`, `grades` and `surfaces` (coordinate paths) and `legs`, so `accessRules(routeDetail(...))` keeps working on the joined loop.
2. **Relax, don't drop.** When the avoid leg has no route, rebuild the strips leaving the first and last 250 m of the way out open, then 500 m. Fall back to plain only after that.
3. **Vias:**
   - First the side away from the way out (the sign of the way out's mean offset from the stop-to-start chord), then the other.
   - Use the strips that routed, never null.
   - Two offsets (0.35 and 0.6 of the chord) if the budget allows.
   - Raise `LOOP_MAX_CALLS` to 7. That stays inside the planner's 35-call turn and ORS's 40/min; a loop check is still under 10 calls.
4. **Errors are not answers.** Catch only `OrsNoRouteError` as "no way". Let 429/5xx/timeout/`BudgetExceeded` mark the result `unchecked`; the card then says "לא הצלחתי לבדוק דרך חזרה אחרת עכשיו" with a "נסו שוב" button.
5. **An honest card:**
   - When the dry run retraces, the title is "הלוך-חזור: <stop>", not "מסלול מעגלי" (`proposal.ts:96, 192`).
   - A violating card still shows minutes, km and the end clock (today line2 is the violation alone, `proposal.ts:207`).
   - Draw the card's dry-run line on the map, dashed, while the card is open.
   - If only the start's own dead-end street repeats, say so ("חוזר 200 מ׳ ברחוב של נקודת ההתחלה, אין דרך אחרת") instead of the generic retrace line.
6. **Arrows:** on a stretch walked both ways, draw one arrow set offset to each side, or a single "same way back" label, not two overlapping sets.
7. **Stroller mode is visible:** a small "עגלה ✕" chip in the planner chat header and on the walk deck when `access` is set.

**Red tests**
- `tests/clean-route.test.ts`:
  - the E1 spur graph gives `repeatedKm <= 0.15` (today 1.0)
  - after a failed avoid leg, both via sides are tried, with strips
  - a 429 on the avoid leg gives `unchecked`, not a retrace claim (today 0.7 km claimed)
  - `ladder({touch:true})` versions of the existing loop tests
- Walk-plan handler test with mocked `orsRoute`:
  - `access:"stroller"` plus a no-repeat loop on the ladder gives `routeQuality.repeatedKm <= 0.05` (today 0.8)
  - the joined line's `routeDetail` has both legs' surfaces
- `route-check`: `routeAndJudge` in stroller mode with a loop gives `no_repeat` met.
- `proposal.ts`:
  - a retracing dry run has an out-and-back title, and line2 carries minutes and km
  - `unchecked` gives the retry text

**Phone check:** Same start and same stop as img21.
1. Stroller off: "תעשה את המסלול מעגלי". The dashed preview shows a different way back. Approve: arrows go one way, and km is about out plus a different back.
2. Stroller on: the same, plus the "עגלה" chip is visible.
3. Planner chat, same request: it offers the loop without "1.6 km".

---

## Other problems found

1. **The stop chip cuts off the clock** (PROVEN, `WalkHud.tsx:149-163`). It truncates with 60 px reserved on the right and the logo beside it, so "תחנה 1 מתוך 1 · סיום 01:36" shows as "סיום 6…": only the last digit. Fix: "1/1 · 01:36" with the clock never truncated; hide the wordmark (keep the mark) during a walk.
2. **The deck's time tag "00:51" has no label** (PROVEN, `WalkTurnDeck.tsx:73-77`). It is the arrival time, but it reads like a timer. Fix: a small clock glyph or "הגעה".
3. **"עצירה" is used for "paused"** under the pace (PROVEN, `walk-copy.ts:141`, img24). Everywhere else in the app "עצירה" means a stop, so the line reads "pace: stop". Fix: "עומדים".
4. **Pace shown while standing:** 5.3 km/h, 51 s into the walk at the start (img21). INFERRED to be GPS jitter. The shown speed is position-based (`WalkPlannerApp.tsx:954-960`), while the minutes use the sustained speed (`:973-978`): two speeds on one screen. Related, INFERRED: 74 to 89 min for +1.8 km prices the way back at about 8 min/km, against the deck's about 16 min/km. Fix: one pricing (planned pace until the sustained speed is trusted), and show "—" while position-only.
5. **The violating card has no numbers** (see E5). "Approve anyway" is a blind choice.
6. **The planner placeholder suggests Tel Aviv places** ("כיכר הבימה, שוק, נמל יפו…", `AssistantChat.tsx:189`) wherever the walker is. Fix: generic examples, or ones near the start.
7. **Stale project docs:** `CLAUDE.md` still says "No Google Places/Routes" and "Leaflet", but the walk map is Google (img21). D's Google option should cite the current decision, not this line.
8. **Basemap clutter:** Google's own POI icons and labels overlap the route line and the stop label (img21). This is controlled by the cloud map style (`mapId`), not code. Owner choice: thin POIs during a walk.

## Phased order

1. **E core:** the single loop builder with access, relax-not-drop, both vias, the error classes, and the honest card (numbers, title, unchecked). Add the stroller chip. Red tests first. This is correctness, and it fixes both chats.
2. **A:** full-screen chrome and the fixed Start row. The owner asked for this first; it is small CSS and JSX.
3. **B plus the small UI items:** the peek ask bar and handle; stop chip, time tag, "עומדים", map right padding.
4. **E preview:** the dashed card line on the map, and the arrows.
5. **D:** chips on the device, the OSM query widened, the fallback line; then Google `public_bathroom` if approved.
6. **C:** markers, after the owner's choice and the generated pin and flag assets.

## Owner decisions (recommendation first)

1. **C, which "point":** the deck's glossy 3D pin for attractions, a flag pin for the finish, and a small cream disc for the start. Or: glowing orange-style dots for all of them (risk: they look like the walker).
2. **B, how to reach the chat:** an ask bar in the peek sheet. Or: a floating chat button on the map, or both.
3. **D:**
   - Chips answer on the device, also for you (no AI call). Or keep the AI for your account.
   - Add a Google `public_bathroom` lookup on tap within the daily cap. Or OSM only.
4. **E, detour allowance:** a loop may be up to 1.5x the out-and-back. Show the loop with its minutes, and offer out-and-back only as the second button. Or keep today's 1.4x.
5. **Stroller mode:** check whether a stroller is in your remembered facts. If it is not meant to be on, remove it. In any case, show the "עגלה ✕" chip.
6. **A:** in full screen, hide the start block and keep a one-line start chip. Or keep the full start block.
7. **E, approving a retrace:** call it "הלוך-חזור" and show it on the map before approval. Or keep "approve anyway" as is.
