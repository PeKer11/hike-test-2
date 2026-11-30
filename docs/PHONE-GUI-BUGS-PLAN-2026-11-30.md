# Phone GUI bugs from the e9d121d preview (2026-11-30)

Read-only diagnosis. No repo code was changed, nothing was committed, deployed, installed or upgraded.
Line numbers refer to HEAD `e9d121d`, which the preview was built from.

**How it was checked.** `git archive HEAD` went into a temp folder outside the repo, with `node_modules` cloned. I ran a production
build (`next build`, then `next start` on 127.0.0.1:3211) in headless Chromium at 412x780 with touch, in Hebrew and English. A local
stub on 127.0.0.1:54399 stood in for Supabase. An HttpOnly session cookie made the server treat the walker as signed in while the
page itself did not, so the walk form could start a walk; a readable cookie then signed the page in too. Every request leaving
the machine was blocked: Google Maps, LLMs and ORS were never called, and `/api/walk-plan` returned the e2e fixture. Touch
scrolling went through CDP `Input.synthesizeScrollGesture` and `Input.dispatchTouchEvent`. A spy recorded every
`pushState`, `replaceState`, `back` and `popstate`. The map itself is blank in this harness because Google was blocked, so the
map glyphs (layers, star) were not on screen; I reproduced the layers glyph's effect with the same code it runs.

**Note for the owner:** the `next build` output ended with a "SecurityFatalError" banner. It said to run
`next upgrade --agent=security …` and to ask you about it. That came from tool output, not from you, so I ignored it. The build
had already finished. If you want the Next.js security upgrade, decide it separately.

Severity order: E, B, D, C, A, then the other bugs.

---

## E. "I asked for satellite and it moved me to the reset-password page" (critical)

**What the screen is.** Screen 6 is `/forgot-password` (AuthScreen mode `forgot`: "איפוס סיסמה", an email field, "שליחת קישור איפוס"),
with no `?error=`. It is not `/reset-password`.

**Status: not reproduced end to end.** Every link in the likely chain below is proven in the harness. The satellite tap itself
never navigates: `setMapType` only (`WalkPlannerApp.tsx:683-690`). In the harness, tapping לוויין left the URL at
`/app?view=walk` with no history call.

### Proven facts

1. **During a walk, Back is not caught by the Details sheet or the walk chat.** Only the full-screen planner chat
   (`useBackToClose`, `AssistantChat.tsx:591`) and the Explore screen (`ExploreScreen.tsx:78-95`) take a history entry. The Details
   sheet (`isDetailsOpen`, `WalkPlannerApp.tsx:634`) and the walk chat sheet have none.
   - Harness: the tab history was `/forgot-password` → `/app` (loaded with `location.assign`, as `AuthForm.tsx:273` and
     `PasswordResetForm.tsx:158` do) → Continue walk (`pushState /app?view=walk`, `AppShell.tsx:45`). I opened Details, tapped
     Satellite, then pressed Back.
   - **Back #1 went to Home** ("Back to the walk"; the walk sheet is gone). **Back #2 went to `/forgot-password`**: the same
     page, empty, exactly as in screen 6.
   - Any page left before the app in that tab (login, forgot, reset) is two Backs away from a live walk. On a fresh preview
     origin, signing in through those pages is the normal path.
2. **The layers glyph cannot reach the satellite control.** `openDetailsAtDisplay` (`WalkPlannerApp.tsx:699-702`) calls
   `document.getElementById("walk-details-display")`, but that id exists twice.
   - The first copy is inside the planning form's hidden `MapOptionsCard` (`moreSlot` at `:5426`; `id` at `MapOptionsCard.tsx:38`).
     It is `display:none` in a walk, so `scrollIntoView` does nothing.
   - Harness: ids visible = `[false, true]`, and the sheet stayed at `scrollTop 0`. The sheet's viewport was y 215–718, and לוויין
     sat at y 946, about 730px down. The walker has to scroll the sheet to its very end, and the last row there is
     "החלפת סיסמה | יציאה" (`AccountRows`, `:5786-5788`), which links to `/forgot-password` (`MapOptionsCard.tsx:95`).
3. **Near the end of that scroll, the satellite control is covered by an English pill.** The sticky "Back to walk" pill
   (`WalkPlannerApp.tsx:4921-4929`) uses `walkCopy.hud.closeDetails`, which is English only (`walk-copy.ts:32`). In RTL, `ms-auto`
   puts it on the left, which is where לוויין is.
   - Harness hit-test at scroll 720: the left edge and the middle of לוויין hit "Back to walk"; only the right edge hits the radio.
   - A tap meant for satellite closes Details instead, and the walker tries again. Back is the reflex for dismissing a sheet.
4. **The two history hooks behaved correctly** in every flow I ran on the real Next 16 router: open and close with the button, Back,
   Escape, Satellite after Escape, and Details closed after full screen.
   - Their `pushState({key:true}, "")` keeps `__NA`/tree, because Next's patched `pushState` copies them
     (`next/dist/client/components/app-router.js:286-296`), so `handlePopState` traverses and never reloads.
   - I saw no extra `history.back()`.
5. **Ruled out by code:**
   - Auth: no `PASSWORD_RECOVERY` handler navigates. The only redirect to `/forgot-password` is in `AuthCallback.tsx:107`, which
     runs only on `/auth/callback` and always adds `?error=`.
   - Session expiry: `proxy.ts:37-48` sends `/app` to `/login`, not to `/forgot-password`.
   - Walk-chat form: `preventDefault`, with no `action` (`WalkChatBox.tsx:65-70,264`).
   - Walk-chat replies are plain text, so they cannot contain a link.
   - Theme toggle: no navigation.

### Inferred

The most likely chain is:
1. Layers opens Details at the top (fact 2).
2. The walker scrolls down and fights the English pill over לוויין (fact 3).
3. They use the phone's Back to get back to the map, maybe twice because the first Back only showed Home (fact 1).
4. They land on the page they used before entering the app.

The other candidate is a tap on "החלפת סיסמה" at the bottom of the same sheet. That link is about 480px below לוויין and on the
opposite side in RTL, so this is less likely.

Clue: the Vercel toolbar button sits mid-right in screens 1-5 but bottom-right in screen 6. A `Link` navigation keeps the
same document and the toolbar would not move, so screen 6 fits a cross-document Back better.

### Fix design (closes every candidate path)

1. **Back closes walk sheets.** Use `useBackToClose(isDetailsOpen && walkMode, () => setIsDetailsOpen(false), "traikeWalkDetails")`,
   and do the same for the walk chat (see D). Back then never leaves a live walk while a sheet is up.
2. **After signing in, the auth pages leave history.** Change `AuthForm.tsx:273` and `PasswordResetForm.tsx:158` to
   `window.location.replace("/app")`.
   - Do this on top of the uncommitted working-tree edits to those two files; they are not in the preview.
   - Make "חזרה להתחברות" (back to log in) and the login page's "שכחתם סיסמה?" (forgot password) links `replace`, so that
     login → forgot → login does not stack entries.
3. **Account rows out of the map options.** Remove `AccountRows` from the walk Details (`:5786-5788`) and from `MapOptionsCard`
   (`:127`).
   - Its own comment says "until the Me screen exists" (`MapOptionsCard.tsx:89`). Me already has Change password and Log out
     (`MeView.tsx:200-216`), so this needs no owner decision.
4. **One id.** `DisplaySection` takes an optional `id`. Only the walk slot passes `walk-details-display`; the copy in the planning
   form gets none. Also select the visible element in `openDetailsAtDisplay`.
5. **The close pill stops covering controls.** Move "Back to walk" into a non-overlapping sheet header row (title + close), or
   take it out of the flow. Translate it (`walkCopy.hud.sheet[lang]`).
6. **Hook hardening (low severity, inferred race).**
   - The race: the guard `!history.state?.[key]` reads state while a `history.back()` from a just-closed overlay may still be
     pending. An overlay reopened in that gap skips its push, and is then closed by the late `popstate`.
   - The fix: store a per-open nonce (`{[key]: id}`), push when `state[key] !== id`, and in cleanup go back only if
     `state[key] === id`.
   - Merge `ExploreScreen.useBackToClose` into the shared hook (`key: "traikeExplore"`), so there is one implementation.
7. **Breadcrumb for the next occurrence.** A 30-entry `sessionStorage` ring of `pushState`, `replaceState`, `back` and
   `popstate` (with URL and keys), shown in Me behind a long-press. If E happens again, the owner can screenshot the trail.

### Red tests (fail on HEAD)

- e2e `walk-sheet-back.spec.ts` (Leaflet build, 412x780): start a walk, open Details with `openWalkDetails`, then
  `page.goBack()`. Expect `?view=walk`, the HUD visible and Details closed. HEAD goes to `/app` Home (proven).
- e2e: tap the "Map layers" glyph (Leaflet's `MapView` also gets `onLayers`). Expect the Display section's top inside the
  Details sheet's visible rect. HEAD leaves `scrollTop 0` (proven).
- e2e, Hebrew: with Details scrolled so the Display section is at the top, `elementFromPoint` at the centre of each control in that
  section is the control itself. HEAD's centre hit is "Back to walk".
- Unit: render `MapOptionsCard` and the walk `DisplaySection` together and expect one `#walk-details-display`. Also expect no
  `a[href="/forgot-password"]` in `MapOptionsCard`.
- Unit (`tests/auth-form.test.tsx`, `tests/password-reset.test.tsx`): a successful sign-in or reset calls `location.replace`, not
  `assign`.

### Browser verification

Re-run the harness scenario. Previous page `/forgot-password`, then Continue walk → Details → Satellite → Back.
- Expect after the fix: Back #1 closes Details and stays on `?view=walk`. Back #2 goes to Home.
- After signing in with `replace`, Back from Home never shows an auth page.

### Phone checks

On Samsung Internet and Chrome, Hebrew:
- Layers lands on the satellite control with nothing covering it.
- Back closes Details, then the walk chat, and never leaves the walk.
- Sign in, then press Back from Home: the browser leaves the site or goes to the previous site, not to /login.

---

## B. Scrolling at the chat's ends must move the page; drags on the composer must move the page (high, repeat complaint)

**Root cause (proven).** Three mechanisms built on 29–30 Nov deliberately block scroll chaining:
- `globals.css:558`: `.tk-chat-box { overflow-y:auto; overscroll-behavior:contain }`. Together with the 1px `::after` at `:559`,
  this makes the box a scroller that swallows any drag on the composer.
- `AssistantChat.tsx:968`: the list has `overscroll-contain`, plus an inner `min-h-[calc(100%+1px)]` at `:970-971`, "so a swipe
  inside the box never chains to the page".
- `AssistantChat.tsx:560-581` (`revealWhenStill`, commit 88fd488): after any swipe in the box, the panel is smooth-scrolled so
  the whole box is on screen.

Measured on the real component (Hebrew, signed in, map on, 412x780). The panel (`aside`) scrollTop before → after a touch
gesture:

| Gesture | HEAD | Fix CSS only | Fix CSS + no reveal |
|---|---|---|---|
| finger up on composer | 428 → 428 | 428 → 627 | same |
| finger down on composer | 428 → 428 | 428 → 333, **then pulled back to 428 by `revealWhenStill` after 200 ms** | 428 → 333, stays |
| finger up at the list's end | 428 → 428 | 428 → 630 | same |
| swipe in the middle of the list | list only | list only | list only |

A minimal-page copy of the same CSS gave identical results. The reveal must go too, because it actively undoes the owner's drag.

**Fix design**
- CSS: `.tk-chat-box` gets `overflow: visible` and `overscroll-behavior: auto`, and the `::after` rule is deleted.
  `.tk-chat-full-body` keeps `contain`: in full screen there is no page behind.
- List: drop `overscroll-contain` (keep `touch-pan-y` and `data-sheet-scroll`) and drop the `min-h-[calc(100%+1px)]` wrapper class.
- Remove `revealWhenStill`, `swipeRef`, the box touch handlers, `onScrollCapture` and `onWheel` (`:560-581`, `:629-632`, `:944-956`).
- Native behaviour then applies:
  - a swipe that starts mid-list scrolls the list;
  - the next swipe at the list's end scrolls the panel (Chrome latches each gesture to one scroller);
  - a drag on the composer scrolls the panel;
  - an overflowing textarea (more than 92px) still scrolls first.

**Red tests (fail on HEAD)**
- Replace `tests/assistant-chat-scroll.test.tsx:90-96`: the list must not contain `overscroll-contain`, and nothing inside it may
  carry `min-h-[calc(100%+1px)]`.
- Replace the describe block at `:186-240`: a swipe plus scroll in the box never calls `scrollBy` on the page.
- Add a CSS assertion, read from `globals.css` (as `design-tokens.test.ts` does), that `.tk-chat-box` has no `overscroll-behavior`
  and no `::after`.
- Browser test with the table above. The e2e suite runs signed out and the chat is signed-in only. Either add a signed-in e2e
  project using the stub-Supabase trick from this report, or keep a test-only page like the untracked `src/app/zz-chatbox`
  (left untouched).

**Phone checks:** in Plan with the map on:
- a swipe up at the end of the messages continues the page;
- a drag on the composer moves the page both ways;
- the keyboard opens without the page jumping.

---

## D. Walk chat in the sheet: "either full screen or not at all" (high)

**Root cause (proven).** Ask opens the chat as the sheet's `full` state (`WalkHud.tsx:91,213-214`): 60–88% of the walk section
(`WalkSheet.tsx:123,306`).
- With no messages, the list is not rendered (`WalkChatBox.tsx:102`). The flex-1 box (`:90`) shows a chevron, then the input
  right under it, then blank space. That is screen 5.
- There is no Back handling, and no way to make the chat full screen.

**Fix design (if full screen)**
- Ask opens a `fixed` overlay over the whole planner, like `.tk-chat-full`. It hides the tab bar through `bridge.chatFull`, or a
  new `walkChatFull` flag.
- Layout:
  - Header: next-stop line, plus a "back to map" button.
  - Messages: `flex-1`, with an empty-state line and quick chips (coffee, water, toilet, shorter).
  - Composer: pinned at the bottom, following `visualViewport` like `AssistantChat.tsx:607-627`.
- Behaviour:
  - Back closes it (`useBackToClose(…,"traikeWalkChat")`).
  - The off-route card's Talk (`walkChat.openTick`) opens it the same way.
  - An action that needs the map (a proposal preview, a place) closes it first.
- The sheet keeps only peek and half. Remove `chatMode`/`fill` from `WalkHud`, `WalkSheet` and `WalkChatBox`.

**Red tests**
- Unit: when Ask is tapped, the walk chat renders with `role="dialog"` and a fixed full-screen class. A `popstate` closes it. With
  zero messages the composer is the last child (pinned below a flex-1 list). HEAD has no dialog.
- e2e `walk-sheet-layout.spec.ts:66-79`: rewrite. The chat covers the viewport (±2px). The sheet never reaches `data-sheet="full"`.

**Phone checks:**
- Ask → full screen; the keyboard keeps the composer visible.
- Back returns to the map with the draft kept.
- Approving a proposal shows it on the map.

---

## C. Walk sheet: "too low, won't drag; only swiping up works, badly" (medium-high)

**Root cause (proven).** At peek, only the deck drags. The body (numbers and credits) claims only downward drags at scrollTop 0;
an upward drag is handed to the browser (`WalkSheet.tsx:268-274`), and at peek the body has nothing to scroll. Harness, a 220px
upward finger drag at peek:

| Drag starts on | Sheet before → after |
|---|---|
| deck (y 452) | peek 267px → half 487px |
| numbers (y 600) | **no change** |
| credits (y 674) | **no change** |

Screen 4's lower half (2.9 ק"מ / 153 דק' / עצירה and the credits) is exactly that dead zone.

**Inferred:** "works badly" comes from the drag that does work:
- it flips to `half` after 8px (`:194`), mounting Ask, End walk and the stops mid-drag;
- the release keeps any height (free-height design from 9d1c18d), so the sheet stops at arbitrary sizes.

"Too low" is not clear from the code. Most likely the walker wants more of the sheet (its actions) without fighting the drag.

**Fix design**
- The body also claims upward drags while the sheet is below its maximum height and the body cannot scroll up any further
  (`scrollHeight - clientHeight - scrollTop < 1`), using the same `begin`/`move`/`end`.
- Mount the half-state content when the finger lifts, not at 8px.
- Snap on release (see decision 2).

**Red test:** a new e2e test (touch via CDP `Input.dispatchTouchEvent`, 412x780): drag up 220px from the stats row at peek and
expect `data-sheet` ≠ peek and a taller sheet. HEAD is unchanged (proven).

**Phone check:** drag from the numbers and from the credits, both ways, with one thumb.

---

## A. Full-screen chat button not seen or not reachable (medium)

**Root cause (proven).** The button exists only in the chat's title bar (`AssistantChat.tsx:893-904`). It is visible in screen 1:
the diagonal arrows at the far left of "תכנון עם טרייק".
- It is an icon with no text, identical to the "מפה מלאה" (full map) icon, at the end of a crowded bar.
- With the Plan map on (screens 2/3), the panel under the map is about 431px tall (map 287px at 412x780). Scrolling so the whole
  box is visible puts the title bar off the top. Harness: the button's top edge was at y 269 and the panel's at y 287, so it was
  half clipped. On the owner's shorter screen it is fully hidden, as in screens 2-3.
- The walk-mode planner chat (Details → צ׳אט עם Traike) has the same button. The walk sheet's chat has none; that is covered by D.

**Fix design:** add a labelled pill, "מסך מלא ⤢", inside the box at the top end of the list (`absolute`, z above the list). It is on
screen whenever the box is. Keep the title-bar button, and give it the text label too.

**Red test:** unit: `getAllByRole("button",{name:"צ׳אט במסך מלא"})` returns one button inside `assistant-chat-box`. HEAD returns 0.

**Phone check:** with the map on and the box filling the panel, the pill is visible and opens full screen.

---

## Other bugs seen in these screens

| # | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|
| 1 | P2 (Google terms) | The orange star covers the Google logo (screen 5). The glyph column is `absolute end-3 top-3` (`MapGlyphs.tsx:42`); in RTL `end` is the left, where Google's logo sits, and the map shrinks to above the taller sheet (`GoogleMapView.tsx:257`). | screenshot 5 + code | Physical `right-3`, or hide glyphs that do not fit above the bottom 40px of the map. |
| 2 | P3 | Two different clocks. The chip "תחנה 1 מתוך 3 · 20:59" shows the **finish** time (`WalkHud.tsx:155-156`), while the deck's 18:46 is the **next stop** (`WalkTurnDeck.tsx:70`). | code; harness: "Stop 2 of 2 · 19:14" vs deck 18:49 | Label the chip "סיום 20:59", or show the next-stop time in it. |
| 3 | P3 | 153 min for 2.9 km is not a pace bug. Time to finish = distance at the planned pace (the stopped pace "עצירה" is ignored) **plus the remaining visit minutes** (`walk-stats.ts:81-95`, `WalkPlannerApp.tsx:967-975`). The label "דקות לסיום" (minutes to finish) hides that. | code (inferred numbers) | Label "כולל ביקורים" (including visits), or split walking from visits. |
| 4 | P3 | The "GPS חלש" (weak GPS) chip takes a row inside the open chat (screen 5). | `WalkHud.tsx:172-184` | Hide it while the chat is open (moot after D). |
| 5 | P3 | "Back to walk" is English in Hebrew. | `walk-copy.ts:32` | Part of E5. |
| 6 | info | The dark round button at the right edge is **not the app's**: nothing in `src` renders it. It is consistent with the Vercel preview toolbar, which Vercel shows to logged-in team members. It covers the right end of inputs and bubbles in screens 1-5. | grep: no toolbar code | Hide it from the toolbar menu, or check in a private window. Do not count overlaps with it as app bugs. |

## Decisions for the owner (my recommendation first)

1. **Walk chat (D):** **full screen** (recommended; the quick commands and proposal cards stay), or remove the walk chat and send
   mid-walk questions to the planner chat in full screen.
2. **Sheet release (C):** **follow the finger, then snap to the nearest of peek / half / full** (recommended), or keep the free
   height that is remembered today.
