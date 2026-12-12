-- =====================================================================
-- 017_elections.sql: the first half of the Elections screens
-- (design/Elections.dc.html and design/Candidate.dc.html). No ballot or
-- results screens yet; 004's voting functions are unchanged.
--
--   * Elections: a campaign end date (the design shows "Campaign 15 to 28
--     April" with voting on 30 April), the rules box as data the Chair can
--     edit until nominations open, and the dates in order
--     (nominations, campaign, voting).
--   * A draft election is seen only by its Chair and observer. Shapers see
--     it once nominations open.
--   * Nominations: a current Shaper nominates themself (nobody nominates
--     someone else), only between the nominations open and close dates, for
--     one position per election. The Chair accepts or rejects each
--     nomination with decide_nomination(), apart from approving the
--     campaign page; a rejection needs a reason, which the Shaper sees.
--     Each nomination goes in the election log.
--   * Nominations close by the clock. election_sync() freezes the
--     eligibility list and moves the election to the campaign step once the
--     close date has passed. The Elections page calls it on every visit, and
--     it can be scheduled (see supabase/README.md).
--   * Campaign pages: submitted only once the nomination is accepted and the
--     page is complete (photo, pitch, why I'm running, three track record
--     items and three priorities, each with a title); an optional video
--     link of up to 60 seconds; the Chair approves a page only for an
--     accepted nomination, and says what to change when sending one back.
--     A withdrawn candidacy can't change. publish_campaign_pages() needs
--     every nomination decided and every accepted candidate's page approved.
--   * Questions: ask_election_question() puts a Shaper's question to every
--     published candidate for that position ("Shown to all candidates for
--     this role"); each answers on their own page.
--   * election_eligibility(): the frozen list, or before it freezes the
--     Shapers who would be on it. The Chair and the observer only.
-- Still true from 004: no policy or function here gives super admins or
-- admins anything. A super admin sees exactly what a Shaper sees.
-- Needs 004. Doesn't need 006. Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------
alter table public.elections add column if not exists campaign_close_at timestamptz;
alter table public.elections add column if not exists rules text[] not null default array[
  'One vote per position',
  'A vote cannot be changed once cast',
  'Same campaign page template for every candidate',
  'No campaigning in hub WhatsApp groups on voting day',
  'Ties go to a run-off within 3 days'
]::text[];

alter table public.elections drop constraint if exists elections_timeline_order;
alter table public.elections add constraint elections_timeline_order check (
  (nominations_close_at is null or campaign_open_at is null or campaign_open_at >= nominations_close_at)
  and (campaign_open_at is null or campaign_close_at is null or campaign_close_at > campaign_open_at)
  and (campaign_close_at is null or voting_open_at is null or voting_open_at >= campaign_close_at));
alter table public.elections drop constraint if exists elections_rules_size;
alter table public.elections add constraint elections_rules_size check (cardinality(rules) <= 12);

alter table public.election_candidates add column if not exists nomination_status text not null default 'pending';
alter table public.election_candidates add column if not exists nomination_note text;
alter table public.election_candidates add column if not exists nomination_decided_at timestamptz;
alter table public.election_candidates add column if not exists video_url text;

alter table public.election_candidates drop constraint if exists election_candidates_nomination_check;
alter table public.election_candidates add constraint election_candidates_nomination_check check (
  nomination_status in ('pending', 'approved', 'rejected') and (nomination_note is null or length(nomination_note) <= 500));
alter table public.election_candidates drop constraint if exists election_candidates_video_url_check;
alter table public.election_candidates add constraint election_candidates_video_url_check check (
  video_url is null or (video_url ~ '^https://\S+$' and length(video_url) <= 500 and video_seconds is not null));

-- One position per person per election (withdrawn and rejected ones don't count)
create unique index if not exists election_candidates_one_race_idx on public.election_candidates (election_id, profile_id)
  where status <> 'withdrawn' and nomination_status <> 'rejected';

-- ---------------------------------------------------------------------
-- Who sees an election: its Chair and observer always; members once it
-- leaves the draft step. Every policy and function in 004 that uses
-- can_see_election() follows.
-- ---------------------------------------------------------------------
create or replace function public.can_see_election(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.runs_election(p_election)
      or (public.is_member() and exists (select 1 from public.elections where id = p_election and status <> 'draft'));
$$;

-- The same rule on the elections table itself, read from the row (a new
-- row isn't visible to can_see_election() yet when the insert returns it)
drop policy if exists elections_select on public.elections;
create policy elections_select on public.elections for select to authenticated
  using (chair_id = public.current_profile_id()
         or observer_id = public.current_profile_id()
         or (status <> 'draft' and public.is_member()));

-- ---------------------------------------------------------------------
-- Settings: 004's rules, plus the campaign end date, the rules box and the
-- nominations dates
-- ---------------------------------------------------------------------
create or replace function public.guard_election()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_phase text;
begin
  new.updated_at := now();

  if exists (select 1 from public.profiles where id in (new.chair_id, new.observer_id) and workspace_role = 'super_admin') then
    raise exception 'The Elections Chair and the independent observer cannot be super admins.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if not public.is_trusted_session() then
      if new.chair_id is distinct from public.current_profile_id()
         or not public.has_committee_role('elections', array['lead', 'co-lead', 'chair']::public.committee_role[]) then
        raise exception 'Only the Elections Chair can set up an election, as its chair.' using errcode = '42501';
      end if;
    end if;
    new.status := 'draft';
    new.eligibility_frozen_at := null;
    new.pages_published_at := null;
    new.ballots_sealed_at := null;
    new.closed_early_at := null;
    return new;
  end if;

  if public.is_trusted_session() then
    return new;
  end if;

  -- These change only through the election functions
  if new.status is distinct from old.status
     or new.chair_id is distinct from old.chair_id
     or new.eligibility_frozen_at is distinct from old.eligibility_frozen_at
     or new.pages_published_at is distinct from old.pages_published_at
     or new.ballots_sealed_at is distinct from old.ballots_sealed_at
     or new.closed_early_at is distinct from old.closed_early_at
     or new.runoff_of is distinct from old.runoff_of then
    raise exception 'Use the election functions to move the election on.' using errcode = '42501';
  end if;

  v_phase := public.election_phase(old.id);
  if new.observer_id is distinct from old.observer_id and v_phase <> 'draft' then
    raise exception 'The observer is fixed once nominations open.' using errcode = '42501';
  end if;
  if new.rules is distinct from old.rules and v_phase <> 'draft' then
    raise exception 'The rules are fixed once nominations open.' using errcode = '42501';
  end if;
  if v_phase in ('voting', 'closed', 'certified')
     and (new.nominations_open_at, new.nominations_close_at, new.campaign_open_at, new.campaign_close_at,
          new.voting_open_at, new.voting_close_at)
         is distinct from
         (old.nominations_open_at, old.nominations_close_at, old.campaign_open_at, old.campaign_close_at,
          old.voting_open_at, old.voting_close_at) then
    raise exception 'The timeline cannot change once voting has started.' using errcode = '42501';
  end if;
  -- Once nominations open, only the close date moves, and only to a time still to come
  if v_phase <> 'draft'
     and (new.nominations_open_at, new.nominations_close_at) is distinct from (old.nominations_open_at, old.nominations_close_at)
     and not (v_phase = 'nominations' and now() < old.nominations_close_at
              and new.nominations_open_at is not distinct from old.nominations_open_at
              and new.nominations_close_at > now()) then
    raise exception 'Once nominations open, only the closing date can move, to a time that hasn''t passed, until nominations close.'
      using errcode = '42501';
  end if;
  if v_phase in ('nominations', 'campaign') and new.voting_open_at is distinct from old.voting_open_at
     and new.voting_open_at <= now() then
    raise exception 'Voting cannot be moved to a time that has already passed.';
  end if;

  perform public.log_election(old.id, 'settings_changed', null);
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Candidates: nominations and campaign pages
-- ---------------------------------------------------------------------
create or replace function public.guard_candidate()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_phase   text := public.election_phase(new.election_id);
  v_chair   boolean := public.is_election_chair(new.election_id);
  v_me      uuid := public.current_profile_id();
  v_e       public.elections;
  v_profile public.profiles;
  v_content_changed boolean;
begin
  new.updated_at := now();
  if exists (select 1 from public.election_positions where id = new.position_id and election_id <> new.election_id) then
    raise exception 'That position belongs to another election.';
  end if;

  if tg_op = 'INSERT' then
    if not public.is_trusted_session() then
      select * into v_e from public.elections where id = new.election_id;
      if v_phase is distinct from 'nominations' or now() < v_e.nominations_open_at or now() >= v_e.nominations_close_at then
        raise exception 'Nominations are not open.';
      end if;
      if new.profile_id is distinct from v_me then
        raise exception 'Shapers nominate themselves. You cannot nominate someone else.' using errcode = '42501';
      end if;
    end if;
    if exists (select 1 from public.elections where id = new.election_id
               and new.profile_id in (chair_id, coalesce(observer_id, chair_id))) then
      raise exception 'The Elections Chair and the observer cannot stand.' using errcode = '42501';
    end if;
    select * into v_profile from public.profiles where id = new.profile_id and deleted_at is null;
    if v_profile.id is null or v_profile.workspace_role not in ('super_admin', 'admin', 'shaper') then
      raise exception 'Only current Shapers can stand.';
    end if;
    if exists (select 1 from public.election_candidates
               where election_id = new.election_id and profile_id = new.profile_id
                 and status <> 'withdrawn' and nomination_status <> 'rejected') then
      raise exception 'You can stand for one position in each election. Withdraw your other nomination first.';
    end if;
    new.full_name    := v_profile.full_name;
    new.hub_role     := coalesce(new.hub_role, v_profile.headline);
    new.shaper_since := coalesce(new.shaper_since, v_profile.joined_year);
    new.status       := 'draft';
    new.approved_at  := null;
    new.chair_note   := null;
    new.nominated_by := v_me;
    new.nomination_status     := 'pending';
    new.nomination_note       := null;
    new.nomination_decided_at := null;
    return new;
  end if;

  if public.is_trusted_session() then
    return new;
  end if;

  if new.election_id <> old.election_id or new.profile_id <> old.profile_id or new.position_id <> old.position_id
     or new.full_name <> old.full_name or new.nominated_by is distinct from old.nominated_by
     or new.created_at <> old.created_at then
    raise exception 'A candidacy cannot be moved.' using errcode = '42501';
  end if;
  if (new.nomination_status, new.nomination_note, new.nomination_decided_at)
     is distinct from (old.nomination_status, old.nomination_note, old.nomination_decided_at) then
    raise exception 'Only the Elections Chair accepts or rejects nominations.' using errcode = '42501';
  end if;
  if old.status = 'withdrawn' then
    raise exception 'This candidacy has been withdrawn.';
  end if;

  -- Withdrawing: the candidate or the Chair, until voting starts
  if new.status = 'withdrawn' then
    if old.profile_id <> v_me and not v_chair then
      raise exception 'Only the candidate or the Chair can withdraw a candidacy.' using errcode = '42501';
    end if;
    if v_phase in ('voting', 'closed', 'certified') then
      raise exception 'Candidacies cannot be withdrawn once voting has started.';
    end if;
    perform public.log_election(new.election_id, 'candidate_withdrawn', new.full_name);
    return new;
  end if;

  if public.pages_published(new.election_id) then
    raise exception 'Campaign pages are published and can no longer change.' using errcode = '42501';
  end if;

  v_content_changed :=
    (new.photo_path, new.pitch, new.why_running, new.track_record, new.priorities, new.video_path, new.video_seconds,
     new.video_url, new.hub_role, new.shaper_since)
    is distinct from
    (old.photo_path, old.pitch, old.why_running, old.track_record, old.priorities, old.video_path, old.video_seconds,
     old.video_url, old.hub_role, old.shaper_since);

  if old.profile_id = v_me then
    -- The candidate: page content, and submitting it for approval
    if old.nomination_status = 'rejected' then
      raise exception 'Your nomination was not accepted, so this page can no longer change.';
    end if;
    if new.chair_note is distinct from old.chair_note or new.sort_order <> old.sort_order
       or new.approved_at is distinct from old.approved_at then
      raise exception 'Only the Chair can change that.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not (new.status = 'submitted' and old.status in ('draft', 'changes_requested')) then
      raise exception 'Candidates can only submit their page for approval.' using errcode = '42501';
    end if;
    if v_content_changed and old.status in ('submitted', 'approved') then
      new.status := 'draft';                                  -- edited after submitting: submit again
      new.approved_at := null;
    end if;
    if new.status = 'submitted' and old.status <> 'submitted' then
      if old.nomination_status <> 'approved' then
        raise exception 'The Elections Chair needs to accept your nomination before you submit your page.';
      end if;
      if new.photo_path is null or public.word_count(new.pitch) = 0 or public.word_count(new.why_running) = 0
         or jsonb_array_length(new.track_record) <> 3 or jsonb_array_length(new.priorities) <> 3
         or exists (select 1 from jsonb_array_elements(new.track_record) x
                    where jsonb_typeof(x) <> 'object' or coalesce(btrim(x ->> 'title'), '') = '')
         or exists (select 1 from jsonb_array_elements(new.priorities) x
                    where jsonb_typeof(x) <> 'object' or coalesce(btrim(x ->> 'title'), '') = '') then
        raise exception 'Add a photo, a pitch, why you are running, three track record items and three priorities before submitting.';
      end if;
    end if;
    return new;
  elsif v_chair then
    -- The Chair: approve or send back. Never rewrites a candidate's words.
    if v_content_changed then
      raise exception 'The Chair approves pages but does not edit them.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      if not (old.status = 'submitted' and new.status in ('approved', 'changes_requested'))
         and not (old.status = 'approved' and new.status = 'changes_requested') then
        raise exception 'The Chair can approve a submitted page or ask for changes.' using errcode = '42501';
      end if;
      if new.status = 'approved' and old.nomination_status <> 'approved' then
        raise exception 'Accept the nomination before approving the page.';
      end if;
      if new.status = 'changes_requested' and coalesce(btrim(new.chair_note), '') = '' then
        raise exception 'Say what needs to change. The candidate sees your note.';
      end if;
      new.approved_at := case when new.status = 'approved' then now() end;
      perform public.log_election(new.election_id, 'candidate_' || new.status, new.full_name);
    else
      new.approved_at := old.approved_at;
    end if;
    return new;
  end if;

  raise exception 'You cannot change this campaign page.' using errcode = '42501';
end;
$$;

-- Every nomination goes in the log the observer checks
create or replace function public.log_nomination()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  perform public.log_election(new.election_id, 'nominated',
    new.full_name || ' for ' || coalesce((select title from public.election_positions where id = new.position_id), 'a position'));
  return null;
end;
$$;
drop trigger if exists election_candidates_nominated on public.election_candidates;
create trigger election_candidates_nominated after insert on public.election_candidates
  for each row execute function public.log_nomination();

-- The Chair accepts or rejects a nomination, until pages are published.
-- Rejecting needs a reason (the Shaper sees it) and takes a submitted or
-- approved page back to draft. A decision can be changed until then.
create or replace function public.decide_nomination(p_candidate uuid, p_approve boolean, p_note text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  c      public.election_candidates;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into c from public.election_candidates where id = p_candidate for update;
  if c.id is null or not public.is_election_chair(c.election_id) then
    raise exception 'Only the Elections Chair accepts or rejects nominations.' using errcode = '42501';
  end if;
  if public.pages_published(c.election_id) or public.election_phase(c.election_id) not in ('nominations', 'campaign') then
    raise exception 'Nominations can be decided until campaign pages are published.';
  end if;
  if c.status = 'withdrawn' then
    raise exception 'This candidate has withdrawn.';
  end if;
  if p_approve is null then
    raise exception 'Accept or reject the nomination.';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Give the reason for rejecting the nomination. The Shaper sees it.';
  end if;
  if length(v_note) > 500 then
    raise exception 'Keep the note to 500 characters.';
  end if;
  if p_approve and c.nomination_status = 'rejected' and exists (
    select 1 from public.election_candidates
    where election_id = c.election_id and profile_id = c.profile_id and id <> c.id
      and status <> 'withdrawn' and nomination_status <> 'rejected') then
    raise exception '% has since been nominated for another position in this election.', c.full_name;
  end if;

  update public.election_candidates
  set nomination_status     = case when p_approve then 'approved' else 'rejected' end,
      nomination_note       = v_note,
      nomination_decided_at = now(),
      status      = case when not p_approve and status in ('submitted', 'approved') then 'draft' else status end,
      approved_at = case when p_approve then approved_at end
  where id = p_candidate;

  perform public.log_election(c.election_id, case when p_approve then 'nomination_approved' else 'nomination_rejected' end,
    c.full_name);
  return case when p_approve then 'approved' else 'rejected' end;
end;
$$;

-- ---------------------------------------------------------------------
-- Moving the election on
-- ---------------------------------------------------------------------
-- Freezes the eligibility list (current Shapers at this moment) and moves
-- nominations on to the campaign step. Internal: called by
-- advance_election() and election_sync().
create or replace function public.freeze_election_eligibility(p_election uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.elections;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.status <> 'nominations' or e.eligibility_frozen_at is not null then
    return;
  end if;
  insert into public.election_eligible_voters (election_id, profile_id, full_name)
  select p_election, p.id, p.full_name
  from public.profiles p
  where p.deleted_at is null and p.workspace_role in ('super_admin', 'admin', 'shaper')
  on conflict do nothing;
  update public.elections set status = 'campaign', eligibility_frozen_at = now() where id = p_election;
  -- By the Chair, or by the clock (no actor)
  insert into public.election_log (election_id, actor_id, action, details)
  values (p_election,
          case when public.is_election_chair(p_election) then public.current_profile_id() end,
          'eligibility_frozen',
          (select count(*)::text || ' eligible voters' from public.election_eligible_voters where election_id = p_election));
end;
$$;

-- Nominations close by the clock: once the close date has passed, the list
-- freezes and the election moves to the campaign step. Does nothing
-- otherwise, so anyone signed in may call it (the Elections page does, on
-- every visit), and so can a scheduled job.
create or replace function public.election_sync(p_election uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.elections
             where id = p_election and status = 'nominations' and now() >= nominations_close_at) then
    perform public.freeze_election_eligibility(p_election);
  end if;
end;
$$;

--   draft -> nominations  needs positions, an observer and every date, with
--                         nominations still to close
--   nominations -> campaign  after the close date (election_sync() does it too)
create or replace function public.advance_election(p_election uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  e public.elections;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.chair_id is distinct from public.current_profile_id() then
    raise exception 'Only the Elections Chair can move the election on.' using errcode = '42501';
  end if;

  if e.status = 'draft' then
    if e.observer_id is null then
      raise exception 'Name the independent observer first.';
    end if;
    if e.nominations_open_at is null or e.nominations_close_at is null or e.campaign_open_at is null
       or e.campaign_close_at is null or e.voting_open_at is null or e.voting_close_at is null then
      raise exception 'Set every date in the timeline first.';
    end if;
    if e.nominations_close_at <= now() then
      raise exception 'The nominations closing date has already passed. Move it first.';
    end if;
    if not exists (select 1 from public.election_positions where election_id = p_election) then
      raise exception 'Add the positions on the ballot first.';
    end if;
    update public.elections set status = 'nominations' where id = p_election;
    perform public.log_election(p_election, 'nominations_opened');
    return 'nominations';

  elsif e.status = 'nominations' then
    if now() < e.nominations_close_at then
      raise exception 'Nominations are open until %.',
        to_char(e.nominations_close_at at time zone 'Africa/Lagos', 'FMDD FMMonth YYYY, HH24:MI');
    end if;
    perform public.freeze_election_eligibility(p_election);
    return 'campaign';
  end if;

  raise exception 'Nothing to move on: the election is in the % step.', public.election_phase(p_election);
end;
$$;

-- Publish every approved campaign page at once
create or replace function public.publish_campaign_pages(p_election uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  e       public.elections;
  v_count integer;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.chair_id is distinct from public.current_profile_id() then
    raise exception 'Only the Elections Chair publishes campaign pages.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) <> 'campaign' or e.pages_published_at is not null then
    raise exception 'Campaign pages are published once, after nominations close and before voting opens.';
  end if;
  if exists (select 1 from public.election_candidates where election_id = p_election
             and status <> 'withdrawn' and nomination_status = 'pending') then
    raise exception 'Accept or reject every nomination first.';
  end if;
  if exists (select 1 from public.election_candidates where election_id = p_election
             and status <> 'withdrawn' and nomination_status = 'approved' and status <> 'approved') then
    raise exception 'Every candidate''s page must be approved (or withdrawn) before pages go live together.';
  end if;
  select count(*) into v_count from public.election_candidates
  where election_id = p_election and status = 'approved' and nomination_status = 'approved';
  if v_count = 0 then
    raise exception 'There are no approved campaign pages to publish.';
  end if;
  update public.elections set pages_published_at = now() where id = p_election;
  perform public.log_election(p_election, 'pages_published', v_count::text || ' campaign pages');
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- Questions from Shapers: one question goes to every published candidate
-- for the position (not to the person asking, if they are one of them)
-- ---------------------------------------------------------------------
create or replace function public.ask_election_question(p_candidate uuid, p_question text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  c       public.election_candidates;
  v_me    uuid := public.current_profile_id();
  v_q     text := btrim(coalesce(p_question, ''));
  v_count integer;
begin
  if v_me is null or not public.is_current_shaper() then
    raise exception 'Only current Shapers can ask candidates questions.' using errcode = '42501';
  end if;
  select * into c from public.election_candidates where id = p_candidate;
  if c.id is null or not public.candidate_is_public(p_candidate)
     or public.election_phase(c.election_id) not in ('campaign', 'voting') then
    raise exception 'Questions open when campaign pages are published, until voting closes.';
  end if;
  if length(v_q) < 3 or length(v_q) > 500 then
    raise exception 'A question is 3 to 500 characters.';
  end if;
  insert into public.election_questions (candidate_id, asked_by, question)
  select x.id, v_me, v_q
  from public.election_candidates x
  where x.position_id = c.position_id and x.profile_id <> v_me and public.candidate_is_public(x.id);
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'You are the only candidate for this position, so there is nobody to ask.';
  end if;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- The eligibility list for the Chair and the observer: the frozen
-- snapshot, or before it freezes, the current Shapers who would be on it
-- ---------------------------------------------------------------------
create or replace function public.election_eligibility(p_election uuid)
returns table (profile_id uuid, full_name text, frozen boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.runs_election(p_election) then
    raise exception 'Only the Elections Chair and the observer see the eligibility list.' using errcode = '42501';
  end if;
  if exists (select 1 from public.elections e where e.id = p_election and e.eligibility_frozen_at is not null) then
    return query
      select v.profile_id, v.full_name, true
      from public.election_eligible_voters v where v.election_id = p_election
      order by v.full_name;
  else
    return query
      select p.id, p.full_name, false
      from public.profiles p
      where p.deleted_at is null and p.workspace_role in ('super_admin', 'admin', 'shaper')
      order by p.full_name;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Rights: signed-in people only (each function checks who may use it)
-- ---------------------------------------------------------------------
revoke execute on function public.can_see_election(uuid) from public, anon;
grant execute on function public.can_see_election(uuid) to authenticated;
revoke execute on function public.guard_election() from public, anon;
grant execute on function public.guard_election() to authenticated;
revoke execute on function public.guard_candidate() from public, anon;
grant execute on function public.guard_candidate() to authenticated;
revoke execute on function public.log_nomination() from public, anon;
grant execute on function public.log_nomination() to authenticated;
revoke execute on function public.decide_nomination(uuid, boolean, text) from public, anon;
grant execute on function public.decide_nomination(uuid, boolean, text) to authenticated;
revoke execute on function public.election_sync(uuid) from public, anon;
grant execute on function public.election_sync(uuid) to authenticated;
revoke execute on function public.advance_election(uuid) from public, anon;
grant execute on function public.advance_election(uuid) to authenticated;
revoke execute on function public.publish_campaign_pages(uuid) from public, anon;
grant execute on function public.publish_campaign_pages(uuid) to authenticated;
revoke execute on function public.ask_election_question(uuid, text) from public, anon;
grant execute on function public.ask_election_question(uuid, text) to authenticated;
revoke execute on function public.election_eligibility(uuid) from public, anon;
grant execute on function public.election_eligibility(uuid) to authenticated;
-- Internal step, called only from inside the functions above
revoke execute on function public.freeze_election_eligibility(uuid) from public, anon, authenticated;
