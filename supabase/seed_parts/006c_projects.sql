-- =====================================================================
-- 006c_projects.sql: part 3 of 11 of 006_seed_demo.sql
-- Projects (ids 101-199), design/Projects.dc.html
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
-- Projects (ids 101-199), design/Projects.dc.html
-- ---------------------------------------------------------------------
insert into public.projects (id, title, summary, location, focus_area, stage, health, next_step, next_step_due,
                             committee_id, owner_id, started_on, volunteers_count, created_by)
select pg_temp.demo(v.id), v.title, v.summary, v.location, v.area, v.stage, v.health, v.next_step, v.due::date,
       (select id from public.committees where slug = v.slug), pg_temp.demo(v.owner), v.started::date, v.vols, pg_temp.demo(v.owner)
from (values
  (101, 'Clean water point for Mpape',     null, null, 'health', 'idea', null, 'Vote at General Meeting', null, null, null, null, 0),
  (102, 'Youth budget hackathon',          null, null, 'civic', 'idea', null, 'Find a partner', null, null, null, null, 0),
  (103, 'Annual Retreat 2026',             null, null, 'hub', 'planning', 'on_track', 'Book venue', null, 'curatorship', 1, null, 0),
  (104, 'Each One, Read One', 'Structured reading sessions at Apo-Dutse Primary LEA School, Abuja.',
        'Apo-Dutse Primary LEA School, Abuja', 'education', 'active', 'on_track', 'Cohort 3 kick-off', '2027-01-10', null, 1, '2025-03-12', 40),
  (105, 'Recycle for Education',           null, null, 'climate', 'active', 'behind', 'Post an update', null, 'climate-environment', 9, null, 0),
  (106, 'Shaping Politics Project',        null, null, 'civic', 'active', 'on_track', 'Edit episode 4', null, 'shaping-politics', 6, null, 0),
  (107, 'AGS website relaunch',            null, null, 'technology', 'active', 'behind', 'Content from 3 teams', null, 'technology-website', 2, null, 0),
  (108, 'Project Safe Spaces',             null, null, 'safety', 'reporting', null, 'Final report', '2026-12-19', null, 7, null, 0),
  (109, 'Shaping Health: Blood Drive',     null, null, 'health', 'completed', null, 'Report filed', null, 'shaping-health', 6, null, 0),
  (110, 'Future Professionals Initiative', null, null, 'skills', 'completed', null, 'Report filed', null, null, 8, null, 0)
) as v (id, title, summary, location, area, stage, health, next_step, due, slug, owner, started, vols);

-- The two ideas have a "[Proposer]" placeholder in the design: no owner
update public.projects set owner_id = null, created_by = null where id in (pg_temp.demo(101), pg_temp.demo(102));

-- Each One, Read One (design/ProjectDetail.dc.html)
insert into public.project_members (project_id, profile_id, part) values
  (pg_temp.demo(104), pg_temp.demo(6), null),
  (pg_temp.demo(104), pg_temp.demo(2), null),
  (pg_temp.demo(104), pg_temp.demo(8), null),
  -- Olamide Fatosin's projects (design/MemberHome.dc.html)
  (pg_temp.demo(107), pg_temp.demo(21), 'Communications copy for 4 pages'),
  (pg_temp.demo(103), pg_temp.demo(21), 'Social media coverage');

insert into public.project_updates (id, project_id, author_id, body, created_at) values
  (pg_temp.demo(1201), pg_temp.demo(104), pg_temp.demo(6),
   'Cohort 3 list confirmed with the head teacher. 38 pupils, mostly Primary 3 and 4. Need 6 more volunteers for Saturdays.', '2026-12-09 10:00+01'),
  (pg_temp.demo(1202), pg_temp.demo(104), pg_temp.demo(1),
   'Book drive closed. 214 books sorted by level and labelled. Storage at the school library is agreed.', '2026-12-02 10:00+01'),
  (pg_temp.demo(1203), pg_temp.demo(104), pg_temp.demo(2),
   'Attendance form is live. Volunteers scan the QR code at each session.', '2026-11-27 10:00+01'),
  (pg_temp.demo(1204), pg_temp.demo(105), pg_temp.demo(9),
   'Last update before the pause.', '2026-11-20 10:00+01');

insert into public.project_milestones (id, project_id, title, due_on, status, sort_order) values
  (pg_temp.demo(1101), pg_temp.demo(104), 'Baseline reading test', '2025-03-01', 'done',    1),
  (pg_temp.demo(1102), pg_temp.demo(104), 'Cohort 1 sessions',     '2025-06-01', 'done',    2),
  (pg_temp.demo(1103), pg_temp.demo(104), 'Cohort 2 sessions',     '2026-06-01', 'done',    3),
  (pg_temp.demo(1104), pg_temp.demo(104), 'Book drive',            '2026-09-01', 'done',    4),
  (pg_temp.demo(1105), pg_temp.demo(104), 'Cohort 3 kick-off',     '2027-01-10', 'next',    5),
  (pg_temp.demo(1106), pg_temp.demo(104), 'Final report',          '2027-06-01', 'planned', 6);

insert into public.impact_measures (id, project_id, measured_on, measure, value_text, value_number, unit, proof_label,
                                    status, is_headline, created_by, verified_by, verified_at) values
  (pg_temp.demo(1301), pg_temp.demo(104), '2025-03-01', 'Pupils who could not read at baseline', '17 of 41', 17, 'pupils', 'Test sheet', 'verified', false, pg_temp.demo(1), pg_temp.demo(6), now()),
  (pg_temp.demo(1302), pg_temp.demo(104), '2026-06-01', 'Beginner group average score', '57.5%', 57.5, '%', 'Report', 'verified', false, pg_temp.demo(1), pg_temp.demo(6), now()),
  (pg_temp.demo(1303), pg_temp.demo(104), '2026-06-01', 'Volunteers onboarded', '40', 40, 'volunteers', 'Sign-up list', 'verified', false, pg_temp.demo(1), pg_temp.demo(6), now()),
  (pg_temp.demo(1304), pg_temp.demo(104), '2026-09-01', 'Books collected', '214', 214, 'books', 'Photos', 'verified', false, pg_temp.demo(1), pg_temp.demo(6), now()),
  -- design/Impact.dc.html
  (pg_temp.demo(1305), pg_temp.demo(108), '2026-11-01', 'Students sensitised', '1,176', 1176, 'students', null, 'verified', true, pg_temp.demo(7), pg_temp.demo(6), now()),
  (pg_temp.demo(1306), pg_temp.demo(108), '2026-11-01', 'Teachers trained', '51', 51, 'teachers', null, 'verified', true, pg_temp.demo(7), pg_temp.demo(6), now()),
  (pg_temp.demo(1307), pg_temp.demo(106), '2026-11-01', 'Video views', '9,858', 9858, 'video views', null, 'verified', true, pg_temp.demo(6), pg_temp.demo(6), now()),
  (pg_temp.demo(1308), pg_temp.demo(109), '2025-10-20', '[Units of blood donated]', null, null, 'units', null, 'needs_data', false, pg_temp.demo(6), null, null),
  (pg_temp.demo(1309), pg_temp.demo(105), '2026-11-01', '[Children supported with scholarships]', null, null, 'children', null, 'needs_data', false, pg_temp.demo(9), null, null);
