-- =====================================================================
-- remove_demo_data.sql: delete everything 006_seed_demo.sql added
-- Run from the SQL editor before the real member list goes in.
-- Every demo row has an id starting 00000000-de00-. Child rows (updates,
-- milestones, tasks, agenda items, contact history...) go with their parent.
-- =====================================================================
begin;

delete from public.access_log           where subject_id::text like '00000000-de00-%';
delete from public.website_resources    where id::text like '00000000-de00-%';
delete from public.partners             where id::text like '00000000-de00-%';
delete from public.knowledge_files      where id::text like '00000000-de00-%';
delete from public.tasks                where id::text like '00000000-de00-%';
delete from public.meeting_decisions    where id::text like '00000000-de00-%';
delete from public.meetings             where id::text like '00000000-de00-%';
delete from public.events               where id::text like '00000000-de00-%';
delete from public.impact_measures      where id::text like '00000000-de00-%';
delete from public.projects             where id::text like '00000000-de00-%';
delete from public.hub_accounts         where id::text like '00000000-de00-%';
delete from public.handover_notes       where id::text like '00000000-de00-%';
delete from public.recruitment_intakes  where id::text like '00000000-de00-%';
delete from public.profiles             where id::text like '00000000-de00-%';

update public.workspace_settings set handover_season_started_at = null where id;
select setval(pg_get_serial_sequence('public.meeting_decisions', 'number'),
              coalesce((select max(number) from public.meeting_decisions), 1),
              (select count(*) > 0 from public.meeting_decisions));

commit;
