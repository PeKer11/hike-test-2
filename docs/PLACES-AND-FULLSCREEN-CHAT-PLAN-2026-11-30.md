Status: plan only (Opus, 2026-11-30), not approved, nothing built.

# Plan report: Traike planner, Task A (rated places / what's around) and Task B (full-screen chat)

In the screenshot state, neither control is on screen, but both are on the page. "What's around" sits above the visible area and the top-rated switch sits below it. On the map itself, outside a walk, there is only "full map". The full-screen chat is doable with no remount and no DOM move, but the chat's sidebar (the `<aside>`) needs its stacking order raised while it is open.

I made no repo edits, commits, builds or live calls. My only check was a headless-Chromium layout probe, run from my scratchpad on a copy of the planner layout: `<scratchpad>/probe/`. No tool output asked me to run or upgrade anything. `AGENTS.md` only says to read the Next.js docs before writing code, and I wrote none.

All file references are in `src/components/planner/WalkPlannerApp.tsx` unless named.

---

## Task A: where "top rated" and "what's around" are, and why the owner doesn't see them

### Findings (PROVEN from code)

**Gates**
- "What's around" button (`:4968-4979`): shown only when not walking, not on Walks/Social, Advanced closed, Google map in use, and on the Plan view. It does not depend on sign-in or on whether a walk is built. It is the first item under the 330px header (`:4894`).
- Top-rated switch (`PlacesSection`, `MapOptionsCard.tsx:59-87`): it disappears entirely on the Leaflet map (`:60`). Since `cc694bb` (2026-11-16) it is never on the map.
- On the Google map, the layers and explore buttons are passed only in walk mode (`:6047`, `:6049`).
- The Google map is used whenever a browser key is set (`DynamicMap.tsx:10-12`). The screenshot shows Google's logo, so production uses it.

**Visibility by screen state**

| State | What's around | Top-rated switch |
|---|---|---|
| Idle, no map (empty chat) | Button visible at the top | Bottom of the page, below the chat, "start over" and the full-map/advanced bars (`:5882`, signed in and idle) |
| Idle, chat places shown (map on top, as in the screenshot) | Button above the visible area | Bottom of the page, below the chat box |
| Walk built, not started | Same as above | Inside the walk panel, after walk settings and "standing facts" (`:5341`, `:5374`, `WalkCompanionPanel.tsx:589-595`) |
| Full map | Hidden: the page is hidden on phones (`:4866`) | Hidden |
| Advanced planner | Hidden (`:4968`) | Bottom of the page (`:5882`) |
| Walking | Star button on the map (`:6049`, `MapGlyphs.tsx:72-76`) | Details sheet, "מקומות סביבי" section (`:5716-5721`). The layers button opens Details one section below it (`:661-664`) |
| Walks / Social tabs | Hidden | Hidden |
| Signed out | Same as signed in | Inside the collapsed "More options" (`WalkCompanionPanel.tsx:584`) |

**Why the screenshot shows neither**
- The chat's orange places make the map show, at 40% of the screen (`:4804`, `:5950`).
- From the screenshot: about 387 CSS px of page remain under the map, and the chat box is about 288px. That matches `clamp(260px, 60dvh-126px, 560px)` (`globals.css:558`).
- The header, the button, the chat title bar and the start row add up to about 520px above the box. So the button can never be on screen while the whole box is visible. The newest commit `88fd488` (`AssistantChat.tsx:559-571`) scrolls the page down to show the whole box, which locks the button out of view. (The measurements are INFERRED from the screenshot.)
- The switch sits below the box. Swipes inside the box never move the page, by design, so it is only reachable by swiping outside the box.

**Is it a regression? (git)**
- `cc694bb` (2026-11-16), "Declutter the live-walk map", removed the floating "Top rated" button from the Google map. It was a deliberate move into Details. The plan map uses the same component, so it lost the button too. I'd call it a side effect on the Plan screen.
- `d544ecc` (2026-11-20) moved the options card: signed-out users got it inside "More options", signed-in users at the bottom (idle) or in the walk panel (walk built). The switch was moved, not removed.
- `67ab015` (2026-11-29) added the "What's around" button and the walk-map star.
- `0cbf67d` and `88fd488` (2026-11-30) added the bigger chat box and the auto-scroll. These only changed what fits on screen, not the gating.

**The two maps share one switch**
- Plan and walk use one `topRated` state and one mounted map (`:638`, `:5720`, `:6045`). Today, "on" in Plan stays on during the walk, which contradicts the accepted "walk map off unless chosen".

### Checking section 2 of `docs/PLANNER-CHAT-BOX-PLAN-2026-11-29.md`

**Confirmed against the code**
- The `false` default at `:638`.
- `!topRated` keeps the map hidden on the idle screen (`:4804`).
- The map stays loaded behind Home/Me (`PlannerFrame.tsx:138`, `AppShell.tsx:76-85`).
- It starts at Jerusalem, zoom 12 (`useMapInteraction.ts:9-16`).
- It searches once each time it is switched on, or when the map becomes ready (`GoogleRecommendedLayer.tsx:214-226`).
- With storage blocked, searches are allowed today (`nearby-search.ts:51-53`).
- Rated pins are at zIndex 300 (`:234`); stops and chat places have no zIndex (`GoogleMarkers.tsx`).
- The pricing math ($0 / $70 / $1,015 a month) checks out.

**Corrections**
1. "A saved choice applies to both maps" contradicts the accepted "walk map off unless chosen". Split the state: the Plan choice is saved; the walk choice is off at every walk start and not saved.
2. "Treat the default centre as not placed" by comparing coordinates fails for someone actually walking in central Jerusalem. Use "the app has placed the camera" instead: the map has been moved, a route fitted, or a position known.
3. A switch on the idle no-map screen can't work: with "on" as the default, it already shows on while nothing is visible. Use a button there ("★ מקומות מדורגים במפה") that turns the layer on and opens the map. The switch in the options card shows the saved choice.
4. The search fires again whenever the map is recreated (`deps [enabled, map, placesLib]`). The day/night toggle probably recreates the map (INFERRED). So every switch-on, including walk → plan, must go through the memory cache.
5. The explore gate is required, not optional: opening explore un-hides the plan map underneath it (`:4804`), so a visibility observer would report the map as visible.
6. Switching off currently clears the results (`GoogleRecommendedLayer.tsx:215-219`). It must hide them instead.
7. **Caps vs the quota of 33 a day:**
   - One device may use 15/40 manual plus 3/6 automatic searches, more than 33 a day.
   - The server assistant also calls `places:searchNearby` (`tools.ts:684`, `walk-turn.ts:220`), with Enterprise rating fields on by default (`google-places-client.ts:15-19`).
   - If both keys are in one Cloud project, one user could use up the day's quota and break the assistant's place search for everyone.
8. Add the files the doc leaves out: a plan-map controls component, `nearby-search.ts` (a separate counter for automatic searches), `GoogleMapView.tsx`/`MapView.tsx` (visible/camera-moved signals) and the tests listed below.

### Implementation steps
1. **State:** `ratedPlan` (saved in `traike.topRated.v1`, on when nothing is saved, off until read), `ratedWalk` (false at every walk start), and `ratedShowsMap` (set only by a switch-on tap this visit). The layer is on when `walkMode ? ratedWalk : ratedPlan`. Replace `!topRated` in `:4804` with `!ratedShowsMap`. Wire the options card to the Plan setter and walk Details (`:5720`) to the walk setter.
2. **On-map controls for the Plan map:** two 44px buttons at the top corner (`:5995-6005`), shown when not walking and on the Google map: a rated-places switch and "מה יש סביבי" (`setExploreOpen("plan")`). This covers idle-with-map, walk built, full map and Advanced.
3. **Idle no-map screen:** keep the big button and add "★ מקומות מדורגים במפה" beside or under it. It sets the layer on and opens the map.
4. **`GoogleRecommendedLayer`:**
   - Gates: visible (visibility observer + visible tab + explore closed), camera placed by the app, zoom ≥13, settled 1.5s, 60s between automatic searches.
   - Memory cache: 1.5km, 30 minutes, same language.
   - Off hides the pins.
   - A pan over 1.5km shows "חיפוש באזור הזה" (manual search).
5. **`nearby-search.ts`:** a `takeAutoSearch()` with its own keys, 3 per session and 6 per day, refusing when storage is blocked. Lower the manual caps per the owner's decision.
6. `GoogleMapView` passes `visible`, `focusTick` and `fitPath` to the layer.
7. **`GoogleMarkers`:** stops at zIndex 350, chat places at 340.
8. Update the tests below.

### Red tests (all fail on HEAD)
- Plan-map controls exist when the map is up (with chat places), in full map, after a walk is built and in Advanced. They are absent in walk mode and on Leaflet.
- The idle screen has the "★" button, and tapping it un-hides the map.
- Counting real `searchNearby` calls:
  - none before the saved choice is read, none with a saved "off", none when hidden, with explore open, before the camera is placed, or below zoom 13
  - exactly 1 on first display
  - 0 on a pan, and the "search here" button shows
  - 1 per button tap
  - 0 when switching back on inside 1.5km / 30 minutes
- Automatic caps are separate from manual ones; blocked storage means 0 automatic searches.
- A walk starts with the layer off even when Plan is on.
- Stop and preview markers carry zIndex 350 and 340.
- Update `tests/explore-entry.test.tsx:42-49` (switch semantics).

### Phone checks (Samsung Internet, signed in)
- In all five Plan states, both entry points are visible without scrolling.
- Tapping the rated switch adds exactly one search in Cloud Console metrics.
- After reloading with "off", no pins appear and no search runs.
- The walk starts with rated places off; the walk-map star still opens explore.
- Rated pins don't cover stops.

### Google cost risks: 11
1. **Default-on done naively:** a Jerusalem search on every app load, even on Home (the doc's design prevents this).
2. **Re-search on every switch-on** or when the map is recreated (walk ↔ plan, theme).
3. **Blocked storage means no app cap** (`nearby-search.ts:51-53`); caps are per device and can be reset.
4. **More visible entry points mean more explore searches:** 1 per open, plus "search here", plus 1 per filter chip with fewer than 3 places (`ExploreScreen.tsx:206-212, 245`).
5. **Text Search on every pin-card open** for notable/community places, with no cap (`GooglePlaceCard.tsx:52`).
6. **Places UI Kit details cards** (`gmp-place-details`) on every card or review view, with no cap (pricing INFERRED).
7. **Dynamic Maps loads:** the plan map on every app open, even on Home, plus a new map per explore open (INFERRED billing).
8. **Server searches on the Enterprise tier by default** (ratings on); the in-process cap of 150 is per serverless instance (`google-places-client.ts:23-25, 73-88`).
9. **Shared quota and free tier:** if the browser and server keys share a project, the 33-a-day quota and the 1,000 free a month are shared, so the assistant can be blocked.
10. **Place Details on the server**, for shared walks and memory names (`getPlaceById`, `places/resolve`).
11. **Google Routes for transit**, only when `TRANSIT_PROVIDER=google`.

---

## Task B: opening the planner chat full screen

### Findings
**PROVEN in the probe (Chromium 151):**
- `position: fixed` inside the aside is not clipped by `overflow-y: auto`, and `container-type: inline-size` (`.tk-planner`, the chat root) does not trap it.
- The aside's `isolate` (`:4860`) does trap stacking order. Even at z-50 the overlay paints under the map and the z-700 "full map" button, until the aside's z-index is raised (z-860 fixed it).
- `PlannerFrame` is a z-900 layer (`PlannerFrame.tsx:138`), so anything inside it stays under the tab bar and rail (z-1000; `TabBar.tsx:32`, `Rail.tsx:23`).

**PROVEN from code:**
- There are no transform, filter, will-change, contain or backdrop properties on the chat's ancestors (grep).
- The inner `relative z-10` wrappers (`:4954`, `:4967`) are nested layers inside the aside.
- In walk mode, the Details aside is `absolute z-[700]` (`:4868`), and the later off-route pill (z-700) and route-order dialog (z-800) would paint over the overlay.
- The auto-reveal climbs to the first scrollable ancestor, which would be the aside, and scrolls it (`AssistantChat.tsx:565-570`). It must be off while full screen.
- The list's scroll effect doesn't run on resize (`:523-551`).
- Next 16's `pushState` patch keeps custom state keys, and the popstate handler restores the same URL (`node_modules/next/dist/client/components/app-router.js:61-71, 128-141, 286-296`). `ExploreScreen` already uses this for Android back (`ExploreScreen.tsx:78-95`).
- `WalkSheet` already listens to `visualViewport` resize (`WalkSheet.tsx:146`).

### Design and steps
1. **State and props:** `chatFull` lives in WalkPlannerApp, passed to `AssistantChat` (`:5140`) as `fullScreen` / `onFullScreenChange`. It is a CSS toggle in place, with no portal and no DOM move, so the chat never remounts. Draft, pending reply, dictation, images and saved chats all survive.
2. **Entry and exit:** a 44px icon button at the end of the chat's title bar (`:797-834`), labelled "צ׳אט במסך מלא" / "יציאה ממסך מלא", using the existing expand/collapse icons. Exit by the same button, Android back, or Esc on desktop. Focus returns to the button on exit. While full, the chat root gets `role="dialog"` and `aria-modal`.
3. **CSS `.tk-chat-full` on the chat root:**
   - `position: fixed; inset-inline: 0; top: var(--tk-vv-top, 0); height: var(--tk-vv-h, 100dvh); margin: 0; z-index: 50; display: flex; flex-direction: column;`
   - `padding-top: env(safe-area-inset-top)`; the composer bottom gets `max(8px, env(safe-area-inset-bottom))`.
   - The box becomes `flex: 1 1 0; height: auto; min-height: 0`, overriding the clamp. The 1px `::after` containment and `overscroll-behavior: contain` stay.
   - At ≥1024px, `inset-inline-start: 72px` (the rail). At ≥768px, a centred column of at most 720px.
   - Logical properties throughout, so RTL works.
4. **Keyboard:** a small hook, active only while full, that sets `--tk-vv-top` and `--tk-vv-h` from `visualViewport.offsetTop` and `.height` on resize and scroll. This works whether the browser shrinks the page or only the visible area. `dvh` does not follow the keyboard.
5. **Stacking:** while full, the aside gets `z-[860]` in both Plan and walk modes. This puts it above the map, "full map", explore (750), the off-route pill and the dialogs (800).
6. **Auto page-scroll:** `revealWhenStill` returns early while full, and entering full clears any pending timer.
7. **Scroll positions:**
   - Save the aside's `scrollTop` on enter and restore it on exit.
   - On exit, pin the list to the bottom if it was at the bottom (`atBottomRef`). Growing the box already keeps the bottom message aligned.
8. **Android back:** a generic hook in `src/lib/hooks`. Entering pushes `{traikeChatFull: true}`; popstate closes. Closing from inside calls `history.back()` only if the top entry is ours. `ExploreScreen` stays untouched.
9. **Tab bar:** per decision B1, the planner publishes `chatFull` through the bridge (`:1193`), and `AppShell` (`:103`) hides `TabBar` while it is set.
10. **Auto-close:** full screen closes when a walk starts or ends, the view changes, Walks/Social opens, walk Details closes, full map or explore opens, or a place link is tapped. The place-link case exits first, then focuses the map.
11. **Walk-mode re-plan chat:** it is the same `AssistantChat` inside walk Details, so it gets the same control. Exit returns to Details with the chat open. The sheet's separate "Ask" chat (`WalkChatBox`) is not included.

### Red tests
- The title bar has the full-screen button; clicking it adds `tk-chat-full` and `role=dialog`.
- **No remount:** the same box DOM node, the draft text and the messages before and after, and the chats load (`refreshChats`) called only once.
- A swipe ending in the box while full does not call the aside's `scrollBy` (mocked rectangles).
- `pushState` is called with `traikeChatFull`; popstate exits; the button exit calls `history.back` once.
- In WalkPlannerApp, the aside has `z-[860]` while full, and full closes on walk start or view change.
- The list is pinned to the bottom on exit.
- `TabBar` is hidden while the bridge says `chatFull`.
- Playwright on a harness page: the overlay fills the viewport, and the point over the map hits the chat.

### Phone checks (Note 9 Samsung Internet and Chrome; Tab S6 both ways)
- Full screen paints over the map and the "full map" pill.
- With the keyboard open, the composer sits right above the keyboard, the header stays visible, and send works in one tap.
- Android back exits full screen without leaving the app.
- Exit restores the page position, with the last message visible.
- Mid-walk, GPS keeps updating while full, and back returns to Details.
- The title bar with the new button lays out in RTL at 360px.
- Landscape with the keyboard open.
- Dictation continues, and a pending reply arrives while full.

---

## Unverified
- Whether Samsung Internet shrinks the page or only the visible area for the keyboard. The design handles both.
- Whether Samsung's Chromium version also leaves `container-type` untrapped. The probe was Chromium 151.
- Which Cloud project each key is in, and which metric the quota of 33 limits.
- Billing for a hidden map and for the UI Kit cards.
- Whether the day/night toggle recreates the map.
- Whether the `/app` viewport inherits `viewportFit: "cover"` from the root.

## Other problems found
1. **Explore's bottom sheet is probably under the tab bar on phones.** `ExploreScreen` is `fixed inset-0 z-[750]` (`ExploreScreen.tsx:264`) inside PlannerFrame's z-900 layer, so the tab bar paints over its bottom 62px. The stacking is proven in the probe; the visual result needs a phone check.
2. `takeSearch` counts a search before the call, so a failed call uses up the cap. A quota error shows "couldn't load" instead of the limit message.
3. The session cap shows the "today's limit" line.
4. The app's day counter resets on the UTC date, while Google's quota resets at midnight Pacific.
5. `fetchGoogleNearby` (`google-nearby.ts`) has no callers.
6. The walk-map layers button opens Details below the "places" section (`:661-664`).

## Owner decisions (my recommendation first)
- **A1 Plan-map controls:** two buttons on the map (rated switch + "מה יש סביבי"), or one layers button with a small menu.
- **A2 Idle no-map screen:** add the "★ מקומות מדורגים במפה" button next to "מה יש סביבי", or leave the switch at the bottom only.
- **A3 Caps vs the quota of 33:** first check in Cloud Console which project each key belongs to and what metric the 33 limits.
  - My recommendation: give the browser key its own project or quota, and cut the per-device manual cap to about 10 a day.
  - Otherwise: raise the quota and set a budget alert.
- **A4 Walk choice:** reset at each walk and not saved, or saved like the Plan choice.
- **A5 Settings switch:** keep the options-card switch as its settings home, or remove it to avoid duplicates.
- **B1 Tab bar:** hide it while full screen, or keep it, with the overlay stopping above it and closing on tab navigation.
- **B2 Entry button:** in the chat title bar, or a corner button on the box.
- **B3 Map actions:** leave full screen on a place-link tap but stay after a route is built, or always leave.
- **B4 Tablet:** a centred column of at most 720px, or edge to edge.
- **B5 Persistence:** don't remember full screen across reloads, or remember it.
