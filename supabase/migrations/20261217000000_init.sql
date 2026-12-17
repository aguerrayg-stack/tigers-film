-- Tigers Film: core schema (build step 1)
-- Games, rosters, Tiger Tally imports, film from the Mac engine, clip events and playlists.
-- Event and tag tables follow highlight-clips/event-model.md so later phases fill them without a redesign.

create extension if not exists pgcrypto;

-- ---------- Teams and people ----------

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  home_color text,
  away_color text,
  created_at timestamptz not null default now()
);

create type public.member_role as enum ('coach', 'player');

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'coach',
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  season text not null,
  jersey_number text not null,
  name text not null,
  position text,
  is_opponent boolean not null default false,
  opponent_name text,
  created_at timestamptz not null default now()
);
create unique index players_unique_jersey
  on public.players (team_id, season, coalesce(opponent_name, ''), jersey_number);

-- ---------- Games and film ----------

create type public.film_status as enum (
  'none',          -- no film yet
  'waiting',       -- coach picked a file on the Mac, engine has not started
  'processing',    -- engine is working
  'ready',         -- clips (and preview, if enabled) are uploaded
  'error'
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  season text not null,
  game_date date not null,
  opponent text not null,
  location text check (location in ('home', 'away', 'neutral')),
  kind text not null default 'game' check (kind in ('game', 'scrimmage', 'scouting')),
  our_score int,
  opp_score int,
  notes text,
  -- film
  film_status public.film_status not null default 'none',
  film_source text check (film_source in ('mac', 'cloud', 'youtube')),
  film_file_id uuid,                 -- engine_files row when the film lives on the Mac
  film_storage_path text,            -- storage path when the full film is in the cloud
  film_url text,                     -- external link (YouTube, Hudl)
  preview_path text,                 -- HLS preview playlist in storage, if enabled
  film_duration_s numeric,
  film_message text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_team_date on public.games (team_id, game_date desc);

-- Files the Mac engine has seen in its inbox folder.
create table public.engine_files (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  host text not null,                 -- Mac name, so later a GPU server can coexist
  file_name text not null,
  local_path text not null,
  size_bytes bigint,
  duration_s numeric,
  width int,
  height int,
  fps numeric,
  thumb_path text,                    -- small jpg in storage
  seen_at timestamptz not null default now(),
  missing boolean not null default false,
  unique (host, local_path)
);
alter table public.games
  add constraint games_film_file_fk foreign key (film_file_id)
  references public.engine_files(id) on delete set null;

-- Work queue for the engine. One row per thing to do.
create table public.engine_jobs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  game_id uuid references public.games(id) on delete cascade,
  kind text not null check (kind in ('ingest', 'cut_clips', 'preview')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'error')),
  progress numeric not null default 0,
  message text,
  host text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index engine_jobs_queue on public.engine_jobs (status, created_at);

-- Engines report in so the app can say "your Mac is online".
create table public.engine_heartbeats (
  team_id uuid not null references public.teams(id) on delete cascade,
  host text not null,
  version text,
  seen_at timestamptz not null default now(),
  primary key (team_id, host)
);

-- ---------- Tiger Tally ----------

create table public.tally_imports (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  file_name text not null,
  storage_path text,
  kind text not null check (kind in ('box_csv', 'coach_cuts_json', 'other')),
  row_count int,
  column_map jsonb,
  raw jsonb,
  imported_by uuid references auth.users(id) default auth.uid(),
  imported_at timestamptz not null default now()
);

-- Box score lines. The Tally is the source of truth for stats.
create table public.player_game_stats (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  import_id uuid references public.tally_imports(id) on delete set null,
  side text not null check (side in ('us', 'opp')),
  player_id uuid references public.players(id) on delete set null,
  jersey_number text,
  name text,
  minutes numeric,
  pts int, fgm int, fga int, fg3m int, fg3a int, ftm int, fta int,
  oreb int, dreb int, reb int, ast int, stl int, blk int, tov int, pf int,
  plus_minus int,
  extra jsonb,
  is_team_total boolean not null default false
);
create index pgs_game on public.player_game_stats (game_id);

-- ---------- Plays, events, tags, overlays (event-model.md) ----------

create table public.possessions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  side text check (side in ('us', 'opp')),
  start_s numeric, end_s numeric,
  start_type text, end_type text, defense_type text
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  possession_id uuid references public.possessions(id) on delete set null,
  type text not null,                 -- made_fg, missed_fg, ft_made, turnover, ..., coach_cut
  title text,                         -- short label, e.g. "Corner closeout"
  note text,                          -- coaching note
  t_start_s numeric not null,
  t_event_s numeric,
  t_end_s numeric not null,
  period int,
  game_clock text,
  side text check (side in ('us', 'opp')),
  player_id uuid references public.players(id) on delete set null,
  jersey_read text,
  assist_player_id uuid references public.players(id) on delete set null,
  defender_player_id uuid references public.players(id) on delete set null,
  points int,
  shot_x numeric, shot_y numeric, zone text,
  source text not null default 'coach' check (source in ('auto', 'tally', 'coach')),
  confidence numeric,
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  clip_path text,                     -- cut clip in storage (filled by the engine)
  clip_status text not null default 'pending' check (clip_status in ('pending', 'cutting', 'ready', 'error', 'no_film')),
  created_at timestamptz not null default now(),
  check (t_end_s > t_start_s)
);
create index events_game on public.events (game_id, t_start_s);

create table public.event_tags (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  tag text not null,
  value text,
  source text not null default 'coach',
  confidence numeric
);

create table public.annotations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  type text not null,
  t_start_s numeric, t_end_s numeric,
  player_id uuid references public.players(id) on delete set null,
  shape text check (shape in ('ring', 'arrow', 'path', 'label', 'box', 'freeze')),
  points jsonb,
  text text,
  source text not null default 'coach'
);

-- ---------- Playlists ----------

create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null,
  description text,
  for_player_id uuid references public.players(id) on delete set null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  position int not null default 0,
  note text
);

-- ---------- updated_at ----------

create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger games_touch before update on public.games
  for each row execute function public.touch_updated_at();

-- ---------- Access rules ----------
-- Members of a team read its data; coaches change it. The Mac engine uses the
-- service role key, which bypasses these rules, and never ships to the browser.

create function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid())
$$;

create function public.is_coach(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members where team_id = t and user_id = auth.uid() and role = 'coach')
$$;

create function public.game_team(g uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select team_id from games where id = g
$$;

create function public.event_team(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select g.team_id from events ev join games g on g.id = ev.game_id where ev.id = e
$$;

-- First sign-in: a coach creates their team and becomes its coach.
create function public.create_team(team_name text, short text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into teams (name, short_name) values (team_name, short) returning id into t;
  insert into team_members (team_id, user_id, role) values (t, auth.uid(), 'coach');
  return t;
end $$;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.players enable row level security;
alter table public.games enable row level security;
alter table public.engine_files enable row level security;
alter table public.engine_jobs enable row level security;
alter table public.engine_heartbeats enable row level security;
alter table public.tally_imports enable row level security;
alter table public.player_game_stats enable row level security;
alter table public.possessions enable row level security;
alter table public.events enable row level security;
alter table public.event_tags enable row level security;
alter table public.annotations enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_items enable row level security;

create policy teams_read on public.teams for select using (is_member(id));
create policy teams_write on public.teams for update using (is_coach(id));

create policy members_read on public.team_members for select using (is_member(team_id));
create policy members_write on public.team_members for all using (is_coach(team_id)) with check (is_coach(team_id));

-- Tables keyed by team_id
create policy players_read on public.players for select using (is_member(team_id));
create policy players_write on public.players for all using (is_coach(team_id)) with check (is_coach(team_id));
create policy games_read on public.games for select using (is_member(team_id));
create policy games_write on public.games for all using (is_coach(team_id)) with check (is_coach(team_id));
create policy files_read on public.engine_files for select using (is_member(team_id));
create policy jobs_read on public.engine_jobs for select using (is_member(team_id));
create policy jobs_write on public.engine_jobs for insert with check (is_coach(team_id));
create policy beats_read on public.engine_heartbeats for select using (is_member(team_id));
create policy playlists_read on public.playlists for select using (is_member(team_id));
create policy playlists_write on public.playlists for all using (is_coach(team_id)) with check (is_coach(team_id));

-- Tables keyed by game_id
create policy tally_read on public.tally_imports for select using (is_member(game_team(game_id)));
create policy tally_write on public.tally_imports for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));
create policy stats_read on public.player_game_stats for select using (is_member(game_team(game_id)));
create policy stats_write on public.player_game_stats for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));
create policy poss_read on public.possessions for select using (is_member(game_team(game_id)));
create policy poss_write on public.possessions for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));
create policy events_read on public.events for select using (is_member(game_team(game_id)));
create policy events_write on public.events for all using (is_coach(game_team(game_id))) with check (is_coach(game_team(game_id)));

-- Tables keyed by event_id / playlist_id
create policy tags_read on public.event_tags for select using (is_member(event_team(event_id)));
create policy tags_write on public.event_tags for all using (is_coach(event_team(event_id))) with check (is_coach(event_team(event_id)));
create policy ann_read on public.annotations for select using (is_member(event_team(event_id)));
create policy ann_write on public.annotations for all using (is_coach(event_team(event_id))) with check (is_coach(event_team(event_id)));
create policy items_read on public.playlist_items for select
  using (exists (select 1 from playlists p where p.id = playlist_id and is_member(p.team_id)));
create policy items_write on public.playlist_items for all
  using (exists (select 1 from playlists p where p.id = playlist_id and is_coach(p.team_id)))
  with check (exists (select 1 from playlists p where p.id = playlist_id and is_coach(p.team_id)));

-- ---------- Storage ----------
-- Paths start with the team id: <team_id>/<game_id>/...
-- film:   full game film (only used when the film lives in the cloud)
-- clips:  cut clips and HLS previews (written by the engine)
-- tally:  original Tiger Tally files as uploaded
-- thumbs: small jpgs of files the engine found

insert into storage.buckets (id, name, public) values
  ('film', 'film', false), ('clips', 'clips', false), ('tally', 'tally', false), ('thumbs', 'thumbs', false)
on conflict (id) do nothing;

create policy storage_read on storage.objects for select
  using (bucket_id in ('film', 'clips', 'tally', 'thumbs')
         and is_member(((storage.foldername(name))[1])::uuid));
create policy storage_coach_insert on storage.objects for insert
  with check (bucket_id in ('film', 'tally')
              and is_coach(((storage.foldername(name))[1])::uuid));
create policy storage_coach_delete on storage.objects for delete
  using (bucket_id in ('film', 'tally')
         and is_coach(((storage.foldername(name))[1])::uuid));
