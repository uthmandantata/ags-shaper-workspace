-- =====================================================================
-- 006e_events.sql: part 5 of 11 of 006_seed_demo.sql
-- Events (ids 201-299), design/Events.dc.html and design/Main.dc.html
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
-- Events (ids 201-299), design/Events.dc.html and design/Main.dc.html
-- ---------------------------------------------------------------------
insert into public.events (id, title, starts_at, venue, city, is_online, audience, show_on_website, project_id, created_by) values
  (pg_temp.demo(201), 'Recycle drive',                                '2026-12-05 10:00+01', null, 'Abuja', false, 'members', false, pg_temp.demo(105), pg_temp.demo(9)),
  (pg_temp.demo(202), 'Committee leads sync',                         '2026-12-11 18:00+01', null, 'Abuja', false, 'members', false, null, pg_temp.demo(5)),
  (pg_temp.demo(203), 'Annual Retreat planning call',                 '2026-12-13 18:00+01', null, null,    true,  'members', false, pg_temp.demo(103), pg_temp.demo(1)),
  (pg_temp.demo(204), 'December General Meeting',                     '2026-12-20 14:00+01', '[Venue]', 'Abuja', false, 'members', false, null, pg_temp.demo(5)),
  (pg_temp.demo(205), 'Each One, Read One: cohort 3 kick-off',        '2027-01-10 10:00+01', 'Apo-Dutse Primary LEA School', 'Abuja', false, 'members', false, pg_temp.demo(104), pg_temp.demo(1)),
  (pg_temp.demo(206), 'Abuja Dialogue Series: WIPO',                  '2026-08-20 10:00+01', 'UN House', 'Abuja', false, 'public', true, null, pg_temp.demo(7)),
  (pg_temp.demo(207), 'Shapers Connect',                              '2026-06-28 14:00+01', null, 'Abuja', false, 'members', false, null, pg_temp.demo(5)),
  (pg_temp.demo(208), 'AGS Handover',                                 '2026-06-27 14:00+01', null, 'Abuja', false, 'members', false, null, pg_temp.demo(5)),
  (pg_temp.demo(209), 'Annual Retreat',                               '2025-12-06 09:00+01', null, 'Abuja', false, 'members', false, null, pg_temp.demo(1));

-- Olamide Fatosin is going to the planning call; the December General
-- Meeting invitation is still waiting for her reply (design/MemberHome.dc.html)
insert into public.event_rsvps (event_id, profile_id, response) values
  (pg_temp.demo(203), pg_temp.demo(21), 'going');
