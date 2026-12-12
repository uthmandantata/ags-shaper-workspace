-- =====================================================================
-- 006i1_handover_notes.sql: statement 1 of 5 of 006i_handover.sql
-- Inserts the 9 handover notes. Fills hub_year from its default, public.current_hub_year().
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
