# AGS Shaper Workspace

Members-only workspace for the **Abuja Global Shapers hub**: 35 members across 19 committees.
It covers members, leadership handover, projects, recruitment, events, meetings, impact, the knowledge base,
website resources, partners, and roles & access.

## Two apps in this repo
- **The workspace** (repo root: `src/`, `design/`, `supabase/`, `package.json`): the members-only app described in
  most of this file.
- **The public website** (`website/`): a separate Astro site with its own `package.json`, `node_modules` and build.
  See "Public website" at the end. Run its npm commands from inside `website/`.
- They share only the Supabase project (the website calls `public_resources()` with the anon key) and links: the
  website's join links go to the workspace's `/apply`, and "Member sign in" goes to the workspace.
- Neither app imports from the other. `src/index.css` has `@source not "../website"` so Tailwind doesn't scan the
  website's files.

## Ground rules
- **Keep everything for this project on the D: drive, never C:.** That covers code, caches, temp files, tools and
  downloads. The npm cache is `D:\dev-cache\npm`.
- The approved workspace screens live in `design/*.dc.html`, with images in `design/assets/`. Read `design/README.md`
  first. Build to match these screens. Don't invent new layouts. (The website has its own designs: see below.)

## Stack
- Vite + React + TypeScript + Tailwind CSS + React Router
- Supabase for the database, login and file storage (migrations 001-017 are live, 018 is not yet; the app uses
  the anon key only)
- Deployed on Vercel

## Design tokens (from design/README.md)
| Token | Value |
|---|---|
| Background | `#E9EEF3` |
| Navy (primary text, active nav) | `#0A1A4A` |
| Blue | `#155597` |
| Magenta (main actions, badges) | `#C70E5D` |
| Borders | `#C9D3E0` |
| Muted text | `#4A5878` |

- Headings: **Bricolage Grotesque**, width 85, weight 800 (`font-variation-settings: 'wdth' 85`).
- Body: **Instrument Sans**.
- Cards: white, 1px `#C9D3E0` border, 20px radius. Buttons: pill shaped, 44px tall.
- These are set up as Tailwind theme tokens in `src/index.css` (`bg-page`, `text-navy`, `bg-magenta`, `border-line`,
  `text-muted`, `font-heading`, `rounded-card`, and so on). Use the tokens, not raw hex values.

## Roles (see design/Access.dc.html)
- **Super admin** (3): everything, including assigning roles, settings, deleting for good, exporting data and the access log.
  The one exception is election data, which they cannot see (see the Elections module below).
- **Admin** (3): add, update and delete across the workspace. Cannot change roles or settings, or delete for good.
- **Committee roles**: Communications, Secretariat, Impact Office, Finance, Recruitment, Grants & Partnerships,
  Legal and Elections. Each has its own rights per area (see the permissions table).
- **Committee leads** (lead or co-lead of any of the 19 committees): add, update and delete their committee's items.
- **Shaper** (all 35 members): view, and edit their own items.
- **Alumni**: read only. They never see contact details.

Access adds up: a person gets the combined rights of every role they hold, for the current hub year only.
Leadership rights end automatically at handover. Deleted items go to the trash for 30 days.

## Elections module (built)
Designs: `design/Elections.dc.html` (timeline, positions, live turnout, who sees what, rules),
`design/Candidate.dc.html` (campaign page), `design/Ballot.dc.html` (ballot and review), and
`design/Results.dc.html` (turnout during voting, results after close).
All four screens are built (see `src/pages/elections/` below). The election tables below are all in 004; 017 adds the
nomination and campaign columns, 018 the in-app notices, outcomes and run-offs. The run-off rule ("within 3 days") is
a placeholder until the Elections Chair confirms it: shown, not enforced.

Timeline: Nominations → Campaign → Voting (one day, for example 9 AM to 6 PM) → Results, which open the moment voting closes.

### Rules
- **The Elections Chair owns elections.** They run nominations, campaign pages, the timeline, the eligibility list and
  reminders. Candidates cannot change any election setting. An independent observer (an alum or a member of another hub)
  checks the setup and confirms the count.
- **Super admins have no access to election data from nominations to results.** This overrides the usual
  "super admin can do everything" rule. Enforce it in RLS, not just in the UI. Note that the Supabase service role key and
  database owner get around RLS, so they must never be used to read election tables.
- **Secret ballot.** Store "who has voted" (`election_voters`) and "the ballots" (`election_ballots`) in separate tables
  with **no link between them**: no voter id, no foreign key, and no shared or sequential ids on ballots. Avoid exact
  timestamps that could be matched against the voters table. Write both rows in one transaction through a single database
  function. Each voter gets a **receipt code** (for example `K7-2Q9-XM`), shown once at submit. Only its hash is stored
  with the ballot, so the voter can later check their ballot was counted without anyone learning their choices.
- **One vote per position**, positions can be left blank, and **a vote cannot be changed once cast**.
- **During voting, show live turnout only** (for example "24 of 35 Shapers have voted"). Vote counts stay **sealed for
  everyone**, including the Elections Chair and admins, until voting closes. Results then open for everyone at the same time.
  Only the Elections Chair sees who hasn't voted (names only, never choices), so they can send reminders.
- **Every candidate gets the same campaign page template**: photo, name, current role, Shaper since, a one-sentence
  pitch (20 words or fewer), "Why I'm running" (up to 250 words), track record (3 items), three priorities, an optional
  video of up to 60 seconds, and questions from Shapers. The Elections Chair approves each page and **publishes all of
  them together**.
- **Only current Shapers can vote.** Alumni and applicants cannot. **The eligibility list freezes when nominations close.**
  Store it as a snapshot, so later changes to membership don't affect it.
- Ties go to a run-off within 3 days. *(The design marks this as "confirm against the hub's election rules".)*
- Results are certified by the independent observer and the Elections Chair, and can be downloaded as a PDF.

### Tables to include in the database design
- `elections`: year, status (nominations / campaign / voting / closed / certified), the dates for each step, chair, observer
- `election_positions`: the positions on the ballot (Curator, Vice Curator, Hub Secretary, Lead, Finance...)
- `election_candidates`: candidate per position, plus the campaign page fields and approval status
- `election_questions`: questions from Shapers and the candidates' answers
- `election_eligible_voters`: the frozen eligibility snapshot
- `election_voters`: who has voted (election, member, voted). **No link to ballots.**
- `election_ballots`: ballot id (random), election, receipt code hash. **No voter column.**
- `election_ballot_choices`: ballot, position, candidate (or blank)
- `election_certifications`: who confirmed the count, and when

## Project layout
- `src/auth/AuthProvider.tsx`: session, the signed-in person's profile, workspace role and committee roles (`useAuth`, `useMe`)
- `src/auth/RequireAuth.tsx`: every workspace page needs login; signed-out people go to `/login`
- `src/lib/access.ts`: role helpers and `canSeeNav()`, which decides the menu per role. Keep it in step with the RLS
  in `supabase/migrations/002-003`; the database is what actually enforces access.
- `src/components/Sidebar.tsx`: the shared side menu (design/Sidebar.dc.html)
- `src/components/AppShell.tsx`: sidebar plus main content area
- `src/components/ui.tsx`: Card, Button, Pill, Avatar, Modal, Field and other shared pieces in the design style
- `src/nav.ts`: menu items (label, path, icon)
- `src/pages/auth/`: sign in, forgot password, reset password
- `src/pages/home/`: `AdminHome` (design/Main.dc.html) for admins and super admins, `MemberHome` (design/MemberHome.dc.html) for everyone else
- `src/pages/home/ApprovalInbox.tsx`: "Waiting for your approval" on both Home pages, for the Curator and the Technology
  lead when they aren't super admins: new super admin requests from `super_admin_approvals_for_me()` (016), with
  Approve and Reject. `isSuperAdminApprover()` in `src/lib/access.ts` mirrors `is_super_admin_approver()` (015).
- `src/pages/Members.tsx`: design/Members.dc.html
- `src/pages/projects/`: `ProjectBoard` (design/Projects.dc.html), `ProjectDetail` at `/projects/:id`
  (design/ProjectDetail.dc.html), plus the shared project and impact forms
- `src/pages/Impact.tsx`: design/Impact.dc.html
- `src/pages/Handover.tsx`: design/Handover.dc.html (handover table, readiness, the note editor and hub-owned
  accounts). `canSeeAllHandover()` and `canManageHandover()` in `src/lib/access.ts` mirror `can_see_handover()` and
  `can_manage_handover()` in 003.
- `src/pages/events/`: `Events` (design/Events.dc.html: month calendar, the picked event with RSVPs, check-in QR
  and website toggle, past events), `EventForm`, and `CheckIn` at `/events/check-in/:code`, the link inside the QR
  code, which calls `check_in()` from 003. QR codes come from `qrcode-generator` (no dependencies).
- `src/pages/meetings/`: `Meetings` (design/Meetings.dc.html: meeting list, the picked meeting's agenda, decisions,
  attendance and action items, and the decisions register; `?meeting=<id>` opens one), `MeetingForm`, and
  `shared.ts` with the standard agenda per kind of meeting (the "Templates" button). Action items are rows in `tasks`.
- `src/pages/knowledge/`: `Knowledge` (design/Knowledge.dc.html: folder tiles, "Start here" guides, approval queue,
  files table with search and the "On website" switch), `UploadForm`, `GuideModal`, `WebsiteSwitch` (the switch,
  through `knowledge_to_website()` and `knowledge_off_website()` from 008). `resourceCan()`, `canApproveKnowledge()`
  and `websiteTypesFor()` in `src/lib/access.ts` mirror 003, 008 and 009.
- `src/pages/website/`: `Website` (design/Website.dc.html: stats, type filters, the resources table with Edit,
  Publish / Unpublish / Submit for approval and Delete, and the trash with Restore and super admins' Delete for good),
  `ResourceEditor` (the inline "Add a resource" panel), `PillButton`, and `shared.ts` with the rights, which mirror the
  website_resources policies in 003 and `resource_can()` in 010 (`resourceCan()` in `src/lib/access.ts`).
  `public_resources()` in 010 is the public site's read; the public page itself isn't built here.
- `src/pages/partners/`: `Partners` (design/Partners.dc.html: stage cards that filter, the partner table with owner,
  last contact, next step and due date, overdue in red, and the picked partner's profile with history; `?partner=<id>`
  opens one), `PartnerForms` (Add / Edit partner, Log contact, Set follow-up), and `shared.ts` with the rights, which
  mirror the partners and partner_interactions policies in 003 and the owner guard in 011 (owners without edit rights
  only log contacts, set the follow-up and, through `StageModal`, change the stage, as 013 allows). `me.ownsPartner` gives owners the menu item. Due and overdue follow-ups
  show on the owner's Home page (`MemberHome` "My tasks"; `AdminHome` "Needs your attention").
- `src/pages/recruitment/`: `Recruitment` (design/Recruitment.dc.html: the five pipeline cards from
  `recruitment_counts()`, filters, the applicant table, intake settings with "Copy application link", and the picked
  applicant's review; `?applicant=<id>` opens one, `?intake=<id>` picks an intake), `ReviewPanel` (blind until the
  interview stage; the reviewer's 1-5 scores and recommendation through `save_review()` from 012; for Recruitment and
  the Curator the panel's reviews, assigning reviewers, the stage buttons and "Mark as joined" through
  `admit_applicant()`), `RecruitmentForms` ("Edit form": dates, rules, questions and criteria; "Assign reviewers":
  the intake's reviewers and "Share out evenly"; `PurgeModal`: deleting unsuccessful applications after close through
  `purge_unsuccessful_applications()` from 014), and `shared.ts` with the rights and stage moves, which mirror the
  recruitment policies in 003 and the guards in 012. "Copy application link" gives `/apply` unless `VITE_APPLY_URL` is set.
- `src/pages/apply/Apply.tsx`: the public application form at `/apply` (no login, outside `RequireAuth`; no design
  file, built in the sign-in page's style). `application_window()` and `submit_application()` from 014: the
  intake's questions, CV upload to the `applications` bucket, the privacy notice with a required consent box
  (`VITE_HUB_EMAIL` for the contact address), the hidden spam-guard field, and the closed message outside the dates.
- `src/pages/access/`: `Access` (design/Access.dc.html, super admins only: the waiting super admin requests with
  Approve and Reject, the three tiers, the legend and permissions table read from `access_matrix` and the 015
  label tables, website resources per type, the rules box, "Access adds up" and the access log with a search through
  `access_log_search()`; "Export as PDF" prints the page), `AssignRoles` (workspace role and this hub year's
  committee roles through `assign_roles()` from 015; super admin files a request), `ResultBox` (the combined rights in
  plain words, from `describeAccess()` in `shared.ts`), and `ShaperPreview` at `/access/view-as-shaper` ("View as a
  Shaper": `ViewAs` in `AuthProvider` swaps `me` for a plain Shaper and shows `MemberHome`; the database still answers
  as the real person, and the sidebar opens only Home).
- `src/pages/elections/`: `Elections` (design/Elections.dc.html: the four-step timeline, positions and candidates with
  "Unopposed", the step card, "Your nomination", the Chair's and observer's nominations list with Accept / Reject,
  who sees what, eligibility and rules; `?election=<id>` picks one), `SetupForm` (new election; setup: observer,
  timeline, positions, rules), `CandidatePage` at `/elections/candidate/:id` (design/Candidate.dc.html: the page,
  the Chair's Approve / Ask for changes, questions and answers), `CampaignForm` (the one template every candidate
  fills in), `ElectionDialogs` and `shared.ts`. Everyone gets the menu item; RLS in 004 and 017 decides what each
  person sees, so super admins get the Shaper view. `canSetUpElection()` in `src/lib/access.ts` mirrors
  `guard_election()`. Campaign photos use `usePhotoUrls(paths, 'elections')`.
  `Ballot` at `/elections/ballot/:id` (design/Ballot.dc.html: contested positions only, unopposed ones show in the
  review panel; one choice each or blank; final confirm; `cast_vote()` from 004; the receipt code shown once; "You
  have voted" afterwards, never the choices). `Results` at `/elections/results/:id` (design/Results.dc.html: live
  turnout with a countdown, refreshed every 30 seconds; the Chair's non-voter list, "Send reminder" through
  `send_voting_reminder()` and "Close voting early" (only once everyone has voted); after close the results and
  `election_outcomes()` from 018 with Elected / Tied / Unopposed, the run-off button for the Chair through
  `start_runoff()`, Certify for the Chair and observer, "Check my receipt code" and "Download results PDF", which
  prints). `VotingParts` has the receipt check and run-off dialogs. A run-off is its own election with `runoff_of` set.
- `src/pages/home/Notices.tsx`: in-app notices on both Home pages, from `my_notices()` in 018 (for now only the
  Elections Chair's voting reminders), with Dismiss.
- `src/components/AttendanceModal.tsx`: the "who came" tick list shared by Events and Meetings
- `src/lib/access.ts` also holds `can()`, a copy of the permissions table and `can()` from `002_access.sql`, and
  `src/lib/projects.ts` mirrors the project, task and impact RLS. Both only decide which buttons show.
- Other menu pages still use `src/pages/PlaceholderPage.tsx`

## Public website (`website/`)
The hub's public site: Astro 7 (static output), plain CSS, no framework. Deployed separately from the workspace
(its own Vercel project with root directory `website/`, framework Astro, output `dist`).

- **Commands** (inside `website/`): `npm run dev` (http://localhost:4321, or the next free port), `npm run build`,
  `npm run preview`. The scripts set `ASTRO_TELEMETRY_DISABLED=1` through `cross-env` so Astro writes nothing to C:.
- **Settings**: `website/.env` (gitignored; copy `website/.env.example`). Only `PUBLIC_` values, as they reach the browser:
  `PUBLIC_WORKSPACE_URL` (no trailing slash; join links go to `<it>/apply`, "Member sign in" to `<it>/login`; when
  unset, the live workspace https://ags-shaper-workspace.vercel.app from `src/config.ts` is used. The local `.env` may
  point at the workspace dev server, so build with the live URL set when checking links), `PUBLIC_SUPABASE_URL` and
  `PUBLIC_SUPABASE_ANON_KEY` (same project as the workspace's `VITE_` values). Never put the service role key here.
- **Designs**: `website/design-v2/` is the approved redesign. Read its `README.md`, then `home`, `people` and
  `resources.dc.html`, which the matching pages follow exactly. The other pages use the content of the older designs in
  `website/design/` (`about`, `projects`, `project-page`, `events`, `member-profile`, `get-involved`) in the v2 system.
  The `/_blob/...` image addresses in the v2 files only work on the design canvas: the real images are in `website/src/assets/`.
- **Design system** (tokens in `website/src/styles/global.css`): headings Plus Jakarta Sans 700, letter-spacing -0.03em;
  body Inter. Navy `#0A1A4A`, blue `#155597`, magenta `#C70E5D` (main call to action only), page grey `#F4F6F9`,
  borders `#E3E8EF` / `#C9D3E0`, body text `#1C2B55`, muted `#3C4C75` / `#4A5878`. Boxes 16px corners (`.tile`,
  `.tile-grey`, `.tile-navy`, `.tile-blue`, `.tile-magenta`); pill buttons 48px (`.btn`, `.btn-sm` 44px); outlined
  uppercase `.eyebrow`; segmented filters `.seg`; 1200px max width, 32px side padding (`.wrap`); 12-column `.grid12`
  with `.span-N`, one column under 1000px.
- **Layout**: `src/layouts/Base.astro` (fonts, header, footer); `src/components/Header.astro` (top bar with
  "Member sign in", logo, nav: Home, About, Our Work = Projects and Resources, Community = People and Events, then the
  outlined "Member sign in" button with a person icon and the magenta Get involved button; pages pass `current`. Below
  1080px the nav folds into the Menu button, which sits on the logo's row, with "Member sign in" at the top of the menu), `Footer.astro` (Explore, Connect, Stay in the loop),
  `PageHead.astro` (grey band with breadcrumb, title and intro), `ProjectCard.astro`, `PhotoSlot.astro` (grey box
  where a real photo will go), `Crumbs.astro`. `src/config.ts` has the hub email, social links, `APPLY_URL`,
  `SIGN_IN_URL`, `contactUrl(topic)` and `mailto()`.
- **Content** lives in `src/data/`: `members.ts` (all 35 members and their committee roles for the hub year, the
  19 committees and the three People groups; names and roles only, never contact details) and `site.ts` (projects,
  people order, photos, events, history, hub facts). To give a project, person or event its own page, add the page and
  set `href` on its entry; until then cards link to its card on the list page (`/projects#slug`, `/people#slug`).
- **Pages**: `/` Home, `/about`, `/projects` (focus area filter) and `/projects/each-one-read-one`, `/people` (group
  buttons, committee dropdown and name search, all in the page's script) and `/people/solape-sonuga`, `/events`,
  `/resources`, `/get-involved`.
- **Resources** builds the design's rows into the page, then the browser swaps in the live list from
  `public_resources()` (010) with the anon key, newest first; the newest newsletter fills the "Latest newsletter" tile.
  If Supabase is unset or the call fails, the built-in rows stay (no links behind them).
- **Forms are email-based**: the Get involved contact form and the Resources newsletter form open the visitor's email
  app with the message ready (to `hello@abujaglobalshapers.org`). `?topic=partner|collaborate|support|each-one-read-one`
  on `/get-involved` sets the subject.
- **No dead links**: every `href` must go to a real page, anchor or outside address. Blog and Alumni are in the v2
  footer design but are left out until those pages exist (the People design's "Meet our alumni" box too). After
  changes, build and check every internal link and `#anchor` in `dist/`.
