-- Links that open one scouted team's playlist without signing in. A link shows that team's named baskets and the
-- players' page of the report, nothing else. The app sends the link's secret as a request header to read the files.
create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  opponent text not null,
  season text not null,
  token text not null unique check (length(token) >= 32),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.share_links enable row level security;
drop policy if exists share_links_coach on public.share_links;
create policy share_links_coach on public.share_links for all using (is_coach(team_id)) with check (is_coach(team_id));
grant select, insert, update, delete on public.share_links to authenticated, service_role;
revoke all on public.share_links from anon;

-- The baskets a link shows: the scouted team's, from every game with film of them that season, once a scorer is named.
create or replace function public.shared_events(link public.share_links) returns setof public.events
language sql stable security definer set search_path = public as $$
  select e.* from events e join games g on g.id = e.game_id
  where g.team_id = link.team_id and g.season = link.season and lower(trim(g.opponent)) = lower(trim(link.opponent))
    and e.side = 'opp' and e.type in ('made_fg', 'ft_made') and e.confirmed_at is not null and e.jersey_read is not null
    and coalesce(e.extra->>'rejected', 'false') <> 'true'
$$;
revoke all on function public.shared_events(public.share_links) from public, anon, authenticated;

create or replace function public.shared_scout(link_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'team_id', l.team_id, 'us', coalesce(t.short_name, t.name), 'opponent', l.opponent, 'season', l.season,
    'roster', (select coalesce(jsonb_agg(jsonb_build_object('jersey_number', p.jersey_number, 'name', p.name, 'opponent_name', p.opponent_name)), '[]')
      from players p where p.team_id = l.team_id and p.season = l.season and p.is_opponent and lower(trim(p.opponent_name)) = lower(trim(l.opponent))),
    'clips', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'game_id', e.game_id, 'type', e.type, 'points', e.points, 'period', e.period, 'side', e.side, 'jersey_read', e.jersey_read,
        't_start_s', e.t_start_s, 't_event_s', e.t_event_s, 't_end_s', e.t_end_s, 'confirmed_at', e.confirmed_at,
        'clip_path', e.clip_path, 'clip_status', e.clip_status,
        'extra', jsonb_strip_nulls(jsonb_build_object('scorer_label', e.extra->>'scorer_label', 'play', e.extra->>'play')),
        'tags', (select coalesce(jsonb_agg(jsonb_build_object('event_id', x.event_id, 'tag', x.tag, 'value', x.value, 'source', x.source)), '[]') from event_tags x where x.event_id = e.id),
        'games', jsonb_build_object('opponent', g.opponent, 'other_team', g.other_team, 'game_date', g.game_date, 'season', g.season, 'kind', g.kind)
      )), '[]') from shared_events(l) e join games g on g.id = e.game_id))
  from share_links l join teams t on t.id = l.team_id
  where l.token = link_token and l.revoked_at is null
$$;
revoke all on function public.shared_scout(text) from public;
grant execute on function public.shared_scout(text) to anon, authenticated;

-- May the link in this request open this file?
create or replace function public.shared_file(bucket text, path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from share_links l
    where l.revoked_at is null
      and l.token = nullif(current_setting('request.headers', true), '')::json->>'x-share-token'
      and case bucket
        when 'clips' then exists (select 1 from shared_events(l) e where e.clip_path = path)
        when 'tally' then starts_with(path, l.team_id || '/scouting/' || trim(both '-' from regexp_replace(lower(trim(l.opponent)), '[^a-z0-9]+', '-', 'g')) || '/players-')
        else false end)
$$;
revoke all on function public.shared_file(text, text) from public;
grant execute on function public.shared_file(text, text) to anon;
drop policy if exists shared_files_read on storage.objects;
create policy shared_files_read on storage.objects for select to anon using (shared_file(bucket_id, name));
