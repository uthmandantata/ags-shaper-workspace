// Splits migrations/006_seed_demo.sql into supabase/seed_parts/, one section per file,
// so each can be run on its own in the SQL editor. Every part starts with its own copy
// of pg_temp.demo(). The section text is copied exactly from 006.
// Run again whenever 006 changes:  node supabase/tests/build_seed_parts.mjs
// (tseedparts.mjs fails if the parts are out of date.)
import fs from 'fs'
import { fileURLToPath } from 'url'

export const SEED = fileURLToPath(new URL('../migrations/006_seed_demo.sql', import.meta.url))
export const PARTS_DIR = fileURLToPath(new URL('../seed_parts/', import.meta.url))

// [file name, the line in 006 that starts the section]
const SECTIONS = [
  ['006b_members.sql',            '-- Members (ids 1-35), from design/members.md.'],
  ['006c_projects.sql',           '-- Projects (ids 101-199), design/Projects.dc.html'],
  ['006d_meetings.sql',           '-- Meetings (ids 301-399), decisions (401-499), tasks (1001-1099)'],
  ['006e_events.sql',             '-- Events (ids 201-299), design/Events.dc.html and design/Main.dc.html'],
  ['006f_knowledge.sql',          '-- Knowledge base (ids 501-599), design/Knowledge.dc.html'],
  ['006g_website_resources.sql',  '-- Website resources (ids 601-699), design/Website.dc.html'],
  ['006h_partners.sql',           '-- Partners (ids 701-749) and contact history (751-799), design/Partners.dc.html'],
  ['006i_handover.sql',           '-- Handover (ids 801-849) and hub accounts (851-899), design/Handover.dc.html'],
  ['006j_recruitment.sql',        '-- Recruitment (id 901, criteria 1501-1599), design/Recruitment.dc.html'],
  ['006k_access_log_cleanup.sql', '-- The access log entries written while seeding are noise: drop them'],
]
const RULE = /^-- -{20,}$/

export function buildSeedParts() {
  const lines = fs.readFileSync(SEED, 'utf8').split('\n')
  const helperStart = lines.findIndex(l => l.startsWith('create or replace function pg_temp.demo('))
  const helperEnd = lines.findIndex((l, i) => i > helperStart && l.trimEnd().endsWith('$$;'))
  if (helperStart < 0 || helperEnd < 0) throw new Error('pg_temp.demo() not found in 006')
  const helper = lines.slice(helperStart, helperEnd + 1).join('\n')

  // Where each section starts: its title line, or the "-- -----" rule just above it
  const starts = SECTIONS.map(([file, title]) => {
    const i = lines.findIndex(l => l.startsWith(title))
    if (i < 0) throw new Error(`section "${title}" not found in 006: update SECTIONS in build_seed_parts.mjs`)
    return RULE.test(lines[i - 1]) ? i - 1 : i
  })
  for (let k = 1; k < starts.length; k++) if (starts[k] <= starts[k - 1]) throw new Error('sections out of order in 006')
  // Everything between the helper and the first section must be blank, so nothing is lost
  if (lines.slice(helperEnd + 1, starts[0]).some(l => l.trim())) throw new Error('006 has statements before the first section')

  const total = SECTIONS.length + 1
  const head = (n, file, what) => `-- =====================================================================
-- ${file}: part ${n} of ${total} of 006_seed_demo.sql
-- ${what}
--
-- Run the parts in order, one at a time, in the SQL editor, after 001-005.
-- Each part is all-or-nothing: if it fails, nothing from it is saved, so
-- you can run the same part again once the problem is fixed. Don't run a
-- part again after it has worked (its rows already exist). To start over,
-- run supabase/remove_demo_data.sql.
-- Generated from 006_seed_demo.sql by supabase/tests/build_seed_parts.mjs.
-- Don't edit by hand.
-- =====================================================================

`
  const parts = [['006a_helper_check.sql', head(1, '006a_helper_check.sql',
    'Only creates the pg_temp.demo() helper every part uses, and calls it once.\n-- If this part fails, the problem is creating a temporary function, not the data.')
    + helper + '\n\nselect pg_temp.demo(1) as first_demo_id;\n']]
  SECTIONS.forEach(([file], k) => {
    const body = lines.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : lines.length).join('\n').replace(/\n+$/, '') + '\n'
    const title = lines[RULE.test(lines[starts[k]]) ? starts[k] + 1 : starts[k]].replace(/^-- /, '')
    parts.push([file, head(k + 2, file, title) + helper + '\n\n' + body])
  })
  return { parts, helper, sectionBodies: SECTIONS.map((_, k) => lines.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : lines.length).join('\n')), lines, starts }
}

if (fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const { parts } = buildSeedParts()
  fs.mkdirSync(PARTS_DIR, { recursive: true })
  for (const f of fs.readdirSync(PARTS_DIR)) if (/^006[a-z]_.*\.sql$/.test(f) && !parts.some(([n]) => n === f)) fs.unlinkSync(PARTS_DIR + f)
  for (const [file, text] of parts) fs.writeFileSync(PARTS_DIR + file, text)
  console.log(`wrote ${parts.length} parts to ${PARTS_DIR}:\n  ` + parts.map(([f, t]) => `${f} (${t.split('\n').length} lines)`).join('\n  '))
}
