# Plan (Opus, 2026-11-30): "Start now anyway" dead end + primary attraction type. Owner approved: build.

## A. Bug
Cause (inferred): the tap makes the server check hours on the real clock for the first time; build_walk refuses; runOfferTurn has no refusal branch and drops reason + alternatives. "Hours not checked" because "assume now" exists only as a search filter (findThemePlaces).
- A1 schedule.ts scheduleFor(params, stops, t, now): start = stated, else now when params.theme; Verdict.startAssumedAt; details say "assuming the walk starts now"; never write into params.
- A2 find_clean_walk consider(): when a start exists (stated or assumed), skip sets where scheduleRules open_hours is not_met.
- A3 check_weather with theme: "ends after dark" is a note only (no recommendation/offer). Rain: offer later start only if checked stops are open then, else hint "places closed at the dry time".
- A4 acceptOffer: option.verdict.startAssumedAt within 20 min of now -> reuse stored line; else rejudge clock rules on stored line (no router call). Cache key after placeOffsetMin change.
- A5 offer-turn never dead-ends: refused with verdict -> reasonLine + server sentence per stop + chips from run.offerDraft (state.offer), no model call. open_hours RuleResult gets stops:[{name,closesAt?,closedAt?}]. Refused otherwise -> handoff {state,note}; route.ts runs the model turn with note "walker tapped <label>; building failed: <error>; plan again with that choice and build in this turn". Redacted log line per offer turn (export logTool).
- A6 buildRefusal(picked,state) (exclusions, theme only/include, two meals) used in estimate_walk (before routing), routeOffer/weatherOffer option filtering, spares.
- A7 asState: newest 60 + every id in chosen, offer stopIds, params.stops keys, params.order refs; findThemePlaces adds at most best 24; addCandidates ids from max id + 1.
- A8 forModel(verdict, built): drop open_hours not_checked; before build drop surface/accessible_stops/no_steps/max_grade rules that only lack data; start_assumed:"now" said once. Make prompt.ts lines on hours/gaps consistent: the app reports data gaps.
- A9 failed tap keeps dropped rule / acceptRoughKm only if built; on handoff keep start + weather answer.

## B. Primary attraction type
The message was the chip's text + typed words joined; the regex matches, but then the model decides the middle and the server's instruction sits inside a data fence.
- B1 client: chips send ids primary:["food_markets"] in body (visible bubble unchanged); removable pill for the whole chat; ✕ sends primary:[].
- B2 route.ts parsePrimary(body.primary) -> params.theme before themeFromText. Precedence chip > set_theme > regex. Pass trusted turnNote to runAssistantTurn (system message, not data fence).
- B3 tool set_theme {kinds enum[], only} strict zod; planner only, not mid-walk.
- B4 server-run search: find_clean_walk/estimate_walk call findThemePlaces when theme set and no candidate has a theme kind (one gated Places call).
- B5-B6 (NEXT ROUND, told owner): other chips (nature/viewpoints/must-see via CATEGORY_TYPES, hidden gems soft).

Order: A5+A9+log, A1-A3+A8, A6+A7, A4, B1-B4.
