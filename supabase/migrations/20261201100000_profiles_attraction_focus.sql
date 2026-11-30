-- The walker's remembered attraction types and the "only my types" switch.
-- The own-row policies already on profiles cover these columns.
alter table public.profiles
  add column if not exists attraction_focus text[] not null default '{}'
    check (attraction_focus <@ array['must_see','food_markets','viewpoints','nature_parks','hidden_gems']::text[]),
  add column if not exists attraction_focus_strict boolean not null default false;
