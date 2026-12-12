-- =====================================================================
-- 006i4_hub_account_access.sql: statement 4 of 5 of 006i_handover.sql
-- Inserts who has access to each account. Checks the "one of person or role" rule.
--
-- These 5 files are 006i_handover.sql with one statement each, to see which
-- statement fails. Use them instead of 006i, in order, one at a time, after 006h
-- and before 006j. Each file is saved as soon as it works: do not run it again
-- after that, and do not run 006i_handover.sql once you have used these.
-- If a file fails, nothing from it is saved: run the same file again once the
-- problem is fixed.
-- Needs 006i3 (the accounts it gives access to).
-- To try all 5 without saving anything, run patches/check_006i.sql instead.
-- Generated from 006_seed_demo.sql by supabase/tests/build_006i.mjs.
-- Do not edit by hand.
-- =====================================================================

create or replace function pg_temp.demo(n integer)
returns uuid
language sql immutable
as $$ select ('00000000-de00-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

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
