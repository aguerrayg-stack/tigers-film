-- A scouting link shows who passed for each basket, so the player cards on it can count assists. Everything else is as it was.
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
        'extra', jsonb_strip_nulls(jsonb_build_object('scorer_label', e.extra->>'scorer_label', 'play', e.extra->>'play', 'assist', e.extra->'assist')),
        'tags', (select coalesce(jsonb_agg(jsonb_build_object('event_id', x.event_id, 'tag', x.tag, 'value', x.value, 'source', x.source)), '[]') from event_tags x where x.event_id = e.id),
        'games', jsonb_build_object('opponent', g.opponent, 'other_team', g.other_team, 'game_date', g.game_date, 'season', g.season, 'kind', g.kind)
      )), '[]') from shared_events(l) e join games g on g.id = e.game_id))
  from share_links l join teams t on t.id = l.team_id
  where l.token = link_token and l.revoked_at is null
$$;
revoke all on function public.shared_scout(text) from public;
grant execute on function public.shared_scout(text) to anon, authenticated;
