-- =====================================================================
-- 014_apply.sql: the public application form (/apply) and deleting
-- unsuccessful applications
--   * application_window(): what the form needs, for anyone (no login):
--     the open intake with its questions, or else the next one and the
--     day it opens.
--   * submit_application() is replaced. It now also needs:
--       - the applicant's consent to the privacy notice (stored as
--         consented_at, for Nigeria's data protection law);
--       - an answer to every question on the intake's form (answers to
--         anything else are dropped, and each is cut to 4,000 characters);
--       - at least one attachment (the CV), uploaded to this intake's
--         folder in the "applications" bucket and not already part of
--         another application.
--     p_website is the spam guard: a field people never see. If it holds
--     anything, the call pretends to succeed and saves nothing.
--     One application per email address per intake, as before.
--   * purge_unsuccessful_applications(): once applications have closed,
--     Recruitment or the Curator delete for good the declined and
--     not-eligible applications of an intake, with their names, reviews and
--     scores. The page removes their files from storage first.
-- Needs 001-005. Doesn't need 006. Safe to run more than once.
-- =====================================================================

alter table public.applicant_identities add column if not exists consented_at timestamptz;

-- ---------------------------------------------------------------------
-- The form's intake: open now, or the next one
-- ---------------------------------------------------------------------
create or replace function public.application_window()
returns table (
  id                 uuid,      -- only while applications are open
  name               text,
  opens_on           date,
  closes_on          date,
  is_open            boolean,
  max_age            smallint,
  must_live_in_abuja boolean,
  form_questions     jsonb      -- only while applications are open
)
language sql stable security definer set search_path = ''
as $$
  with today as (select (now() at time zone 'Africa/Lagos')::date as d)
  select case when o then i.id end, i.name, i.opens_on, i.closes_on, o, i.max_age, i.must_live_in_abuja,
         case when o then i.form_questions end
  from public.recruitment_intakes i, today t,
       lateral (select t.d between i.opens_on and i.closes_on as o) x
  where t.d <= i.closes_on
  order by o desc, i.opens_on
  limit 1;
$$;

-- ---------------------------------------------------------------------
-- The public application form
-- ---------------------------------------------------------------------
drop function if exists public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb);

create or replace function public.submit_application(
  p_intake         uuid,
  p_full_name      text,
  p_email          text,
  p_phone          text,
  p_date_of_birth  date,
  p_city           text,
  p_lives_in_abuja boolean,
  p_focus_areas    text,
  p_answers        jsonb,
  p_attachments    jsonb default '[]'::jsonb,
  p_consent        boolean default false,
  p_website        text default null
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_intake  public.recruitment_intakes;
  v_number  integer;
  v_code    text;
  v_age     integer;
  v_ok      boolean;
  v_id      uuid;
  v_answers jsonb;
  v_files   jsonb := '[]'::jsonb;
  v_file    jsonb;
begin
  select * into v_intake from public.recruitment_intakes where id = p_intake for update;
  if v_intake.id is null
     or (now() at time zone 'Africa/Lagos')::date not between v_intake.opens_on and v_intake.closes_on then
    raise exception 'Applications are not open.';
  end if;

  -- The spam guard: people never see this field, so only bots fill it in. Pretend it worked.
  if coalesce(trim(p_website), '') <> '' then
    return 'AGS-' || lpad((100 + floor(random() * 900))::int::text, 3, '0');
  end if;

  if not coalesce(p_consent, false) then
    raise exception 'Please tick the box to agree to how we use your details.';
  end if;
  if coalesce(length(trim(p_full_name)), 0) not between 2 and 200 then
    raise exception 'Please enter your full name.';
  end if;
  if p_email is null or trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(trim(p_email)) > 254 then
    raise exception 'Please enter a valid email address.';
  end if;
  if p_date_of_birth is null or p_date_of_birth > current_date - interval '15 years' or p_date_of_birth < date '1940-01-01' then
    raise exception 'Please enter a valid date of birth.';
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' or pg_column_size(p_answers) > 60000
     or jsonb_typeof(coalesce(p_attachments, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_attachments, '[]'::jsonb)) > 5 then
    raise exception 'The application is too long or not in the right format.';
  end if;

  -- Only the form's questions, each answered
  select coalesce(jsonb_object_agg(q ->> 'key', left(trim(p_answers ->> (q ->> 'key')), 4000)), '{}'::jsonb) into v_answers
  from jsonb_array_elements(v_intake.form_questions) q
  where coalesce(trim(p_answers ->> (q ->> 'key')), '') <> '';
  if (select count(*) from jsonb_array_elements(v_intake.form_questions)) > (select count(*) from jsonb_object_keys(v_answers)) then
    raise exception 'Please answer every question.';
  end if;

  -- The CV: uploaded to this intake's folder, and not someone else's file
  if jsonb_array_length(coalesce(p_attachments, '[]'::jsonb)) = 0 then
    raise exception 'Please attach your CV.';
  end if;
  for v_file in select value from jsonb_array_elements(p_attachments) loop
    if jsonb_typeof(v_file) <> 'object'
       or coalesce(v_file ->> 'path', '') = '' or coalesce(trim(v_file ->> 'name'), '') = ''
       or split_part(v_file ->> 'path', '/', 1) <> p_intake::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'applications' and o.name = v_file ->> 'path')
       or exists (select 1 from public.applicant_identities ai
                  where ai.attachments @> jsonb_build_array(jsonb_build_object('path', v_file ->> 'path'))) then
      raise exception 'Your CV didn''t upload properly. Please attach it again.';
    end if;
    v_files := v_files || jsonb_build_array(jsonb_build_object('name', left(trim(v_file ->> 'name'), 200), 'path', v_file ->> 'path'));
  end loop;

  -- One application per email address per intake
  if exists (select 1 from public.applicant_identities ai join public.applicants a on a.id = ai.applicant_id
             where a.intake_id = p_intake and lower(ai.email) = lower(trim(p_email)) and a.deleted_at is null) then
    raise exception 'An application with this email address has already been received for this intake.';
  end if;

  v_age := extract(year from age(v_intake.closes_on, p_date_of_birth));
  v_ok  := v_age < v_intake.max_age and (not v_intake.must_live_in_abuja or coalesce(p_lives_in_abuja, false));

  select coalesce(max(number), 0) + 1 into v_number from public.applicants where intake_id = p_intake;
  v_code := 'AGS-' || lpad(v_number::text, 3, '0');

  insert into public.applicants (intake_id, number, code, focus_areas, age, lives_in_abuja, is_eligible, stage, answers)
  values (p_intake, v_number, v_code, left(trim(p_focus_areas), 200), v_age, coalesce(p_lives_in_abuja, false), v_ok,
          case when v_ok then 'applied' else 'not_eligible' end, v_answers)
  returning id into v_id;

  insert into public.applicant_identities (applicant_id, full_name, email, phone, date_of_birth, city, attachments, consented_at)
  values (v_id, trim(p_full_name), lower(trim(p_email)), left(trim(p_phone), 40), p_date_of_birth, left(trim(p_city), 100),
          v_files, now());

  return v_code;
end;
$$;

-- ---------------------------------------------------------------------
-- Deleting unsuccessful applications once applications have closed
-- ---------------------------------------------------------------------
create or replace function public.purge_unsuccessful_applications(p_intake uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_intake public.recruitment_intakes;
  v_count  integer;
begin
  if not public.is_recruiter() then
    raise exception 'Only Recruitment and the Curator delete applications.' using errcode = '42501';
  end if;
  select * into v_intake from public.recruitment_intakes where id = p_intake;
  if v_intake.id is null then
    raise exception 'That intake doesn''t exist.';
  end if;
  if (now() at time zone 'Africa/Lagos')::date <= v_intake.closes_on then
    raise exception 'Unsuccessful applications can be deleted once applications close on %.', to_char(v_intake.closes_on, 'FMDD Mon YYYY');
  end if;
  -- Names, reviews, scores and assignments go with them (on delete cascade)
  delete from public.applicants
  where intake_id = p_intake and stage in ('declined', 'not_eligible') and profile_id is null;
  get diagnostics v_count = row_count;
  perform public.log_access('applications_deleted', null,
                            format('%s unsuccessful application(s) from the %s deleted for good', v_count, v_intake.name));
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- Rights: the form's two functions for anyone, the rest signed in only
-- ---------------------------------------------------------------------
revoke execute on function public.application_window() from public;
grant execute on function public.application_window() to anon, authenticated;
revoke execute on function public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb, boolean, text) from public;
grant execute on function public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb, boolean, text) to anon, authenticated;
revoke execute on function public.purge_unsuccessful_applications(uuid) from public, anon;
grant execute on function public.purge_unsuccessful_applications(uuid) to authenticated;
