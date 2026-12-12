-- =====================================================================
-- 001_core.sql: people, committees and roles
-- Run first. Creates profiles, contact details, the 19 committees,
-- committee memberships (per hub year) and each person's workspace role.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
-- Workspace role per person. NULL means "signed up, not given access yet".
create type public.workspace_role as enum ('super_admin', 'admin', 'shaper', 'alumni');

-- Role inside a committee. Lead, co-lead and chair all count as committee leads.
create type public.committee_role as enum ('member', 'lead', 'co-lead', 'chair');

-- ---------------------------------------------------------------------
-- Workspace settings (one row)
-- Changing current_hub_year at handover ends last year's committee rights
-- automatically, because rights only count for the current hub year.
-- ---------------------------------------------------------------------
create table public.workspace_settings (
  id               boolean primary key default true check (id),
  hub_name         text not null default 'Abuja Global Shapers Hub',
  current_hub_year text not null check (current_hub_year ~ '^\d{4}-\d{4}$'),
  handover_date    date,
  updated_at       timestamptz not null default now()
);

insert into public.workspace_settings (current_hub_year, handover_date)
values ('2026-2027', '2027-06-27');

-- The hub year that rights count for, e.g. '2026-2027'
create or replace function public.current_hub_year()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select current_hub_year from public.workspace_settings where id;
$$;

-- ---------------------------------------------------------------------
-- Profiles: one per member. user_id links to a login (auth.users) and is
-- empty for demo members and for people who have not signed up yet.
-- ---------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid unique references auth.users (id) on delete set null,
  full_name      text not null,
  headline       text,                                   -- e.g. "Curator", "Lead, Technology & Website"
  photo_path     text,                                   -- path in the "photos" storage bucket
  bio            text,
  skills         text,
  birthday_month smallint check (birthday_month between 1 and 12),
  joined_year    smallint check (joined_year between 2011 and 2100),
  status         text not null default 'active' check (status in ('active', 'on_leave')),
  workspace_role public.workspace_role,                  -- NULL = no access yet
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,                            -- set = in the trash
  deleted_by     uuid references public.profiles (id)
);

create index profiles_role_idx on public.profiles (workspace_role) where deleted_at is null;

-- Contact details live apart from profiles so that alumni, who can see the
-- member list, never see emails or phone numbers.
create table public.profile_contacts (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  email      text,
  phone      text,
  updated_at timestamptz not null default now()
);

create unique index profile_contacts_email_idx on public.profile_contacts (lower(email)) where email is not null;

-- ---------------------------------------------------------------------
-- Committees (all 19)
-- ---------------------------------------------------------------------
create table public.committees (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name        text not null,
  description text,
  sort_order  smallint not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id)
);

-- The 19 committees, in the order of the hub's "Our shapers" page
-- (design/members.md).
insert into public.committees (slug, name, sort_order) values
  ('curatorship',               'Curatorship',                                      1),
  ('impact-office',             'Impact Office',                                    2),
  ('secretariat',               'Secretariat',                                      3),
  ('communications',            'Communications',                                   4),
  ('finance',                   'Finance',                                          5),
  ('public-engagements-events', 'Public Engagements & Events',                      6),
  ('legal',                     'Legal',                                            7),
  ('grants-partnerships',       'Grants & Partnerships',                            8),
  ('shaping-health',            'Shaping Health',                                   9),
  ('abuja-dialogue-series',     'Abuja Dialogue Series',                           10),
  ('technology-website',        'Technology & Website',                            11),
  ('elections',                 'Elections',                                       12),
  ('recruitment',               'Recruitment',                                     13),
  ('shaping-politics',          'Shaping Politics',                                14),
  ('eep',                       'Employability and Entrepreneurship Program (EEP)', 15),
  ('shape-up-mentoring',        'Shape-Up Mentoring',                              16),
  ('meet-the-leader',           'Meet the Leader',                                 17),
  ('alumni-engagement',         'Alumni Engagement',                               18),
  ('climate-environment',       'Climate and Environment',                         19);

-- ---------------------------------------------------------------------
-- Committee memberships, per hub year
-- A person can sit on several committees; rights add up (see 002).
-- ---------------------------------------------------------------------
create table public.committee_memberships (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  committee_id uuid not null references public.committees (id) on delete cascade,
  role         public.committee_role not null default 'member',
  title        text,                                     -- e.g. "Curator", "Hub Secretary", "Elections Chair"
  hub_year     text not null default public.current_hub_year() check (hub_year ~ '^\d{4}-\d{4}$'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (profile_id, committee_id, hub_year)
);

create index committee_memberships_profile_idx on public.committee_memberships (profile_id, hub_year);
create index committee_memberships_committee_idx on public.committee_memberships (committee_id, hub_year);

-- ---------------------------------------------------------------------
-- Link logins to profiles
-- When someone confirms their email, link them to the profile that has the
-- same email. If none exists, create a profile with NO workspace role, so
-- they can sign in but see nothing until a super admin gives them a role.
-- Linking waits for email confirmation so nobody can claim someone else's
-- profile by signing up with their address.
-- ---------------------------------------------------------------------
create or replace function public.link_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile uuid;
begin
  if new.email_confirmed_at is null or new.email is null then
    return new;
  end if;

  if exists (select 1 from public.profiles where user_id = new.id) then
    return new;
  end if;

  select pc.profile_id into v_profile
  from public.profile_contacts pc
  join public.profiles p on p.id = pc.profile_id
  where lower(pc.email) = lower(new.email)
    and p.user_id is null
    and p.deleted_at is null
  limit 1;

  if v_profile is not null then
    update public.profiles set user_id = new.id where id = v_profile;
  else
    insert into public.profiles (user_id, full_name)
    values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)))
    returning id into v_profile;

    insert into public.profile_contacts (profile_id, email)
    values (v_profile, new.email)
    on conflict do nothing;
  end if;

  return new;
end;
$$;

create trigger on_auth_user_confirmed
after insert or update of email_confirmed_at on auth.users
for each row execute function public.link_auth_user();

-- ---------------------------------------------------------------------
-- Logins that already exist (for example after reset_all.sql) get the
-- same treatment as a new confirmed sign-up: linked to the profile with
-- their email, or given a profile with no access. Unconfirmed logins are
-- linked by the trigger above when they confirm.
-- ---------------------------------------------------------------------
do $$
declare
  u record;
  v_profile uuid;
begin
  for u in
    select au.id, au.email, au.raw_user_meta_data
    from auth.users au
    where au.email_confirmed_at is not null
      and au.email is not null
      and not exists (select 1 from public.profiles p where p.user_id = au.id)
  loop
    select pc.profile_id into v_profile
    from public.profile_contacts pc
    join public.profiles p on p.id = pc.profile_id
    where lower(pc.email) = lower(u.email)
      and p.user_id is null
      and p.deleted_at is null
    limit 1;

    if v_profile is not null then
      update public.profiles set user_id = u.id where id = v_profile;
    else
      insert into public.profiles (user_id, full_name)
      values (u.id, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1)))
      returning id into v_profile;

      insert into public.profile_contacts (profile_id, email)
      values (v_profile, u.email)
      on conflict do nothing;
    end if;
  end loop;
end;
$$;
