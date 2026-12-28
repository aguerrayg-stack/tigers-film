-- New engine job: find missed shots in the film. The misses are events of type missed_fg and ft_missed.
alter table public.engine_jobs drop constraint if exists engine_jobs_kind_check;
alter table public.engine_jobs add constraint engine_jobs_kind_check
  check (kind in ('ingest', 'cut_clips', 'preview', 'find_makes', 'read_scorers', 'find_misses'));
