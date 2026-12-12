// Site-wide settings. Values come from .env (see .env.example).

export const HUB_EMAIL = 'hello@abujaglobalshapers.org';
export const HUB_PLACE = 'Abuja, FCT, Nigeria';

/** The live members' workspace. PUBLIC_WORKSPACE_URL overrides it, for example with a local dev server. */
const DEFAULT_WORKSPACE_URL = 'https://ags-shaper-workspace.vercel.app';
const workspace = (import.meta.env.PUBLIC_WORKSPACE_URL ?? '').trim().replace(/\/+$/, '') || DEFAULT_WORKSPACE_URL;

/** "Member sign in" (top bar, main navigation and footer): the workspace's sign-in page. */
export const SIGN_IN_URL = `${workspace}/login`;

/** "Join as a member", "How to apply", "Ask about the next intake" and other join links. */
export const APPLY_URL = `${workspace}/apply`;

/** Contact form on Get involved, with an optional topic (see TOPICS in get-involved.astro). */
export const contactUrl = (topic?: string) => (topic ? `/get-involved?topic=${topic}#contact` : '/get-involved#contact');

export const SOCIALS = {
  instagram: 'https://www.instagram.com/abujaglobalshapers',
  x: 'https://x.com/abjglobalshaper',
  linkedin: 'https://www.linkedin.com/company/global-shapers-abuja-hub',
};

/** A mailto: link to the hub, with an optional subject. */
export function mailto(subject?: string): string {
  return subject ? `mailto:${HUB_EMAIL}?subject=${encodeURIComponent(subject)}` : `mailto:${HUB_EMAIL}`;
}
