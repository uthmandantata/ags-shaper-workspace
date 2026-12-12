-- =====================================================================
-- 006b_members.sql: part 2 of 11 of 006_seed_demo.sql
-- Members (ids 1-35), from design/members.md. Joined years only where a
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
