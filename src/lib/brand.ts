/**
 * Who the platform is: its name, its publisher and its author, with their
 * schema.org forms. No imports, so build scripts and tests can use it too.
 *
 * - SITE_NAME is the project (schema.org WebSite).
 * - PUBLISHER is the organisation behind it, shown on the site.
 * - AUTHOR is the person who built it. Metadata only: <meta name="author">
 *   and schema.org Person. Never rendered in visible content
 *   (scripts/audit-site.ts fails the build if it is).
 * - Data sources (PSA, PNP…) are neither: they are credited per figure and
 *   in each Dataset's isBasedOn.
 */

/** The platform's name. One word, never with a "PH" suffix. */
export const SITE_NAME = 'CrimeWatch';

/** The organisation behind the platform, for attribution, links and structured data. */
export const PUBLISHER = {
  name: 'BetterGov.PH',
  url: 'https://bettergov.ph/',
  /** Who BetterGov.PH is and how it works. */
  aboutUrl: 'https://about.bettergov.ph/',
  /** How to take part. */
  volunteerUrl: 'https://about.bettergov.ph/volunteer/',
  /** Official social media profiles, linked from the footer. */
  social: [
    { network: 'Facebook', url: 'https://www.facebook.com/bettergovph' },
    { network: 'Instagram', url: 'https://www.instagram.com/bettergovph' },
    { network: 'LinkedIn', url: 'https://www.linkedin.com/company/bettergovph/' },
  ],
} as const;

/** The project's public source repository (issues, code). PUBLIC_REPO_URL overrides it at build time. */
export const REPOSITORY_URL = 'https://github.com/ramonloganjr/crimewatch';

/** The platform's author, for metadata only. */
export const AUTHOR = { name: 'Ramon Logan Jr.' } as const;

/** schema.org Organization for JSON-LD `publisher` / `creator`. */
export const PUBLISHER_LD = {
  '@type': 'Organization',
  '@id': `${PUBLISHER.url}#organization`,
  name: PUBLISHER.name,
  url: PUBLISHER.url,
  sameAs: PUBLISHER.social.map(s => s.url),
} as const;

/**
 * schema.org Person for JSON-LD `author`. The `@id` is the same on every
 * page and in both languages, so search engines see one person, not many.
 */
export const authorLd = (site: URL | string | undefined) => ({
  '@type': 'Person' as const,
  '@id': new URL('/#author', site ?? 'https://example.invalid').toString(),
  name: AUTHOR.name,
});
