-- Scouting film: a game between two other teams. games.opponent is the team being scouted
-- (side 'opp' everywhere), other_team is who they played (side 'us'). location and the two
-- scores are written from other_team's point of view, like any other game's "us".
-- Play types need no table change: the coach's taps go in event_tags (value 'yes' or 'no',
-- where 'no' hides one the Tiger Tally suggested), and the Tally's own are worked out on the page.
alter table public.games add column if not exists other_team text;
