-- Shot locations: every field goal attempt (made or missed) with the spot it was taken from.
-- First source: the Tiger Tally app's history export, where the manager taps the court for each
-- shot. Later: the engine or Hudl. Coordinates are court FEET from the rim center (see
-- web/src/lib/shots.ts): x -25..25, y -5.25 (baseline)..41.75 (half court).

create table if not exists public.shots (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  side text not null check (side in ('us', 'opp')),
  jersey text,                      -- null = credited to the team only
  player_name text,
  made boolean not null,
  points int not null check (points in (2, 3)),
  x numeric not null,
  y numeric not null,
  zone text check (zone in ('rim', 'paint', 'midrange', 'corner3', 'wing3', 'top3')),
  period int,
  clock_s numeric,                  -- seconds left in the period when known
  source text not null default 'tally' check (source in ('tally', 'hudl', 'auto', 'coach')),
  source_id text,                   -- id in the source file, so a re-import replaces, not duplicates
  extra jsonb,
  created_at timestamptz not null default now()
);
create index if not exists shots_game on public.shots (game_id, side, jersey);
create unique index if not exists shots_source on public.shots (game_id, source, source_id);

alter table public.shots enable row level security;
drop policy if exists shots_read on public.shots;
drop policy if exists shots_write on public.shots;
create policy shots_read on public.shots for select using (is_member(game_team(game_id)));
create policy shots_write on public.shots for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));
grant select, insert, update, delete on public.shots to authenticated, service_role;
