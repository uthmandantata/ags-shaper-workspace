// The hub's members and committee roles for the 2026-2027 hub year.
// Copied from abuja-global-shapers/design/members.md (the hub's public "Our shapers" page).
// Names and roles only: never add contact details or bios here.

/** The 19 committees, in the hub's own order. */
export const COMMITTEES = [
  'Curatorship',
  'Impact Office',
  'Secretariat',
  'Communications',
  'Finance',
  'Public Engagements & Events',
  'Legal',
  'Grants & Partnerships',
  'Shaping Health',
  'Abuja Dialogue Series',
  'Technology & Website',
  'Elections',
  'Recruitment',
  'Shaping Politics',
  'Employability and Entrepreneurship Program (EEP)',
  'Shape-Up Mentoring',
  'Meet the Leader',
  'Alumni Engagement',
  'Climate and Environment',
] as const;

export type Committee = (typeof COMMITTEES)[number];

/** The People page groups. Every committee belongs to exactly one. */
export const GROUPS: { name: string; committees: Committee[] }[] = [
  { name: 'Curatorship', committees: ['Curatorship'] },
  {
    name: 'Operations',
    committees: [
      'Secretariat',
      'Finance',
      'Communications',
      'Impact Office',
      'Grants & Partnerships',
      'Legal',
      'Technology & Website',
      'Recruitment',
      'Elections',
      'Alumni Engagement',
    ],
  },
  {
    name: 'Programmes',
    committees: [
      'Public Engagements & Events',
      'Abuja Dialogue Series',
      'Meet the Leader',
      'Shaping Health',
      'Shaping Politics',
      'Climate and Environment',
      'Employability and Entrepreneurship Program (EEP)',
      'Shape-Up Mentoring',
    ],
  },
];

{
  const grouped = GROUPS.flatMap((g) => g.committees);
  const missing = COMMITTEES.filter((c) => grouped.filter((x) => x === c).length !== 1);
  if (missing.length || grouped.length !== COMMITTEES.length) {
    throw new Error(`members.ts: each committee must be in exactly one group. Check: ${missing.join(', ')}`);
  }
}

export const groupOf = (c: Committee) => GROUPS.find((g) => g.committees.includes(c))!.name;
export type Level = 'lead' | 'chair' | 'co-lead' | 'member';

export interface Membership {
  committee: Committee;
  name: string;
  level: Level;
  /** A special title that replaces the usual "Lead, Finance" style label, e.g. "Hub Secretary". */
  title?: string;
}

// Committee | Name | Role (special title)
const ROWS = `
Curatorship | Solape Sonuga | lead (Curator)
Curatorship | Pauline Aimi Okoeguale | co-lead (Vice Curator)
Impact Office | Saraya Yaduma | member (Impact Officer)
Impact Office | Nelson Akpofe | lead
Impact Office | Funmilayo Babatunde | co-lead
Impact Office | Titilayo Olaniyan | co-lead
Secretariat | Ali Lawan | lead (Hub Secretary)
Secretariat | Glory Eze | co-lead
Secretariat | Esther O. Akpovi | co-lead
Communications | Maxwell Osarenkhoe | lead
Communications | Amaka Ekeng | co-lead
Communications | Olamide Fatosin | member
Communications | Kunle Adebajo | member
Communications | Smart Solomon | member
Communications | Samuel Ojo | member
Communications | Precious Agala | member
Finance | Emmanuel Daniel | lead
Finance | Precious Hammawa | co-lead
Public Engagements & Events | Maryam Gidado | lead
Public Engagements & Events | Precious Agala | co-lead
Public Engagements & Events | Andikan Umoh | co-lead
Legal | Andikan Umoh | lead
Legal | Precious Agala | co-lead
Legal | Pauline Olorunyomi | co-lead
Grants & Partnerships | Funmilayo Babatunde | lead
Grants & Partnerships | Eniitan Tejuoso | co-lead
Grants & Partnerships | Daniella Okereke | co-lead
Shaping Health | Eniitan Tejuoso | lead
Shaping Health | Luke Alade | member (Development & Wellness Lead)
Shaping Health | Somto Chloe Keluo-Udeke | co-lead
Shaping Health | Peace Ifeoluwa Egbetusi | member (Development & Wellness Co-Lead)
Abuja Dialogue Series | Hassanah Maina | lead
Abuja Dialogue Series | Onyinye Okoli | co-lead
Abuja Dialogue Series | Soraya Koshoni | co-lead
Technology & Website | Uthman Dantata | lead
Technology & Website | Ndidiamaka Ukeje | co-lead
Elections | Luke Alade | chair
Recruitment | Onyinye Okoli | chair
Shaping Politics | Pauline Olorunyomi | lead
Shaping Politics | Titilayo Olaniyan | co-lead
Shaping Politics | Rabiu Aliyu | co-lead
Employability and Entrepreneurship Program (EEP) | Onyinye Okoli | lead
Employability and Entrepreneurship Program (EEP) | Precious Hammawa | co-lead
Shape-Up Mentoring | Maryam Gidado | lead
Meet the Leader | Soraya Koshoni | lead
Meet the Leader | Rabiu Aliyu | co-lead
Meet the Leader | Ifeanyi Chukwudi | co-lead
Alumni Engagement | Gift Agboro | lead
Climate and Environment | Ifechi Anikwe | lead
Climate and Environment | Ali Lawan | co-lead
`;

export const memberships: Membership[] = ROWS.trim()
  .split('\n')
  .map((line) => {
    const [committee, name, role] = line.split('|').map((s) => s.trim());
    const m = /^(lead|chair|co-lead|member)(?:\s*\((.+)\))?$/.exec(role);
    if (!m) throw new Error(`members.ts: can't read role "${role}" for ${name}`);
    if (!(COMMITTEES as readonly string[]).includes(committee)) throw new Error(`members.ts: unknown committee "${committee}"`);
    return { committee: committee as Committee, name, level: m[1] as Level, title: m[2] };
  });

const LEVEL_RANK: Record<Level, number> = { lead: 0, chair: 1, 'co-lead': 2, member: 3 };
const LEVEL_LABEL: Record<Level, string> = { lead: 'Lead', chair: 'Chair', 'co-lead': 'Co-Lead', member: 'Member' };

/** Higher roles first; between equal roles, the committee that comes first in the hub's order. */
export function compareMemberships(a: Membership, b: Membership): number {
  return LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || COMMITTEES.indexOf(a.committee) - COMMITTEES.indexOf(b.committee);
}

/** "Hub Secretary", "Lead, Finance", or just "Communications" for a member without a title. */
export function roleLabel(m: Membership): string {
  if (m.title) return m.title;
  return m.level === 'member' ? m.committee : `${LEVEL_LABEL[m.level]}, ${m.committee}`;
}

/** Leads and chairs (or a special title on one of those roles) come before everyone else on the People page. */
export const isLeadRole = (m: Membership) => m.level === 'lead' || m.level === 'chair';

/** "A", "A and B", "A, B and C". */
export function listJoin(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** First and last initials: "Esther O. Akpovi" gives "EA". */
export function initials(name: string): string {
  const parts = name.split(/\s+/).filter((p) => /^[A-Za-z]/.test(p) && !/^[A-Z]\.$/.test(p));
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}
