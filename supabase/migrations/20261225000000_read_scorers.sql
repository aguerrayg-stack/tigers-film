-- New engine job: read who scored off the jerseys in the film.
alter table public.engine_jobs drop constraint if exists engine_jobs_kind_check;
alter table public.engine_jobs add constraint engine_jobs_kind_check
  check (kind in ('ingest', 'cut_clips', 'preview', 'find_makes', 'read_scorers'));
