// Site-wide settings. Values come from .env (see .env.example).

export const HUB_EMAIL = 'hello@abujaglobalshapers.org';
export const HUB_PLACE = 'Abuja, FCT, Nigeria';

const workspace = (import.meta.env.PUBLIC_WORKSPACE_URL ?? '').trim().replace(/\/+$/, '');

if (!workspace) {
  console.warn('[config] PUBLIC_WORKSPACE_URL is not set: join links fall back to the contact form and "Member sign in" is hidden.');
}

/** The members' workspace, for "Member sign in". Empty when not set: the link is then left out, never dead. */
export const SIGN_IN_URL = workspace;

/** "Join as a member", "How to apply", "Ask about the next intake" and other join links. */
export const APPLY_URL = workspace ? `${workspace}/apply` : '/get-involved#contact';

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
