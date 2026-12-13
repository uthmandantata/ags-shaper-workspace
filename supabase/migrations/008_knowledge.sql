-- =====================================================================
-- 008_knowledge.sql: the knowledge base page (design/Knowledge.dc.html)
--   * Nobody approves their own upload. Communications members hold
--     "publish" on the knowledge base but only "add" for their own uploads,
--     so their uploads wait like any Shaper's, and another approver has to
--     approve them.
--   * decline_knowledge_file(): anyone who approves uploads can turn one
--     down, which moves it to the trash. Communications approves but has no
--     delete rights, so it couldn't decline before.
--   * The "On website" switch: knowledge_to_website() adds an approved PDF
--     or Word file to Website resources as a draft (it never goes live
--     directly), and knowledge_off_website() moves that resource to the
--     trash. Only people with "publish" on the knowledge base (Communications,
--     admins, super admins), and only for resource types they can publish.
--   * Those people can upload the website copy of the file into the
--     resources bucket. Admins couldn't before (they publish resources but
--     don't add them).
-- Needs 001-005 and 007. Safe to run more than once.
-- =====================================================================

-- Same as 003, plus: an upload can't be approved by the person who uploaded it
create or replace function public.guard_knowledge_file()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if public.can('knowledge', 'update') then
      new.status := 'approved';
      new.approved_by := public.current_profile_id();
      new.approved_at := now();
    else
      new.status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if not public.can_approve_knowledge() then
      raise exception 'Only people with publish or manage rights can approve uploads.' using errcode = '42501';
    end if;
    if new.status = 'approved' and old.uploaded_by = public.current_profile_id() then
      raise exception 'You can''t approve your own upload. Another approver has to.' using errcode = '42501';
    end if;
    new.approved_by := case when new.status = 'approved' then public.current_profile_id() end;
    new.approved_at := case when new.status = 'approved' then now() end;
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;

-- Turn down an upload that is waiting for approval: it moves to the trash
create or replace function public.decline_knowledge_file(p_file uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_current_shaper() or not public.can_approve_knowledge() then
    raise exception 'Only people who approve uploads can decline them.' using errcode = '42501';
  end if;
  update public.knowledge_files
  set deleted_at = now()
  where id = p_file and status = 'pending' and deleted_at is null;
  if not found then
    raise exception 'That upload is no longer waiting for approval.' using errcode = 'P0002';
  end if;
end;
$$;

-- The "On website" switch, turned on. The app first copies the file into
-- the caller's own folder in the resources bucket (p_file_path), because
-- knowledge files are private and the website reads the public bucket.
-- Creates a draft; someone with publish rights for the type puts it live
-- from Website resources.
create or replace function public.knowledge_to_website(
  p_file uuid, p_type text, p_title text, p_description text, p_file_path text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me   uuid := public.current_profile_id();
  v_file public.knowledge_files;
  v_ext  text;
  v_id   uuid;
begin
  if v_me is null or not public.is_current_shaper() or not public.can('knowledge', 'publish') then
    raise exception 'Only people who publish to the website can put knowledge base files on it.' using errcode = '42501';
  end if;
  if p_type is null or not public.resource_can(p_type, 'publish') then
    raise exception 'You can''t publish this type of website resource.' using errcode = '42501';
  end if;

  select * into v_file from public.knowledge_files
  where id = p_file and status = 'approved' and deleted_at is null;
  if not found then
    raise exception 'That file isn''t in the knowledge base, or is still waiting for approval.' using errcode = 'P0002';
  end if;
  if v_file.file_type not in ('pdf', 'doc') then
    raise exception 'Only PDF and Word files can go on the website.' using errcode = '22023';
  end if;
  if exists (select 1 from public.website_resources r where r.knowledge_file_id = p_file and r.deleted_at is null) then
    raise exception 'This file is already in Website resources.' using errcode = '23505';
  end if;

  v_ext := lower(substring(coalesce(p_file_path, '') from '\.([A-Za-z0-9]+)$'));
  if v_ext is null or v_ext not in ('pdf', 'doc', 'docx') then
    raise exception 'Only PDF and Word files can go on the website.' using errcode = '22023';
  end if;
  if not public.is_my_folder(p_file_path) then
    raise exception 'The website copy must be in your own folder of the resources bucket.' using errcode = '42501';
  end if;

  insert into public.website_resources (type, title, description, file_path, file_type, status,
                                        knowledge_file_id, project_id, created_by, updated_by)
  values (p_type, coalesce(nullif(btrim(p_title), ''), v_file.title), nullif(btrim(p_description), ''),
          p_file_path, v_ext, 'draft', v_file.id, v_file.project_id, v_me, v_me)
  returning id into v_id;
  return v_id;
end;
$$;

-- The "On website" switch, turned off: the file's website resource moves to
-- the trash (which also takes it off the public site if it was live).
create or replace function public.knowledge_off_website(p_file uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_current_shaper() or not public.can('knowledge', 'publish') then
    raise exception 'Only people who publish to the website can take knowledge base files off it.' using errcode = '42501';
  end if;
  if exists (select 1 from public.website_resources r
             where r.knowledge_file_id = p_file and r.deleted_at is null
               and not public.resource_can(r.type, 'publish')) then
    raise exception 'You can''t take this type of website resource down.' using errcode = '42501';
  end if;
  update public.website_resources
  set deleted_at = now(), updated_by = public.current_profile_id()
  where knowledge_file_id = p_file and deleted_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Same as 005, plus people with "publish" on the knowledge base, who upload
-- the website copy of a knowledge file
drop policy if exists resources_insert on storage.objects;
create policy resources_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'resources' and public.is_my_folder(name)
              and (public.resource_can('newsletter', 'add') or public.resource_can('project_report', 'add')
                   or public.resource_can('annual_report', 'add') or public.can('knowledge', 'publish')));

-- Signed-in people only, like every other function (003)
revoke execute on function public.decline_knowledge_file(uuid) from public, anon;
revoke execute on function public.knowledge_to_website(uuid, text, text, text, text) from public, anon;
revoke execute on function public.knowledge_off_website(uuid) from public, anon;
grant execute on function public.decline_knowledge_file(uuid) to authenticated;
grant execute on function public.knowledge_to_website(uuid, text, text, text, text) to authenticated;
grant execute on function public.knowledge_off_website(uuid) to authenticated;
