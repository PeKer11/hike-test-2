# Walk sheet drag + GPS debug overlay: plan (2026-11-29)

Branch `feat/design-r13-port`. Read-only investigation. Nothing here is built yet.

---

## Part 1: GPS debug overlay keeps showing

### Where it lives
- `src/lib/geo/gps-debug.ts:211-231`, `isGpsDebugOn()`.
- Read by `src/components/map/GpsDebugLine.tsx` (the black monospace line, `data-testid="gps-debug-line"`), which is mounted in both `GoogleMapView.tsx:199` and `MapView.tsx:215`.
- Also read by `MapMarkers.tsx:117` and `GoogleMarkers.tsx:74`, which add lat/lng to stop popups.

### Root cause: the flag is persisted
```ts
if (new URLSearchParams(window.location.search).get("gpsdebug") === "1") {
  latched = true;
  sessionStorage.setItem("traike.gpsdebug", "1");   // <- persisted
  return true;
}
if (sessionStorage.getItem("traike.gpsdebug") === "1") { latched = true; return true; }  // <- read back
```
Once the page opens with `?gpsdebug=1`, the flag goes into **sessionStorage**. sessionStorage lasts as long as the tab, so the overlay survives reloads and new visits without the param. On an Android installed PWA or a long-lived Chrome tab, that can mean days. No localStorage or cookie is involved (searched `src`). The manifest has no `start_url` containing the flag.

### Fix (one file plus tests)
In `gps-debug.ts`:
1. Remove both `sessionStorage` lines (the `setItem` and the `getItem` branch).
2. Keep the module-level `latched` variable. It only lives for one JS page load, so it still covers the original reason for it: client-side navigation drops the query string. A full reload without the param turns debug off.
3. On first call, run `try { sessionStorage.removeItem("traike.gpsdebug") } catch {}` once. This clears the stale key already on the owner's phone. It is harmless otherwise and can be deleted in a later release.
4. Update the doc comment: "on for this page load only when opened with `?gpsdebug=1`; never persisted."

No hidden gesture. The query param is enough, and a gesture adds code and the risk of opening it by accident. If the owner wants one later, use 5 quick taps on `walk-logo` that set `latched = true` for that page load only.

### Tests (`tests/gps-debug.test.ts`, vitest/jsdom)
- `?gpsdebug=1` in `window.location` makes `isGpsDebugOn()` true, and `sessionStorage.getItem("traike.gpsdebug")` stays null.
- With `sessionStorage` pre-set to `"1"` and no param, it returns false, and the key has been removed.
- `latched` is module state, so reset it with `vi.resetModules()` plus a dynamic `import()` per test, or export a `__resetGpsDebugLatchForTests()`. Prefer `resetModules`.
- To check on the phone: open the walk once with `?gpsdebug=1` (line shows), then reload the URL without it (line gone).

---

## Part 2: Bottom sheet drag and scroll

### Files involved
- `src/components/walk/WalkSheet.tsx` (101 lines): the sheet, its header (deck + handle) and its scrolling body.
- `src/components/walk/WalkHud.tsx`: owns `sheetState` (`peek|half|full`), decides which content each state renders, and publishes `--hud-h/--hud-o/--hud-w` through a ResizeObserver (lines 90-123).
- Consumers of `--hud-h`: `GoogleMapView.tsx:251` (the map container's `bottom`, so **the Google map resizes whenever the sheet height changes**), `MapView.tsx:205`, `globals.css:461,478,482`, `OffRouteCard.tsx:110`.
- Nested scroller: `WalkChatBox.tsx:105` (`max-h-[min(15rem,32dvh)] overflow-y-auto overscroll-contain touch-pan-y`). Horizontal carousel: `DirectionOptionsSheet.tsx:67`.

### Diagnosis (why it feels bad)
1. **The sheet does not follow the finger.** There is no `pointermove`. The header records `startY` on pointerdown, and only on pointerup does it step one state (`|dy| >= 24`). During the drag nothing moves, and on release the height jumps with no transition. This is the main reason it is "not smooth".
2. **Fixed steps only, and they are odd.** Height comes from content, clamped by `max-h-[62%]` (peek), `max-h-[45%]` (half) or `max-h-[62%]` (full). Half has a *lower* cap than peek, and a long drag still moves only one step. Free resizing is impossible.
3. **A height change resizes the map.** The ResizeObserver writes `--hud-h` on every size change, and the Google map container's `bottom` follows it. A naive per-frame drag would therefore resize the Google map every frame (relayout + tile work). This is the jank risk on Note 9 / Tab S6 and must be designed around.
4. **The drag zone is the whole header, and the header is the big brown deck** (`touch-none`, `pt-8`, 54px number). A touch that starts on the deck can never scroll. Tapping anywhere on the deck toggles the sheet (`onClick={tap}` on the header). It feels like the sheet "fights" the finger.
5. **Body scroll is mostly correct but often has nothing to scroll.** `walk-sheet-body` already has `overflow-y-auto overscroll-contain`, but its height comes from content. In peek, the content usually fits, so a swipe on the body does nothing. It neither scrolls nor resizes the sheet, because there is no drag from the body. This is likely the "sometimes it doesn't scroll" report. The other case is the nested chat list (its own scroller inside the body scroller): a swipe that starts in the chat list scrolls the list, then hits its end and stops (`overscroll-contain`), so the outer body does not scroll.
6. **Viewport changes.** The caps are percentages of the map section. When Chrome's URL bar shows or hides, the section height changes and the sheet jumps. `32dvh` on the chat list moves too.

What is fine already: pointer capture on the header, `touch-none` on the header (needed so the browser does not pan), and `overscroll-contain` on the body.

### Design (minimal)
Separate **height** from **content mode**:
- `collapsed` = today's peek content (deck + numbers + credits).
- `expanded` = today's half content (Ask, End walk, coming up, Details), plus the chat when it is open (today's `full`).

Keep the `SheetState` type and `data-sheet` attribute so the ~10 test files that do "if peek, click the handle" keep working. `peek` = collapsed. `half` = expanded with chat closed. `full` = expanded with chat open.

Height model on phones:
- `minH` = the natural height of the collapsed sheet (header + peek body), measured.
- `maxH` = map section height minus the top chip row, about 88% of the section (calculated in px).
- While expanded, the sheet gets an explicit `style.height = h` px, clamped to `[minH, maxH]`. The body is `flex-1 overflow-y-auto`, so whatever does not fit scrolls.
- While collapsed, `height: auto`, as today.

Drag:
- **Drag surface = the handle strip plus the deck** (keep the current header, since owners expect to grab the brown band). Tap-to-toggle stays on the **handle button only**, not the whole deck.
- `pointerdown` on the header: capture the pointer and record `startY` and `startH = sheet.offsetHeight`. Mark dragging but do not change state yet. Remove the CSS transition.
- `pointermove`: compute `h = clamp(startH - (y - startY), minH, maxH)` and store it in a ref. Schedule **one** `requestAnimationFrame` that writes `sheet.style.height = h + "px"`. Do not call React setState per move. Once `|dy| > 6` it counts as a drag (suppresses the click). If the sheet was collapsed and `h > minH + 8`, call `onState("half")` **once** so the expanded content mounts. The sheet keeps the dragged height.
- `pointerup` / `pointercancel`: turn the transition back on for this one settle (`transition: height 180ms cubic-bezier(.2,.8,.2,1)`, removed on `transitionend`). Gentle snaps: if `h < minH + 40`, collapse (state `peek`, height auto). If `h > maxH - 40`, settle at `maxH`. Otherwise **keep exactly `h`**. A flick (velocity over ~0.8 px/ms from the last 2-3 moves) snaps to collapsed or max in the flick direction.
- **Persist** the chosen expanded height as a **fraction of the section height** in `localStorage` (`traike.walkSheetFrac`). It is written once on release, not during the drag. It is used whenever the sheet next expands (tap or Ask), and it is clamped again on resize or rotation so URL-bar changes do not break it.
- Opening the chat (`full`): use `max(savedH, chatMinH)`, where `chatMinH` is about 60% of the section, so the input stays visible.

Keeping the map still during a drag (fixes diagnosis 3):
- WalkSheet exposes `onDragChange(dragging)` to WalkHud. While dragging, `publish()` returns early (ResizeObserver callbacks are ignored). At drag start it sets `--hud-h` **once** to `minH`, so the map extends under the opaque sheet and nothing behind it is ever exposed. On release it publishes the final height once. That is two map resizes per drag instead of about 60 per second. Google's logo is covered only while the finger is down, which is acceptable because it is visible at rest.
- Tablet/desktop (`md:` floating panel): leave the drag as it is today, or use the same height logic with `--hud-h` already `0px`. The floating panel never resized the map, so only `--hud-o` needs the "publish on release" rule.

Content scrolling (fixes diagnosis 5):
- The body keeps `overflow-y-auto overscroll-contain`. Add `touch-action: pan-y` explicitly so a parent `touch-none` can never leak in.
- **Drag from the body** only when `body.scrollTop === 0`, the finger moves **down**, and the touch did not start inside a nested scroller (`target.closest('[data-sheet-scroll]')`, set on the chat list and the carousel). A pointer cannot cancel native scrolling once the browser has claimed the gesture: Chrome sends `pointercancel` instead. So this part uses **native `touchstart`/`touchmove` listeners added with `{ passive: false }`** (React's `onTouchMove` is passive and cannot `preventDefault`). Once the down-drag is claimed, call `preventDefault()` and drive the same rAF height code. In every other case, do nothing and let native scrolling work.
- Optional, and recommended as a separate later commit: drag **up** from the body when collapsed (the body has nothing to scroll). Skip it in this round to keep scope small.

Viewport (fixes diagnosis 6): calculate `maxH` from `section.clientHeight`, re-read on `resize` and `visualViewport.resize`, and clamp the current height. Switch the chat list from `32dvh` to a `%`/px cap relative to the sheet, or leave it. It is minor, so leave it unless the phone shows jumps.

Performance notes: only `style.height` of an absolutely positioned element changes, so relayout stays inside the sheet subtree. Add `contain: layout paint` and `will-change: height` **only while dragging** (remove both after). No box-shadow animation. No React render per frame. Transform-only (`translateY`) was considered and rejected: the body would then be partly off screen at its bottom, which breaks scrolling and safe-area padding. If the phone still shows jank, a fallback is to translate during the drag and commit the height on release.

### Ordered steps for the Sonnet builder
1. **gps-debug** (Part 1): edit `gps-debug.ts` and add the tests. Commit `fix(gpsdebug): flag lasts one page load, never persisted`.
2. **WalkSheet live drag from the header**: add `onPointerMove` with rAF, the `startH` ref, clamping, `style.height`, the drag threshold, click suppression, and tap on the handle button only. Settle with a one-time transition and the snap rules (near min = collapse, near max = max, else keep). Calculate `minH` by measuring the collapsed sheet (ref + `offsetHeight` when collapsed, updated by ResizeObserver while collapsed).
3. **Decouple the caps**: remove the `max-h-[45%]/[62%]` state classes on phones. The expanded height is the px style. Keep `md:max-h-[calc(100%-96px)]`. WalkHud keeps owning `SheetState` (collapsed vs expanded content). WalkSheet owns the px height, and WalkSheet calls `onState("half")` when a drag starts expanding and `onState("peek")` when it settles collapsed.
4. **Freeze `--hud-h` during the drag**: add the `onDragChange` prop. WalkHud skips `publish()` while dragging, sets `--hud-h = minH` at start, and publishes once at the end.
5. **Persist** `traike.walkSheetFrac` (localStorage, written on release, try/catch) and restore it on expand. Clamp on `resize`/`visualViewport` resize. For the chat, use `max(saved, chatMinH)`.
6. **Body pull-down to resize**: native non-passive touch listeners on `walk-sheet-body` in a `useEffect`, the `scrollTop === 0 && dy > 0 && !nested` gate, and `data-sheet-scroll` on the `WalkChatBox` list and the `DirectionOptionsSheet` carousel. Add `touch-pan-y` to the body.
7. Run the full `npm test`. Update the class assertions that pinned the old caps (see Tests). Then run `npm run build`.

### Tests
Change these:
- `tests/walk-sheet.test.tsx:163-171` ("caps the sheet by state: 45% / 62%") will break. Replace it with: expanded sets an inline px height clamped to `[minH, maxH]`, and collapsed has no inline height.
- Keep the existing drag/tap/cancel tests (`walk-sheet.test.tsx:130-147, 205+`). They use pointerDown→pointerUp with clientY. They will still pass if a 60px drag up expands and a drag down to near `minH` collapses. jsdom reports `offsetHeight` as 0, so stub `offsetHeight`/`clientHeight` on the section and sheet via `Object.defineProperty` in those tests.
- The `--hud-h` tests (`walk-sheet.test.tsx:313-340`) must still pass unchanged at rest.

Add these (jsdom can do it):
- pointerdown → several pointermove → (flush rAF with `vi.useFakeTimers` + `vi.advanceTimersToNextFrame`, or stub `requestAnimationFrame` to run synchronously) → the sheet's `style.height` follows `startH - dy`, clamped.
- Release in the middle of the range keeps that px value. Release within 40px of min collapses (`data-sheet="peek"`). Release within 40px of max settles at max.
- During the drag, `--hud-h` on the host does not change on each move (spy on `style.setProperty`); after release it is set exactly once with the final height.
- The released height is written to `localStorage` as a fraction. A fresh mount plus expand restores it.
- Tapping the deck (not the handle) does not toggle. Tapping the handle still toggles.
- Body: `touchstart`/`touchmove` downward with `scrollTop=0` resizes, and with `scrollTop=50` it does not (and `preventDefault` is not called). A touch starting inside `[data-sheet-scroll]` is ignored.

jsdom **cannot** verify any of these, so they must be checked on the phone (Note 9 and Tab S6, Chrome, and the installed PWA):
- 60fps smoothness and no map flicker during a drag (use Chrome remote devtools Performance with a drag: no long frames, no map resize events between pointerdown and pointerup).
- Whether the native body scroll and the pull-down handoff actually work together: no stuck gesture, and no `pointercancel` killing the drag. Passive-listener behaviour and `touch-action` interaction are real-browser only.
- Snap feel, flick thresholds, and the 180ms settle.
- Behaviour when the URL bar shows or hides, rotation, and the persisted height after a reload.
- The Google logo is visible at rest after every drag.
- The chat input stays visible above the keyboard when the chat is open (the keyboard changes the visual viewport, not the layout viewport, on Android).
- That the GPS line is gone after a reload without `?gpsdebug=1`.

### Honest limits
- The 60fps claim is a design goal, not something verified. I have no device here, and the Google map's response to a single `--hud-h` change at drag start (one relayout) may itself cause one visible hitch. If it does, the fallback is to leave `--hud-h` at its pre-drag value and only change it on release. That briefly exposes page background when dragging down, which needs checking on the phone.
- The diagnosis of "content sometimes doesn't scroll" comes from code reading (nothing to scroll in peek, plus the nested chat scroller). It was not reproduced on a device. If it still happens after step 6, capture a remote-devtools trace of the failing swipe.
