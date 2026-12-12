-- =====================================================================
-- 004_elections.sql: elections with a secret ballot
-- Tables and rules only. The election screens are built after launch
-- (design/Elections, Candidate, Ballot and Results .dc.html).
--
-- How the rules are enforced:
--   * The Elections Chair named on the election runs it. The independent
--     observer checks the setup and confirms the count.
--   * Super admins get no extra rights here, ever. No policy or function in
--     this file checks is_super_admin() or is_admin(). A super admin who is a
--     current Shaper sees exactly what every Shaper sees: the timeline, the
--     published campaign pages, their own ballot, turnout, and the results
--     once voting closes. The Elections Chair and the observer cannot be
--     super admins.
--   * Secret ballot. election_voters (who voted) and election_ballots (what
--     was chosen) share no column, key or timestamp. Both are written in one
--     transaction by cast_vote(). Nobody can read either table directly: all
--     access goes through the functions at the end of this file. When voting
--     closes, ballots are copied in random order under new random ids, which
--     wipes the insert order and transaction ids that could otherwise link a
--     ballot to its voter row.
--   * Vote counts stay sealed for everyone until voting closes. Results then
--     open for everyone at the same moment, without anyone pressing a button.
--
-- NEVER read the election tables with the Supabase service role key or as
-- the database owner (SQL editor). Both get around every rule in this file.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.elections (
  id                     uuid primary key default gen_random_uuid(),
  title                  text not null,                     -- "2027 leadership election"
  year                   smallint not null check (year between 2020 and 2100),
  status                 text not null default 'draft'
                         check (status in ('draft', 'nominations', 'campaign', 'voting', 'closed', 'certified')),
  nominations_open_at    timestamptz,
  nominations_close_at   timestamptz,
  campaign_open_at       timestamptz,                       -- campaign pages go live together
  voting_open_at         timestamptz,
  voting_close_at        timestamptz,                       -- results open at this moment
  closed_early_at        timestamptz,
  chair_id               uuid not null references public.profiles (id),
  observer_id            uuid references public.profiles (id),
  observer_label         text,                              -- "Alum" or "Member, Lagos Hub"
  runoff_of              uuid references public.elections (id),  -- ties go to a run-off within 3 days
  eligibility_frozen_at  timestamptz,
  pages_published_at     timestamptz,
  ballots_sealed_at      timestamptz,                       -- when ballots were shuffled after close
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (observer_id is null or observer_id <> chair_id),
  check (nominations_close_at is null or nominations_open_at is null or nominations_close_at > nominations_open_at),
  check (voting_open_at is null or nominations_close_at is null or voting_open_at > nominations_close_at),
  check (voting_close_at is null or voting_open_at is null or voting_close_at > voting_open_at)
);

create table public.election_positions (
  id          uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections (id) on delete cascade,
  title       text not null,                                -- Curator, Vice Curator, Hub Secretary, Lead, Finance
  sort_order  smallint not null default 100,
  created_at  timestamptz not null default now(),
  unique (election_id, title)
);

-- Word count for the campaign page limits
create or replace function public.word_count(p text)
returns integer
language sql immutable set search_path = ''
as $$
  select case when p is null or btrim(p) = '' then 0
              else coalesce(array_length(regexp_split_to_array(btrim(p), '\s+'), 1), 0) end;
$$;

-- One row per candidate per position, with the campaign page. Every
-- candidate gets the same template (design/Candidate.dc.html).
create table public.election_candidates (
  id             uuid primary key default gen_random_uuid(),
  election_id    uuid not null references public.elections (id) on delete cascade,
  position_id    uuid not null references public.election_positions (id) on delete cascade,
  profile_id     uuid not null references public.profiles (id),
  full_name      text not null,                             -- copied at nomination
  hub_role       text,                                      -- copied at nomination, e.g. "Lead, Finance"
  shaper_since   smallint,
  sort_order     smallint not null default 100,             -- A, B, C on the ballot
  photo_path     text,
  pitch          text check (public.word_count(pitch) <= 20),
  why_running    text check (public.word_count(why_running) <= 250),
  track_record   jsonb not null default '[]'::jsonb         -- [{"title": "...", "change": "..."}] x3
                 check (jsonb_typeof(track_record) = 'array' and jsonb_array_length(track_record) <= 3),
  priorities     jsonb not null default '[]'::jsonb         -- [{"title": "...", "how": "..."}] x3
                 check (jsonb_typeof(priorities) = 'array' and jsonb_array_length(priorities) <= 3),
  video_path     text,
  video_seconds  smallint check (video_seconds between 1 and 60),
  status         text not null default 'draft'
                 check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'withdrawn')),
  chair_note     text,                                      -- what the Chair asked to change
  approved_at    timestamptz,
  nominated_by   uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (position_id, profile_id),
  check (video_path is null or video_seconds is not null)
);
create index election_candidates_election_idx on public.election_candidates (election_id, position_id, sort_order);

create table public.election_questions (
  id           uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.election_candidates (id) on delete cascade,
  asked_by     uuid references public.profiles (id) on delete set null,
  question     text not null check (length(question) between 3 and 500),
  answer       text check (length(answer) <= 2000),
  answered_at  timestamptz,
  is_hidden    boolean not null default false,              -- the Chair can hide a question
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index election_questions_candidate_idx on public.election_questions (candidate_id);

-- The eligibility list, frozen when nominations close. Later membership
-- changes do not touch it.
create table public.election_eligible_voters (
  election_id uuid not null references public.elections (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id),
  full_name   text not null,
  primary key (election_id, profile_id)
);

-- Who has voted. No timestamp and no link to a ballot.
create table public.election_voters (
  election_id uuid not null references public.elections (id) on delete cascade,
  profile_id  uuid not null references public.profiles (id),
  primary key (election_id, profile_id)
);

-- The ballots. Random id, no voter column, no timestamp.
create table public.election_ballots (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.elections (id) on delete cascade,
  receipt_hash text not null,
  unique (election_id, receipt_hash)
);

-- One row per position on each ballot. candidate_id empty = left blank.
create table public.election_ballot_choices (
  ballot_id    uuid not null references public.election_ballots (id) on delete cascade,
  position_id  uuid not null references public.election_positions (id) on delete cascade,
  candidate_id uuid references public.election_candidates (id) on delete cascade,
  primary key (ballot_id, position_id)
);

create table public.election_certifications (
  election_id  uuid not null references public.elections (id) on delete cascade,
  role         text not null check (role in ('chair', 'observer')),
  profile_id   uuid not null references public.profiles (id),
  confirmed_at timestamptz not null default now(),
  note         text,
  primary key (election_id, role)
);

-- What the Chair did, for the observer to check. Never records votes.
create table public.election_log (
  id          bigint generated always as identity primary key,
  election_id uuid not null references public.elections (id) on delete cascade,
  at          timestamptz not null default now(),
  actor_id    uuid references public.profiles (id),
  action      text not null,
  details     text
);
create index election_log_election_idx on public.election_log (election_id, at);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
-- Where the election really is. Voting opens and closes by the clock, so
-- results open the moment voting closes even if nobody is online.
create or replace function public.election_phase(p_election uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when e.status = 'certified' then 'certified'
    when e.status in ('campaign', 'voting', 'closed')
         and (e.closed_early_at is not null or now() >= e.voting_close_at) then 'closed'
    when e.status in ('campaign', 'voting') and now() >= e.voting_open_at then 'voting'
    else e.status
  end
  from public.elections e where e.id = p_election;
$$;

create or replace function public.is_election_chair(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.elections
                 where id = p_election and chair_id = public.current_profile_id());
$$;

create or replace function public.is_election_observer(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.elections
                 where id = p_election and observer_id = public.current_profile_id());
$$;

-- Chair or observer: sees the whole setup (positions, all candidates, the
-- eligibility list, the log). Never votes or counts before close.
create or replace function public.runs_election(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_election_chair(p_election) or public.is_election_observer(p_election);
$$;

create or replace function public.can_see_election(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_member() or public.runs_election(p_election);
$$;

create or replace function public.pages_published(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.elections where id = p_election and pages_published_at is not null);
$$;

create or replace function public.candidate_election(p_candidate uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select election_id from public.election_candidates where id = p_candidate;
$$;

create or replace function public.is_candidate(p_candidate uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.election_candidates
                 where id = p_candidate and profile_id = public.current_profile_id());
$$;

create or replace function public.candidate_is_public(p_candidate uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.election_candidates c join public.elections e on e.id = c.election_id
                 where c.id = p_candidate and c.status = 'approved' and e.pages_published_at is not null);
$$;

-- Called from the triggers and functions in this file. The triggers run as
-- the signed-in person, so they need to be able to call it; it only accepts
-- entries from the Chair, the observer or a candidate in that election.
create or replace function public.log_election(p_election uuid, p_action text, p_details text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_profile_id() is not null
     and not public.runs_election(p_election)
     and not exists (select 1 from public.election_candidates
                     where election_id = p_election and profile_id = public.current_profile_id()) then
    raise exception 'Only the people running this election can add to its log.' using errcode = '42501';
  end if;
  insert into public.election_log (election_id, actor_id, action, details)
  values (p_election, public.current_profile_id(), p_action, p_details);
end;
$$;

-- An election that has started and is not certified yet
create or replace function public.profile_runs_live_election(p_profile uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.elections
                 where status <> 'certified' and (chair_id = p_profile or observer_id = p_profile));
$$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
-- The Chair and the observer can never be super admins. This also stops a
-- super admin being made Chair, or the Chair being made a super admin.
create or replace function public.guard_election_people()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.workspace_role = 'super_admin' and public.profile_runs_live_election(new.id) then
    raise exception 'The Elections Chair and the independent observer cannot be super admins while an election is running.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger profiles_election_guard before update of workspace_role on public.profiles
  for each row execute function public.guard_election_people();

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

  -- These change only through the functions below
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
  if v_phase in ('voting', 'closed', 'certified')
     and (new.nominations_open_at, new.nominations_close_at, new.campaign_open_at, new.voting_open_at, new.voting_close_at)
         is distinct from
         (old.nominations_open_at, old.nominations_close_at, old.campaign_open_at, old.voting_open_at, old.voting_close_at) then
    raise exception 'The timeline cannot change once voting has started.' using errcode = '42501';
  end if;
  if v_phase in ('nominations', 'campaign') and new.voting_open_at is distinct from old.voting_open_at
     and new.voting_open_at <= now() then
    raise exception 'Voting cannot be moved to a time that has already passed.';
  end if;

  perform public.log_election(old.id, 'settings_changed', null);
  return new;
end;
$$;
create trigger elections_guard before insert or update on public.elections
  for each row execute function public.guard_election();

-- Positions change only before campaign pages are written
create or replace function public.guard_election_position()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_election uuid := case when tg_op = 'DELETE' then old.election_id else new.election_id end;
begin
  if public.election_phase(v_election) not in ('draft', 'nominations') and not public.is_trusted_session() then
    raise exception 'Positions are fixed once nominations close.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.election_id <> old.election_id then
    raise exception 'A position cannot move to another election.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger election_positions_guard before insert or update or delete on public.election_positions
  for each row execute function public.guard_election_position();

-- Candidates write their own page; the Chair approves. Nobody edits a page
-- once pages are published, except to withdraw.
create or replace function public.guard_candidate()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_phase    text := public.election_phase(new.election_id);
  v_chair    boolean := public.is_election_chair(new.election_id);
  v_me       uuid := public.current_profile_id();
  v_profile  public.profiles;
  v_content_changed boolean;
begin
  new.updated_at := now();
  if exists (select 1 from public.election_positions where id = new.position_id and election_id <> new.election_id) then
    raise exception 'That position belongs to another election.';
  end if;

  if tg_op = 'INSERT' then
    if v_phase not in ('draft', 'nominations') and not public.is_trusted_session() then
      raise exception 'Nominations are closed.' using errcode = '42501';
    end if;
    if exists (select 1 from public.elections where id = new.election_id
               and new.profile_id in (chair_id, coalesce(observer_id, chair_id))) then
      raise exception 'The Elections Chair and the observer cannot stand.' using errcode = '42501';
    end if;
    select * into v_profile from public.profiles where id = new.profile_id and deleted_at is null;
    if v_profile.id is null or v_profile.workspace_role not in ('super_admin', 'admin', 'shaper') then
      raise exception 'Only current Shapers can stand.';
    end if;
    new.full_name    := v_profile.full_name;
    new.hub_role     := coalesce(new.hub_role, v_profile.headline);
    new.shaper_since := coalesce(new.shaper_since, v_profile.joined_year);
    new.status       := 'draft';
    new.approved_at  := null;
    new.nominated_by := v_me;
    return new;
  end if;

  if public.is_trusted_session() then
    return new;
  end if;

  if new.election_id <> old.election_id or new.profile_id <> old.profile_id or new.position_id <> old.position_id
     or new.full_name <> old.full_name then
    raise exception 'A candidacy cannot be moved.' using errcode = '42501';
  end if;

  -- Withdrawing is always allowed for the candidate, until voting starts
  if new.status = 'withdrawn' and old.status <> 'withdrawn' then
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
    (to_jsonb(new) - array['status', 'chair_note', 'approved_at', 'updated_at', 'sort_order'])
    <> (to_jsonb(old) - array['status', 'chair_note', 'approved_at', 'updated_at', 'sort_order']);

  if old.profile_id = v_me then
    -- The candidate: page content, and submitting it for approval
    if new.chair_note is distinct from old.chair_note or new.sort_order <> old.sort_order then
      raise exception 'Only the Chair can change that.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not (new.status = 'submitted' and old.status in ('draft', 'changes_requested')) then
      raise exception 'Candidates can only submit their page for approval.' using errcode = '42501';
    end if;
    if v_content_changed and old.status in ('submitted', 'approved') then
      new.status := 'draft';                                  -- edited after submitting: submit again
      new.approved_at := null;
    end if;
    if new.status = 'submitted' then
      if new.photo_path is null or public.word_count(new.pitch) = 0 or public.word_count(new.why_running) = 0
         or jsonb_array_length(new.track_record) <> 3 or jsonb_array_length(new.priorities) <> 3 then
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
      new.approved_at := case when new.status = 'approved' then now() end;
      perform public.log_election(new.election_id, 'candidate_' || new.status, new.full_name);
    end if;
    return new;
  end if;

  raise exception 'You cannot change this campaign page.' using errcode = '42501';
end;
$$;
create trigger election_candidates_guard before insert or update on public.election_candidates
  for each row execute function public.guard_candidate();

-- Questions: Shapers ask, the candidate answers, the Chair can hide
create or replace function public.guard_question()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_election uuid := public.candidate_election(new.candidate_id);
begin
  new.updated_at := now();
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if not public.candidate_is_public(new.candidate_id)
       or public.election_phase(v_election) not in ('campaign', 'voting') then
      raise exception 'Questions open when campaign pages are published, until voting closes.';
    end if;
    new.asked_by := public.current_profile_id();
    new.answer := null;
    new.answered_at := null;
    new.is_hidden := false;
    return new;
  end if;
  if new.candidate_id <> old.candidate_id or new.question <> old.question or new.asked_by is distinct from old.asked_by then
    raise exception 'A question cannot be edited once asked.' using errcode = '42501';
  end if;
  if new.answer is distinct from old.answer then
    if not public.is_candidate(new.candidate_id) then
      raise exception 'Only the candidate can answer.' using errcode = '42501';
    end if;
    new.answered_at := now();
  end if;
  if new.is_hidden is distinct from old.is_hidden and not public.is_election_chair(v_election) then
    raise exception 'Only the Chair can hide a question.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger election_questions_guard before insert or update on public.election_questions
  for each row execute function public.guard_question();

-- ---------------------------------------------------------------------
-- Row level security. No policy mentions super admins or admins.
-- election_voters, election_ballots and election_ballot_choices have NO
-- policies at all, so nobody can read or write them except through the
-- functions below.
-- ---------------------------------------------------------------------
alter table public.elections                enable row level security;
alter table public.election_positions       enable row level security;
alter table public.election_candidates      enable row level security;
alter table public.election_questions       enable row level security;
alter table public.election_eligible_voters enable row level security;
alter table public.election_voters          enable row level security;
alter table public.election_ballots         enable row level security;
alter table public.election_ballot_choices  enable row level security;
alter table public.election_certifications  enable row level security;
alter table public.election_log             enable row level security;

create policy elections_select on public.elections for select to authenticated
  using (public.can_see_election(id));
create policy elections_insert on public.elections for insert to authenticated
  with check (chair_id = public.current_profile_id());
create policy elections_update on public.elections for update to authenticated
  using (chair_id = public.current_profile_id()) with check (chair_id = public.current_profile_id());

create policy positions_select on public.election_positions for select to authenticated
  using (public.can_see_election(election_id));
create policy positions_insert on public.election_positions for insert to authenticated
  with check (public.is_election_chair(election_id));
create policy positions_update on public.election_positions for update to authenticated
  using (public.is_election_chair(election_id)) with check (public.is_election_chair(election_id));
create policy positions_delete on public.election_positions for delete to authenticated
  using (public.is_election_chair(election_id));

create policy candidates_select on public.election_candidates for select to authenticated
  using (public.runs_election(election_id)
         or profile_id = public.current_profile_id()
         or (status = 'approved' and public.pages_published(election_id) and public.can_see_election(election_id)));
create policy candidates_insert on public.election_candidates for insert to authenticated
  with check (public.is_election_chair(election_id)
              or (profile_id = public.current_profile_id() and public.is_current_shaper()));
create policy candidates_update on public.election_candidates for update to authenticated
  using (public.is_election_chair(election_id) or profile_id = public.current_profile_id())
  with check (public.is_election_chair(election_id) or profile_id = public.current_profile_id());
create policy candidates_delete on public.election_candidates for delete to authenticated
  using (public.is_election_chair(election_id) and public.election_phase(election_id) in ('draft', 'nominations'));

create policy questions_select on public.election_questions for select to authenticated
  using (public.runs_election(public.candidate_election(candidate_id))
         or public.is_candidate(candidate_id)
         or asked_by = public.current_profile_id()
         or (not is_hidden and public.candidate_is_public(candidate_id) and public.is_member()));
create policy questions_insert on public.election_questions for insert to authenticated
  with check (public.is_current_shaper() and asked_by = public.current_profile_id());
create policy questions_update on public.election_questions for update to authenticated
  using (public.is_candidate(candidate_id) or public.is_election_chair(public.candidate_election(candidate_id)))
  with check (public.is_candidate(candidate_id) or public.is_election_chair(public.candidate_election(candidate_id)));

create policy eligible_select on public.election_eligible_voters for select to authenticated
  using (public.runs_election(election_id) or profile_id = public.current_profile_id());

create policy certifications_select on public.election_certifications for select to authenticated
  using (public.can_see_election(election_id));

create policy election_log_select on public.election_log for select to authenticated
  using (public.runs_election(election_id));

-- ---------------------------------------------------------------------
-- Functions: running the election (Chair only unless noted)
-- ---------------------------------------------------------------------
-- Move the election to its next step:
--   draft -> nominations  needs positions, an observer and the full timeline
--   nominations -> campaign  freezes the eligibility list
-- Voting then opens and closes by the clock. Certification is certify_election().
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
       or e.voting_open_at is null or e.voting_close_at is null then
      raise exception 'Set every date in the timeline first.';
    end if;
    if not exists (select 1 from public.election_positions where election_id = p_election) then
      raise exception 'Add the positions on the ballot first.';
    end if;
    update public.elections set status = 'nominations' where id = p_election;
    perform public.log_election(p_election, 'nominations_opened');
    return 'nominations';

  elsif e.status = 'nominations' then
    if now() < e.nominations_close_at then
      raise exception 'Nominations are open until %.', e.nominations_close_at;
    end if;
    if now() >= e.voting_open_at then
      raise exception 'Voting time has already started. Move the voting dates first.';
    end if;
    insert into public.election_eligible_voters (election_id, profile_id, full_name)
    select p_election, p.id, p.full_name
    from public.profiles p
    where p.deleted_at is null and p.workspace_role in ('super_admin', 'admin', 'shaper');
    update public.elections set status = 'campaign', eligibility_frozen_at = now() where id = p_election;
    perform public.log_election(p_election, 'eligibility_frozen',
      (select count(*)::text || ' eligible voters' from public.election_eligible_voters where election_id = p_election));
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
    raise exception 'Campaign pages are published once, during the campaign step.';
  end if;
  if exists (select 1 from public.election_candidates where election_id = p_election
             and status not in ('approved', 'withdrawn')) then
    raise exception 'Every candidate''s page must be approved (or withdrawn) before pages go live together.';
  end if;
  select count(*) into v_count from public.election_candidates where election_id = p_election and status = 'approved';
  update public.elections set pages_published_at = now() where id = p_election;
  perform public.log_election(p_election, 'pages_published', v_count::text || ' campaign pages');
  return v_count;
end;
$$;

-- Shuffle the ballots once voting has closed: copy them in random order
-- under new random ids, so neither row order nor transaction ids can tie a
-- ballot back to the moment its voter row was written.
create or replace function public.seal_ballots(p_election uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.elections;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.ballots_sealed_at is not null or public.election_phase(p_election) not in ('closed', 'certified') then
    return;
  end if;

  create temporary table seal_b on commit drop as
    select b.id as old_id, gen_random_uuid() as new_id, b.receipt_hash
    from public.election_ballots b where b.election_id = p_election;
  create temporary table seal_c on commit drop as
    select c.ballot_id, c.position_id, c.candidate_id
    from public.election_ballot_choices c join pg_temp.seal_b b on b.old_id = c.ballot_id;

  delete from public.election_ballots where election_id = p_election;

  insert into public.election_ballots (id, election_id, receipt_hash)
  select new_id, p_election, receipt_hash from pg_temp.seal_b order by random();
  insert into public.election_ballot_choices (ballot_id, position_id, candidate_id)
  select b.new_id, c.position_id, c.candidate_id
  from pg_temp.seal_c c join pg_temp.seal_b b on b.old_id = c.ballot_id
  order by random();

  drop table pg_temp.seal_c;
  drop table pg_temp.seal_b;

  update public.elections
  set ballots_sealed_at = now(), status = case when status = 'certified' then status else 'closed' end
  where id = p_election;
end;
$$;

-- "Close voting early": only once every eligible Shaper has voted, so the
-- Chair cannot cut voting short.
create or replace function public.close_voting_early(p_election uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.elections;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.chair_id is distinct from public.current_profile_id() then
    raise exception 'Only the Elections Chair can close voting.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) <> 'voting' then
    raise exception 'Voting is not open.';
  end if;
  if (select count(*) from public.election_voters where election_id = p_election)
     < (select count(*) from public.election_eligible_voters where election_id = p_election) then
    raise exception 'Voting can only close early once every eligible Shaper has voted.';
  end if;
  update public.elections set closed_early_at = now() where id = p_election;
  perform public.log_election(p_election, 'voting_closed_early');
  perform public.seal_ballots(p_election);
end;
$$;

-- The Chair and the observer each confirm the count. Both = certified.
create or replace function public.certify_election(p_election uuid, p_note text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
begin
  if public.election_phase(p_election) <> 'closed' then
    raise exception 'The count can be confirmed once voting has closed.';
  end if;
  v_role := case when public.is_election_chair(p_election) then 'chair'
                 when public.is_election_observer(p_election) then 'observer' end;
  if v_role is null then
    raise exception 'Only the Elections Chair and the independent observer confirm the count.' using errcode = '42501';
  end if;
  perform public.seal_ballots(p_election);
  insert into public.election_certifications (election_id, role, profile_id, note)
  values (p_election, v_role, public.current_profile_id(), p_note)
  on conflict (election_id, role) do nothing;
  perform public.log_election(p_election, 'count_confirmed_by_' || v_role);

  if (select count(*) from public.election_certifications where election_id = p_election) = 2 then
    update public.elections set status = 'certified' where id = p_election;
    return 'certified';
  end if;
  return 'waiting for the ' || case v_role when 'chair' then 'observer' else 'Elections Chair' end;
end;
$$;

-- ---------------------------------------------------------------------
-- Functions: voting and results
-- ---------------------------------------------------------------------
-- Cast a vote. p_choices maps position id to candidate id; a missing
-- position, or null, is left blank. Writes "who voted" and "the ballot" in
-- one transaction, with nothing that links them. Returns the receipt code,
-- shown once and never stored.
create or replace function public.cast_vote(p_election uuid, p_choices jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_me       uuid := public.current_profile_id();
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes    bytea;
  v_raw      text;
  v_code     text;
  v_ballot   uuid;
  v_key      text;
  v_tries    integer := 0;
begin
  if v_me is null then
    raise exception 'Sign in to vote.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) <> 'voting' then
    raise exception 'Voting is not open.';
  end if;
  if not exists (select 1 from public.election_eligible_voters where election_id = p_election and profile_id = v_me) then
    raise exception 'You are not on the eligibility list for this election.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_choices, '{}'::jsonb)) <> 'object' then
    raise exception 'Choices must be a map of position to candidate.';
  end if;

  -- Every key must be a position on this ballot; every value an approved candidate for that position
  for v_key in select jsonb_object_keys(coalesce(p_choices, '{}'::jsonb)) loop
    if not exists (select 1 from public.election_positions where id::text = v_key and election_id = p_election) then
      raise exception 'Unknown position on this ballot.';
    end if;
    if jsonb_typeof(p_choices -> v_key) <> 'null' and not exists (
      select 1 from public.election_candidates
      where id::text = p_choices ->> v_key and position_id::text = v_key and status = 'approved') then
      raise exception 'Unknown candidate for this position.';
    end if;
  end loop;

  -- Who voted (fails if this person has already voted)
  begin
    insert into public.election_voters (election_id, profile_id) values (p_election, v_me);
  exception when unique_violation then
    raise exception 'You have already voted. A vote cannot be changed once cast.';
  end;

  -- The ballot, with a receipt code only its hash is kept of
  loop
    v_bytes := extensions.gen_random_bytes(7);
    v_raw := '';
    for i in 0..6 loop
      v_raw := v_raw || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    v_code := substr(v_raw, 1, 2) || '-' || substr(v_raw, 3, 3) || '-' || substr(v_raw, 6, 2);
    begin
      insert into public.election_ballots (election_id, receipt_hash)
      values (p_election, encode(extensions.digest(p_election::text || ':' || v_code, 'sha256'), 'hex'))
      returning id into v_ballot;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 5 then raise; end if;
    end;
  end loop;

  insert into public.election_ballot_choices (ballot_id, position_id, candidate_id)
  select v_ballot, p.id, nullif(p_choices ->> p.id::text, '')::uuid
  from public.election_positions p
  where p.election_id = p_election;

  return v_code;
end;
$$;

create or replace function public.have_i_voted(p_election uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.election_voters
                 where election_id = p_election and profile_id = public.current_profile_id());
$$;

-- "24 of 35 Shapers have voted". Everyone who can see the election.
create or replace function public.election_turnout(p_election uuid)
returns table (voted bigint, eligible bigint)
language sql stable security definer set search_path = ''
as $$
  select (select count(*) from public.election_voters v where v.election_id = p_election),
         (select count(*) from public.election_eligible_voters ev where ev.election_id = p_election)
  where public.can_see_election(p_election);
$$;

-- Who hasn't voted: the Elections Chair only, during voting, names only
create or replace function public.election_non_voters(p_election uuid)
returns table (profile_id uuid, full_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_election_chair(p_election) then
    raise exception 'Only the Elections Chair sees who has not voted.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) <> 'voting' then
    raise exception 'This list is only available while voting is open.';
  end if;
  return query
    select ev.profile_id, ev.full_name
    from public.election_eligible_voters ev
    where ev.election_id = p_election
      and not exists (select 1 from public.election_voters v
                      where v.election_id = p_election and v.profile_id = ev.profile_id)
    order by ev.full_name;
end;
$$;

-- Results: sealed for everyone until voting closes, then open to everyone.
-- One row per candidate, plus one row per position (candidate empty) for blanks.
create or replace function public.election_results(p_election uuid)
returns table (position_id uuid, position_title text, position_order smallint,
               candidate_id uuid, candidate_name text, votes bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_see_election(p_election) then
    raise exception 'You cannot see this election.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) not in ('closed', 'certified') then
    raise exception 'Vote counts are sealed until voting closes.' using errcode = '42501';
  end if;
  perform public.seal_ballots(p_election);
  return query
    select p.id, p.title, p.sort_order, c.id, c.full_name,
           (select count(*) from public.election_ballot_choices bc
            where bc.position_id = p.id and bc.candidate_id = c.id)
    from public.election_positions p
    join public.election_candidates c on c.position_id = p.id and c.status = 'approved'
    where p.election_id = p_election
    union all
    select p.id, p.title, p.sort_order, null::uuid, null::text,
           (select count(*) from public.election_ballot_choices bc
            where bc.position_id = p.id and bc.candidate_id is null)
    from public.election_positions p
    where p.election_id = p_election
    order by 3, 6 desc;
end;
$$;

-- Check a receipt code once results are open. Says only whether the ballot
-- was counted, never what was on it, so a receipt cannot prove to anyone
-- else how its holder voted.
create or replace function public.check_receipt(p_election uuid, p_code text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if public.election_phase(p_election) not in ('closed', 'certified') then
    raise exception 'Receipt codes can be checked once voting has closed.';
  end if;
  if length(v_code) <> 7 then
    return false;
  end if;
  v_code := substr(v_code, 1, 2) || '-' || substr(v_code, 3, 3) || '-' || substr(v_code, 6, 2);
  return exists (
    select 1 from public.election_ballots
    where election_id = p_election
      and receipt_hash = encode(extensions.digest(p_election::text || ':' || v_code, 'sha256'), 'hex'));
end;
$$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
-- Only the election tables are touched here, so the grants made in 002 and
-- 003 (the public website's column grants, the access log) stay as they are.
revoke all on public.elections, public.election_positions, public.election_candidates, public.election_questions,
  public.election_eligible_voters, public.election_voters, public.election_ballots, public.election_ballot_choices,
  public.election_certifications, public.election_log from anon, authenticated;
grant select, insert, update on public.elections, public.election_questions to authenticated;
grant select, insert, update, delete on public.election_positions, public.election_candidates to authenticated;
grant select on public.election_eligible_voters, public.election_certifications, public.election_log to authenticated;
-- election_voters, election_ballots and election_ballot_choices: no grants at all

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.open_intake() to anon;
grant execute on function public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb) to anon;
grant execute on function public.current_hub_year() to anon;
-- Internal steps, called only from inside other functions
revoke execute on function public.seal_ballots(uuid) from authenticated;
revoke execute on function public.log_access(text, uuid, text) from authenticated;
