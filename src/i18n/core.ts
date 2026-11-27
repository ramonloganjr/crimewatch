/**
 * Language-neutral i18n helpers shared by the server catalogue (./index.ts)
 * and the compact client catalogue (./client.ts). Nothing here imports a
 * translation file, so it adds almost nothing to a client bundle.
 */
import { DEFAULT_LANG, LOCALES, PUBLISHED_STATUSES, type Lang } from './config';

export type Vars = Record<string, string | number>;
export type ReviewStatus = 'untranslated' | 'draft' | 'translated' | 'reviewed';

export interface FilEntry {
  /** The English text this entry translates. */
  en: string;
  /** Filipino text; empty until translated. */
  fil: string;
  status: ReviewStatus;
  /** Why the entry needs particular care (e.g. a statistical term). */
  note?: string;
}

/** Show unfinished drafts as well. Only for local review builds. */
export const SHOW_DRAFTS: boolean = import.meta.env?.PUBLIC_I18N_SHOW_DRAFTS === 'true';

/**
 * A Filipino entry is published when it has text, still translates the
 * current English (a translation goes stale the moment its English
 * changes), and has a published status — or is a draft in a preview build.
 */
export function isPublishable(entry: FilEntry | undefined, english: string, showDrafts = SHOW_DRAFTS): entry is FilEntry {
  if (!entry || !entry.fil.trim() || entry.en !== english) return false;
  return (PUBLISHED_STATUSES as readonly string[]).includes(entry.status) || (showDrafts && entry.status === 'draft');
}

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
export const toLang = (v: unknown): Lang => (isLang(v) ? v : DEFAULT_LANG);

export function interpolate(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Variables escaped, so only the catalogue's own markup is kept. */
export const escapeVars = (vars: Vars = {}): Vars =>
  Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, escapeHtml(String(v))]));

// ——— Paths ———

/** Split a pathname into its language and the language-neutral path. */
export function splitLang(pathname: string): { lang: Lang; path: string } {
  const m = /^\/fil(\/.*)?$/.exec(pathname);
  if (m) return { lang: 'fil', path: m[1] || '/' };
  return { lang: DEFAULT_LANG, path: pathname || '/' };
}

/**
 * The same page in another language. Only site pages are prefixed: anchors,
 * external URLs and files (anything with an extension, e.g. /data/v1/*.csv)
 * are returned unchanged.
 */
export function localizePath(href: string, lang: Lang): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const cut = href.search(/[?#]/);
  const pathname = cut === -1 ? href : href.slice(0, cut);
  const rest = cut === -1 ? '' : href.slice(cut);
  if (/\.[a-z0-9]+$/i.test(pathname)) return href;
  const bare = splitLang(pathname).path;
  if (lang === DEFAULT_LANG) return bare + rest;
  return (bare === '/' ? '/fil/' : `/fil${bare}`) + rest;
}

/** Id of a breakdown's translation in data.fil.json → breakdowns. */
export const breakdownKey = (b: { indicator: string; id: string }) => `${b.indicator}.${b.id}`;

/** Registry translations: entry id → field → FilEntry. */
export type RegistryFil = Record<string, Record<string, FilEntry>>;

/** One registry text field in `lang`, falling back to English. */
export function localizedField(table: RegistryFil, id: string, field: string, english: string, lang: Lang, showDrafts = SHOW_DRAFTS): string {
  if (lang === 'en') return english;
  const entry = table[id]?.[field];
  return isPublishable(entry, english, showDrafts) ? entry.fil : english;
}
