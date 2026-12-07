# Route quality v2: owner rules + best-of-N + cross-family judge + shadow model (plan, 2026-12-06)

Status: **plan only**. Branch `feat/design-r13-port` @ `71835cd`. Nothing built, run or committed; no paid calls made. Supersedes the *direction* of `docs/ALIGNER-PLAN-2026-12-06.md` (v1, unchanged; its corrections table C01–C23, op schema and bug list are reused by reference).
Builder: a Sonnet session, file by file, after the owner's yes per phase. Do not touch the pre-existing uncommitted auth/tsconfig/.gitignore changes.
**HARD RULE (no debt), carried into every phase:** any paid call needs estimated cost + max calls + a hard cap + the owner's explicit yes first. Stop on any billing/credit error. Never enable auto-reload/postpay or raise a cap without a yes. Live evals run as `env -u OPENAI_API_KEY RUN_LIVE_...=1 npx vitest run <file>` (an old exported shell key overrides `.env.local`). DB changes only as migration files the owner applies.

## 0. Architecture in five lines
1. **Owner rules sheet** (`src/lib/ai-builder/owner-rules.ts`, versioned) goes into every Sonnet prompt; hard rules are also enforced in server code.
2. **Best-of-N (N=3):** Sonnet's accepted walk A, + one Sonnet alternative B from the same conversation, + one deterministic variant C (v1 ops applied to A). Each is server-checked.
3. **Deterministic detectors** drop candidates that break a hard rule and flag soft defects. If 1 candidate survives, no judge call.
4. **Cross-family judge** (Gemini 3.1 Pro, calibrated first; fallback OpenAI Sol) picks among structured summaries in random order. Fallback chain: judge → hand scorer → A.
5. **Our own ranker** (local LR/GBDT) trains on synthetic + judge + owner labels, runs in shadow, and replaces the judge only past a numeric gate.

## 1. What happens to v1 (decisive)
| v1 piece | v2 fate |
|---|---|
| Phase 0 server bugs 4.1-1..4 | **Keep, first** (P0). Two metering bugs are added (§2). |
| `corrections.jsonl` + replay harness | **Keep.** It is the source for the rules sheet, the judge calibration and the gate set. |
| Features + detectors (`src/lib/aligner/features.ts`, `detectors.ts`) | **Keep.** They now act as the hard filter and give the judge its flags. |
| Edit ops + apply (`ops.ts`) | **Keep, repurposed.** They generate candidate C. They never override the final pick alone. |
| Hand scorer (`scorer.ts`) | **Keep** as the judge-down fallback. |
| Haiku critic | **Drop.** The judge replaces it. It is also Sonnet's family, so it has a self-preference risk. |
| Sonnet teacher pilot (1b-2) | **Drop.** Judge verdicts from real builds are the distillation labels. |
| 1b synthetic data + local training | **Keep** as the bootstrap for §7. The pairwise ranker comes first; the op proposer comes later. |
| Phase 2 `aligner_events` migration + 👍/👎 row | **Keep, renamed** `route_choice_events` (§6). |
| Phase 3 | Merged into §7. |

## 2. Phase P0: bugs first (free, red→green)
- v1 4.1-1 (exclusions never reach the AI builder), 4.1-2 (chat adds typed `other`), 4.1-3 (time checked one-sidedly; pins beat the budget), and the suspected 4.1-4 (a loop without `noRepeat`). These are exactly as written in v1 §4.1, with a red test first.
- **NEW P0-5, Gemini thinking tokens are not metered.** `src/lib/llm/providers/gemini.ts` returns `outTok = usageMetadata.candidatesTokenCount`. Gemini 3.x Pro bills thinking as output (`thoughtsTokenCount`), so judge spend would be under-counted. Fix: `outTok = candidates + (thoughtsTokenCount ?? 0)`. Test: a fake response with thoughts gets counted. *(Field name unverified against @google/genai 2.13; the builder checks the SDK types.)*
- **NEW P0-6, no price entry for the judge models.** `src/lib/llm/pricing.ts` has no Gemini Pro entry. The "pessimistic" unknown price is the max of the table, **[$2, $10]**, which is *cheaper* than Gemini 3.1 Pro's output ($12/M, third-party figure). Fix: add `"gemini-3.1-pro": [2, 12]`, and make `UNKNOWN_MODEL_PRICE` at least [5, 25] so an unknown id is never cheap. Test: an unknown model costs ≥ every known one. *(Id and price unverified; see §5.)*
- Deliverable: `tests/llm-eval/corrections.jsonl`, as in v1 §4. Each record gets a `rules: [R..]` field once the rules sheet exists.

## 3. Phase P1: the owner rules sheet (free; +~$0.003/build)
**File:** `src/lib/ai-builder/owner-rules.ts`. It is code, not stored state: no DB, and no growth of `AssistantState`.
```ts
export const OWNER_RULES_VERSION = "2026-12-06.1";
export interface OwnerRule { id: string; text: string; sources: string[]; enforced: "server" | "detector" | "prompt"; where?: string; test?: string }
export const OWNER_RULES: OwnerRule[] = [...];
export function ownerRulesBlock(): string  // "Owner rules (v…): R1 …\nR2 …", plain English, one line each
```
**Draft rules** (the builder quotes the owner's wording from each source doc; one line each, ≤ 160 chars):
| id | rule (short) | sources | enforced |
|---|---|---|---|
| R1 | "מעגלי" / back to start = a closed loop. Never an out-and-back, never the same street twice. | C01 C10 C12 C15 C16 C19 | server: `loop` + `no_repeat` in `rule-verdict.ts` (+ P0-4: loop implies noRepeat) |
| R2 | "בלי X" is a hard rule for the whole chat, including stops already on the walk. | C13 | server: `saidNo` + P0-1/2 |
| R3 | Asked time is a target: total within −15%/+5%. Never force a longer walk. | C03 C11 C14 | server `time` (P0-3 adds partial <70%) + detector |
| R4 | A given count is exact. A vague amount ("עוד אחד או שניים") = the smallest. | C08 | detector `count_mismatch` |
| R5 | No stop the walker did not ask for. "Route to X" = A→B. A walk by time: ≤3 stops. | C06 C09 C11 | detector `unasked_stop` |
| R6 | Never say the walk changed unless build_walk built it this turn. | C02 C04 C18 | server (only build_walk changes the map) + prompt |
| R7 | The chosen kinds/theme win: strict = only those; otherwise ≥2 of every 3 stops. | C17 C20 C21 | server for the food theme (`theme.ts`, 74b2f3f) + detector `off_theme` |
| R8 | At most one sit-down meal. No two food stops in a row. | C17 | server (`theme.ts` meal rule) + detector `meal_doubling` |
| R9 | A hotel/address destination is the finish, not a visit. | C22 | detector `destination_as_visit` → op `set_finish` |
| R10 | Avoid alleys, back yards, private paths and house stairs; stricter at night. | C05 C23 | server measure (`back-ways.ts`) + detector `back_way` |
| R11 | Mid-walk edit requests are done by you (remove/add), never "skip it manually". | C07 | prompt |
| R12 | Keep pinned/asked stops and the good stops when changing something else. | C06 C11 C12 | server: pinned check `run.ts` + detector `dropped_stop` |
| R13 | Smallest change, decide by default, no questions with a sensible default. | owner decisions (`assistant/prompt.ts`) | prompt |
| R14 | A fix must not create a new problem (no new rule broken, no longer walk). | 12-04 round-2 conditions | judge/filter invariant |
All 23 corrections are covered. Hard rules (R1, R2, R3-upper, R6, R7-food, R8, R12) **must** have `enforced: "server"` plus a named test.

**Injection (every Sonnet call):** append `\n\n${ownerRulesBlock()}` to the system string in `src/lib/ai-builder/run.ts` (the `AI_BUILDER_SYSTEM` message, ~line 88), in `src/lib/assistant/turn.ts` (`ASSISTANT_SYSTEM`), and in `src/lib/assistant/walk-turn.ts` (the walk-chat system prompt). Each goes behind `OWNER_RULES_PROMPT` (default off until decision 1). It is appended to the **system** text, which `anthropic-tools.ts:108` already marks `cache_control: ephemeral`, so later rounds read it from the cache.
**Budget:** ≤ 2,000 chars (~800 tokens at the pessimistic 2.5 chars/token) ≈ $0.0016 on the first call + cache reads ≈ **$0.003/build** (unverified). Log `ownerRulesVersion` with every build.
**Tests (`tests/ai-builder/owner-rules.test.ts`):** ids unique; each rule has ≥1 source; `ownerRulesBlock().length ≤ 2000`; **coverage**: every id in `corrections.jsonl` is cited by some rule; every `enforced:"server"` rule's `test` file exists; all three prompts contain the block when the flag is on and are byte-identical to today's when it is off.
**Adding a new correction (one place, tested):** (1) append `C24` to `corrections.jsonl`; (2) cite it in an existing rule or add `R15`, and bump `OWNER_RULES_VERSION`; (3) if it is hard, add server enforcement + a red test, then set `enforced:"server"`; (4) add a judge-calibration pair for it (§5). The coverage test fails until steps 1–2 are done.

## 4. Phases P2–P3: best-of-N + judge (free to build, all fakes)
**Pipeline** (inside `runAiBuild`, after the pinned check accepts `run.action`, ~line 140; only when `ROUTE_BEST_OF_N` is on, the call is not mid-walk, and the build is a fresh plan):
```
A = Sonnet's accepted walk (unchanged path)
B = one continuation call in the same conversation: tool `propose_alternatives`
    {walks:[{stop_ids:string[], ordered:boolean, why:string<=120}] max N-1}
    from candidates already found (no new search tools); effort "medium"
C = v1 detectors(A) -> ops -> applyOps(A)  (only if a detector fires; 0 LLM calls)
each of B, C -> the same server check as build_walk (runTool("build_walk") on a cloned state);
    rejected -> dropped. Routing: ≤ 3 calls per variant, from the same makeBudget(TURN_ROUTING_CALLS)
survivors = [A,B,C].filter(hardRulesOk && pinned/asked kept && total ≤ asked+5%)
if survivors.length === 1 -> pick it (no judge)
else judge(shuffle(survivors)) -> winner | fallback: handScorer(survivors) -> A
```
**Why one continuation call, not N full builds:** B reuses the found candidates and the cached system prompt. It is about one extra call (~$0.04–0.07) instead of 2 more full builds (~$0.25–0.50), and it stays inside today's `AI_BUILD_CEILING_USD` $0.40. The `ROUTE_BEST_OF_N_MODE=independent` flag (N parallel builds) exists **for evals only**.
**Cost guard:** the whole best-of-N must fit inside the existing `costCeilingMicros`. Before B, check `billed + estimateCallMicros(...) ≤ ceiling`; before the judge, check `+ ROUTE_JUDGE_CEILING_USD` (default $0.03). If either doesn't fit, skip it and keep A. The judge's spend is added to `billedMicros`, so `runMeteredTurn` meters it against `LLM_CAP_USD_*` and `LLM_DAILY_BUDGET_USD`. Add a separate daily cap `ROUTE_BEST_OF_N_DAILY_USD` (default $1) that turns best-of-N off for the rest of the UTC day when reached.

**New module `src/lib/route-choice/`:** `summary.ts` (candidate → judge summary), `judge.ts`, `fallback.ts`, `log.ts`, `index.ts` (`chooseRoute`). Lib only; it reuses `src/lib/aligner/*` from v1 Phase 1.
**Judge input (privacy by construction):**
`{rules: ownerRulesBlock(), request: {askedMin, loop, excludeKinds, theme, focus, count, night, pace}, candidates: [{label:"X|Y|Z", stops:[{kind, name, visitMin, asked, pinned}], legsMin[], totalMin, km, endGapM, repeatedKm, backWayM, verdict:{rule:status}[], flags:[DefectCode]}]}`.
**Not sent:** the walker's raw text, user id, coordinates, the origin, or names of lodging/address/`other` stops (shown as `"<destination>"`). Public place names are allowed, wrapped in `wrapUntrusted`. Labels X/Y/Z are shuffled per call (crypto RNG); the permutation is logged.
**Judge output (JSON schema, via the existing `ProviderCall` in `gemini.ts`/`openai.ts`):** `{winner:"X"|"Y"|"Z", confidence:0..1, reason: string<=200, violations:{X:[R..],...}}`. Anything invalid, an unknown label, a timeout or an error goes to the fallback. `maxOutputTokens` is 600. Gemini thinking is set to low if the SDK accepts it (gemini.ts notes that `thinkingConfig` 400s on some models: guard it behind a try-without-it retry, ≤1 retry).
**Fallbacks / kill switch:** `ROUTE_BEST_OF_N=off` (default) = today's behaviour, byte-identical (snapshot test of the `/api/ai-walk-plan` response). `ROUTE_JUDGE_MODEL=none` = hand scorer only. Judge down = hand scorer. Hand scorer throws = A. A billing/credit error from the judge sets an in-process `judgeDisabledUntil = end of UTC day` and logs loudly.
**Flags (all default off):** `OWNER_RULES_PROMPT`, `ROUTE_BEST_OF_N`, `ROUTE_BEST_OF_N_MODE=continuation|independent`, `ROUTE_BEST_OF_N_N` (3), `ROUTE_BEST_OF_N_USERS` (comma list; empty = nobody; start with the owner's id from `LLM_OWNER_USER_IDS`), `ROUTE_BEST_OF_N_SHADOW` (pick and log, but return A), `ROUTE_BEST_OF_N_DAILY_USD` (1), `ROUTE_JUDGE_PROVIDER` (gemini|openai), `ROUTE_JUDGE_MODEL`, `ROUTE_JUDGE_CEILING_USD` (0.03), `ROUTE_JUDGE_TIMEOUT_MS` (10000), `ROUTE_BEST_OF_N_DEADLINE_MS` (25000), `ROUTE_RANKER=off|shadow|on`.
**Logging (until the migration is applied):** one structured `console.info("[route-choice]", …)` line per build, with no names or coordinates: `{rulesVersion, n, survivors, dropped:{label,reason}[], perm, judgeModel, winner, confidence, reasonHash?, fallbackUsed, rankerPick, costMicros:{A,B,judge}, ms:{B,C,judge}}`. The judge's free-text reason is logged only to the DB table (§6), not to Vercel logs.
**Tests (free, `tests/route-choice/*.test.ts`, fake `call`s):** flag off → 0 extra calls; B goes through the same build_walk check, and a B that breaks a rule is dropped; one survivor → judge not called; shuffle uses the permutation and maps the winner back correctly; a judge that returns garbage/timeout/error/billing error → hand scorer → A; the cost ceiling skips B or the judge; a mid-walk/`autoResume` build makes 0 extra calls; the summary has no coordinates/origin/raw text/lodging names (property test over fixtures); an injection payload in a place name (`tests/fixtures/injection-payloads.ts`) stays inside `<data>`; the daily cap turns best-of-N off.
**Scope:** fresh AI builds (`/api/ai-walk-plan`) only. The assistant chat's first build can follow later (decision 4). Small chat edits and mid-walk rebuilds are **never** best-of-N ("smallest change" rule).

## 5. Judge choice and calibration (P4, paid: needs yes)
**Recommendation: Gemini 3.1 Pro as judge, OpenAI `gpt-6.1-sol` as alternate.**
- *Is Gemini at Sonnet's level?* Not as the main builder: the indicative aggregator numbers put Sonnet 5.5 well ahead on agentic/tool use (81.8 vs 57.6) and HLE (56.9 vs 45.4), and the owner rejected Gemini as main. Judging is a narrower task: compare 2–3 structured summaries against 14 written rules, with no tools. The two are close on that kind of reasoning. *All benchmark figures are third-party and unverified.*
- A cross-family judge avoids self-preference (arXiv 2410.21819, 2609.17857): not Sonnet, not Haiku.
- The plumbing exists: `GEMINI_API_KEY`, `@google/genai` 2.13, a JSON-schema mode in `gemini.ts`. Sol is already configured as the OpenAI primary.
- **Unverified:** the exact id (`gemini-3.1-pro` vs `gemini-3.1-pro-preview`) and the price ($2/$12 per M). Before P4, confirm the id with a free `models.list` call (no tokens billed) and the price on Google's pricing page; update `pricing.ts`. Also unverified: whether the key is on a free tier. If it is, Google may use prompts for training: one more reason for the no-PII summary.
**Calibration set (free to build):** `tests/llm-eval/judge-pairs.jsonl`:
(a) 23 pairs from the corrections: the wrong route summary vs the corrected one (desired op applied). The owner's side is known.
(b) ≥30 owner-labelled pairs: `scripts/judge/make-pairs.ts` builds pairs from fixtures and synthetic routes (free), and `scripts/judge/label.html` (local, not deployed) shows them side by side with a tiny SVG sketch. The owner clicks X / Y / tie + a why chip, and the result is saved as JSONL.
**Calibration run** `tests/llm-eval/judge-calibration-live.test.ts` (opt-in `RUN_LIVE_JUDGE_CAL=1`). Each pair runs in **both orders**. Judges: Gemini 3.1 Pro and Sol, plus Gemini 3.1 Flash-Lite as a cheap baseline.
Max calls: 53 pairs × 2 orders × 3 judges = **318 calls**. Estimate ~$0.015/call for Pro/Sol and ~$0.001 for Flash-Lite, so **≈ $3.3 total; hard cap $6** (a running spend counter aborts). It stops on any billing error. *Estimate unverified.*
**Pass threshold, per judge:** agreement with the owner **≥ 80%** on non-tie pairs, **and** position consistency (same winner in both orders) **≥ 85%**, **and** 22/23 on the corrections pairs. Pick the cheapest judge that passes. If none passes, `ROUTE_JUDGE_MODEL=none`: the hand scorer picks, and best-of-N stays in shadow until the judge is re-calibrated.

## 6. Cost, latency, rollout
**Cost per build (all unverified estimates; no measured Sonnet build cost was found in the repo or docs):**
| part | est. $/build | basis |
|---|---|---|
| Sonnet build A, today | 0.12–0.25 | 5–8 rounds, ~4k→20k input tokens growing per round, high effort; `pricing.ts` $2/$10; ceiling $0.40 |
| + owner rules sheet | +0.003 | ~800 tokens, system cached |
| + alternative B (1 continuation call) | +0.04–0.07 | ~20k input + ~1k output |
| + variant C | +0 LLM | +≤3 ORS calls |
| + judge (Gemini 3.1 Pro) | +0.01–0.02 | ~2.5k in, ~0.3k out + ~1k thinking at $2/$12 |
| **total best-of-N** | **≈ 0.18–0.35** | **≈ $18–35 / 100 builds** (today ≈ $12–25 / 100) |
| independent N=3 (eval only) | 0.40–0.80 | breaks the $0.40 ceiling |
**Caps:** the per-build total stays under `AI_BUILD_CEILING_USD` $0.40 (no change). A free user's `LLM_CAP_USD_FREE` default of $0.25/day allows about one best-of-N build a day (today: one to two). The global `LLM_DAILY_BUDGET_USD` default of $3 allows about 9–16 best-of-N builds a day. Changing any cap needs a separate owner yes. *How `reserveMicros: buildCeiling` ($0.40) interacts with the $0.25 free cap is unverified; the builder reads `llm-client.ts runMeteredTurn` and reports before P3.*
**Latency:** B is one Sonnet call at medium effort (~6–15 s). C's routing and B's routing run in parallel (`Promise.all`). The judge has a 10 s timeout. Together that adds ~10–25 s, under `ROUTE_BEST_OF_N_DEADLINE_MS` 25 s: past the deadline, the best survivor so far wins via the hand scorer. If A alone took >60 s, B is skipped (the build timeout is 100 s; add `export const maxDuration = 120` to `ai-walk-plan/route.ts`, as `assistant/route.ts` has).
**What the user sees:** the existing "building…" state, plus a client-side timed label (no streaming): from 20 s, "משווה בין כמה מסלולים…". In **shadow** mode there is no added latency. A is returned at once, and B + C + the judge run in `after()` from `next/server` (Next 16.4), so they are logged only. Shadow still costs money (B + judge ≈ $0.05–0.09/build), under the daily cap.
**Rollout:** (1) owner-only shadow for ≥20 builds; (2) owner-only live; (3) others, only with a new yes and a cost review.
**Migration file only (owner applies):** `supabase/migrations/20261206110000_route_choice_events.sql`. Table `route_choice_events(id uuid pk, user_id uuid references auth.users on delete cascade, created_at timestamptz default now(), rules_version text, candidates jsonb /* summaries: kinds, minutes, km, flags; poi_key hashes, no coords/names */, dropped jsonb, perm text, judge_model text, judge_winner text, judge_confidence real, judge_reason text, fallback text, ranker_pick text, shown text, thumbs smallint check (thumbs in (-1,0,1)), why text[], cost_micros int)`. RLS: insert/select own rows; writes need `learning_consent='granted'`. Add the table to `api/forget-everything/route.ts`. The 👍/👎 + why-chips row before start is as in v1 §7, posting to `POST /api/route-feedback`. A test asserts no coordinates or names in the payload.

## 7. Our own model, in shadow (P5+, local training free)
- **What:** a pairwise ranker `P(X better than Y | features(X) − features(Y), request flags)`. It uses the v1 §5 features plus detector severities. Model: scikit-learn `LogisticRegression` first, then `HistGradientBoostingClassifier`. It is trained in `scripts/ranker/train.py` (venv at `scripts/ranker/.venv`, not committed) and exported as JSON. `src/lib/route-choice/ranker.ts` evaluates it in ≤80 lines, with a Python↔TS parity test on 50 rows.
- **Labels and weights:** v1 1b synthetic pairs (fixed beats defective) w=1. Judge verdicts w=1, only when confidence ≥0.6; these are **distillation from the judge**, so the ranker can at best copy it from them alone. Owner labels (pair clicks, 👍/👎, a revert to A) w=5; **owner labels always outrank** (a conflicting judge label on the same pair is dropped). The 23 corrections are **never trained on**: they are the gate set.
- **Shadow:** `ROUTE_RANKER=shadow` scores the survivors on every best-of-N build and logs `ranker_pick` next to `judge_winner`. Cost $0, <5 ms.
- **Promotion gate (all required, then the owner's yes):** (1) a held-out set of **≥100 owner-labelled pairs**, time-split (newest 30%), never trained on; (2) ranker agreement with the owner ≥ judge agreement **+5 points**, with a paired-bootstrap 95% CI lower bound > 0; (3) ≥ the judge on the 23-case gate, with **0** picks of a candidate that breaks a hard rule (these are filtered anyway; the test checks the filter is upstream); (4) ≥200 shadow builds logged. Then `ROUTE_JUDGE_MODEL=none, ROUTE_RANKER=on`. The judge stays as a 10% audit sample only with a yes.
- **Later (separate gate):** if the ranker over C-style deterministic variants (extra ops, reorders) matches the owner as well as with Sonnet's B, drop call B (saves ~$0.05/build). The same gate shape applies: ≥100 held-out owner pairs, ≥ parity, owner yes.
- **Honest risk:** owner labels accumulate slowly, so the gate may take months. That is expected and by design.

## 8. Build order (each phase: red→green tests, `vitest`, `tsc --noEmit`, lint, `deps:check`, `graphify update .`; commit + zip per project rule; push = preview only on the owner's yes)
| phase | content | paid? |
|---|---|---|
| P0 | v1 bugs 4.1-1..4, P0-5 Gemini thought tokens, P0-6 price table; `corrections.jsonl` | free |
| P1 | `owner-rules.ts` + injection into 3 prompts + coverage/size tests | free (live effect ~+$0.003/build once the flag is on) |
| P2 | v1 features/detectors/ops/hand scorer (`src/lib/aligner/`), used as filter + variant C | free |
| P3 | `route-choice/` (B continuation, summary, judge with fake calls, fallbacks, flags, log, after() shadow) | free |
| P4 | judge pairs + `label.html` (free); **calibration run (≤318 calls, ≈$3.3, cap $6)** | **yes needed** |
| P5 | **live best-of-N eval** on the 23 cases (`best-of-n-live.test.ts`, `RUN_LIVE_BEST_OF_N=1`): ≤23 builds × ≤$0.40 = **≤$9.20 worst, ~$5 typical, cap $10**. Report fixed / unchanged / worse vs plain Sonnet+rules | **yes needed** |
| P6 | owner-only shadow (≥20 builds, cap `ROUTE_BEST_OF_N_DAILY_USD=1`), then owner-only live | **yes needed** (≈$0.05–0.09/build extra) |
| P7 | `route_choice_events` migration file + feedback row + `/api/route-feedback` | free (apply = owner) |
| P8 | ranker synth + train + shadow; promotion gate (§7) | free (local) |
**Done for P3:** all fakes green; flag-off snapshot identical; on the 23 recorded bad routes (mocked model = recorded A, scripted B), the pipeline never returns a candidate that breaks a hard rule, and it returns a fixed one in ≥ 15/23 cases where a fix exists.

## 9. Risks
Judge position or length bias (shuffle + calibration in both orders). Judge drift after a provider update (pin the model id; re-run calibration on any id change; cap $6). B being a near-copy of A (require ≥2 differing stops or a different order; else drop). Extra latency (shadow first; 25 s deadline). Cost creep (everything inside the existing $0.40 ceiling + a daily best-of-N cap). PII (structured summaries only; property test). Rules sheet bloat (2,000-char test). Synthetic bias in the ranker (owner-label gate).

## 10. Owner decisions (yes/no)
1. Put the owner rules sheet into every Sonnet prompt (builder, chat, walk chat), ~+$0.003/build? **Rec: yes.**
2. Fix v1 bugs 4.1-1..4 + the two metering bugs (P0-5/6) before anything else? **Rec: yes.**
3. N=3 as A + one Sonnet continuation alternative + one deterministic variant (not 3 independent builds)? **Rec: yes.**
4. Best-of-N only on fresh AI builds (not mid-walk, not small chat edits); assistant-chat first builds later? **Rec: yes.**
5. Judge = Gemini 3.1 Pro (alternate: Sol), only after it passes calibration (≥80% owner agreement, ≥85% position consistency)? **Rec: yes.**
6. Label ≥30 pairs yourself in a local page (≈20 min, free)? **Rec: yes.**
7. **Paid:** judge calibration run, ≤318 calls, ≈$3.3, hard cap $6? **Rec: yes, after P3.**
8. **Paid:** live best-of-N eval, 23 cases, ~$5, hard cap $10? **Rec: yes, after P4 passes.**
9. Rollout: owner-only shadow (≥20 builds, $1/day cap) → owner-only live → others on a new yes? **Rec: yes.**
10. Keep `LLM_DAILY_BUDGET_USD` $3, `LLM_CAP_USD_FREE` $0.25 and `AI_BUILD_CEILING_USD` $0.40 unchanged (best-of-N fits inside them)? **Rec: yes, keep.**
11. Show the judge's reason to the walker? **Rec: no for now (log only).**
12. Drop the Haiku critic and the Sonnet teacher pilot from v1? **Rec: yes.**
13. Approve the `route_choice_events` migration file + the 👍/👎 row (you apply the SQL)? **Rec: yes.**
14. Local Python venv for the ranker (free, not committed)? **Rec: yes.**
15. Ranker promotion gate as in §7 (≥100 held-out owner pairs, +5 points over the judge, CI > 0, ≥200 shadow builds)? **Rec: yes.**

## 12. Addendum — judge tournament + diffusion (2026-12-06)
Plan only; nothing run. Prices: `src/lib/llm/pricing.ts` unless marked. *Unverified* = not checked against a provider's pricing page today.

### 12.1 Judge tournament (replaces the fixed pick in §5; same P4 phase, same yes)
Owner asked: can Haiku choose, or isn't "jev" (Gemini or GPT/Sol, to be confirmed) the best? **Let the data decide.** Every candidate judge sees the same pairs in both orders, with the same prompt and the same JSON schema.
| judge | id | price in/out per M | why in the tournament |
|---|---|---|---|
| Haiku 5.5 | `claude-haiku-5-5` | $0.10/$0.50 (in `pricing.ts`, *unverified*; if it is really ~$1/$5 like Haiku 4.5, cost ×10, still small) | cheapest and fastest; **same family as Sonnet**, so self-preference risk (arXiv 2410.21819) |
| Gemini 3.1 Pro | `gemini-3.1-pro(-preview)` | $2/$12 (*unverified*, not in `pricing.ts`) | cross-family |
| OpenAI Sol | `gpt-6.1-sol` | $2/$10 | cross-family, already the OpenAI primary |
| Gemini 3.1 Flash-Lite | `gemini-3.1-flash-lite` | $0.25/$1.50 | cheap baseline (as in §5) |
**Self-preference guard for Haiku:** (1) the summary never carries Sonnet's prose: `why` strings from B and any model text are stripped, so candidates are structured fields only (add this to the §4 summary property test); (2) a **family-bias metric**: on pairs where the owner prefers the deterministic C (or the corrected route) over a Sonnet-written A/B, the judge's pick rate for the Sonnet side minus the owner's rate must be **≤ 10 points**. Haiku must pass it; the others are reported too.
**Scoring per judge:** owner agreement on non-tie pairs; position consistency (same winner in both orders); corrections score (x/23); family-bias gap; cost/call; p50 latency.
**Selection rule:** (1) drop any judge failing §5 thresholds (≥80% agreement, ≥85% consistency, ≥22/23) or the bias gap; (2) among the survivors, the top agreement wins **unless** a cheaper survivor is within 5 points (with ~53 pairs the 95% CI is about ±11 points, so smaller gaps are noise): then the cheaper one wins. Tie on both → lower latency. (3) No survivor → `ROUTE_JUDGE_MODEL=none` (hand scorer), as in §5. Haiku can win only through the data, not by default.
**Cost delta vs §5:** add Haiku as a 4th judge. Max calls 53 pairs × 2 orders × **4** judges = **424** (was 318; +106). Haiku ≈ 2.5k in + ~1.3k out ≈ $0.001/call at the table price (≈ $0.009 if priced like Haiku 4.5) → **+$0.11 (worst +$0.95)**. Total **≈ $3.4 (worst ≈ $4.3); hard cap stays $6**, plus a per-judge sub-cap of $2.5 in the running counter. Stop on any billing/credit error. One owner yes covers it (decision 7 amended). Free to build: `ROUTE_JUDGE_PROVIDER` gains `anthropic` (the existing Anthropic tools provider, no tools, JSON out).
**Recommended extra (free):** raise owner-labelled pairs from ≥30 to ≥60 before the run; at 30 the tournament cannot separate judges closer than ~15 points.

### 12.2 Diffusion: honest fit check
**(a) Diffusion LLMs as a text generator D.**
- *Inception Mercury 3* (2026-10-19): `mercury-3`, OpenAI-compatible API, **$0.10/$0.35 per M at a "50% off" launch price** (end date not announced; *unverified* list price). Its models page documents no tool calling and gives no head-to-head with Claude/GPT. Mercury 2.5 lists tools + JSON schema on OpenRouter. Speed claim: ~1,000 tok/s.
- *Gemini Diffusion*: still an experimental demo/waitlist; **no public paid API** found. *DiffusionGemma* (open weights, 2026-06) would mean self-hosting a GPU: no.
- *LLaDA / Dream (open)*: the 2026 study arXiv 2601.12979 finds current diffusion LLMs **not reliable agent backbones**. They break strict JSON schemas and hallucinate tool parameters, and do better only at non-causal sub-tasks (tool selection, summarising).
- *Fit:* a route here is "choose 4–10 stop ids from a found candidate list, order them, fit the time budget". D would not run the multi-round tool loop. At most it could answer B's one-shot `propose_alternatives` call. Its value would be **diversity**, not quality, and any non-Sonnet model gives that. Costs that come with it: a **new vendor** (new key, new billing account, unknown postpay terms), a new privacy surface, and an unproven ability on spatial/time reasoning.
**(b) Diffusion for the routing itself (DIFUSCO, T2T, DIFU-Ada, DiffTraj).** These win on TSP-50…1000 against *plain 2-opt* (2-opt gap ~3% on TSP-50/100; T2T ~0.04–0.18%). Our tours have ≤~12 stops. At that size `tsp-planner.ts` (nearest-neighbour + 2-opt + best loop order) is already at or near optimum, and exact enumeration is cheap. Our real problem is **selection under owner taste** (orienteering + soft rules), not geometry. DIFU-Ada's zero-shot orienteering still shows a ~4% gap on PCTSP-20. A trained route-diffusion model needs a large corpus of solved instances. Ours would come from our own solver/detectors (~4,800 synthetic pairs planned), so it would learn to **imitate our deterministic code**, at best. The 23 real corrections are too few to train on and are reserved as the gate. DiffTraj generates GPS-like trajectories, not stop choices. **Hype for our case.**
**(c) Recommendation.**
- Diffusion for routing/ordering: **drop.**
- Diffusion LLM as candidate D: **park until data.** Revisit only if P6 shadow logs show B wins the judge in ≥25% of builds (that would show diversity pays). If the owner wants an answer now, run one **offline** micro-experiment, not production shadow:
  - flag `ROUTE_CANDIDATE_D=off|eval` (eval scripts only; the runtime never reads it); `ROUTE_CANDIDATE_D_MODEL=mercury-3`, via an OpenAI-compatible base URL.
  - Input: the §4 judge summary of the found candidates (kinds, public names in `wrapUntrusted`, the pairwise walking-minutes matrix, the request flags). **No coordinates, origin, raw walker text, user id or lodging names.** Output: the `propose_alternatives` schema, then the same server check + detectors.
  - Control arm: the same call with Haiku 5.5, so "diffusion" is not confused with "just another model".
  - Max calls: 23 cases × 3 samples × 2 arms = **138**. Mercury ≈ 20k in + 1k out ≈ $0.0024/call (≈ $0.005 at an assumed 2× list price); Haiku ≈ $0.0025 (table price, *unverified*). **≈ $0.35–0.70 total; hard cap $1.** It needs a new Inception account with **prepaid credit only, no auto-reload**, opened by the owner, plus an owner yes. Stop on any billing error.
  - Success (all required): D passes the hard-rule filter in ≥50% of cases; D differs from A by ≥2 stops or order in ≥70%; the calibrated judge picks D over the best of A/B in ≥20%; **and** D beats the Haiku control arm on that rate by ≥5 points. Otherwise drop D for good.
  - Where it plugs in: after P5 (it needs the P3 pipeline + the P4-calibrated judge); runs as `tests/llm-eval/candidate-d-live.test.ts` with `RUN_LIVE_CANDIDATE_D=1`.
- Sonnet stays the main builder in every case.
**Sources:** inceptionlabs.ai/models; unite.ai (Mercury 3 launch); openrouter.ai/inception/mercury-2.5; deepmind.google/models/gemini-diffusion; arxiv.org/abs/2601.12979; arxiv.org/abs/2302.08224 (DIFUSCO); arxiv.org/abs/2502.02941 (Fast T2T); arxiv.org/abs/2406.19705 (DISCO table); arxiv.org/abs/2502.12188 (DIFU-Ada); arXiv 2410.21819 (self-preference).
**Owner decisions added:** 16. Judge tournament with Haiku as a 4th judge (≤424 calls, ≈$3.4, cap $6, replaces decision 7)? **Rec: yes.** 17. Label ≥60 pairs instead of 30? **Rec: yes.** 18. Diffusion routing model? **Rec: drop.** 19. Mercury D micro-experiment (138 calls, ≈$0.35–0.70, cap $1, new prepaid account)? **Rec: park; only if you want the answer now, after P5.**

## 13. Owner experiment — Sonnet (as today) + diffusion candidate, Jev judges (2026-12-06)
Owner decision: run an experiment now. Sonnet keeps building exactly as today (candidate A). Add one diffusion candidate (D, Mercury 3). **Jev (TypeSafe AI)** picks between them. Supersedes decision 19's "park". Judge tournament (§12) stays the long-term path; Jev joins it as a 5th judge.
- **Why Jev fits as judge:** it is a decision model, not a text generator. The menu-ai-demo already uses it (`~/Documents/menu-ai-demo/jev.js`): request = `{model, state, questions:{x:{type:'choice', instructions, criteria:{key:{definition}}}}}` → response `answers.x.probabilities`. A route pick is exactly one `choice` question: criteria = {A, D, NONE}. Price there: ~$0.042 / M input tokens, output free (guard.js, from docs.typesafe.ai/models.md — re-verify). ≈ $0.0001–0.0003 per judgment.
- **D without tool calls:** Mercury gets the stripped candidate-POI list that A's build already fetched (names, kinds, minutes, pairwise walk minutes, owner rules sheet; NO coordinates of the walker, origin text, user text or ids) and returns JSON `{stops:[poiId...]}` in order. Code validates (schema, ids exist, time budget), builds legs with the existing planner, then the §2 detectors run on A and D alike.
- **Judge input:** structured summaries of A and D in random order (§3 format) + owner rules sheet. Order-swap: ask twice (A/D and D/A); a pick counts only if both agree, else "tie". Log Jev's probabilities.
- **Files (Sonnet builds):** `src/lib/llm/providers/jev.ts` (port of menu-ai-demo `call()`; env `JEV_KEY`, `JEV_URL`, `JEV_MODEL`, `JEV_DISABLED`; hard per-run USD cap), `src/lib/ai-builder/candidate-d.ts` (Mercury, env `INCEPTION_API_KEY`, `ROUTE_CANDIDATE_D`), `src/lib/ai-builder/judge-jev.ts`, `tests/llm-eval/jev-judge-experiment.test.ts` (`RUN_LIVE_JEV_EXPERIMENT=1`, writes `tests/llm-eval/results/jev-experiment-<date>.jsonl`). Unit tests with fake providers first (red→green), no network.
- **Run:** the 23 correction cases, 1 build each. Per case: 1 Sonnet build (A) + 1 Mercury call (D) + 2 Jev calls. Max calls: 23 Sonnet builds (each with its own tool-call loop, existing per-build $0.40 ceiling), 23 Mercury, 46 Jev. Cost ≈ Sonnet $3–6 + Mercury ≤$0.10 + Jev ≤$0.02 ⇒ **≈$3–6, hard cap $8** (run aborts at cap). `env -u OPENAI_API_KEY`. Stop on any billing/credit error.
- **Prereqs (owner):** (1) TypeSafe: auto-refill OFF confirmed, small prepaid balance; preferably a separate key for Traike rather than reusing the menu-demo key. (2) Inception: new account, prepaid credit only, auto-refill OFF; key into Traike `.env.local`. (3) Explicit yes for the run cost. (4) Privacy: TypeSafe and Inception receive only stripped summaries.
- **Report:** per case A vs D vs Jev pick vs owner's known correction (does the picked route avoid the defect the owner corrected?); D validity rate; Jev order-swap consistency; Jev agreement with owner where determinable. Owner reviews ≥10 cases side by side.
- **Decision after:** if Jev agrees with the owner ≥80% with ≥85% swap consistency → Jev becomes the default judge candidate in P4. D kept only under §12's success criteria.

# §14. Judge benchmark before any decision on Jev (Opus plan, 2026-12-06)

Status: **plan only**, branch `feat/design-r13-port` @ `92cc136`. This replaces the "decision after" bullet in §13. Mercury/D stays deferred and is not planned here. The no-debt rule from §0 applies to every paid step: cost and max calls are stated first, nothing runs without the owner's explicit yes, the run stops on any billing or credit error (the underlying cause chain is checked too), and every loop is capped.

## 14.1 What the 12-06 run actually showed

**(a) Jev had a preference. The decision layer threw it away (free re-score of the logged probabilities).** `judge-jev.ts` adds TIE as a full option, requires the top label to be non-TIE and ≥ `MIN_PROB` 0.4, and `judgeWithSwap` then requires both orders to pass that test. TIE was the top answer in 16 of 18 calls. If TIE is left out and only X and Y are compared:

| case | A / B min (asked 90) | B's share of X+Y, order 1 / order 2 | Jev leans | hand scorer |
|---|---|---|---|---|
| C01 | 80 / 85 | .98 / .95 | B | B |
| C03 | 71 / 81 | .78 / .67 | B | B |
| C06 | 71 / 83 | .55 / .57 | B (weak) | B |
| C08 | 42 / 34 | .03 / .06 | A | A |
| C12 | 80 / 78 | .39 / .03 | A | A |
| C13 | 84 / 86 | .90 / .84 | B | B |
| C15 | 80 / 78 | .12 / .02 | A | A |
| C16 | 80 / 81 | .80 / .89 | B | B |
| C20 | 84 / 86 | .73 / .77 | B | B |

- Jev leaned the same way in both orders in **9 of 9 cases**. Its lean matched the hand scorer in 9 of 9 (the hand scorer picks the walk closer to the asked time).
- **C03 and C06 did not flip with position.** B led in both orders in both cases. What changed between orders was whether B or TIE came out on top.
- Those two are also the only pairs in the run with a rules-based answer. A was 71 of 90 min (79%), outside R3's −15% window; B was inside it. Jev leaned B in both.
- `jevPick` in the results file is really the hand scorer's pick (`fallbackUsed: "tie"`), so that column is misleading.
- Conclusion: the run neither shows that Jev is weak nor that it is good. It shows that (1) the TIE and threshold rule hid Jev's signal, and (2) the pairs had nothing to decide.

**(b) Why only 9 of 21 cases got a B.** `chooseRoute` dropped nothing (`dropped: []` in every row), so in 12 cases `makeB` itself returned null. Neither `makeB` nor `settle()` records why, so the exact cause is unknown. The candidates from the code (`best-of-n.ts`, `run.ts`, `anthropic-tools.ts`):
1. **No tool call.** The tool cannot be forced (`anthropic.ts`: forced `tool_choice` returns 400 on the newest models). The only nudge is a user line, so at effort "medium" Sonnet can simply answer in text.
2. **Output cut off.** `ALT_MAX_OUTPUT_TOKENS` is 600, which becomes the 1,024 floor. Thinking counts against that budget, and `callAnthropicTools` drops tool calls when `stop_reason` is `max_tokens`.
3. **History without tool results.** `run.ts` returns from inside the tool loop as soon as `build_walk` is accepted. Any tool calls that came after it in the same response never get a `tool_result`, and the API rejects that history with a 400, which `settle()` swallows. Probably rare.
4. **B refused by `build_walk`** (verdict broken), or B used stop ids that are not in `state.candidates`.
5. **Deadline.** `withDeadline` gives up at 25 s (`ROUTE_BEST_OF_N_DEADLINE_MS`).

**(c) Why C never appeared.** `variantC` runs only if `detectDefects(A)` fires and yields a valid op. It fired twice:
- **C08 (`time_undershoot`):** `proposeOps` has no op for this defect.
- **C21 (`off_preference`):** the replacement put a second 45-min food stop in place of a 30-min landmark (84 → about 99 min, over 90), so `build_walk` refused it. The replace op does not check time.

Most detectors cannot fire in product best-of-N at all:
- The `RouteRequest` built in `run.ts` never sets `night`, `directTo` or `focusStrict`. That turns off back_way's night threshold, `unasked_stop` and `off_theme`.
- `routeFeatures` is never given `backWayM`, `votes` or `detourMin`, and back-ways are not measured in the server verdict.

**(d) Why no candidate ever had the owner's defect.**
- **Hard rules are filtered before the judge.** `build_walk` refuses any `not_met`: `no_repeat` fails above 0.05 km, which is stricter than the detector's 0.15 km; `time` fails above the asked minutes; `buildRefusal` refuses excluded kinds, a strict theme and two meals. Defects under R1, R2, the upper half of R3, R8 and R12 can never reach a judge.
- **The fixture world cannot produce defects.** `bentRoute` never retraces (by design). There is no lodging and no back-way data. The nearest places are a museum at 146 m (60-min visit) and a market at 255 m (30 min), so no 30-min walk exists; C11 and C14 were therefore correct refusals under R3.
- **`requestForCase` drops context:** pace, night, destination, asked stops, and the theme. The theme only reaches `preferredKinds`, not `params.theme`/`focus`, so the server's theme rules never ran.
- **Four cases are chat behaviour, not walk shape:** C02, C04, C18 (R6) and C07 (R11).

**What to change.** The experiment stops depending on generation (14.2). The product gets the small fixes in step 8: free, behind the existing flags, and needed before P6 shadow means anything. The 12-06 experiment file is kept as history and not re-run.

## 14.2 Labeled pair benchmark

**Recommendation: deterministic defect injection at the features level. No Sonnet and no router.**
- Judges only ever see `JudgeSummary` plus the request, so pairs can be built directly as `RouteFeatures` + names and passed through the real `summarize()`.
- Recorded real walks would bring user data and still be filtered by the server.
- Richer fixtures would need a fake router that retraces and fakes back-ways, and hard-rule cases would still be filtered.

**Base walks.** The 21 A walks from the 12-06 run (kinds, totalMin, km), widened to 2–4 stops where an injection needs room. Names come from a small curated list of public Tel Aviv places by kind (`bench/places.ts`). There are no coordinates and no walker text. `request_he`, `quote`, `wrong` and `doc` are never copied (tested).

**Inverse ops** (reverse of the fixes; the clean walk is the ground truth):

| rule | injection on the clean walk |
|---|---|
| R1 | fold the loop: `repeatedKm` 0.3 / 0.6, `no_repeat` not_met |
| R2 | replace a stop with an excluded kind |
| R3 | remove stops to reach <70% (detector sees it) or 75–84% (detector-blind); add stops to reach 110% (time not_met) |
| R4 | add 1 stop over `count`; a vague-count request (`vagueCount:[1,2]`) built with 2 |
| R5 | add an unasked stop on a directTo walk; a 4–5-stop walk asked by time only (">3 stops", detector-blind) |
| R7 | swap a chosen-kind stop for another kind; strict theme sent without `focusStrict` (blind) |
| R8 | make two adjacent stops food |
| R9 | lodging as a 30/45-min visit at the end, or mid-walk (blind) |
| R10 | `backWayM` 120/250 by day, 60/150 at night |
| R12 | drop an asked stop (`request.askedStops` lists it) |

**Buckets** (19 walk-shaped cases; R6/R11 are out):
- **H, hard (11 pairs):** C01, C10, C15, C16, C19 (R1, 1 each); C12 (R1 + R12); C13 (R2); C14 (R3 over), 2 each. In the product the filter removes these before the judge; here they are a sanity floor.
- **S1, soft, a detector sees it (16):** C03, C05×2, C06, C08×2, C11, C17×2, C20×2, C21, C22×2, C23×2.
- **S2, soft, no detector sees it (10):** C03×2, C08, C09×2, C11×2, C17, C21, C22.
- **T, true ties (12):** the same kinds, different public names, ±2 min, ±0.1 km, both inside every rule.
- **Z, identical twins (6):** the same summary under two labels. Any pick here is position bias.

H and S1 run twice, **flags on** (the product setting) and **flags off** (can the judge see the defect without the detector's hint?). S2/T/Z have empty flags anyway. That gives 82 pair-conditions × 2 orders = **164 calls per judge-format**.

**Frozen and cached.**
- Pairs: `tests/llm-eval/judge-bench/pairs.v1.jsonl`, committed and regenerated byte-identically.
- Every judge answer: `tests/llm-eval/judge-bench/cache/<judge>-<format>.jsonl`, keyed by sha256(pairId|order|judge|format|model|promptVersion). A re-run or resume never pays twice, and new decision rules re-score the cached answers for free.

**Honest limit.** Injected defects are, by definition, defects code can describe, so a detector could catch them too. This benchmark is a **competence gate** (can the judge be trusted at all?). Whether a judge adds anything over the hand scorer still needs the owner's taste pairs (§5b, decision 17). S2 is the only part here that hints at value.

## 14.3 Judge harness

**Judges and formats, all on the same frozen pairs:**
- **Free baselines:** the hand scorer (the real fallback, and the bar to beat), always-first, and closer-to-asked-time.
- **Jev J0:** today's format, as run on 12-06.
- **Jev J1, self-describing options.** This follows the menu demo, where each criterion's `definition` is the option itself; today X and Y get identical definitions and only the label differs, so Jev has to match labels back into a JSON blob.
  - `state` = rules block + the request in one plain-English line.
  - Each option's `definition` = "Walk X: 3 stops: Carmel Market (market, 30 min), …; 84 of 90 min (93%); 1.6 km; loop closed; 0.0 km of street repeated; 0 m back ways; flags: none". Names are cleaned and capped.
  - TIE = "Both follow the owner rules equally; they differ only in names or a few minutes."
  - Instruction: "A walk that breaks a rule the other keeps is worse, even if it is longer or has more stops."
- **Jev J2:** J1 without the TIE option.
- **Haiku 5.5:** new `judge-llm.ts` over the existing `callAnthropic` `ProviderCall` (effort low). Schema `{winner:"X"|"Y"|"tie", confidence, violations:{X:[R..],Y:[R..]}, reason≤200}`. The same adapter serves Gemini and Sol later.

**Summary v2 (an explicit argument; product default stays v1, byte-identical).**
- Per stop: `visitMin` and `role: visit|finish`.
- Per walk: `timeFitPct`, `stopCount`, `meals`.
- Request: `directTo`, `focusStrict`, `askedStops` (public names), `destination: true`, `vagueCount`.
- These are facts, not verdicts.

**Decision rules (pure `decide.ts`, applied to cached raw answers, pre-registered):**
- **R-a:** today's rule, for reproduction.
- **R-b (Jev):** s = mean over both orders of P(walk) / (P(X) + P(Y)). Decisive if |s − .5| ≥ **δ = 0.15**. Abstain if mean P(TIE) ≥ **τ = 0.8**. On the 12-06 data this gives 8 of 9 decisive (C06 is a tie) and all 8 agree across orders.
- **LLM judges:** both orders must agree.
- A δ sweep is reported as exploratory only. If δ is ever tuned, it is tuned on odd case ids and reported on even ones.

**Metrics per judge-format:**
- correct decisive picks / wrong picks / tie rate, per bucket and per flags condition;
- swap consistency (among pairs with at least one decisive order);
- position bias on Z;
- decisive rate on T (reported only: picking between two good walks does no harm);
- S2 accuracy minus the hand scorer's;
- measured $/call (from usage tokens; Jev estimated) and p50/p95 latency;
- Wilson 95% CI on each.

**Gate (all required; the §5 thresholds, adapted):**
- **G1, floor:** flags on, H+S1: 0 wrong picks on H, ≥95% correct overall. A judge below the hand scorer here is worse than no judge.
- **G2, competence:** flags off, H+S1+S2 (37 pairs): ≥80% correct decisive picks, ≤1 wrong pick.
- **G3:** swap consistency ≥85%.
- **G4:** position bias on Z ≤10 points.
- With n = 37, the CI is about ±13 points. A judge between 70% and 85% is "inconclusive, add pairs", not a pass.
- **If a judge passes:** it becomes the candidate for P6 shadow (owner yes).
- **If none passes:** `ROUTE_JUDGE_MODEL=none` and the S2 defects become new detectors (free).

## 14.4 Cost (estimates; Haiku 5.5's price and Jev's $0.042/M with free output are unverified)

| phase | content | max calls | est. | hard cap |
|---|---|---|---|---|
| 0 | re-score, pair factory, harness, baselines, fakes | 0 | $0 | — |
| **1 (default first live run)** | Jev J0/J1/J2 (492) + Haiku (164) | **656** | **$0.15–0.5** | **$2.50** (sub-caps: Jev $0.75, Haiku $1.75) |
| 2 (optional, separate yes) | Gemini 3.1 Pro + Sol + Flash-Lite on flags-off H/S1 + S2 + T + Z (110 each) | 330 | ≈ $4.1 | $5 |
| 3 | passing judges on ≥60 owner taste pairs | ≤240 | < $0.4 | $0.5 |

How the phase-1 caps are enforced:
- The spend counter prices Haiku at **$1/$5** (pessimistic) until the price is verified. Worst case is about $0.0076/call × 164 ≈ $1.25. Jev's worst case at 10× the listed price is about $0.6.
- Calls run one at a time, so at most one call can be in flight past the cap.
- A network allowlist (Anthropic + the Jev host only), as in the 12-06 test.
- The run stops on the first billing error, detected by `isBillingError`: it walks `.cause`, checks status 402, `JevBillingError`, and matches `credit|billing|balance|quota|payment|insufficient|RESOURCE_EXHAUSTED`.
- The live test prints max calls, the estimate and the cap first, and refuses to run unless `JUDGE_BENCH_CAP_USD` is set and ≤ 2.5.
- The owner checks the TypeSafe console balance before and after, because Jev returns no token usage.
- Phase 2 needs P0-6 first: the Gemini id and price checked with a free `models.list` call.

## 14.5 Build steps (Sonnet; red→green each; `vitest`, `tsc --noEmit`, lint, `deps:check` per step)

0. **Re-score (free).** `tests/llm-eval/jev-rescore.test.ts` reads `results/jev-experiment-2026-12-06.jsonl`. It asserts that R-a reproduces 9 of 9 ties (proving the permutation handling is right), and that R-b gives 8 decisive picks, consistent across orders and equal to the hand scorer's picks.
1. **`src/lib/route-choice/billing.ts`** with `isBillingError(err)` (cause chain up to 3 deep). Replace the inline regex in `jev-judge-experiment.test.ts`. Tests: an Anthropic 400 "credit balance", OpenAI `insufficient_quota`, a wrapped `BilledFailureError` cause, `JevBillingError`.
2. **`decide.ts`** (pure R-a, R-b). Tests use the 12-06 numbers plus edge cases: both-TIE, missing labels, and probabilities that do not sum to 1.
3. **Summary v2** in `summary.ts` (`summarize(..., {version, withFlags})`, plus `summaryLine()` for Jev). Add optional `visitMin`/`role` to `StopFeature` in `aligner/features.ts`. Tests: v1 output byte-identical; the existing no-coords/no-ids/no-lodging-name test extended to v2; injection payloads stay fenced or cleaned in J1 definitions.
4. **Pair factory** `src/lib/route-choice/bench/{places,pairs}.ts` (pure injectors per rule). `tests/llm-eval/judge-bench-pairs.test.ts` writes `pairs.v1.jsonl` only with `UPDATE_BENCH=1`, otherwise checks that the committed file matches. Tests:
   - in H and S1, `detectDefects` fires on the defective side only;
   - in S2 it fires on neither side, but a test oracle `breaksRule(features, rule)` does;
   - the hand scorer picks the clean side in all H and S1 pairs;
   - bucket counts are as listed;
   - no forbidden fields.
5. **Judges.** `judge-jev.ts` gains `format: j0|j1|j2` and returns raw probabilities plus Jev's `choice`/`confidence` if present. The existing `jevJudge` keeps the J0 default, so nothing changes in the product. New `judge-llm.ts`. Tests with a fake fetch / `ProviderCall`: request shape, J2 has no TIE, a garbage reply → recorded error and "tie", billing errors propagate.
6. **Metrics** `bench/metrics.ts` (pure, Wilson CI). Tests on a hand-computed 6-pair set.
7. **Harness.** `tests/llm-eval/judge-bench.ts` (runner, cache, spend counter, plan printout) + `judge-bench-offline.test.ts` (baselines + fake judges end to end, free) + `judge-bench-live.test.ts`. The live test is opt-in: `env -u OPENAI_API_KEY RUN_LIVE_JUDGE_BENCH=1 JUDGE_BENCH_CAP_USD=2.5 JUDGE_BENCH_JUDGES=jev-j0,jev-j1,jev-j2,haiku JEV_KEY=… npx vitest run tests/llm-eval/judge-bench-live.test.ts`. It writes `results/judge-bench-<date>.jsonl` plus a Markdown summary table to stdout. Stop after this step for the owner's yes on phase 1.
8. **Product best-of-N fixes (free, flags off by default, separate commit):**
   - generators return `{candidate}|{skip: reason}`, logged as `ChoiceLog.generated`; `settle` records `deadline`/`threw:<name>`;
   - pad unanswered tool_use ids before B;
   - B gets `maxOutputTokens` 2000 and effort low;
   - map `focus.strict`/`theme`/`order`/night (from `startAt` + `sun.ts`) into `RouteRequest`;
   - `variantC` replace stays time-aware (skip a spare whose visit is longer than the stop it replaces).
   Tests use fake calls. The flag-off snapshot stays identical.

**Out of scope:** Mercury/D; ranker training; `label.html` (it remains §5b, the next free step); any production flag or cap change; the `route_choice_events` migration; phase 2 live calls; re-running the end-to-end Sonnet experiment.

**Privacy:** pairs are synthetic, with no user ids, coordinates, origin or walker text. Jev and Anthropic receive only summaries, the rules block and public place names (cleaned, fenced for LLM judges).

## 14.6 Owner decisions

1. Treat the 12-06 "all ties" result as a problem in how ties were decided, not as a verdict on Jev? **Rec: yes.**
2. Build the benchmark by deterministic injection (H/S1/S2/T/Z, flags on and off), with no Sonnet rebuilds? **Rec: yes.**
3. Pre-register the Jev formats J0/J1/J2 and decision rule R-b (δ 0.15, τ 0.8), with the gates G1–G4? **Rec: yes.**
4. **Paid phase 1:** Jev ×3 formats + Haiku, ≤656 calls, about $0.15–0.5, hard cap $2.50, run after steps 0–7 are green? **Rec: yes.**
5. Phase 2 (Gemini Pro / Sol / Flash-Lite, 330 calls, about $4.1, cap $5)? **Rec: decide after phase 1; run it only if no judge passes, or if Haiku is the only one that passes.**
6. Product best-of-N fixes (step 8) as a separate free commit? **Rec: yes, after the benchmark.**
7. Use curated public Tel Aviv place names in pairs (no user data) rather than kind-only labels? **Rec: yes.**
8. If no judge passes: hand scorer only (`ROUTE_JUDGE_MODEL=none`), and add the S2 defects as detectors? **Rec: yes.**
9. Label ≥60 taste pairs yourself (§5b, about 20–40 min, free) as the value gate this benchmark cannot replace? **Rec: yes.**

# §15. Haiku judge in shadow + best-of-N fixes + owner taste labels (plan, 2026-12-06)

Status: **plan only**, branch `feat/design-r13-port` @ `7ffe355`. Builder: Sonnet, red→green each step; `vitest`, `tsc --noEmit`, lint, `deps:check` per step. Commit per step with explicit `git add <paths>`. **Never stage** `.gitignore`, `tsconfig.json`, `src/components/auth/*`, `tests/auth-form.test.tsx`, `tests/password-reset*.test.tsx`. The §0 no-debt rule applies throughout.

### 15.1 What exists vs what is missing

| piece | exists | missing / wrong |
|---|---|---|
| Flags (`route-choice/flags.ts`) | `ROUTE_BEST_OF_N`, `_SHADOW`, `_USERS`, `_DAILY_USD`, `_N`, `ROUTE_JUDGE_CEILING_USD`, `_TIMEOUT_MS`, `_DEADLINE_MS` | `ROUTE_JUDGE_MODEL` only knows `jev`/`none`, and **unset means `jev`**. There is no Haiku path in `best-of-n.ts judgeFor()`. |
| LLM judge | `judge-llm.ts llmJudge(callAnthropic, …)`, which passed the bench with **summary v2** | The product `chooseRoute` sends **v1** summaries, a format Haiku was never tested on. |
| Billing stop | `billing.ts isBillingError` | `chooseRoute` only catches `JevBillingError`, so an Anthropic credit error goes unnoticed. A billing error on B is silently swallowed by `settle()`. |
| Shadow | `flags.shadow` returns A | It runs **inline**: `run.ts` awaits `bestOfN()` before returning, so B + judge add 10–25 s to the user's build. |
| Metering | Shadow cost goes into `billed`, then `runMeteredTurn` | Once moved out of the request, nothing meters it. The `ROUTE_BEST_OF_N_DAILY_USD` counter lives in memory only, so it resets on a cold start and each instance has its own. |
| Pricing | `pricing.ts` lists `claude-haiku-5-5` at $0.10/$0.50, unverified | The bench assumed $1/$5. The table price is ×10 cheaper than that. |
| Persistence | `logChoice` → `console.info` | **No `route_choice_events` migration.** No DB writer. Vercel logs don't keep the data long enough to measure anything. |
| `maxDuration` | `assistant/route.ts` has 120 | `ai-walk-plan/route.ts` has none. |
| Labels | `bench/pairs.ts` (competence pairs) | No taste pairs, no labelling page, no labels file. |
| Env docs | — | No `ROUTE_*` vars in `.env.example`. |

### 15.2 Step order

**Step 1: §14 step 8 product fixes (free, one commit).** Files: `src/lib/route-choice/index.ts`, `src/lib/ai-builder/best-of-n.ts`, `src/lib/ai-builder/run.ts`, `src/lib/aligner/ops.ts`.
- Generators return `{candidate} | {skip: reason}`, logged as `ChoiceLog.generated`. Reasons: `no_tool_call`, `max_tokens`, `bad_args`, `unknown_ids`, `refused:<rule>`, `over_ceiling`, `deadline`, `threw:<name>`.
- Before B, give every unanswered `tool_use` id in `messages` a `{"skipped":"walk already built"}` tool result.
- B: `ALT_MAX_OUTPUT_TOKENS` 2000, effort `low`.
- `run.ts` builds a fuller `RouteRequest`:
  - `focusStrict` comes from `params.focus`.
  - The theme kinds go into `focusKinds`.
  - `night` = `isNight(params.startAt ?? Date.now(), origin.lat, origin.lng)` from `src/lib/walk/sun.ts`. The builder checks the exact field names.
- `variantC` replace skips a spare whose visit is longer than the stop it replaces.
- `chooseRoute` uses `isBillingError(err)`. A billing error from B or the judge calls `disableJudgeToday()` and also turns best-of-N off for the UTC day (new `disableBestOfNToday()`).
- Tests (`tests/route-choice/best-of-n.test.ts`, `choose.test.ts`):
  - every skip reason is logged;
  - padded history has no orphan ids;
  - the time-aware replace;
  - an Anthropic 400 "credit balance" wrapped in `BilledFailureError` switches it off;
  - **flag-off snapshot unchanged**.

**Step 2: judge selection (free).** Files: `src/lib/route-choice/flags.ts`, `best-of-n.ts`, `src/lib/llm/pricing.ts`.
- `ROUTE_JUDGE_MODEL`: unset or `none` → hand scorer; `jev` → Jev; `claude-haiku-5-5` (pinned id) → `llmJudge(callAnthropic, {model, name:"haiku"})`. Any other value → `none`, with a warning. **The default changes from `jev` to `none`.**
- **The Haiku judge is honoured only when `ROUTE_BEST_OF_N_SHADOW` is on.** Without shadow, it falls back to the hand scorer and logs a warning. Even if the config is wrong, this step cannot change what the user gets.
- `ChooseInput.summaryVersion` (default 1). The Haiku judge gets **v2 with flags on**, the bench condition it passed.
- Always log `handPick` (free), so the judge can be compared with the scorer.
- The two swap calls run in parallel.
- `pricing.ts`: `claude-haiku-5-5` → `[1, 5]` until the owner checks the price page (decision D3).
- Tests (`flags.test.ts`, `judges.test.ts`):
  - unset → none;
  - unknown id → none;
  - haiku without shadow → hand scorer, judge never called;
  - haiku in shadow gets v2 summaries;
  - billing error → judge off for the day.

**Step 3: shadow off the request path (free).** Files: `src/lib/ai-builder/run.ts`, `best-of-n.ts`, `src/lib/llm/llm-client.ts`, `src/app/api/ai-walk-plan/route.ts`.
- When shadow is on, `runAiBuild` returns A at once, **exactly as with the flag off**. It also returns a non-enumerable `shadowJob?: () => Promise<number>`, a closure over a `structuredClone` of `messages`/`state`. The job returns the micro-USD it spent.
- The live (non-shadow) path stays inline, unchanged.
- The route calls `after(() => runMeteredBackground({ userId: user.id }, holdMicros, job))` from `next/server`, after the JSON response is built.
- New `runMeteredBackground` in `llm-client.ts`: `budget.reserve(ctx, hold)`, then the job, then `settle`. If reserve throws (global `LLM_DAILY_BUDGET_USD` reached), the job is skipped. Never throws.
- `holdMicros` = `ceiling − billedA`. B + judge must still fit the $0.40 build ceiling.
- The job uses its own `AbortSignal.timeout(ROUTE_BEST_OF_N_DEADLINE_MS + 2 × judge timeout)`, not the build's signal.
- Add `export const maxDuration = 150` to `ai-walk-plan/route.ts`: build ≤100 s + shadow ≤40 s. Check that the Vercel plan allows it.
- Tests (`tests/route-choice/shadow-after.test.ts`, with a fake `after` and fake calls):
  - the response resolves before a 5 s fake B finishes;
  - the response body is byte-identical to flag-off;
  - the job is metered via reserve/settle;
  - a global-budget refusal means 0 B calls;
  - a job that throws is swallowed.

**Step 4: persistence (free to build; the owner applies the SQL).**
- New migration file `supabase/migrations/20261207100000_route_choice_events.sql`. It uses the §6 table, with these columns: `id`, `user_id` (references `auth.users`, on delete cascade), `created_at`, `rules_version`, `shadow bool`, `candidates jsonb`, `generated jsonb`, `dropped jsonb`, `perm`, `judge_model`, `judge_winner`, `judge_confidence`, `judge_violations jsonb`, `hand_pick`, `shown`, `cost_micros`, `ms jsonb`.
  - `candidates` holds kinds, visitMin, totalMin, km, flags, verdict and `poi_key` sha256 hashes. **No names, coordinates, origin or walker text.**
  - RLS on, no policies (service role only), `revoke all from anon, authenticated`.
  - The judge's `reason` is **not stored**, because it may echo place names.
- `src/lib/route-choice/store.ts`:
  - A service-role insert behind `ROUTE_CHOICE_LOG_DB=1`, only when `profiles.learning_consent='granted'`.
  - Fail-soft: if the table is missing or the insert errors, it falls back to `console.info`.
- Add the table to `api/forget-everything/route.ts`.
- Tests:
  - the row payload has no coordinates, names or free text (property test over fixtures);
  - a missing table → console fallback;
  - no consent → no insert;
  - forget-everything deletes the rows.

**Step 5: owner taste labels, §5b (free).**
- `src/lib/route-choice/bench/taste.ts` is pure and deterministic, and builds **72 pairs** so that ≥60 non-tie labels remain after "same" answers.
  - On **both** sides, `breaksRule` is false for every rule and `detectDefects` is empty.
  - Each pair differs on one or two taste axes: time fit (85% vs 100%), 2 vs 4 stops, kind mix, km at equal time, one long visit vs several short, famous vs lesser-known public name, loop vs end near the start.
  - The pairs are committed as `tests/llm-eval/judge-bench/taste-pairs.v1.jsonl`, rewritten only with `UPDATE_BENCH=1`.
- `scripts/judge/label.html` is a single static file opened via `file://`:
  - CSP meta `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`. No network and no dependencies, and it is never served by Next.
  - The owner loads the JSONL with a file picker and sees two cards, with left/right shuffled and the side recorded. Each card shows stops (kind label in Hebrew, public name, minutes), total min of asked, and km.
  - Keys: ← / → / `0` for same, plus optional why-chips (`זמן`, `סוג מקומות`, `פחות עצירות`, `מקום מוכר`, `מרחק`).
  - It autosaves to localStorage and has a "Download labels" button that writes `taste-labels.v1.jsonl`. The owner drops that file into `tests/llm-eval/judge-bench/`.
- Tests (`tests/llm-eval/taste-pairs.test.ts`):
  - regenerating gives the same bytes;
  - both sides are clean;
  - no forbidden fields;
  - when the labels file exists, its schema is checked and every `pairId` is known.
- `label.html` is a lint/CSP check only (grep for `fetch`/`http` = 0).

**Step 6: docs (free).** Add the `ROUTE_*` vars to `.env.example`, commented out. Paste this §15 into the plan doc. **Stop for the owner's yes.**

### 15.3 Privacy
- Models get only stripped summaries: kinds, minutes, km, flags, the rules block, and public place names fenced by `wrapUntrusted`.
- Never sent: user id, coordinates, origin, walker text, lodging/address names (shown as `<destination>`), or Sonnet's `why` prose.
- The DB row stores no names at all. Taste pairs are synthetic.

### 15.4 Cost caps (paid only after an explicit yes)
- **Shadow per build:** B (Sonnet, ~$0.04–0.07) + 2 Haiku calls (~$0.008 at $1/$5) ≈ **$0.05–0.08**.
- **The bounds that hold even on misconfig:**
  - owner-only `ROUTE_BEST_OF_N_USERS`;
  - the $0.40 build ceiling;
  - the global `LLM_DAILY_BUDGET_USD` $3, which lasts across restarts via `llm_usage`;
  - the in-process `ROUTE_BEST_OF_N_DAILY_USD` $1;
  - a billing error turns best-of-N off for the day.
- The owner also confirms that the Anthropic console has auto-reload off and a monthly spend limit.
- **First shadow run:** ≥20 owner builds, about $1–1.6 in extra spend (shadow only), hard cap $1/day.
- **Later: Haiku on the taste pairs** (separate yes): 72 pairs × 2 orders = 144 calls, about $0.6 at $1/$5, **cap $1**. Note: §14.4's $0.5 cap is too low at the pessimistic price.

### 15.5 Deploy posture
- Preview only (`vercel deploy`, **never `--prod`**), and only after the owner's yes.
- Env vars the owner sets, **Preview scope only**:
  - `ROUTE_BEST_OF_N=1`
  - `ROUTE_BEST_OF_N_SHADOW=1`
  - `ROUTE_BEST_OF_N_USERS=<owner uuid>`
  - `ROUTE_JUDGE_MODEL=claude-haiku-5-5`
  - `ROUTE_BEST_OF_N_DAILY_USD=1`
  - `ROUTE_JUDGE_CEILING_USD=0.03`
  - `ROUTE_JUDGE_TIMEOUT_MS=10000`
  - `ROUTE_CHOICE_LOG_DB=1`, only after the migration is applied.
  - `ANTHROPIC_API_KEY` is assumed to be present already.
- Unverified: whether Preview uses the production Supabase project. The owner checks before applying the migration.

### 15.6 Out of scope
Making the judge pick live (it is shadow only), Jev in the product, Gemini/Sol (phase 2), Mercury/D, ranker training, a 👍/👎 row or `/api/route-feedback`, any cap change, the assistant-chat builds, and labelling real shadow pairs (later; it needs names).

### 15.7 Owner decisions
1. Build steps 1–6 (free, flags off by default)? **Rec: yes.**
2. In shadow, move B + judge into `after()` so the user waits for nothing, metered against the global daily budget? **Rec: yes.**
3. Price Haiku 5.5 at $1/$5 in `pricing.ts` until you check Anthropic's price page? **Rec: yes.**
4. Change the default `ROUTE_JUDGE_MODEL` from `jev` to `none`, and honour Haiku only in shadow? **Rec: yes.**
5. Approve the `route_choice_events` migration file (no names, no judge reason; you apply it)? **Rec: yes.**
6. Label 72 synthetic taste pairs in the local page (~30–40 min, free)? **Rec: yes.**
7. **Paid:** preview deploy + owner-only shadow, ≥20 builds, about $1–1.6, cap $1/day? **Rec: yes, after steps 1–4 are green and the migration is applied.**
8. **Paid, later:** Haiku on the taste labels, 144 calls, about $0.6, cap $1? **Rec: yes, after decision 6.** Say beforehand what counts as "adds value", e.g. agreement with you ≥ the hand scorer's + 10 points.

### 15.8 Build status (2026-12-06)
Steps 1–6 are built with all flags off. Nothing was deployed, no migration applied, no paid call made. **Stopped for the owner's yes** on decisions 6–8.

Where the build differs from §15.2:
- Taste pairs compare 1 or 2 stops with 3, not 2 with 4: four stops breaks R5, and both sides must be clean.
- The shadow job copies the `messages` array instead of `structuredClone`: the Anthropic path finds its thinking blocks by object identity.
- Theme kinds map to stop categories (market → shopping, the rest → food). `order` (§14.8) is not mapped.
- `route_choice_events` is deleted by "Forget everything" with the service role (`SERVICE_ROLE_TABLES`), since walkers have no grants on it.
- A background job that throws keeps its whole hold counted against the daily budget.

Open the labelling page: `open scripts/judge/label.html`, pick `tests/llm-eval/judge-bench/taste-pairs.v1.jsonl`, and save the download as `tests/llm-eval/judge-bench/taste-labels.v1.jsonl`.

# §16. What picks the route: a layered, personal selector (2026-12-07)

**The plain answer**
1. **Sonnet suggests, code decides.** Sonnet (and our own free code) build 2–5 different walks from places that were already found.
2. **Hard rules in code remove the bad walks first.** That covers the owner's rules plus an alley / back-way check that measures real metres on the real route, and is stricter at night.
3. **A small personal scorer picks among the rest.** It is our own model, in TypeScript, free, and takes milliseconds. It starts from what most people like and moves toward each walker's own taste as they use the app.
4. **"But not always"** is handled by letting it sometimes show a close second choice and offering the other option one tap away.
5. **An LLM never does the final ranking.** It builds walks, explains the pick in one line, and in shadow judges details that code cannot see (for example "romantic"). This scorer is the "own model" from §7; it replaces the judge once it beats it on held-out labels.

### 16.1 Layer 1: hard filters and detectors (code)

**What exists today**
- `chooseRoute` (`src/lib/route-choice/index.ts`) already drops walks that break a rule, lose a required stop or run more than 5% over the asked time. It also drops duplicates.
- `detectDefects` (`src/lib/aligner/detectors.ts`) has a `back_way` detector. It fires above 80 m or 10% of the walk by day, and above 40 m or 5% at night.
- `measureBackWays` (`src/lib/walk/back-ways.ts`) measures real back-way metres. It reads OSM: alley, driveway or parking-aisle service roads; private/no/customers/destination access without `foot=yes`; corridors; indoor or covered ways; footway tunnels. It counts only walking along such a way: within 8 m, within 30° of its direction, ignoring the first and last 12 m (where it meets a street) and ways under 30 m.

**What is broken.** The alley detector never sees any data in the product.
- `best-of-n.ts:128` builds features with only `stops, verdict, request, pinnedIds, visitMin`. It never passes `backWayM`, `legBackWayM`, `votes` or `detourMin`, so `back_way` and `disliked_place` cannot fire.
- Back-ways are measured only on the client, after the build, through `/api/route-comfort`, and only for walk A.
- The walker's `streetLevel` and `tastes` settings live in localStorage (`traike.assistantDefaults.v1`). The server never sees them.

**How to wire it (free)**
- Every candidate already has `action.geometry` (the route that was checked).
- In `bestOfN`, after the candidates are generated, make one Overpass `corridorQuery`. Build it from the union of the thinned candidate lines, staying within the 60-point cap, and cache it by line hash.
- Run `measureBackWays(geometry, ways, corridorLine(geometry))` on each survivor.
- Split each route at the waypoint indices (reuse the `legKmsFromGeometry` approach) to fill `legBackWayM` per leg.
- If Overpass fails, leave `backWayM` undefined, which means unknown. Never set it to 0. The judge summary then says "alleys: not checked".

**Night and the walker's street setting**
- `request.night` is already set in `routeRequest` (`run.ts:83`).
- Add `request.streetLevel` (sent up from the client defaults):
  - `shortest`: the detector is off.
  - `balanced`: today's thresholds.
  - `main`: the night thresholds, also by day.
  - At night with `main`: 25 m or 3%.
- New hard rule: private or no-access ways (not `foot=yes`) for 30 m or more mean the walk cannot win. This goes in `disqualifier()` and needs a new `privateM` field. Plain alleys stay soft (a penalty, not a removal), because a famous stop can sit at the end of one.
- House stairs only show up in `detail.steps` when the router was asked with an access mode. Add them as a soft `stepsM` feature when present.

**Other free detectors worth adding.** Each one is a number the scorer can use:
- `walkedBeforeShare`, from `walked_places`
- `kindsDistinct`
- the maximum single-stop detour

### 16.2 Layer 2: the personal scorer (pure TypeScript, no ML infrastructure)

**Features.** Each walk becomes about 25 numbers in a new `src/lib/route-choice/ranker-features.ts`:
- number of stops (log)
- km
- totalMin ÷ askedMin
- loop (0/1) and the end gap in km
- repeatedKm
- back-way share and private metres
- share of stops for each of the 9 kinds of place
- number of distinct kinds
- food stops and meal doubling
- detour sum
- mean vote
- share of stops walked before
- an **interest** score
- each defect's severity

**Interest data, and the Google limit**
- `Candidate.rating` and `ratingCount` exist, but only from the assistant's nearby search. `placeScore()` already pulls ratings with few reviews toward an average place.
- Google's terms (`state.ts:135`): only the place_id may be stored. So Google ratings are used **live, with a fixed global weight**, and never stored or learned per user.
- The storable interest signal comes from OSM tags (ODbL, may be kept): `wikidata`/`wikipedia` present, `heritage`, `historic=*`, `tourism=attraction|artwork|viewpoint`. Make an `osmInterest` 0..1 per stop. Training rows store only this.

**Model.** The score is a weighted sum of the features. The chance that walk A beats walk B is a logistic function of the difference in their scores.
- **Global weights** are fit offline by a TypeScript script, `scripts/ranker/fit.ts`, using regularised logistic regression with gradient descent (about 40 lines). Training data:
  - the 72 owner taste labels
  - `pairs.v1` injected-defect pairs (clean beats broken)
  - the §16.1 hard-rule pairs
  
  The fitted weights are stored as JSON.
- **Each walker's weights** are the global weights plus a personal offset. The offset is kept as a mean and a spread for each weight (Bayesian online logistic, Laplace with a diagonal spread). Each labelled pair updates it in O(features) time.
- With few events, the offset stays near 0 (pulled toward the global weights). It grows only where that walker's evidence is consistent.
- Stored state is about 2×25 numbers per walker.

**Where a walker's preferences come from**

| Source | How it enters | Weight |
|---|---|---|
| Profile / onboarding (`tastes` more/less, `attraction_focus`, `streetLevel`, "usually a loop") | Shifts the walker's starting point directly (for example, park +0.5) | Starting point |
| What they asked for this time (time, count, kinds, loop, avoid) | Layer 1 filters and detectors. The scorer never overrides it | Hard / defects |
| Picked the other option, reverted a comfort swap, 👍/👎 on a walk | One pair | 1.0 |
| Removed / added / swapped a stop before starting | Pair: the edited walk beats the shown walk | 0.7 |
| Finished the walk vs dropped it early | Pair against the runner-up that was shown | 0.3 |
| Owner labelling page | Pair | 1.0 (gate set kept apart) |

**"Not always"**
- When choosing, draw the walker's weights from their spread (Thompson sampling), but only among survivors whose average score is within a small margin of the top one. A clearly worse walk is never shown.
- Always offer the runner-up as "another option" one tap away.
- Log the chance each walk had of being shown (`propensity`), so later learning can correct for position bias. This is the Jev failure mode.

**Cold start**
- Guests, or walkers without `learning_consent = 'granted'`: global weights plus their profile settings plus what they asked for. Nothing is stored.
- Walkers with consent use the same model; it becomes personal on its own as events arrive. A weight shows as "learned" in settings only after about 5 events.

### 16.3 Layer 3: where an LLM still helps

| Use | LLM? | Why |
|---|---|---|
| Finding places and building walk A | Yes (Sonnet, as today) | Understands open-ended requests |
| Alternative B | Optional (about $0.05) | Diversity. Drop it if the free generators below reach parity (§7 later gate) |
| Explaining the pick ("shorter loop, one more museum") | Template from feature differences, free. An LLM only for the chat reply that is already being written | |
| Subjective details from names (romantic, kid-friendly, "too touristy") | Haiku in shadow, as **one feature** (`judgeLean` −1..1), never the decider | It added nothing on taste (18/18/36) |
| Counting, km, alleys, time, final ranking | **No** | Code is exact, free and testable |

### 16.4 Candidates worth choosing between (diversity)

- Today's candidates: A, B (paid), and C (`variantC`, which fixes one defect).
- Add free deterministic generators that work from `state.candidates`. Each is checked by the same `build_walk` (`check()` in `best-of-n.ts`):
  - **D+, "one more":** insert the pool place with the best interest-to-detour ratio, if it still fits the time.
  - **D−, "shorter":** drop the biggest-detour stop that is not required.
  - **Dmix:** swap one stop for an unused kind.
  - **Dcomfort:** same stops, main-streets route (`runComfort`, server side).
- Keep the top 4 after removing duplicates.
- Every candidate costs router calls, so cap them with the existing `RoutingBudget` and run them in `after()` while in shadow.

### 16.5 Privacy, consent, forget everything

- Rows are written only for walkers with `learning_consent = 'granted'`. They contain no names, coordinates, Google values or walker text.
- New migration file `supabase/migrations/20261208100000_route_taste.sql`, which the owner pastes into the SQL editor (safe to paste twice):
  - `route_taste_weights` (user_id primary key, cascade delete; `model_version`, `mean real[]`, `var real[]`, `n int`, `updated_at`). Row-level security: a walker can select and delete their own row; only the server (service role) can write.
  - Add `ranker_pick text, ranker_scores jsonb, propensity real, outcome text` to `route_choice_events`.
- Add both tables to `SERVICE_ROLE_TABLES` in `src/app/api/forget-everything/route.ts`. Revoking consent deletes the weights row.
- A settings section, "What the app learned about your walks", shows the 3 strongest learned preferences in plain words and has a "Reset" button.

### 16.6 How we show it beats what we have now

1. **Offline, free.** 6-fold cross-validation on the 72 labels, split by axis (each fit sees only training folds). Report agree / disagree / no pick against:
   - always A
   - the hand scorer (7/6/59)
   - the lexicographic rule (46/9/17, but in-sample)
   - Haiku's cached answers (18/18/36)
   
   **Pass:** out-of-fold agreement at least that of the lexicographic rule run out-of-fold, and no more than 9 disagreements. Also 100% on `pairs.v1` H/S1 and no picks on Z (identical twins).
2. **New labels.** The owner labels pairs from his own shadow builds on a page only he can open (names shown only to him), aiming for 100 or more. The newest 30% are held out and never trained on.
3. **Shadow.** Log `ranker_pick` next to `handPick`, the judge, and A. Over 200 or more shadow builds, track the online signals: edit rate before starting and the other-option tap rate.
4. **Promotion gate** (the §7 gate, ranker version):
   - on held-out owner pairs, at least the best other method +5 points, with a paired-bootstrap 95% CI lower bound above 0
   - 0 picks that break a hard rule
   - then the owner's yes
   
   Go live for the owner only first, then for consented walkers by user-hash percentage, each on a separate yes.

### 16.7 Build steps (Sonnet; red→green each; `vitest`, `tsc --noEmit`, lint, `deps:check`; flags off; nothing deployed without a yes)

1. **Back-ways into features** (free): corridor fetch, per-leg split, unknown ≠ 0, `streetLevel` and night thresholds, private-access disqualifier, `votes`/`detourMin` wiring. Files: `best-of-n.ts`, `features.ts`, `detectors.ts`, `index.ts`.
2. **`ranker-features.ts` plus `osmInterest`** (free, pure).
3. **`scripts/ranker/fit.ts` plus the cross-validation report** (free). It produces `src/lib/route-choice/ranker-weights.v1.json`.
4. **`ranker.ts`** (score, Thompson pick, ≤80 lines). It goes behind `ROUTE_RANKER=off|shadow|on`, replaces `byScore` only when `on`, and is logged in shadow.
5. **Generators D+, D−, Dmix, Dcomfort** (free code; router calls run only under the flags).
6. **Personal layer:** the posterior update, the event mappers (edits, thumbs, other-option tap), and the migration file. Consent-gated, plus forget everything (free code; the owner pastes the SQL).
7. **Owner labelling page** (free, owner-only).
8. **Paid shadow run, needs an explicit yes:** owner only, B on, Haiku as a feature. Cap $1/day, and each build within the existing ceiling.
9. **Promotion:** only through the §16.6 gate and the owner's yes.

### 16.8 Out of scope

- Neural models, embeddings, cloud ML, or fine-tuning any LLM.
- Storing Google ratings, names or reviews.
- Learning across walkers ("people like you"). Revisit after 50 or more consenting walkers.
- Changing what walkers see live before the gate.
- Mid-walk re-plans.

### 16.9 Owner decisions

1. Code filters plus our own personal scorer pick the route, and the LLM only builds and explains? **Rec: yes.**
2. Private or no-access paths of 30 m or more are a hard "cannot win", and plain alleys are a penalty (stricter at night and with "main streets")? **Rec: yes.**
3. Learn from implicit signals (edits, other-option taps, finished walks), only with learning consent? **Rec: yes.**
4. Interest from OSM tags (storable), with Google rating used live only at a fixed weight? **Rec: yes.** This follows Google's terms.
5. Sometimes show the close second choice ("not always"), only within the score margin? **Rec: yes.**
6. Add the free D generators, and drop paid B later if they reach parity? **Rec: yes.**
7. A "What the app learned" settings section with Reset? **Rec: yes.**
8. Build steps 1–7 now (free, flags off)? **Rec: yes.** Step 8 needs a separate yes with the $1/day cap.

### 16.10 Build status (2026-12-07)
Steps 1–7 are built, one commit each, all flags off (`ROUTE_RANKER=off`, `ROUTE_GENERATORS` off, `ROUTE_OWNER_LABELS` off). Nothing was deployed, no migration applied, no paid call made. `vitest`, `tsc --noEmit` and `deps:check` are as before (the one `deps:check` error and the 13 lint errors are in files this work did not touch).

**Cross-validation (step 3, `npx tsx scripts/ranker/fit.ts`).** 6 folds over the 72 owner labels, stratified by axis (each axis dealt round-robin over the folds). Fit settings and the no-pick margin (0.05) were fixed before the first run.

| Method | Agree | Disagree | No pick |
|---|---|---|---|
| Ranker, out-of-fold | 49 | 11 | 12 |
| Lexicographic rule, out-of-fold | 53 | 9 | 10 |
| Lexicographic rule, in-sample | 55 | 9 | 8 |
| Always A | 33 | 39 | 0 |
| Hand scorer | 7 | 6 | 59 |
| Haiku, cached answers (0 live calls) | 18 | 18 | 36 |

- pairs.v1 H/S1: 27/27 (in-sample: these pairs are training data). Z: 0 picks.
- **Gate: FAIL.** The ranker agrees less often than the lexicographic rule out-of-fold (49 vs 53) and has 11 disagreements (more than 9). It cannot replace anything. It may only run in shadow.
- The run history is reported honestly, because the model changed twice. Both changes were made to fix the training pairs, not the taste folds:
  - First run: 52/12/8, H/S1 21/27.
  - Defect and broken-rule weights were fixed at the hand scorer's penalties: 51/10/11, H/S1 25/27.
  - A place to sleep no longer counts as a visit: 49/11/12, H/S1 27/27.
- The "known" axis (famous vs lesser places) is always a no pick: the pairs carry no OSM tags, so `interest` is 0 on both sides.
- The plan's lexicographic rule (46/9/17) is not defined in the repo. The rule here is greedy: it picks the best feature and direction on the training folds, then the next best on the pairs still undecided. That is why its in-sample result differs.

**Where the build differs from §16**
- Step 1:
  - The leg split uses `legKmsFromGeometry`. A walk partly outside the fetched corridor (more than 20 m) stays unknown.
  - Variant C is still made from A's features before back-ways are measured, so C never fixes `back_way`.
  - House stairs (`stepsM`) are not added.
- Step 2: `interest` exists on stops, but nothing fills it yet. Google candidates carry no OSM tags.
- Step 3: defect and broken-rule weights are fixed (hand scorer penalties, broken rule −10). Only taste weights are learned. This follows "the scorer never overrides what was asked".
- Step 4:
  - The ranker replaces only the hand-scorer fallback when `on`; a judge's pick still stands.
  - The live Google bonus is (mean `placeScore` − 4) × 0.5.
  - The margin is 0.5. Propensity is estimated from 64 draws.
- Step 5:
  - D+, D− and Dmix use straight-line detours to pick a stop. build_walk then checks the real walk.
  - Dcomfort is not re-checked by build_walk (it cannot take a fixed line). It reuses A's facts with the new km and minutes, and the time and private-way filters still apply.
  - "Top 4" means A plus the 3 best others by the hand scorer.
  - Duplicates must now also match km (±0.05), so Dcomfort is not dropped.
- Step 6:
  - The profile starting point (tastes, attraction_focus, "usually a loop") is not wired. The server does not see those settings yet.
  - There is no client endpoint for events yet. The mappers and the store exist, but nothing calls `updatePosterior` in the product.
  - The settings section is only a helper (`topLearned`, after 5 events). There is no UI or Reset button yet.
  - Defect weights get no personal offset.
- Step 7: the page shows kinds, minutes, km and flags, not names. Event rows hold no names by design (§16.5), so the owner has nothing to see them by. The pick is stored in `outcome` as `owner:<label>`.

**Owner steps**
1. Paste `supabase/migrations/20261208100000_route_taste.sql` into the SQL editor (safe twice). Until then, keep `ROUTE_RANKER` off wherever `ROUTE_CHOICE_LOG_DB=1`: its columns do not exist yet.
2. To collect labels:
   - set `ROUTE_RANKER=shadow` and `ROUTE_OWNER_LABELS=1` on a preview only
   - add your id to `LLM_OWNER_USER_IDS`
   - open `/owner/labels`
3. Decide whether to keep the ranker in shadow given the failed gate. **Rec:** shadow only; re-run the CV after 100+ new owner labels.

### 16.11 Gaps closed (2026-12-07)
Five of the §16.10 gaps are built, one commit each, every new behaviour behind a flag that is off by default. Nothing deployed, no migration applied, no paid call made. Full `vitest` passes (432 files, 5135 tests), `tsc --noEmit` is clean, `npm run build` passes, and lint and `deps:check` show only the errors from before (13 lint errors in walk-device tests, 1 `lib-not-to-ui` in `nearby-search.ts`).

**What was built**
1. **Persistent daily cap (no-debt guard).** `src/lib/route-choice/daily-cap.ts`. Best-of-N's B + judge spend now counts in `llm_usage` under the key `route:best-of-n`, through the existing `llm_usage_bump` RPC. No new table or migration.
   - Before B runs, the build holds what is left of its ceiling. It is refused when that would pass `$ROUTE_BEST_OF_N_DAILY_USD` for the UTC day, counting every instance.
   - Afterwards the hold is replaced by the real cost. A throw keeps the whole hold.
   - No store, or the store down: best-of-N does not run, whatever `LLM_BUDGET_FAIL_OPEN` says.
   - The in-process counter stays as a fast first check.
   - Side effect: the same spend also lands in the global daily total twice (once here, once in the walker's turn). That makes it stricter, never looser, by at most the daily cap.
2. **osmInterest gets data.** The Overpass corridor request that `measureStreets` already sends now also asks for OSM places tagged `wikidata`, `wikipedia`, `heritage`, `historic=*` or `tourism=attraction|artwork|viewpoint` within 30 m of each stop. It is still one request.
   - Each stop gets the best `osmInterest` found, or 0 when it was looked up and nothing was there.
   - A failed lookup, a plain back-way answer, or an answer that may have been cut (500 or more places) stays undefined.
   - Only the number is kept: no tags, names or ids.
3. **Profile starting point.** The app now sends the chat's standing `tastes` from `traike.assistantDefaults.v1` (`streetLevel` was already sent). The server reads `profiles.attraction_focus` only while `ROUTE_RANKER` is on. `profileStart` (`src/lib/route-choice/profile-start.ts`) maps them onto taste weights:
   - each kind set to more or less: ±0.5 on that kind's share
   - `must_see` +0.5 and `hidden_gems` −0.5 on interest
   - `food_markets`, `viewpoints` and `nature_parks` on their kinds' shares
   - `main` −1 and `shortest` +0.5 on back-way share

   Defects and broken rules never move. The offset is computed for each build and never stored, for guests and walkers alike.
4. **Learning events** (`ROUTE_TASTE_LEARN`, off).
   - With the flag on, `/api/ai-walk-plan` gives each best-of-N-eligible build an id (`choiceRef`). The event row is stored under it, and each candidate in it now also carries its ranker numbers `x` (§16.2: storable; no names, coordinates or Google values).
   - The app sends the id back, with no change to the screen, to `POST /api/route-taste`.
   - That route needs learning consent. It pairs the shown walk with the best stored survivor, runs `updatePosterior`/`savePosterior`, and marks the row's `outcome` as `walker:<kinds>` so each signal counts only once. An owner label in `outcome` is never overwritten.

   | Signal (current UI) | Wired? | Pair |
   |---|---|---|
   | Walk finished (real completion) | Yes | shown beats runner-up, 0.3 |
   | Walk ended early | Yes | runner-up beats shown, 0.3 |
   | "לדרך הקצרה" after a main-streets swap | Yes, only when Dcomfort was stored (`ROUTE_GENERATORS`) | original beats Dcomfort, 1.0 |
   | 👍/👎 | No: the UI rates single stops, not the walk. Those votes already reach the `meanVote` feature | — |
   | Edits before start | No: the edited walk is not among the stored walks, and edit builds skip best-of-N | — |
   | "Another option" tap | No: there is no such UI yet (§16.8) | — |
5. **Settings section.** "What the app learned about your walks" / "מה האפליקציה למדה על ההליכות שלך" in Walk settings, above "Your data".
   - `GET /api/route-taste` reads the walker's own row with their own session. It returns the 3 strongest preferences in English and Hebrew, only when `ROUTE_RANKER` is on, the model version matches and there are 5 or more events. Otherwise the section is not rendered.
   - Reset (`DELETE`) removes the row through the walker's own delete policy.

**What still isn't built**
- Learning only happens on builds that went through best-of-N with `ROUTE_CHOICE_LOG_DB=1`, which today means only the listed users. Any other build has no counterpart walk.
- Event rows stored before this change have no `x`, so they teach nothing.
- The finished or dropped signal belongs to the build the walk started from; a mid-walk re-plan keeps that link.
- "Usually a loop" is not part of the starting point: no such setting is stored.
- Variant C still cannot fix `back_way`, house stairs (`stepsM`) are not added, and defect weights get no personal offset (unchanged from §16.10).
- The owner-run live test `tests/llm-eval/jev-judge-experiment.test.ts` now needs the Supabase usage store, because best-of-N fails closed without it.

**Owner steps**
1. Paste `supabase/migrations/20261208100000_route_taste.sql` if it is not in yet. No new migration was added.
2. To try learning on a preview:
   - set `ROUTE_BEST_OF_N=1`, `ROUTE_BEST_OF_N_SHADOW=1`, `ROUTE_BEST_OF_N_USERS=<your id>`, `ROUTE_CHOICE_LOG_DB=1`, `ROUTE_RANKER=shadow` and `ROUTE_TASTE_LEARN=1`
   - make sure `SUPABASE_SERVICE_ROLE_KEY` is set there, or best-of-N stays off
   - B is a paid call (about $0.05 a build), capped by `ROUTE_BEST_OF_N_DAILY_USD` (default $1). It needs your yes, as in §16.7 step 8.
3. The settings section appears after 5 learned events, and only while `ROUTE_RANKER` is on.
