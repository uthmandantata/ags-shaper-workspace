-- =====================================================================
-- 012_recruitment.sql: the Recruitment page (design/Recruitment.dc.html)
--   * An application stays as the applicant sent it. Recruitment and the
--     Curator move it through the pipeline (stage) and to or from the
--     trash, and nothing else. Only these moves are allowed:
--       applied, reviewed     -> interview, on hold, declined, not eligible
--       interview             -> offer, on hold, declined
--       offer                 -> declined (joining goes through admit_applicant(),
--                                which creates the member profile)
--       on hold               -> interview, declined, not eligible
--       declined              -> on hold (reopened)
--       not eligible          -> applied (marked eligible by hand)
--     "reviewed" is set by the database once every review is in.
--   * Reviewers are picked for an intake first (recruitment_reviewers), and
--     only those people, while they are current Shapers, can be assigned
--     applicants. Ineligible applicants are not assigned.
--   * A review is submitted only with a recommendation and a score for
--     every criterion of the intake. A criterion that has scores can be
--     renamed but not removed.
--   * save_review(): a reviewer's scores, comment and recommendation in one
--     step, as a draft or submitted. It runs with the reviewer's own rights.
-- Needs 001-003. Doesn't need 006. Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Applicants: only the stage (and the trash) change, along the pipeline
-- ---------------------------------------------------------------------
create or replace function public.applicant_stage_move_ok(p_from text, p_to text)
returns boolean
language sql immutable set search_path = ''
as $$
  select case p_from
    when 'applied'      then p_to in ('interview', 'on_hold', 'declined', 'not_eligible')
    when 'reviewed'     then p_to in ('interview', 'on_hold', 'declined', 'not_eligible')
    when 'interview'    then p_to in ('offer', 'on_hold', 'declined')
    when 'offer'        then p_to in ('declined')
    when 'on_hold'      then p_to in ('interview', 'declined', 'not_eligible')
    when 'declined'     then p_to in ('on_hold')
    when 'not_eligible' then p_to in ('applied')
    else false
  end;
$$;

create or replace function public.guard_applicant_changes()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if (to_jsonb(new) - array['stage', 'is_eligible', 'updated_at', 'deleted_at', 'deleted_by'])
     is distinct from (to_jsonb(old) - array['stage', 'is_eligible', 'updated_at', 'deleted_at', 'deleted_by']) then
    raise exception 'An application stays as the applicant sent it. Only its stage can change.' using errcode = '42501';
  end if;
  if new.stage is distinct from old.stage then
    if new.stage = 'joined' then
      raise exception 'Use "Mark as joined", so their member profile is created.' using errcode = '42501';
    end if;
    if not public.applicant_stage_move_ok(old.stage, new.stage) then
      raise exception 'An applicant cannot move from % to %.', replace(old.stage, '_', ' '), replace(new.stage, '_', ' ')
        using errcode = '42501';
    end if;
  end if;
  -- Eligibility follows the stage: the age and Abuja check, or a recruiter's decision
  new.is_eligible := case
    when new.stage = 'not_eligible' then false
    when old.stage = 'not_eligible' then true
    else old.is_eligible
  end;
  return new;
end;
$$;

revoke execute on function public.applicant_stage_move_ok(text, text) from public, anon;
grant execute on function public.applicant_stage_move_ok(text, text) to authenticated;
revoke execute on function public.guard_applicant_changes() from public, anon;
grant execute on function public.guard_applicant_changes() to authenticated;

drop trigger if exists applicants_stage_guard on public.applicants;
create trigger applicants_stage_guard before update on public.applicants
  for each row execute function public.guard_applicant_changes();

-- ---------------------------------------------------------------------
-- Reviewers: picked for the intake, current Shapers, eligible applicants
-- ---------------------------------------------------------------------
create or replace function public.is_current_shaper_profile(p_profile uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = p_profile and deleted_at is null and workspace_role in ('super_admin', 'admin', 'shaper')
  );
$$;

create or replace function public.guard_reviewer_pick()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if not public.is_current_shaper_profile(new.profile_id) then
    raise exception 'Only current Shapers can review applicants.';
  end if;
  return new;
end;
$$;

revoke execute on function public.is_current_shaper_profile(uuid) from public, anon;
grant execute on function public.is_current_shaper_profile(uuid) to authenticated;
revoke execute on function public.guard_reviewer_pick() from public, anon;
grant execute on function public.guard_reviewer_pick() to authenticated;

drop trigger if exists recruitment_reviewers_guard on public.recruitment_reviewers;
create trigger recruitment_reviewers_guard before insert on public.recruitment_reviewers
  for each row execute function public.guard_reviewer_pick();

create or replace function public.assignment_problem(p_applicant uuid, p_reviewer uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when a.id is null or a.deleted_at is not null then 'This applicant is no longer in the pipeline.'
    when a.stage in ('not_eligible', 'joined') then 'Only eligible applicants still in the pipeline get reviewers.'
    when not public.is_current_shaper_profile(p_reviewer) then 'Only current Shapers can review applicants.'
    when not exists (select 1 from public.recruitment_reviewers r
                     where r.intake_id = a.intake_id and r.profile_id = p_reviewer)
      then 'Pick this person as a reviewer for the intake first.'
    else null
  end
  from (select 1) x
  left join public.applicants a on a.id = p_applicant;
$$;

create or replace function public.guard_assignment()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_problem text;
begin
  if public.is_trusted_session() then
    return new;
  end if;
  v_problem := public.assignment_problem(new.applicant_id, new.reviewer_id);
  if v_problem is not null then
    raise exception '%', v_problem;
  end if;
  return new;
end;
$$;

revoke execute on function public.assignment_problem(uuid, uuid) from public, anon;
grant execute on function public.assignment_problem(uuid, uuid) to authenticated;
revoke execute on function public.guard_assignment() from public, anon;
grant execute on function public.guard_assignment() to authenticated;

drop trigger if exists applicant_assignments_guard on public.applicant_assignments;
create trigger applicant_assignments_guard before insert on public.applicant_assignments
  for each row execute function public.guard_assignment();

-- ---------------------------------------------------------------------
-- Reviews: submitted only when complete
-- ---------------------------------------------------------------------
-- The criteria of a review's intake that it hasn't scored yet
create or replace function public.review_missing_scores(p_review uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from public.applicant_reviews r
  join public.applicants a on a.id = r.applicant_id
  join public.recruitment_criteria c on c.intake_id = a.intake_id
  where r.id = p_review
    and not exists (select 1 from public.applicant_review_scores s where s.review_id = r.id and s.criterion_id = c.id);
$$;

create or replace function public.intake_criteria_count(p_applicant uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from public.applicants a join public.recruitment_criteria c on c.intake_id = a.intake_id
  where a.id = p_applicant;
$$;

create or replace function public.guard_review_submit()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if new.submitted_at is not null and (tg_op = 'INSERT' or old.submitted_at is null) then
    if new.recommendation is null then
      raise exception 'Choose interview, hold or decline to submit your review.';
    end if;
    if (tg_op = 'INSERT' and public.intake_criteria_count(new.applicant_id) > 0)
       or (tg_op = 'UPDATE' and public.review_missing_scores(new.id) > 0) then
      raise exception 'Score every criterion before you submit your review.';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.review_missing_scores(uuid) from public, anon;
grant execute on function public.review_missing_scores(uuid) to authenticated;
revoke execute on function public.intake_criteria_count(uuid) from public, anon;
grant execute on function public.intake_criteria_count(uuid) to authenticated;
revoke execute on function public.guard_review_submit() from public, anon;
grant execute on function public.guard_review_submit() to authenticated;

drop trigger if exists applicant_reviews_submit_guard on public.applicant_reviews;
create trigger applicant_reviews_submit_guard before insert or update on public.applicant_reviews
  for each row execute function public.guard_review_submit();

-- A criterion that reviewers have already scored can be renamed, not
-- removed: removing it would take those scores with it. (Super admins can
-- edit the criteria but can't see the scores, so they'd never know.)
create or replace function public.criterion_has_scores(p_criterion uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.applicant_review_scores where criterion_id = p_criterion);
$$;

create or replace function public.guard_criterion_delete()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  -- Deleting a whole intake (the SQL editor) removes its criteria through the cascade, as the table owner
  if not public.is_trusted_session() and public.criterion_has_scores(old.id) then
    raise exception 'Reviewers have already scored "%". Rename it instead of removing it.', old.label;
  end if;
  return old;
end;
$$;

revoke execute on function public.criterion_has_scores(uuid) from public, anon;
grant execute on function public.criterion_has_scores(uuid) to authenticated;
revoke execute on function public.guard_criterion_delete() from public, anon;
grant execute on function public.guard_criterion_delete() to authenticated;

drop trigger if exists recruitment_criteria_delete_guard on public.recruitment_criteria;
create trigger recruitment_criteria_delete_guard before delete on public.recruitment_criteria
  for each row execute function public.guard_criterion_delete();

-- A reviewer's review in one step. p_scores is {"<criterion id>": 1-5, ...};
-- criteria from another intake are ignored. With p_submit the review is
-- submitted and can't be changed afterwards. Runs with the caller's rights,
-- so the usual rules decide: only an assigned reviewer, only their own
-- review, only while it is a draft.
create or replace function public.save_review(
  p_applicant      uuid,
  p_scores         jsonb,
  p_comment        text,
  p_recommendation text,
  p_submit         boolean default false
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_me     uuid := public.current_profile_id();
  v_review uuid;
begin
  if v_me is null then
    raise exception 'Sign in to review applicants.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_scores, '{}'::jsonb)) <> 'object' then
    raise exception 'Scores are not in the right format.';
  end if;
  if p_recommendation is not null and p_recommendation not in ('interview', 'hold', 'decline') then
    raise exception 'Choose interview, hold or decline.';
  end if;

  insert into public.applicant_reviews as r (applicant_id, reviewer_id, comment, recommendation)
  values (p_applicant, v_me, nullif(left(trim(p_comment), 4000), ''), p_recommendation)
  on conflict (applicant_id, reviewer_id) do update
    set comment = excluded.comment, recommendation = excluded.recommendation
  returning r.id into v_review;

  delete from public.applicant_review_scores where review_id = v_review;
  insert into public.applicant_review_scores (review_id, criterion_id, score)
  select v_review, c.id, (s.value #>> '{}')::smallint
  from jsonb_each(coalesce(p_scores, '{}'::jsonb)) s
  join public.recruitment_criteria c on c.id = public.try_uuid(s.key)
  join public.applicants a on a.intake_id = c.intake_id and a.id = p_applicant
  where s.value #>> '{}' is not null;

  if p_submit then
    update public.applicant_reviews set submitted_at = now() where id = v_review;
  end if;
  return v_review;
end;
$$;

revoke execute on function public.save_review(uuid, jsonb, text, text, boolean) from public, anon;
grant execute on function public.save_review(uuid, jsonb, text, text, boolean) to authenticated;
