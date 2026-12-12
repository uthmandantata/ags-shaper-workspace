-- =====================================================================
-- 002_access.sql: who can see and do what
-- Helper functions, the permissions table from design/Access.dc.html,
-- the trash rules, super admin approvals, and row level security for the
-- tables in 001. Module tables get their rules in 003, elections in 004.
--
-- Permission levels (from the design):
--   full     add, update, delete and change settings
--   manage   add, update, delete
--   edit     add and update, no delete
--   team     add, update and delete your committee's items
--   own      update or delete your own items
--   add      upload a draft; someone with publish rights approves it
--   publish  push items to the public website
--   rsvp     reply to events only
--   view     read only
--   (no row) hidden
-- "Delete" always means "move to the trash" (deleted_at). Only super admins
-- delete for good. Rights add up across every role a person holds, and
-- committee rights only count for the current hub year.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Who is signed in
-- ---------------------------------------------------------------------
create or replace function public.current_profile_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.profiles
  where user_id = auth.uid() and deleted_at is null
  limit 1;
$$;

create or replace function public.my_workspace_role()
returns public.workspace_role
language sql stable security definer set search_path = ''
as $$
  select workspace_role from public.profiles
  where user_id = auth.uid() and deleted_at is null
  limit 1;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.my_workspace_role() = 'super_admin', false);
$$;

-- Admin or above. Super admins can do everything admins can do.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.my_workspace_role() in ('admin', 'super_admin'), false);
$$;

-- A current member of the hub (not alumni, not waiting for access)
create or replace function public.is_current_shaper()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.my_workspace_role() in ('super_admin', 'admin', 'shaper'), false);
$$;

-- Anyone with workspace access, including alumni
create or replace function public.is_member()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.my_workspace_role() is not null;
$$;

-- Does the signed-in person hold a role in this committee this hub year?
-- p_roles NULL means any role, including plain member.
create or replace function public.has_committee_role(
  p_committee_slug text,
  p_roles public.committee_role[] default null
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1
    from public.committee_memberships m
    join public.committees c on c.id = m.committee_id and c.deleted_at is null
    where m.profile_id = public.current_profile_id()
      and m.hub_year = public.current_hub_year()
      and c.slug = p_committee_slug
      and (p_roles is null or m.role = any (p_roles))
  );
$$;

-- Is the signed-in person a lead, co-lead or chair of this committee this year?
create or replace function public.is_lead_of(p_committee uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.committee_memberships m
    where m.profile_id = public.current_profile_id()
      and m.committee_id = p_committee
      and m.hub_year = public.current_hub_year()
      and m.role in ('lead', 'co-lead', 'chair')
  );
$$;

create or replace function public.is_lead_of_any()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.committee_memberships m
    where m.profile_id = public.current_profile_id()
      and m.hub_year = public.current_hub_year()
      and m.role in ('lead', 'co-lead', 'chair')
  );
$$;

-- Does the signed-in person lead a committee that this member sits on?
create or replace function public.leads_member(p_profile uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.committee_memberships theirs
    where theirs.profile_id = p_profile
      and theirs.hub_year = public.current_hub_year()
      and public.is_lead_of(theirs.committee_id)
  );
$$;

-- "The Curators": the Curator (lead of Curatorship) and the Vice Curator (co-lead)
create or replace function public.is_curator()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_committee_role('curatorship', array['lead', 'co-lead']::public.committee_role[]);
$$;

-- True when the change is made from the SQL editor, the service role, or
-- inside one of this project's own security definer functions, rather than
-- directly by a signed-in user through the app. Must stay SECURITY INVOKER.
create or replace function public.is_trusted_session()
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select current_user not in ('authenticated', 'anon');
$$;

-- ---------------------------------------------------------------------
-- The permissions table from design/Access.dc.html, stored as data.
-- role_key is 'admin', 'committee:<slug>', 'lead', 'shaper' or 'alumni'.
-- Super admins are not listed: they can do everything (except see election
-- data while an election is running, and applicant details: see 003/004).
-- ---------------------------------------------------------------------
create table public.access_matrix (
  role_key text not null,
  area     text not null check (area in ('resources', 'members', 'projects', 'recruitment', 'events', 'meetings',
                                         'impact', 'knowledge', 'partners', 'money', 'settings')),
  level    text not null check (level in ('full', 'manage', 'edit', 'team', 'own', 'add', 'publish', 'rsvp', 'view')),
  primary key (role_key, area)
);

insert into public.access_matrix (role_key, area, level) values
  -- Admin: Pauline Aimi Okoeguale, Ali Lawan, Saraya Yaduma
  ('admin', 'resources', 'manage'), ('admin', 'members', 'manage'), ('admin', 'projects', 'manage'),
  ('admin', 'recruitment', 'view'), ('admin', 'events', 'manage'), ('admin', 'meetings', 'manage'),
  ('admin', 'impact', 'manage'), ('admin', 'knowledge', 'manage'), ('admin', 'partners', 'manage'),
  ('admin', 'money', 'view'), ('admin', 'settings', 'view'),
  -- Communications
  ('committee:communications', 'resources', 'manage'), ('committee:communications', 'members', 'view'),
  ('committee:communications', 'projects', 'view'), ('committee:communications', 'events', 'publish'),
  ('committee:communications', 'meetings', 'view'), ('committee:communications', 'impact', 'edit'),
  ('committee:communications', 'knowledge', 'publish'), ('committee:communications', 'partners', 'view'),
  -- Secretariat
  ('committee:secretariat', 'resources', 'view'), ('committee:secretariat', 'members', 'manage'),
  ('committee:secretariat', 'projects', 'view'), ('committee:secretariat', 'events', 'manage'),
  ('committee:secretariat', 'meetings', 'full'), ('committee:secretariat', 'impact', 'view'),
  ('committee:secretariat', 'knowledge', 'manage'), ('committee:secretariat', 'partners', 'view'),
  -- Impact Office
  ('committee:impact-office', 'resources', 'manage'), ('committee:impact-office', 'members', 'view'),
  ('committee:impact-office', 'projects', 'manage'), ('committee:impact-office', 'events', 'view'),
  ('committee:impact-office', 'meetings', 'edit'), ('committee:impact-office', 'impact', 'full'),
  ('committee:impact-office', 'knowledge', 'manage'), ('committee:impact-office', 'partners', 'view'),
  ('committee:impact-office', 'money', 'view'),
  -- Finance
  ('committee:finance', 'resources', 'view'), ('committee:finance', 'members', 'view'),
  ('committee:finance', 'projects', 'view'), ('committee:finance', 'events', 'view'),
  ('committee:finance', 'meetings', 'view'), ('committee:finance', 'impact', 'view'),
  ('committee:finance', 'knowledge', 'edit'), ('committee:finance', 'partners', 'view'),
  ('committee:finance', 'money', 'full'),
  -- Recruitment
  ('committee:recruitment', 'resources', 'view'), ('committee:recruitment', 'members', 'view'),
  ('committee:recruitment', 'projects', 'view'), ('committee:recruitment', 'recruitment', 'full'),
  ('committee:recruitment', 'events', 'edit'), ('committee:recruitment', 'meetings', 'view'),
  ('committee:recruitment', 'impact', 'view'), ('committee:recruitment', 'knowledge', 'edit'),
  -- Grants & Partnerships
  ('committee:grants-partnerships', 'resources', 'view'), ('committee:grants-partnerships', 'members', 'view'),
  ('committee:grants-partnerships', 'projects', 'edit'), ('committee:grants-partnerships', 'events', 'view'),
  ('committee:grants-partnerships', 'meetings', 'view'), ('committee:grants-partnerships', 'impact', 'view'),
  ('committee:grants-partnerships', 'knowledge', 'edit'), ('committee:grants-partnerships', 'partners', 'full'),
  ('committee:grants-partnerships', 'money', 'view'),
  -- Legal
  ('committee:legal', 'resources', 'view'), ('committee:legal', 'members', 'view'),
  ('committee:legal', 'projects', 'view'), ('committee:legal', 'events', 'view'),
  ('committee:legal', 'meetings', 'view'), ('committee:legal', 'impact', 'view'),
  ('committee:legal', 'knowledge', 'manage'), ('committee:legal', 'partners', 'manage'),
  -- Elections (election settings themselves are handled in 004)
  ('committee:elections', 'resources', 'view'), ('committee:elections', 'members', 'edit'),
  ('committee:elections', 'projects', 'view'), ('committee:elections', 'events', 'edit'),
  ('committee:elections', 'meetings', 'view'), ('committee:elections', 'impact', 'view'),
  ('committee:elections', 'knowledge', 'edit'), ('committee:elections', 'settings', 'team'),
  -- Committee lead or co-lead (leads of all 19 committees)
  ('lead', 'resources', 'add'), ('lead', 'members', 'team'), ('lead', 'projects', 'team'),
  ('lead', 'events', 'team'), ('lead', 'meetings', 'team'), ('lead', 'impact', 'team'),
  ('lead', 'knowledge', 'edit'), ('lead', 'partners', 'view'), ('lead', 'money', 'own'),
  -- Shaper (all current members)
  ('shaper', 'resources', 'view'), ('shaper', 'members', 'own'), ('shaper', 'projects', 'own'),
  ('shaper', 'events', 'rsvp'), ('shaper', 'meetings', 'own'), ('shaper', 'impact', 'own'),
  ('shaper', 'knowledge', 'add'), ('shaper', 'money', 'own'),
  -- Alumni (past Shapers): read only
  ('alumni', 'resources', 'view'), ('alumni', 'members', 'view'), ('alumni', 'events', 'rsvp'),
  ('alumni', 'impact', 'view'), ('alumni', 'knowledge', 'view');

-- Every role key the signed-in person holds right now
create or replace function public.my_role_keys()
returns text[]
language sql stable security definer set search_path = ''
as $$
  with me as (
    select id, workspace_role from public.profiles
    where user_id = auth.uid() and deleted_at is null
    limit 1
  )
  select coalesce(array_agg(k), '{}'::text[]) from (
    select 'admin' as k from me where workspace_role = 'admin'
    union all
    select 'shaper' from me where workspace_role in ('super_admin', 'admin', 'shaper')
    union all
    select 'alumni' from me where workspace_role = 'alumni'
    union all
    select 'lead' from me
    where workspace_role in ('super_admin', 'admin', 'shaper')
      and exists (select 1 from public.committee_memberships m
                  where m.profile_id = me.id and m.hub_year = public.current_hub_year()
                    and m.role in ('lead', 'co-lead', 'chair'))
    union all
    select distinct 'committee:' || c.slug
    from me
    join public.committee_memberships m on m.profile_id = me.id and m.hub_year = public.current_hub_year()
    join public.committees c on c.id = m.committee_id and c.deleted_at is null
    where me.workspace_role in ('super_admin', 'admin', 'shaper')
  ) keys;
$$;

-- Does one permission level allow this action on this row?
create or replace function public.level_allows(
  p_level text, p_area text, p_action text, p_committee uuid, p_owner uuid
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(case p_level
    when 'full'    then true
    when 'manage'  then p_action in ('view', 'add', 'update', 'delete')
    when 'edit'    then p_action in ('view', 'add', 'update')
    when 'team'    then p_action = 'view'
                     or (p_action in ('add', 'update', 'delete') and p_committee is not null and public.is_lead_of(p_committee))
    when 'own'     then case
                          when p_action = 'view' then (p_area <> 'money' or p_owner = public.current_profile_id())
                          when p_action in ('add', 'update', 'delete') then p_owner = public.current_profile_id()
                          else false
                        end
    when 'add'     then p_action in ('view', 'add')
    when 'publish' then p_action in ('view', 'publish')
    when 'rsvp'    then p_action in ('view', 'rsvp')
    when 'view'    then p_action = 'view'
    else false
  end, false);
$$;

-- The main check used by row level security.
--   p_area      one of the access_matrix areas
--   p_action    'view', 'add', 'update', 'delete', 'publish', 'rsvp' or 'settings'
--   p_committee the committee the row belongs to (for "team" rights)
--   p_owner     the profile that owns the row (for "own" rights)
create or replace function public.can(
  p_area text, p_action text, p_committee uuid default null, p_owner uuid default null
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when public.current_profile_id() is null then false
    when public.is_super_admin() then true
    -- Admins "approve uploads and website changes"
    when p_action = 'publish' and public.is_admin() then true
    else exists (
      select 1 from public.access_matrix am
      where am.area = p_area
        and am.role_key = any (public.my_role_keys())
        and public.level_allows(am.level, p_area, p_action, p_committee, p_owner)
    )
  end;
$$;

-- ---------------------------------------------------------------------
-- Trash
-- Moving a row to or from the trash is an update of deleted_at. This
-- trigger checks the person has delete rights for that row. 003 replaces
-- can_trash() with a version that knows every module table.
-- ---------------------------------------------------------------------
create or replace function public.can_trash(p_table text, r jsonb)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return case p_table
    when 'profiles'   then public.can('members', 'delete', null, (r ->> 'id')::uuid)
    when 'committees' then public.is_super_admin()
    else false
  end;
end;
$$;

create or replace function public.guard_row_changes()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.deleted_at is distinct from old.deleted_at then
    if not public.is_trusted_session() and not public.can_trash(tg_table_name, to_jsonb(new)) then
      raise exception 'You do not have permission to move this item to or from the trash.' using errcode = '42501';
    end if;
    new.deleted_by := case when new.deleted_at is null then null else public.current_profile_id() end;
  end if;
  return new;
end;
$$;

-- For tables without a trash column
create or replace function public.touch_updated_at()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_row_changes();
create trigger committees_guard before update on public.committees
  for each row execute function public.guard_row_changes();
create trigger profile_contacts_touch before update on public.profile_contacts
  for each row execute function public.touch_updated_at();
create trigger committee_memberships_touch before update on public.committee_memberships
  for each row execute function public.touch_updated_at();
create trigger workspace_settings_touch before update on public.workspace_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Role changes: only super admins assign roles, and nobody becomes a
-- super admin without approval from both the Curator and the Technology lead.
-- ---------------------------------------------------------------------
create or replace function public.guard_profile_roles()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is not null then
      raise exception 'Logins are linked to profiles automatically.' using errcode = '42501';
    end if;
    if new.workspace_role is not null and new.workspace_role <> 'shaper' and not public.is_super_admin() then
      raise exception 'Only super admins assign roles. Add the member as a Shaper.' using errcode = '42501';
    end if;
    if new.workspace_role = 'super_admin' then
      raise exception 'Making someone a super admin needs the Curator and the Technology lead. Use request_super_admin().' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception 'Logins are linked to profiles automatically.' using errcode = '42501';
  end if;

  if new.workspace_role is distinct from old.workspace_role then
    if not public.is_super_admin() then
      raise exception 'Only super admins assign roles.' using errcode = '42501';
    end if;
    if new.workspace_role = 'super_admin' then
      raise exception 'Making someone a super admin needs the Curator and the Technology lead. Use request_super_admin().' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger profiles_roles_guard before insert or update on public.profiles
  for each row execute function public.guard_profile_roles();

create table public.super_admin_requests (
  id                     uuid primary key default gen_random_uuid(),
  target_profile_id      uuid not null references public.profiles (id) on delete cascade,
  requested_by           uuid not null references public.profiles (id),
  curator_approved_by    uuid references public.profiles (id),
  tech_lead_approved_by  uuid references public.profiles (id),
  status                 text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at             timestamptz not null default now(),
  decided_at             timestamptz,
  check (curator_approved_by is null or tech_lead_approved_by is null or curator_approved_by <> tech_lead_approved_by)
);

-- Any super admin can propose; the Curator and the Technology lead must both approve.
create or replace function public.request_super_admin(p_target uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can propose a new super admin.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_target and deleted_at is null
                 and workspace_role in ('admin', 'shaper')) then
    raise exception 'Only a current Shaper or admin can be made a super admin.';
  end if;
  insert into public.super_admin_requests (target_profile_id, requested_by)
  values (p_target, public.current_profile_id())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.approve_super_admin(p_request uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_req public.super_admin_requests;
  v_me uuid := public.current_profile_id();
  v_is_curator boolean := public.has_committee_role('curatorship', array['lead']::public.committee_role[]);
  v_is_tech boolean := public.has_committee_role('technology-website', array['lead']::public.committee_role[]);
begin
  select * into v_req from public.super_admin_requests where id = p_request for update;
  if v_req.id is null or v_req.status <> 'pending' then
    raise exception 'This request is not pending.';
  end if;

  if v_is_curator and v_req.curator_approved_by is null and v_req.tech_lead_approved_by is distinct from v_me then
    update public.super_admin_requests set curator_approved_by = v_me where id = p_request;
  elsif v_is_tech and v_req.tech_lead_approved_by is null and v_req.curator_approved_by is distinct from v_me then
    update public.super_admin_requests set tech_lead_approved_by = v_me where id = p_request;
  else
    raise exception 'Only the Curator and the Technology lead can approve, and they must be two different people.' using errcode = '42501';
  end if;

  select * into v_req from public.super_admin_requests where id = p_request;
  if v_req.curator_approved_by is not null and v_req.tech_lead_approved_by is not null then
    update public.profiles set workspace_role = 'super_admin' where id = v_req.target_profile_id;
    update public.super_admin_requests set status = 'approved', decided_at = now() where id = p_request;
    return 'approved';
  end if;
  return 'waiting for second approval';
end;
$$;

create or replace function public.reject_super_admin(p_request uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins can reject this request.' using errcode = '42501';
  end if;
  update public.super_admin_requests set status = 'rejected', decided_at = now()
  where id = p_request and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------------
-- Row level security for the tables in 001 and above
-- ---------------------------------------------------------------------
alter table public.workspace_settings    enable row level security;
alter table public.profiles              enable row level security;
alter table public.profile_contacts      enable row level security;
alter table public.committees            enable row level security;
alter table public.committee_memberships enable row level security;
alter table public.access_matrix         enable row level security;
alter table public.super_admin_requests  enable row level security;

-- Settings: super admins change them, admins (and the Elections committee) can view.
-- Everyone can read the current hub year through current_hub_year().
create policy settings_select on public.workspace_settings for select to authenticated
  using (public.can('settings', 'view'));
create policy settings_update on public.workspace_settings for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- Profiles: every member (alumni too) sees the member list. You can always see
-- and edit your own profile. Members managers (admins, Secretariat; Elections
-- can edit) add and update anyone; committee leads update their own members.
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = public.current_profile_id()
    or (public.can('members', 'view')
        and (deleted_at is null or public.can('members', 'delete', null, id)))
  );
create policy profiles_insert on public.profiles for insert to authenticated
  with check (public.can('members', 'add'));
create policy profiles_update on public.profiles for update to authenticated
  using (public.can('members', 'update', null, id) or public.can('members', 'delete', null, id) or public.leads_member(id))
  with check (public.can('members', 'update', null, id) or public.can('members', 'delete', null, id) or public.leads_member(id));
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.is_super_admin());

-- Contact details: current Shapers only. Never alumni or the public.
create policy contacts_select on public.profile_contacts for select to authenticated
  using (profile_id = public.current_profile_id() or public.is_current_shaper());
create policy contacts_insert on public.profile_contacts for insert to authenticated
  with check (profile_id = public.current_profile_id() or public.can('members', 'update', null, profile_id)
              or public.leads_member(profile_id));
create policy contacts_update on public.profile_contacts for update to authenticated
  using (profile_id = public.current_profile_id() or public.can('members', 'update', null, profile_id)
         or public.leads_member(profile_id))
  with check (profile_id = public.current_profile_id() or public.can('members', 'update', null, profile_id)
              or public.leads_member(profile_id));
create policy contacts_delete on public.profile_contacts for delete to authenticated
  using (public.is_super_admin());

-- Committees and memberships: everyone with access can see them.
-- Only super admins assign roles and committees.
create policy committees_select on public.committees for select to authenticated
  using (public.is_member() and (deleted_at is null or public.is_super_admin()));
create policy committees_insert on public.committees for insert to authenticated
  with check (public.is_super_admin());
create policy committees_update on public.committees for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy committees_delete on public.committees for delete to authenticated
  using (public.is_super_admin());

create policy memberships_select on public.committee_memberships for select to authenticated
  using (public.is_member());
create policy memberships_insert on public.committee_memberships for insert to authenticated
  with check (public.is_super_admin());
create policy memberships_update on public.committee_memberships for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy memberships_delete on public.committee_memberships for delete to authenticated
  using (public.is_super_admin());

-- The permissions table: "Super admins only" (design/Access.dc.html)
create policy matrix_select on public.access_matrix for select to authenticated
  using (public.is_super_admin());
create policy matrix_insert on public.access_matrix for insert to authenticated
  with check (public.is_super_admin());
create policy matrix_update on public.access_matrix for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
create policy matrix_delete on public.access_matrix for delete to authenticated
  using (public.is_super_admin());

-- Super admin requests: super admins can see them; changes only through the functions above
create policy sa_requests_select on public.super_admin_requests for select to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Grants. Row level security above decides which rows; these decide which
-- tables and functions the app may touch at all. The public (anon) gets nothing here.
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.super_admin_requests from authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
