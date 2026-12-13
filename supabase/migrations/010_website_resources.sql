-- =====================================================================
-- 010_website_resources.sql: the Website resources page (design/Website.dc.html)
--   * Admins add, update, delete and publish every type of website
--     resource. design/Access.dc.html gives admins "Add, update and delete
--     across the workspace and website resources"; 003 only let them
--     publish and delete.
--   * public_resources(): the live resources, for the public website's
--     Resources page. Anyone can call it, signed in or not. It returns only
--     the columns the public page needs.
-- Needs 001-003. Safe to run more than once.
-- =====================================================================

-- Same as 003, plus: admins can do everything with every type
create or replace function public.resource_can(p_type text, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when public.current_profile_id() is null then false
    when public.is_super_admin() then true
    when public.is_admin() and p_type in ('newsletter', 'project_report', 'annual_report', 'other')
         and p_action in ('add', 'update', 'delete', 'publish') then true
    when p_type in ('newsletter', 'other') then case p_action
      when 'add'     then public.has_committee_role('communications')
      when 'update'  then public.has_committee_role('communications')
      when 'delete'  then public.has_committee_role('communications')
      when 'publish' then public.has_committee_role('communications')
      else false end
    when p_type = 'project_report' then case p_action
      when 'add'     then public.has_committee_role('impact-office') or public.is_lead_of_any()   -- leads: as a draft
      when 'update'  then public.has_committee_role('impact-office')
      when 'delete'  then public.has_committee_role('impact-office')
      when 'publish' then public.has_committee_role('impact-office') or public.has_committee_role('communications')
      else false end
    when p_type = 'annual_report' then case p_action
      when 'add'     then public.has_committee_role('impact-office')
      when 'update'  then public.has_committee_role('impact-office')
      else false end                                                    -- delete and publish: admins, above
    else false
  end;
$$;

-- The public Resources page: live resources only, newest first. Pass a type
-- ('newsletter', 'project_report', 'annual_report' or 'other') to get one
-- kind. file_path and cover_path are paths in the public "resources" bucket:
--   <project url>/storage/v1/object/public/resources/<path>
create or replace function public.public_resources(p_type text default null)
returns table (
  id           uuid,
  type         text,
  title        text,
  description  text,
  file_path    text,
  file_type    text,
  cover_path   text,
  published_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.type, r.title, r.description, r.file_path, r.file_type, r.cover_path, r.published_at
  from public.website_resources r
  where r.status = 'live'
    and r.deleted_at is null
    and r.file_path is not null
    and (p_type is null or r.type = p_type)
  order by r.published_at desc nulls last, r.title;
$$;

revoke execute on function public.public_resources(text) from public;
grant execute on function public.public_resources(text) to anon, authenticated;
