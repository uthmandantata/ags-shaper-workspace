-- =====================================================================
-- 016_approval_inbox.sql: "Waiting for your approval" on Home
-- The Curator and the Technology lead approve new super admins (002, 015),
-- but the Roles & access page is for super admins only. When either of them
-- isn't a super admin, their Home page shows the requests waiting for them.
--   * super_admin_approvals_for_me(): the pending requests the signed-in
--     person can approve right now, with names, so Home doesn't repeat the
--     rule. The rule itself is unchanged from approve_super_admin() in 015
--     (the hub confirmed it on 13 Dec 2026): the proposer may also approve
--     if they are the Curator or the Technology lead, as long as two
--     different people sign off and neither is the person being promoted.
-- Needs 015. Doesn't need 006. Safe to run more than once.
-- =====================================================================

create or replace function public.super_admin_approvals_for_me()
returns table (
  request_id     uuid,
  target_name    text,
  requested_by   text,
  requested_at   timestamptz,
  approve_as     text,   -- 'Curator' or 'Technology lead': the approval this person would give
  other_approver text    -- who has already approved, if anyone
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me      uuid := public.current_profile_id();
  v_curator boolean := public.has_committee_role('curatorship', array['lead']::public.committee_role[]);
  v_tech    boolean := public.has_committee_role('technology-website', array['lead']::public.committee_role[]);
begin
  if v_me is null or not (v_curator or v_tech) then
    return;
  end if;
  return query
    select r.id,
           t.full_name,
           b.full_name,
           r.created_at,
           case when v_curator and r.curator_approved_by is null and r.tech_lead_approved_by is distinct from v_me
                then 'Curator' else 'Technology lead' end,
           coalesce(c.full_name, k.full_name)
    from public.super_admin_requests r
    join public.profiles t on t.id = r.target_profile_id
    left join public.profiles b on b.id = r.requested_by
    left join public.profiles c on c.id = r.curator_approved_by
    left join public.profiles k on k.id = r.tech_lead_approved_by
    where r.status = 'pending'
      and r.target_profile_id <> v_me
      and ((v_curator and r.curator_approved_by is null and r.tech_lead_approved_by is distinct from v_me)
           or (v_tech and r.tech_lead_approved_by is null and r.curator_approved_by is distinct from v_me))
    order by r.created_at;
end;
$$;

revoke execute on function public.super_admin_approvals_for_me() from public, anon;
grant execute on function public.super_admin_approvals_for_me() to authenticated;
