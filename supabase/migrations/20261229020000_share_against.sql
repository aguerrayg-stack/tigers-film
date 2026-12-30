-- A scouting link also plays the baskets the other team made, in scouting film only. In a game we played those are our own players' baskets, so they stay private.
create or replace function public.shared_against(link public.share_links) returns setof public.events
language sql stable security definer set search_path = public as $$
  select e.* from events e join games g on g.id = e.game_id
  where g.team_id = link.team_id and g.season = link.season and lower(trim(g.opponent)) = lower(trim(link.opponent)) and g.kind = 'scouting'
    and e.side = 'us' and e.type in ('made_fg', 'ft_made') and e.confirmed_at is not null
    and coalesce(e.extra->>'rejected', 'false') <> 'true'
$$;
revoke all on function public.shared_against(public.share_links) from public, anon, authenticated;

-- What a link may read about one clip.
create or replace function public.shared_clip(e public.events) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', e.id, 'game_id', e.game_id, 'type', e.type, 'points', e.points, 'period', e.period, 'side', e.side, 'jersey_read', e.jersey_read,
    't_start_s', e.t_start_s, 't_event_s', e.t_event_s, 't_end_s', e.t_end_s, 'confirmed_at', e.confirmed_at,
    'clip_path', e.clip_path, 'clip_status', e.clip_status,
    'extra', jsonb_strip_nulls(jsonb_build_object('scorer_label', e.extra->>'scorer_label', 'play', e.extra->>'play', 'assist', e.extra->'assist')),
    'tags', (select coalesce(jsonb_agg(jsonb_build_object('event_id', x.event_id, 'tag', x.tag, 'value', x.value, 'source', x.source)), '[]') from event_tags x where x.event_id = e.id),
    'games', (select jsonb_build_object('opponent', g.opponent, 'other_team', g.other_team, 'game_date', g.game_date, 'season', g.season, 'kind', g.kind) from games g where g.id = e.game_id))
$$;
revoke all on function public.shared_clip(public.events) from public, anon, authenticated;

create or replace function public.shared_scout(link_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'team_id', l.team_id, 'us', coalesce(t.short_name, t.name), 'opponent', l.opponent, 'season', l.season,
    'roster', (select coalesce(jsonb_agg(jsonb_build_object('jersey_number', p.jersey_number, 'name', p.name, 'opponent_name', p.opponent_name)), '[]')
      from players p where p.team_id = l.team_id and p.season = l.season and p.is_opponent and lower(trim(p.opponent_name)) = lower(trim(l.opponent))),
    'clips', (select coalesce(jsonb_agg(shared_clip(e)), '[]') from shared_events(l) e),
    'against', (select coalesce(jsonb_agg(shared_clip(e)), '[]') from shared_against(l) e))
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
          or exists (select 1 from shared_against(l) e where e.clip_path = path)
        when 'tally' then starts_with(path, l.team_id || '/scouting/' || trim(both '-' from regexp_replace(lower(trim(l.opponent)), '[^a-z0-9]+', '-', 'g')) || '/players-')
        else false end)
$$;
revoke all on function public.shared_file(text, text) from public;
grant execute on function public.shared_file(text, text) to anon;
