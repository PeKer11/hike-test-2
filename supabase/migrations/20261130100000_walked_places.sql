-- R6-4: places the walker said they already walked, written only on the walker's own tap (POST /api/memory).
-- Google rows keep the place id only (exempt from Google's caching ban): no name, no coordinates.
-- No update policy on purpose: delete and add again.
create table if not exists public.walked_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('google','osm','area')),
  -- google: place id only; osm: "lat,lng" at 4 dp; area: normalized town/street name
  place_ref text not null check (char_length(place_ref) between 1 and 300),
  label text check (char_length(label) between 1 and 120),   -- null for google (no Google names stored); the walker's own words otherwise
  walked_on date,
  origin text not null check (origin in ('chat','walk_end','settings')),
  created_at timestamptz not null default now(),
  unique (user_id, source, place_ref)
);

-- Google's terms: a Google place is its id alone, never its name. Separate from the create, which skips an existing table.
alter table public.walked_places drop constraint if exists walked_places_google_no_label;
alter table public.walked_places add constraint walked_places_google_no_label check (source <> 'google' or label is null);

create index if not exists walked_places_user_created on public.walked_places (user_id, created_at desc);

alter table public.walked_places enable row level security;
revoke all on table public.walked_places from anon, public;
grant select, insert, delete on table public.walked_places to authenticated;

drop policy if exists "own select" on public.walked_places;
create policy "own select" on public.walked_places for select to authenticated using (auth.uid() = user_id);
drop policy if exists "own insert" on public.walked_places;
create policy "own insert" on public.walked_places for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "own delete" on public.walked_places;
create policy "own delete" on public.walked_places for delete to authenticated using (auth.uid() = user_id);
