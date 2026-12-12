-- =====================================================================
-- 006i3_hub_accounts.sql: statement 3 of 5 of 006i_handover.sql
-- Inserts the 6 hub accounts. Reads leadership_roles.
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
