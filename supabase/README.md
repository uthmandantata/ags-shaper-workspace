# Supabase database

Paste each file from `migrations/` into the Supabase SQL editor **in number order**, one at a time, and run it.
Don't skip a file or change the order: each one builds on the files before it.

| File | What it does | Status |
|---|---|---|
| `001_core.sql` | People (profiles), their contact details, the 19 committees, committee memberships for each hub year, and each person's workspace role (super admin, admin, Shaper, alumni). When someone signs up and confirms their email, they're linked to the profile with the same email. If there's no match, they get a profile with **no access** until a super admin gives them a role. Logins that already exist when 001 runs (for example after `reset_all.sql`) are linked the same way. | Tested locally |
| `002_access.sql` | The permissions table from `design/Access.dc.html` and the rules for who can see and change what. Covers the trash (deleting moves items there; only super admins delete for good) and the rule that a new super admin needs approval from both the Curator and the Technology lead. | Tested locally |
| `003_modules.sql` | Projects, tasks, impact and volunteer hours, events (RSVPs, check-in codes, attendance), meetings (agenda, decisions register, action items), knowledge base, website resources, partners, leadership handover and hub accounts, recruitment (blind review), onboarding, money requests and the access log. | Tested locally |
| `004_elections.sql` | Elections with a secret ballot: the tables, rules and voting functions. The setup, nominations and campaign screens use them through 017, and the ballot, turnout and results screens through 018. | Tested locally |
| `005_storage.sql` | File storage buckets (photos, knowledge, resources, evidence, applications, elections) and who can read or upload in each. | Tested locally |
| `006_seed_demo.sql` | Demo data: all 35 members and their 50 committee roles from `design/members.md`, with made-up `@demo.invalid` emails, plus the projects, meetings, events, partners, resources and handover notes shown in the designs. **Optional, for development only.** Remove it with `remove_demo_data.sql` before the real member list goes in. | Tested locally |
| `007_meeting_rights.sql` | Only the Secretariat, admins, super admins and committee leads create meetings (see "Decisions from the hub"). Adds an "update" permission level (edit existing items, no add or delete). Doesn't need 006, and is safe to run more than once. | Tested locally |
| `008_knowledge.sql` | The knowledge base page: nobody approves their own upload, approvers can decline an upload (it goes to the trash), and the "On website" switch adds an approved PDF or Word file to Website resources as a draft (see "Decisions from the hub"). Needs 007. Doesn't need 006, and is safe to run more than once. | Tested locally |
| `009_knowledge_approvers.sql` | Only admins, super admins, the Secretariat and the Communications lead and co-lead approve knowledge base uploads (see "Decisions from the hub"). Needs 008. Safe to run more than once. | Tested locally |
| `010_website_resources.sql` | Admins add, update, delete and publish every type of website resource (see "Other choices"), and `public_resources()`, the live resources for the public website's Resources page (see "Public website"). Doesn't need 006. Safe to run more than once. | Tested locally |
| `011_partners.sql` | A partner's relationship owner whose roles only give "view" (or nothing) on partners logs contacts and sets the follow-up (next step and due date), and can't change anything else (see "Other choices"). Doesn't need 006. Safe to run more than once. | Tested locally |
| `012_recruitment.sql` | The Recruitment page: an application stays as the applicant sent it and only moves along the pipeline (applied, interview, offer; on hold, declined, not eligible); joining goes through "Mark as joined". Reviewers are picked for the intake before they can be assigned applicants, a review is submitted only with every criterion scored and a recommendation, and a criterion that has scores can't be removed. Adds `save_review()` (see "Other choices"). Doesn't need 006. Safe to run more than once. | Tested locally |
| `013_partner_owner_stage.sql` | A partner's relationship owner whose roles only give "view" (or nothing) on partners can also change its stage, as well as log contacts and set the follow-up (see "Other choices"). Needs 011. Safe to run more than once. | Tested locally |
| `014_apply.sql` | The public application form at `/apply`: `application_window()` (the open intake, or the next one), and a new `submit_application()` that needs consent to the privacy notice (stored as `consented_at`), an answer to every question and a CV uploaded to the intake's folder, with a hidden spam-guard field. `purge_unsuccessful_applications()` lets Recruitment and the Curator delete declined and not-eligible applications for good once applications close (see "Public website"). Needs 012. Safe to run more than once. | Tested locally |
| `015_roles_access.sql` | The Roles & access page: the permissions table's legend, column and row names as data (`access_levels`, `access_areas`, `access_roles`, super admins only), `assign_roles()` (a person's workspace role and this hub year's committee roles in one go; picking super admin files a request instead), `access_log_search()`, and tighter super admin requests: nobody approves their own, one waiting request per person, the person must still be a current Shaper or admin at approval, the Chair or observer of a running election can't be proposed, the Curator and the Technology lead see and can reject requests even when they aren't super admins, who rejected is stored, and every approval goes in the access log. The hub always keeps at least one super admin (see "Other choices"). Needs 001-004. Doesn't need 006. Safe to run more than once. | Tested locally |
| `016_approval_inbox.sql` | `super_admin_approvals_for_me()`: the super admin requests the signed-in Curator or Technology lead can approve right now, for the "Waiting for your approval" card on Home (shown when they aren't super admins). The approval rule itself doesn't change (see "Decisions from the hub"). Needs 015. Safe to run more than once. | Tested locally |
| `017_elections.sql` | The first half of the Elections screens (setup, nominations, campaign pages). A campaign end date and the rules box on each election (the Chair edits the rules until nominations open), the dates in order. A draft election is seen only by its Chair and observer. A current Shaper nominates themself, for one position per election, between the nominations dates; the Chair accepts or rejects each nomination with `decide_nomination()` (a rejection needs a reason, which the Shaper sees). `election_sync()` freezes the eligibility list and moves to the campaign step once nominations close (the Elections page calls it; see "Things to set up"). A page is submitted only once the nomination is accepted and the page is complete; the video is an https link of up to 60 seconds. `publish_campaign_pages()` needs every nomination decided and every accepted page approved. `ask_election_question()` puts a question to every published candidate for that position. `election_eligibility()` for the Chair and observer. Super admins still get nothing beyond the Shaper view. Needs 004. Doesn't need 006. Safe to run more than once. | Tested locally |
| `018_elections_voting.sql` | The second half of the Elections screens (ballot, turnout, results). 004's voting functions do the work unchanged (`cast_vote()`, turnout, the Chair's non-voter list, sealed results, receipt checks, closing early, certifying). Adds in-app `notices` (each person reads only their own, through `my_notices()`; `dismiss_notice()`), `send_voting_reminder()` (the Chair, during voting: a notice to every eligible Shaper who hasn't voted, which goes away once they vote or voting closes), `election_outcomes()` (per position once voting closes: elected, tied, unopposed or no candidates) and `start_runoff()` (the Chair, after voting closes, for a tied position: a new election with the tied candidates' published pages, the same frozen eligibility list, observer and rules, ready for the voting window the Chair picks). `runoff_of` and the new `runoff_position_id` change only through `start_runoff()`. Super admins still get nothing beyond the Shaper view. Needs 004 and 017. Doesn't need 006. Safe to run more than once. | Tested locally |

"Tested locally" means each file runs cleanly, in order, on Postgres 17 (PGlite) with stand-ins for Supabase's
`auth` and `storage` schemas, and the behaviour tests in `tests/` pass (1,075 checks). 001-017 have been run on
the real Supabase project; 018 hasn't been yet. Run the tests again with `npm run test:db`. `npm run test:db:reset` builds the
database, runs `reset_all.sql`, builds it again and reruns every test on the rebuilt copy.

`npm run test:db` also lints every function body (any table name without `public.` fails, which catches a stray
word or a comment that lost its `--` even on a line no test runs) and tests the two files in `patches/`.

## When the live database doesn't match the files

`patches/check_functions.sql` is read-only. It compares every function on the database with the version 001 to 005
007 to 018 create (so run it only after 018), and lists any that differ, are missing, or aren't in the files, with the suspicious lines.
`patches/fix_relation_the.sql` replaces only the functions that differ or are missing, with the versions from the
files, in one transaction. It doesn't touch tables, data or rules, and the last result lists what it changed.
Both are generated: after changing a migration, run `node supabase/tests/build_patches.mjs` (the tests fail until you
do).

The live project hit `relation "the" does not exist` when running 006. The files don't contain that, so the live
functions came from a different copy of a migration, such as an older saved snippet in the SQL editor. Run the
check, then the fix, then the check again.

`patches/check_triggers.sql` (read-only) does the same for triggers. It covers every trigger on the 27 tables that
006 writes to, directly or through a trigger, and marks any that aren't in the files, such as a Database Webhook. It
also lists event triggers and rewrite rules on those tables.

## Running the demo data in parts

`seed_parts/` holds 006 split into 11 files, one section each: `006a_helper_check.sql` (creates only the
`pg_temp.demo()` helper), then `006b_members.sql` to `006k_access_log_cleanup.sql`. Each part creates its own helper
and copies its section from 006 exactly. Run them in order, one at a time. A part that fails saves nothing, so run it
again once the problem is fixed. Don't rerun a part that has already worked. After changing 006, run
`node supabase/tests/build_seed_parts.mjs` (the tests fail until you do).

### If 006i (handover) fails

1. Run `patches/check_006i.sql`. It saves nothing: it runs the five statements of 006i, undoes them, and shows
   which one failed with the full error, **including the CONTEXT** (which function and line raised it), which the SQL
   editor doesn't show. It also lists any column, default, constraint, trigger, policy, rule or view on the six
   tables 006i touches that doesn't match 001-005, and any function in **any** schema that uses "the" as a table
   name (`check_functions.sql` only looks at `public`).
2. Or run `seed_parts/006i/006i1_...` to `006i5_...` instead of 006i, one at a time, in order. Each is saved once it
   works, so after using them don't run 006i itself; go on to 006j.

Both are generated by `node supabase/tests/build_006i.mjs` (the tests fail until you rerun it after changing 001-006).

## Starting again from scratch

`reset_all.sql` removes everything 001 to 006 created, so you can run 001 again on a clean database.
**It deletes every table in the public schema with all its data, and there is no undo.**

1. Take a backup if anything in the database matters.
2. Empty the six buckets in the dashboard: **Storage → photos / knowledge / resources / evidence / applications /
   elections → Empty bucket**. The script stops without changing anything if any of them still has files, because
   deleting file records in SQL would leave the files themselves behind in storage.
3. Paste `reset_all.sql` into the SQL editor and run it.
4. Run 001 to 006 again, in order.
5. Make your own account super admin again (below). Logins are kept, and 001 links each confirmed login to a new
   profile with no access.

It keeps logins, the public schema and its grants, extensions, and everything in Supabase's own schemas. It removes
the 005 storage rules and buckets and the sign-up trigger on `auth.users`. If you scheduled the nightly `empty-trash`
job, leave it alone: it works again once 003 is back.

The 19 committees in `001_core.sql` are the ones listed in `design/members.md`, in the same order.

## Making your own account super admin

1. Sign up in the app (or in Supabase: **Authentication → Users → Add user**) and confirm your email.
2. In the SQL editor, run this with your own email:

   ```sql
   update public.profiles
   set workspace_role = 'super_admin'
   where user_id = (select id from auth.users where email = 'you@example.com');
   ```

This works from the SQL editor because it runs with full database rights. Inside the app, a new super admin needs
approval from both the Curator and the Technology lead.

## Keep the service role key secret

The app only uses the **anon** key, which is safe in the browser because the rules above decide what each person sees.
The **service role** key gets around every rule, so never put it in the app or in `.env.local`.
**Never read the election tables with the service role key or from the SQL editor**: both get around the secret
ballot rules.

## Decisions from the hub

Where the permissions table and the "rules that protect people" box on `design/Access.dc.html` disagree, the box wins.
"The Curator" below means the Curator alone (lead of Curatorship), not the Vice Curator.

- **Applicant details and scores**: only the Recruitment committee and the Curator. Other super admins and admins
  (including the Vice Curator) see pipeline numbers only, through `recruitment_counts()`. Reviewers see just the
  applicants assigned to them, without names. (`is_recruiter()` in `003_modules.sql`)
- **CVs and other attachments**: hidden during blind review. A reviewer can open an applicant's attachments, and see
  their name and contact details, only once the applicant moves to the interview stage. Attachments are stored with the
  applicant's name in `applicant_identities` for this reason, and `005_storage.sql` applies the same rule to the files.
- **Money requests**: Finance, the Curator and super admins see all requests. Everyone else, admins included, sees only
  their own. (`can_see_all_money()` in `003_modules.sql`)
- **Elections**: the Elections Chair and the independent observer can never be super admins. The database refuses to
  make a super admin the Chair or observer, and refuses to make the Chair or observer of a running election a super
  admin. Super admins get exactly the Shaper view (vote, turnout, published pages, results after close) and never the
  Chair's view.
- **New super admins** (13 Dec 2026): a super admin proposes; the Curator and the Technology lead approve. The
  proposer may also approve if they are the Curator or the Technology lead, as long as two different people sign off
  and neither is the person being promoted. Approvers who aren't super admins approve from the "Waiting for your
  approval" card on their Home page. (`015_roles_access.sql`, `016_approval_inbox.sql`)
- **Roles & access** (13 Dec 2026, `015_roles_access.sql`): **nobody approves a request to make themselves a super admin** (002
  let a Technology lead who isn't a super admin approve their own promotion). The Curator and the Technology lead
  can see, approve and reject requests even if they aren't super admins (from their Home page, since Roles & access
  is for super admins only). Any super admin can reject a request, including the one who made it. **The hub
  always keeps at least one super admin**: the last one can't step down or be moved to the trash from the app (the
  SQL editor still can). Alumni and people without access hold no committee roles: making someone alumni removes
  this hub year's committee roles. The page's rules box says "the Curator" where the design says "the Curators",
  to match the decisions above.
- **Meetings** (13 Dec 2026): only the Secretariat, admins, super admins and committee leads create meetings. Leads
  create them for their own committee. Shapers read every meeting and tick off (or delete) action items they own or
  created; whoever takes a meeting's notes can still update that meeting. The Impact Office, which the permissions
  table gives "Edit", can update existing meetings but not create them. (`007_meeting_rights.sql`)
- **Knowledge base** (13 Dec 2026): Shapers' uploads wait for approval. **Only admins, super admins, the Secretariat,
  and the Communications lead and co-lead approve them** (`009_knowledge_approvers.sql`). Other Communications members,
  the Impact Office and Legal don't, and don't see other people's pending uploads. **Nobody approves their own upload.**
  Approvers can decline an upload, which moves it to the trash, even without delete rights.
  The "On website" switch follows the Knowledge column of the permissions table: only people with "Publish" there
  (Communications, admins, super admins), and only for resource types they can publish (Communications: newsletters,
  project reports and other; admins: all four). The Impact Office adds project reports from Website resources instead.
  Turning it on copies the file into the public `resources` bucket and adds a **draft** website resource; it never goes
  live directly. Only PDF and Word files up to 20 MB can go on the website. Turning it off moves that website resource to
  the trash (taking it off the public site if it was live); the file stays in the knowledge base.
  (`008_knowledge.sql`)

## Other choices made where the designs leave room

Each of these is a small change if the hub wants it the other way.

- **Recruitment** (`012_recruitment.sql`): a reviewer's "Move to interview / Hold / Decline" buttons are their
  *recommendation*, sent with their scores; only Recruitment and the Curator move an applicant. The moves allowed are
  applied or reviewed to interview, on hold, declined or not eligible; interview to offer, on hold or declined; offer
  to declined or (through "Mark as joined", which creates the member profile) joined; on hold to interview, declined
  or not eligible; declined back to on hold; and not eligible to applied when Recruitment marks someone eligible by
  hand. Reviewers are picked for the intake first ("Assign reviewers") and only they can be given applicants. A review
  can't be changed once submitted, as 003 already said. Recruitment and the Curator can already see every applicant's
  name in the database; the page still hides it until the interview stage and shows it only when they press "Show
  name and contact details", so a recruiter who also reviews stays blind.

- **Partners**: a partner's relationship owner can log contacts, set the follow-up (next step and due date) and change
  the stage even if their role only gives "view" or nothing (`011_partners.sql`, and `013_partner_owner_stage.sql` for
  the stage, as the hub asked). Changing anything else (name, owner, contact, links, agreement) needs "update" on
  partners: admins, super admins, Grants & Partnerships and Legal (003 let the owner change every column). Owners see only their
  own partners unless their roles give "view", and get the Partners menu item for them.
- **Admins add, update, delete and publish** every kind of website resource (`010_website_resources.sql`), as the
  admin card on the access page says ("Add, update and delete across the workspace and website resources", "Approve
  uploads and website changes"), and can show events on the website. The per-type table only lists admins for some
  types; 003 let them publish and delete but not add.
- **Restoring a live website resource** from the trash brings it back as a draft, so nothing goes back on the public
  site without someone pressing Publish. (The Website resources page does this; the database allows either.)
- **Editing a live website resource** without publish rights sends it back to "awaiting approval", which takes it off
  the public Resources page until someone approves it.
- **Elections**: there is an extra `draft` status before nominations so the Chair can set things up. "Close voting
  early" only works once every eligible Shaper has voted, so the Chair can't cut voting short. A receipt code shows
  only *that* a ballot was counted, not what was on it, so nobody can use it to prove how they voted.
- **Elections, first half** (`017_elections.sql`): Shapers nominate themselves only (nobody nominates someone else, not
  even the Chair), for one position per election. The Chair can change a nomination decision until pages are
  published, and a rejected Shaper can still stand for another position while nominations are open. A candidate who
  edits a submitted or approved page sends it back to draft, so the Chair approves what goes live. The video is a link
  (YouTube, Drive and so on) with its length, not an upload. A question goes to every published candidate for that
  position ("Shown to all candidates for this role"), except the person asking, and the Chair can hide one. Positions
  can change until nominations close, the observer and the rules until nominations open.
- **Elections, second half** (`018_elections_voting.sql`):
  - **Unopposed positions aren't on the ballot.** The review panel shows them as "Unopposed", as the design does, and
    the results show the candidate as elected unopposed. A position nobody stood for shows "Nobody stood".
  - **Elected** means the most votes; **Tied** means two or more candidates share the most votes (a 0-0 tie when
    everyone left a position blank counts too). The result bars are measured against everyone eligible, which matches
    the design's numbers (17 of 35 is 48%).
  - **Reminders** are an in-app notice on the Home page (no email yet). A new reminder replaces the last one. The
    notice goes away once that Shaper votes or voting closes, and the election log keeps only how many were sent.
  - **Close voting early** still needs every eligible Shaper to have voted (see above). Until then the button is
    shown but switched off, with the reason.
  - **Run-offs**: the Chair starts one from the results once voting has closed (before or after certifying). It is a
    new election for that one position, with the tied candidates' published pages, the original's frozen eligibility
    list (no new freeze), the same Chair, observer and rules, and the voting window the Chair picks (tomorrow 9 AM to
    6 PM by default). Questions to candidates don't carry over. One run-off per tied position. The "within 3 days"
    rule is shown as a placeholder until the Elections Chair confirms it, and isn't enforced.
  - **The receipt code** is shown once, on the ballot page right after voting, with a warning if you try to leave
    the page while it's on screen. "Download results PDF" opens the print dialog (choose "Save as PDF").
- **Handover roles**: "Impact Officer" is matched to the Impact Office member with that title (Saraya Yaduma in
  `members.md`), and "Lead, Impact Office" to the committee's lead.

## Secret ballot: what protects it

- "Who voted" and "the ballots" share no column, key or timestamp, and nobody can read either table directly. Turnout,
  the non-voter list (Elections Chair only, during voting), results and outcomes (only after close) and receipt checks
  all go through database functions.
- A reminder notice says only that its Shaper hadn't voted when it was sent, and only that Shaper can read it. It is
  hidden once they vote and deleted the next time their Home page loads, and every reminder left for that election is
  deleted the first time anyone opens the results after voting closes.
- During voting, someone with full database access could still match a ballot to its voter by internal transaction
  ids. When voting closes, every ballot is copied in random order under a new random id, which removes that link (the
  tests check this). Until then, nobody should touch the database directly, which is the rule above.

## Public website

The public site reads two things with the anon key: live website resources and events marked "show on the public
website". It must name the columns it needs (`select=id,title,...`), because the anon key can only read the public
columns. `select=*` will be refused.

For the Resources page, use `public_resources()` (`010_website_resources.sql`) rather than the table. It returns only
live resources with a file, newest first, with just the public columns: `id, type, title, description, file_path,
file_type, cover_path, published_at`. Pass a type to get one kind:

```js
const { data } = await supabase.rpc('public_resources')                              // everything live
const { data: news } = await supabase.rpc('public_resources', { p_type: 'newsletter' })  // newsletters only
```

Over plain HTTP: `POST <project url>/rest/v1/rpc/public_resources` with the `apikey` header set to the anon key and a
JSON body (`{}` or `{"p_type": "newsletter"}`). `file_path` and `cover_path` are paths in the public `resources`
bucket, so a file's address is `<project url>/storage/v1/object/public/resources/<file_path>`.

### The application form

The form is this app's own `/apply` page (no login). It calls `application_window()` for the intake, uploads the CV
to the private `applications` bucket under `<intake id>/<random id>/`, then calls `submit_application()`. The
workspace's "Copy application link" gives `<site address>/apply`, unless `VITE_APPLY_URL` in `.env.local` (and
in Vercel) points somewhere else. Set `VITE_HUB_EMAIL` to the address applicants should write to about their data;
without it the privacy notice says "contact the hub's Recruitment committee".

- **Spam**: the form has a field people never see. If it's filled in, `submit_application()` answers as if the
  application went in and saves nothing. Each email address can apply once per intake.
- **Deleting unsuccessful applications**: the privacy notice promises it. It doesn't happen by itself: once
  applications close, someone in Recruitment (or the Curator) presses "Delete unsuccessful applications" in the
  intake settings. That removes the declined and not-eligible applications' CVs from storage, then the applications,
  names, reviews and scores, for good, and writes it to the access log. Applicants still waiting for a decision are
  kept, so decline them first.
- A CV uploaded by someone who then doesn't finish the form stays in the bucket with no application. Empty those from
  the dashboard now and then if it matters (files in `applications` with no matching application).

## Things to set up in the Supabase dashboard

- **Close nominations on time** (optional): the Elections page calls `election_sync()` whenever someone opens it, which
  freezes the eligibility list once the nominations close date has passed. To freeze it at the exact minute even if
  nobody visits, turn on `pg_cron` and run
  `select cron.schedule('election-sync', '*/5 * * * *', $$select public.election_sync(id) from public.elections where status = 'nominations'$$);`

- **Empty the trash every night** (optional): turn on the `pg_cron` extension, then run
  `select cron.schedule('empty-trash', '0 3 * * *', $$select public.empty_trash()$$);`
  Without it, super admins can empty the trash from the app.
- **Spam on the application form**: anyone can call `submit_application()` and upload to the `applications` bucket
  while an intake is open (10 MB per file, PDF or Word only). Add a captcha before launch.
- **Check the anon upload** in the real project: the application form's file upload is allowed by the rules, but
  confirm it works through the Supabase storage API (anon users can't read files back, by design).
