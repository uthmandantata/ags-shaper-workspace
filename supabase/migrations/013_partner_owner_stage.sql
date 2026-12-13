-- =====================================================================
-- 013_partner_owner_stage.sql: relationship owners also change the stage
--   * A partner's relationship owner whose roles only give "view" (or no
--     rights) on partners can now change its stage (prospect, in talks,
--     committed, active, past), as well as log contacts and set the
--     follow-up (011). Everything else (name, owner, contact, links,
--     agreement) still needs "update" on partners: admins, super admins,
--     Grants & Partnerships and Legal.
-- Needs 011. Doesn't need 006. Safe to run more than once.
-- =====================================================================

-- Same as 011, with stage added to what the owner may change
create or replace function public.guard_partner_owner_changes()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() or public.can('partners', 'update') or public.can('partners', 'delete') then
    return new;
  end if;
  -- Only the owner gets this far (partners_update in 003): they may change the stage and the follow-up, nothing else.
  -- Moving to or from the trash is checked by guard_row_changes().
  if (to_jsonb(new) - array['stage', 'next_step', 'next_step_due', 'updated_at', 'deleted_at', 'deleted_by'])
     is distinct from (to_jsonb(old) - array['stage', 'next_step', 'next_step_due', 'updated_at', 'deleted_at', 'deleted_by']) then
    raise exception 'As the relationship owner you can change the stage, log contacts and set the follow-up. Ask Grants & Partnerships or an admin to change anything else.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_partner_owner_changes() from public, anon;
grant execute on function public.guard_partner_owner_changes() to authenticated;

-- The trigger from 011 already calls this function; create it again only if it is missing
drop trigger if exists partners_owner_guard on public.partners;
create trigger partners_owner_guard before update on public.partners
  for each row execute function public.guard_partner_owner_changes();
