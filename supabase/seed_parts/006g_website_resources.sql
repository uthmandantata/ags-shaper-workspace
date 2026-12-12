-- =====================================================================
-- 006g_website_resources.sql: part 7 of 11 of 006_seed_demo.sql
-- Website resources (ids 601-699), design/Website.dc.html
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
