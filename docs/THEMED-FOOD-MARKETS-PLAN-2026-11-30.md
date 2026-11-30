Status: plan only (Opus, 2026-11-30), not approved, nothing built.

# "Good food and markets" walk: why a square got in, and a server-enforced theme plan

The message was "אני רוצה אוכל טוב ושווקים. טיול מסביבי" ("I want good food and markets, a walk around me"). The walk that came back had three stops: a square (neither food nor a market), a falafel place, and a schnitzel-type place. The reply talked about stroller paving and opening hours, and the circular route worked.

I worked from the code (HEAD `e9d121d`), the owner's screenshots and public sources. I made no repo edits apart from this file, no commits and no live API calls. I did not read the database, the logs or `.env`. No tool output asked me to upgrade or run anything.

---

## Short answer, in plain words

**"Embedded in the text": not literally, but close to what happens.**
- There are no embeddings, vectors or semantic search anywhere in the planner chat. The places really do come from Google's places API, searched by place type.
- But the theme "only food and markets" lived only in the chat text the model reads. The server never wrote it down as a rule, so:
  - nothing checked that each stop was food or a market;
  - nothing stopped the model from filling the third slot with a square;
  - nothing made the reply say "I found no market".
- Stroller and loop are rules: the server routes for them, checks them and reports on them. That is why the reply talks about paving and not about the theme.
- "No gardens" is already a hard rule the server enforces. "Only food" doesn't exist. The fix is to add that rule, the mirror image of the one that's already there.

**Recommendation:** for a request like this, the server should:
1. record the theme as a rule;
2. fetch the places itself from Google by exact type, in 1–3 calls;
3. let only matching places into the walk, and refuse to build with anything else;
4. say so out loud when there isn't enough, with tap-to-build options, instead of padding.

The model keeps its two jobs: understanding the request and writing the reply.

---

## 1. How a themed request flows today

### PROVEN from code

1. **No theme detection on the server.**
   - `route.ts` reads only two things from the walker's words: loop/no-repeat (`src/app/api/assistant/route.ts:272-290`) and the "explore" flag, which the client works out (`AssistantChat.tsx:768`, `explore.ts:6-21`).
   - "מסביבי" matches neither, so the turn runs with "Explore mode: off" (`prompt.ts:39-43`).
   - The only word list for kinds of place, `LEXICON` (`constraints.ts:193`), is used just for *negations* ("no gardens", `excludedCategoriesFromText`, `:234`). It has no word for market ("שוק").
2. **The theme reaches the model as plain chat text.**
   - The walker's message goes in as a normal user message (`turn.ts:197-204`).
   - The taste note is labelled "soft guidance only" (`defaults.ts:51-66`) and comes from gear-menu "more/less" settings plus learned category weights. It contains nothing from this message.
   - No embeddings: `grep` finds no embedding, vector or semantic code in `src/`. The only cosine is in a social SQL migration over category weights (`supabase/migrations/20261012110000_social_aggregates.sql:131-188`), and it is not used by the planner chat.
3. **What the model can ask for.**
   - `find_nearby` takes one of 10 fixed kinds (`tool-schemas.ts:9,18-26`; `tools.ts:49-60,93-109`). There is no "market" kind.
   - Each kind maps to fixed Google types (`google-places-client.ts:28-39`):
     - `food` = restaurant, cafe, bakery;
     - `shopping` = market **and shopping_mall**.
   - So "markets" can only be asked for as "markets or malls".
4. **How the search runs.**
   - `find_nearby` does one Google Nearby Search with `includedTypes` and the full rating and hours field mask (Enterprise tier), up to 20 results (`tools.ts:792-793`, `google-places-client.ts:15-16,163-181`). The radius is 2 km unless one was set (`tools.ts:64,786-789`).
   - The server then re-sorts by distance, with roughly 400 m credit per rating star (`tools.ts:815-816`, `state.ts:98-105`).
   - It keeps only `count` results, 3 by default and at most 6 (`tools.ts:63,790,817`). The other ~14 results it paid for are dropped.
   - There is no quality floor: rating only breaks ties.
5. **`search_place` loses the kind.** It runs a free-text Google Text Search (bias only, no type filter, `google-places-client.ts:141-160`) and tags every result `category: "other"` (`tools.ts:762`), even though Google returned its types. The walk chat already maps types to kinds with `categoryOfGooglePlace` (`google-places-client.ts:208-214`, `walk-turn.ts:351`); the planner chat does not.
6. **What let a non-food stop in.**
   - `find_clean_walk` builds its pool from *every* place found so far, of any kind (`tools.ts:1174-1177`).
   - `build_walk` refuses only kinds or places the walker *excluded* (`tools.ts:1447-1452`).
   - Nothing checks "only these kinds".
   - The prompt also pushes toward filling slots:
     - "be fast and decisive… never ask… choose, build" (`prompt.ts:5`);
     - "at most 3 stops" for a timed walk (`prompt.ts:6`);
     - "pick the best fit yourself and build" (`prompt.ts:9`).
7. **When there are no markets nearby.**
   - `find_nearby` answers `{"error":"nothing found"}` (`tools.ts:820`), or returns only malls.
   - The only guidance is soft prompt text: "If a lookup finds nothing, say so plainly" (`prompt.ts:29`).
   - The verdict has no theme rule, so the server's own lines never mention it. Those lines are the rule reasons (`turn.ts:300-303`) and the "⚠ לא הצלחתי לאמת" list (`turn.ts:272-283`).
8. **Meals in a row.**
   - Every food stop counts as 45 minutes (`state.ts:58-61`), so falafel plus schnitzel is 90 minutes of eating.
   - No rule limits sit-down meals or stops of the same kind one after another.
9. **Opening hours.**
   - Checked only once a start time is known (`schedule-rules.ts:65`).
   - Reported as `partial` when some stops have no hours (`schedule-rules.ts:86-89`).
   - `partial` is what screenshot 3 shows ("שעות פתיחה (ידוע רק חלקית)"), so **at least one of the 3 stops had no Google hours.**

### INFERRED (not provable without the chat's stored row)

- **Which tool brought in the square** ("כיכר 'של'"). Three possible paths, most likely first:
  1. **`find_nearby` with `shopping`:** a commercial square that Google types `shopping_mall`, or one with `market` among its types. `includedTypes` matches *any* type a place has, not only the primary one ([Nearby Search docs](https://developers.google.com/maps/documentation/places/web-service/nearby-search)).
  2. **`search_place` with a "שוק …" query:** Text Search ranks by relevance and doesn't filter by type, so a square where a weekly market is held could come back. It would be tagged "other".
  3. **The model padding the third slot with a `landmark` search** (which includes `tourist_attraction`).
- **Supporting signal:** the stop with no opening hours is most likely the square. Places, plazas and squares usually have no hours. Google lists `plaza` (Table A) and `town_square` (Table B, response only) ([Place types](https://developers.google.com/maps/documentation/places/web-service/place-types)).
- **How to settle it:** open the chat's `assistant_chats.state.candidates` row and look at the square's `category`:
  - `other` means `search_place`;
  - `shopping` or `landmark` means `find_nearby` with that kind.
  - The server log lines `[assistant] tool <name> …` (`turn.ts:48-57`) give the order the tools ran in, but not their arguments.
- **How the place search was likely spent:** about 2–3 Google calls, for example `find_nearby food` + `find_nearby shopping`, possibly + `search_place`.

---

## 2. What the sources say

### Google Places API (New)

**Food and market types exist (Table A), and are usable as filters.** ([Place types](https://developers.google.com/maps/documentation/places/web-service/place-types))
- Markets: `market`, `farmers_market`, `flea_market`, `food_court`.
- Food: `falafel_restaurant`, `shawarma_restaurant`, `kebab_shop`, `israeli_restaurant`, `middle_eastern_restaurant`, `snack_bar`, `deli`, `bakery`, `fast_food_restaurant`, `ice_cream_shop`, `dessert_shop`, `pastry_shop`, `coffee_shop`, `cafe`, `restaurant`.
- `farmers_market`, `flea_market`, `falafel_restaurant`, `shawarma_restaurant`, `israeli_restaurant`, `kebab_shop` and `snack_bar` are marked as added in the **February 12, 2026** release.
- `plaza` is Table A (under Entertainment and Recreation). `town_square` is Table B, so it can't be used as a filter.
- There is no "street_food", "kosher" or "bazaar" type.

**Nearby Search** ([docs](https://developers.google.com/maps/documentation/places/web-service/nearby-search))
- `includedTypes` / `excludedTypes` match **any** of a place's types. `includedPrimaryTypes` / `excludedPrimaryTypes` match only its single primary type.
- "Only places that satisfy all of the restrictions are returned." The docs' own example combines `includedTypes:["restaurant"]` with `excludedPrimaryTypes:["steak_house"]`.
- Up to 50 types per list.
- 1–20 results, no paging.
- `rankPreference`: POPULARITY by default, or DISTANCE.
- Circle radius up to 50 km.

**Text Search** ([docs](https://developers.google.com/maps/documentation/places/web-service/text-search))
- One `includedType`, which only *biases* results unless `strictTypeFiltering: true`.
- `locationRestriction` is a rectangle only; `locationBias` can be a circle.
- `minRating` and `openNow` filters.
- Up to 60 results over pages of 20.

**Primary type can be missing.** "The primary type may be missing if the place's primary type is not a supported type" ([Place resource](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places)).

**Opening hours.** `currentOpeningHours` covers the next 7 days and includes `specialDays` (exceptional or holiday hours), `nextOpenTime` and `nextCloseTime` ([Place resource](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places)).

**Pricing** ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing), [usage and billing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing))
- A request is "billed at the highest SKU applicable to your request".
- `rating`, `userRatingCount` and `currentOpeningHours` put a search in the Enterprise tier.

| SKU | Price per 1,000 | Free per month |
|---|---|---|
| Nearby Search Pro | $32 | 5,000 |
| Nearby Search Enterprise | $35 | 1,000 |
| Text Search Pro | $32 | 5,000 |
| Text Search Enterprise | $35 | 1,000 |

- Rate quotas are "per API method per project".
- **INFERRED:** 33 a day × 30 days ≈ 1,000, which is the Enterprise free tier. That is probably why the quota is 33. The metric it limits is still unverified.

**Terms** ([Places policies](https://developers.google.com/maps/documentation/places/web-service/policies))
- Place IDs may be stored indefinitely.
- Latitude/longitude may be cached for up to 30 consecutive days.
- Other content only "as expressly permitted".
- Derived-content rule: "don't … use Places latitude and longitude values as input for point-in-polygon analysis". That matters here; see "Other problems" #1.

### OpenStreetMap

- **`amenity=marketplace`** is "a marketplace where goods and services are traded daily or weekly". It can be a node or an area, with `opening_hours`, and `street_vendor=yes` for markets that disappear outside their hours ([OSM wiki](https://wiki.openstreetmap.org/wiki/Tag:amenity=marketplace)).
- **Coverage in the Israel and Palestine extract** (data up to 2026-11-29; [taginfo marketplace stats](https://taginfo.geofabrik.de/asia:israel-and-palestine/api/4/tag/stats?key=amenity&value=marketplace), [taginfo amenity values](https://taginfo.geofabrik.de/asia:israel-and-palestine/api/4/key/values?key=amenity&filter=all&sortname=count&sortorder=desc&rp=40&page=1)):

  | Tag | Objects |
  |---|---|
  | `amenity=marketplace` | 95 (32 nodes, 62 ways, 1 relation) |
  | `amenity=restaurant` | 3,114 |
  | `amenity=fast_food` | 1,687 |
  | `amenity=cafe` | 1,732 |

  Markets are thinly mapped. OSM is a supplement for markets, not a replacement for Google.
- **The app's own Overpass code** never asks for `marketplace` or `fast_food` (`overpass-client.ts:142,204`).

### Other sources

- **Geoapify Places** ([docs](https://apidocs.geoapify.com/docs/places/))
  - Built on OSM, so it has the same thin market coverage. It has `commercial.marketplace`, `catering.fast_food` and `catering.food_court`.
  - Free plan: 3,000 credits a day, where 20 places cost 1 credit.
  - The docs say "Cache/store results with no limits".
- **Foursquare OS Places**
  - 100M+ places under Apache 2.0, monthly updates, more than 1,000 categories ([Foursquare blog](https://foursquare.com/resources/blog/products/foursquare-open-source-places-a-new-foundational-dataset-for-the-geospatial-community/), [schema](https://docs.foursquare.com/data-products/docs/places-os-data-schema)).
  - Access on Hugging Face is now gated.
  - Not verified: whether it has a market category, and how good its coverage of Israel is.

### How products and published work do themed itineraries

- **ItiNera** (EMNLP 2024 industry track; [arXiv 2402.07204](https://arxiv.org/html/2402.07204v5))
  - How it works:
    1. An LLM splits the request into positive and negative parts plus must-see places.
    2. Places are retrieved by **embedding similarity** (soft, with no hard filters described).
    3. A spatial optimiser clusters and orders them with TSP.
    4. The LLM only selects from and writes up the ordered list, told to respect practical rules such as **avoiding consecutive restaurant visits**.
  - LLM-only baselines produced hallucinated or outdated places 7.5–18.6% of the time, and spatially poor routes.
- **TravelPlanner** ([arXiv 2402.01622](https://arxiv.org/pdf/2402.01622)): a pure-LLM agent (GPT-4-Turbo, ReAct) met all hard constraints in only 0.6% of cases.
- **LLM-Modulo** ([arXiv 2405.20625](https://arxiv.org/abs/2405.20625)): the model proposes and outside critics check; the paper reports 4.6× the baseline for GPT-4-Turbo. The 20.6% vs 4.4% figures come from a search snippet I did not open.
- **Common pattern:** language in, structured constraints checked by code, the LLM for explaining. Soft semantic matching is used where categories run out.
- **Google:** Gemini trip planning "connects directly to Google Maps…" and "group[s] things to do by neighborhood" ([Google blog, 2026-08-06](https://blog.google/products-and-platforms/products/gemini/how-gemini-plans-trips/)). Ask Maps builds itineraries with numbered pins ([TechRepublic](https://www.techrepublic.com/article/news-google-maps-ai-itineraries-emea-uk/)). Whether its interests act as hard filters or soft ranking is **not published**.
- **Tripadvisor:** its assistant picks from "millions of real traveler reviews" and its own listings ([Tripadvisor AI assistant](https://www.tripadvisor.com/AIAssistant), [2023 launch](https://www.hospitalitynet.org/news/4117380/tripadvisor-launches-ai-powered-travel-planning-product)). It is grounded in its own data; how it filters is **not published**.

### Could not verify

- How Google types Israeli markets ("שוק"): `market`, `tourist_attraction`, or something else. This can be checked for free in the Google Maps app (the category line under each market's name).
- What the 33-a-day quota limits.
- Foursquare's market categories and its coverage of Israel.
- Which tool produced the square (see above).
- The current wording of the Service Specific Terms (the page would not load; I relied on the Places policies page).

---

## 3. Recommendation

1. **Make a theme a server rule whenever the kind exists as a Google type.** Food and markets do. Store it as a rule in the chat, like `exclude`. The server, not the model:
   - runs the type searches;
   - tags each place with its theme kind from Google's own types;
   - lets only matching places into `find_clean_walk`;
   - refuses a `build_walk` with an off-theme stop;
   - adds a `theme` rule to the verdict.
2. **"Only" vs "with some":**
   - **only**: the message names only theme kinds ("אוכל ושווקים", "סיור אוכל"), or says "רק / only / just". Every stop must match.
   - **include**: "with some / also / קצת / גם". At least one stop matches (or the number they said); the rest are free.
   - When unsure, treat a message that names only theme kinds as **only**.
3. **Soft matching is still right for:**
   - vibe words with no Google type ("romantic", "authentic", "quiet", "local", "instagrammable");
   - dish words ("hummus", "knafeh", "בורקס").
   - For these: run a free-text search, gate the results by type (they must be food types), then let the model choose among real places and say how it read the request. No embeddings are needed at this scale.
4. **Never pad silently.** If there are fewer theme places than stops:
   - build fewer stops;
   - say so in the first sentence, written by the server ("לא מצאתי שוק בטווח 2 ק״מ; הקרוב ביותר: X, 6 ק״מ");
   - offer server-owned chips: food only (N stops) / add the nearest market (km from a real check) / add another kind of place (explicit opt-in).
   - "At most 3 stops" is a ceiling, not a target.
5. **Meal order.** Each place gets a role from its Google types:

   | Role | Time there |
   |---|---|
   | market | ~30 min |
   | street food | ~15 min |
   | coffee or sweets | ~15 min |
   | sit-down meal | 45 min |

   Allow at most **one sit-down meal** per walk, never two stops of the same role back to back (except markets), and place a market early in the walk.
6. **Opening hours.**
   - A theme walk with no stated start assumes "now".
   - A place *known* to be closed when the walker arrives is excluded before choosing.
   - Unknown hours are allowed but flagged once. Markets often have none.
   - Shabbat, holidays and evenings come from Google's `currentOpeningHours` / `specialDays`. Where hours are unknown on a Friday afternoon, Shabbat or a holiday, add one server line ("ייתכן שסגור בשבת").
7. **Quality ("אוכל טוב").**
   - Use the existing shrunk score (`placeScore`).
   - Prefer places at 4.3 or above. Floor: rating 4.0 or above with at least 10 reviews.
   - If the floor leaves too few places, relax it to the top half and say so.
   - Never make up a rating.
8. **Israeli markets.** Google may type a shuk as `tourist_attraction`, and Israeli supermarket chains contain "שוק" in their names (for example "שוק העיר" and "מחסני השוק"). So:
   - **types decide first;**
   - a name match ("שוק|shuk|market") counts only from the market fallback search, and only when the primary type is not a supermarket, grocery store or mall;
   - optionally keep a small curated list of known markets by place ID (storable indefinitely).

---

## 4. Plan (fits the server-owned design in `offers.ts` / `offer-turn.ts` and `docs/ROUTE-CONFIRM-BUG-PLAN-2026-11-30.md`)

### Phase 1: the theme as a rule (fixes the square and the silence)

1. **New pure module `src/lib/assistant/theme.ts`**
   - `ThemeKind`: `"market" | "street_food" | "meal" | "cafe_sweets"`, and `THEME_TYPES`, all Table A:
     - **market** = `market`, `farmers_market`, `flea_market`, `food_court`
     - **street_food** = `falafel_restaurant`, `shawarma_restaurant`, `kebab_shop`, `snack_bar`, `fast_food_restaurant`, `sandwich_shop`, `bakery`, `deli`
     - **cafe_sweets** = `cafe`, `coffee_shop`, `ice_cream_shop`, `dessert_shop`, `pastry_shop`, `juice_shop`
     - **meal** = `restaurant`, `israeli_restaurant`, `middle_eastern_restaurant` (and other `*_restaurant` types)
   - `NEVER_THEME_PRIMARY` = `shopping_mall`, `supermarket`, `discount_supermarket`, `hypermarket`, `grocery_store`, `convenience_store`, `plaza`.
   - `themeKindOf({primaryType, types, name, fromMarketText})`:
     - the primary type decides first, then the other types;
     - the name match is used only for market-fallback results;
     - anything in `NEVER_THEME_PRIMARY` returns null.
   - `themeFromText(text)`: Hebrew and English word list (אוכל, אוכל טוב, אוכל רחוב, מסעדות, קולינרי, סיור אוכל, שוק, שווקים, שוקים, בזאר, food, foodie, food tour, market(s)) plus only/include cues (רק/only/just vs גם/קצת/with some/also).
   - `ROLE_DWELL` and `sequenceOk(kinds[])`.
2. **`src/lib/api/google-places-client.ts`:** add `searchNearbyTypes({ includedTypes, excludedPrimaryTypes, center, radiusMeters, rankPreference, withRatings })`. `GooglePlace` already carries `primaryType` and `types`.
3. **`state.ts` and `stored-state.ts`:**
   - `WalkParams.theme?: { kinds: ThemeKind[]; only: boolean }`, validated in `asState` (enum only, deduplicated).
   - `Candidate.themeKind?: ThemeKind`. It is derived and kept like `category`; the raw Google types are not stored.
4. **`route.ts`:** before the model runs, `themeFromText(typed)` presets `params.theme` and adds a note ("Set from the walker's words this turn: theme only food+market. Do not clear it."). This copies the loop pattern at `route.ts:272-290`.
5. **`tool-schemas.ts` and `tools.ts`:**
   - **`set_theme {kinds, only}`**, which can be cleared through `set_walk_params clear:["theme"]`.
   - **`find_theme_places {radius_m?}`**, where the server runs the calls itself:
     1. Nearby Search: `includedTypes` = all the theme's types, `excludedPrimaryTypes` = `NEVER_THEME_PRIMARY`, walk radius (2 km by default), POPULARITY, ratings and hours fields.
     2. Only if markets are wanted and call 1 found none: Nearby Search with the market types, radius up to 10 km, `rankPreference: DISTANCE`. Results inside the walk radius are usable; the nearest one outside it is kept as offer material.
     3. Only if call 2 found nothing: Text Search "שוק", circle bias, Pro fields, gated by `themeKindOf(fromMarketText)`.
   - The tool adds every usable result as a candidate, not just 6. The model sees counts per kind, the top 6 places, `missing:["market"]` and `nearest_outside`.
   - Each call goes through the places gate (`places.take()`).
6. **`find_clean_walk` (`tools.ts:1174-1235`):**
   - with an `only` theme, the pool holds only theme candidates; with `include`, at least `min` theme stops;
   - `consider` rejects sets that fail `sequenceOk`;
   - stop time comes from the role;
   - with fewer theme places than `count`, it lowers the count and returns `fewer_than_asked`, never padding.
7. **`estimate_walk` / `build_walk` (`tools.ts:1397-1480`):**
   - a new `theme` rule in `rule-verdict.ts` (`RuleId`) and a Hebrew label in `rule-labels.ts`:
     - `met`;
     - `not_met`, with value = the number of off-theme stops;
     - `partial`, when a wanted kind is missing ("no market within 2 km").
   - `build_walk` refuses `not_met` with a reason naming the stop, next to the exclusions check at `:1447-1452`.
8. **Server reason line:** when the theme rule is `partial`, the reply starts with the server's sentence (same path as `reasonLine`, `offers.ts:129-137`).
9. **`prompt.ts`:** replace the parts of `:5,6,9,27` that push padding with:
   - "For themed requests, call `find_theme_places`, then `find_clean_walk`."
   - "Never add a stop outside the theme."
   - "The stop counts here are a ceiling."

### Phase 2: choices and hours

10. **Theme shortfall offers.** Add new `OfferWhat` kinds in `offers.ts`:
    - `themeOnly` ("רק אוכל, N עצירות");
    - `addNearestMarket` (name and km from a real route check);
    - `addOtherKind` (explicit opt-in).

    Taps run through `offer-turn.ts` with no model call, the same as route offers.
11. **Hours filter.** With a theme and no stated start, set `startAt = now` for the check. Places closed at arrival (from `currentOpeningHours`) are removed in `find_clean_walk`; unknown hours are flagged once. Add the Friday-afternoon, Shabbat and holiday line when hours are unknown.
12. **Quality floor** as in recommendation 7, using `placeScore`.

### Phase 3 (optional)

13. A curated list of known Israeli markets by place ID (data file, owner-maintained), checked before call 3.
14. OSM `amenity=marketplace` via Overpass as a free supplement, with OSM attribution. Low yield in Israel (95 objects).
15. The same theme gate in the walk chat (`walk-turn.ts:320-367`, `find_places`).

### Red tests (fake model and mocked Google client, in the style of `assistant-exclusions.test.ts` and `assistant-offers.test.ts`)

**`theme.test.ts`**
- "אני רוצה אוכל טוב ושווקים. טיול מסביבי" gives all four kinds with `only: true`.
- "טיול עם קצת אוכל" gives `include`.
- "טיול רומנטי" and "בלי אוכל" give null.
- `themeKindOf`: plaza, town_square, shopping_mall and a supermarket named "שוק העיר" give null; `market` gives market; `falafel_restaurant` gives street_food; `restaurant` gives meal.

**`find_theme_places`**
- One call when a market is among the results; two when none is.
- Never more than 3 calls.
- No `shopping_mall` in `includedTypes`, and it is in `excludedPrimaryTypes`.
- Every call is counted by the places gate.

**`find_clean_walk` with `only`**
- A pool containing a square (category other) plus 2 food places gives a walk with no square and `fewer_than_asked`.
- With `include`, the square is allowed.

**`build_walk`**
- An off-theme stop under `only` is refused with a reason naming it.

**Verdict and reply**
- The verdict has `theme: partial` with "no market"; the reply's first line is the server's Hebrew sentence.

**Sequencing**
- From 3 restaurants + 1 falafel + 1 market, at most 1 meal is chosen and there are no adjacent meals.
- A street-food stop counts 15 minutes in `totalMin`.

**`asState`**
- Keeps a valid theme and drops unknown kinds.

**Phase 2**
- A market known closed at arrival (Friday 15:00 fixture) is excluded.
- Tapping a shortfall chip builds it with 0 model calls.

### Google cost per themed request (quota of 33 a day)

| Case | Calls | SKU |
|---|---|---|
| City with a market in range | 1 | Nearby Enterprise |
| No market in range (small town) | 2 | Nearby Enterprise |
| Google has no typed market | 3 | 2 Nearby Enterprise + 1 Text Pro |
| Today (INFERRED) | about 2–3 | Enterprise |

- That is about 11–33 themed requests a day under the quota, no worse than today.
- Above the free tier, a themed request costs about $0.035–0.10.
- Results are reused within the chat only (place ID and coordinates); nothing Google returns is cached across users. That follows the terms.

### Phone checks (Samsung Internet, signed in)

1. In the home town, "אני רוצה אוכל טוב ושווקים. טיול מסביבי":
   - no square;
   - the first line says no market is in range, with the nearest one;
   - at most one sit-down meal;
   - stops are 15–30 minutes, not 45.
2. Near a known market in a city: a market is a stop and comes early in the walk.
3. "טיול עם קצת אוכל": at least one food stop, the others are free.
4. Friday around 15:00, Shabbat noon and around 21:00: places known to be closed are missing, and the unknown-hours line appears once.
5. "רק אוכל" with stroller mode on: paving warnings as today, plus the theme rule.
6. In Cloud Console, at most 2 Nearby calls per themed request.

---

## Other problems found

1. **Point-in-polygon on Google coordinates.** `find_nearby` and `find_clean_walk` test Google place coordinates against a town outline (`tools.ts:797,1175`, `insideBoundary` at `loop-search.ts:127`). Google's policy names "use Places latitude and longitude values as input for point-in-polygon analysis" as prohibited derived content. This is a terms risk for the owner to review; I can't give legal advice on it. One fix is to use Google's own locality (`addressComponents`, Pro tier).
2. **`CLAUDE.md` is out of date.** It still says "No Google Places/Routes (2026-10-01)", but the code uses Google Places and the Google basemap.
3. **`search_place` throws away the kind:** every result is `other` (`tools.ts:762`).
4. **Paid results are dropped:** 20 results are bought per `find_nearby`, but 3–6 are kept (`tools.ts:790,817`).
5. **"shopping" mixes markets and malls** (`google-places-client.ts:36`).
6. **Food stop time:** every food stop is 45 minutes, a falafel included (`state.ts:58-61`).
7. **Google rating and hours are kept in chat state for 24 hours** (`state.ts:84-96`). That is an earlier reading of "cache only as expressly permitted"; worth confirming once.

## Owner decisions (my recommendation first)

1. **"Food and markets" with nothing else:** a strict "only", or "include".
2. **What counts as a market:** `market` + `farmers_market` + `food_court` + `flea_market`, never malls or supermarkets; or food markets only.
3. **Shortfall:** build the theme-only walk now, say what's missing, and show chips; or ask before building.
4. **Quality floor:** prefer 4.3 or above, floor 4.0 with at least 10 reviews, relaxed with a note; or no floor.
5. **Meal order:** at most 1 sit-down meal, and tastings of about 15 minutes; or keep 45 minutes for every food stop.
6. **Hours:** assume "now" for theme walks, exclude places known to be closed, flag unknown hours; or check only when a start is given.
7. **Curated market list:** a small owner-kept list of place IDs, after checking 5 major markets' categories in the Google Maps app; or rely on Google types and the name fallback.
8. **OSM markets supplement:** later, or never (95 objects in Israel).
9. **Walk-chat parity:** phase 3, or together with phase 1.
10. **The 33-a-day quota:** confirm which metric it limits before the build. Theme search uses 1–3 calls per request.
