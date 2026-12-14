// Content shown on the site, taken from the approved designs (design/ for content, design-v2/ for the look).
// When a project, person or event gets its own page, add `href` to it here.

import type { ImageMetadata } from 'astro';
import eachOneReadOne from '../assets/each-one-read-one.jpg';
import solape from '../assets/solape-sonuga.jpg';
import saraya from '../assets/saraya-yaduma.jpg';
import ifechi from '../assets/ifechi-anikwe.jpg';
import nelson from '../assets/nelson-akpofe.jpg';
import uthman from '../assets/uthman-dantata.jpg';
import titilayo from '../assets/titilayo-olaniyan.jpg';
import { COMMITTEES, memberships, compareMemberships, roleLabel, slugify, isLeadRole, type Committee } from './members';

export type FocusArea = 'Education' | 'Civic' | 'Health' | 'Climate' | 'Safety' | 'Skills';
export const FOCUS_AREAS: FocusArea[] = ['Education', 'Civic', 'Health', 'Climate', 'Safety', 'Skills'];

export interface Project {
  slug: string;
  title: string;
  area: FocusArea;
  status: 'active' | 'completed';
  summary: string;
  /** Shown on Home under "Featured projects", in this order. */
  featured?: number;
  /** The shorter line used on the Home card, when it differs from `summary`. */
  homeSummary?: string;
  image?: ImageMetadata;
  imageAlt?: string;
  /** Label of the empty photo box until a real photo arrives. */
  slotLabel?: string;
  href?: string;
}

/** Hub facts from design-v2/README.md. */
export const PROJECT_TOTAL = 27; // the Projects page count from the old design
export const PORTFOLIO_LABEL = '50+';
export const LIVES_LABEL = '10k+';

export const projects: Project[] = [
  {
    slug: 'each-one-read-one',
    title: 'Each One, Read One',
    area: 'Education',
    status: 'active',
    summary: 'Structured reading sessions at Apo-Dutse Primary LEA School.',
    homeSummary: 'Structured reading sessions that lift primary school literacy.',
    featured: 2,
    image: eachOneReadOne,
    imageAlt: 'Each One, Read One',
    href: '/projects/each-one-read-one',
  },
  {
    slug: 'recycle-for-education',
    title: 'Recycle for Education',
    area: 'Climate',
    status: 'active',
    summary: 'Plastic waste turned into scholarships for out-of-school children.',
    homeSummary: 'Plastic waste turned into scholarships for out-of-school children in IDP communities.',
    featured: 1,
  },
  { slug: 'project-safe-spaces', title: 'Project Safe Spaces', area: 'Safety', status: 'completed', summary: '1,176 students sensitised and 51 teachers trained.' },
  {
    slug: 'shaping-politics',
    title: 'Shaping Politics Project',
    area: 'Civic',
    status: 'active',
    summary: 'Civic education series and Independence Day video.',
    homeSummary: 'Digital civic education for young people in the FCT.',
    featured: 3,
  },
  {
    slug: 'abuja-pink-project',
    title: 'Abuja Pink Project',
    area: 'Health',
    status: 'active',
    summary: 'Breast cancer awareness outreach for market women.',
    featured: 4,
    slotLabel: 'Outreach photo',
  },
  { slug: 'shaping-health-blood-drive', title: 'Shaping Health: Blood Drive', area: 'Health', status: 'completed', summary: 'A drive at the National Hospital, Abuja on 20 October 2025.' },
  { slug: 'future-professionals', title: 'Future Professionals Initiative', area: 'Skills', status: 'completed', summary: 'A training day and four weeks of virtual support for graduates.' },
];

export const featuredProjects = projects.filter((p) => p.featured).sort((a, b) => a.featured! - b.featured!);
export const projectStatus = (p: Project) => (p.status === 'active' ? 'Active' : 'Completed');
export const projectLabel = (p: Project) => `${p.area}, ${p.status}`;
/** A project's own page, or its card on the Projects page. */
export const projectHref = (p: Project) => p.href ?? `/projects#${p.slug}`;
export const projectBySlug = (slug: string) => {
  const p = projects.find((x) => x.slug === slug);
  if (!p) throw new Error(`No project with slug "${slug}"`);
  return p;
};

export interface Person {
  slug: string;
  name: string;
  /** Their top role, e.g. "Hub Secretary" or "Lead, Finance". */
  role: string;
  /** Committees behind their other roles ("Also serves on ..."). */
  also: Committee[];
  /** Every committee they belong to, for the People page filter. */
  committees: Committee[];
  photo?: ImageMetadata;
  href?: string;
}

const PHOTOS: Record<string, ImageMetadata> = {
  'solape-sonuga': solape,
  'saraya-yaduma': saraya,
  'ifechi-anikwe': ifechi,
  'nelson-akpofe': nelson,
  'uthman-dantata': uthman,
  'titilayo-olaniyan': titilayo,
};
const PAGES: Record<string, string> = { 'solape-sonuga': '/people/solape-sonuga' };

/**
 * Everyone, one entry each, in the order of the People design: the Curatorship first, then leads and chairs,
 * then everyone else, by first name within each block.
 */
export const people: Person[] = [...new Set(memberships.map((m) => m.name))]
  .map((name) => {
    const roles = memberships.filter((m) => m.name === name).sort(compareMemberships);
    const top = roles.find((m) => m.committee === 'Curatorship') ?? roles[0];
    const tier = top.committee === 'Curatorship' ? 0 : isLeadRole(top) ? 1 : 2;
    return { name, top, rest: roles.filter((m) => m !== top), tier };
  })
  .sort((a, b) => a.tier - b.tier || (a.tier === 0 ? compareMemberships(a.top, b.top) : 0) || a.name.localeCompare(b.name))
  .map(({ name, top, rest }) => {
    const slug = slugify(name);
    const also = [...new Set(rest.map((m) => m.committee))]
      .filter((c) => c !== top.committee)
      .sort((a, b) => COMMITTEES.indexOf(a) - COMMITTEES.indexOf(b));
    return {
      slug,
      name,
      role: roleLabel(top),
      also,
      committees: [top.committee, ...also],
      photo: PHOTOS[slug],
      href: PAGES[slug],
    };
  });

export const MEMBER_TOTAL = people.length;
export { COMMITTEES };

export const personBySlug = (slug: string) => {
  const p = people.find((x) => x.slug === slug);
  if (!p) throw new Error(`No member with slug "${slug}"`);
  return p;
};

export interface HubEvent {
  title: string;
  day: number;
  month: string; // short month, as shown on the date chip
  year: number;
  longDate: string;
  place: string;
}

export const pastEvents: HubEvent[] = [
  { title: 'Abuja Dialogue Series: WIPO', day: 20, month: 'Aug', year: 2026, longDate: '20 August 2026', place: 'UN House, Abuja' },
  { title: 'Shapers Connect', day: 28, month: 'Jun', year: 2026, longDate: '28 June 2026', place: 'Abuja' },
  { title: 'AGS Handover', day: 27, month: 'Jun', year: 2026, longDate: '27 June 2026', place: 'Abuja' },
  { title: 'Annual Retreat', day: 6, month: 'Dec', year: 2025, longDate: '6 December 2025', place: 'Abuja' },
];

export const history = [
  { year: '2018', text: 'Education For All reaches its third edition, bridging the education gap in public and private schools.' },
  { year: '2020', text: "Abuja is one of five hubs to win the World Economic Forum's Climate Reality Grant, funding the Abuja Tree Planting Project." },
  { year: '2025', text: 'Recycle for Education is named one of twelve winners of the Global Shapers Innovation Prize.' },
  { year: '2026', text: 'Solape Sonuga becomes Curator of the Abuja Hub for 2026 to 2027.' },
];

export const MISSION = 'To channel the energy, creativity and voice of young leaders in Abuja into concrete civic action.';
