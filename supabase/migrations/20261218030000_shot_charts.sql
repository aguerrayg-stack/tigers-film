-- Shot charts (roadmap phase 2).
-- Nothing here is required for the shot chart pages to work: today they read the Tally's
-- rim / mid / 3 numbers (player_game_stats, zone columns kept in extra) and the confirmed
-- made baskets in events. This migration documents where shot spots go and makes them
-- quick to read, so the coach's taps now and the engine's detections later land in the
-- same place.

comment on column public.events.shot_x is
  'Shot spot, feet from the rim center across the court: -25 (left sideline, facing the basket) to +25. NULL until placed.';
comment on column public.events.shot_y is
  'Shot spot, feet from the rim center toward half court: -5.25 (baseline) to 41.75 (half-court line). Always the half the shooter attacked.';
comment on column public.events.zone is
  'rim | paint | midrange | corner3 | wing3 | top3, worked out from shot_x/shot_y (web/src/lib/shots.ts zoneOf). Who placed it is in extra.shot_spot_by (coach | auto).';

alter table public.events drop constraint if exists events_zone_check;
alter table public.events add constraint events_zone_check
  check (zone is null or zone in ('rim', 'paint', 'midrange', 'corner3', 'wing3', 'top3')) not valid;

-- Season charts read every placed shot for a team's games.
create index if not exists events_shots on public.events (game_id) where shot_x is not null;
