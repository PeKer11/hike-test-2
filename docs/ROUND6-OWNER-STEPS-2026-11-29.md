# Round 6 owner steps (2026-11-29)

Nothing here was run by the builder: no SQL was applied, no env var set, nothing deployed.

## 1. R6-4 memory: create `walked_places` (before testing memory on the preview)

1. Find which database the preview uses: Vercel → Project → Settings → Environment Variables → `NEXT_PUBLIC_SUPABASE_URL`, compare Preview with Production. If they are the same project, this step changes production's database too (the table is new and empty, so nothing existing changes).
2. Supabase → that project → SQL editor → paste the whole file `supabase/migrations/20261130100000_walked_places.sql` → Run.
3. Check: `select to_regclass('public.walked_places');` must return `walked_places`.
4. Check RLS is on: `select relrowsecurity from pg_class where relname = 'walked_places';` must return `true`.

Until this is done the app keeps working: reads return nothing, and "remember this place" answers "not saved".

## 2. E4 community layer, preview only

On the preview database run:

```sql
select to_regclass('public.community_optin'), to_regclass('public.place_recommendations'), to_regclass('public.excluded_poi_keys'),
       to_regprocedure('public.recommended_places_in_bbox(double precision,double precision,double precision,double precision)');
```

- All four non-null: Vercel → Settings → Environment Variables → add `NEXT_PUBLIC_SOCIAL=1` for **Preview only**.
- Any null: paste, in filename order, `20261012110000_social_aggregates`, `20261023100000_place_recommendations`, `20261023110000_social_hardening`, `20261023120000_recommendation_map`, `20261023130000_no_google_content_on_map`, `20261023140000_single_walker_reviews`, then run the check again.
- Keep it off in Production until the single-walker review privacy text is reviewed.

## 3. Notable places layer, preview

Vercel → Settings → Environment Variables → `NEXT_PUBLIC_MAP_NOTABLE=1` for Preview, then redeploy the preview (both flags are read at build time).

## 4. Google cost guard

Google Cloud Console → APIs & Services → Places API (New) → Quotas: cap "SearchNearby requests per day" for the browser key (suggested 1,000/day) and per minute per user. Check the key's HTTP-referrer restriction lists only the preview and production domains. The app's own caps (15 searches per session, 40 per day per device) are a courtesy, not a guard.
