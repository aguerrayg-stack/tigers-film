-- Scouting reports sit in the tally bucket at <team_id>/scouting/<opponent>/. The coaches' version is for coaches only;
-- everyone on the team can read the players' page.
drop policy if exists scout_reports_coaches_only on storage.objects;
create policy scout_reports_coaches_only on storage.objects as restrictive for select
  using (case when bucket_id = 'tally' and (storage.foldername(name))[2] = 'scouting' and storage.filename(name) like 'coaches-%'
         then is_coach(((storage.foldername(name))[1])::uuid) else true end);
