# Plan (Opus, 2026-12-01): remembered attraction types, "much higher priority", and an "only my types" switch. PLANNING ONLY.

Owner's request: "כשבוחרים סוגי אטרקציות אני רוצה שנזכור בזיכרון את סוגי האטרקציות האלה ושיהיה להם עדיפות הרבה יותר גבוהה אבל לא מוחלטת ושיהיה אפשר לשנות בהגדרות שיהיה מוחלטת."

## Summary
- **Memory.** The chips the walker taps are saved to their account, so they apply on every device. A new pick replaces the old one. Each new chat starts with the saved types and shows them as a pill above the input: "מועדף: טבע ופארקים ✕". Typed requests ("היום רק טבע") apply to that chat only and are never saved.
- **Preferred (the default).** The server makes sure at least 2 of every 3 stops come from the chosen types (2 of 2, 2 of 3, 3 of 4, 4 of 5, 4 of 6). Every chosen type gets at least one stop when there is room. Other kinds of place can fill the remaining slots, or fill in when too few chosen-type places fit, and the reply says so. This is enforced in `find_clean_walk` and `build_walk`, not by prompt wording.
- **Only my types ("מוחלט").** One switch in the chat's gear menu (העדפות). When it is on, only matching places can be stops. When too few match, the walk gets shorter instead of being filled with other kinds, and the reply shows two chips. What the walker writes in a message always overrides the switch, for that chat only. An exclusion like "בלי גנים" overrides everything.
- **Cost.** At most 3 Google Nearby calls per request, whatever is picked. Nature and viewpoints share one call. Hidden gems use free Wikidata plus results the chat already paid for.
- **Behaviour change.** Today the food chip means food only. After this change it means preferred, unless the switch is on or the walker writes "רק".

## 1. Current behaviour (verified in code at 9afa0d0)
| Fact | Evidence |
|---|---|
| The planner chat requires sign-in (401 otherwise), so every chat user has a `user.id`. | `src/app/api/assistant/route.ts:140-146` |
| There are 5 chips, shown only in an empty chat. Several can be picked. A picked chip's sentence is put in front of the message, and the chips are cleared after sending. | `AssistantChat.tsx:423-429, 734, 751, 1067-1090` |
| Only the food chip is sent as data: `primary:["food_markets"]`. | `AssistantChat.tsx:411, 759` |
| The food chip is strict: `only:true`. A typed theme is "only" unless another kind is named. | `src/lib/assistant/theme.ts:103, 107-116` |
| Precedence today: chip, then typed words. "…and a museum" relaxes `only`. `[]` removes the theme. Themes are not applied during a walk. | `route.ts:304-322` |
| The theme is kept per chat only: `params.theme` in `assistant_chats.state`, cleaned by `cleanTheme`. The pill ✕ removes it for that chat. | `stored-state.ts:82-84`, `AssistantChat.tsx:1112-1126` |
| Gear-menu (העדפות) defaults and the more/less tastes live in **localStorage, per browser**, are sent with every message, and are soft text only. | `AssistantSettings.tsx:8, 49-74, 44`, `defaults.ts:50-67`, `route.ts:182-194` |
| Learned weights are per user in Supabase (`category_preferences`, decayed). They are learned from text elsewhere, never from chips, and reach the chat only as soft text. | `preference-store.ts:222-232`, `route.ts:186-194` |
| Saving facts needs `learning_consent='granted'`. | `api/memory/route.ts:38, 53` |
| "Forget everything" clears the memory tables and the learned columns on `profiles`, but keeps chosen settings (`callout_level`, `ui_language`). | `api/forget-everything/route.ts:6-53` |
| Exclusions are per chat (`state.exclude`). `find_clean_walk`'s pool does **not** drop said-no places; only `build_walk` refuses them. | `state.ts:137-138`, `tools.ts:1453-1457` vs `803-805` |
| A themed walk triggers a server-run food search when no themed candidate exists: 1 call, and 2–3 only for the market fallback. | `tools.ts:654-749, 799-800, 1406-1409, 1734` |
| Under `only`, the pool holds themed places only and the walk gets shorter with `fewer_than_asked`. Under "include", every set needs at least 1 themed stop. The set order is: no back-to-back doubles, then spacing, then rating. | `tools.ts:1446-1469, 1501, 1551-1559, 1601` |
| The other four chips are text only: the model searches with `find_nearby`, one paid call per category, and decides. | `tools.ts:1027-1074` |
| `CATEGORY_TYPES`: nature=`national_park, hiking_area, nature_preserve`; park=`park, garden`; viewpoint=`observation_deck, scenic_spot`; landmark=`tourist_attraction, historical_landmark, monument`; museum=`museum, art_gallery`. | `google-places-client.ts:29-40` |
| `searchNearbyTypes` always requests rating and hours fields, so every call is the Enterprise SKU. | `google-places-client.ts:16-17, 195-214` |
| Places gate: 8 calls per turn, 80 per user per day by default. There is no project-wide app cap; the 33-per-day limit is Google's quota, and which metric it counts is unverified. | `route.ts:326`, `places-quota.ts:68-72` |
| Town membership is decided from Google's address, never by point-in-polygon. | `tools.ts:786-793`, `area-match.ts:60-68` |
| "Ends after dark" is suppressed for any themed walk. | `tools.ts:1630-1632` |
| The start is assumed to be "now" only when there is a theme. | `schedule.ts:11-14` |
| Food-only rules (role minutes, one meal, no back-to-back, rating floor 4.0 with at least 10 reviews) are keyed on `theme`. | `theme.ts:31-35, 126-130`, `state.ts:66-68` |
| Wikidata notable places (free, CC0, cached a day): `fame` is the number of Wikipedia sitelinks, sorted most famous first, top 40. | `src/lib/places/notable.ts:58, 66, 94, 103` |

## 2. Design

### 2.1 Data
- **Type ids (one per chip):** `must_see`, `food_markets`, `viewpoints`, `nature_parks`, `hidden_gems`. Pure module `src/lib/assistant/focus.ts`.
- **Per user (memory).** Migration `supabase/migrations/20261201100000_profiles_attraction_focus.sql`:
  ```sql
  alter table public.profiles
    add column if not exists attraction_focus text[] not null default '{}'
      check (attraction_focus <@ array['must_see','food_markets','viewpoints','nature_parks','hidden_gems']::text[]),
    add column if not exists attraction_focus_strict boolean not null default false;
  ```
  - The own-row RLS that already exists on `profiles` covers the new columns.
  - The walker can write their own row, so the server cleans the value on every read with `cleanFocus`.
  - If the column is missing (code 42703 or PGRST204), the feature counts as unavailable: nothing is remembered, no error is shown, and the gear section is hidden.
- **Per chat:** `WalkParams.focus?: { types: FocusType[]; strict: boolean; from: "memory"|"chip"|"words"; off?: true }`, whitelisted in `asState`. `off` is the pill ✕, so memory does not re-seed that chat.
- **Per candidate:** `Candidate.focus?: FocusType[]`, derived at search time from Google's types or Wikidata's kind. It is stored, like `themeKind`.
- **Food details:** `params.theme` stays as the food sub-kinds (market, street food, meal, cafe). Every check on `theme.only` or `offTheme` becomes `focus.strict` or `offFocus` (the candidate matches no active type). The food rules stay keyed on food being in focus.

### 2.2 What wins (highest first)
1. Exclusions in this chat ("בלי גנים"): they win in both modes. Focus candidates carry a real `category`, so `saidNo` works unchanged. If exclusions remove every active type, the focus is off for that chat and the server says one line about it.
2. The walker's words in this message:
   - A named place or another kind → allowed this turn. In strict mode the chat becomes preferred, mirroring `route.ts:318-321`. The memory's strict flag is not changed.
   - "היום רק טבע" → this chat's focus becomes `{nature_parks, strict}`.
   - "בלי העדפות היום" → `off`.
   - A parser, `focusFromText`, handles these. It needs a walk word, like `theme.ts:98`. The model falls back to a `set_focus` tool. Neither saves to memory.
3. Chips tapped in this message (`body.primary` = ids): they set the chat's focus **and replace** the remembered types.
4. The chat's stored focus.
5. The remembered focus (`profiles`): it seeds a new chat, or any chat without a focus and without `off`, using the remembered strict flag.
6. Gear tastes and learned weights: unchanged soft text. They steer only the free slots and the model's own searches. Chips are **not** written into `category_preferences`, so nothing is counted twice and the decay logic is untouched. If the gear says "less" for a kind that is in focus, the focus wins.

### 2.3 "Much higher priority, not absolute" (server, testable)
- **Server-run searches.** `find_focus_places`, which generalises `find_theme_places`, runs whenever an active type has no usable candidate in range (`needsFocusSearch`). It is called from `find_clean_walk` and `estimate_walk`, like `tools.ts:1406, 1734`, whatever the model did. The budget is in 2.6.
- **Pool.** Up to 12 focus candidates plus up to 6 others, each part sorted by distance. Today the single distance slice to 18 can push focus places out. Said-no places are dropped from the pool, which fixes the gap in section 1.
- **Floor.** A set of K stops needs at least `minFocus(K) = ceil(2K/3)` focus stops: K=2→2, 3→2, 4→3, 5→4, 6→4.
- **Balance.** Each active type that has a usable candidate gets at least 1 stop when K ≥ the number of such types. Otherwise the first types in the walker's pick order get one each. A stop counts toward every type it matches.
- **Ranking.** The existing order stays (`tools.ts:1559`). Each focus stop's `placeScore` gets +0.5 (`FOCUS_RATING_BONUS`) in the set's rating, so ties lean toward focus places.
- **When a non-focus place may enter:**
  - (a) a free slot: at most K − minFocus;
  - (b) a shortfall: no set fits the limits at the floor, so the floor drops by 1 until one fits, and the server line says "מצאתי רק N מקומות טבע שמתאימים; הוספתי M מסוג אחר";
  - (c) the walker named it this message (a per-turn flag `otherAsked`, never stored);
  - (d) a stop already on the walk (`state.current`).
- **`build_walk` / `estimate_walk`.** `buildRefusal` refuses a hand-picked set below the floor when enough focus candidates exist. It accepts a set that `find_clean_walk` returned (matched through `state.checks`) and sets allowed by (c).
- **Mid-walk.** Focus is not applied, the same as `theme` today (`route.ts:306`).

### 2.4 "Only my types" (absolute)
- **Where it lives.** One global switch in the chat gear menu (העדפות): "רק הסוגים האלה (מוחלט)". It is stored in `attraction_focus_strict`.
  - Hint text: "כבוי: לפחות 2 מכל 3 עצירות מהסוגים שלך. דלוק: רק מהסוגים שלך; אם אין מספיק, מסלול קצר יותר."
  - One switch rather than one per type, because "nature absolute but food preferred" is hard to explain and to test.
- **Behaviour.**
  - The pool holds focus places only.
  - An off-type stop in `must_ids` is refused (as `tools.ts:1448`) unless the walker named it.
  - When too few match, the walk gets fewer stops with `fewer_than_asked` (as `tools.ts:1461-1469, 1551-1553`) and is never padded.
  - The server's first line names the shortfall. Two server chips follow (P5), both handled through `offer-turn.ts`:
    - "לבנות עם N עצירות": the stored stops, no model call.
    - "לאפשר גם סוגים אחרים הפעם": sets this chat to preferred and hands off to the model.
  - With 0 matches in range there is no build: the line and the second chip only.
- **A request in the message.** It overrides the switch for that chat. The server says once: "הוספתי גם בית קפה כי ביקשת; 'רק הסוגים שלי' נשאר לפעם הבאה."
- **Hidden gems under "only".** Only places that pass the gem test (2.5) count. The pill and the gear say "לפי המבחן שלנו: מקומות אהובים ופחות מוכרים".

### 2.5 Type → Google Places (New) types, all in Table A (checked on the official place-types page on 2026-12-01; `city_park` and `farmers_market` were added on 2026-02-12)
| Type | `includedTypes` | `excludedPrimaryTypes` | Category (for exclusions) |
|---|---|---|---|
| must_see | `tourist_attraction, historical_landmark, historical_place, cultural_landmark, monument, museum` | `shopping_mall, hotel, lodging, supermarket` | museum if `museum`, else landmark |
| food_markets | `THEME_TYPES` (`theme.ts:17-22`) | `NEVER_THEME_PRIMARY` (`theme.ts:25`) | food / shopping (market) |
| viewpoints | `observation_deck, scenic_spot, beach, mountain_peak` | none | viewpoint |
| nature_parks | `park, city_park, garden, botanical_garden, national_park, state_park, nature_preserve, hiking_area, wildlife_refuge, woods` | `dog_park, skateboard_park, playground, cycling_park, water_park, amusement_park` | park if park/garden types, else nature |
| hidden_gems | no Table A type exists | none | from the place's kind |

- **Retry.** Keep the one retry with long-standing types on an HTTP 400 (`tools.ts:654-663`). The core lists are must_see `tourist_attraction, museum`, nature `park, national_park` and viewpoints `observation_deck`.
- **Gem test (deterministic).** A place is a gem in either case:
  - A Wikidata item of a walk-worthy kind (`notable.ts` TYPES) with 1–3 Wikipedia sitelinks. This needs a new low-fame query: the current one keeps only the 40 most famous (`notable.ts:58, 94`).
  - A Google place this chat already fetched whose primary type is not food, shop or lodging, rated ≥ 4.5 with 15–200 reviews. This status is computed each time and never stored, so it disappears with the rating after 24 hours (`state.ts:102-110`).
- **Must-see popularity floor.** At least 200 reviews, relaxed to the top half with one line, the same pattern as food's floor at `tools.ts:709-714`. The floor is applied at search time and not stored.

**Rules per type:**

| Rule | Food | Must-see | Nature | Viewpoints | Gems |
|---|---|---|---|---|---|
| No start given → assume "now" (`startFor`) | yes (today) | yes | yes | yes | yes |
| Places known to be closed on arrival are left out | yes | yes | yes | yes | yes |
| No opening hours known → allowed, said once | yes | yes | yes | yes | yes |
| At most 1 sit-down meal, no same food kind back to back | yes | – | – | – | – |
| Quality floor | 4.0 with at least 10 reviews, relaxed with a note (today) | at least 200 reviews, relaxed with a note | none (rating only orders) | none | the gem test |
| Minutes at a stop | by role, 15/30/45 (today) | museum 60, else 30 (today) | 25 (today) | **15** (new: a look) | by kind |
| Walk ends after dark | a note only (today) | normal suggestion | normal suggestion (an earlier start) | normal suggestion | by kind |

The dark suggestion is suppressed only when every active type is food (`tools.ts:1630-1632`).

### 2.6 Google cost (quota 33 a day, about 1,000 a month = the free Nearby Enterprise tier)
- **Hard cap:** `FOCUS_CALLS_PER_TURN = 3`.
  - Food gets 1 call. The market fallback (2nd and 3rd calls) runs only when food is the only type picked.
  - Must-see gets 1 call.
  - Nature and viewpoints get **1 shared "outdoor" call**.
  - Gems get 0 Google calls: 1 Wikidata query, cached a day, plus places already fetched.
- **Reuse.** A type with at least 3 usable candidates in this chat is not searched again. Nothing is cached across users.

| Picked | Google calls |
|---|---|
| Food only | 1–3 (as today) |
| One of must-see, nature or viewpoints | 1 |
| Nature + viewpoints | 1 |
| Hidden gems only | 0 |
| All five | 3 |
| Preferred shortfall with no other candidates | 1 `searchNearbyAnyPlaces`, counted inside the cap of 3 |

- If the shared outdoor call returns 20 results (Google's cap) and one type is missing, the server says so instead of making a 4th call.
- **Project-wide gate.** Add a second gate key, `places:project`, with `PLACES_PROJECT_DAILY_CAP` defaulting to 33. The app then stops cleanly with its own line before Google refuses with a 429. The per-user gate of 8 per turn and 80 per day stays.
- **Honest limit.** At 3 calls per request, that is about 11 multi-type requests a day for the whole app.

### 2.7 Google terms
- **Town membership.** Every Google focus result goes through `placedIn` by address (`area-match.ts`). Only Wikidata and OSM points may use `insideBoundary`.
- **Duplicates.** Wikidata and Google duplicates are matched by normalised name (`areaKey`, `area-match.ts:32`), with Google winning. Google coordinates are never matched against Wikidata coordinates.
- **Ratings.** Ratings only choose and order results within the 24-hour window. A gem status derived from ratings is never stored.
- **Profile.** It stores only our own enum ids and a boolean, no Google content.

### 2.8 UI
- **Chips.** Each `THEMES` entry gets its type id. A send carries `primary` = all picked ids instead of only food (`AssistantChat.tsx:759`). The sentence in front of the message stays.
- **Pill** (generalises `AssistantChat.tsx:1112-1126`).
  - Text: "מועדף: טבע ופארקים, תצפיות ✕", or "רק: …" when strict.
  - In an empty chat it shows the remembered focus, fetched with `GET /api/assistant/focus`.
  - ✕ turns the focus off for this chat only and sends `primary: []`. Memory is not touched.
- **Gear (`AssistantSettings.tsx`).** New block "סוגי האטרקציות שלי":
  - 5 toggle chips;
  - the strict switch;
  - "לשכוח את הבחירה".
  - It uses `GET/PUT/DELETE /api/assistant/focus`, a new route next to `assistant/cancel`.
- **First save.** One server line: "אזכור את סוגי האטרקציות לפעם הבאה; אפשר לשנות בהעדפות."
- **Me → "מה שאני זוכר עליכם"** (`StandingFactsPanel.tsx`): one row listing the types, with a delete button.
- **Forget everything** adds `attraction_focus: []` to `PROFILE_LEARNED_RESET`. Strict is a setting, so it is kept, like `ui_language`.

## 3. Build phases
- **P0 – checks, no code.**
  1. The owner approves 3 Nearby calls (Binyamina, Haifa, Jerusalem), within the free tier, to see how many `scenic_spot`/`observation_deck` and park results Israel has. If viewpoints come back nearly empty, they lean on Wikidata "Viewpoint" (`notable.ts`, Q1348006).
  2. Confirm the 33-a-day metric in Cloud Console.
  3. The builder reads `node_modules/next/dist/docs` for route handlers (AGENTS.md).
- **P1 – red tests** (section 4).
- **P2 – pure module and tagging, no behaviour change.**
  - `focus.ts`: ids, mapping, `focusOf`, `minFocus`, `cleanFocus`, `focusFromPrimary`, `focusFromText`, `isGem`.
  - `state.ts`: `Candidate.focus`, `WalkParams.focus`.
  - `stored-state.ts`: the whitelist.
  - `tools.ts`: tag results in `find_nearby`, `search_place` and `find_theme_places`.
- **P3 – the server rule, per chat.**
  - `route.ts:304-322`: precedence. `themeFromPrimary` is replaced, so the food chip becomes preferred.
  - `tools.ts`:
    - `find_focus_places` with the cap of 3;
    - `needsFocusSearch`;
    - the `find_clean_walk` pool, floor, balance and strict mode;
    - `buildRefusal` and `sparesFor`;
    - the dark rule;
    - the viewpoint dwell.
  - `tool-schemas.ts`: `set_focus`, `find_focus_places`.
  - `schedule.ts`: `startFor`.
  - `turn.ts:186-188`: the server's shortfall and override lines.
  - `prompt.ts:35`: generalise to focus.
  - `theme.ts`: `themeFromText` now feeds a chat-only focus.
- **P4 – memory and UI.**
  - The migration.
  - `src/lib/preferences/attraction-focus.ts`: get/set, safe when the column is missing.
  - `route.ts`: read in the `Promise.all` at `:186`; replace the saved types on a chip send.
  - `api/assistant/focus/route.ts`.
  - `AssistantChat.tsx`: ids, pill, empty-chat pill.
  - `AssistantSettings.tsx`.
  - `api/forget-everything/route.ts`.
  - `StandingFactsPanel.tsx`.
- **P5.**
  - Strict shortfall chips (`offers.ts`, `offer-turn.ts`).
  - The low-fame Wikidata query for gems (`notable.ts`).
  - The project gate (`places-quota.ts`, `route.ts:326`).
  - Until P5, gems use only the Google-rating test.
- **Order:** P0 → P1 → P2 → P3+P4 shipped together (P3 alone would relax the food chip with no switch to restore it) → P5.

## 4. Red tests (fake model and mocked Google, in the style of `assistant-theme.test.ts`)
- **`focus.test.ts`**
  - The mapping: `dog_park` primary → none; `scenic_spot` → viewpoints; `museum` → must_see; a mall → none.
  - `minFocus` for K=2..6 = 2, 2, 3, 4, 4.
  - `cleanFocus` drops unknown and duplicate ids.
  - `focusFromPrimary([])` → off.
  - "היום רק טבע" → nature, strict, from words. "יש פארק קרוב?" → null. "בלי גנים" → null.
  - `isGem`: 4.6 with 80 reviews → yes; with 900 reviews → no; food → no; after `expireCandidates` → no.
- **`assistant-focus-memory.test.ts`**
  - A chip send replaces the saved types (it does not add to them).
  - A new chat with no chip starts from the profile.
  - `primary: []` turns this chat off; the profile is unchanged.
  - Typed "today only nature" leaves the profile unchanged.
  - Junk in the profile is cleaned.
  - A missing column gives no error and no focus.
  - Forget-everything resets the types and keeps strict.
- **`assistant-focus-search.test.ts`**
  - 5 types picked → at most 3 Google calls, each counted by the gate.
  - The outdoor call's `includedTypes` hold only the mapped Table A ids, and `dog_park` is in `excludedPrimaryTypes`.
  - Gems make 0 Google calls (Wikidata mock).
  - A type that already has 3 candidates is not searched again.
  - With `stayInArea`, `insideBoundary` is never called with Google coordinates.
- **`assistant-focus-walk.test.ts`**
  - Preferred, K=3, with 5 focus and 5 other places → at least 2 focus stops. K=5 → at least 4.
  - 2 types, K=3 → at least 1 stop of each.
  - Shortfall with 1 focus place → K stops plus a server line with the counts.
  - Strict → 1 stop, `fewer_than_asked`, no other kind, 2 chips (P5).
  - Nature_parks plus excluded "park" → no park stop.
  - A said-no place never enters the pool.
  - A hand-picked preferred set with 1 of 3 focus stops is refused; the `find_clean_walk` set is accepted.
  - Strict plus "וגם בית קפה" → the cafe is allowed, the chat becomes preferred, and the profile's strict flag is unchanged.
  - The food chip alone no longer refuses a non-food stop: update the existing theme tests.
  - The two-meals rule and the rating floor apply only with food.
  - A museum known to be closed on arrival is left out (start assumed "now").
  - A nature walk ending after sunset gets the `recommendation`.
- **UI** (update `assistant-chat-primary.test.tsx`)
  - The nature chip sends `primary: ["nature_parks"]`.
  - The pill reads "מועדף: …".
  - An empty chat shows the remembered pill from GET.
  - The gear switch sends a PUT.
  - The pill ✕ sends `[]` and no PUT.
- **`stored-state`:** `asState` keeps a valid focus and `Candidate.focus`, and drops junk.

## 5. Phone checks (Samsung Internet, signed in; Binyamina and one city)
1. New chat, tap "טבע ופארקים", type "טיול של שעה" → at least 2 of 3 stops are nature or parks, and the pill shows.
2. Another new chat with no chip → the pill is already there, and the walk leans to nature.
3. Gear switch on, in a town with only one park → a 1-stop walk, the server's line and 2 chips, and no other kind of place.
4. Switch on, type "וגם בית קפה" → a cafe is included and the line is said once. In the next chat, the switch still holds.
5. "בלי גנים" with Nature & Parks → no garden or park stop.
6. Pill ✕ → this chat ignores the types. A new chat → the pill is back.
7. "לשכוח את הבחירה" in the gear menu, and "forget everything" → no pill.
8. Tap all 5 chips → at most 3 Nearby calls in Cloud Console.
9. Nature after sunset → an earlier start is proposed. Food only → as today.
10. RTL pill and gear block at phone width: no overflow, and the switch can be tapped.

## 6. Risks
- **Food walks change.** Walkers who expect food only may now see 1 non-food stop in 3. The switch or the word "רק" restores the old behaviour.
- **Sparse Google types in Israel.** `scenic_spot` and `hiking_area` may be thin, so viewpoints and nature may come back short. P0 checks this, with Wikidata as the free supplement.
- **Quota.** About 11 multi-type requests a day for the whole app. If the quota is counted per SKU, outdoor calls without rating and hours fields would be the Pro SKU, with 5,000 free a month. Confirm before relying on it.
- **Text parser false positives.** Place names like "גן העיר" or "נוף ים" could be misread. The parser needs a walk word, and what it reads applies to that chat only, never to memory.
- **The model routing around the floor through `must_ids`.** The server floor in `find_clean_walk` and in `buildRefusal` closes this.
- **Wikidata.** It can be slow or rate-limited (20 s timeout). Gems are then skipped with one line, and results are cached for a day.
- **Migration not applied.** The feature stays off silently. This needs an owner step in Supabase.
- **Privacy.** Only enum ids and a boolean are stored, and forget-everything clears them.
- **Other.** No tool output asked to run an upgrade.

## 7. Owner decisions (my recommendation first)
1. **Where the memory lives:** in your account, the same on every device; or only in this browser, like the other gear settings.
2. **A new pick:** replaces the saved types; or adds to them.
3. **Typed requests ("היום רק טבע"):** apply to this chat only and are never saved; or are saved like a chip.
4. **Saving without "remember my preferences" consent:** yes. It is a choice you made with a tap, shown once ("אזכור…"), and cleared by "forget everything". The alternative is to save only with consent.
5. **How strong "preferred" is:** at least 2 of every 3 stops; or every stop when enough places exist (then "preferred" and "only" differ only when there are too few places).
6. **The "only" switch:** one switch for all types; or one per type.
7. **Food chip and typed "אוכל ושווקים" without "רק":** preferred, like every other type; or keep food strict as today.
8. **Hidden gems:** use our test (places documented in Wikidata but little known, or well-rated places with few reviews), and "only" applies to it; or gems are always soft and the switch ignores them.
9. **Type details:** beaches count as Viewpoints & Scenery, and a nature or viewpoint walk that ends after dark gets an earlier-start suggestion. The alternatives: no beaches, and treat dark like food (a note only).
10. **Google:** at most 3 calls per request plus an app-wide gate of 33 a day; or no app-wide gate (then Google refuses calls on busy days with errors).
