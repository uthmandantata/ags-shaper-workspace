-- =====================================================================
-- 006_seed_demo.sql: demo data
-- Run after 001 to 005, from the SQL editor, to have something to build
-- the screens against.
--   * Members and committee roles: all 35 Shapers and every committee role
--     from design/members.md (the hub's public "Our shapers" page), with
--     the demo workspace roles listed there.
--   * Everything else: only the projects and records named in the
--     design/*.dc.html screens. Placeholders in the designs ("[Venue]",
--     "[Corporate sponsor]") stay as placeholders.
--
-- Every demo row has an id starting 00000000-de00-. Demo members get
-- made-up emails at demo.invalid, a domain reserved so that it can never
-- receive mail, so no real signup can be confirmed against a demo profile.
-- Remove it all before launch with supabase/remove_demo_data.sql.
--
-- Not seeded: applicants (personal data), attendance and volunteer hours
-- (the designs only show totals), money requests and elections.
-- =====================================================================

create or replace function pg_temp.demo(n integer)
returns uuid
language sql immutable
as $$ select ('00000000-de00-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

-- ---------------------------------------------------------------------
-- Members (ids 1-35), from design/members.md. Joined years only where a
-- design shows them.
-- ---------------------------------------------------------------------
insert into public.profiles (id, full_name, joined_year, workspace_role, skills) values
  (pg_temp.demo( 1), 'Solape Sonuga',           2022, 'super_admin', 'Policy, public sector reform, programmes'),
  (pg_temp.demo( 2), 'Uthman Dantata',          2024, 'super_admin', null),
  (pg_temp.demo( 3), 'Ndidiamaka Ukeje',        null, 'super_admin', null),
  (pg_temp.demo( 4), 'Pauline Aimi Okoeguale',  null, 'admin',       null),
  (pg_temp.demo( 5), 'Ali Lawan',               null, 'admin',       null),
  (pg_temp.demo( 6), 'Saraya Yaduma',           2023, 'admin',       null),
  (pg_temp.demo( 7), 'Nelson Akpofe',           2022, 'shaper',      null),
  (pg_temp.demo( 8), 'Titilayo Olaniyan',       2024, 'shaper',      null),
  (pg_temp.demo( 9), 'Ifechi Anikwe',           2023, 'shaper',      null),
  (pg_temp.demo(10), 'Maxwell Osarenkhoe',      null, 'shaper',      null),
  (pg_temp.demo(11), 'Glory Eze',               null, 'shaper',      null),
  (pg_temp.demo(12), 'Esther O. Akpovi',        null, 'shaper',      null),
  (pg_temp.demo(13), 'Funmilayo Babatunde',     null, 'shaper',      null),
  (pg_temp.demo(14), 'Emmanuel Daniel',         null, 'shaper',      null),
  (pg_temp.demo(15), 'Precious Hammawa',        null, 'shaper',      null),
  (pg_temp.demo(16), 'Onyinye Okoli',           null, 'shaper',      null),
  (pg_temp.demo(17), 'Andikan Umoh',            null, 'shaper',      null),
  (pg_temp.demo(18), 'Luke Alade',              null, 'shaper',      null),
  (pg_temp.demo(19), 'Precious Agala',          null, 'shaper',      null),
  (pg_temp.demo(20), 'Amaka Ekeng',             null, 'shaper',      null),
  (pg_temp.demo(21), 'Olamide Fatosin',         null, 'shaper',      null),
  (pg_temp.demo(22), 'Kunle Adebajo',           null, 'shaper',      null),
  (pg_temp.demo(23), 'Smart Solomon',           null, 'shaper',      null),
  (pg_temp.demo(24), 'Samuel Ojo',              null, 'shaper',      null),
  (pg_temp.demo(25), 'Maryam Gidado',           null, 'shaper',      null),
  (pg_temp.demo(26), 'Pauline Olorunyomi',      null, 'shaper',      null),
  (pg_temp.demo(27), 'Eniitan Tejuoso',         null, 'shaper',      null),
  (pg_temp.demo(28), 'Daniella Okereke',        null, 'shaper',      null),
  (pg_temp.demo(29), 'Somto Chloe Keluo-Udeke', null, 'shaper',      null),
  (pg_temp.demo(30), 'Peace Ifeoluwa Egbetusi', null, 'shaper',      null),
  (pg_temp.demo(31), 'Hassanah Maina',          null, 'shaper',      null),
  (pg_temp.demo(32), 'Soraya Koshoni',          null, 'shaper',      null),
  (pg_temp.demo(33), 'Rabiu Aliyu',             null, 'shaper',      null),
  (pg_temp.demo(34), 'Ifeanyi Chukwudi',        null, 'shaper',      null),
  (pg_temp.demo(35), 'Gift Agboro',             null, 'shaper',      null);

-- Made-up emails, e.g. solape.sonuga@demo.invalid
insert into public.profile_contacts (profile_id, email)
select id, trim(both '.' from regexp_replace(lower(full_name), '[^a-z]+', '.', 'g')) || '@demo.invalid'
from public.profiles
where id::text like '00000000-de00-%';

-- Committee roles for 2026-2027, one row per line of design/members.md.
-- Titles are the special titles shown there in brackets.
insert into public.committee_memberships (profile_id, committee_id, role, title)
select pg_temp.demo(v.p), c.id, v.r::public.committee_role, v.t
from (values
  (1,  'curatorship',               'lead',    'Curator'),
  (4,  'curatorship',               'co-lead', 'Vice Curator'),
  (6,  'impact-office',             'member',  'Impact Officer'),
  (7,  'impact-office',             'lead',    null),
  (13, 'impact-office',             'co-lead', null),
  (8,  'impact-office',             'co-lead', null),
  (5,  'secretariat',               'lead',    'Hub Secretary'),
  (11, 'secretariat',               'co-lead', null),
  (12, 'secretariat',               'co-lead', null),
  (10, 'communications',            'lead',    null),
  (20, 'communications',            'co-lead', null),
  (21, 'communications',            'member',  null),
  (22, 'communications',            'member',  null),
  (23, 'communications',            'member',  null),
  (24, 'communications',            'member',  null),
  (19, 'communications',            'member',  null),
  (14, 'finance',                   'lead',    null),
  (15, 'finance',                   'co-lead', null),
  (25, 'public-engagements-events', 'lead',    null),
  (19, 'public-engagements-events', 'co-lead', null),
  (17, 'public-engagements-events', 'co-lead', null),
  (17, 'legal',                     'lead',    null),
  (19, 'legal',                     'co-lead', null),
  (26, 'legal',                     'co-lead', null),
  (13, 'grants-partnerships',       'lead',    null),
  (27, 'grants-partnerships',       'co-lead', null),
  (28, 'grants-partnerships',       'co-lead', null),
  (27, 'shaping-health',            'lead',    null),
  (18, 'shaping-health',            'member',  'Development & Wellness Lead'),
  (29, 'shaping-health',            'co-lead', null),
  (30, 'shaping-health',            'member',  'Development & Wellness Co-Lead'),
  (31, 'abuja-dialogue-series',     'lead',    null),
  (16, 'abuja-dialogue-series',     'co-lead', null),
  (32, 'abuja-dialogue-series',     'co-lead', null),
  (2,  'technology-website',        'lead',    null),
  (3,  'technology-website',        'co-lead', null),
  (18, 'elections',                 'chair',   null),
  (16, 'recruitment',               'chair',   null),
  (26, 'shaping-politics',          'lead',    null),
  (8,  'shaping-politics',          'co-lead', null),
  (33, 'shaping-politics',          'co-lead', null),
  (16, 'eep',                       'lead',    null),
  (15, 'eep',                       'co-lead', null),
  (25, 'shape-up-mentoring',        'lead',    null),
  (32, 'meet-the-leader',           'lead',    null),
  (33, 'meet-the-leader',           'co-lead', null),
  (34, 'meet-the-leader',           'co-lead', null),
  (35, 'alumni-engagement',         'lead',    null),
  (9,  'climate-environment',       'lead',    null),
  (5,  'climate-environment',       'co-lead', null)
) as v (p, slug, r, t)
join public.committees c on c.slug = v.slug;

-- Headline on the member list, from their roles: titles and leads first,
-- e.g. "Co-Lead, Impact Office · Co-Lead, Shaping Politics"
update public.profiles p
set headline = h.headline
from (
  select m.profile_id,
         string_agg(coalesce(m.title, case m.role when 'lead' then 'Lead, ' || c.name
                                                  when 'co-lead' then 'Co-Lead, ' || c.name
                                                  when 'chair' then c.name || ' Chair'
                                                  else c.name end),
                    ' · ' order by case when m.role in ('lead', 'chair') then 1
                                        when m.role = 'co-lead' then 2
                                        when m.title is not null then 3 else 4 end, c.sort_order) as headline
  from public.committee_memberships m join public.committees c on c.id = m.committee_id
  group by m.profile_id
) h
where p.id = h.profile_id and p.id::text like '00000000-de00-%';

-- Solape's onboarding (design/Members.dc.html): four items ticked
insert into public.onboarding_progress (profile_id, item_id, marked_by)
select pg_temp.demo(1), i.id, pg_temp.demo(5)
from public.onboarding_items i
where i.title in ('Sign the Code of Conduct', 'Join the WhatsApp community', 'Get access to the shared drive', 'Coffee with the Curator');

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

-- ---------------------------------------------------------------------
-- Knowledge base (ids 501-599), design/Knowledge.dc.html
-- File paths are placeholders: there are no real files behind them.
-- ---------------------------------------------------------------------
insert into public.knowledge_files (id, folder_id, title, file_path, file_type, project_id, status, uploaded_by, approved_by, approved_at, created_at)
select pg_temp.demo(v.id), (select id from public.knowledge_folders where slug = v.folder), v.title,
       'demo/' || v.id || '.' || v.ext, v.type, case when v.project is null then null else pg_temp.demo(v.project) end,
       'approved', pg_temp.demo(v.by), pg_temp.demo(v.by), v.at::timestamptz, v.at::timestamptz
from (values
  (501, 'resources',       'Q1 Newsletter',              'pdf', 'pdf', null, 7, '2026-12-03 10:00+01'),
  (502, 'project-reports', 'Each One, Read One report',  'doc', 'doc', 104,  1, '2026-11-28 10:00+01'),
  (503, 'project-reports', 'Project Safe Spaces report', 'doc', 'doc', 108,  6, '2026-11-20 10:00+01'),
  (504, 'templates',       'Project budget template',    'xls', 'xls', null, 2, '2026-11-12 10:00+01'),
  (505, 'policies',        'Code of Conduct 2026',       'pdf', 'pdf', null, 1, '2026-10-02 10:00+01'),
  (506, 'brand-assets',    'AGS logo pack',              'zip', 'zip', null, 2, '2026-09-15 10:00+01')
) as v (id, folder, title, ext, type, project, by, at);

-- ---------------------------------------------------------------------
-- Website resources (ids 601-699), design/Website.dc.html
-- ---------------------------------------------------------------------
insert into public.website_resources (id, type, title, description, file_path, file_type, status, knowledge_file_id, project_id,
                                      published_at, published_by, created_by, updated_by, created_at, updated_at, deleted_at, deleted_by)
select pg_temp.demo(v.id), v.type, v.title, v.descr, 'demo/' || v.id || '.' || v.ext, v.ext, v.status,
       case when v.kf is null then null else pg_temp.demo(v.kf) end,
       case when v.project is null then null else pg_temp.demo(v.project) end,
       case when v.status = 'live' then v.at::timestamptz end, case when v.status = 'live' then pg_temp.demo(10) end,
       pg_temp.demo(v.by), pg_temp.demo(v.by), v.at::timestamptz, v.at::timestamptz,
       case when v.trashed then now() - interval '6 days' end, case when v.trashed then pg_temp.demo(10) end
from (values
  (601, 'newsletter',     'Q2 Newsletter',                    'Quarterly update from the hub', 'pdf',  'draft',             null, null, 10, '2026-12-11 09:00+01', false),
  (602, 'annual_report',  'Annual impact report 2026',        null,                            'pdf',  'awaiting_approval', null, null, 7,  '2026-12-10 09:00+01', false),
  (603, 'newsletter',     'Q1 Newsletter',                    null,                            'pdf',  'live',              501,  null, 10, '2026-12-03 10:00+01', false),
  (604, 'project_report', 'Each One, Read One',               null,                            'doc',  'live',              502,  104,  6,  '2026-11-28 10:00+01', false),
  (605, 'project_report', 'Project Safe Spaces',              null,                            'doc',  'live',              503,  108,  6,  '2026-11-20 10:00+01', false),
  (606, 'project_report', 'Shaping Politics Campaign Report', null,                            'doc',  'live',              null, 106,  8,  '2026-11-02 10:00+01', false),
  (607, 'project_report', 'AGS Blood Drive',                  null,                            'doc',  'live',              null, 109,  6,  '2026-10-30 10:00+01', false),
  (608, 'newsletter',     'Q4 2025 Newsletter (duplicate)',   null,                            'pdf',  'draft',             null, null, 10, '2026-12-01 10:00+01', true)
) as v (id, type, title, descr, ext, status, kf, project, by, at, trashed);

-- ---------------------------------------------------------------------
-- Partners (ids 701-749) and contact history (751-799), design/Partners.dc.html
-- ---------------------------------------------------------------------
insert into public.partners (id, name, kind, stage, focus_area, project_id, linked_to_label, owner_id,
                             main_contact_name, agreement_label, next_step, next_step_due) values
  (pg_temp.demo(701), 'National Hospital, Abuja',     'partner', 'active',   'health',    pg_temp.demo(109), null, pg_temp.demo(6),
   '[Name, title]', 'Approval letter, 2025', 'Plan 2027 blood drive', '2027-01-12'),
  (pg_temp.demo(702), 'WIPO',                         'partner', 'active',   null,        null, 'Dialogue Series', pg_temp.demo(7),
   null, null, 'Thank-you and next dialogue', '2026-12-01'),
  (pg_temp.demo(703), 'Apo-Dutse Primary LEA School', 'partner', 'active',   'education', pg_temp.demo(104), null, pg_temp.demo(1),
   null, null, 'Cohort 3 dates', '2027-01-10'),
  (pg_temp.demo(704), '[Corporate sponsor]',          'sponsor', 'in_talks', null,        pg_temp.demo(103), null, pg_temp.demo(7),
   null, null, 'Send sponsorship deck', '2026-12-14'),
  (pg_temp.demo(705), '[Recycling company]',          'partner', 'prospect', 'climate',   pg_temp.demo(105), null, pg_temp.demo(9),
   null, null, 'Intro call', '2026-12-18');

insert into public.partner_interactions (id, partner_id, happened_on, kind, summary, logged_by) values
  (pg_temp.demo(751), pg_temp.demo(701), '2026-11-14', 'meeting', 'Agreed to repeat the drive in 2027. Asked for a date in Q1.', pg_temp.demo(6)),
  (pg_temp.demo(752), pg_temp.demo(701), '2025-10-20', 'event',   'Shaping Health: Blood Drive held at the hospital.', pg_temp.demo(6)),
  (pg_temp.demo(753), pg_temp.demo(701), '2025-10-02', 'letter',  'Approval letter received. Filed in Partner agreements.', pg_temp.demo(6)),
  (pg_temp.demo(754), pg_temp.demo(702), '2026-08-20', 'event',   'Abuja Dialogue Series: WIPO held at UN House.', pg_temp.demo(7)),
  (pg_temp.demo(755), pg_temp.demo(703), '2026-12-02', 'meeting', 'Cohort 3 list confirmed with the head teacher.', pg_temp.demo(1)),
  (pg_temp.demo(756), pg_temp.demo(704), '2026-12-05', 'call',    'Interested in sponsoring the Annual Retreat.', pg_temp.demo(7));

-- ---------------------------------------------------------------------
-- Handover (ids 801-849) and hub accounts (851-899), design/Handover.dc.html
-- ---------------------------------------------------------------------
insert into public.handover_notes (id, role_id, holder_id, status, role_summary, recurring_tasks, open_items, key_contacts)
select pg_temp.demo(v.id), r.id, pg_temp.demo(v.holder), v.status, v.summary, v.tasks, v.items, v.contacts
from (values
  (801, 'Curator',                       1,  'done',        '{}'::text[], '{}'::text[], '{}'::text[], '{}'::text[]),
  (802, 'Vice Curator',                  4,  'done',        '{}', '{}', '{}', '{}'),
  (803, 'Impact Officer',                6,  'done',        '{}', '{}', '{}', '{}'),
  (804, 'Lead, Impact Office',           7,  'in_progress', '{}', '{}', '{}', '{}'),
  (805, 'Lead, Climate and Environment', 9,  'done',        '{}', '{}', '{}', '{}'),
  (806, 'Lead, Technology & Website',    2,  'not_started',
   array['Runs the hub website and the Shaper Workspace', 'Keeps member accounts and access up to date',
         'Supports projects with forms, design and data'],
   array['Weekly: check workspace digest and broken links', 'Monthly: add new members, remove leavers',
         'Each event: set up registration and attendance'],
   array['Website relaunch: content from 3 teams outstanding', 'Move the old drive into the new folder structure',
         'Renew the domain before [renewal date]'],
   array['Web host support: [contact]', 'Designer who made the logo files: [contact]', 'WEF hub support: [contact]']),
  (807, 'Co-Lead, Technology & Website', 3,  'not_started', '{}', '{}', '{}', '{}'),
  (808, 'Hub Secretary',                 5,  'in_progress', '{}', '{}', '{}', '{}'),
  (809, 'Lead, Finance',                 14, 'not_started', '{}', '{}', '{}', '{}')
) as v (id, title, holder, status, summary, tasks, items, contacts)
join public.leadership_roles r on r.title = v.title;

update public.handover_notes set completed_at = now() where status = 'done' and id::text like '00000000-de00-%';

insert into public.hub_accounts (id, name, owner_role_id)
select pg_temp.demo(v.id), v.name, (select id from public.leadership_roles where title = v.role)
from (values
  (851, 'Website hosting',            'Lead, Technology & Website'),
  (852, 'Domain registrar',           'Lead, Technology & Website'),
  (853, 'Shared drive (admin)',       'Lead, Technology & Website'),
  (854, 'Instagram and X',            'Lead, Technology & Website'),
  (855, 'Hub email',                  'Lead, Technology & Website'),
  (856, 'Shaper Workspace (admin)',   'Lead, Technology & Website')
) as v (id, name, role);

-- Who has access: a person, or "Curator" meaning whoever holds the role
insert into public.hub_account_access (account_id, profile_id, role_id)
select pg_temp.demo(v.account),
       case when v.person is null then null else pg_temp.demo(v.person) end,
       case when v.role is null then null else (select id from public.leadership_roles where title = v.role) end
from (values
  (851, 2,    null), (851, null, 'Curator'),
  (852, 2,    null), (852, null, 'Curator'),
  (853, 2,    null), (853, 5,    null),
  (854, 10,   null), (854, null, 'Curator'),
  (855, 5,    null), (855, null, 'Curator'),
  (856, 2,    null), (856, 3,    null)
) as v (account, person, role);

update public.workspace_settings set handover_season_started_at = now() where id;

-- ---------------------------------------------------------------------
-- Recruitment (id 901, criteria 1501-1599), design/Recruitment.dc.html
-- ---------------------------------------------------------------------
insert into public.recruitment_intakes (id, name, opens_on, closes_on, interviews_label, reviewers_per_applicant) values
  (pg_temp.demo(901), '2027 intake', '2026-12-01', '2027-01-31', 'Feb 2027', 2);

insert into public.recruitment_criteria (id, intake_id, label, sort_order) values
  (pg_temp.demo(1501), pg_temp.demo(901), 'Leadership shown so far',       1),
  (pg_temp.demo(1502), pg_temp.demo(901), 'Community impact',              2),
  (pg_temp.demo(1503), pg_temp.demo(901), 'Commitment: time for hub work', 3),
  (pg_temp.demo(1504), pg_temp.demo(901), 'Fit with hub focus areas',      4);

-- The access log entries written while seeding are noise: drop them
delete from public.access_log where subject_id::text like '00000000-de00-%';
