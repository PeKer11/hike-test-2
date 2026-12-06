# Structured Aligner: plan (Opus, 2026-12-06)

Status: **plan only**. Branch `feat/design-r13-port` @ `71835cd`. Nothing built, committed or run. No LLM, Supabase or paid calls were made.
Builder: a Sonnet session, after the owner approves. HARD RULE (no debt) applies to every phase: any paid call needs a cost estimate and the owner's yes first. Stop on any billing error.

## 0. What it is, in one paragraph
A layer that runs **after** Sonnet's `build_walk` is accepted and **before** the route is shown. It never edits geometry or text. It only emits typed **edit ops**. The server applies them, re-routes, re-measures (`evaluateRoute`, time, back-ways), and throws away any result that breaks a hard rule or is worse. It has three modes: (1) a stop corrector, (2) edit instructions, (3) a choice among cheap server-side candidates by a scorer. It starts with **no trained weights** (deterministic detectors plus an optional cheap critic). It learns only once data exists (Phase 1b synthetic data now, Phase 3 real pairs later). The owner's explicit rules ("בלי גנים", loop, time limit) stay **server filters**. They are never learned.

## 1. Pipeline
```
walker request
  -> Sonnet tool loop (runAiBuild / runAssistantTurn) -> build_walk accepted (stops, geometry, verdict)
  -> [ALIGNER_ENABLED && !midWalk]
       features = routeFeatures(request, state, stops, geometry, verdict)        (no network)
       defects  = detectors(features)                       Phase 1, deterministic
       ops      = proposeOps(defects)                       deterministic map defect->op
                  + critic(features, K=5 similar corrections) [ALIGNER_CRITIC, Haiku-class, 1 call]
                  + learnedProposer(features)                [ALIGNER_LEARNED_PROPOSER, Phase 1b/3]
       ops      = validateOps(ops)  (zod, max 2 ops, no op touching pinned/asked stops)
       variants = [original, applyOps(original, ops), ...routeAndJudge alternatives already computed]
                  each re-routed under ALIGNER_ORS_CAP (3 directions calls total, shared routing budget)
       keep     = variants.filter(hardRulesOk && !worse)  -> scorer picks one (mode 3)
       log(aligner event)
  -> response (unchanged shape) + optional `aligned: {ops, why}` for a one-line note in the summary
```
Exactly one Aligner pass per build. It never loops back into Sonnet and never runs mid-walk (`autoResume`, `walking`, snapshot rebuilds).

## 2. Hook points (where the code goes)
- `src/lib/ai-builder/run.ts`: in the `if (run.action)` branch, after the pinned check and before `return` (~line 140). Call `alignBuild({...})`. The returned stops and geometry replace `run.action`'s.
- `src/lib/assistant/turn.ts:282-287`: where `build_walk` sets `action`. The same call is made, but only when `state.current?.source !== "walking"`.
- `src/app/api/ai-walk-plan/route.ts`: pass `midWalk: body.autoResume === true || /middle of the walk/.test(reason)`. Better: add an explicit `body.midWalk` from `WalkPlannerApp.tsx:1989` (`Boolean(snapshot)`).
- New module `src/lib/aligner/`: `features.ts`, `detectors.ts`, `ops.ts` (schema + apply), `critic.ts`, `retrieve.ts`, `scorer.ts`, `model.ts` (loads JSON weights), `log.ts`, `index.ts` (`alignBuild`). Layering: lib only. It reuses `rule-verdict`, `route-check`, `back-ways`, `route-quality`, `focus`, `routing-budget`, `llm/budget`, `llm/pricing`.

## 3. Op schema (strict, zod in `src/lib/aligner/ops.ts`)
```jsonc
{ "ops": [                                   // 0..ALIGNER_MAX_OPS (default 2)
  { "op": "replace_stop", "index": 1, "with": { "category": "food" } | { "candidate_id": "c12" },
    "reason": "excluded_category" },
  { "op": "remove_stop", "index": 2, "reason": "time_overshoot" },
  { "op": "reorder", "order": [2,0,1], "reason": "repeated_segment" },
  { "op": "avoid_segment", "leg": 1, "reason": "back_way" },         // -> avoid_polygons strip on that leg only
  { "op": "set_finish", "index": 2, "reason": "destination_as_visit" }, // visit 0, finish flag
  { "op": "noop", "reason": "fits" } ] }
```
`reason` comes from the closed enum `DefectCode` (section 5). `with.candidate_id` must already exist in `state.candidates` (no new place search in v1). `with.category` picks the best unused candidate of that kind, by the existing ranking. No free text, no coordinates and no names in ops. A pinned stop, a stop the walker named, or a visited stop can never be the target of replace, remove or reorder: the op is rejected. `PlanOp` (`src/lib/walk/plan-state.ts:48-59`) is the walk chat's vocabulary. Map to it where it overlaps (`replace`, `remove`) so one apply path can be shared later.

## 4. Phase 0: corrections corpus (do first; free)
**Count found: 23 route-quality correction records in 14 docs. They fall into 10 defect classes. 6 of the 23 are the same loop/retrace class.**
`FEEDBACK-ROUND-2026-11-22.md` and `PHONE-FEEDBACK-BEAM-TRAIL-CRASH-PLAN-2026-11-24.md` hold **0** route-quality corrections (UI only). No (bad route → corrected route) geometry pairs exist anywhere.

| id | date / doc | owner's words (short) | defect | desired op |
|---|---|---|---|---|
| C01 | 11-19 ROUTE-LOOPS-REROUTE | out-and-back came back, wants a loop | retrace_on_loop | reorder / avoid_segment |
| C02 | 11-19 ASSISTANT-EXTEND-ROUTE | "יש לי עוד שעה" → said extended, map same | claimed_not_applied | (server bug, no op) |
| C03 | 11-19 ASSISTANT-SPEED-PACE | walked 4 km/h vs 2 planned → told to shorten | time_undershoot | add (Phase 3 op) |
| C04 | 11-17 PLAN-round2 §1 | "add X?" → yes → nothing added | claimed_not_applied | (server bug) |
| C05 | 11-18 PLAN-walk-feedback #4 | private paths / house stairs | back_way | avoid_segment |
| C06 | 11-18 PLAN-walk-feedback #7 | re-estimate → unasked restaurant, stops dropped | unasked_stop | remove_stop |
| C07 | 11-22 MIDWALK-CHAT-EDITS | asked to remove a stop → "skip it manually" | edit_refused | remove_stop |
| C08 | 11-25 EXACT-ADDS #1 | "עוד אטרקציה או שניים" → 2 added | count_mismatch | remove_stop |
| C09 | 11-25 EXACT-ADDS #3 | exploring by default, "just give me a route" | unasked_stop | remove_stop |
| C10 | 11-29 ROUND5 bug 1 | "מעגלי / not the same street" → out-and-back | retrace_on_loop | avoid_segment |
| C11 | 11-29 ROUND5 bug 2 | "צריך חצי שעה" → 20 min, stops swapped | time_undershoot + unasked_stop | remove/replace |
| C12 | 11-29 MEMORY-RECSYS bug 1 | "make it circular" → 1-stop non-loop, stops lost | retrace_on_loop + dropped_stop | (server bug) |
| C13 | 11-29 MEMORY-RECSYS bug 4 | "לא בא לי גן" → another garden | excluded_category | replace_stop |
| C14 | 11-29 MEMORY-RECSYS bug 5 | "half an hour" → 69 min / 2.4 km | time_overshoot | remove_stop |
| C15 | 11-29 ROUND6 A | planner "מעגלי" refused with "בלי X" chips | retrace_on_loop | reorder |
| C16 | 11-29 ROUND6 B | "return to start, not same street twice" → nothing | retrace_on_loop | (parser bug) |
| C17 | 11-30 THEMED-FOOD-MARKETS | food+markets → a square got in; 2 meals in a row | off_theme + meal_doubling | replace_stop |
| C18 | 11-30 ROUTE-CONFIRM-BUG | 3.1 km chip → re-planned 6 km | claimed_not_applied | (server bug) |
| C19 | 12-01 PHONE-ROUND E | "why not circular?" → 3.6 km out-and-back | retrace_on_loop | avoid_segment |
| C20 | 12-01 ATTRACTION-PREFS | chosen kinds must win most slots | off_preference | replace_stop |
| C21 | 11-30 CHAT-BUG-FOOD-PRIMARY B | food chip ignored by the model | off_theme | replace_stop |
| C22 | 12-04 PHONE-ROUND C | "one stop, no idea what it is" (hotel as a visit) | destination_as_visit | set_finish |
| C23 | 12-04 PHONE-ROUND D | alleys / back yards at night | back_way | avoid_segment |

Owner's conditions that become Aligner invariants (12-04 round 2): **no forced longer walks, good places not lost, no new problems.**

**Deliverables**
- `tests/llm-eval/corrections.jsonl`, one record per row: `{id, date, doc, request_he, context:{loop,timeMin,exclude,theme,focus,pace,night}, wrong, defect:[DefectCode], desired_ops:[Op]|null, server_bug:bool, fixture?:string}`. The builder re-reads each doc section and quotes the exact owner words. The table above is the index.
- `tests/llm-eval/corrections-live.test.ts`: opt-in `RUN_LIVE_CORRECTIONS_EVAL=1`. It is a multi-turn replay through `runAssistantTurn` with mocked Places and router (pattern: `variant-live.test.ts`). It asserts on the **built action** (stop kinds, verdict rules, minutes), never on wording. Cost: about 23 cases × ≤$0.40 ceiling, so ≤ $9.20 worst case and typically ~$2 (unverified). It needs the owner's yes per run.
- Red regression tests for the server bugs (free, no LLM), section 4.1.

### 4.1 Server bugs found (fix in Phase 0, red test first)
1. **Exclusions never reach the AI builder.** `WalkPlannerApp.tsx:1989-2007` posts to `/api/ai-walk-plan` without `excludeCategories` or excluded places. `ai-walk-plan/route.ts:53-75` has no exclude field. `run.ts:84` builds `state` with no `exclude`, so `saidNo` (`tools.ts:950-951`) never fires. The AI's stops then go to `/api/walk-plan` as `explicitAttractions`, which are **never filtered** (`walk-plan/route.ts:113, 551-552`). Result: "בלי גנים" can leak on every signed-in build and on every AI mid-walk rebuild. Fix: pass `planState.hard.excludedCategories/excludedPlaces` and set `state.exclude` in `runAiBuild`. Test: an AI build with exclude `park` and a fake model that picks a park gets refused.
2. **Live chat adds are typed `other`.** `WalkPlannerApp.tsx:1763` and `:2339` set `category: "other"`, so a garden added by name passes every category exclusion. Also `saidNo` exempts any stop already on the walk (`tools.ts:950`), so "בלי גנים" said about the current walk keeps its garden. Fix: map Google types with `categoryOfGooglePlace`. An exclusion said **this turn** removes matching current stops through a `remove_stop` proposal card (the walker confirms). Tests for both.
3. **Time is checked one-sidedly, and pins beat the budget.** The `time` rule only flags over-limit (`rule-verdict.ts:79-81`). `/api/walk-plan` calls a walk at ≥50% of the asked time good enough (`MIN_TIME_COVERAGE`, `route.ts:295, 364-369`). Pinned stops are kept over budget (`tsp-planner.ts:506-508`), and explicit-stop plans are never retried (`route.ts:686-691`). That is the "30 min → 69 min / 20 min" class (C11, C14). Fix: add `time` status `partial` when under 70% of the asked time (informational, no refusal). In the walk chat, AI stops count as pins only when the walker asked for them. Tests: a 30-min ask can't return >33 or <21 min without the Aligner flagging it.
4. *Suspected:* `/api/ai-walk-plan` sets `noRepeat` only from `routeRules` (`route.ts:61`). A loop request (`maxEndDistanceMeters:0`) without it lets `evaluateRoute` pass an out-and-back (`rule-verdict.ts:147-156`, ROUND6 A7). Red test first. If it fails, imply `noRepeat` from loop as ROUND6 A2 did for `set_walk_params`.
Back-ways are not a bug: they are measured (`back-ways.ts`) and the comfort pass is skipped mid-walk on purpose (`route-comfort-client.ts:42-57`). The Aligner reuses `measureBackWays` as a detector.

## 5. Phase 1: Aligner v1 (no trained weights)
**Features** (`features.ts`, pure): per route: `walkMin, visitMin, totalMin, askedMin, ratio, km, repeatedKm, endGapM, backWayM, backWayShare, night, stopCount, askedCount, loop, noRepeat`. Per stop: `category, focusMatch, excludedHit, themeHit, asked, pinned, rating, ratingCount, detourMin (leg in+out − direct), legBackWayM, attractionVote (-1/0/+1 from attraction_feedback via preference-store poi_key), categoryWeight (category_preferences), isLodging, isLast`.
**Detectors** (`detectors.ts`, deterministic, each returns `{code, stopIndex?, leg?, severity 0..1}`):
| DefectCode | fires when | default op |
|---|---|---|
| excluded_category / excluded_place | stop hits `state.exclude` (also `other` resolved by Google type) | replace_stop (same slot, allowed kind) |
| off_theme / off_preference | strict focus off-type; or preferred share < `minFocus(k)` | replace_stop with focus category |
| time_overshoot | total > asked + max(3 min, 5%) | remove_stop (highest detourMin, non-pinned) |
| time_undershoot | total < 70% asked | noop in v1 (log only; add op is Phase 3) |
| retrace_on_loop | loop && repeatedKm > 0.15 | reorder (the other order already judged) or avoid_segment |
| back_way | backWayM > 80 m or 10% (night 40 m / 5%) | avoid_segment on the worst leg (only when the stop is >40 m from it) |
| destination_as_visit | last stop lodging/address/`other` with end_at | set_finish |
| unasked_stop / count_mismatch | stops > askedCount when a count was given | remove_stop (lowest score) |
| meal_doubling | two food stops adjacent under a food theme | reorder or replace_stop |
| disliked_place | attractionVote = -1 | replace_stop |
Hard rules never come from detectors' learned parts. `excluded_*` and loop are already server refusals. The detector is a second net for paths that skip them (bug 4.1-1).

**Critic (optional, `ALIGNER_CRITIC=1`)**: one call to a Haiku-class model (`ALIGNER_CRITIC_MODEL`, default `claude-haiku-4-5-20251001`, which is priced in `pricing.ts`). Input: the features JSON (no names beyond `<data>`-wrapped stop names, no coordinates finer than 2 decimals), the detector output, and the K=5 most similar corpus records. Output: **only** `{"ops":[...]}`, validated by the same zod schema. Invalid output becomes `noop`. Retrieval (`retrieve.ts`): no embeddings. It is a cosine over a one-hot of defect codes plus context flags (loop, theme, exclude, night, timeBucket), over `corrections.jsonl` bundled at build time. Budget: the existing `createBudgetGuard` (`llm/budget.ts`), caller `aligner`, and a per-call ceiling `ALIGNER_CEILING_USD` (default 0.01) via `estimateCallMicros`. On budget exceeded, skip the critic silently.

**Apply and validate** (`ops.ts`): apply ≤ `ALIGNER_MAX_OPS` (2) to the stop list. Re-route with **one** ORS directions call over all waypoints (2 when `avoid_segment` builds polygons). Re-judge with `evaluateRoute` and `judgeClock`. Accept only when: (a) no hard rule goes from met to not_met; (b) total minutes ≤ asked (or ≤ original if no ask), and ≤ original +4 min / 8% (the owner's "no forced longer walks"); (c) every pinned or asked stop is still there; (d) the summed detector severity drops. Otherwise keep the original. **ORS cap:** `ALIGNER_ORS_CAP=3` directions calls per build, drawn from the same `makeBudget(TURN_ROUTING_CALLS)` budget. If that budget has <3 left, skip the Aligner.

**Mode 3 v1, hand scorer** (`scorer.ts`): candidates = original, the aligned variant, and the `routeAndJudge` alternatives already in hand (0 extra calls). `score = −Σ severity·w_code − 0.02·|ratio−1|·100 − 0.5·backWayShare + 0.3·focusShare + 0.2·meanVote`, with hand weights in `src/lib/aligner/weights.default.json`. The highest score among hard-rule-valid candidates wins.

**Latency and cost per build (unverified estimates):** features + detectors <20 ms. The Overpass back-way lookup is reused from the comfort pass when present; otherwise 1 call with a 6 s timeout, skipped on timeout. Apply: 1–3 ORS calls, ~0.5–1.5 s. Critic: ~1–2 s, ~3.5k input + 300 output tokens ≈ **$0.005** at the Haiku 4.5 rate in `pricing.ts` ($1/$5 per M), or ≈ $0.0005 at the `claude-haiku-5-5` rate listed there. Both prices are unverified. Total: **+$0 (detectors only) to ≈ +$0.005/build**, against Sonnet's ≤$0.40 ceiling. Latency is +0.5–4 s, so the UI keeps "building…" up and the Aligner has a hard 5 s deadline (`ALIGNER_DEADLINE_MS`).

**Flags** (all default off): `ALIGNER_ENABLED`, `ALIGNER_CRITIC`, `ALIGNER_CRITIC_MODEL`, `ALIGNER_CEILING_USD`, `ALIGNER_MAX_OPS`, `ALIGNER_ORS_CAP`, `ALIGNER_DEADLINE_MS`, `ALIGNER_SCORER=hand|lr|gbdt`, `ALIGNER_LEARNED_PROPOSER`, `ALIGNER_SHADOW` (compute and log, but always show the original: the first rollout mode).

**Tests (free):** `tests/aligner/*.test.ts` with fixtures in `tests/fixtures/aligner/*.json` (route + state + verdict, synthetic or ladder geometry from `tests/helpers/ladder.ts`).
- One fixture per DefectCode: the detector fires with the right index, and the op maps correctly.
- `validateOps`: rejects ops on pinned, asked or visited stops, unknown candidate ids, >2 ops, and extra keys.
- Apply: an injected router stub. A variant that breaks `loop` or `time` is discarded. The original is kept on a router error, a timeout or budget <3.
- Never mid-walk: `walking` and `autoResume` produce zero router calls.
- Critic: a fake `call` returning garbage gives noop. The cost ceiling is honoured. Its prompt carries `<data>` fences (injection fixture from `tests/fixtures/injection-payloads.ts`).
- Scorer: deterministic order on fixtures.
Live: `tests/llm-eval/aligner-live.test.ts`, opt-in `RUN_LIVE_ALIGNER_EVAL=1`. It runs the 23 corpus cases through Sonnet + Aligner and reports the fixed / unchanged / worse counts. Cost ≈ corrections-live + $0.12 (unverified), and it needs the owner's yes.

**Done (Phase 1):** all unit tests green, plus `tsc`, lint and `deps:check`. In shadow mode on the 23-case replay (mocked model output = the recorded bad routes), detectors flag ≥ 80% of the cases with a defect class that has an op, and **0** accepted variants break a hard rule. With flags off, behaviour is byte-identical to today (snapshot test of the `/api/ai-walk-plan` response).

## 6. Phase 1b: train now (owner's request, before real pairs exist)
**1. Synthetic pairs ($0 to generate).** `scripts/aligner/synth.ts` (tsx, offline):
- Base routes: the ladder and grid helpers, saved-walk-shaped JSON fixtures (`SavedWalk` structure as in `variant-live.test.ts`), and the 3 GeoJSON samples in `docs/valhalla-pilot-2026-12-04/`. Plus procedurally generated city grids (seeded): ~60 bases with 2–6 stops each and candidate pools of 15–30 places across all categories. **No production DB reads.**
- Inject each defect from the corpus with a known fix: an excluded-category stop (fix: replace with an allowed candidate), time overshoot (an extra far stop or a long visit; fix: remove), a back-way leg (tag segments as alley with 40–300 m; fix: avoid_segment), off-preference (a focus-mismatched stop; fix: replace), retrace (fold a loop into out-and-back; fix: reorder or avoid), destination_as_visit (lodging last; fix: set_finish), unasked or extra stop, meal doubling, a disliked place, and clean negatives (label noop).
- Volume: 60 bases × 10 defect types × ~8 variants (which stop, magnitude, day/night) ≈ **4,800 pairs, plus ~1,000 noops**. It scales to 20k by raising the seed count.
- Re-measuring without ORS: leg minutes = haversine × a detour factor calibrated once (1.25 is the default; refit from the Valhalla pilot's local routes, free) ÷ pace. Optional real re-measure goes through the **local Valhalla pilot only** (free). If ORS is ever used, it goes through a disk cache `scripts/aligner/.cache/ors.json` keyed by rounded waypoint pairs, with a hard cap of 100 calls per run and ≥1.6 s between calls (under 40/min), stopping on any 429. Default: ORS off.
- Output: `scripts/aligner/data/synth.jsonl` (gitignored), rows `{features, stopFeatures[], label:{code, stopIndex|null, op}}`.

**2. Teacher distillation: OPTIONAL, gated, not on the default path.** The default "train now" path is **synthetic pairs only**. The owner is not keen on this ("maybe later"), so nothing here runs without his yes.
- **Pilot first (~20 routes):** `scripts/aligner/teach.ts --pilot 20` sends a route (features + names) and the owner's corrections as the rubric to `claude-sonnet-5-5`. The model proposes ops in the same schema. Output is `scripts/aligner/pilot.html` (local file, not deployed): for each route, the route summary, Sonnet's ops, and the deterministic detectors' ops side by side, with **agree / disagree + why** for the owner. Cost: ~4k input + 400 output tokens ≈ $0.012/route, so **≈ $0.25 for 20 routes, hard cap $1** (`pricing.ts` $2/$10 per M, unverified). The owner's yes is required **before the pilot**.
- **Scale only if** his agreement with Sonnet's ops is **≥ 80%** on the pilot (and higher than his agreement with the detectors). Even then it needs a second cost estimate and a yes. Estimate ≈ $12 per 1,000 labels. Hard cap `ALIGNER_TEACHER_MAX_LABELS` (default 300, so ≤ $3.60). A running spend counter aborts at the cap. Before it starts it prints "N labels, max $X" and needs `--yes`. It stops on any billing or credit error.
- Its use, if scaled: label taste cases synthetic data can't express ("this square is boring").

**3. What to train, where.**
- (a) **Op proposer**, first. Two heads: `whichStop` (per-stop binary: is this the bad stop) and `whichOp` (multiclass over op×reason, route-level). Model: scikit-learn `LogisticRegression` first, then `HistGradientBoostingClassifier` (or LightGBM). It is trained locally in `scripts/aligner/train.py` (venv at `scripts/aligner/.venv`, not committed, no npm deps). Exports: LR as JSON weights plus a scaler; GBDT as JSON trees (`model_to_json`/a custom dump). `src/lib/aligner/model.ts` is a ~60-line evaluator (dot product, or a tree walk). Cost ≈ $0 (local CPU, minutes).
- (b) **Mode-3 scorer**: pairwise logistic regression on (variant A, variant B, which is better). From synthetic data, the fixed route beats the defective one. Later from real thumbs. JSON weights replace `weights.default.json` behind `ALIGNER_SCORER=lr`.
- (c) A small LM (fine-tuned Haiku-class or open weights) **only later**: it needs ≥ 1–2k real accepted ops and a separate costed plan.
- Split: **grouped by base route** (no base in two splits), 70/15/15 train/val/test. The 23 real corrections are **never trained on**: they are the gate set.
- **Honest risk:** synthetic defects are not the owner's real taste. A model can learn the injection recipe (e.g. "the far stop is always the bad one"). Guards: randomized injection position and magnitude, noop negatives, and feature ablation. **Gate before any learned part turns on:** on the real-corrections eval, the learned proposer must beat the deterministic detectors on top-1 (stop, op) accuracy by ≥ 10 points, with no more hard-rule rejections and no more "worse" outcomes. If it fails, it stays in shadow mode, and logs only.
- **Done (1b):** synth ≥ 4,000 rows. Test-split metrics are reported in `scripts/aligner/REPORT.md`. Gate result on the 23 cases is recorded. The JSON model loads in TS with a parity test (Python and TS predictions equal on 50 rows).

## 7. Phase 2: logging for learning
- Migration file **only** (applying it needs the owner): `supabase/migrations/20261206100000_aligner_events.sql`. Table `aligner_events(id uuid pk, user_id uuid references auth.users on delete cascade, created_at, build_kind text check in ('ai_build','assistant'), model text, features jsonb, defects jsonb, ops jsonb, applied boolean, rejected_reason text, before jsonb, after jsonb, chosen text check in ('original','aligned','alternative'), outcome text check in ('shown','started','completed','abandoned'), thumbs smallint check in (-1,0,1), why text[] , cost_micros int)`.
  - `before`/`after` = `{stopKinds[], totalMin, km, repeatedKm, backWayShare, focusShare}`: **no coordinates, no place names, no geometry** (privacy). Place identity only as `poi_key` hashes, as in `preference-store.ts`.
  - RLS: insert and select own rows. `learning_consent='granted'` is required to write (as in `/api/memory`). Covered by "Forget everything": add the table to `api/forget-everything/route.ts`.
- **UI hook (none exists today):** `WalkFeedbackCard.tsx` rates stops only after a walk ends. Add a one-line row under the plan summary, before start: 👍 / 👎 + "why" chips (`יותר מדי זמן`, `מקום לא מתאים`, `סמטאות`, `לא מעגלי`, `מקום שלא ביקשתי`). Each chip maps to a DefectCode. Posted to new `POST /api/aligner-feedback` (rate-limited, signed-in, consent-gated). When the Aligner changed something, the line says "תיקנתי: <op>" with "להחזיר" (revert = a strong negative label).
- **Done (2):** an event is written per build when flags and consent are on. Thumbs and why are stored. A unit test confirms no coordinates or names reach the payload. The migration is reviewed but **not applied**.

## 8. Phase 3: learned from real data (when it exists)
- Scorer: hand weights (now), then LR at **≥ 150–300 labelled real pairs** (thumbs or revert), then GBDT at **≥ 500**. Each step must beat the previous one on the 23-case gate set plus a held-out 20% of real events.
- Proposer: retrain (a) on synthetic + real accepted or reverted ops. Real rows get weight ×5.
- New op `add_stop` (for time_undershoot, C03/C11) only after the proposer shows ≥ 80% precision on remove/replace.
- Every **paid** training run (fine-tune, teacher labels) needs a cost estimate and the owner's yes. Local LR/GBDT runs are free.

## 9. Risks and guards
- **Aligner fights Sonnet:** one pass only. Never on stops the walker asked for or pinned. The Sonnet verdict's hard rules are the floor. Shadow mode first, comparing "would have changed" rates.
- **Loops / oscillation:** no re-entry into the tool loop. Max 2 ops. Max 3 ORS calls. A 5 s deadline.
- **Over-correction:** an op is accepted only if severity drops and time and length stay within the owner's caps. Per-defect accept rate is logged, and a code whose revert rate is >30% gets disabled.
- **Quota:** shared routing budget. Skip when <3 calls are left. Overpass reuses the comfort cache.
- **Cost:** the critic is optional, ceilinged and budget-guarded. The teacher is capped and needs `--yes`.
- **Privacy:** no coordinates or names in logs. Corpus records hold no personal data (strip names of people; place names are fine).
- **Synthetic bias:** see 1b. The real-corrections gate is mandatory.

## 10. Build order
P0 bugs 4.1-1..4 (red tests first) → corrections.jsonl + replay harness → Phase 1 detectors/ops/apply/hand scorer in shadow → critic → Phase 1b synth + train + gate → Phase 2 migration file + UI row → Phase 3 when the data thresholds are met. After each: vitest, `tsc --noEmit`, lint, `deps:check`, `graphify update .`. Commit + zip per project rule; push (= preview) only on the owner's yes.

## 11. Owner decisions (yes/no)
1. Fix server bugs 4.1-1..3 (and 4 if its red test fails) before any Aligner code? (rec. yes)
2. Roll out in `ALIGNER_SHADOW` first (log only, show the original) for ≥ 20 builds? (rec. yes)
3. Turn the Haiku critic on (≈ $0.005/build, unverified; capped $0.01/build)? (rec. later, after the detectors' shadow results)
4. Run the live corrections eval once (≤ $9.20 worst case, ~$2 typical, unverified)?
5. Teacher distillation is OPTIONAL. Run the ~20-route side-by-side pilot (≈ $0.25, cap $1)? (rec. later; scale to ≤300 labels / ≤ $3.60 only if agreement ≥ 80%, with a new yes)
6. Local Python venv for training (scikit-learn/LightGBM, free, not committed)? (rec. yes)
7. Max ops per build = 2 and "never longer than +4 min / 8%": OK?
8. Show a "תיקנתי: …" line with a revert button when the Aligner changed the route? (rec. yes)
9. Add the pre-start 👍/👎 + why row (requires `learning_consent`)? (rec. yes)
10. Approve the `aligner_events` migration file for a later apply (you paste it)?
11. Exclusion said mid-chat about the **current** walk: remove matching stops via a confirm card (bug 4.1-2)? (rec. yes)
12. `time_undershoot`: log only now, add stops only in Phase 3? (rec. yes)
