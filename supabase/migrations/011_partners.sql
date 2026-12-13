-- =====================================================================
-- 011_partners.sql: the Partners page (design/Partners.dc.html)
--   * A partner's relationship owner whose roles only give "view" (or no
--     rights) on partners can still log contacts and set the follow-up
--     (the next step and its due date), the two buttons the design gives
--     the owner. Changing anything else (name, stage, owner, contact,
--     links, agreement) needs "update" on partners: admins, super admins,
--     Grants & Partnerships and Legal. 003 let the owner change every
--     column.
-- Needs 001-003. Doesn't need 006. Safe to run more than once.
-- =====================================================================

create or replace function public.guard_partner_owner_changes()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() or public.can('partners', 'update') or public.can('partners', 'delete') then
    return new;
  end if;
  -- Only the owner gets this far (partners_update in 003): they may change the follow-up and nothing else.
  -- Moving to or from the trash is checked by guard_row_changes().
  if (to_jsonb(new) - array['next_step', 'next_step_due', 'updated_at', 'deleted_at', 'deleted_by'])
     is distinct from (to_jsonb(old) - array['next_step', 'next_step_due', 'updated_at', 'deleted_at', 'deleted_by']) then
    raise exception 'As the relationship owner you can log contacts and set the follow-up. Ask Grants & Partnerships or an admin to change anything else.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_partner_owner_changes() from public, anon;
grant execute on function public.guard_partner_owner_changes() to authenticated;

drop trigger if exists partners_owner_guard on public.partners;
create trigger partners_owner_guard before update on public.partners
  for each row execute function public.guard_partner_owner_changes();
