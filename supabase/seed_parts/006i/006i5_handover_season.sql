-- =====================================================================
-- 006i5_handover_season.sql: statement 5 of 5 of 006i_handover.sql
-- Starts the handover season. Fires touch_updated_at (log_hub_year_change should not fire).
--
-- These 5 files are 006i_handover.sql with one statement each, to see which
-- statement fails. Use them instead of 006i, in order, one at a time, after 006h
-- and before 006j. Each file is saved as soon as it works: do not run it again
-- after that, and do not run 006i_handover.sql once you have used these.
-- If a file fails, nothing from it is saved: run the same file again once the
-- problem is fixed.
-- To try all 5 without saving anything, run patches/check_006i.sql instead.
-- Generated from 006_seed_demo.sql by supabase/tests/build_006i.mjs.
-- Do not edit by hand.
-- =====================================================================

create or replace function pg_temp.demo(n integer)
returns uuid
language sql immutable
as $$ select ('00000000-de00-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

update public.workspace_settings set handover_season_started_at = now() where id;
