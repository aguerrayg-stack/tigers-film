-- Step 2: made baskets found automatically from the scoreboard in the film.

-- New engine job: read the scoreboard, add made-basket events, cut their clips.
alter table public.engine_jobs drop constraint if exists engine_jobs_kind_check;
alter table public.engine_jobs add constraint engine_jobs_kind_check
  check (kind in ('ingest', 'cut_clips', 'preview', 'find_makes'));

-- Extra facts about an event, e.g. the score after it and who the coach said scored.
alter table public.events add column if not exists extra jsonb;

-- Where the scoreboard sits in this game's film, if it isn't the usual spot.
alter table public.games add column if not exists scoreboard jsonb;
