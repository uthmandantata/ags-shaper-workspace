-- =====================================================================
-- 018_elections_voting.sql: the second half of the Elections screens
-- (design/Ballot.dc.html and design/Results.dc.html).
--
-- 004's voting functions do the work and are unchanged: cast_vote() (who
-- voted and the ballot written apart, in one transaction), have_i_voted(),
-- election_turnout(), election_non_voters() (the Chair, during voting),
-- election_results() (sealed until voting closes), check_receipt(),
-- close_voting_early() (only once every eligible Shaper has voted) and
-- certify_election(). This file adds:
--
--   * notices: in-app notices, one row per person. Each person reads only
--     their own, through my_notices(). Nobody writes them directly.
--   * send_voting_reminder(): the Chair, while voting is open, sends a
--     notice to every eligible Shaper who hasn't voted (names only ever go
--     to the Chair; the notice goes to the Shaper). A reminder disappears
--     once its Shaper votes or voting closes.
--   * election_outcomes(): per position, once voting has closed (the same
--     seal as election_results()): elected, tied, unopposed or no
--     candidates, with the candidates concerned. Ties are the most votes
--     shared by two or more candidates. The first look after close also
--     deletes that election's leftover reminders.
--   * start_runoff(): the Chair starts a run-off for a tied position: a new
--     election with that position, the tied candidates' published pages,
--     the same frozen eligibility list, the same Chair, observer and rules,
--     and the voting window the Chair picks. The hub's rule ("within 3
--     days") is a placeholder until the Elections Chair confirms it, so the
--     window isn't limited here; the page shows the rule.
--   * elections.runoff_position_id: the tied position a run-off is for.
--     Only start_runoff() sets it, or runoff_of.
--
-- Still true from 004: no policy or function here gives super admins or
-- admins anything. A super admin sees exactly what a Shaper sees.
-- Needs 004 and 017. Doesn't need 006. Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- In-app notices
-- ---------------------------------------------------------------------
create table if not exists public.notices (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('election_reminder')),
  ref_id      uuid,                                        -- the election, for a reminder
  title       text not null check (length(title) <= 200),
  body        text check (length(body) <= 1000),
  link        text check (link is null or link ~ '^/[A-Za-z0-9/_?=&-]*$'),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notices_profile_idx on public.notices (profile_id, created_at desc);
alter table public.notices enable row level security;

drop policy if exists notices_select on public.notices;
create policy notices_select on public.notices for select to authenticated
  using (profile_id = public.current_profile_id());
revoke all on public.notices from anon, authenticated;
grant select on public.notices to authenticated;

-- The signed-in person's unread notices, newest first. Reminders to vote
-- are cleared first once their Shaper has voted or voting has closed.
create or replace function public.my_notices()
returns table (id uuid, kind text, ref_id uuid, title text, body text, link text, created_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := public.current_profile_id();
begin
  if v_me is null then
    return;
  end if;
  delete from public.notices n
  where n.profile_id = v_me and n.kind = 'election_reminder'
    and (public.election_phase(n.ref_id) is distinct from 'voting'
         or exists (select 1 from public.election_voters v where v.election_id = n.ref_id and v.profile_id = v_me));
  return query
    select n.id, n.kind, n.ref_id, n.title, n.body, n.link, n.created_at
    from public.notices n
    where n.profile_id = v_me and n.read_at is null
    order by n.created_at desc
    limit 20;
end;
$$;

create or replace function public.dismiss_notice(p_notice uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.notices set read_at = now()
  where id = p_notice and profile_id = public.current_profile_id() and read_at is null;
$$;

-- ---------------------------------------------------------------------
-- Reminders: the Chair, while voting is open. One reminder per Shaper per
-- election at a time (a new one replaces the last).
-- ---------------------------------------------------------------------
create or replace function public.send_voting_reminder(p_election uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  e       public.elections;
  v_count integer;
begin
  select * into e from public.elections where id = p_election;
  if e.id is null or not public.is_election_chair(p_election) then
    raise exception 'Only the Elections Chair sends reminders.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) <> 'voting' then
    raise exception 'Reminders go out while voting is open.';
  end if;

  delete from public.notices where kind = 'election_reminder' and ref_id = p_election;
  insert into public.notices (profile_id, kind, ref_id, title, body, link)
  select ev.profile_id, 'election_reminder', p_election,
         'You haven''t voted yet',
         left(e.title, 200) || ': voting closes ' ||
           to_char(e.voting_close_at at time zone 'Africa/Lagos', 'FMDD FMMonth "at" FMHH12:MI AM') ||
           '. Your vote is secret, and you can leave any position blank.',
         '/elections/ballot/' || p_election::text
  from public.election_eligible_voters ev
  where ev.election_id = p_election
    and not exists (select 1 from public.election_voters v
                    where v.election_id = p_election and v.profile_id = ev.profile_id);
  get diagnostics v_count = row_count;

  perform public.log_election(p_election, 'reminder_sent', v_count::text || ' Shapers');
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- Outcomes per position, once voting has closed. Uses election_results(),
-- so the same people see it at the same moment (and the ballots are
-- shuffled first, as there).
--   no_candidates  nobody stood
--   unopposed      one candidate, elected without a contest
--   elected        one candidate has the most votes
--   tied           two or more share the most votes: run-off needed
-- candidate_ids: the elected or unopposed candidate, or the tied ones.
-- ---------------------------------------------------------------------
create or replace function public.election_outcomes(p_election uuid)
returns table (position_id uuid, outcome text, candidate_ids uuid[], votes bigint, blanks bigint)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Refuses until voting has closed (election_results() checks), then clears any reminder still waiting
  perform 1 from public.election_results(p_election) limit 1;
  delete from public.notices where kind = 'election_reminder' and ref_id = p_election;
  return query
    with r as (
      select * from public.election_results(p_election)
    ), c as (
      select r.position_id, r.candidate_id, r.votes from r where r.candidate_id is not null
    ), per as (
      select p.id as pid,
             (select count(*) from c where c.position_id = p.id) as n,
             (select max(c.votes) from c where c.position_id = p.id) as top,
             coalesce((select sum(c.votes) from c where c.position_id = p.id), 0)::bigint as cast_votes,
             coalesce((select r.votes from r where r.position_id = p.id and r.candidate_id is null), 0)::bigint as blank_votes
      from public.election_positions p
      where p.election_id = p_election
    )
    select per.pid,
           case when per.n = 0 then 'no_candidates'
                when per.n = 1 then 'unopposed'
                when (select count(*) from c where c.position_id = per.pid and c.votes = per.top) > 1 then 'tied'
                else 'elected' end,
           coalesce(array(select c.candidate_id from c
                          where c.position_id = per.pid and c.votes = per.top
                          order by c.candidate_id), '{}'::uuid[]),
           per.cast_votes,
           per.blank_votes
    from per;
end;
$$;

-- ---------------------------------------------------------------------
-- Run-offs
-- ---------------------------------------------------------------------
alter table public.elections add column if not exists runoff_position_id uuid
  references public.election_positions (id) on delete set null;
create unique index if not exists elections_one_runoff_idx on public.elections (runoff_of, runoff_position_id)
  where runoff_of is not null and runoff_position_id is not null;

-- runoff_of and runoff_position_id are set only by start_runoff()
create or replace function public.guard_election_runoff()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.runoff_of := null;
    new.runoff_position_id := null;
  elsif (new.runoff_of, new.runoff_position_id) is distinct from (old.runoff_of, old.runoff_position_id) then
    raise exception 'Use the election functions to move the election on.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists elections_runoff_guard on public.elections;
create trigger elections_runoff_guard before insert or update on public.elections
  for each row execute function public.guard_election_runoff();

-- The Chair starts a run-off between the candidates tied for a position.
-- The run-off is ready for voting: its page is the tied candidates' pages,
-- already approved and published, and the eligibility list is the
-- original's frozen list. Returns the new election's id.
create or replace function public.start_runoff(p_election uuid, p_position uuid,
                                               p_voting_open_at timestamptz, p_voting_close_at timestamptz)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  e         public.elections;
  v_pos     public.election_positions;
  v_outcome text;
  v_tied    uuid[];
  v_new     uuid;
  v_new_pos uuid;
  v_cand    uuid;
  c         public.election_candidates;
begin
  select * into e from public.elections where id = p_election for update;
  if e.id is null or e.chair_id is distinct from public.current_profile_id() then
    raise exception 'Only the Elections Chair starts a run-off.' using errcode = '42501';
  end if;
  if public.election_phase(p_election) not in ('closed', 'certified') then
    raise exception 'A run-off can start once voting has closed.';
  end if;
  select * into v_pos from public.election_positions where id = p_position and election_id = p_election;
  if v_pos.id is null then
    raise exception 'That position is not on this ballot.';
  end if;
  if exists (select 1 from public.elections where runoff_of = p_election and runoff_position_id = p_position) then
    raise exception 'A run-off for % has already been started.', v_pos.title;
  end if;
  select o.outcome, o.candidate_ids into v_outcome, v_tied
  from public.election_outcomes(p_election) o where o.position_id = p_position;
  if v_outcome is distinct from 'tied' then
    raise exception 'There is no tie for %, so there is nothing to run off.', v_pos.title;
  end if;
  if p_voting_open_at is null or p_voting_close_at is null then
    raise exception 'Set when run-off voting opens and closes.';
  end if;
  if p_voting_open_at <= now() then
    raise exception 'Run-off voting must open in the future.';
  end if;
  if p_voting_close_at <= p_voting_open_at then
    raise exception 'Run-off voting must close after it opens.';
  end if;

  -- The run-off: nominations and the campaign are carried over, so they
  -- are marked as over the moment it starts
  insert into public.elections (title, year, chair_id, observer_id, observer_label, rules,
                                nominations_open_at, nominations_close_at, campaign_open_at, campaign_close_at,
                                voting_open_at, voting_close_at, runoff_of, runoff_position_id)
  values (left(e.title || ': ' || v_pos.title || ' run-off', 200), e.year, e.chair_id, e.observer_id, e.observer_label, e.rules,
          now() - interval '1 second', now(), now(), p_voting_open_at,
          p_voting_open_at, p_voting_close_at, p_election, p_position)
  returning id into v_new;

  insert into public.election_positions (election_id, title, sort_order)
  values (v_new, v_pos.title, v_pos.sort_order)
  returning id into v_new_pos;

  for c in select * from public.election_candidates where id = any (v_tied) order by sort_order, full_name loop
    insert into public.election_candidates (election_id, position_id, profile_id, hub_role, shaper_since, sort_order,
                                            photo_path, pitch, why_running, track_record, priorities,
                                            video_path, video_seconds, video_url)
    values (v_new, v_new_pos, c.profile_id, c.hub_role, c.shaper_since, c.sort_order,
            c.photo_path, c.pitch, c.why_running, c.track_record, c.priorities,
            c.video_path, c.video_seconds, c.video_url)
    returning id into v_cand;
    update public.election_candidates
    set status = 'approved', approved_at = now(),
        nomination_status = 'approved', nomination_decided_at = now()
    where id = v_cand;
  end loop;

  insert into public.election_eligible_voters (election_id, profile_id, full_name)
  select v_new, ev.profile_id, ev.full_name
  from public.election_eligible_voters ev where ev.election_id = p_election;

  update public.elections
  set status = 'campaign', eligibility_frozen_at = now(), pages_published_at = now()
  where id = v_new;

  perform public.log_election(p_election, 'runoff_started', v_pos.title);
  perform public.log_election(v_new, 'runoff_created',
    array_length(v_tied, 1)::text || ' tied candidates for ' || v_pos.title || ', '
    || (select count(*)::text from public.election_eligible_voters where election_id = v_new) || ' eligible voters');
  return v_new;
end;
$$;

-- ---------------------------------------------------------------------
-- Rights: signed-in people only (each function checks who may use it)
-- ---------------------------------------------------------------------
revoke execute on function public.my_notices() from public, anon;
grant execute on function public.my_notices() to authenticated;
revoke execute on function public.dismiss_notice(uuid) from public, anon;
grant execute on function public.dismiss_notice(uuid) to authenticated;
revoke execute on function public.send_voting_reminder(uuid) from public, anon;
grant execute on function public.send_voting_reminder(uuid) to authenticated;
revoke execute on function public.election_outcomes(uuid) from public, anon;
grant execute on function public.election_outcomes(uuid) to authenticated;
revoke execute on function public.guard_election_runoff() from public, anon;
grant execute on function public.guard_election_runoff() to authenticated;
revoke execute on function public.start_runoff(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.start_runoff(uuid, uuid, timestamptz, timestamptz) to authenticated;
