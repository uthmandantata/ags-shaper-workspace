-- =====================================================================
-- 007_meeting_rights.sql: who can create meetings
-- The hub's rule (13 Dec 2026): only the Secretariat, admins, super admins
-- and committee leads create meetings. Leads create meetings for their
-- own committee.
--   * Shapers go from "own" to "view" on meetings. They still read every
--     meeting, and can tick off or delete action items they own or created
--     (task_allowed() in 003 checks that before the permissions table).
--     Whoever takes a meeting's notes can still update that meeting
--     (meeting_right() in 003).
--   * The Impact Office goes from "edit" (add and update) to a new level,
--     "update": it can edit existing meetings but not create them.
-- Needs 001-003. Safe to run more than once.
-- =====================================================================

-- The new "update" level: read, and update existing rows. No add, no delete.
alter table public.access_matrix drop constraint if exists access_matrix_level_check;
alter table public.access_matrix add constraint access_matrix_level_check
  check (level in ('full', 'manage', 'edit', 'update', 'team', 'own', 'add', 'publish', 'rsvp', 'view'));

-- Same as 002, plus the "update" level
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
    when 'update'  then p_action in ('view', 'update')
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

update public.access_matrix set level = 'view'
where role_key = 'shaper' and area = 'meetings';

update public.access_matrix set level = 'update'
where role_key = 'committee:impact-office' and area = 'meetings';

-- Shows the meeting rights after the change
select role_key, level from public.access_matrix where area = 'meetings' order by role_key;
