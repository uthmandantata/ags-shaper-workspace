-- =====================================================================
-- 006d_meetings.sql: part 4 of 11 of 006_seed_demo.sql
-- Meetings (ids 301-399), decisions (401-499), tasks (1001-1099)
--
-- Run the parts in order, one at a time, in the SQL editor, after 001-005.
-- Each part is all-or-nothing: if it fails, nothing from it is saved, so
-- you can run the same part again once the problem is fixed. Don't run a
-- part again after it has worked (its rows already exist). To start over,
-- run supabase/remove_demo_data.sql.
-- Generated from 006_seed_demo.sql by supabase/tests/build_seed_parts.mjs.
-- Don't edit by hand.
-- =====================================================================

create or replace function pg_temp.demo(n integer)
returns uuid
language sql immutable
as $$ select ('00000000-de00-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- ---------------------------------------------------------------------
-- Meetings (ids 301-399), decisions (401-499), tasks (1001-1099)
-- design/Meetings.dc.html
-- ---------------------------------------------------------------------
insert into public.meetings (id, title, kind, held_on, venue, city, notes_by, members_total, quorum_met, created_by) values
  (pg_temp.demo(301), 'November General Meeting', 'general',    '2026-11-29', '[Venue]', 'Abuja', pg_temp.demo(5), 35, true, pg_temp.demo(5)),
  (pg_temp.demo(302), 'Committee leads sync',     'leads_sync', '2026-11-15', null, 'Abuja', pg_temp.demo(5), null, null, pg_temp.demo(5)),
  (pg_temp.demo(303), 'October General Meeting',  'general',    '2026-11-01', null, 'Abuja', pg_temp.demo(5), null, null, pg_temp.demo(5)),
  (pg_temp.demo(304), 'Blood Drive debrief',      'debrief',    '2026-10-18', null, 'Abuja', pg_temp.demo(5), null, null, pg_temp.demo(5)),
  (pg_temp.demo(305), 'Committee leads sync',     'leads_sync', '2026-10-04', null, 'Abuja', pg_temp.demo(5), null, null, pg_temp.demo(5));

insert into public.meeting_agenda_items (id, meeting_id, title, sort_order) values
  (pg_temp.demo(1401), pg_temp.demo(301), 'Project updates, 2 minutes each', 1),
  (pg_temp.demo(1402), pg_temp.demo(301), 'Annual Retreat 2026 plan',        2),
  (pg_temp.demo(1403), pg_temp.demo(301), '2027 recruitment timeline',       3),
  (pg_temp.demo(1404), pg_temp.demo(301), 'Website relaunch',                4),
  (pg_temp.demo(1405), pg_temp.demo(301), 'Any other business',              5);

insert into public.meeting_decisions (id, number, meeting_id, decided_on, body) values
  (pg_temp.demo(412), 12, null,               '2026-10-01', 'All hub accounts move to hub-owned logins.'),
  (pg_temp.demo(413), 13, pg_temp.demo(304), '2026-10-18', 'Blood Drive becomes a yearly event with the National Hospital.'),
  (pg_temp.demo(414), 14, pg_temp.demo(301), '2026-11-29', 'Applications open 1 December and close 31 January.'),
  (pg_temp.demo(415), 15, pg_temp.demo(301), '2026-11-29', 'Retreat moves to a one-day format to stay within budget.'),
  (pg_temp.demo(416), 16, pg_temp.demo(301), '2026-11-29', 'Every project posts one update a week in the workspace.');
select setval(pg_get_serial_sequence('public.meeting_decisions', 'number'),
              greatest((select max(number) from public.meeting_decisions), 1));

insert into public.tasks (id, title, assignee_id, due_on, status, meeting_id, project_id, committee_id, created_by) values
  -- Action items from the November General Meeting
  (pg_temp.demo(1001), 'Share retreat budget draft',            pg_temp.demo(7), '2026-12-06', 'open', pg_temp.demo(301), null, null, pg_temp.demo(5)),
  (pg_temp.demo(1002), 'Send content requests for website',     pg_temp.demo(2), '2026-12-06', 'open', pg_temp.demo(301), null, null, pg_temp.demo(5)),
  (pg_temp.demo(1003), 'Confirm Safe Spaces report outline',    pg_temp.demo(6), '2026-12-13', 'open', pg_temp.demo(301), null, null, pg_temp.demo(5)),
  (pg_temp.demo(1004), 'Book venue for Annual Retreat',         pg_temp.demo(1), '2026-12-13', 'open', pg_temp.demo(301), null, null, pg_temp.demo(5)),
  (pg_temp.demo(1005), 'Post Recycle for Education update',     pg_temp.demo(9), '2026-12-02', 'done', pg_temp.demo(301), null, null, pg_temp.demo(5)),
  -- Open tasks on Each One, Read One
  (pg_temp.demo(1006), 'Recruit 6 Saturday volunteers',         pg_temp.demo(6), null, 'open', null, pg_temp.demo(104), null, pg_temp.demo(1)),
  (pg_temp.demo(1007), 'Print cohort 3 test sheets',            pg_temp.demo(8), null, 'open', null, pg_temp.demo(104), null, pg_temp.demo(1)),
  (pg_temp.demo(1008), 'Thank-you note to book donors',         pg_temp.demo(1), null, 'open', null, pg_temp.demo(104), null, pg_temp.demo(1)),
  (pg_temp.demo(1009), 'Upload term photos to drive',           pg_temp.demo(2), null, 'open', null, pg_temp.demo(104), null, pg_temp.demo(1)),
  -- Olamide Fatosin's tasks (design/MemberHome.dc.html)
  (pg_temp.demo(1010), 'Draft 3 posts for the Retreat',         pg_temp.demo(21), '2026-12-15', 'open', null, null,
   (select id from public.committees where slug = 'communications'), pg_temp.demo(10)),
  (pg_temp.demo(1011), 'Send photos from Shapers Connect to the drive', pg_temp.demo(21), '2026-12-18', 'open', null, null,
   (select id from public.committees where slug = 'communications'), pg_temp.demo(10)),
  (pg_temp.demo(1012), 'Write your website bio (public fields)', pg_temp.demo(21), '2026-12-20', 'open', null, null, null, pg_temp.demo(21));
