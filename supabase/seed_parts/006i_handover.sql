-- =====================================================================
-- 006i_handover.sql: part 9 of 11 of 006_seed_demo.sql
-- Handover (ids 801-849) and hub accounts (851-899), design/Handover.dc.html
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
