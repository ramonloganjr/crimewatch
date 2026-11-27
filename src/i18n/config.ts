/**
 * Language settings shared by the Astro config, pages, islands and the
 * i18n sync script. English is the default and is served unprefixed;
 * Filipino is served under /fil/.
 */
export const LOCALES = ['en', 'fil'] as const;
export type Lang = (typeof LOCALES)[number];
export const DEFAULT_LANG: Lang = 'en';

/** BCP 47 tags for `lang`, `hreflang` and Intl. */
export const LANG_TAG: Record<Lang, string> = { en: 'en-PH', fil: 'fil-PH' };
export const OG_LOCALE: Record<Lang, string> = { en: 'en_PH', fil: 'fil_PH' };
/** Each language's own name for itself, used by the language toggle. */
export const LANG_NAME: Record<Lang, string> = { en: 'English', fil: 'Filipino' };

/**
 * The Filipino edition is live: /fil/ pages are indexable and listed in the
 * sitemap with hreflang alternates. Set to false to take them out of search
 * again (they stay reachable through the language toggle).
 */
export const FIL_LAUNCHED = true;

/**
 * Translation statuses that are published (see src/i18n/REVIEW.md):
 * - "translated": a complete translation checked against the glossary,
 *   awaiting native-speaker review;
 * - "reviewed": approved by a native speaker.
 * "draft" (unfinished, or the English changed since) and "untranslated"
 * are never published: the English is shown instead.
 */
export const PUBLISHED_STATUSES = ['translated', 'reviewed'] as const;
