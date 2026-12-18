-- Every play the Tiger Tally app logged (makes, misses, free throws, rebounds, turnovers ...),
-- in the order the manager tapped them. The tap order is what lets the app say who scored each
-- basket the engine finds on the scoreboard, even when the Tally game clock was started late.

create table if not exists public.tally_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  source_id text not null,          -- event id in the Tally export
  seq int not null,                 -- position in the game's event list
  tapped_at timestamptz,            -- when the manager tapped it (phone clock)
  side text check (side in ('us', 'opp')),
  jersey text,
  player_name text,
  type text not null,               -- rimMake, midMiss, threeMake, ftMake, ftMiss, oreb, dreb, to, stl, ast, blk ...
  period int,
  clock_s numeric,                  -- Tally game clock, seconds left (may be off if started late)
  x numeric,                        -- shot spot in court feet from the rim center, when tapped
  y numeric,
  extra jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists tally_events_source on public.tally_events (game_id, source_id);
create index if not exists tally_events_game on public.tally_events (game_id, seq);

alter table public.tally_events enable row level security;
drop policy if exists tally_events_read on public.tally_events;
drop policy if exists tally_events_write on public.tally_events;
create policy tally_events_read on public.tally_events for select using (is_member(game_team(game_id)));
create policy tally_events_write on public.tally_events for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));
grant select, insert, update, delete on public.tally_events to authenticated, service_role;
