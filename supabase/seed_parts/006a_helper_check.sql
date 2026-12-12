-- =====================================================================
-- 006a_helper_check.sql: part 1 of 11 of 006_seed_demo.sql
-- Only creates the pg_temp.demo() helper every part uses, and calls it once.
-- If this part fails, the problem is creating a temporary function, not the data.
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

select pg_temp.demo(1) as first_demo_id;
