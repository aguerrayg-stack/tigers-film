-- A scouting link also reads the scoreboard's score at each basket, for the scoring progression, and where the coach trimmed the clip.
-- The score only comes with scouting film: a game we played shows the other team's clips and nothing of ours.
create or replace function public.shared_clip(e public.events) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', e.id, 'game_id', e.game_id, 'type', e.type, 'points', e.points, 'period', e.period, 'side', e.side, 'jersey_read', e.jersey_read,
    't_start_s', e.t_start_s, 't_event_s', e.t_event_s, 't_end_s', e.t_end_s, 'confirmed_at', e.confirmed_at,
    'clip_path', e.clip_path, 'clip_status', e.clip_status,
    'extra', jsonb_strip_nulls(jsonb_build_object('scorer_label', e.extra->>'scorer_label', 'play', e.extra->>'play', 'assist', e.extra->'assist', 'trim', e.extra->'trim',
      'score_us', case when g.kind = 'scouting' then e.extra->'score_us' end, 'score_opp', case when g.kind = 'scouting' then e.extra->'score_opp' end)),
    'tags', (select coalesce(jsonb_agg(jsonb_build_object('event_id', x.event_id, 'tag', x.tag, 'value', x.value, 'source', x.source)), '[]') from event_tags x where x.event_id = e.id),
    'games', jsonb_build_object('opponent', g.opponent, 'other_team', g.other_team, 'game_date', g.game_date, 'season', g.season, 'kind', g.kind))
  from games g where g.id = e.game_id
$$;
revoke all on function public.shared_clip(public.events) from public, anon, authenticated;
