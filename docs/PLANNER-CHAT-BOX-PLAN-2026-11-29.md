# Planner chat box, rated places, double start-now question (2026-11-29)

Recovered 2026-11-30 from agent transcripts: the original save failed (disk full), so this is the
planner's summary report plus the Opus diagnosis, not the original full document.

**Owner decisions (2026-11-30): all recommendations accepted.** Chips only in an empty chat; long
replies open at the first line; no map on the idle phone Plan screen; walk-map rated places off
unless chosen; daily Google quota 33 (set by the owner in Google Cloud).

---

## 1. Chat box

**Root cause: `aaeaebe` is confirmed.** I tested the real component in headless Chromium with a copy of the planner layout. At 412x671 the panel under the map is only 365px, which matches screenshot 7. File names below refer to `AssistantChat.tsx` unless stated.
- **Overlap:** the input area is pinned to the bottom (`:965`, `sticky bottom-0 z-20`), so it rides up over the start row and messages. The start row has `z-30` (`StartLocationPicker.tsx:160`), so it paints over the textarea.
- **Size:** the input area is 263px. The message list is capped by screen height (`:830`, `40dvh` = 268px), not panel height.
- **Measured:** it covers up to 262px of messages. Removing `sticky` stops the start-row overlap, but alone would push the input below the visible area again.
- **Scrolling:** a swipe mid-list lands on the pinned input area and moves the page 92px, the list 0.

**Layout at 412x671**
```
map                          244
page: title bar / start row   89   outside, swipe scrolls page
+ box ---------------------- 277
| messages (scroll)          162
| [add image][mic][he/en]    113
| [textarea         ][send]
+---------------------------
tab bar                       62
```

| Screen (tablet sizes assumed) | Box / messages (px) |
|---|---|
| 360x640 | 260 / 145 |
| Tab S6 portrait, 800x1190 | 640 / 525 |
| Tab S6 landscape, 1280x720 | 480 / 365 |

My in-memory prototype had no overlap at these sizes or 412x671, with 0, 2 or 14 messages. Swipes in the message list never moved the page, but **swipes on the input area still did**, even with `touch-action: pan-x`.

**Changes**
- **`AssistantChat.tsx` structure:** wrap the list, error line and form in `.tk-chat-box` (test id `assistant-chat-box`, `flex flex-col`, dark border, 12px side margins, no `overflow-hidden`). The title bar, start picker, preferences and chat list stay outside.
- **Messages:** the wrapper is `relative min-h-0 flex-1`. The list is `h-full overflow-y-auto overscroll-contain touch-pan-y`, with an inner `min-h-[calc(100%+1px)]`. Remove the height cap, `empty:hidden` and `sticky`.
- **Empty chat:** theme chips become a two-column grid inside the box (148px; scrolls slightly at 360 wide), with no hint text. Remove the old chip row.
- **Input area:** the textarea starts at one line and grows to 92px (`field-sizing: content`). It shares the bottom row with send; image, mic and language sit above. Shorten the placeholder to `כיכר הבימה, שוק, נמל יפו…` / `Habima, a market, Jaffa…`.
- **Scroll behaviour:** an empty chat starts at the top. Add `walkReady && !isBuilding` to the effect at `:518-526` so Start walk isn't hidden. Saved chats and scroll-back otherwise stay as they are.
- **`WalkPlannerApp.tsx`:** add `tk-planner` to the root (`:4841`), `tk-plan-map` to the map wrapper (`:5947`), and `tk-walk-map` there when `walkMode || mapFull`.

**New CSS in `globals.css`**
```css
.tk-chat-box { position: relative; height: clamp(260px, calc(60dvh - 126px), 560px);
  overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
.tk-chat-box::after { content: ""; position: absolute; top: 100%; inset-inline-start: 0; width: 1px; height: 1px; }
@media (min-width: 768px) { .tk-chat-box { height: clamp(320px, calc(100dvh - 240px), 640px); } }
@media (max-height: 500px) { .tk-chat-box { height: clamp(220px, calc(100dvh - 150px), 300px); } }
@media (max-width: 767px) and (max-height: 500px) {
  .tk-planner:has(.tk-chat-box:focus-within) .tk-plan-map:not(.tk-walk-map) { display: none; } }
```

**Not verified**
- **Input-area swipes:** the `::after` version never ran. An earlier containment style worked, but probably only because the test Chromium is new. If `::after` fails, use a non-passive `touchmove` listener on the form that calls `preventDefault()`; that worked. Let an overflowing textarea scroll (that exception is untested).
- **Keyboard:** if it only covers the page, the 277px box should fit with 340px visible; the Note 9 keyboard height is unmeasured. If it shrinks the page to about 381px, the last CSS rule hides the map; calculated sizes are panel 319 and box 231.
- **Walk chats:** the sheet's "Ask" chat is a separate, unchanged component. The re-plan chat in walk Details is `AssistantChat`, so it gets the box. It should fit by calculation, but I didn't render it.

**Red tests:** replace `tests/assistant-chat-scroll.test.tsx:117-130`, which requires the sticky layout. Test box contents, no sticky or height cap, chips only when empty, one-line textarea beside send, and Start walk scrolling into view only when already at the bottom. Run the full suite. Add a browser test for overlap, swipes and the 381px height.

## 2. Rated places on by default

**Changing `false` to `true` (`WalkPlannerApp.tsx:638`) isn't enough.** The map stays loaded on hidden tabs and starts at Jerusalem. From the code, each app load would likely pay for a Jerusalem search (not observed live). It would also force the map onto the idle phone Plan screen (`:4804`).

**Design**
- **Choice:** save on/off in `traike.topRated.v1`, and treat it as off until read. With no saved choice, the plan map is on and the walk map off. A saved choice applies to both.
- **Idle phone screen:** only a switch-on tap during this visit opens the map. The existing "מפה מלאה" row still opens it.
- **Automatic search:** only when the map is on screen (visibility observer, visible tab, explore screen closed), away from the default centre, zoom at least 13, settled for 1.5s, and 60s after the last one.
- **Reuse:** keep results in memory only. No new search within 1.5km, in the same language, for 30 minutes; switching off just hides pins. Holding hidden results belongs in the existing Google-terms lawyer question.
- **Pan and zoom:** never search automatically; only first display or the app moving to a new place can. After a pan over 1.5km, show a 44px "חיפוש באזור הזה" button.
- **Caps:** automatic searches get their own 3 per session and 6 per day. Manual stays at 15 and 40, shared with explore. With storage blocked, don't search automatically.
- **At the cap:** automatic is silent and leaves the button. A manual tap past the cap shows "הגעת למגבלת החיפושים להיום".
- **Markers:** rated pins are at `zIndex` 300 and stops have none, so pins would likely cover stops. Set stops to 350 and chat places to 340.

**Cost:** rating fields use Google's Nearby Search Enterprise tier: 1,000 free a month, then $35 per 1,000 up to 100,000 ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing), [fields](https://developers.google.com/maps/documentation/javascript/place-class-data-fields)).
- **This layer alone, over 30 days:** 33 searches a day is $0, 100 is $70, and 1,000 is $1,015.
- **Shared allowance:** assume the assistant's server searches use the same free 1,000.
- **Limits:** app caps can be reset, so use a Google Cloud quota and budget alert. The earlier suggestion of 1,000 a day allows about $1,015 a month. I don't know whether a quota is set. A low project quota could also block the assistant.

**Files:** `WalkPlannerApp.tsx`, `MapView.tsx` (prop types), `GoogleMapView.tsx` (pass pause and focus signals), `GoogleRecommendedLayer.tsx`, `nearby-search.ts`, `GoogleMarkers.tsx`.

**Red tests:** count real `searchNearby` calls.
- Defaults, saved choice and walk behaviour, with no search before a saved "off" is read.
- No search when hidden, paused, at the default centre or zoomed out.
- Reuse and expiry; no search on pan; one per button tap.
- Separate caps, cap messages and blocked storage.
- Update `tests/explore-entry.test.tsx:42-49`, which assumes default off.

## Order, phone check and risks

- **Order:** free space, build the box and test it in a browser, then rated places, in separate commits. Leave out the existing uncommitted changes. Set the quota before rated places go public.
- **Note 9 (Samsung Internet and Chrome) and Tab S6 both ways:**
  - No overlap; swipes anywhere in the box never move the page, while outside swipes do.
  - With the keyboard open, send works in one tap and the map returns afterward.
  - Images, dictation, reply cards, Start walk, saved chats and both walk chats work.
  - Rated places stay off after reload if turned off, don't search on pan and don't cover stops.
- **Risks:** 162px is small for long replies, which currently open at their end. You'll still scroll past the 330px header to reach the box. The map may also need a redraw after being hidden.

## Decisions for the owner (my recommendation first)
1. **Theme chips:** show only in an empty chat, or always, losing about 52px of messages.
2. **Long replies:** open at the first line (a small extra change), or keep showing the end.
3. **Idle phone screen:** keep it without a map, or always show one, using about 40% of the screen and more searches.
4. **Walk map:** rated places off unless chosen, or on by default.
5. **Daily Google quota:** about 33 stays near free only if nothing else uses the allowance; 100 is about $70 a month for this layer, more with other use.

---

# Diagnosis and fix: asked twice whether to start now

I couldn't see server logs or model output, so I've marked each finding as either proven from the code or inferred. Both bugs are confirmed. I made no edits, commits, deploys, builds or live calls.

## Q1: Why the walker is asked twice whether to start now

**Proven from code:**
1. **The chips are written by the model, not by a server rule.** `check_weather` (`src/lib/assistant/tools.ts:1178-1199`) returns a `recommendation` whenever the walk is wet or ends after dark. It also returns `next: "...then ask one question"`. The prompt (`src/lib/assistant/prompt.ts:23`) then tells the model to offer both options with `offer_choices` and "do not call build_walk until they answer". Calling `offer_choices` ends the turn (`turn.ts:231, 248`).
2. **The tap sends only the label as a plain user message** (`AssistantChat.tsx:928` → `send(null,{message:c})`). Nothing structured goes with it.
3. **The server forgets the weather question.** `AssistantState` has no weather field. Only origin, params, candidates, chosen, limitsSettled, exclude and safetyClear are saved (`stored-state.ts:53-65`). The last route check (`checks`) is explicitly in memory only (`state.ts`, comment above `checks`). History is user and assistant text only (`route.ts:163-174`, `turn.ts:171`), so the earlier `check_weather` result is gone.
4. **Nothing ever tells the model the question was answered.** `check_weather` has no memory and is recomputed on every call. Even after `set_clock` "now", `startKnown` does not suppress the recommendation (`tools.ts:1181-1199`). The prompt has no rule saying "if they already chose start-now, build", and `build_walk`'s description says "wait only while a weather question is open" (`tools.ts:422`), but the model has no way to know it's closed.

**Inferred (most likely):** On the "להתחיל עכשיו בכל זאת" turn the estimate was lost, so the model re-ran `estimate_walk` and then `check_weather`, as the prompt's order requires. The tool again said to recommend and ask, so the model hedged: "המסלול עוד לא נבנה. אם תבחר/י...".
- The wording also fits the turn's wrap-up instruction ("say what you found so far and what you still need from them", `turn.ts:268`), which runs when a turn runs out of model or tool rounds or hits its 90 s timeout. I can't tell which of the two happened without logs.
- The stroller setting probably isn't the cause: the reply offers to build rather than reporting a failure.
- The owner's second message was typed and differs from the chip label, which suggests no chip was offered that time.

**This is older than round 6.** The weather rule is from `11c6d34` (2026-11-02), the recommendation from `a47fc90` (2026-10-26), and the turn-ending-on-choices from `57678f9` (2026-10-19). Round 6 (`60e839d..HEAD`) didn't touch any of them.

**Deterministic fix** (same pattern as the existing `safetyClear` handling in `turn.ts:122-127, 222-227`):
1. When `check_weather` returns a recommendation, the server saves a pending weather question in the stored state. It holds the stop ids of the newest check, the later start time, and two labels the server writes itself (the later start, and start now anyway). The server, not the model, shows those as the chips.
2. At the start of the next turn, if the last message exactly matches a label (or, only while the question is open, a narrow "להתחיל עכשיו / start now" match):
   - Record the answer: start now, or the later start time.
   - Have the server call `runTool("build_walk", {stop_ids})` directly in that same turn, the way `runShapeTurn` handles a loop request in `route.ts:254-295`.
   - Make one closing model call for the reply sentence.
3. Once the answer is recorded, `check_weather` returns `{ok:true, accepted:true, note:"walker chose to start now; do not ask again; build"}` with no `recommendation` or `next`. Add one prompt line: "a weather choice already answered is final; never ask again."

**Red test** (`tests/assistant-turn.test.ts` style, using the fake `deps.call`, with `fetch` stubbed to a forecast that ends after sunset):
- **Setup:** the history ends with the assistant's weather question and then the user message "להתחיל עכשיו בכל זאת". The fake model calls `estimate_walk`, then `check_weather`, then `build_walk` only if the weather output has no `recommendation`; otherwise it replies with text.
- **Expect:** `result.action` is defined, `result.choices` is undefined, and the forecast `fetch` mock gets at most one call.
- **Plus a unit test:** `runTool("check_weather", …)` on state that holds the answer returns no `recommendation`.
- Both fail on HEAD, because there's no stored answer and the tool always recommends.

## Q2: Why the whole conversation can't be seen

**Root cause:**
- The message list (`AssistantChat.tsx:820-829`) has its own scroll and a cap of `max-h-[min(40dvh,520px)]`. It sits inside the planner's outer scrolling panel (`WalkPlannerApp.tsx:4860`, padding `pb-[26px]`).
- Commit `aaeaebe` made the composer form `sticky bottom-0 z-20` (`AssistantChat.tsx:965`), so it now covers the bottom of that 40dvh list.
- The list auto-scrolls its newest message to its own bottom (`:518-526`), which is exactly the part hidden behind the composer.
- Also under the composer: the "new messages" pill (`absolute bottom-2`, `:954`), the chips and the start/simulate buttons (`:921-942`), all of which are inside the list.
- `40dvh` is measured against the whole browser viewport, but the map takes 40% of the app frame (`WalkPlannerApp.tsx:5950`) and the bottom nav takes more. The cap ignores both.
- The theme-chips row is hidden only while a reply is pending (`:1025`), so the composer is tallest when the user is trying to read.

**Measured from the screenshots** (phone about 500 display px wide = 412 CSS px, so 1 display px ≈ 0.824 CSS px):

| Part | Height (CSS px) |
|---|---|
| App frame (map plus panel) | about 640 (viewport about 706 minus the 66 px app nav) |
| Map (40% of frame) | about 255 |
| Outer panel visible | about 386 |
| Message list cap (40dvh) | about 282 |
| Composer while thinking (shot 9) | about 243, including about 32 dead space under the send row (the 26 px panel padding plus the 6 px form padding) |
| Composer when idle (shot 8, theme row shown) | about 320 |
| Messages visible while thinking (shots 9/10/11) | about 140 |
| Messages visible when idle (shot 8) | about 62 (only the chips; the question text is cut off) |

At about 412x660 it gets worse: the panel is about 360 tall, and an idle composer of about 320 leaves roughly 40 px for messages.

**Constraints the chat-box plan must meet:**
1. The composer must sit outside the message scroll area and never overlay it. Remove the sticky overlay; use a flex column where the box is one item and the composer the next.
2. Size the box from the panel's real height, not dvh. The box plus the composer and header must fit in about 386 px (about 360 at 660 tall).
3. The composer has to shrink to about 130 px or less: a one-line textarea that grows when typing, the image button moved into the send row as an icon, and theme chips only on an empty chat. That leaves at least 200 px for messages.
4. The newest message, chips, start/simulate buttons and "new messages" pill must all be visible inside the box without scrolling the outer page.
5. Gestures: a swipe inside the box scrolls only the box (keep `overscroll-contain touch-pan-y` and `data-sheet-scroll`); a swipe outside scrolls the page.
6. Remove or account for the 26 px of panel padding under the composer.
7. Verify with the keyboard open and in the phone's browser (the bottom toolbar in the screenshots looks like Samsung Internet, whose toolbar takes viewport height).
8. Add a Playwright check at 412x660: the last message's bottom is at or above the composer's top, and the box's visible height is at least 200 px. jsdom can't measure layout, so the existing `tests/assistant-chat-scroll.test.tsx` can't catch this.

I didn't touch `docs/PLANNER-CHAT-BOX-PLAN-2026-11-29.md`.
