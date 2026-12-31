-- Saves a game's Tiger Tally shot spots and play log together. A function is one transaction: if any
-- row is refused, everything is put back, so a failed import never leaves a game with its old plays gone.
-- It runs as the person importing, so the coach-only rules on both tables still decide who can.
create or replace function public.save_tally_game(p_game uuid, p_shots jsonb, p_plays jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare n_shots int; n_plays int;
begin
  if not is_coach(game_team(p_game)) then
    raise exception 'Only a coach can import a Tally file.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_plays) is distinct from 'array' or jsonb_typeof(p_shots) is distinct from 'array' or jsonb_array_length(p_plays) = 0 then
    raise exception 'That Tally game has no plays in it, so nothing was changed.';
  end if;
  delete from shots where game_id = p_game and source = 'tally';
  insert into shots (game_id, source, source_id, side, jersey, player_name, made, points, x, y, zone, period, clock_s)
    select p_game, 'tally', s.source_id, s.side, s.jersey, s.player_name, s.made, s.points, s.x, s.y, s.zone, s.period, s.clock_s
    from jsonb_to_recordset(p_shots) as s(source_id text, side text, jersey text, player_name text, made boolean, points int,
      x numeric, y numeric, zone text, period int, clock_s numeric);
  get diagnostics n_shots = row_count;
  delete from tally_events where game_id = p_game;
  insert into tally_events (game_id, source_id, seq, tapped_at, side, jersey, player_name, type, period, clock_s, x, y, extra)
    select p_game, e.source_id, e.seq, e.tapped_at, e.side, e.jersey, e.player_name, e.type, e.period, e.clock_s, e.x, e.y, nullif(e.extra, 'null'::jsonb)
    from jsonb_to_recordset(p_plays) as e(source_id text, seq int, tapped_at timestamptz, side text, jersey text, player_name text,
      type text, period int, clock_s numeric, x numeric, y numeric, extra jsonb);
  get diagnostics n_plays = row_count;
  return jsonb_build_object('shots', n_shots, 'plays', n_plays);
end $$;
revoke all on function public.save_tally_game(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_tally_game(uuid, jsonb, jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
