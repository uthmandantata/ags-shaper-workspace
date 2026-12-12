-- =====================================================================
-- 003_modules.sql: the workspace modules
-- Projects, tasks, impact and volunteer hours, events, meetings, the
-- knowledge base, website resources, partners, leadership handover,
-- recruitment, onboarding, money requests and the access log.
-- Run after 002. Uses the helpers from 002 (can(), is_admin(), ...).
--
-- Decisions from the hub (see supabase/README.md):
--   * Applicant details and scores: only Recruitment and the Curator (not
--     the Vice Curator), plus reviewers for the applicants assigned to them.
--     Reviewers see names, contact details and attachments (CVs) only from
--     the interview stage. Other super admins and admins see the numbers
--     only, through recruitment_counts().
--   * Money requests: Finance, the Curator and super admins see all of them.
--     Everyone else, admins included, sees only their own.
--   * A partner's relationship owner can update that partner and log
--     contacts, even if their role only gives "view" on partners.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Shared types
-- ---------------------------------------------------------------------
create domain public.focus_area as text
  check (value in ('education', 'civic', 'health', 'climate', 'safety', 'skills', 'technology', 'hub'));

alter table public.workspace_settings
  add column handover_season_started_at timestamptz;

-- =====================================================================
-- TABLES
-- =====================================================================

-- ---------------------------------------------------------------------
-- Projects (design/Projects.dc.html, design/ProjectDetail.dc.html)
-- ---------------------------------------------------------------------
create table public.projects (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(title) between 1 and 200),
  summary          text,                                    -- one line under the title
  location         text,
  focus_area       public.focus_area not null,
  stage            text not null default 'idea'
                   check (stage in ('idea', 'planning', 'active', 'reporting', 'completed')),
  health           text check (health in ('on_track', 'behind')),   -- "Report due" and "Done" come from the stage
  next_step        text,
  next_step_due    date,
  committee_id     uuid references public.committees (id) on delete set null,  -- for committee lead rights
  owner_id         uuid references public.profiles (id) on delete set null,    -- owner, or proposer of an idea
  started_on       date,
  volunteers_count integer not null default 0 check (volunteers_count >= 0),
  budget_amount    numeric(14, 2) check (budget_amount >= 0),          -- naira
  spent_amount     numeric(14, 2) not null default 0,                  -- kept up to date from paid money requests
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  deleted_by       uuid references public.profiles (id) on delete set null
);
create index projects_stage_idx on public.projects (stage) where deleted_at is null;
create index projects_committee_idx on public.projects (committee_id);
create index projects_owner_idx on public.projects (owner_id);

-- The Shapers on a project, and "your part"
create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  part       text,                                          -- e.g. "Communications copy for 4 pages"
  created_at timestamptz not null default now(),
  primary key (project_id, profile_id)
);
create index project_members_profile_idx on public.project_members (profile_id);

-- "What moved this week?"
create table public.project_updates (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  body       text not null check (length(body) between 1 and 4000),
  is_blocker boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);
create index project_updates_project_idx on public.project_updates (project_id, created_at desc);

create table public.project_milestones (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title      text not null,
  due_on     date,                                          -- month-only dates use the 1st
  status     text not null default 'planned' check (status in ('planned', 'next', 'done')),
  sort_order smallint not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index project_milestones_project_idx on public.project_milestones (project_id, sort_order);

-- ---------------------------------------------------------------------
-- Meetings (design/Meetings.dc.html). Created before tasks, which can
-- belong to a meeting as action items.
-- ---------------------------------------------------------------------
create table public.meetings (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  kind          text not null default 'general'
                check (kind in ('general', 'leads_sync', 'committee', 'debrief', 'other')),
  held_on       date not null,
  starts_at     time,
  venue         text,
  city          text default 'Abuja',
  committee_id  uuid references public.committees (id) on delete set null,
  notes_by      uuid references public.profiles (id) on delete set null,
  members_total smallint check (members_total >= 0),        -- "26 of 35": the 35, as it was on the day
  quorum_met    boolean,
  notes         text,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id) on delete set null
);
create index meetings_held_on_idx on public.meetings (held_on desc) where deleted_at is null;

create table public.meeting_agenda_items (
  id         uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  title      text not null,
  sort_order smallint not null default 100,
  created_at timestamptz not null default now()
);
create index meeting_agenda_meeting_idx on public.meeting_agenda_items (meeting_id, sort_order);

-- The decisions register. number gives the hub-wide "D16" code.
create table public.meeting_decisions (
  id         uuid primary key default gen_random_uuid(),
  number     integer generated by default as identity unique,
  meeting_id uuid references public.meetings (id) on delete set null,
  decided_on date not null,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);

create table public.meeting_attendance (
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (meeting_id, profile_id)
);
create index meeting_attendance_profile_idx on public.meeting_attendance (profile_id);

-- ---------------------------------------------------------------------
-- Tasks: project tasks, meeting action items and personal tasks
-- ("My tasks" on the home page). Meeting action items use the meetings
-- rights; everything else uses the projects rights.
-- ---------------------------------------------------------------------
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(title) between 1 and 500),
  assignee_id  uuid references public.profiles (id) on delete set null,
  due_on       date,
  status       text not null default 'open' check (status in ('open', 'done')),
  completed_at timestamptz,
  project_id   uuid references public.projects (id) on delete cascade,
  meeting_id   uuid references public.meetings (id) on delete cascade,
  committee_id uuid references public.committees (id) on delete set null,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles (id) on delete set null
);
create index tasks_assignee_idx on public.tasks (assignee_id, status) where deleted_at is null;
create index tasks_project_idx on public.tasks (project_id);
create index tasks_meeting_idx on public.tasks (meeting_id);

-- ---------------------------------------------------------------------
-- Impact (design/Impact.dc.html and the impact log on a project page)
-- Only rows marked verified go into reports and the dashboard totals.
-- ---------------------------------------------------------------------
create table public.impact_measures (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid references public.projects (id) on delete cascade,
  measured_on  date not null,
  measure      text not null,                               -- "Pupils who could not read at baseline"
  value_text   text,                                        -- "17 of 41", "57.5%"
  value_number numeric,                                     -- for adding up, e.g. 1176
  unit         text,                                        -- "students", "video views"
  proof_label  text,                                        -- "Test sheet", "Photos"
  proof_path   text,                                        -- file in storage, or a link
  status       text not null default 'needs_data' check (status in ('needs_data', 'submitted', 'verified')),
  is_headline  boolean not null default false,              -- show as a big number on the dashboard
  verified_by  uuid references public.profiles (id) on delete set null,
  verified_at  timestamptz,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles (id) on delete set null
);
create index impact_measures_project_idx on public.impact_measures (project_id, measured_on);

create table public.volunteer_hours (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  worked_on  date not null,
  hours      numeric(5, 2) not null check (hours > 0 and hours <= 24),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);
create index volunteer_hours_profile_idx on public.volunteer_hours (profile_id, worked_on);
create index volunteer_hours_date_idx on public.volunteer_hours (worked_on);

-- ---------------------------------------------------------------------
-- Events (design/Events.dc.html)
-- ---------------------------------------------------------------------
create table public.events (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  description     text,
  starts_at       timestamptz not null,
  ends_at         timestamptz,
  venue           text,
  city            text default 'Abuja',
  is_online       boolean not null default false,
  audience        text not null default 'members' check (audience in ('members', 'public')),
  show_on_website boolean not null default false,           -- needs publish rights to turn on
  agenda_notes    text,
  photos_link     text,
  committee_id    uuid references public.committees (id) on delete set null,
  project_id      uuid references public.projects (id) on delete set null,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid references public.profiles (id) on delete set null,
  check (ends_at is null or ends_at >= starts_at)
);
create index events_starts_idx on public.events (starts_at) where deleted_at is null;

-- The check-in code lives apart from the event so that only the people
-- running the event can see it. Shapers scan it at the door.
create table public.event_check_in_codes (
  event_id   uuid primary key references public.events (id) on delete cascade,
  code       text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  is_open    boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.event_rsvps (
  event_id   uuid not null references public.events (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  response   text not null check (response in ('going', 'maybe', 'not_going')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, profile_id)
);
create index event_rsvps_profile_idx on public.event_rsvps (profile_id);

create table public.event_attendance (
  event_id      uuid not null references public.events (id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  method        text not null default 'qr' check (method in ('qr', 'manual')),
  checked_in_at timestamptz not null default now(),
  recorded_by   uuid references public.profiles (id) on delete set null,
  primary key (event_id, profile_id)
);
create index event_attendance_profile_idx on public.event_attendance (profile_id);

-- ---------------------------------------------------------------------
-- Knowledge base (design/Knowledge.dc.html)
-- ---------------------------------------------------------------------
create table public.knowledge_folders (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name        text not null,
  description text,
  sort_order  smallint not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id) on delete set null
);

insert into public.knowledge_folders (slug, name, description, sort_order) values
  ('templates',          'Templates',          'Project plan, budget, update, report',   1),
  ('brand-assets',       'Brand assets',       'Logos, colours, fonts, slide master',     2),
  ('project-reports',    'Project reports',    'Every final report since 2018',           3),
  ('partner-agreements', 'Partner agreements', 'MoUs and sponsorship letters',            4),
  ('policies',           'Policies',           'Code of Conduct, finance, safeguarding',  5),
  ('handover-archive',   'Handover archive',   'Past leaders'' notes, by year',           6),
  ('resources',          'Resources',          'Newsletters and other published files',   7);

-- A Shaper's upload is "pending" until someone with publish or manage
-- rights approves it. People with edit rights or above upload straight in.
create table public.knowledge_files (
  id          uuid primary key default gen_random_uuid(),
  folder_id   uuid not null references public.knowledge_folders (id),
  title       text not null,
  description text,
  file_path   text not null,                                -- path in the "knowledge" storage bucket
  file_type   text not null default 'other' check (file_type in ('pdf', 'doc', 'xls', 'ppt', 'zip', 'image', 'other')),
  size_bytes  bigint check (size_bytes >= 0),
  project_id  uuid references public.projects (id) on delete set null,
  status      text not null default 'pending' check (status in ('pending', 'approved')),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id) on delete set null
);
create index knowledge_files_folder_idx on public.knowledge_files (folder_id) where deleted_at is null;
create index knowledge_files_created_idx on public.knowledge_files (created_at desc);

-- "Start here" how-tos
create table public.knowledge_guides (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9-]+$'),
  title      text not null,
  body       text not null default '',                      -- Markdown
  sort_order smallint not null default 100,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);

insert into public.knowledge_guides (slug, title, sort_order) values
  ('start-a-new-project',      'How to start a new project',          1),
  ('write-a-weekly-update',    'How to write a weekly update',        2),
  ('log-impact-with-evidence', 'How to log impact with evidence',     3),
  ('run-an-event-check-in',    'How to run an event check-in',        4),
  ('request-money',            'How to request money from Finance',   5),
  ('write-your-handover-note', 'How to write your handover note',     6);

-- ---------------------------------------------------------------------
-- Website resources (design/Website.dc.html): the only part of the public
-- website edited from the workspace. Live rows are readable by the public.
-- ---------------------------------------------------------------------
create table public.website_resources (
  id                uuid primary key default gen_random_uuid(),
  type              text not null check (type in ('newsletter', 'project_report', 'annual_report', 'other')),
  title             text not null check (length(title) between 1 and 200),
  description       text check (length(description) <= 300),
  file_path         text,                                   -- path in the "resources" storage bucket
  file_type         text check (file_type in ('pdf', 'doc', 'docx')),
  cover_path        text,
  status            text not null default 'draft' check (status in ('draft', 'awaiting_approval', 'live')),
  knowledge_file_id uuid references public.knowledge_files (id) on delete set null,
  project_id        uuid references public.projects (id) on delete set null,
  published_at      timestamptz,
  published_by      uuid references public.profiles (id) on delete set null,
  created_by        uuid references public.profiles (id) on delete set null,
  updated_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  deleted_by        uuid references public.profiles (id) on delete set null,
  check (status <> 'live' or file_path is not null)
);
create index website_resources_status_idx on public.website_resources (status, published_at desc) where deleted_at is null;

-- ---------------------------------------------------------------------
-- Partners (design/Partners.dc.html)
-- ---------------------------------------------------------------------
create table public.partners (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  kind               text not null default 'partner' check (kind in ('partner', 'sponsor')),
  stage              text not null default 'prospect' check (stage in ('prospect', 'in_talks', 'committed', 'active', 'past')),
  focus_area         public.focus_area,
  project_id         uuid references public.projects (id) on delete set null,
  linked_to_label    text,                                  -- "Dialogue Series", when not a project
  owner_id           uuid references public.profiles (id) on delete set null,
  main_contact_name  text,
  main_contact_title text,
  main_contact_email text,
  main_contact_phone text,
  agreement_file_id  uuid references public.knowledge_files (id) on delete set null,
  agreement_label    text,                                  -- "Approval letter, 2025"
  next_step          text,
  next_step_due      date,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  deleted_by         uuid references public.profiles (id) on delete set null
);
create index partners_owner_idx on public.partners (owner_id, next_step_due) where deleted_at is null;

create table public.partner_interactions (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.partners (id) on delete cascade,
  happened_on date not null,
  kind        text not null default 'meeting' check (kind in ('meeting', 'event', 'letter', 'call', 'email', 'other')),
  summary     text not null,
  logged_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles (id) on delete set null
);
create index partner_interactions_partner_idx on public.partner_interactions (partner_id, happened_on desc);

-- ---------------------------------------------------------------------
-- Leadership and handover (design/Handover.dc.html)
-- ---------------------------------------------------------------------
-- The roles that keep a handover note. The holder each year is found from
-- committee_memberships: same committee and role, and same title if set.
create table public.leadership_roles (
  id             uuid primary key default gen_random_uuid(),
  title          text not null unique,
  committee_id   uuid not null references public.committees (id),
  committee_role public.committee_role not null default 'lead',
  match_title    text,                                      -- e.g. 'Impact Officer' when a committee has two such roles
  sort_order     smallint not null default 100,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

insert into public.leadership_roles (title, committee_id, committee_role, match_title, sort_order)
select v.title, c.id, v.crole::public.committee_role, v.match_title, v.sort_order
from (values
  ('Curator',                        'curatorship',        'lead',    null,             1),
  ('Vice Curator',                   'curatorship',        'co-lead', null,             2),
  ('Impact Officer',                 'impact-office',      'member',  'Impact Officer', 3),
  ('Lead, Impact Office',            'impact-office',      'lead',    null,             4),
  ('Lead, Climate and Environment',  'climate-environment','lead',    null,             5),
  ('Lead, Technology & Website',     'technology-website', 'lead',    null,             6),
  ('Co-Lead, Technology & Website',  'technology-website', 'co-lead', null,             7),
  ('Hub Secretary',                  'secretariat',        'lead',    null,             8),
  ('Lead, Finance',                  'finance',            'lead',    null,             9)
) as v (title, slug, crole, match_title, sort_order)
join public.committees c on c.slug = v.slug;

create table public.handover_notes (
  id              uuid primary key default gen_random_uuid(),
  role_id         uuid not null references public.leadership_roles (id) on delete cascade,
  hub_year        text not null default public.current_hub_year() check (hub_year ~ '^\d{4}-\d{4}$'),
  holder_id       uuid references public.profiles (id) on delete set null,
  next_holder_id  uuid references public.profiles (id) on delete set null,
  status          text not null default 'not_started' check (status in ('not_started', 'in_progress', 'done')),
  role_summary    text[] not null default '{}',             -- "What this role does"
  recurring_tasks text[] not null default '{}',
  open_items      text[] not null default '{}',
  key_contacts    text[] not null default '{}',
  completed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (role_id, hub_year)
);

-- Hub-owned accounts and who can get into them. Passwords live in the hub
-- password manager, never here.
create table public.hub_accounts (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,                              -- "Website hosting"
  owner_role_id uuid references public.leadership_roles (id) on delete set null,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id) on delete set null
);

create table public.hub_account_access (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.hub_accounts (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  role_id    uuid references public.leadership_roles (id) on delete cascade,  -- "Curator": whoever holds it
  created_at timestamptz not null default now(),
  check (num_nonnulls(profile_id, role_id) = 1)
);
create index hub_account_access_account_idx on public.hub_account_access (account_id);

-- ---------------------------------------------------------------------
-- Recruitment (design/Recruitment.dc.html)
-- Applicants' names and contact details sit in applicant_identities, apart
-- from the answers, so reviewers can score blind.
-- ---------------------------------------------------------------------
create table public.recruitment_intakes (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null unique,             -- "2027 intake"
  opens_on                date not null,
  closes_on               date not null,
  interviews_label        text,                             -- "Feb 2027"
  reviewers_per_applicant smallint not null default 2 check (reviewers_per_applicant between 1 and 5),
  max_age                 smallint not null default 30,     -- applicants must be under this age on closes_on
  must_live_in_abuja      boolean not null default true,
  form_questions          jsonb not null default '[
    {"key": "why_join", "label": "Why do you want to join the Abuja Hub?"},
    {"key": "project_led", "label": "A project you led and what changed"}
  ]'::jsonb,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (closes_on >= opens_on)
);

create table public.recruitment_criteria (
  id         uuid primary key default gen_random_uuid(),
  intake_id  uuid not null references public.recruitment_intakes (id) on delete cascade,
  label      text not null,
  sort_order smallint not null default 100,
  created_at timestamptz not null default now()
);

-- The Shapers picked to review this intake
create table public.recruitment_reviewers (
  intake_id  uuid not null references public.recruitment_intakes (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (intake_id, profile_id)
);

create table public.applicants (
  id             uuid primary key default gen_random_uuid(),
  intake_id      uuid not null references public.recruitment_intakes (id),
  number         integer not null,
  code           text not null,                             -- "AGS-014"
  focus_areas    text,
  age            smallint,                                  -- on the closing date, worked out from date of birth
  lives_in_abuja boolean not null default false,
  is_eligible    boolean not null default false,
  stage          text not null default 'applied'
                 check (stage in ('applied', 'reviewed', 'interview', 'offer', 'joined', 'not_eligible', 'on_hold', 'declined')),
  answers        jsonb not null default '{}'::jsonb,
  profile_id     uuid references public.profiles (id) on delete set null,   -- set when they join
  submitted_at   timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  deleted_by     uuid references public.profiles (id) on delete set null,
  unique (intake_id, number),
  unique (intake_id, code)
);
create index applicants_intake_idx on public.applicants (intake_id, stage);

create table public.applicant_identities (
  applicant_id  uuid primary key references public.applicants (id) on delete cascade,
  full_name     text not null,
  email         text not null,
  phone         text,
  date_of_birth date not null,
  city          text,
  -- [{"name": "CV.pdf", "path": "..."}] in the "applications" bucket. Kept
  -- here, with the name, because a CV reveals who the applicant is: reviewers
  -- get both only once the applicant reaches the interview stage.
  attachments   jsonb not null default '[]'::jsonb,
  updated_at    timestamptz not null default now()
);

create table public.applicant_assignments (
  applicant_id uuid not null references public.applicants (id) on delete cascade,
  reviewer_id  uuid not null references public.profiles (id) on delete cascade,
  assigned_by  uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (applicant_id, reviewer_id)
);
create index applicant_assignments_reviewer_idx on public.applicant_assignments (reviewer_id);

-- One review per reviewer per applicant. submitted_at empty = still a draft.
-- Reviewers only ever see their own review.
create table public.applicant_reviews (
  id             uuid primary key default gen_random_uuid(),
  applicant_id   uuid not null references public.applicants (id) on delete cascade,
  reviewer_id    uuid not null references public.profiles (id) on delete cascade,
  comment        text,
  recommendation text check (recommendation in ('interview', 'hold', 'decline')),
  submitted_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (applicant_id, reviewer_id)
);

create table public.applicant_review_scores (
  review_id    uuid not null references public.applicant_reviews (id) on delete cascade,
  criterion_id uuid not null references public.recruitment_criteria (id) on delete cascade,
  score        smallint not null check (score between 1 and 5),
  primary key (review_id, criterion_id)
);

-- ---------------------------------------------------------------------
-- New Shaper onboarding (design/Members.dc.html)
-- ---------------------------------------------------------------------
create table public.onboarding_items (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  sort_order smallint not null default 100,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.onboarding_items (title, sort_order) values
  ('Sign the Code of Conduct',          1),
  ('Complete your profile and photo',   2),
  ('Join the WhatsApp community',       3),
  ('Get access to the shared drive',    4),
  ('Pick a committee and project',      5),
  ('Coffee with the Curator',           6);

create table public.onboarding_progress (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  item_id    uuid not null references public.onboarding_items (id) on delete cascade,
  done_at    timestamptz not null default now(),
  marked_by  uuid references public.profiles (id) on delete set null,
  primary key (profile_id, item_id)
);

-- ---------------------------------------------------------------------
-- Money requests (the "Money" column of the permissions table)
-- ---------------------------------------------------------------------
create table public.money_requests (
  id            uuid primary key default gen_random_uuid(),
  requested_by  uuid references public.profiles (id) on delete set null,
  committee_id  uuid references public.committees (id) on delete set null,
  project_id    uuid references public.projects (id) on delete set null,
  amount        numeric(14, 2) not null check (amount > 0),
  currency      text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  purpose       text not null,
  status        text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'paid', 'cancelled')),
  decided_by    uuid references public.profiles (id) on delete set null,
  decided_at    timestamptz,
  decision_note text,
  receipt_path  text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id) on delete set null
);
create index money_requests_requested_by_idx on public.money_requests (requested_by);
create index money_requests_project_idx on public.money_requests (project_id);

-- ---------------------------------------------------------------------
-- Access log (design/Access.dc.html). Written only by the triggers below.
-- ---------------------------------------------------------------------
create table public.access_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references public.profiles (id) on delete set null,
  action     text not null,
  subject_id uuid references public.profiles (id) on delete set null,
  details    text not null
);
create index access_log_at_idx on public.access_log (at desc);

-- =====================================================================
-- HELPER FUNCTIONS
-- =====================================================================

-- Rights on a project row, for its child rows (updates, milestones, tasks...)
create or replace function public.project_right(p_project uuid, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select public.can('projects', p_action, p.committee_id, p.owner_id)
    from public.projects p where p.id = p_project
  ), false);
$$;

create or replace function public.is_project_member(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.projects p
    where p.id = p_project
      and (p.owner_id = public.current_profile_id()
           or exists (select 1 from public.project_members pm
                      where pm.project_id = p.id and pm.profile_id = public.current_profile_id()))
  );
$$;

create or replace function public.project_committee(p_project uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select committee_id from public.projects where id = p_project;
$$;

-- Rights on a meeting row. Whoever takes the notes can also update it.
create or replace function public.meeting_right(p_meeting uuid, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select public.can('meetings', p_action, m.committee_id, m.created_by)
        or (p_action = 'update' and m.notes_by = public.current_profile_id() and public.is_current_shaper())
    from public.meetings m where m.id = p_meeting
  ), false);
$$;

create or replace function public.event_right(p_event uuid, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select public.can('events', p_action, e.committee_id, e.created_by)
    from public.events e where e.id = p_event
  ), false);
$$;

-- Tasks: the assignee and the creator can update or delete their own task.
-- Otherwise the project's or meeting's rights apply.
create or replace function public.task_allowed(
  p_action text, p_project uuid, p_meeting uuid, p_committee uuid, p_assignee uuid, p_created_by uuid
)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me        uuid := public.current_profile_id();
  v_area      text := case when p_meeting is not null then 'meetings' else 'projects' end;
  v_committee uuid := p_committee;
begin
  if v_me is null then
    return false;
  end if;
  if p_action = 'view' then
    return public.can(v_area, 'view');
  end if;
  if not public.is_current_shaper() then
    return false;
  end if;
  if p_action in ('update', 'delete') and (p_assignee = v_me or p_created_by = v_me) then
    return true;
  end if;
  if p_project is not null and public.project_right(p_project, case when p_action = 'add' then 'update' else p_action end) then
    return true;
  end if;
  if p_meeting is not null and public.meeting_right(p_meeting, case when p_action = 'add' then 'update' else p_action end) then
    return true;
  end if;
  if v_committee is null and p_project is not null then
    v_committee := public.project_committee(p_project);
  end if;
  if v_committee is null and p_meeting is not null then
    select committee_id into v_committee from public.meetings where id = p_meeting;
  end if;
  return public.can(v_area, p_action, v_committee, p_assignee);
end;
$$;

-- Admins and the Impact Office verify impact results
create or replace function public.can_verify_impact()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or public.has_committee_role('impact-office');
$$;

-- Knowledge base: people with publish or manage rights approve Shapers' uploads
create or replace function public.can_approve_knowledge()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.can('knowledge', 'publish') or public.can('knowledge', 'delete');
$$;

-- Website resources: the per-type table in design/Access.dc.html.
-- Super admins can do everything. Admins approve (publish) website changes.
create or replace function public.resource_can(p_type text, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when public.current_profile_id() is null then false
    when public.is_super_admin() then true
    when p_action = 'publish' and public.is_admin() then true
    when p_type in ('newsletter', 'other') then case p_action
      when 'add'     then public.has_committee_role('communications')
      when 'update'  then public.has_committee_role('communications')
      when 'delete'  then public.has_committee_role('communications') or public.is_admin()
      when 'publish' then public.has_committee_role('communications')
      else false end
    when p_type = 'project_report' then case p_action
      when 'add'     then public.has_committee_role('impact-office') or public.is_lead_of_any()   -- leads: as a draft
      when 'update'  then public.has_committee_role('impact-office')
      when 'delete'  then public.has_committee_role('impact-office') or public.is_admin()
      when 'publish' then public.has_committee_role('impact-office') or public.has_committee_role('communications')
      else false end
    when p_type = 'annual_report' then case p_action
      when 'add'     then public.has_committee_role('impact-office')
      when 'update'  then public.has_committee_role('impact-office')
      when 'delete'  then public.is_admin()
      when 'publish' then false                                         -- admins, handled above
      else false end
    else false
  end;
$$;

-- Partners: the relationship owner can always update and log contacts
create or replace function public.is_partner_owner(p_partner uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.partners where id = p_partner and owner_id = public.current_profile_id()
  );
$$;

-- Handover: admins, Secretariat and committee leads see the handover page
create or replace function public.can_see_handover()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or public.is_lead_of_any() or public.has_committee_role('secretariat');
$$;

create or replace function public.can_manage_handover()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or public.is_curator();
$$;

-- Does the signed-in person hold this leadership role this hub year?
create or replace function public.holds_leadership_role(p_role uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.handover_notes n
    where n.role_id = p_role and n.hub_year = public.current_hub_year()
      and n.holder_id = public.current_profile_id()
  );
$$;

-- The Curator alone (lead of Curatorship), not the Vice Curator. Used where
-- the hub's rules name "the Curator": applicant data and money requests.
create or replace function public.is_the_curator()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_committee_role('curatorship', array['lead']::public.committee_role[]);
$$;

-- Recruitment: the Recruitment committee and the Curator see applicant data
create or replace function public.is_recruiter()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_committee_role('recruitment') or public.is_the_curator();
$$;

create or replace function public.is_assigned_reviewer(p_applicant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_current_shaper() and exists (
    select 1 from public.applicant_assignments
    where applicant_id = p_applicant and reviewer_id = public.current_profile_id()
  );
$$;

-- Reviewers see names only from the interview stage onwards
create or replace function public.reviewer_sees_identity(p_applicant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_assigned_reviewer(p_applicant) and exists (
    select 1 from public.applicants
    where id = p_applicant and stage in ('interview', 'offer', 'joined') and deleted_at is null
  );
$$;

create or replace function public.owns_review(p_review uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.applicant_reviews
    where id = p_review and reviewer_id = public.current_profile_id()
  );
$$;

create or replace function public.review_is_draft(p_review uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.applicant_reviews where id = p_review and submitted_at is null);
$$;

-- Money: Finance, the Curator and super admins see every request. Admins
-- see only their own, like everyone else.
create or replace function public.can_see_all_money()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_super_admin() or public.has_committee_role('finance') or public.is_the_curator();
$$;

create or replace function public.log_access(p_action text, p_subject uuid, p_details text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.access_log (actor_id, action, subject_id, details)
  values (public.current_profile_id(), p_action, p_subject, p_details);
$$;

-- =====================================================================
-- TRASH: who may move each kind of row to or from the trash
-- (replaces the version in 002)
-- =====================================================================
create or replace function public.can_trash(p_table text, r jsonb)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := public.current_profile_id();
begin
  if v_me is null then
    return false;
  end if;
  if public.is_super_admin() and p_table not in ('applicants') then
    return true;
  end if;

  return case p_table
    when 'profiles'   then public.can('members', 'delete', null, (r ->> 'id')::uuid)
    when 'committees' then public.is_super_admin()
    when 'projects'   then public.can('projects', 'delete', (r ->> 'committee_id')::uuid, (r ->> 'owner_id')::uuid)
    when 'project_updates' then
      ((r ->> 'author_id')::uuid = v_me and public.is_current_shaper())
      or public.project_right((r ->> 'project_id')::uuid, 'delete')
    when 'tasks' then public.task_allowed('delete', (r ->> 'project_id')::uuid, (r ->> 'meeting_id')::uuid,
                                          (r ->> 'committee_id')::uuid, (r ->> 'assignee_id')::uuid,
                                          (r ->> 'created_by')::uuid)
    when 'impact_measures' then
      ((r ->> 'created_by')::uuid = v_me and public.is_current_shaper())
      or public.can('impact', 'delete', public.project_committee((r ->> 'project_id')::uuid), null)
      or public.project_right((r ->> 'project_id')::uuid, 'delete')
    when 'volunteer_hours' then
      ((r ->> 'profile_id')::uuid = v_me and public.is_current_shaper())
      or public.can('impact', 'delete', public.project_committee((r ->> 'project_id')::uuid), null)
    when 'events'   then public.can('events', 'delete', (r ->> 'committee_id')::uuid, (r ->> 'created_by')::uuid)
    when 'meetings' then public.can('meetings', 'delete', (r ->> 'committee_id')::uuid, (r ->> 'created_by')::uuid)
    when 'meeting_decisions' then public.meeting_right((r ->> 'meeting_id')::uuid, 'delete')
                                  or public.can('meetings', 'delete')
    when 'knowledge_folders' then public.can('knowledge', 'delete')
    when 'knowledge_guides'  then public.can('knowledge', 'delete')
    when 'knowledge_files'   then public.can('knowledge', 'delete')
                                  or ((r ->> 'uploaded_by')::uuid = v_me and r ->> 'status' = 'pending')
    when 'website_resources' then public.resource_can(r ->> 'type', 'delete')
                                  or ((r ->> 'created_by')::uuid = v_me and r ->> 'status' <> 'live')
    when 'partners' then public.can('partners', 'delete')
    when 'partner_interactions' then ((r ->> 'logged_by')::uuid = v_me and public.is_current_shaper())
                                     or public.can('partners', 'delete')
    when 'hub_accounts' then public.can_manage_handover()
    when 'money_requests' then ((r ->> 'requested_by')::uuid = v_me and r ->> 'status' = 'submitted')
                               or public.can('money', 'delete')
    when 'applicants' then public.is_recruiter()
    else false
  end;
end;
$$;

-- Delete for good everything that has been in the trash for 30 days.
-- Super admins can run it; it can also be scheduled (see README).
create or replace function public.empty_trash(p_older_than interval default interval '30 days')
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_table text;
  v_count integer;
  v_total integer := 0;
begin
  if not public.is_trusted_session_caller() then
    raise exception 'Only super admins empty the trash.' using errcode = '42501';
  end if;
  foreach v_table in array array[
    'project_updates', 'tasks', 'impact_measures', 'volunteer_hours', 'meeting_decisions', 'partner_interactions',
    'website_resources', 'knowledge_files', 'knowledge_guides', 'knowledge_folders', 'hub_accounts',
    'money_requests', 'applicants', 'events', 'meetings', 'partners', 'projects'
  ] loop
    execute format('delete from public.%I where deleted_at < now() - $1', v_table) using p_older_than;
    get diagnostics v_count = row_count;
    v_total := v_total + v_count;
  end loop;
  return v_total;
end;
$$;

-- Used by empty_trash(): a super admin through the app, or the SQL editor /
-- a scheduled job. session_user is the login role, not the function owner.
create or replace function public.is_trusted_session_caller()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_super_admin() or session_user not in ('authenticator', 'authenticated', 'anon');
$$;

-- =====================================================================
-- TRIGGERS
-- =====================================================================

-- Fill in "created by" with the signed-in person, so nobody can post as
-- someone else. The column name is passed as the trigger argument.
create or replace function public.set_actor()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], public.current_profile_id()));
  return new;
end;
$$;

create trigger projects_actor          before insert on public.projects             for each row execute function public.set_actor('created_by');
create trigger project_updates_actor   before insert on public.project_updates      for each row execute function public.set_actor('author_id');
create trigger meetings_actor          before insert on public.meetings             for each row execute function public.set_actor('created_by');
create trigger tasks_actor             before insert on public.tasks                for each row execute function public.set_actor('created_by');
create trigger impact_measures_actor   before insert on public.impact_measures      for each row execute function public.set_actor('created_by');
create trigger events_actor            before insert on public.events               for each row execute function public.set_actor('created_by');
create trigger event_attendance_actor  before insert on public.event_attendance     for each row execute function public.set_actor('recorded_by');
create trigger knowledge_files_actor   before insert on public.knowledge_files      for each row execute function public.set_actor('uploaded_by');
create trigger knowledge_guides_actor  before insert on public.knowledge_guides     for each row execute function public.set_actor('created_by');
create trigger website_resources_actor before insert on public.website_resources    for each row execute function public.set_actor('created_by');
create trigger partner_interactions_actor before insert on public.partner_interactions for each row execute function public.set_actor('logged_by');
create trigger applicant_assignments_actor before insert on public.applicant_assignments for each row execute function public.set_actor('assigned_by');
create trigger onboarding_progress_actor before insert on public.onboarding_progress for each row execute function public.set_actor('marked_by');
create trigger money_requests_actor    before insert on public.money_requests       for each row execute function public.set_actor('requested_by');

-- Trash checks and updated_at (guard_row_changes comes from 002)
create trigger projects_guard             before update on public.projects             for each row execute function public.guard_row_changes();
create trigger project_updates_guard      before update on public.project_updates      for each row execute function public.guard_row_changes();
create trigger tasks_guard                before update on public.tasks                for each row execute function public.guard_row_changes();
create trigger impact_measures_guard      before update on public.impact_measures      for each row execute function public.guard_row_changes();
create trigger volunteer_hours_guard      before update on public.volunteer_hours      for each row execute function public.guard_row_changes();
create trigger events_guard               before update on public.events               for each row execute function public.guard_row_changes();
create trigger meetings_guard             before update on public.meetings             for each row execute function public.guard_row_changes();
create trigger meeting_decisions_guard    before update on public.meeting_decisions    for each row execute function public.guard_row_changes();
create trigger knowledge_folders_guard    before update on public.knowledge_folders    for each row execute function public.guard_row_changes();
create trigger knowledge_files_guard      before update on public.knowledge_files      for each row execute function public.guard_row_changes();
create trigger knowledge_guides_guard     before update on public.knowledge_guides     for each row execute function public.guard_row_changes();
create trigger website_resources_guard    before update on public.website_resources    for each row execute function public.guard_row_changes();
create trigger partners_guard             before update on public.partners             for each row execute function public.guard_row_changes();
create trigger partner_interactions_guard before update on public.partner_interactions for each row execute function public.guard_row_changes();
create trigger hub_accounts_guard         before update on public.hub_accounts         for each row execute function public.guard_row_changes();
create trigger applicants_guard           before update on public.applicants           for each row execute function public.guard_row_changes();
create trigger money_requests_guard       before update on public.money_requests       for each row execute function public.guard_row_changes();

create trigger project_milestones_touch   before update on public.project_milestones   for each row execute function public.touch_updated_at();
create trigger event_rsvps_touch          before update on public.event_rsvps          for each row execute function public.touch_updated_at();
create trigger leadership_roles_touch     before update on public.leadership_roles     for each row execute function public.touch_updated_at();
create trigger recruitment_intakes_touch  before update on public.recruitment_intakes  for each row execute function public.touch_updated_at();
create trigger applicant_identities_touch before update on public.applicant_identities for each row execute function public.touch_updated_at();
create trigger applicant_reviews_touch    before update on public.applicant_reviews    for each row execute function public.touch_updated_at();

-- Projects: spent_amount only changes through paid money requests
create or replace function public.guard_project()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.is_trusted_session() then
    if tg_op = 'INSERT' then
      new.spent_amount := 0;
    else
      new.spent_amount := old.spent_amount;
    end if;
  end if;
  return new;
end;
$$;
create trigger projects_spent_guard before insert or update on public.projects
  for each row execute function public.guard_project();

-- Tasks: stamp completed_at
create or replace function public.stamp_task_done()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;
create trigger tasks_done before insert or update on public.tasks
  for each row execute function public.stamp_task_done();

-- Impact: only admins and the Impact Office mark results verified. Editing
-- a verified result sends it back for checking.
create or replace function public.guard_impact()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.status = 'verified' and new.status = 'verified'
     and (to_jsonb(new) - array['updated_at', 'deleted_at', 'deleted_by', 'is_headline'])
         <> (to_jsonb(old) - array['updated_at', 'deleted_at', 'deleted_by', 'is_headline'])
     and not public.can_verify_impact() then
    new.status := 'submitted';
  end if;
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status <> 'verified') then
    if not public.can_verify_impact() then
      raise exception 'Only admins and the Impact Office can verify impact results.' using errcode = '42501';
    end if;
    new.verified_by := public.current_profile_id();
    new.verified_at := now();
  elsif new.status <> 'verified' then
    new.verified_by := null;
    new.verified_at := null;
  else
    new.verified_by := old.verified_by;
    new.verified_at := old.verified_at;
  end if;
  return new;
end;
$$;
create trigger impact_verify_guard before insert or update on public.impact_measures
  for each row execute function public.guard_impact();

-- Events: showing an event on the public website needs publish rights.
-- Someone with only publish rights (Communications) may change that one setting.
create or replace function public.guard_event()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if new.show_on_website and (tg_op = 'INSERT' or not old.show_on_website)
     and not public.can('events', 'publish') then
    raise exception 'Only people with publish rights can show an event on the website.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.show_on_website is distinct from old.show_on_website
     and not public.can('events', 'publish') then
    raise exception 'Only people with publish rights can change whether an event is on the website.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE'
     and not public.can('events', 'update', old.committee_id, old.created_by)
     and (to_jsonb(new) - array['show_on_website', 'updated_at'])
         <> (to_jsonb(old) - array['show_on_website', 'updated_at']) then
    raise exception 'You can only change whether this event shows on the website.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger events_publish_guard before insert or update on public.events
  for each row execute function public.guard_event();

-- Every new event gets a check-in code
create or replace function public.create_check_in_code()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.event_check_in_codes (event_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger events_check_in_code after insert on public.events
  for each row execute function public.create_check_in_code();

-- Knowledge files: uploads from people without edit rights wait for approval
create or replace function public.guard_knowledge_file()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if public.can('knowledge', 'update') then
      new.status := 'approved';
      new.approved_by := public.current_profile_id();
      new.approved_at := now();
    else
      new.status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if not public.can_approve_knowledge() then
      raise exception 'Only people with publish or manage rights can approve uploads.' using errcode = '42501';
    end if;
    new.approved_by := case when new.status = 'approved' then public.current_profile_id() end;
    new.approved_at := case when new.status = 'approved' then now() end;
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;
create trigger knowledge_files_status_guard before insert or update on public.knowledge_files
  for each row execute function public.guard_knowledge_file();

-- Website resources: going live (or coming down) needs publish rights for
-- that type. A change to a live resource by someone without publish rights
-- takes it back to "awaiting approval".
create or replace function public.guard_website_resource()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_can_publish boolean;
begin
  if public.is_trusted_session() then
    return new;
  end if;
  v_can_publish := public.resource_can(new.type, 'publish');
  new.updated_by := public.current_profile_id();

  -- Putting it live or taking it down
  if (new.status = 'live') is distinct from (tg_op = 'UPDATE' and old.status = 'live') then
    if not v_can_publish then
      raise exception 'Only people with publish rights for this type can put it live or take it down. Submit it for approval instead.'
        using errcode = '42501';
    end if;
  end if;

  -- Editing a live resource without publish rights sends it back for approval
  if tg_op = 'UPDATE'
     and old.status = 'live' and new.status = 'live' and not v_can_publish
     and (to_jsonb(new) - array['updated_at', 'updated_by', 'deleted_at', 'deleted_by'])
         <> (to_jsonb(old) - array['updated_at', 'updated_by', 'deleted_at', 'deleted_by']) then
    new.status := 'awaiting_approval';
  end if;

  if new.status = 'live' and (tg_op = 'INSERT' or old.status <> 'live') then
    new.published_at := now();
    new.published_by := public.current_profile_id();
  elsif new.status <> 'live' then
    new.published_at := null;
    new.published_by := null;
  else
    new.published_at := old.published_at;
    new.published_by := old.published_by;
  end if;
  return new;
end;
$$;
create trigger website_resources_status_guard before insert or update on public.website_resources
  for each row execute function public.guard_website_resource();

-- Handover notes: holders write their own note but cannot reassign it
create or replace function public.guard_handover_note()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  if not public.is_trusted_session() and not public.can_manage_handover()
     and (new.role_id is distinct from old.role_id or new.hub_year is distinct from old.hub_year
          or new.holder_id is distinct from old.holder_id or new.next_holder_id is distinct from old.next_holder_id) then
    raise exception 'Only admins and the Curators can change who holds a role.' using errcode = '42501';
  end if;
  if new.status = 'done' and old.status <> 'done' then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;
create trigger handover_notes_guard before update on public.handover_notes
  for each row execute function public.guard_handover_note();

-- Applicants move to "reviewed" once every assigned review is submitted.
-- A submitted review cannot be edited.
create or replace function public.after_review_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_needed smallint;
  v_done   integer;
begin
  select i.reviewers_per_applicant into v_needed
  from public.applicants a join public.recruitment_intakes i on i.id = a.intake_id
  where a.id = new.applicant_id;

  select count(*) into v_done from public.applicant_reviews
  where applicant_id = new.applicant_id and submitted_at is not null;

  if v_done >= v_needed then
    update public.applicants set stage = 'reviewed'
    where id = new.applicant_id and stage = 'applied';
  end if;
  return new;
end;
$$;
create trigger applicant_reviews_stage after insert or update of submitted_at on public.applicant_reviews
  for each row execute function public.after_review_change();

create or replace function public.guard_review()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.submitted_at is not null then
    raise exception 'A submitted review cannot be changed.' using errcode = '42501';
  end if;
  if new.reviewer_id is distinct from public.current_profile_id() then
    raise exception 'You can only write your own review.' using errcode = '42501';
  end if;
  if new.submitted_at is not null then
    new.submitted_at := now();
  end if;
  return new;
end;
$$;
create trigger applicant_reviews_guard before insert or update on public.applicant_reviews
  for each row execute function public.guard_review();

-- Money requests: the requester can only cancel; Finance decides.
-- Paid requests add up into the project's spent_amount.
create or replace function public.guard_money_request()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.is_trusted_session() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'submitted';
    new.decided_by := null;
    new.decided_at := null;
    new.decision_note := null;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'cancelled' and old.status = 'submitted' and old.requested_by = public.current_profile_id() then
      null;
    elsif public.can('money', 'update') then
      new.decided_by := public.current_profile_id();
      new.decided_at := now();
    else
      raise exception 'Only Finance can approve, reject or pay a request.' using errcode = '42501';
    end if;
  elsif not public.can('money', 'update') then
    if old.status <> 'submitted' then
      raise exception 'This request has been decided and can no longer be edited.' using errcode = '42501';
    end if;
    new.decided_by := old.decided_by;
    new.decided_at := old.decided_at;
    new.decision_note := old.decision_note;
  end if;
  return new;
end;
$$;
create trigger money_requests_status_guard before insert or update on public.money_requests
  for each row execute function public.guard_money_request();

create or replace function public.sync_project_spent()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
begin
  foreach v_project in array array_remove(array[
    case when tg_op <> 'INSERT' then old.project_id end,
    case when tg_op <> 'DELETE' then new.project_id end
  ], null) loop
    update public.projects p
    set spent_amount = coalesce((
      select sum(m.amount) from public.money_requests m
      where m.project_id = v_project and m.status = 'paid' and m.deleted_at is null
    ), 0)
    where p.id = v_project;
  end loop;
  return null;
end;
$$;
create trigger money_requests_spent after insert or update or delete on public.money_requests
  for each row execute function public.sync_project_spent();

-- ---------------------------------------------------------------------
-- Access log triggers
-- ---------------------------------------------------------------------
create or replace function public.log_role_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.log_access('role_changed', new.id,
    format('%s: workspace role changed from %s to %s.', new.full_name,
           coalesce(old.workspace_role::text, 'no access'), coalesce(new.workspace_role::text, 'no access')));
  return null;
end;
$$;
create trigger profiles_log_role after update of workspace_role on public.profiles
  for each row when (old.workspace_role is distinct from new.workspace_role)
  execute function public.log_role_change();

create or replace function public.log_membership_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  r      public.committee_memberships;
  v_name text;
  v_comm text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select full_name into v_name from public.profiles where id = r.profile_id;
  -- The member is being deleted for good and this row is going with them:
  -- nothing to log against a profile that no longer exists.
  if v_name is null then
    return null;
  end if;
  select coalesce(name, 'a deleted committee') into v_comm from public.committees where id = r.committee_id;
  v_comm := coalesce(v_comm, 'a deleted committee');
  perform public.log_access(
    case tg_op when 'INSERT' then 'committee_added' when 'UPDATE' then 'committee_changed' else 'committee_removed' end,
    r.profile_id,
    case tg_op
      when 'INSERT' then format('%s added to %s as %s for %s.', v_name, v_comm, coalesce(r.title, r.role::text), r.hub_year)
      when 'UPDATE' then format('%s is now %s in %s for %s.', v_name, coalesce(r.title, r.role::text), v_comm, r.hub_year)
      else format('%s removed from %s for %s.', v_name, v_comm, r.hub_year)
    end);
  return null;
end;
$$;
create trigger memberships_log after insert or update or delete on public.committee_memberships
  for each row execute function public.log_membership_change();

create or replace function public.log_super_admin_request()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_target text;
  v_by     text;
begin
  select full_name into v_target from public.profiles where id = new.target_profile_id;
  if tg_op = 'INSERT' then
    select full_name into v_by from public.profiles where id = new.requested_by;
    perform public.log_access('super_admin_proposed', new.target_profile_id,
      format('%s proposed %s as a super admin.', v_by, v_target));
  elsif new.status is distinct from old.status then
    perform public.log_access('super_admin_' || new.status, new.target_profile_id,
      format('Super admin request for %s %s.', v_target, new.status));
  end if;
  return null;
end;
$$;
create trigger super_admin_requests_log after insert or update on public.super_admin_requests
  for each row execute function public.log_super_admin_request();

create or replace function public.log_hub_year_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.log_access('handover', null,
    format('Handover: %s leadership rights ended. %s is now the current hub year.', old.current_hub_year, new.current_hub_year));
  return null;
end;
$$;
create trigger settings_log_hub_year after update of current_hub_year on public.workspace_settings
  for each row when (old.current_hub_year is distinct from new.current_hub_year)
  execute function public.log_hub_year_change();

-- =====================================================================
-- FUNCTIONS THE APP CALLS
-- =====================================================================

-- Check in at an event by scanning the code at the door
create or replace function public.check_in(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_event public.events;
begin
  if not public.is_member() then
    raise exception 'Sign in to check in.' using errcode = '42501';
  end if;
  select e.* into v_event
  from public.event_check_in_codes c join public.events e on e.id = c.event_id
  where c.code = upper(trim(p_code)) and c.is_open and e.deleted_at is null;
  if v_event.id is null then
    raise exception 'That check-in code is not valid.';
  end if;
  if now() < v_event.starts_at - interval '2 hours'
     or now() > coalesce(v_event.ends_at, v_event.starts_at + interval '6 hours') + interval '2 hours' then
    raise exception 'Check-in is only open around the time of the event.';
  end if;
  insert into public.event_attendance (event_id, profile_id, method, recorded_by)
  values (v_event.id, public.current_profile_id(), 'qr', public.current_profile_id())
  on conflict do nothing;
  return v_event.id;
end;
$$;

-- Fill in the handover table for the current hub year and record the start
create or replace function public.start_handover_season()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.can_manage_handover() and not public.is_super_admin() then
    raise exception 'Only admins and the Curators start handover season.' using errcode = '42501';
  end if;
  insert into public.handover_notes (role_id, hub_year, holder_id)
  select r.id, public.current_hub_year(), (
    select m.profile_id from public.committee_memberships m
    where m.committee_id = r.committee_id and m.hub_year = public.current_hub_year()
      and m.role = r.committee_role and (r.match_title is null or m.title = r.match_title)
    order by m.created_at limit 1
  )
  from public.leadership_roles r
  where r.is_active
  on conflict (role_id, hub_year) do nothing;
  get diagnostics v_count = row_count;
  update public.workspace_settings set handover_season_started_at = now() where id;
  return v_count;
end;
$$;

-- Numbers for the recruitment pipeline. Admins see these, not applicant details.
create or replace function public.recruitment_counts(p_intake uuid)
returns table (stage text, applicants bigint)
language sql stable security definer set search_path = ''
as $$
  select a.stage, count(*)
  from public.applicants a
  where a.intake_id = p_intake and a.deleted_at is null
    and (public.is_super_admin() or public.can('recruitment', 'view') or public.is_recruiter())
  group by a.stage;
$$;

-- What the public application form needs to know
create or replace function public.open_intake()
returns table (id uuid, name text, closes_on date, form_questions jsonb)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.name, i.closes_on, i.form_questions
  from public.recruitment_intakes i
  where (now() at time zone 'Africa/Lagos')::date between i.opens_on and i.closes_on
  order by i.closes_on
  limit 1;
$$;

-- The public application form. Anyone can call this while an intake is open.
-- Attachments are uploaded to the "applications" bucket first (see 005).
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
  p_attachments    jsonb default '[]'::jsonb
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_intake public.recruitment_intakes;
  v_number integer;
  v_code   text;
  v_age    integer;
  v_ok     boolean;
  v_id     uuid;
begin
  select * into v_intake from public.recruitment_intakes where id = p_intake for update;
  if v_intake.id is null
     or (now() at time zone 'Africa/Lagos')::date not between v_intake.opens_on and v_intake.closes_on then
    raise exception 'Applications are not open.';
  end if;
  if coalesce(length(trim(p_full_name)), 0) not between 2 and 200 then
    raise exception 'Please enter your full name.';
  end if;
  if p_email is null or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_email) > 254 then
    raise exception 'Please enter a valid email address.';
  end if;
  if p_date_of_birth is null or p_date_of_birth > current_date - interval '15 years' then
    raise exception 'Please enter a valid date of birth.';
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' or pg_column_size(p_answers) > 60000
     or jsonb_typeof(coalesce(p_attachments, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_attachments, '[]'::jsonb)) > 5 then
    raise exception 'The application is too long or not in the right format.';
  end if;
  if exists (select 1 from public.applicant_identities ai join public.applicants a on a.id = ai.applicant_id
             where a.intake_id = p_intake and lower(ai.email) = lower(trim(p_email)) and a.deleted_at is null) then
    raise exception 'An application with this email address has already been received.';
  end if;

  v_age := extract(year from age(v_intake.closes_on, p_date_of_birth));
  v_ok  := v_age < v_intake.max_age and (not v_intake.must_live_in_abuja or coalesce(p_lives_in_abuja, false));

  select coalesce(max(number), 0) + 1 into v_number from public.applicants where intake_id = p_intake;
  v_code := 'AGS-' || lpad(v_number::text, 3, '0');

  insert into public.applicants (intake_id, number, code, focus_areas, age, lives_in_abuja, is_eligible, stage, answers)
  values (p_intake, v_number, v_code, left(p_focus_areas, 200), v_age, coalesce(p_lives_in_abuja, false), v_ok,
          case when v_ok then 'applied' else 'not_eligible' end,
          coalesce(p_answers, '{}'::jsonb))
  returning id into v_id;

  insert into public.applicant_identities (applicant_id, full_name, email, phone, date_of_birth, city, attachments)
  values (v_id, trim(p_full_name), lower(trim(p_email)), left(p_phone, 40), p_date_of_birth, left(p_city, 100),
          coalesce(p_attachments, '[]'::jsonb));

  return v_code;
end;
$$;

-- An applicant who accepted an offer joins: their member profile is created
-- and their onboarding checklist starts (it starts empty).
create or replace function public.admit_applicant(p_applicant uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_app     public.applicants;
  v_id      public.applicant_identities;
  v_profile uuid;
begin
  if not public.is_recruiter() then
    raise exception 'Only Recruitment and the Curators can admit applicants.' using errcode = '42501';
  end if;
  select * into v_app from public.applicants where id = p_applicant and deleted_at is null for update;
  if v_app.id is null or v_app.stage <> 'offer' then
    raise exception 'Only applicants at the offer stage can join.';
  end if;
  select * into v_id from public.applicant_identities where applicant_id = p_applicant;
  if exists (select 1 from public.profile_contacts where lower(email) = lower(v_id.email)) then
    raise exception 'A member with this email address already exists.';
  end if;

  insert into public.profiles (full_name, joined_year, workspace_role)
  values (v_id.full_name, extract(year from now())::smallint, 'shaper')
  returning id into v_profile;
  insert into public.profile_contacts (profile_id, email, phone) values (v_profile, v_id.email, v_id.phone);

  update public.applicants set stage = 'joined', profile_id = v_profile where id = p_applicant;
  return v_profile;
end;
$$;

-- Impact results for the dashboard, including the project name. Alumni can
-- see impact but not projects, so this joins the two for them. Alumni only
-- see verified results.
create or replace function public.impact_results(p_from date default null, p_to date default null)
returns table (
  id uuid, project_id uuid, project_title text, focus_area text, measured_on date,
  measure text, value_text text, value_number numeric, unit text, status text, is_headline boolean
)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.project_id, p.title, p.focus_area::text, m.measured_on,
         m.measure, m.value_text, m.value_number, m.unit, m.status, m.is_headline
  from public.impact_measures m
  left join public.projects p on p.id = m.project_id
  where public.can('impact', 'view')
    and m.deleted_at is null and p.deleted_at is null
    and (public.is_current_shaper() or m.status = 'verified')
    and (p_from is null or m.measured_on >= p_from)
    and (p_to is null or m.measured_on <= p_to)
  order by m.measured_on desc;
$$;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.projects               enable row level security;
alter table public.project_members        enable row level security;
alter table public.project_updates        enable row level security;
alter table public.project_milestones     enable row level security;
alter table public.meetings               enable row level security;
alter table public.meeting_agenda_items   enable row level security;
alter table public.meeting_decisions      enable row level security;
alter table public.meeting_attendance     enable row level security;
alter table public.tasks                  enable row level security;
alter table public.impact_measures        enable row level security;
alter table public.volunteer_hours        enable row level security;
alter table public.events                 enable row level security;
alter table public.event_check_in_codes   enable row level security;
alter table public.event_rsvps            enable row level security;
alter table public.event_attendance       enable row level security;
alter table public.knowledge_folders      enable row level security;
alter table public.knowledge_files        enable row level security;
alter table public.knowledge_guides       enable row level security;
alter table public.website_resources      enable row level security;
alter table public.partners               enable row level security;
alter table public.partner_interactions   enable row level security;
alter table public.leadership_roles       enable row level security;
alter table public.handover_notes         enable row level security;
alter table public.hub_accounts           enable row level security;
alter table public.hub_account_access     enable row level security;
alter table public.recruitment_intakes    enable row level security;
alter table public.recruitment_criteria   enable row level security;
alter table public.recruitment_reviewers  enable row level security;
alter table public.applicants             enable row level security;
alter table public.applicant_identities   enable row level security;
alter table public.applicant_assignments  enable row level security;
alter table public.applicant_reviews      enable row level security;
alter table public.applicant_review_scores enable row level security;
alter table public.onboarding_items       enable row level security;
alter table public.onboarding_progress    enable row level security;
alter table public.money_requests         enable row level security;
alter table public.access_log             enable row level security;

-- ---------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------
create policy projects_select on public.projects for select to authenticated
  using (public.can('projects', 'view')
         and (deleted_at is null or public.can('projects', 'delete', committee_id, owner_id)));
create policy projects_insert on public.projects for insert to authenticated
  with check (public.can('projects', 'add', committee_id, owner_id));
create policy projects_update on public.projects for update to authenticated
  using (public.can('projects', 'update', committee_id, owner_id) or public.can('projects', 'delete', committee_id, owner_id))
  with check (public.can('projects', 'update', committee_id, owner_id) or public.can('projects', 'delete', committee_id, owner_id));
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_super_admin());

create policy project_members_select on public.project_members for select to authenticated
  using (public.can('projects', 'view'));
create policy project_members_insert on public.project_members for insert to authenticated
  with check (public.project_right(project_id, 'update'));
create policy project_members_update on public.project_members for update to authenticated
  using (public.project_right(project_id, 'update') or (profile_id = public.current_profile_id() and public.is_current_shaper()))
  with check (public.project_right(project_id, 'update') or (profile_id = public.current_profile_id() and public.is_current_shaper()));
create policy project_members_delete on public.project_members for delete to authenticated
  using (public.project_right(project_id, 'update'));

create policy project_updates_select on public.project_updates for select to authenticated
  using (public.can('projects', 'view')
         and (deleted_at is null or author_id = public.current_profile_id() or public.project_right(project_id, 'delete')));
create policy project_updates_insert on public.project_updates for insert to authenticated
  with check (author_id = public.current_profile_id()
              and (public.is_project_member(project_id) or public.project_right(project_id, 'update')));
create policy project_updates_update on public.project_updates for update to authenticated
  using ((author_id = public.current_profile_id() and public.is_current_shaper()) or public.project_right(project_id, 'update'))
  with check ((author_id = public.current_profile_id() and public.is_current_shaper()) or public.project_right(project_id, 'update'));
create policy project_updates_delete on public.project_updates for delete to authenticated
  using (public.is_super_admin());

create policy project_milestones_select on public.project_milestones for select to authenticated
  using (public.can('projects', 'view'));
create policy project_milestones_insert on public.project_milestones for insert to authenticated
  with check (public.project_right(project_id, 'update'));
create policy project_milestones_update on public.project_milestones for update to authenticated
  using (public.project_right(project_id, 'update')) with check (public.project_right(project_id, 'update'));
create policy project_milestones_delete on public.project_milestones for delete to authenticated
  using (public.project_right(project_id, 'update'));

-- ---------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------
create policy tasks_select on public.tasks for select to authenticated
  using (public.task_allowed('view', project_id, meeting_id, committee_id, assignee_id, created_by)
         and (deleted_at is null
              or public.task_allowed('delete', project_id, meeting_id, committee_id, assignee_id, created_by)));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (created_by = public.current_profile_id()
              and public.task_allowed('add', project_id, meeting_id, committee_id, assignee_id, created_by));
create policy tasks_update on public.tasks for update to authenticated
  using (public.task_allowed('update', project_id, meeting_id, committee_id, assignee_id, created_by))
  with check (public.task_allowed('update', project_id, meeting_id, committee_id, assignee_id, created_by));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Impact and volunteer hours
-- ---------------------------------------------------------------------
create policy impact_select on public.impact_measures for select to authenticated
  using (public.can('impact', 'view')
         and (public.is_current_shaper() or status = 'verified')
         and (deleted_at is null or created_by = public.current_profile_id()
              or public.can('impact', 'delete', public.project_committee(project_id), null)));
create policy impact_insert on public.impact_measures for insert to authenticated
  with check (created_by = public.current_profile_id()
              and (public.can('impact', 'add', public.project_committee(project_id), null)
                   or (project_id is not null and public.can('impact', 'add', null, created_by)
                       and (public.is_project_member(project_id) or public.project_right(project_id, 'update')))));
create policy impact_update on public.impact_measures for update to authenticated
  using ((created_by = public.current_profile_id() and public.is_current_shaper())
         or public.can('impact', 'update', public.project_committee(project_id), null)
         or public.project_right(project_id, 'update'))
  with check ((created_by = public.current_profile_id() and public.is_current_shaper())
              or public.can('impact', 'update', public.project_committee(project_id), null)
              or public.project_right(project_id, 'update'));
create policy impact_delete on public.impact_measures for delete to authenticated
  using (public.is_super_admin());

create policy hours_select on public.volunteer_hours for select to authenticated
  using (public.can('impact', 'view')
         and (deleted_at is null or profile_id = public.current_profile_id()
              or public.can('impact', 'delete', public.project_committee(project_id), null)));
create policy hours_insert on public.volunteer_hours for insert to authenticated
  with check ((profile_id = public.current_profile_id() and public.can('impact', 'add', null, profile_id))
              or public.can('impact', 'add', public.project_committee(project_id), null));
create policy hours_update on public.volunteer_hours for update to authenticated
  using ((profile_id = public.current_profile_id() and public.is_current_shaper())
         or public.can('impact', 'update', public.project_committee(project_id), null))
  with check ((profile_id = public.current_profile_id() and public.is_current_shaper())
              or public.can('impact', 'update', public.project_committee(project_id), null));
create policy hours_delete on public.volunteer_hours for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------
create policy events_select on public.events for select to authenticated
  using (public.can('events', 'view')
         and (deleted_at is null or public.can('events', 'delete', committee_id, created_by)));
create policy events_insert on public.events for insert to authenticated
  with check (public.can('events', 'add', committee_id, created_by));
create policy events_update on public.events for update to authenticated
  using (public.can('events', 'update', committee_id, created_by) or public.can('events', 'delete', committee_id, created_by)
         or public.can('events', 'publish'))
  with check (public.can('events', 'update', committee_id, created_by) or public.can('events', 'delete', committee_id, created_by)
              or public.can('events', 'publish'));
create policy events_delete on public.events for delete to authenticated
  using (public.is_super_admin());

-- The public website reads events marked "show on the public website"
create policy events_public on public.events for select to anon
  using (show_on_website and deleted_at is null);

create policy check_in_codes_select on public.event_check_in_codes for select to authenticated
  using (public.event_right(event_id, 'update'));
create policy check_in_codes_update on public.event_check_in_codes for update to authenticated
  using (public.event_right(event_id, 'update')) with check (public.event_right(event_id, 'update'));

create policy rsvps_select on public.event_rsvps for select to authenticated
  using (public.can('events', 'view'));
create policy rsvps_insert on public.event_rsvps for insert to authenticated
  with check (profile_id = public.current_profile_id() and public.can('events', 'rsvp'));
create policy rsvps_update on public.event_rsvps for update to authenticated
  using (profile_id = public.current_profile_id() and public.can('events', 'rsvp'))
  with check (profile_id = public.current_profile_id() and public.can('events', 'rsvp'));
create policy rsvps_delete on public.event_rsvps for delete to authenticated
  using (profile_id = public.current_profile_id());

create policy attendance_select on public.event_attendance for select to authenticated
  using (public.can('events', 'view'));
create policy attendance_insert on public.event_attendance for insert to authenticated
  with check (public.event_right(event_id, 'update'));
create policy attendance_delete on public.event_attendance for delete to authenticated
  using (public.event_right(event_id, 'update'));

-- ---------------------------------------------------------------------
-- Meetings
-- ---------------------------------------------------------------------
create policy meetings_select on public.meetings for select to authenticated
  using (public.can('meetings', 'view')
         and (deleted_at is null or public.can('meetings', 'delete', committee_id, created_by)));
create policy meetings_insert on public.meetings for insert to authenticated
  with check (public.can('meetings', 'add', committee_id, created_by));
create policy meetings_update on public.meetings for update to authenticated
  using (public.can('meetings', 'update', committee_id, created_by) or public.can('meetings', 'delete', committee_id, created_by)
         or (notes_by = public.current_profile_id() and public.is_current_shaper()))
  with check (public.can('meetings', 'update', committee_id, created_by) or public.can('meetings', 'delete', committee_id, created_by)
              or (notes_by = public.current_profile_id() and public.is_current_shaper()));
create policy meetings_delete on public.meetings for delete to authenticated
  using (public.is_super_admin());

create policy agenda_select on public.meeting_agenda_items for select to authenticated
  using (public.can('meetings', 'view'));
create policy agenda_insert on public.meeting_agenda_items for insert to authenticated
  with check (public.meeting_right(meeting_id, 'update'));
create policy agenda_update on public.meeting_agenda_items for update to authenticated
  using (public.meeting_right(meeting_id, 'update')) with check (public.meeting_right(meeting_id, 'update'));
create policy agenda_delete on public.meeting_agenda_items for delete to authenticated
  using (public.meeting_right(meeting_id, 'update'));

create policy decisions_select on public.meeting_decisions for select to authenticated
  using (public.can('meetings', 'view')
         and (deleted_at is null or public.meeting_right(meeting_id, 'delete') or public.can('meetings', 'delete')));
create policy decisions_insert on public.meeting_decisions for insert to authenticated
  with check (public.meeting_right(meeting_id, 'update') or public.can('meetings', 'add', null, null));
create policy decisions_update on public.meeting_decisions for update to authenticated
  using (public.meeting_right(meeting_id, 'update') or public.can('meetings', 'update', null, null))
  with check (public.meeting_right(meeting_id, 'update') or public.can('meetings', 'update', null, null));
create policy decisions_delete on public.meeting_decisions for delete to authenticated
  using (public.is_super_admin());

create policy meeting_attendance_select on public.meeting_attendance for select to authenticated
  using (public.can('meetings', 'view'));
create policy meeting_attendance_insert on public.meeting_attendance for insert to authenticated
  with check (public.meeting_right(meeting_id, 'update'));
create policy meeting_attendance_delete on public.meeting_attendance for delete to authenticated
  using (public.meeting_right(meeting_id, 'update'));

-- ---------------------------------------------------------------------
-- Knowledge base
-- ---------------------------------------------------------------------
create policy folders_select on public.knowledge_folders for select to authenticated
  using (public.can('knowledge', 'view') and (deleted_at is null or public.can('knowledge', 'delete')));
create policy folders_insert on public.knowledge_folders for insert to authenticated
  with check (public.can('knowledge', 'update'));
create policy folders_update on public.knowledge_folders for update to authenticated
  using (public.can('knowledge', 'update') or public.can('knowledge', 'delete'))
  with check (public.can('knowledge', 'update') or public.can('knowledge', 'delete'));
create policy folders_delete on public.knowledge_folders for delete to authenticated
  using (public.is_super_admin());

create policy files_select on public.knowledge_files for select to authenticated
  using (public.can('knowledge', 'view')
         and (status = 'approved' or uploaded_by = public.current_profile_id() or public.can_approve_knowledge())
         and (deleted_at is null or uploaded_by = public.current_profile_id() or public.can('knowledge', 'delete')));
create policy files_insert on public.knowledge_files for insert to authenticated
  with check (uploaded_by = public.current_profile_id() and public.can('knowledge', 'add'));
create policy files_update on public.knowledge_files for update to authenticated
  using (public.can('knowledge', 'update') or public.can_approve_knowledge()
         or (uploaded_by = public.current_profile_id() and status = 'pending'))
  with check (public.can('knowledge', 'update') or public.can_approve_knowledge()
              or (uploaded_by = public.current_profile_id() and status = 'pending'));
create policy files_delete on public.knowledge_files for delete to authenticated
  using (public.is_super_admin());

create policy guides_select on public.knowledge_guides for select to authenticated
  using (public.can('knowledge', 'view') and (deleted_at is null or public.can('knowledge', 'delete')));
create policy guides_insert on public.knowledge_guides for insert to authenticated
  with check (public.can('knowledge', 'update'));
create policy guides_update on public.knowledge_guides for update to authenticated
  using (public.can('knowledge', 'update') or public.can('knowledge', 'delete'))
  with check (public.can('knowledge', 'update') or public.can('knowledge', 'delete'));
create policy guides_delete on public.knowledge_guides for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Website resources
-- ---------------------------------------------------------------------
create policy resources_select on public.website_resources for select to authenticated
  using (public.is_member()
         and (status = 'live' or created_by = public.current_profile_id()
              or public.resource_can(type, 'update') or public.resource_can(type, 'publish')
              or public.resource_can(type, 'delete'))
         and (deleted_at is null or created_by = public.current_profile_id() or public.resource_can(type, 'delete')));
create policy resources_insert on public.website_resources for insert to authenticated
  with check (created_by = public.current_profile_id() and public.resource_can(type, 'add'));
create policy resources_update on public.website_resources for update to authenticated
  using (public.resource_can(type, 'update') or public.resource_can(type, 'publish') or public.resource_can(type, 'delete')
         or (created_by = public.current_profile_id() and status <> 'live'))
  with check (public.resource_can(type, 'update') or public.resource_can(type, 'publish') or public.resource_can(type, 'delete')
              or (created_by = public.current_profile_id() and status <> 'live' and public.resource_can(type, 'add')));
create policy resources_delete on public.website_resources for delete to authenticated
  using (public.is_super_admin());

-- The public Resources page
create policy resources_public on public.website_resources for select to anon
  using (status = 'live' and deleted_at is null);

-- ---------------------------------------------------------------------
-- Partners
-- ---------------------------------------------------------------------
create policy partners_select on public.partners for select to authenticated
  using ((public.can('partners', 'view') or (owner_id = public.current_profile_id() and public.is_current_shaper()))
         and (deleted_at is null or public.can('partners', 'delete')));
create policy partners_insert on public.partners for insert to authenticated
  with check (public.can('partners', 'add'));
create policy partners_update on public.partners for update to authenticated
  using (public.can('partners', 'update') or public.can('partners', 'delete')
         or (owner_id = public.current_profile_id() and public.is_current_shaper()))
  with check (public.can('partners', 'update') or public.can('partners', 'delete')
              or (owner_id = public.current_profile_id() and public.is_current_shaper()));
create policy partners_delete on public.partners for delete to authenticated
  using (public.is_super_admin());

create policy interactions_select on public.partner_interactions for select to authenticated
  using ((public.can('partners', 'view') or public.is_partner_owner(partner_id))
         and (deleted_at is null or logged_by = public.current_profile_id() or public.can('partners', 'delete')));
create policy interactions_insert on public.partner_interactions for insert to authenticated
  with check (logged_by = public.current_profile_id()
              and (public.can('partners', 'add') or public.is_partner_owner(partner_id)));
create policy interactions_update on public.partner_interactions for update to authenticated
  using ((logged_by = public.current_profile_id() and public.is_current_shaper()) or public.can('partners', 'update'))
  with check ((logged_by = public.current_profile_id() and public.is_current_shaper()) or public.can('partners', 'update'));
create policy interactions_delete on public.partner_interactions for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Leadership and handover
-- ---------------------------------------------------------------------
create policy leadership_roles_select on public.leadership_roles for select to authenticated
  using (public.is_member());
create policy leadership_roles_insert on public.leadership_roles for insert to authenticated
  with check (public.can_manage_handover());
create policy leadership_roles_update on public.leadership_roles for update to authenticated
  using (public.can_manage_handover()) with check (public.can_manage_handover());
create policy leadership_roles_delete on public.leadership_roles for delete to authenticated
  using (public.is_super_admin());

create policy handover_select on public.handover_notes for select to authenticated
  using (public.can_see_handover() or holder_id = public.current_profile_id()
         or next_holder_id = public.current_profile_id());
create policy handover_insert on public.handover_notes for insert to authenticated
  with check (public.can_manage_handover());
create policy handover_update on public.handover_notes for update to authenticated
  using (public.can_manage_handover() or (holder_id = public.current_profile_id() and public.is_current_shaper()))
  with check (public.can_manage_handover() or (holder_id = public.current_profile_id() and public.is_current_shaper()));
create policy handover_delete on public.handover_notes for delete to authenticated
  using (public.is_super_admin());

create policy hub_accounts_select on public.hub_accounts for select to authenticated
  using ((public.can_see_handover() or public.holds_leadership_role(owner_role_id))
         and (deleted_at is null or public.can_manage_handover()));
create policy hub_accounts_insert on public.hub_accounts for insert to authenticated
  with check (public.can_manage_handover() or public.holds_leadership_role(owner_role_id));
create policy hub_accounts_update on public.hub_accounts for update to authenticated
  using (public.can_manage_handover() or public.holds_leadership_role(owner_role_id))
  with check (public.can_manage_handover() or public.holds_leadership_role(owner_role_id));
create policy hub_accounts_delete on public.hub_accounts for delete to authenticated
  using (public.is_super_admin());

create policy hub_account_access_select on public.hub_account_access for select to authenticated
  using (public.can_see_handover()
         or exists (select 1 from public.hub_accounts a where a.id = account_id and public.holds_leadership_role(a.owner_role_id)));
create policy hub_account_access_insert on public.hub_account_access for insert to authenticated
  with check (public.can_manage_handover()
              or exists (select 1 from public.hub_accounts a where a.id = account_id and public.holds_leadership_role(a.owner_role_id)));
create policy hub_account_access_delete on public.hub_account_access for delete to authenticated
  using (public.can_manage_handover()
         or exists (select 1 from public.hub_accounts a where a.id = account_id and public.holds_leadership_role(a.owner_role_id)));

-- ---------------------------------------------------------------------
-- Recruitment
-- ---------------------------------------------------------------------
create policy intakes_select on public.recruitment_intakes for select to authenticated
  using (public.is_current_shaper());
create policy intakes_insert on public.recruitment_intakes for insert to authenticated
  with check (public.is_recruiter() or public.is_super_admin());
create policy intakes_update on public.recruitment_intakes for update to authenticated
  using (public.is_recruiter() or public.is_super_admin()) with check (public.is_recruiter() or public.is_super_admin());
create policy intakes_delete on public.recruitment_intakes for delete to authenticated
  using (public.is_super_admin());

create policy criteria_select on public.recruitment_criteria for select to authenticated
  using (public.is_current_shaper());
create policy criteria_insert on public.recruitment_criteria for insert to authenticated
  with check (public.is_recruiter() or public.is_super_admin());
create policy criteria_update on public.recruitment_criteria for update to authenticated
  using (public.is_recruiter() or public.is_super_admin()) with check (public.is_recruiter() or public.is_super_admin());
create policy criteria_delete on public.recruitment_criteria for delete to authenticated
  using (public.is_recruiter() or public.is_super_admin());

create policy reviewers_select on public.recruitment_reviewers for select to authenticated
  using (public.is_recruiter() or public.is_super_admin() or profile_id = public.current_profile_id());
create policy reviewers_insert on public.recruitment_reviewers for insert to authenticated
  with check (public.is_recruiter());
create policy reviewers_delete on public.recruitment_reviewers for delete to authenticated
  using (public.is_recruiter());

create policy applicants_select on public.applicants for select to authenticated
  using (public.is_recruiter() or (deleted_at is null and public.is_assigned_reviewer(id)));
create policy applicants_insert on public.applicants for insert to authenticated
  with check (public.is_recruiter());
create policy applicants_update on public.applicants for update to authenticated
  using (public.is_recruiter()) with check (public.is_recruiter());

create policy identities_select on public.applicant_identities for select to authenticated
  using (public.is_recruiter() or public.reviewer_sees_identity(applicant_id));
create policy identities_insert on public.applicant_identities for insert to authenticated
  with check (public.is_recruiter());
create policy identities_update on public.applicant_identities for update to authenticated
  using (public.is_recruiter()) with check (public.is_recruiter());

create policy assignments_select on public.applicant_assignments for select to authenticated
  using (public.is_recruiter() or reviewer_id = public.current_profile_id());
create policy assignments_insert on public.applicant_assignments for insert to authenticated
  with check (public.is_recruiter());
create policy assignments_delete on public.applicant_assignments for delete to authenticated
  using (public.is_recruiter());

create policy reviews_select on public.applicant_reviews for select to authenticated
  using (public.is_recruiter() or reviewer_id = public.current_profile_id());
create policy reviews_insert on public.applicant_reviews for insert to authenticated
  with check (reviewer_id = public.current_profile_id() and public.is_assigned_reviewer(applicant_id));
create policy reviews_update on public.applicant_reviews for update to authenticated
  using (reviewer_id = public.current_profile_id() and submitted_at is null and public.is_assigned_reviewer(applicant_id))
  with check (reviewer_id = public.current_profile_id() and public.is_assigned_reviewer(applicant_id));
create policy reviews_delete on public.applicant_reviews for delete to authenticated
  using ((reviewer_id = public.current_profile_id() and submitted_at is null) or public.is_recruiter());

create policy scores_select on public.applicant_review_scores for select to authenticated
  using (public.is_recruiter() or public.owns_review(review_id));
create policy scores_insert on public.applicant_review_scores for insert to authenticated
  with check (public.owns_review(review_id) and public.review_is_draft(review_id));
create policy scores_update on public.applicant_review_scores for update to authenticated
  using (public.owns_review(review_id) and public.review_is_draft(review_id))
  with check (public.owns_review(review_id) and public.review_is_draft(review_id));
create policy scores_delete on public.applicant_review_scores for delete to authenticated
  using (public.owns_review(review_id) and public.review_is_draft(review_id));

-- ---------------------------------------------------------------------
-- Onboarding
-- ---------------------------------------------------------------------
create policy onboarding_items_select on public.onboarding_items for select to authenticated
  using (public.is_current_shaper());
create policy onboarding_items_insert on public.onboarding_items for insert to authenticated
  with check (public.can('members', 'delete'));
create policy onboarding_items_update on public.onboarding_items for update to authenticated
  using (public.can('members', 'delete')) with check (public.can('members', 'delete'));
create policy onboarding_items_delete on public.onboarding_items for delete to authenticated
  using (public.is_super_admin());

create policy onboarding_progress_select on public.onboarding_progress for select to authenticated
  using (public.is_current_shaper());
create policy onboarding_progress_insert on public.onboarding_progress for insert to authenticated
  with check (profile_id = public.current_profile_id() or public.can('members', 'update', null, profile_id)
              or public.leads_member(profile_id));
create policy onboarding_progress_delete on public.onboarding_progress for delete to authenticated
  using (profile_id = public.current_profile_id() or public.can('members', 'update', null, profile_id)
         or public.leads_member(profile_id));

-- ---------------------------------------------------------------------
-- Money requests
-- ---------------------------------------------------------------------
create policy money_select on public.money_requests for select to authenticated
  using (requested_by = public.current_profile_id() or public.can_see_all_money());
create policy money_insert on public.money_requests for insert to authenticated
  with check (requested_by = public.current_profile_id() and public.can('money', 'add', null, requested_by));
create policy money_update on public.money_requests for update to authenticated
  using ((requested_by = public.current_profile_id() and public.is_current_shaper()) or public.can('money', 'update'))
  with check ((requested_by = public.current_profile_id() and public.is_current_shaper()) or public.can('money', 'update'));
create policy money_delete on public.money_requests for delete to authenticated
  using (public.is_super_admin());

-- ---------------------------------------------------------------------
-- Access log: super admins only, read only
-- ---------------------------------------------------------------------
create policy access_log_select on public.access_log for select to authenticated
  using (public.is_super_admin());

-- =====================================================================
-- GRANTS
-- Supabase gives new tables and functions to anon and authenticated by
-- default, so take anon back out and add only what the public site needs.
-- =====================================================================
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.access_log from authenticated;
revoke insert, delete on public.event_check_in_codes from authenticated;
revoke usage, select on all sequences in schema public from anon;

-- The public website: live resources and events marked for the website.
-- Column grants keep internal fields (who made it, drafts) out of reach.
grant select (id, type, title, description, file_path, file_type, cover_path, published_at, status, deleted_at)
  on public.website_resources to anon;
grant select (id, title, description, starts_at, ends_at, venue, city, is_online, audience, show_on_website, deleted_at)
  on public.events to anon;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- Only the access log triggers write the access log
revoke execute on function public.log_access(text, uuid, text) from authenticated;
-- The public application form
grant execute on function public.open_intake() to anon;
grant execute on function public.submit_application(uuid, text, text, text, date, text, boolean, text, jsonb, jsonb) to anon;
-- The policies for anon need these to run
grant execute on function public.current_hub_year() to anon;
