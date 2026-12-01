# Phone round 2026-12-01 (b): places on the walk map, a sheet that goes lower, full-screen map, the stroller chip

This is a plan only. Nothing in the repo was changed, and no paid API was called. The only outside lookup was one web search on Fullscreen API support.

- Repo root: `/Users/arielshorpacker/Documents/test/hiking-route-planner-redesign`. Every `src/...`, `tests/...` and `e2e/...` reference below is under it.
- Branch `feat/design-r13-port`, HEAD `9171bdd`. Since `7a4833c` only `AssistantChat.tsx` (+4 lines) and one test changed. Every line I cite was re-checked at `9171bdd`.

## Summary in plain words

1. **Places on the map.** The places layer still exists, but in a walk it is switched off at the start of every walk. That started yesterday (`fb12448`). Its only switch is buried in Details.
   - The star button on the walk map is a different feature. It opens a separate full-screen list with a second map, so nothing appears on the map you're looking at.
   - Your memory is right ("היה כבר"). The Google map used to have two buttons, Top rated and Recommended. Each top-rated pin had a "★ 4.6" label. All of that was merged, then moved off the map, between Oct 24 and Nov 16.
   - The walk already downloads free places along the route (OpenStreetMap and Wikipedia) and never draws them, except the 1–2 being announced.
2. **The sheet won't go down.** "Peek" is the lowest state the sheet has, so a drag down from peek does nothing.
   - Today's commit `3252bec` added the ask bar and the stroller chip to peek. On a real phone, peek now hits its 62% height cap, and the map gets about a third of the screen.
   - The e2e test that guards this runs on a tall screen with no browser bars and no stroller chip, so it can't catch it.
3. **No full-screen map in a walk.** The "full map" button exists only while planning. Google's own full-screen button was turned off on Oct 24.
   - The second button on the walk map (four corner brackets) looks like "full screen" but means "show the whole route".
   - On Android a real full screen is possible. On iPhone Safari it is not, so the base has to be done in CSS.
4. **"עגלה ✕" is stroller mode.** The AI turns it on when you say "stroller" or when a saved fact mentions one. The chip was added today (round E7) so the mode would be visible, but it says only "עגלה".
   - The ✕ quietly switches the mode off for later rebuilds only. The route on screen stays, the planner chat keeps its own stroller pill, and the saved fact stays, so the next chat turns it on again.

---

## 1. Places from our sources on the map (two buttons, on by default)

### What exists, and why you can't see it (PROVEN)

| Fact | Evidence |
|---|---|
| The Google places layer (`GoogleRecommendedLayer`) is mounted on the walk map, but in a walk it follows `ratedWalk`. That is `false` at every walk start and is never saved. While planning it follows `ratedPlan`, which is saved and on by default. | `src/components/planner/WalkPlannerApp.tsx:640-656`, `:646`, `:6148` |
| In a walk, its only switch is in Details, section "מקומות סביבי". The layers button opens Details at the display section, which sits below it. | `WalkPlannerApp.tsx:5804`, `:703-706` |
| The planning map has an on-map "מדורגים" button, gated `!walkMode`. | `WalkPlannerApp.tsx:6087-6108` |
| The walk map's big star is "What's around": a separate full-screen list with a second Google map that covers this one. | `src/components/map/MapGlyphs.tsx:73-77`; `WalkPlannerApp.tsx:6154`, `:6168-6183` |
| The walk downloads free places for every route: one `/api/nearby` scan (OpenStreetMap, Wikipedia, Commons; OSM only, no Google), with a 250 m corridor and a 600 m ring. Only the 1–2 callouts being announced reach the map. | `src/lib/places/nearby-provider.ts:11-15`; `src/lib/walk/walk-cadence.ts:74`; `src/lib/walk/discovery-cadence.ts:130`; `WalkPlannerApp.tsx:3555-3575`, `:3929`, `:6156` |
| What the Google layer shows: one `searchNearby` (20 results), filtered on the device to rating ≥ 4.0, ≥ 25 reviews, top 5 per group. | `GoogleRecommendedLayer.tsx:160-195` |
| Wikidata "notable" places and Traike-user picks are loaded only inside the Google search, and they already use a gold star. | `GoogleRecommendedLayer.tsx:197-259`, `:111-122` |

**Git history** (`git log -S`), which is the "it already existed" part:
- `7a52b6c`: two buttons on the Google map, "Top rated" (Google) and "Recommended" (Wikidata and community).
- `aa5f10b` (2026-10-24): merged into one button.
- `cc694bb` (2026-11-16, "Declutter the live-walk map"): the button left the map for Details. The `★ {rating} ({count})` label next to each top-rated pin was deleted.
- `fb12448` (2026-11-30): the walk starts with the layer off. That was decision A4 in `docs/PLACES-AND-FULLSCREEN-CHAT-PLAN-2026-11-30.md`.

### What the two buttons should be (INFERRED; you confirm)

My reading: one button for "places from our sources" and one for "top rated", with the top-rated places marked by a star. The design below also covers the other reading, that you meant the old Top rated / Recommended pair: the old Recommended sources go into the first button.

| Button | Shows | Google calls |
|---|---|---|
| **"מקומות"** (pin glyph) | During a walk: places on the route already downloaded (named, not already a stop, not dismissed or visited, ahead of the walker; at most 12, notable ones first). Always: Wikidata notable places and Traike-user picks (free). | 0 |
| **"מדורגים"** (star glyph) | Google's top-rated places, as today. Each pin gets a small gold star badge. The rating number appears only when you tap the pin. | as today (see cost) |

- Only top-rated places get a star. Wikidata pins lose their gold star and use the plain "מקומות" pin, so a star always means top rated.
- **Default:** both on, while planning and while walking. One saved choice per button, the same in both. The new keys are `traike.layer.places.v1` and `traike.layer.rated.v1`; the old `traike.topRated.v1` is read once.

### Design details

- **Placement in a walk.** Two glossy pills in a row under the stop chip, on the physical left: `top ≈ safe-area + 52px`, `left-3.5`.
  - This keeps them clear of the button column on the right, Google's logo bottom-left and Google's terms bottom-right.
  - On: forest fill and cream text, like the plan-map button today. Off: paper.
  - When the walker has moved more than 1.5 km from the last search, a third chip "חיפוש כאן" joins the row. Today that button is drawn at top-centre over the stop chip (`GoogleRecommendedLayer.tsx:333-337`).
- **While planning.** The single "מדורגים" button (`WalkPlannerApp.tsx:6087-6108`) becomes the same pair. "מה יש סביבי" stays.
- **Tapping a "מקומות" pin** opens our own small card: name, kind, distance from the route, and "להוסיף להליכה".
  - In a walk, "add" goes through `walkChat.propose` (a chat card plus an ORS dry run; no AI call; `src/lib/hooks/useWalkChat.ts:708-719`). While planning it uses `addMapPlaceToWalk`.
  - **No Google card.** Today, tapping a notable or community pin runs a Google Text Search and loads Google's details card, with no cap (`GooglePlaceCard.tsx:52`; `GoogleRecommendedLayer.tsx:377, 389`).
- **Google pins in a walk** get the same "להוסיף להליכה" through `walkChat.propose` with the `placeId`. Today `onAddToWalk` is `undefined` in a walk (`WalkPlannerApp.tsx:6123`).
- **Duplicates.** A free place that is also a Google top-rated place is shown once, as the Google one. Keep today's rule: in memory only, same name and within 60 m (`GoogleRecommendedLayer.tsx:250`).
- **Stacking.** Stops (350) and finish (345) stay above Google pins (300) and the new free pins (280).
- **Map fit.** `fitPadding` (`src/lib/map/route-overview.ts`) needs about 100 px more top padding on phones so the row doesn't hide the route.

### Google cost (state of record)

| Change | Google calls |
|---|---|
| "מקומות" layer | **0**. The route scan is already paid for (it's free OSM), and Wikidata and community data are free. |
| Tapping a free pin | **Fewer calls.** One Text Search and one details-card load per tap are removed. |
| "מדורגים" on by default in walks | **0** when the walk starts within 1.5 km and 30 min of a planning-map search: the module memory is reused (`GoogleRecommendedLayer.tsx:80-89`). Otherwise **+1 automatic Nearby search per walk start**, inside the existing caps of 3 per session and 6 per day per device (`src/lib/places/nearby-search.ts:12-13`). It never searches again by itself during the walk; it only offers "חיפוש כאן" (`:281-282`). |
| "חיפוש כאן" tap | +1, inside the manual cap of 10 per day (unchanged) |
| Full screen, sheet, stroller | 0 |

- The SKU is Nearby Search with rating fields, so the Enterprise tier (1,000 free a month). Check in Cloud Console.
- The per-device daily ceilings don't change. The open question from last round, the shared 33-per-day quota, still applies.

**Google terms**
- Google pins stay on the Google map only; Leaflet never gets the "מדורגים" button.
- Results stay in memory for 30 minutes.
- Nothing is filtered by point-in-polygon. The "ahead on the route" filter applies only to free OSM and Wikipedia items, never to Google items.
- The new row must not cover Google's logo or terms.

---

## 2. Why the sheet won't go down

### Root cause (PROVEN)

1. **Peek is the floor.**
   - `SheetState = "peek" | "half" | "full"` (`src/components/walk/WalkSheet.tsx:5`).
   - A drag sets `minH` to peek's height (`:149-151`) and clamps to it while moving and on release (`:172`, `:202`). The snap list starts at peek (`:213`).
   - So a drag down from peek does nothing, from the header or from the body.
2. **Peek grew today.** `3252bec` put the ask bar (`WalkHud.tsx:181-191`) and the stroller chip (`:192-202`) into peek, above the deck, the numbers and the credits.
   - From screenshot 28 (INFERRED): deck about 135 px, ask bar 48, chip 36, numbers about 70, credits (two lines) about 32, gaps about 50. That's about 370 px.
   - With browser bars and the 62 px tab bar, the walk section is about 600 px, so peek sits at its `max-h-[62%]` cap (`WalkSheet.tsx:286`). The map gets about 35–38%.
3. **The guard can't see it.** `e2e/walk-sheet-layout.spec.ts:53` asserts peek ≤ 32% at 390×844, with no browser bars, in English and with no stroller mode.
4. **Not the cause.**
   - Pull-to-refresh: the body has `overscroll-contain` and claimed moves call `preventDefault` (`:250-258`); the header is `touch-none` (`:291`).
   - Touch-action is fine, and dragging up works.

### Design: a lower fourth state, "mini"

- `SheetState = "mini" | "peek" | "half" | "full"`.
- **What mini shows:**
  - the compact deck, which already exists and is unused (`WalkTurnDeck.tsx:33-46`): one 44 px line, "התחנה הבאה · name · 14 דק׳"
  - a 44 px chat glyph at its end
  - the credits line, which must stay visible (`MapCredits.tsx` documents the OSM rule: no toggle, no "i" button)
  - About 90–100 px in all, so the map gets about 80%.
- **Gestures:**
  - Drag down from peek: the height may go below peek (content clipped), and releasing nearer to mini snaps to mini.
  - A downward flick from peek goes to mini. A downward flick from half or full stops at peek, so the deck isn't lost by accident.
  - Tapping the mini bar goes to peek. Dragging up from mini works like peek.
  - With no layout (jsdom), one step: a drag down from peek goes to mini.
- **Mini's height** is measured at drag start: 44, plus the credits element's height, plus padding and the bottom safe area. The fallback is 96.
- **Peek stays as you approved it** ("זה סבבה"), minus the stroller chip (section 4).
- **Things that lift the sheet out of mini:**
  - The direction-options card (`sheet` prop, it lives in the body) lifts mini to peek.
  - The off-route card is drawn over the map, so it does **not** lift mini.
  - Today `needsRoom` treats both the same (`WalkHud.tsx:69-72`).

---

## 3. Full-screen map

### Findings (PROVEN)

- **The planning "מפה מלאה" button** is `!walkMode` and phone-only (`WalkPlannerApp.tsx:6077-6086`).
- **Google's own full-screen control** was turned off on 2026-10-24 (`4b1448a`, `src/components/map/GoogleMapView.tsx:274`).
- **The look-alike glyph.** `FitRouteIcon` is four corner brackets plus a curve (`src/components/ui/icons.tsx:168-173`), the second button in screenshot 27.
  - Tapping it zooms out and holds the map off the walker (`GoogleMapView.tsx:192-198`).
  - INFERRED: you tried it as "full screen".
- **The tab bar** (`TabBar.tsx`, fixed, z-1000, 62 px) hides only for the planner chat's full screen (`src/components/shell/AppShell.tsx:103`). `PlannerFrame` always reserves its 62 px (`PlannerFrame.tsx:138`).
- **Browser support** (search, sources below):
  - Android Chrome and Samsung Internet support `element.requestFullscreen()` after a tap.
  - iPhone Safari does not for non-video elements; iPad does.
  - So the base has to be CSS.

### Design: "map mode"

- **Map mode** is the sheet at mini, plus the tab bar hidden, plus `PlannerFrame`'s bottom padding removed, plus the Traike logo hidden. The stop chip, the two place pills and the button column stay.
- **State.** `walkMapFull` lives in `WalkPlannerApp`, because the shell needs it. It is published through the bridge as `mapFull`; `AppShell` hides `TabBar` and passes `bottomBar={!live.mapFull}`. `WalkHud` gets `mapFull` / `onMapFull`, and `"mini"` holds exactly when `mapFull`.
- **Entry:**
  - a new column glyph, `ExpandIcon` (`icons.tsx:186`), labelled "מפה מלאה";
  - dragging the sheet down to mini.
- **Exit:**
  - the same glyph (`CollapseIcon`, "יציאה ממפה מלאה");
  - tapping or dragging up the mini bar;
  - the phone's Back (`useBackToClose(walkMapFull, …, "traikeWalkMap")`);
  - the walk ending.
- **Android bonus, on the glyph tap only:**
  - if `document.fullscreenEnabled`, call `document.documentElement.requestFullscreen({ navigationUI: "hide" })`;
  - a `fullscreenchange` to null leaves map mode, so one Back undoes both;
  - leaving map mode calls `exitFullscreen()`.
  - Not triggered by a drag, so it stays predictable. iPhone is CSS only.
- **New "whole route" icon:** a curve between two dots, no corner brackets, so it no longer reads as full screen.
- **The column must not cover Google's attribution.**
  - With four buttons plus the 48 px star, it already reaches the bottom-right "Map data" line in screenshot 27 (INFERRED from the image). That is a terms problem.
  - **Recommended column:** re-centre, whole route, full map, layers (about 212 px). The "What's around" star moves to the half sheet as a "מה יש סביבי" button next to "פרטים". The star then means only "top rated".
- **Nothing else changes:** the screen wake lock (`useWalkTicker`), GPS, and `--hud-h` publishing (the ResizeObserver follows mini).

---

## 4. "עגלה ✕": what it is and what to do

### Findings (PROVEN unless marked)

- **How it turns on.** The planner AI sets `access` when a stroller is "said now, or in the remembered facts" (`src/lib/assistant/prompt.ts:18`). It rides in the walk's `routeRules` (`WalkPlannerApp.tsx:1800-1802`). Its effect:
  - routes with no steps;
  - a ×1.1 pace (`src/lib/walk/access.ts:24`);
  - surface checks.
- **The chip** (`WalkHud.tsx:192-202`, added in `3252bec` per last round's E7) shows only "עגלה". The meaning is in the aria-label only (`walk-copy.ts:72-73`).
- **What ✕ does** (`turnAccessOff`, `WalkPlannerApp.tsx:1530-1535`): it removes `access` from the walk's rules and from `active-access`, which feeds rejoin, shortcuts, options and the toilet detour. Then it redraws. It does **not**:
  - re-route or re-price the line on screen;
  - say anything to the walker;
  - clear the planner chat's own pill (`AssistantChat.tsx:1188-1201`, its own `walkAccess`; `clearAccess` is sent only from that pill, `:788`);
  - remove the saved fact, so the next chat sets it again.
- **Why it's on for you:** INFERRED. Probably a saved fact about a stroller, or the word in a chat. Last round's screens already had stroller wording. I did not read the database.

### Design (recommended)

1. **Take the chip out of the sheet.** Show the mode as a stroller or wheelchair glyph in the deck's cream square, which today holds the walker glyph (`WalkTurnDeck.tsx:58-60`). It adds no height.
2. **Tap the glyph** to open a one-line popover, "מסלול לעגלה: בלי מדרגות", with "לכבות" and "להשאיר".
   - When the mode came from memory, the line is "זכרתי שיש לכם עגלה" and the first button is "לכבות ולשכוח".
   - It deletes the fact through the same delete that Me → "מה שאני זוכר עליכם" uses (`StandingFactsPanel.tsx`).
3. **Off means off everywhere:**
   - `active-access` gets `subscribe`, and `AssistantChat` listens: its pill clears and `removedAccessRef` is set, so the server chat state is cleared on the next message;
   - a walk notice "מעכשיו בלי מצב עגלה";
   - the current line changes at the next rebuild (no automatic rebuild).
4. **Server.** `/api/assistant` returns `accessFrom: "memory" | "words"`. It is decided in code: no stroller or wheelchair word in this chat's messages (reuse the word list in `src/lib/assistant/effort.ts:4`) and a remembered fact that has one means "memory". No extra model call. Saved with `routeRules`.
5. **Alternative:** no walk indicator at all. Not recommended, because a hidden mode caused last round's loop confusion.

---

## Other problems found nearby

1. **The off-route pill covers the stop chip.** It sits at top-centre, z-700 (`WalkPlannerApp.tsx:6071`), on the same row as the stop chip (`WalkHud.tsx:151`). Fix: in a walk, place it under the pill row.
2. **"חיפוש באזור הזה" also sits at top-centre** (`GoogleRecommendedLayer.tsx:334`). It would collide as soon as the layer is on in walks; fixed by the pill row.
3. **The button column covers Google's attribution** on a short map (screenshot 27). Fixed by the four-button column, plus a test.
4. **Uncapped paid calls when tapping free pins** (`GooglePlaceCard.tsx:52`). Fixed in section 1.
5. **No "add" for Google pins in a walk**, although "What's around" has it. Fixed in section 1.
6. **The e2e peek guard doesn't model a phone** (no browser bars, no stroller mode).
7. **`MAP_ID` falls back to `DEMO_MAP_ID`** (`GoogleMapView.tsx:24`). Check that production has a real Map ID; hiding Google's own business icons (they duplicate our pins in screenshot 27) needs a cloud map style on that ID.
8. **An unidentified button in screenshot 28.** A round dark button at the deck's right edge isn't in our code (grep of fixed round buttons). It is probably a system or browser floating button. Please confirm.
9. **The "מקומות סביבי" section in Details** (`WalkPlannerApp.tsx:5804`) becomes a duplicate. Keep it as two switches, or remove it (decision 3).

## Files to change (all under `/Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/`)

**Sheet and walk screen**
- `src/components/walk/WalkSheet.tsx`: the `mini` state, snap list, clamp, flick rules, mini height.
- `src/components/walk/WalkHud.tsx`: map mode; the compact deck in mini; chip removed from the body; the deck glyph and popover; logo hidden; `needsRoom` split.
- `src/components/walk/WalkTurnDeck.tsx`: the `access` glyph; the chat glyph in the compact variant.

**Map controls and layers**
- `src/components/map/MapGlyphs.tsx`: the full-map glyph; star removed in a walk.
- `src/components/ui/icons.tsx`: new `FitRouteIcon`; stroller and wheelchair glyphs.
- `src/components/map/GoogleRecommendedLayer.tsx`: Google only; star badge; "search here" goes to the row; add-to-walk callback in walks.
- New `src/components/map/PlacesLayerToggles.tsx`: the two pills and the search slot.
- New `src/components/map/RoutePlacesLayer.tsx`: free pins and our card (no Google). Notable and community fetches move here, with the same 1.5 km / 30 min memory and a 60 s gap.
- `src/lib/walk/discovery-loader.ts`: `version` and `subscribe`; a `mapPlaces(alongM, limit)` selector.
- New `src/lib/map/layer-prefs.ts`: the saved choices, default on, migrating `traike.topRated.v1`.
- `src/components/map/GoogleMapView.tsx` and `src/components/map/MapView.tsx` (`MapViewProps`): new props.
- `src/lib/map/route-overview.ts`: top padding for the row.
- `src/components/map/MapOptionsCard.tsx`: two switches, or removed.

**Planner and shell**
- `src/components/planner/WalkPlannerApp.tsx`: layer state replacing `ratedPlan`/`ratedWalk`; the pills on both maps; `walkMapFull`; the bridge; map adds through `walkChat.propose`; off-route pill position; "מה יש סביבי" in half; access popover handlers.
- `src/lib/shell/planner-bridge.ts`: `mapFull`.
- `src/components/shell/AppShell.tsx`: tab bar and `bottomBar` follow `mapFull`.
- New `src/lib/hooks/useBrowserFullscreen.ts`.

**Stroller mode**
- `src/lib/walk/active-access.ts`: `subscribe` and the source.
- `src/components/assistant/AssistantChat.tsx`: listen to it.
- `src/app/api/assistant/route.ts`: `accessFrom`.
- `src/lib/walk/walk-copy.ts`: the strings.

## Build steps, in order

0. **Before coding.**
   - Get your decisions (below).
   - The builder reads `node_modules/next/dist/docs` (AGENTS.md). The only server change is in the `/api/assistant` route handler.
1. **Red tests** (next section). Watch them fail on `9171bdd`.
2. **Sheet mini and peek minus the chip.** No cost, and it unblocks space.
3. **Map mode:** glyph, Back, tab bar, Android full screen, new whole-route icon, four-button column, off-route pill moved.
4. **Layers:** preferences, pills on both maps, free layer, notable/community split out, star badge, walk default on, "search here" in the row, our card, add in walks.
5. **Stroller:** deck glyph, popover, shared off, `accessFrom`, "לכבות ולשכוח".
6. After each step:
   - `npm test`
   - typecheck and lint
   - `npx playwright test e2e/walk-sheet-layout.spec.ts e2e/walk-hud.spec.ts e2e/rtl-walk.spec.ts e2e/walk-chat-map.spec.ts`

All Google and Places calls in tests are mocked. Playwright already stubs `/api/nearby`.

## Tests (red first)

**`tests/walk-sheet.test.tsx`**
- A drag down from peek gives `data-sheet="mini"`.
- Mini shows the compact deck, the credits and the chat glyph, with no numbers and no ask bar.
- Tapping mini gives peek.
- A flick down from full stops at peek.
- The direction card lifts mini to peek; the off-route card does not.

**`tests/walk-hud-ask.test.tsx`**
- No `walk-access-chip` in the sheet body.
- The deck has the stroller glyph.
- A tap shows "לכבות".
- Choosing it calls `onRemove` and shows the notice.
- The memory variant shows "לכבות ולשכוח".

**`tests/map-glyphs.test.tsx`**
- In a walk: four buttons, including "מפה מלאה" with `aria-pressed`, and no "What's around".
- The whole-route icon path has no corner-bracket segment.

**App shell**
- New bridge test: `mapFull` hides `TabBar` and drops the frame padding.
- Back leaves map mode.
- With a fullscreen mock: the glyph calls `requestFullscreen` and a drag does not; `fullscreenchange` to null leaves map mode.

**`tests/rated-layer-searches.test.tsx`**
- Walk start with "מדורגים" on and a planning search within 1.5 km: 0 new `searchNearby` calls.
- Walk start with no memory: exactly 1.
- "מקומות" on and "מדורגים" off: 0 calls.
- Tapping a free pin: `searchByText` is never called.

**New `tests/route-places-layer.test.tsx`**
- Shows only named, not-a-stop, not-dismissed items ahead of the walker, at most 12.
- A Google duplicate is shown once.
- "Add" calls `propose` in a walk.

**`tests/explore-entry.test.tsx`**
- Update it deliberately: the walk now starts with both layers on.
- The planning map has the pair of pills.

**Stroller sync**
- `AssistantChat`: emitting "off" from `active-access` hides `access-pill`, and the next send carries `clearAccess`.
- The assistant route: a stroller fact with no stroller words in the chat gives `accessFrom: "memory"`.

**`e2e/walk-sheet-layout.spec.ts`**
- Add a 360×640 phone-sized case with stroller mode on:
  - peek ≤ 62% and all of it visible;
  - a touch drag from peek goes to mini, and mini ≤ 18% of the section;
  - in map mode the tab bar is gone and the map is ≥ 85%;
  - the column's bottom stays ≥ 28 px above the map's bottom edge.

## Phone checklist

Samsung Internet and Chrome, Hebrew, a real walk; also an iPhone if one is available.

1. **Walk start.** Plan, then start a walk. Within about 2 s both pills are on: cream pins along the route, and colour pins with gold stars. Cloud Console shows no new Nearby request when you planned in the same area just before.
2. **Toggle.** Turn "מדורגים" off and on: the pins hide and come back, with no new request.
3. **Free pin.** Tap a cream pin: our small card appears with no Google card. "להוסיף להליכה" puts a card in the chat.
4. **Moving on.** Walk or pan more than 1.5 km: "חיפוש כאן" appears in the pill row, not on the stop chip.
5. **Drag down.** Drag the sheet down from peek: it becomes the slim bar, the map is about 80%, and the credits are still visible. Tap the bar to get peek back.
6. **Full map.** Tap "מפה מלאה": the tab bar goes. On Android the browser bars hide too. One Back returns to normal. On iPhone the bars stay and the rest works.
7. **Whole-route button.** It no longer looks like full screen.
8. **Google attribution.** At peek, neither the column nor the pills cover Google's logo or terms.
9. **Stroller.**
   - There's no chip in the sheet; there's a stroller glyph on the deck.
   - Tap it, then "לכבות": the notice shows, and the planner chat's pill is gone too.
   - With "לכבות ולשכוח", the fact is gone from "מה שאני זוכר עליכם".
10. **Off route.** The off-route pill doesn't cover the stop chip.
11. **Themes and direction.** Light, dark and RTL.

## Risks (including in this proposal)

- **More on a small map.** Two pills on a map of about 270 px at peek is busy. Map mode is the answer, and the pills are short words.
- **Pins competing with stops.** Up to 20 Google pins plus 12 free ones. The z-order keeps stops on top, and Google's own business icons duplicate ours until a map style hides them.
- **Reverses a decision.** Default-on in walks reverses the 2026-11-30 "walk off unless chosen". The cost stays within the existing caps.
- **Dropping the star button** removes a one-tap way into "What's around". It stays one more tap away, in half.
- **Back on Android.** In browser full screen the first Back exits full screen, not our history entry. That's handled by leaving map mode on `fullscreenchange`, and needs a phone test on Samsung Internet.
- **Mini loses the arrival clock.** The stop chip still shows the finish clock.
- **Name-based duplicate check can miss**, giving occasional double pins. The places stay in memory only either way.
- **Wikidata rate limits.** With the free layer on, more Wikidata calls are possible. The area memory and the 60 s gap cover it; failures stay silent.
- **Existing tests change on purpose:** the "walk starts off" assertions, and `walk-hud-ask`'s chip test.

## Decisions for you (my recommendation first)

1. **What the two buttons mean.** "מקומות" = our free places, including the old Recommended. "מדורגים" = Google top-rated with a star. Or: restore the old Top rated / Recommended pair as it was.
2. **"מדורגים" on by default during walks** (cost above). Or: on while planning, off in walks.
3. **One saved choice for planning and walking**, with the Details switch removed. Or: separate choices, and Details keeps its switches.
4. **"What's around" moves from the map's star to the half sheet.** Or: keep it on the map with a new non-star glyph, and drop the layers glyph instead.
5. **On Android, "מפה מלאה" also hides the browser bars.** Or: CSS only on every phone.
6. **The mini bar has next stop, minutes and a chat glyph.** Or: no chat glyph.
7. **Stroller: a glyph on the deck and a one-tap explanation**, with "לכבות ולשכוח" when it came from memory. Or: no walk indicator at all.
8. **Tapping a free pin opens our card only.** Or: add an explicit "בגוגל" button (one paid lookup per tap).
9. **Hide Google's own business icons during walks with a cloud map style.** Or: leave the basemap as is.

**Your steps:**
- Me → "מה שאני זוכר עליכם": delete the stroller fact if it isn't true.
- Vercel env: confirm `NEXT_PUBLIC_MAP_NOTABLE=1` and `NEXT_PUBLIC_SOCIAL=1` in production. Otherwise "מקומות" has only the route places.
- Cloud Console: confirm the production Map ID isn't `DEMO_MAP_ID`, and whether the browser key shares the 33-per-day quota.

### Critical Files for Implementation
- /Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/src/components/walk/WalkSheet.tsx
- /Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/src/components/walk/WalkHud.tsx
- /Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/src/components/map/GoogleRecommendedLayer.tsx
- /Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/src/components/planner/WalkPlannerApp.tsx
- /Users/arielshorpacker/Documents/test/hiking-route-planner-redesign/src/lib/walk/discovery-loader.ts

Sources:
- [caniuse: Element API requestFullscreen](https://caniuse.com/mdn-api_element_requestfullscreen)
- [Apple Developer Forums: Fullscreen API on a non-video element](https://developer.apple.com/forums/thread/133248)
- [Apple Developer Forums: Allow Fullscreen API for iPhone on DIV elements](https://developer.apple.com/forums/thread/692717)
