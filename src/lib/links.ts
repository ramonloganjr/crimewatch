/**
 * Links that leave the site. They open in a new tab, so the reader keeps
 * their place here, and carry rel="noopener noreferrer": the other site gets
 * no handle on this page (window.opener) and no Referer, in keeping with the
 * privacy notice. Every such link also says, to screen readers, that it
 * opens a new tab (components/ui/ExternalHint.astro).
 * scripts/audit-site.ts fails the build on any target="_blank" without it.
 */
export const EXTERNAL_LINK = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** True for absolute http(s) URLs, i.e. links to another site. */
export const isExternal = (href: string) => /^https?:\/\//i.test(href);
