-- =====================================================================
-- check_006i.sql: find which statement of 006i_handover.sql fails, and why.
-- Saves nothing: paste it into the SQL editor and run it, after 006h.
--
-- It runs the 5 statements of 006i in order, exactly as 006 has them, then
-- undoes them, so it can be run any number of times. The result shows:
--   statement 1-5       ok (with row counts), FAILED, or not run. A failure
--                        shows the full error, including the CONTEXT (which
--                        function and line raised it) that the SQL editor
--                        does not show.
--   not in the files /   columns, defaults, generated columns, constraints,
--   differs / missing    triggers, policies, rules and views on the 6
--                        tables 006i touches that do not match 001-005
--   uses "the" as a      any function, in any schema, with "from the",
--   table name           "into the", "update the"... outside a comment
--   info                 who you are running as, and row level security
-- The only thing it creates is a temporary table and two temporary functions,
-- which go away when the session ends.
-- Generated from 001-006 by supabase/tests/build_006i.mjs. Do not edit by hand.
-- =====================================================================

create or replace function pg_temp.demo(n integer)
returns uuid
language sql immutable
as $$ select ('00000000-de00-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;

create or replace function pg_temp.objects_006i()
returns table (tbl text, kind text, name text, def text)
language sql stable set search_path = ''
as $f$
  with t as (
    select c.oid, c.relname::text as tbl from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relname = any (array['access_log', 'handover_notes', 'hub_account_access', 'hub_accounts', 'leadership_roles', 'workspace_settings'])
  )
  select t.tbl, 'table', t.tbl,
         format('kind %s, row level security %s, forced %s', c.relkind, c.relrowsecurity, c.relforcerowsecurity)
  from t join pg_class c on c.oid = t.oid
  union all
  select t.tbl, 'column', a.attname::text,
         format_type(a.atttypid, a.atttypmod)
         || case when a.attnotnull then ' not null' else '' end
         || case when a.attgenerated <> '' then ' generated always as (' || pg_get_expr(d.adbin, d.adrelid) || ') stored'
                 when d.adbin is not null then ' default ' || pg_get_expr(d.adbin, d.adrelid) else '' end
         || case when a.attidentity <> '' then ' identity ' || a.attidentity::text else '' end
  from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  union all
  select t.tbl, 'constraint', k.conname::text, pg_get_constraintdef(k.oid)
  from t join pg_constraint k on k.conrelid = t.oid and k.contype <> 'n'
  union all
  select t.tbl, 'trigger', g.tgname::text, pg_get_triggerdef(g.oid) || case g.tgenabled when 'D' then ' (disabled)' else '' end
  from t join pg_trigger g on g.tgrelid = t.oid and not g.tgisinternal
  union all
  select t.tbl, 'policy', p.polname::text,
         format('%s for %s to %s using (%s) with check (%s)',
                case when p.polpermissive then 'permissive' else 'restrictive' end, p.polcmd,
                array_to_string(array(select case when r = 0 then 'public' else pg_get_userbyid(r)::text end
                                      from unnest(p.polroles) r order by 1), ','),
                coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'))
  from t join pg_policy p on p.polrelid = t.oid
  union all
  select t.tbl, 'rule', r.rulename::text, pg_get_ruledef(r.oid)
  from t join pg_rewrite r on r.ev_class = t.oid and r.rulename <> '_RETURN'
  union all
  select distinct t.tbl, 'view', v.oid::regclass::text, 'reads this table'
  from t join pg_depend dp on dp.refobjid = t.oid and dp.classid = 'pg_rewrite'::regclass
  join pg_rewrite r on r.oid = dp.objid join pg_class v on v.oid = r.ev_class and v.oid <> t.oid
  union all
  select distinct t.tbl, 'domain check', format('%s: %s', a.atttypid::regtype, k.conname), pg_get_constraintdef(k.oid)
  from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  join pg_constraint k on k.contypid = a.atttypid
$f$;

drop table if exists pg_temp.trace_006i;
create temporary table trace_006i (step integer, result text, detail text);

do $trace$
declare
  v_step    integer := 0;
  v_rows    bigint;
  v_counts  bigint[] := '{}';
  v_done    boolean := false;
  v_state   text;
  v_message text;
  v_detail  text;
  v_hint    text;
  v_context text;
  v_expect  bigint[] := array[9, 4, 6, 12, 1];
  v_what    text[] := array['insert into public.handover_notes', 'update public.handover_notes', 'insert into public.hub_accounts', 'insert into public.hub_account_access', 'update public.workspace_settings'];
begin
  begin
    v_step := 1;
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
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;

    v_step := 2;
    update public.handover_notes set completed_at = now() where status = 'done' and id::text like '00000000-de00-%';
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;

    v_step := 3;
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
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;

    v_step := 4;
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
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;

    v_step := 5;
    update public.workspace_settings set handover_season_started_at = now() where id;
    get diagnostics v_rows = row_count;
    v_counts := v_counts || v_rows;

    v_done := true;
    raise exception 'undo';  -- every statement worked: throw away what they did
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail,
                            v_hint = pg_exception_hint, v_context = pg_exception_context;
  end;
  for i in 1 .. 5 loop
    insert into pg_temp.trace_006i values (i,
      case when i < v_step or v_done then
             case when v_counts[i] = v_expect[i] then format('ok, %s rows', v_counts[i])
                  else format('ok, but %s rows (the files give %s)', v_counts[i], v_expect[i]) end
           when i = v_step then 'FAILED'
           else 'not run' end,
      case when i = v_step and not v_done then
             concat_ws(E'\n', 'ERROR: ' || v_state || ': ' || v_message, 'DETAIL: ' || nullif(v_detail, ''),
                       'HINT: ' || nullif(v_hint, ''), 'CONTEXT: ' || nullif(v_context, ''))
           else v_what[i] || ' ...' end);
  end loop;
end;
$trace$;

with expected (tbl, kind, name, def) as (
  values
    ('access_log', 'column', 'action', 'text not null'),
    ('access_log', 'column', 'actor_id', 'uuid'),
    ('access_log', 'column', 'at', 'timestamp with time zone not null default now()'),
    ('access_log', 'column', 'details', 'text not null'),
    ('access_log', 'column', 'id', 'bigint not null identity a'),
    ('access_log', 'column', 'subject_id', 'uuid'),
    ('access_log', 'constraint', 'access_log_actor_id_fkey', 'FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
    ('access_log', 'constraint', 'access_log_pkey', 'PRIMARY KEY (id)'),
    ('access_log', 'constraint', 'access_log_subject_id_fkey', 'FOREIGN KEY (subject_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
    ('access_log', 'policy', 'access_log_select', 'permissive for r to authenticated using (public.is_super_admin()) with check (-)'),
    ('access_log', 'table', 'access_log', 'kind r, row level security t, forced f'),
    ('handover_notes', 'column', 'completed_at', 'timestamp with time zone'),
    ('handover_notes', 'column', 'created_at', 'timestamp with time zone not null default now()'),
    ('handover_notes', 'column', 'holder_id', 'uuid'),
    ('handover_notes', 'column', 'hub_year', 'text not null default public.current_hub_year()'),
    ('handover_notes', 'column', 'id', 'uuid not null default gen_random_uuid()'),
    ('handover_notes', 'column', 'key_contacts', 'text[] not null default ''{}''::text[]'),
    ('handover_notes', 'column', 'next_holder_id', 'uuid'),
    ('handover_notes', 'column', 'open_items', 'text[] not null default ''{}''::text[]'),
    ('handover_notes', 'column', 'recurring_tasks', 'text[] not null default ''{}''::text[]'),
    ('handover_notes', 'column', 'role_id', 'uuid not null'),
    ('handover_notes', 'column', 'role_summary', 'text[] not null default ''{}''::text[]'),
    ('handover_notes', 'column', 'status', 'text not null default ''not_started''::text'),
    ('handover_notes', 'column', 'updated_at', 'timestamp with time zone not null default now()'),
    ('handover_notes', 'constraint', 'handover_notes_holder_id_fkey', 'FOREIGN KEY (holder_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
    ('handover_notes', 'constraint', 'handover_notes_hub_year_check', 'CHECK ((hub_year ~ ''^\d{4}-\d{4}$''::text))'),
    ('handover_notes', 'constraint', 'handover_notes_next_holder_id_fkey', 'FOREIGN KEY (next_holder_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
    ('handover_notes', 'constraint', 'handover_notes_pkey', 'PRIMARY KEY (id)'),
    ('handover_notes', 'constraint', 'handover_notes_role_id_fkey', 'FOREIGN KEY (role_id) REFERENCES public.leadership_roles(id) ON DELETE CASCADE'),
    ('handover_notes', 'constraint', 'handover_notes_role_id_hub_year_key', 'UNIQUE (role_id, hub_year)'),
    ('handover_notes', 'constraint', 'handover_notes_status_check', 'CHECK ((status = ANY (ARRAY[''not_started''::text, ''in_progress''::text, ''done''::text])))'),
    ('handover_notes', 'policy', 'handover_delete', 'permissive for d to authenticated using (public.is_super_admin()) with check (-)'),
    ('handover_notes', 'policy', 'handover_insert', 'permissive for a to authenticated using (-) with check (public.can_manage_handover())'),
    ('handover_notes', 'policy', 'handover_select', 'permissive for r to authenticated using ((public.can_see_handover() OR (holder_id = public.current_profile_id()) OR (next_holder_id = public.current_profile_id()))) with check (-)'),
    ('handover_notes', 'policy', 'handover_update', 'permissive for w to authenticated using ((public.can_manage_handover() OR ((holder_id = public.current_profile_id()) AND public.is_current_shaper()))) with check ((public.can_manage_handover() OR ((holder_id = public.current_profile_id()) AND public.is_current_shaper())))'),
    ('handover_notes', 'table', 'handover_notes', 'kind r, row level security t, forced f'),
    ('handover_notes', 'trigger', 'handover_notes_guard', 'CREATE TRIGGER handover_notes_guard BEFORE UPDATE ON public.handover_notes FOR EACH ROW EXECUTE FUNCTION public.guard_handover_note()'),
    ('hub_account_access', 'column', 'account_id', 'uuid not null'),
    ('hub_account_access', 'column', 'created_at', 'timestamp with time zone not null default now()'),
    ('hub_account_access', 'column', 'id', 'uuid not null default gen_random_uuid()'),
    ('hub_account_access', 'column', 'profile_id', 'uuid'),
    ('hub_account_access', 'column', 'role_id', 'uuid'),
    ('hub_account_access', 'constraint', 'hub_account_access_account_id_fkey', 'FOREIGN KEY (account_id) REFERENCES public.hub_accounts(id) ON DELETE CASCADE'),
    ('hub_account_access', 'constraint', 'hub_account_access_check', 'CHECK ((num_nonnulls(profile_id, role_id) = 1))'),
    ('hub_account_access', 'constraint', 'hub_account_access_pkey', 'PRIMARY KEY (id)'),
    ('hub_account_access', 'constraint', 'hub_account_access_profile_id_fkey', 'FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
    ('hub_account_access', 'constraint', 'hub_account_access_role_id_fkey', 'FOREIGN KEY (role_id) REFERENCES public.leadership_roles(id) ON DELETE CASCADE'),
    ('hub_account_access', 'policy', 'hub_account_access_delete', 'permissive for d to authenticated using ((public.can_manage_handover() OR (EXISTS ( SELECT 1
   FROM public.hub_accounts a
  WHERE ((a.id = hub_account_access.account_id) AND public.holds_leadership_role(a.owner_role_id)))))) with check (-)'),
    ('hub_account_access', 'policy', 'hub_account_access_insert', 'permissive for a to authenticated using (-) with check ((public.can_manage_handover() OR (EXISTS ( SELECT 1
   FROM public.hub_accounts a
  WHERE ((a.id = hub_account_access.account_id) AND public.holds_leadership_role(a.owner_role_id))))))'),
    ('hub_account_access', 'policy', 'hub_account_access_select', 'permissive for r to authenticated using ((public.can_see_handover() OR (EXISTS ( SELECT 1
   FROM public.hub_accounts a
  WHERE ((a.id = hub_account_access.account_id) AND public.holds_leadership_role(a.owner_role_id)))))) with check (-)'),
    ('hub_account_access', 'table', 'hub_account_access', 'kind r, row level security t, forced f'),
    ('hub_accounts', 'column', 'created_at', 'timestamp with time zone not null default now()'),
    ('hub_accounts', 'column', 'deleted_at', 'timestamp with time zone'),
    ('hub_accounts', 'column', 'deleted_by', 'uuid'),
    ('hub_accounts', 'column', 'id', 'uuid not null default gen_random_uuid()'),
    ('hub_accounts', 'column', 'name', 'text not null'),
    ('hub_accounts', 'column', 'notes', 'text'),
    ('hub_accounts', 'column', 'owner_role_id', 'uuid'),
    ('hub_accounts', 'column', 'updated_at', 'timestamp with time zone not null default now()'),
    ('hub_accounts', 'constraint', 'hub_accounts_deleted_by_fkey', 'FOREIGN KEY (deleted_by) REFERENCES public.profiles(id) ON DELETE SET NULL'),
    ('hub_accounts', 'constraint', 'hub_accounts_owner_role_id_fkey', 'FOREIGN KEY (owner_role_id) REFERENCES public.leadership_roles(id) ON DELETE SET NULL'),
    ('hub_accounts', 'constraint', 'hub_accounts_pkey', 'PRIMARY KEY (id)'),
    ('hub_accounts', 'policy', 'hub_accounts_delete', 'permissive for d to authenticated using (public.is_super_admin()) with check (-)'),
    ('hub_accounts', 'policy', 'hub_accounts_insert', 'permissive for a to authenticated using (-) with check ((public.can_manage_handover() OR public.holds_leadership_role(owner_role_id)))'),
    ('hub_accounts', 'policy', 'hub_accounts_select', 'permissive for r to authenticated using (((public.can_see_handover() OR public.holds_leadership_role(owner_role_id)) AND ((deleted_at IS NULL) OR public.can_manage_handover()))) with check (-)'),
    ('hub_accounts', 'policy', 'hub_accounts_update', 'permissive for w to authenticated using ((public.can_manage_handover() OR public.holds_leadership_role(owner_role_id))) with check ((public.can_manage_handover() OR public.holds_leadership_role(owner_role_id)))'),
    ('hub_accounts', 'table', 'hub_accounts', 'kind r, row level security t, forced f'),
    ('hub_accounts', 'trigger', 'hub_accounts_guard', 'CREATE TRIGGER hub_accounts_guard BEFORE UPDATE ON public.hub_accounts FOR EACH ROW EXECUTE FUNCTION public.guard_row_changes()'),
    ('leadership_roles', 'column', 'committee_id', 'uuid not null'),
    ('leadership_roles', 'column', 'committee_role', 'public.committee_role not null default ''lead''::public.committee_role'),
    ('leadership_roles', 'column', 'created_at', 'timestamp with time zone not null default now()'),
    ('leadership_roles', 'column', 'id', 'uuid not null default gen_random_uuid()'),
    ('leadership_roles', 'column', 'is_active', 'boolean not null default true'),
    ('leadership_roles', 'column', 'match_title', 'text'),
    ('leadership_roles', 'column', 'sort_order', 'smallint not null default 100'),
    ('leadership_roles', 'column', 'title', 'text not null'),
    ('leadership_roles', 'column', 'updated_at', 'timestamp with time zone not null default now()'),
    ('leadership_roles', 'constraint', 'leadership_roles_committee_id_fkey', 'FOREIGN KEY (committee_id) REFERENCES public.committees(id)'),
    ('leadership_roles', 'constraint', 'leadership_roles_pkey', 'PRIMARY KEY (id)'),
    ('leadership_roles', 'constraint', 'leadership_roles_title_key', 'UNIQUE (title)'),
    ('leadership_roles', 'policy', 'leadership_roles_delete', 'permissive for d to authenticated using (public.is_super_admin()) with check (-)'),
    ('leadership_roles', 'policy', 'leadership_roles_insert', 'permissive for a to authenticated using (-) with check (public.can_manage_handover())'),
    ('leadership_roles', 'policy', 'leadership_roles_select', 'permissive for r to authenticated using (public.is_member()) with check (-)'),
    ('leadership_roles', 'policy', 'leadership_roles_update', 'permissive for w to authenticated using (public.can_manage_handover()) with check (public.can_manage_handover())'),
    ('leadership_roles', 'table', 'leadership_roles', 'kind r, row level security t, forced f'),
    ('leadership_roles', 'trigger', 'leadership_roles_touch', 'CREATE TRIGGER leadership_roles_touch BEFORE UPDATE ON public.leadership_roles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()'),
    ('workspace_settings', 'column', 'current_hub_year', 'text not null'),
    ('workspace_settings', 'column', 'handover_date', 'date'),
    ('workspace_settings', 'column', 'handover_season_started_at', 'timestamp with time zone'),
    ('workspace_settings', 'column', 'hub_name', 'text not null default ''Abuja Global Shapers Hub''::text'),
    ('workspace_settings', 'column', 'id', 'boolean not null default true'),
    ('workspace_settings', 'column', 'updated_at', 'timestamp with time zone not null default now()'),
    ('workspace_settings', 'constraint', 'workspace_settings_current_hub_year_check', 'CHECK ((current_hub_year ~ ''^\d{4}-\d{4}$''::text))'),
    ('workspace_settings', 'constraint', 'workspace_settings_id_check', 'CHECK (id)'),
    ('workspace_settings', 'constraint', 'workspace_settings_pkey', 'PRIMARY KEY (id)'),
    ('workspace_settings', 'policy', 'settings_select', 'permissive for r to authenticated using (public.can(''settings''::text, ''view''::text)) with check (-)'),
    ('workspace_settings', 'policy', 'settings_update', 'permissive for w to authenticated using (public.is_super_admin()) with check (public.is_super_admin())'),
    ('workspace_settings', 'table', 'workspace_settings', 'kind r, row level security t, forced f'),
    ('workspace_settings', 'trigger', 'settings_log_hub_year', 'CREATE TRIGGER settings_log_hub_year AFTER UPDATE OF current_hub_year ON public.workspace_settings FOR EACH ROW WHEN ((old.current_hub_year IS DISTINCT FROM new.current_hub_year)) EXECUTE FUNCTION public.log_hub_year_change()'),
    ('workspace_settings', 'trigger', 'workspace_settings_touch', 'CREATE TRIGGER workspace_settings_touch BEFORE UPDATE ON public.workspace_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()')
),
live as (select * from pg_temp.objects_006i()),
compared as (
  select case when e.name is null then 'not in the files' when l.name is null then 'missing' else 'differs' end as status,
         coalesce(l.tbl, e.tbl) as tbl, coalesce(l.kind, e.kind) as kind, coalesce(l.name, e.name) as name,
         concat_ws(E'\n', 'here:  ' || l.def, 'files: ' || e.def) as detail
  from live l full join expected e on e.tbl = l.tbl and e.kind = l.kind and e.name = l.name
  where l.def is distinct from e.def
),
the_lines as (
  select format('%s.%s(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as fn,
         format('line %s: %s', l.no, trim(l.line)) as line, l.no
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_language lang on lang.oid = p.prolang and lang.lanname in ('sql', 'plpgsql')
  cross join lateral regexp_split_to_table(replace(p.prosrc, E'\r', ''), E'\n') with ordinality l (line, no)
  cross join lateral (select regexp_replace(regexp_replace(l.line, '''[^'']*''', '', 'g'), '--.*$', '') as code) c
  where n.nspname not in ('pg_catalog', 'information_schema')
    and (c.code ~* '\m(from|join|into|update|table|only)\s+"?the"?(\s|$|[,;()])' or c.code ~* '^\s*"?the"?\s')
)
select section, status, detail from (
  select 0 as o, step as o2, 'statement ' || step as section, result as status, detail from pg_temp.trace_006i
  union all
  select 1, 0, kind || ' ' || tbl || '.' || name, status, detail from compared
  union all
  select 1, 1, 'objects', 'all 100 match the files',
         'Columns, defaults, constraints, triggers, policies, rules and views on access_log, handover_notes, hub_account_access, hub_accounts, leadership_roles, workspace_settings.'
  where not exists (select 1 from compared)
  union all
  select 2, 0, 'function ' || fn, 'uses "the" as a table name', string_agg(line, E'\n' order by no) from the_lines group by fn
  union all
  select 3, 0, 'info', 'session',
         format('current_user %s, session_user %s, superuser %s, bypasses row level security %s, search_path %s, %s',
                current_user, session_user, r.rolsuper, r.rolbypassrls, current_setting('search_path'), split_part(version(), ' on ', 1))
  from pg_roles r where r.rolname = current_user
  union all
  select 3, 1, 'info', 'table ' || c.relname,
         format('owner %s, row level security %s, forced %s, applies to you: %s', pg_get_userbyid(c.relowner),
                c.relrowsecurity, c.relforcerowsecurity,
                c.relrowsecurity and not r.rolsuper and not r.rolbypassrls
                and (c.relforcerowsecurity or not pg_has_role(current_user, c.relowner, 'usage')))
  from pg_class c cross join pg_roles r
  where r.rolname = current_user and c.relnamespace = 'public'::regnamespace
    and c.relname = any (array['access_log', 'handover_notes', 'hub_account_access', 'hub_accounts', 'leadership_roles', 'workspace_settings'])
) x
order by o, o2, section, status;
