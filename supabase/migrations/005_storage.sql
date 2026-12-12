-- =====================================================================
-- 005_storage.sql: file storage
-- Buckets and who can read or upload in each. Where a file belongs to a
-- row (a knowledge file, an impact proof, a campaign photo), reading the
-- file is allowed only if you can see that row, so the rules in 003 and
-- 004 carry over to the files.
--
-- Upload paths the app must use (the first folder is checked):
--   photos         <profile id>/<file>                profile photos
--   knowledge      <your profile id>/<uuid>-<file>    knowledge base files
--   resources      <your profile id>/<uuid>-<file>    website resources (public bucket)
--   evidence       <your profile id>/<uuid>-<file>    impact proof and money receipts
--   applications   <intake id>/<uuid>/<file>          application attachments (public form)
--   elections      <election id>/<candidate id>/<file>  campaign photos and videos
-- =====================================================================

-- Text to uuid without failing on bad input
create or replace function public.try_uuid(p text)
returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('photos',       'photos',       false,  5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('knowledge',    'knowledge',    false, 52428800, null),
  ('resources',    'resources',    true,  20971520, array['application/pdf', 'application/msword',
                                                         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                                                         'image/jpeg', 'image/png', 'image/webp']),
  ('evidence',     'evidence',     false, 20971520, null),
  ('applications', 'applications', false, 10485760, array['application/pdf', 'application/msword',
                                                         'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('elections',    'elections',    false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_my_folder(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.current_profile_id() is not null
     and split_part(p_name, '/', 1) = public.current_profile_id()::text;
$$;

-- Application attachments: Recruitment and the Curator always. Reviewers
-- only for applicants assigned to them, and only from the interview stage,
-- because a CV reveals who the applicant is (the hub's decision: CVs are
-- hidden during blind review).
create or replace function public.can_read_application_file(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_recruiter() or exists (
    select 1 from public.applicant_identities ai
    where ai.attachments @> jsonb_build_array(jsonb_build_object('path', p_name))
      and public.reviewer_sees_identity(ai.applicant_id)
  );
$$;

create or replace function public.intake_is_open(p_intake text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.recruitment_intakes i
                 where i.id = public.try_uuid(p_intake)
                   and (now() at time zone 'Africa/Lagos')::date between i.opens_on and i.closes_on);
$$;

-- Campaign files can change only while the page can
create or replace function public.can_upload_campaign_file(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.election_candidates c join public.elections e on e.id = c.election_id
    where c.id = public.try_uuid(split_part(p_name, '/', 2))
      and e.id = public.try_uuid(split_part(p_name, '/', 1))
      and c.profile_id = public.current_profile_id()
      and e.pages_published_at is null
      and c.status <> 'withdrawn'
  );
$$;

-- ---------------------------------------------------------------------
-- photos: every member sees photos; you manage your own, and member
-- managers and your committee leads can manage yours
-- ---------------------------------------------------------------------
create policy photos_select on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member());
create policy photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (
    public.is_my_folder(name)
    or public.can('members', 'update', null, public.try_uuid(split_part(name, '/', 1)))
    or public.leads_member(public.try_uuid(split_part(name, '/', 1)))));
create policy photos_update on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (
    public.is_my_folder(name)
    or public.can('members', 'update', null, public.try_uuid(split_part(name, '/', 1)))
    or public.leads_member(public.try_uuid(split_part(name, '/', 1)))));
create policy photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (
    public.is_my_folder(name)
    or public.can('members', 'update', null, public.try_uuid(split_part(name, '/', 1)))));

-- ---------------------------------------------------------------------
-- knowledge: read a file if you can see its knowledge_files row (pending
-- uploads stay private to the uploader and approvers). Upload into your
-- own folder if you can add to the knowledge base.
-- ---------------------------------------------------------------------
create policy knowledge_select on storage.objects for select to authenticated
  using (bucket_id = 'knowledge' and (
    public.is_my_folder(name)
    or exists (select 1 from public.knowledge_files f where f.file_path = name)));
create policy knowledge_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge' and public.is_my_folder(name) and public.can('knowledge', 'add'));
create policy knowledge_delete on storage.objects for delete to authenticated
  using (bucket_id = 'knowledge' and (public.is_my_folder(name) or public.is_super_admin()));

-- ---------------------------------------------------------------------
-- resources: a public bucket, so the website can link straight to live
-- files. Use a random uuid in every file name so drafts cannot be guessed.
-- ---------------------------------------------------------------------
create policy resources_select on storage.objects for select to authenticated
  using (bucket_id = 'resources' and public.is_member());
create policy resources_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'resources' and public.is_my_folder(name)
              and (public.resource_can('newsletter', 'add') or public.resource_can('project_report', 'add')
                   or public.resource_can('annual_report', 'add')));
create policy resources_delete on storage.objects for delete to authenticated
  using (bucket_id = 'resources' and (public.is_my_folder(name) or public.is_super_admin()));

-- ---------------------------------------------------------------------
-- evidence: impact proof and money receipts. Read your own uploads, or a
-- file attached to an impact result or money request you can see.
-- ---------------------------------------------------------------------
create policy evidence_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and (
    public.is_my_folder(name)
    or exists (select 1 from public.impact_measures m where m.proof_path = name)
    or exists (select 1 from public.money_requests r where r.receipt_path = name)));
create policy evidence_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and public.is_my_folder(name) and public.is_current_shaper());
create policy evidence_delete on storage.objects for delete to authenticated
  using (bucket_id = 'evidence' and (public.is_my_folder(name) or public.is_super_admin()));

-- ---------------------------------------------------------------------
-- applications: the public form uploads while an intake is open. Nobody
-- can overwrite or list what others uploaded.
-- ---------------------------------------------------------------------
create policy applications_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'applications' and public.intake_is_open(split_part(name, '/', 1)));
create policy applications_select on storage.objects for select to authenticated
  using (bucket_id = 'applications' and public.can_read_application_file(name));
create policy applications_delete on storage.objects for delete to authenticated
  using (bucket_id = 'applications' and public.is_recruiter());

-- ---------------------------------------------------------------------
-- elections: a campaign file is readable by whoever can see that
-- candidate's page. Only the candidate uploads, before pages go live.
-- ---------------------------------------------------------------------
create policy elections_select on storage.objects for select to authenticated
  using (bucket_id = 'elections' and exists (
    select 1 from public.election_candidates c where c.id = public.try_uuid(split_part(name, '/', 2))));
create policy elections_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'elections' and public.can_upload_campaign_file(name));
create policy elections_update on storage.objects for update to authenticated
  using (bucket_id = 'elections' and public.can_upload_campaign_file(name));
create policy elections_delete on storage.objects for delete to authenticated
  using (bucket_id = 'elections' and public.can_upload_campaign_file(name));

-- ---------------------------------------------------------------------
-- Grants for the helpers above
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.seal_ballots(uuid) from authenticated;
revoke execute on function public.log_access(text, uuid, text) from authenticated;
grant execute on function public.open_intake() to anon;
grant execute on function public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb) to anon;
grant execute on function public.current_hub_year() to anon;
-- The upload rule for the public application form
grant execute on function public.intake_is_open(text) to anon;
grant execute on function public.try_uuid(text) to anon;
