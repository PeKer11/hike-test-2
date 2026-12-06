-- Best-of-N route choice, one row per compared build (ALIGNER-PLAN-v2 §15 step 4).
-- NOT applied: Ariel pastes this into the Supabase SQL editor himself. Safe to paste twice.
--
-- Written by the server (service role) only, and only for walkers with learning_consent = 'granted'.
-- No place names, coordinates, origin, walker text or judge prose: kinds, minutes, km, rule ids and hashed place ids.
-- Removed with the account (cascade) and by "Forget everything".

create table if not exists public.route_choice_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  rules_version text,
  shadow boolean not null,
  candidates jsonb not null,
  generated jsonb,
  dropped jsonb,
  perm text,
  judge_model text,
  judge_winner text,
  judge_confidence real,
  judge_violations jsonb,
  hand_pick text,
  shown text,
  cost_micros integer,
  ms jsonb
);
create index if not exists route_choice_events_user_idx on public.route_choice_events (user_id, created_at);
alter table public.route_choice_events enable row level security;
revoke all on table public.route_choice_events from public, anon, authenticated;
