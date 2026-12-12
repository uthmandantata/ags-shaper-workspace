-- =====================================================================
-- 006h_partners.sql: part 8 of 11 of 006_seed_demo.sql
-- Partners (ids 701-749) and contact history (751-799), design/Partners.dc.html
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
