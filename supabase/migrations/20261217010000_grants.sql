-- New Supabase projects no longer grant table access to the API roles by default.
-- Signed-in users get table access here; the row level security rules in the first
-- migration still decide which rows each person can see or change.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

-- Clicking "Create team" before these grants made a new team each time without showing it.
-- Keep each coach's first team and remove later ones that have nothing in them.
delete from public.teams t
using public.team_members m
where m.team_id = t.id
  and not exists (select 1 from public.games g where g.team_id = t.id)
  and not exists (select 1 from public.players p where p.team_id = t.id)
  and exists (
    select 1 from public.team_members m2 join public.teams t2 on t2.id = m2.team_id
    where m2.user_id = m.user_id and t2.created_at < t.created_at
  );
