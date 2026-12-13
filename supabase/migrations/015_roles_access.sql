-- =====================================================================
-- 015_roles_access.sql: the Roles & access page (design/Access.dc.html)
--   * access_levels, access_areas and access_roles: the legend, the column
--     names and the row names and order of the permissions table, stored
--     as data next to access_matrix (002), so the page reads all of it from
--     the database. Super admins only, like access_matrix.
--   * assign_roles(): a super admin sets one person's workspace role and
--     their committee roles for the current hub year in one go. Picking
--     "super admin" doesn't change the role: it files a request, which the
--     Curator and the Technology lead must both approve (002).
--   * The hub always keeps at least one super admin.
--   * Super admin requests:
--       - nobody approves a request to make themselves a super admin;
--       - no second request for someone who already has one waiting;
--       - the person must still be a current Shaper or admin when the
--         request is approved;
--       - the Elections Chair or observer of a running election can't be
--         proposed (004 already refuses to make them super admins);
--       - the Curator and the Technology lead can see the requests and
--         reject them, even if they aren't super admins themselves;
--       - who rejected is stored, and every approval is written to the
--         access log, not just the final outcome.
--   * access_log_search(): the access log with a search, for super admins.
-- Needs 001-004. Doesn't need 006. Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- The permissions table's labels
-- ---------------------------------------------------------------------
create table if not exists public.access_levels (
  level       text primary key,
  label       text not null,
  description text not null,
  sort_order  smallint not null
);

create table if not exists public.access_areas (
  area       text primary key,
  label      text not null,
  sort_order smallint not null
);

-- 'super_admin' has no rows in access_matrix: can() in 002 gives super admins
-- everything. It is listed here so the page can show its row first.
create table if not exists public.access_roles (
  role_key   text primary key,
  label      text not null,
  sort_order smallint not null
);

insert into public.access_levels (level, label, description, sort_order) values
  ('full',    'Full',    'add, update, delete and change settings', 1),
  ('manage',  'Manage',  'add, update and delete', 2),
  ('edit',    'Edit',    'add and update, no delete', 3),
  ('update',  'Update',  'update existing items, no add or delete', 4),
  ('team',    'Team',    'add, update and delete your committee''s items', 5),
  ('own',     'Own',     'update or delete your own items, such as your profile and updates', 6),
  ('add',     'Add',     'upload a draft; someone with publish rights approves it', 7),
  ('publish', 'Publish', 'push items to the public website', 8),
  ('rsvp',    'RSVP',    'reply to events only', 9),
  ('view',    'View',    'read only', 10)
on conflict (level) do update
  set label = excluded.label, description = excluded.description, sort_order = excluded.sort_order;

insert into public.access_areas (area, label, sort_order) values
  ('resources', 'Resources', 1), ('members', 'Members', 2), ('projects', 'Projects', 3),
  ('recruitment', 'Recruitment', 4), ('events', 'Events', 5), ('meetings', 'Meetings', 6),
  ('impact', 'Impact', 7), ('knowledge', 'Knowledge', 8), ('partners', 'Partners', 9),
  ('money', 'Money', 10), ('settings', 'Settings', 11)
on conflict (area) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.access_roles (role_key, label, sort_order) values
  ('super_admin',                   'Super admin', 1),
  ('admin',                         'Admin', 2),
  ('committee:communications',      'Communications', 3),
  ('committee:secretariat',         'Secretariat', 4),
  ('committee:impact-office',       'Impact Office', 5),
  ('committee:finance',             'Finance', 6),
  ('committee:recruitment',         'Recruitment', 7),
  ('committee:grants-partnerships', 'Grants & Partnerships', 8),
  ('committee:legal',               'Legal', 9),
  ('committee:elections',           'Elections', 10),
  ('lead',                          'Committee lead or co-lead', 11),
  ('shaper',                        'Shaper', 12),
  ('alumni',                        'Alumni', 13)
on conflict (role_key) do update set label = excluded.label, sort_order = excluded.sort_order;

alter table public.access_levels enable row level security;
alter table public.access_areas  enable row level security;
alter table public.access_roles  enable row level security;

drop policy if exists access_levels_select on public.access_levels;
create policy access_levels_select on public.access_levels for select to authenticated
  using (public.is_super_admin());
drop policy if exists access_areas_select on public.access_areas;
create policy access_areas_select on public.access_areas for select to authenticated
  using (public.is_super_admin());
drop policy if exists access_roles_select on public.access_roles;
create policy access_roles_select on public.access_roles for select to authenticated
  using (public.is_super_admin());

revoke all on public.access_levels, public.access_areas, public.access_roles from anon, authenticated;
grant select on public.access_levels, public.access_areas, public.access_roles to authenticated;

-- ---------------------------------------------------------------------
-- Super admin approvers: the Curator (lead of Curatorship) and the
-- Technology lead (lead of Technology & Website), as in approve_super_admin()
-- ---------------------------------------------------------------------
create or replace function public.is_super_admin_approver()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_committee_role('curatorship', array['lead']::public.committee_role[])
      or public.has_committee_role('technology-website', array['lead']::public.committee_role[]);
$$;

alter table public.super_admin_requests add column if not exists rejected_by uuid references public.profiles (id);

drop policy if exists sa_requests_select on public.super_admin_requests;
create policy sa_requests_select on public.super_admin_requests for select to authenticated
  using (public.is_super_admin() or public.is_super_admin_approver());

-- ---------------------------------------------------------------------
-- Requests, approvals and rejections (replace the versions in 002)
-- ---------------------------------------------------------------------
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
  if public.profile_runs_live_election(p_target) then
    raise exception 'The Elections Chair and the independent observer cannot be super admins while an election is running.'
      using errcode = '42501';
  end if;
  if exists (select 1 from public.super_admin_requests where target_profile_id = p_target and status = 'pending') then
    raise exception 'There is already a request waiting to make this person a super admin.';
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
  if v_req.target_profile_id = v_me then
    raise exception 'Nobody approves their own request to become a super admin.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = v_req.target_profile_id and deleted_at is null
                 and workspace_role in ('admin', 'shaper')) then
    raise exception 'This person is no longer a current Shaper or admin. Reject the request instead.';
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
  if not (public.is_super_admin() or public.is_super_admin_approver()) then
    raise exception 'Only super admins, the Curator and the Technology lead can reject this request.' using errcode = '42501';
  end if;
  update public.super_admin_requests
  set status = 'rejected', decided_at = now(), rejected_by = public.current_profile_id()
  where id = p_request and status = 'pending';
  if not found then
    raise exception 'This request is not pending.';
  end if;
end;
$$;

-- The access log for requests: proposed, each approval, and the outcome
-- (replaces the version in 003)
create or replace function public.log_super_admin_request()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_target text;
begin
  select full_name into v_target from public.profiles where id = new.target_profile_id;
  if tg_op = 'INSERT' then
    perform public.log_access('super_admin_proposed', new.target_profile_id,
      format('%s proposed %s as a super admin. Waiting for the Curator and the Technology lead.',
             (select full_name from public.profiles where id = new.requested_by), v_target));
    return null;
  end if;

  if new.curator_approved_by is distinct from old.curator_approved_by and new.curator_approved_by is not null then
    perform public.log_access('super_admin_approval', new.target_profile_id,
      format('%s approved %s as a super admin, as the Curator.',
             (select full_name from public.profiles where id = new.curator_approved_by), v_target));
  end if;
  if new.tech_lead_approved_by is distinct from old.tech_lead_approved_by and new.tech_lead_approved_by is not null then
    perform public.log_access('super_admin_approval', new.target_profile_id,
      format('%s approved %s as a super admin, as the Technology lead.',
             (select full_name from public.profiles where id = new.tech_lead_approved_by), v_target));
  end if;

  if new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.log_access('super_admin_approved', new.target_profile_id,
        format('%s is now a super admin. Proposed by %s, approved by %s (Curator) and %s (Technology lead).', v_target,
               (select full_name from public.profiles where id = new.requested_by),
               (select full_name from public.profiles where id = new.curator_approved_by),
               (select full_name from public.profiles where id = new.tech_lead_approved_by)));
    elsif new.status = 'rejected' then
      perform public.log_access('super_admin_rejected', new.target_profile_id,
        format('%s rejected the request to make %s a super admin.',
               coalesce((select full_name from public.profiles where id = new.rejected_by), 'Someone'), v_target));
    end if;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- The hub always keeps at least one super admin. assign_roles() checks
-- this itself; the trigger covers changes made straight to the table from
-- the app. The SQL editor can still do anything.
-- ---------------------------------------------------------------------
create or replace function public.guard_last_super_admin()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if old.workspace_role = 'super_admin' and old.deleted_at is null
     and (new.workspace_role is distinct from 'super_admin' or new.deleted_at is not null)
     and public.super_admin_count() <= 1 then
    raise exception 'The hub needs at least one super admin. Make someone else a super admin first.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.super_admin_count()
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.profiles where workspace_role = 'super_admin' and deleted_at is null;
$$;

drop trigger if exists profiles_last_super_admin on public.profiles;
create trigger profiles_last_super_admin before update of workspace_role, deleted_at on public.profiles
  for each row execute function public.guard_last_super_admin();

-- ---------------------------------------------------------------------
-- Assign roles: one person's workspace role and committee roles for the
-- current hub year, in one transaction.
--   p_role        'super_admin', 'admin', 'shaper', 'alumni', or null (no access)
--   p_committees  [{"committee_id": "...", "role": "lead", "title": "Curator"}, ...]
--                 the person's full list for this hub year: committees left
--                 out are removed. Earlier hub years are never touched.
-- Returns 'saved', or 'requested' when p_role asked for super admin: the
-- role then stays as it was and a request waits for the Curator and the
-- Technology lead (the committee roles are saved either way).
-- The access log triggers in 003 write every change.
-- ---------------------------------------------------------------------
create or replace function public.assign_roles(p_profile uuid, p_role public.workspace_role, p_committees jsonb default '[]')
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_person  public.profiles;
  v_year    text := public.current_hub_year();
  v_list    jsonb := coalesce(p_committees, '[]'::jsonb);
  v_result  text := 'saved';
  c         jsonb;
  v_ids     uuid[] := '{}';
  v_comm    uuid;
  v_crole   public.committee_role;
  v_title   text;
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins assign roles.' using errcode = '42501';
  end if;

  select * into v_person from public.profiles where id = p_profile and deleted_at is null for update;
  if v_person.id is null then
    raise exception 'That member doesn''t exist or is in the trash.';
  end if;

  if jsonb_typeof(v_list) <> 'array' then
    raise exception 'Committee roles must be a list.';
  end if;
  if jsonb_array_length(v_list) > 0 and (p_role is null or p_role = 'alumni') then
    raise exception 'Alumni and people without access can''t hold committee roles. Remove their committees first.';
  end if;

  -- Check the committee list before changing anything
  for c in select * from jsonb_array_elements(v_list) loop
    begin
      v_comm := (c ->> 'committee_id')::uuid;
      v_crole := coalesce(c ->> 'role', 'member')::public.committee_role;
    exception when others then
      raise exception 'Each committee role needs a committee and one of: member, lead, co-lead, chair.';
    end;
    if v_comm is null or not exists (select 1 from public.committees where id = v_comm and deleted_at is null) then
      raise exception 'One of the committees doesn''t exist.';
    end if;
    if v_comm = any (v_ids) then
      raise exception 'A committee is listed twice. Give each committee one role.';
    end if;
    v_ids := v_ids || v_comm;
  end loop;

  -- Workspace role
  if p_role is distinct from v_person.workspace_role then
    if p_role = 'super_admin' then
      perform public.request_super_admin(p_profile);
      v_result := 'requested';
    else
      if v_person.workspace_role = 'super_admin' and public.super_admin_count() <= 1 then
        raise exception 'The hub needs at least one super admin. Make someone else a super admin first.' using errcode = '42501';
      end if;
      update public.profiles set workspace_role = p_role where id = p_profile;
    end if;
  end if;

  -- Committee roles for this hub year
  delete from public.committee_memberships
  where profile_id = p_profile and hub_year = v_year and not (committee_id = any (v_ids));

  for c in select * from jsonb_array_elements(v_list) loop
    v_comm := (c ->> 'committee_id')::uuid;
    v_crole := coalesce(c ->> 'role', 'member')::public.committee_role;
    v_title := nullif(btrim(coalesce(c ->> 'title', '')), '');
    insert into public.committee_memberships as m (profile_id, committee_id, role, title, hub_year)
    values (p_profile, v_comm, v_crole, v_title, v_year)
    on conflict (profile_id, committee_id, hub_year) do update
      set role = excluded.role, title = excluded.title
      where m.role is distinct from excluded.role or m.title is distinct from excluded.title;
  end loop;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- The access log with a search (super admins only). Matches the entry's
-- text, the kind of change, and the names of who did it and who it was
-- about. Newest first; pass the last id shown as p_before for the next page.
-- ---------------------------------------------------------------------
create or replace function public.access_log_search(p_query text default null, p_before bigint default null, p_limit integer default 50)
returns table (id bigint, at timestamptz, action text, details text, actor_name text, subject_name text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_q text := lower(nullif(btrim(coalesce(p_query, '')), ''));
begin
  if not public.is_super_admin() then
    raise exception 'Only super admins see the access log.' using errcode = '42501';
  end if;
  return query
    select l.id, l.at, l.action, l.details, a.full_name, s.full_name
    from public.access_log l
    left join public.profiles a on a.id = l.actor_id
    left join public.profiles s on s.id = l.subject_id
    where (p_before is null or l.id < p_before)
      and (v_q is null
           or position(v_q in lower(l.details)) > 0
           or position(v_q in lower(replace(l.action, '_', ' '))) > 0
           or position(v_q in lower(coalesce(a.full_name, ''))) > 0
           or position(v_q in lower(coalesce(s.full_name, ''))) > 0)
    order by l.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- ---------------------------------------------------------------------
-- Rights: signed-in people only (each function checks who may use it)
-- ---------------------------------------------------------------------
revoke execute on function public.is_super_admin_approver() from public, anon;
grant execute on function public.is_super_admin_approver() to authenticated;
revoke execute on function public.super_admin_count() from public, anon;
grant execute on function public.super_admin_count() to authenticated;
revoke execute on function public.guard_last_super_admin() from public, anon;
grant execute on function public.guard_last_super_admin() to authenticated;
revoke execute on function public.request_super_admin(uuid) from public, anon;
grant execute on function public.request_super_admin(uuid) to authenticated;
revoke execute on function public.approve_super_admin(uuid) from public, anon;
grant execute on function public.approve_super_admin(uuid) to authenticated;
revoke execute on function public.reject_super_admin(uuid) from public, anon;
grant execute on function public.reject_super_admin(uuid) to authenticated;
revoke execute on function public.log_super_admin_request() from public, anon;
grant execute on function public.log_super_admin_request() to authenticated;
revoke execute on function public.assign_roles(uuid, public.workspace_role, jsonb) from public, anon;
grant execute on function public.assign_roles(uuid, public.workspace_role, jsonb) to authenticated;
revoke execute on function public.access_log_search(text, bigint, integer) from public, anon;
grant execute on function public.access_log_search(text, bigint, integer) to authenticated;
