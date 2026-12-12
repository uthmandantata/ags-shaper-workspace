-- =====================================================================
-- reset_all.sql: remove everything 001 to 006 created, so you can run
-- 001_core.sql again on a clean database.
--
-- !! This deletes EVERY table, view, function and type in the public
-- !! schema, with all their data: members, projects, meetings, elections.
-- !! There is no undo. Take a backup first if anything in it matters.
--
-- Kept: logins (auth.users), the public schema itself and its grants,
-- extensions (pgcrypto and anything else an extension installed), and
-- everything in Supabase's own schemas (auth, storage, extensions...).
--
-- Before you run it: empty the six buckets from 005_storage.sql in the
-- dashboard (Storage -> photos, knowledge, resources, evidence,
-- applications, elections -> Empty bucket). Deleting file records in SQL
-- would leave the files themselves behind in storage, so this script stops
-- without changing anything if any of those buckets still has files.
--
-- After it: run 001 to 006 again in order. 001 links logins that already
-- exist to new profiles with no access, so make your own account super
-- admin again (README, "Making your own account super admin").
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Stop if the 005 buckets still hold files
-- ---------------------------------------------------------------------
do $$
declare
  v_files bigint;
begin
  select count(*) into v_files
  from storage.objects
  where bucket_id in ('photos', 'knowledge', 'resources', 'evidence', 'applications', 'elections');

  if v_files > 0 then
    raise exception 'Nothing was changed: the storage buckets still hold % file(s). Empty photos, knowledge, resources, evidence, applications and elections in the dashboard (Storage -> bucket -> Empty bucket), then run this again.', v_files;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Storage: the policies and buckets from 005
-- ---------------------------------------------------------------------
drop policy if exists photos_select       on storage.objects;
drop policy if exists photos_insert       on storage.objects;
drop policy if exists photos_update       on storage.objects;
drop policy if exists photos_delete       on storage.objects;
drop policy if exists knowledge_select    on storage.objects;
drop policy if exists knowledge_insert    on storage.objects;
drop policy if exists knowledge_delete    on storage.objects;
drop policy if exists resources_select    on storage.objects;
drop policy if exists resources_insert    on storage.objects;
drop policy if exists resources_delete    on storage.objects;
drop policy if exists evidence_select     on storage.objects;
drop policy if exists evidence_insert     on storage.objects;
drop policy if exists evidence_delete     on storage.objects;
drop policy if exists applications_insert on storage.objects;
drop policy if exists applications_select on storage.objects;
drop policy if exists applications_delete on storage.objects;
drop policy if exists elections_select    on storage.objects;
drop policy if exists elections_insert    on storage.objects;
drop policy if exists elections_update    on storage.objects;
drop policy if exists elections_delete    on storage.objects;

-- Supabase blocks direct deletes from storage tables unless this is set.
-- It only lasts until the end of this transaction. The buckets are empty (step 1).
set local storage.allow_delete_query = 'true';
delete from storage.buckets
where id in ('photos', 'knowledge', 'resources', 'evidence', 'applications', 'elections');

-- ---------------------------------------------------------------------
-- 3. The trigger on auth.users from 001 (the logins themselves stay)
-- ---------------------------------------------------------------------
drop trigger if exists on_auth_user_confirmed on auth.users;

-- ---------------------------------------------------------------------
-- 4. Everything in the public schema, except what an extension owns.
-- Tables take their triggers, policies, indexes and sequences with them.
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  -- Views first, then tables
  for r in
    select c.oid, c.relkind, format('%I.%I', n.nspname, c.relname) as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('v', 'm', 'r', 'p', 'f')
      and not c.relispartition
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
    order by case c.relkind when 'v' then 0 when 'm' then 1 else 2 end, c.relname
  loop
    continue when not exists (select 1 from pg_class where oid = r.oid);  -- already gone with an earlier one
    execute format('drop %s if exists %s cascade',
                   case r.relkind when 'v' then 'view'
                                  when 'm' then 'materialized view'
                                  when 'f' then 'foreign table'
                                  else 'table' end,
                   r.name);
  end loop;

  -- Sequences not owned by a table column
  for r in
    select c.oid, format('%I.%I', n.nspname, c.relname) as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'S'
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  loop
    continue when not exists (select 1 from pg_class where oid = r.oid);
    execute format('drop sequence if exists %s cascade', r.name);
  end loop;

  -- Functions and procedures
  for r in
    select p.oid, p.prokind,
           format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as name
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    continue when not exists (select 1 from pg_proc where oid = r.oid);
    execute format('drop %s if exists %s cascade',
                   case r.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end,
                   r.name);
  end loop;

  -- Types and domains (enums, domains, composite and range types)
  for r in
    select t.oid, t.typtype, format('%I.%I', n.nspname, t.typname) as name
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typtype in ('e', 'd', 'c', 'r')
      and (t.typrelid = 0 or (select relkind from pg_class where oid = t.typrelid) = 'c')
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
  loop
    continue when not exists (select 1 from pg_type where oid = r.oid);
    execute format('drop %s if exists %s cascade',
                   case r.typtype when 'd' then 'domain' else 'type' end,
                   r.name);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Check nothing is left behind
-- ---------------------------------------------------------------------
do $$
declare
  v_left text;
begin
  select string_agg(what, ', ') into v_left
  from (
    select 'table/view ' || c.relname as what
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
    union all
    select 'function ' || p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
    union all
    select 'type ' || t.typname
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype in ('e', 'd', 'c', 'r')
      and (t.typrelid = 0 or (select relkind from pg_class where oid = t.typrelid) = 'c')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
    union all
    select 'trigger ' || tg.tgname || ' on auth.users'
    from pg_trigger tg
    join pg_proc p on p.oid = tg.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
    where tg.tgrelid = 'auth.users'::regclass and n.nspname = 'public'
    union all
    select 'storage policy ' || policyname
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in ('photos_select', 'photos_insert', 'photos_update', 'photos_delete',
                         'knowledge_select', 'knowledge_insert', 'knowledge_delete',
                         'resources_select', 'resources_insert', 'resources_delete',
                         'evidence_select', 'evidence_insert', 'evidence_delete',
                         'applications_insert', 'applications_select', 'applications_delete',
                         'elections_select', 'elections_insert', 'elections_update', 'elections_delete')
    union all
    select 'bucket ' || id
    from storage.buckets
    where id in ('photos', 'knowledge', 'resources', 'evidence', 'applications', 'elections')
  ) x;

  if v_left is not null then
    raise exception 'Reset incomplete, nothing was changed. Still there: %', v_left;
  end if;
end;
$$;

commit;
