-- The personal route scorer (ALIGNER-PLAN-v2 §16.5). NOT applied: Ariel pastes this into the Supabase SQL editor
-- himself. Safe to paste twice.
--
-- route_taste_weights: each walker's personal offset from the global ranker weights (a mean and a spread per weight).
-- Numbers only: no names, coordinates, Google values or walker text. Written by the server (service role) only, and
-- only for walkers with learning_consent = 'granted'. A walker can read and delete their own row. Removed with the
-- account (cascade), by "Forget everything" and when learning consent is revoked.

create table if not exists public.route_taste_weights (
  user_id uuid primary key references auth.users (id) on delete cascade,
  model_version text not null,
  mean real[] not null,
  var real[] not null,
  n int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.route_taste_weights enable row level security;
revoke all on table public.route_taste_weights from public, anon, authenticated;
grant select, delete on table public.route_taste_weights to authenticated;

drop policy if exists route_taste_weights_select_own on public.route_taste_weights;
create policy route_taste_weights_select_own on public.route_taste_weights
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists route_taste_weights_delete_own on public.route_taste_weights;
create policy route_taste_weights_delete_own on public.route_taste_weights
  for delete to authenticated using (auth.uid() = user_id);

-- What the ranker picked in shadow, the scores it gave, the chance the shown walk had, and what the walker did.
alter table public.route_choice_events add column if not exists ranker_pick text;
alter table public.route_choice_events add column if not exists ranker_scores jsonb;
alter table public.route_choice_events add column if not exists propensity real;
alter table public.route_choice_events add column if not exists outcome text;
