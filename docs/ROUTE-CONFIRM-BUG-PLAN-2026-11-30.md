# 3.1 km -> 6 km chip bug: diagnosis and plan (Opus, 2026-11-30)

Status: plan only, not approved, nothing built. The repro files named below live in a temporary folder and may disappear.

I diagnosed this from the code only: no logs, no edits to the repo, no live API calls. A fake-model repro in the scratchpad confirms the mechanism, but not which input changed on the owner's phone.

**Short answer:** the walker confirmed a route that the server never wrote down. The "3.1 ק״מ" on the chip was free text from the model. The tap sent only that text. The next turn planned the walk again from scratch, and the new check for the stroller found a dirt path, so `build_walk` refused it and the model asked a new question. The "asked twice whether to start now" bug has the same root cause, and one fix covers both.

## What is proven from code

1. **Both sets of chips were written by the model.** Only `offer_choices` can produce a label like "(6.2 ק״מ)" (`tools.ts:987-993`). It passes any text through unchecked. The server's own chips never carry a "(km)" suffix: the safety confirm (`turn.ts:222-227`), the shape-turn labels (`shape-turn.ts:108,110`) and the honesty chip (`turn.ts:142`).
2. **A tap sends only the label text** (`AssistantChat.tsx:998`; request body `:713`).
3. **The server forgets the offer.** `AssistantState` has no field for "what was offered". History is role and text only (`route.ts:166`), so stop ids and tool results are gone. `asState` drops `checks` (`stored-state.ts:54-65`). Oddly, `route.ts:365-378` does write `checks`, `current` and `avoid` to the DB row; they are just never read back, so the "in-memory only" comment at `state.ts:126` is wrong.
4. **The confirm turn re-plans from scratch.** The model has to work out the stop ids again from names. `build_walk` finds nothing cached (`tools.ts:1284`) and routes again (`tools.ts:1288-1289`). It refuses any broken route and hands back alternatives (`tools.ts:1334-1337`). The prompt then tells the model to offer them and ask (`prompt.ts:21`).
5. **The new chips match the alternatives exactly.**
   - "בלי חוות הסוסים" is the "drop X" alternative (`route-check.ts:248`).
   - "גם עם שביל עפר" is the "keep this route and give up: surface" alternative (`route-check.ts:236`).
   - A surface rule exists only when stroller or wheelchair mode is on (`rule-verdict.ts:225`, `access-rules.ts:49-61`).
6. **The model's distance numbers don't add up.** For a loop, `estimate_walk`'s `legs` leave out the way back (`tools.ts:525-538`). They come from the distance matrix, not from the checked route, yet they sit next to `walkKm` (`tools.ts:1317`). When routing is unavailable, `walkKm` is 0 (`rule-verdict.ts:246`).

## Why the distance changed (inferred, ranked)

1. **The 3.1 was never a checked length for that route.** It most likely came from the outbound legs of a loop. In the repro, the legs summed to 1.2 km against a real 2.0 km. 6.2 is exactly 2 × 3.1, which fits a coastal out-and-back loop.
2. **The route was re-checked under stroller rules.** The rough-ground rule failed and the build was refused. If stroller mode was only switched on in this turn (the prompt applies remembered facts "once", `prompt.ts:18`), the router also changed (`route-check.ts:128-130`).
3. **The model rebuilt a different set of stops.** The horse farm was in the rebuilt set; it may not have been in the one priced at 3.1.

Unlikely causes:
- A loop set from the chip text: the label has no loop word.
- The start moving between turns: in planning, "My location" is a pinned point.
- A server-only shape turn: the reply is model text.

**How to tell which:** read the chat's stored rows. The assistant message just before the tap shows where 3.1 came from. `assistant_chats.state` shows `params.access`, `endDistanceKm`, `noRepeat`, the stops, and `checks[0].verdict.rules` (the surface value and the 6.7). I did not read the database.

## Shared root cause with "asked twice whether to start now"

Yes, it's the same gap. Offers are not server state, a tap is plain text, the confirm turn reruns estimate, weather and build, and building stays the model's call. Only the trigger differs: the weather check there, the route check here. The earlier plan still matches HEAD.

## One deterministic fix: offers the server owns

This generalises the existing `safetyClear` pattern.

1. **State** (`state.ts`, `stored-state.ts` `asState`): add `offer` with an id, a creation time and up to 4 options. Each option holds the label, ordered stop ids, the start point, `walkKm`/`totalMin` from the check, any setting change (start time or a waiver) and optional geometry. Add `weatherAnswer`. Clean and cap everything on load.
2. **New `offers.ts`:** labels are written by the server, using numbers from the check only.
   - From alternatives: only those with nothing left broken (`rulesBroken` empty).
   - From the weather recommendation, using the newest check.
   - A matcher that uses the offer id and option number, falling back to the exact label.
3. **Producers:** when `build_walk`, `estimate_walk` or `find_clean_walk` gets a broken result, or `check_weather` recommends a later start, the tool returns an offer. In `turn.ts`, the server's offer sets the chips and overrides any `offer_choices` in that turn. The first sentence of the reply is the server's own reason, for example "the route has N km unpaved for the stroller". Today the reason is never said (`turn.ts:248-263`).
4. **New `offer-turn.ts`, called from `route.ts` before the shape turn** (`route.ts:255`, same lock pattern). It applies the setting change, loads the option's stored check so `build_walk` hits its cache, and builds exactly that order and line. If there is no stored line, it routes again with a drift guard: if the new route is broken, or differs by more than max(0.3 km, 10%), it doesn't build and instead offers the real numbers. The reply is a server template with no model call. It skips the text parsing at `route.ts:272-288`.
5. **Any other message clears the offer.** The last offer goes into the fenced background, plus a new `accept_offer {option}` tool. A typed confirmation then goes through the same exact path.
6. **Weather:** once a start is accepted, `check_weather` returns `accepted:true` with no `recommendation` or `next` (`tools.ts:1178-1203`).
7. **`offer_choices`:** refuse labels that contain km or minutes. Add `routes:[{stop_ids}]` (up to 3), which the server prices and labels. Align the limits: 40 chars / 6 options in `tools.ts:989` against 80 / 10 in `tool-schemas.ts:98`.
8. **Narrow rough-ground waiver:** add `params.acceptRoughKm`, read in `access-rules.ts:59`. Point `GIVE_UP_WITH.surface` at it instead of `access none` (`route-check.ts:37`). Stroller routing and the steps and slope rules stay on.
9. **One source for distances:**
   - Estimate legs come from the routed line and include the way back.
   - `build_walk` sends the checked line whenever there is one, not only when `needsRouteCheck` (`tools.ts:1340-1350`).
   - `/api/walk-plan` uses the checked line for stroller or wheelchair walks when it was checked in the same mode (`walk-plan/route.ts:773`).
   - "Drop X" alternatives carry their own order (`route-check.ts:242-248`).
10. **Prompt** (`prompt.ts:21,23`): the server writes numbers on chips; when the server shows chips, explain in one sentence; use `accept_offer` for typed confirmations.
11. **Logging:** one redacted log line per tool call (tool name, km, broken rules, refusal).

## Red tests (each fails on HEAD, fake-model style)

- `offer_choices` with "(3.1 ק״מ)" is refused; `routes` produce labels whose km equal the check's km.
- A broken build produces server chips that match the alternatives' km, and only fully buildable options are offered.
- The offer survives `asState`.
- Tapping a chip: the model is never called, the router is called 0 times, the stops and order equal the option's, and the reply quotes its km.
- Drift guard: a re-route with a different km or a broken result does not build.
- Weather: tapping "now" makes no forecast `fetch`, and a later `check_weather` returns no recommendation.
- `accept_offer` from typed text builds option N.
- Any other message clears the offer.
- The rough-ground waiver keeps stroller mode and asks for no safety confirm.
- For a loop, the legs' km sum to `walkKm`.
- A build with no route rules still carries its checked line.

## Other problems, by severity

1. **High:** "keep this route, accept the dirt path" turns into `access none`. That is a safety clear (`tools.ts:34,900-912`), so it costs another confirm round. After it, the stroller profile is gone: steps are allowed and the router changes, so the walk built is not the 6.7 km on the chip.
2. **Medium:** alternatives can still break rules (`route-check.ts:247`). A "drop X" alternative is checked in a fixed order but built with an order search, so the km can differ, or it can be refused again.
3. **Medium:** the map can differ from the checked route (step 9).
4. **Medium:** after a refusal, the reason is never stated.
5. **Low–medium:** chip text is run through loop detection. "סיבוב", everyday Hebrew for a stroll, quietly sets a loop (`constraints.ts:68`).
6. **Low:** labels are silently cut at 40 characters; there are no tool-call logs; the comment at `state.ts:126` is wrong.

## Repro

Files: `<scratchpad>/repro/confirm-drift.repro.test.ts`, with its config `<scratchpad>/repro/vitest.repro.config.ts`. 4 of 4 passed.

- The "3.1" chip was accepted while the real `walkKm` was 2.0; the legs summed to 1.2.
- The stored state kept no check and no offer.
- The confirm turn routed the same stops again (2 router calls).
- When the second routing differed (simulated), the tap ended in a refusal and new chips.
- `access none` was refused as a safety clear.

The repo was unchanged afterwards (HEAD `88fd488`).

## Not verified

- What the previous turn actually did, whether stroller mode and the loop were on, and the stop set: the database rows above would show it.
- That surface was the broken rule: inferred from the "dirt path" wording.
- The production routing results.
- The fix itself has not been prototyped.

## Decisions for the owner (recommendation first)

1. **Confirm reply:** a server template with no model call, or a model-written sentence.
2. **Offered routes:** store each offered route's line (up to 3, simplified) so the map shows exactly that line, or re-route with only the drift guard.
3. **Rough ground for a stroller:** accept it with one tap on a chip that states the km, or keep the two-step confirm that drops the whole stroller profile.
4. **Typed confirmations:** add `accept_offer`, or accept taps only.
5. **Stroller/wheelchair walks on the map:** use the checked line when the mode matches, or always re-route.
6. **How long an offer lives:** the next message only (the chips already vanish on send, `AssistantChat.tsx:701`), or N minutes.
7. **"Start now anyway":** valid for the same day in the walk's time zone, or until something else changes.

Vite printed a warning suggesting a `.mjs` config or `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`. I set that env var for the scratch run only, which just silences the warning. Node also printed a deprecation warning. Nothing was upgraded or installed.
