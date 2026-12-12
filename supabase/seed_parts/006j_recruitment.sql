-- =====================================================================
-- 006j_recruitment.sql: part 10 of 11 of 006_seed_demo.sql
-- Recruitment (id 901, criteria 1501-1599), design/Recruitment.dc.html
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
-- Recruitment (id 901, criteria 1501-1599), design/Recruitment.dc.html
-- ---------------------------------------------------------------------
insert into public.recruitment_intakes (id, name, opens_on, closes_on, interviews_label, reviewers_per_applicant) values
  (pg_temp.demo(901), '2027 intake', '2026-12-01', '2027-01-31', 'Feb 2027', 2);

insert into public.recruitment_criteria (id, intake_id, label, sort_order) values
  (pg_temp.demo(1501), pg_temp.demo(901), 'Leadership shown so far',       1),
  (pg_temp.demo(1502), pg_temp.demo(901), 'Community impact',              2),
  (pg_temp.demo(1503), pg_temp.demo(901), 'Commitment: time for hub work', 3),
  (pg_temp.demo(1504), pg_temp.demo(901), 'Fit with hub focus areas',      4);
