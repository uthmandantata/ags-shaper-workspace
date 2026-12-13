-- =====================================================================
-- 009_knowledge_approvers.sql: who approves knowledge base uploads
-- The hub's rule (13 Dec 2026): only admins, super admins, the Secretariat,
-- and the Communications lead and co-lead approve uploads. Other
-- Communications members, the Impact Office and Legal no longer do.
-- can_approve_knowledge() decides everything that follows from it: the
-- approval queue (seeing other people's pending uploads, and their files in
-- the knowledge bucket), approving, and declining (008).
-- Needs 001-003 and 008. Safe to run more than once.
-- =====================================================================

create or replace function public.can_approve_knowledge()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin()
      or public.has_committee_role('secretariat')
      or public.has_committee_role('communications', array['lead', 'co-lead']::public.committee_role[]);
$$;

-- Same as 008, with a message that names the approvers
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
      raise exception 'Only admins, the Secretariat and the Communications lead and co-lead approve uploads.' using errcode = '42501';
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
