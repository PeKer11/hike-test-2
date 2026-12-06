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
