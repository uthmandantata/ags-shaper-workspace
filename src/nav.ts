// Menu items from design/Sidebar.dc.html. Who sees which item is decided by canSeeNav() in src/lib/access.ts.

export type NavItem = {
  id: string
  label: string
  /** Label in the Shaper view, where it differs (design/Sidebar.dc.html) */
  shaperLabel?: string
  path: string
  /** SVG path data, drawn in a 24x24 viewBox with a stroke */
  icon: string
  /** Heading for the page, taken from the matching design screen */
  title: string
  /** The approved design screen for this page */
  design: string
}

export const navItems: NavItem[] = [
  {
    id: 'home',
    label: 'Home',
    path: '/',
    icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    title: 'Workspace home',
    design: 'Main.dc.html / MemberHome.dc.html',
  },
  {
    id: 'members',
    label: 'Members',
    path: '/members',
    icon: 'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 20v-1a4 4 0 0 0-3-3.9M16 4.1a3.5 3.5 0 0 1 0 6.8',
    title: 'The people of the hub',
    design: 'Members.dc.html',
  },
  {
    id: 'handover',
    label: 'Leadership & handover',
    path: '/handover',
    icon: 'M7 17l-4-4 4-4M3 13h13M17 3l4 4-4 4M21 7H8',
    title: 'Nothing gets lost at handover',
    design: 'Handover.dc.html',
  },
  {
    id: 'projects',
    label: 'Projects',
    shaperLabel: 'My projects',
    path: '/projects',
    icon: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z',
    title: 'Project board',
    design: 'Projects.dc.html',
  },
  {
    id: 'recruitment',
    label: 'Recruitment',
    path: '/recruitment',
    icon: 'M15 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6',
    title: '2027 intake',
    design: 'Recruitment.dc.html',
  },
  {
    id: 'events',
    label: 'Events',
    path: '/events',
    icon: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    title: 'Calendar and attendance',
    design: 'Events.dc.html',
  },
  {
    id: 'meetings',
    label: 'Meetings',
    path: '/meetings',
    icon: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3',
    title: 'Notes, decisions and actions',
    design: 'Meetings.dc.html',
  },
  {
    id: 'elections',
    label: 'Elections',
    path: '/elections',
    icon: 'M4 12h16v8H4zM8 12V4h8v8M10 8l1.5 1.5L14 6',
    title: 'Leadership election',
    design: 'Elections.dc.html',
  },
  {
    id: 'impact',
    label: 'Impact',
    path: '/impact',
    icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    title: 'What the hub has delivered',
    design: 'Impact.dc.html',
  },
  {
    id: 'knowledge',
    label: 'Knowledge base',
    path: '/knowledge',
    icon: 'M3 6h6l2 2h10v12H3z',
    title: 'Everything the hub knows',
    design: 'Knowledge.dc.html',
  },
  {
    id: 'website',
    label: 'Website resources',
    path: '/website',
    icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3',
    title: 'Newsletters and resources',
    design: 'Website.dc.html',
  },
  {
    id: 'partners',
    label: 'Partners',
    path: '/partners',
    icon: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    title: 'Partners and sponsors',
    design: 'Partners.dc.html',
  },
  {
    id: 'access',
    label: 'Roles & access',
    path: '/access',
    icon: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4',
    title: 'Who can see and do what',
    design: 'Access.dc.html',
  },
]
