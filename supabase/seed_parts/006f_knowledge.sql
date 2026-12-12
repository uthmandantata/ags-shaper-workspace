-- =====================================================================
-- 006f_knowledge.sql: part 6 of 11 of 006_seed_demo.sql
-- Knowledge base (ids 501-599), design/Knowledge.dc.html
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
-- Knowledge base (ids 501-599), design/Knowledge.dc.html
-- File paths are placeholders: there are no real files behind them.
-- ---------------------------------------------------------------------
insert into public.knowledge_files (id, folder_id, title, file_path, file_type, project_id, status, uploaded_by, approved_by, approved_at, created_at)
select pg_temp.demo(v.id), (select id from public.knowledge_folders where slug = v.folder), v.title,
       'demo/' || v.id || '.' || v.ext, v.type, case when v.project is null then null else pg_temp.demo(v.project) end,
       'approved', pg_temp.demo(v.by), pg_temp.demo(v.by), v.at::timestamptz, v.at::timestamptz
from (values
  (501, 'resources',       'Q1 Newsletter',              'pdf', 'pdf', null, 7, '2026-12-03 10:00+01'),
  (502, 'project-reports', 'Each One, Read One report',  'doc', 'doc', 104,  1, '2026-11-28 10:00+01'),
  (503, 'project-reports', 'Project Safe Spaces report', 'doc', 'doc', 108,  6, '2026-11-20 10:00+01'),
  (504, 'templates',       'Project budget template',    'xls', 'xls', null, 2, '2026-11-12 10:00+01'),
  (505, 'policies',        'Code of Conduct 2026',       'pdf', 'pdf', null, 1, '2026-10-02 10:00+01'),
  (506, 'brand-assets',    'AGS logo pack',              'zip', 'zip', null, 2, '2026-09-15 10:00+01')
) as v (id, folder, title, ext, type, project, by, at);
