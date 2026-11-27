/**
 * Translation catalogue for Astro pages (server side).
 *
 *   const { t, html, path, pick, data } = getI18n(Astro.currentLocale);
 *
 * en.json holds every user-facing interface string. fil.json mirrors it:
 * each entry carries the English it translates, the Filipino text and a
 * status. Filipino is shown when its status is published ("translated" or
 * "reviewed", see config.ts) and its English has not changed since;
 * anything else falls back to English, so a stale translation is never
 * shown. Text that lives in the data registry (indicators, classification,
 * crime types, sources, survey labels) is translated in the *.fil.json
 * files beside this one, keyed by id and field.
 *
 * React islands must not import this module: it carries the whole
 * catalogue. They use ./client.ts, a generated subset of the same strings.
 * See src/i18n/REVIEW.md for the workflow.
 */
import en from './en.json';
import filFile from './fil.json';
import indicatorsFil from './indicators.fil.json';
import dataFil from './data.fil.json';
import { LANG_TAG, type Lang } from './config';
import { escapeVars, interpolate, isPublishable, localizePath, localizedField, SHOW_DRAFTS, type FilEntry, type RegistryFil, type ReviewStatus, type Vars } from './core';

export { DEFAULT_LANG, LANG_NAME, LANG_TAG, LOCALES, OG_LOCALE, FIL_LAUNCHED, PUBLISHED_STATUSES, type Lang } from './config';
export {
  SHOW_DRAFTS,
  breakdownKey,
  escapeHtml,
  interpolate,
  isLang,
  isPublishable,
  localizePath,
  localizedField,
  splitLang,
  toLang,
  type FilEntry,
  type RegistryFil,
  type ReviewStatus,
  type Vars,
} from './core';

export type Key = keyof typeof en;

const EN = en as Record<Key, string>;
const FIL = (filFile as unknown as { strings: Record<string, FilEntry> }).strings;
/** Filipino indicator text, keyed by indicator id then field (label, short, description, caveat). */
const INDICATORS_FIL = (indicatorsFil as unknown as { indicators: RegistryFil }).indicators;

/** Namespaces of translated registry and curated-data text (see data.fil.json). */
export type DataNamespace = 'breakdowns' | 'sources' | 'seriesBreaks' | 'regions' | 'taxonomy' | 'curated';
const DATA_FIL = dataFil as unknown as Record<DataNamespace, RegistryFil>;

/** True when `key` will render in `lang` rather than fall back to English. */
export function isTranslated(lang: Lang, key: Key, showDrafts = SHOW_DRAFTS): boolean {
  return lang === 'en' || isPublishable(FIL[key], EN[key], showDrafts);
}

export function t(lang: Lang, key: Key, vars?: Vars): string {
  const english = EN[key] ?? key;
  const entry = lang === 'fil' ? FIL[key] : undefined;
  return interpolate(isPublishable(entry, english) ? entry.fil : english, vars);
}

/** For strings that contain markup (links, emphasis): variables are escaped, the string's own markup is kept. */
export function tHtml(lang: Lang, key: Key, vars: Vars = {}): string {
  return t(lang, key, escapeVars(vars));
}

/** Share of interface strings that render in Filipino (0–1). */
export function filCoverage(showDrafts = SHOW_DRAFTS): number {
  const keys = Object.keys(EN) as Key[];
  return keys.filter(k => isTranslated('fil', k, showDrafts)).length / keys.length;
}

/** Statuses of the Filipino text that is actually shown, across every catalogue. */
export function publishedStatuses(): Set<ReviewStatus> {
  const out = new Set<ReviewStatus>();
  const visit = (e: FilEntry | undefined, english: string | undefined) => {
    if (english !== undefined && isPublishable(e, english)) out.add(e!.status);
  };
  for (const k of Object.keys(EN) as Key[]) visit(FIL[k], EN[k]);
  for (const table of [INDICATORS_FIL, ...Object.values(DATA_FIL)])
    for (const fields of Object.values(table)) for (const e of Object.values(fields)) visit(e, e.en);
  return out;
}

/** An indicator's label, short label, description or caveat in `lang`. */
export function localized<T extends { id: string }, F extends keyof T & string>(entry: T, field: F, lang: Lang, showDrafts = SHOW_DRAFTS): T[F] {
  const english = entry[field];
  if (typeof english !== 'string') return english;
  return localizedField(INDICATORS_FIL, entry.id, field, english, lang, showDrafts) as T[F];
}

/** Registry or curated-data text in `lang` (crime types, sources, survey labels…), falling back to `english`. */
export function localizedData(ns: DataNamespace, id: string, field: string, english: string, lang: Lang): string {
  return localizedField(DATA_FIL[ns] ?? {}, id, field, english, lang);
}

/** Unused: registry translations live in src/i18n/*.fil.json. Kept only so existing optional `fil?` type fields compile. */
export interface FilFields {
  status: ReviewStatus;
  [field: string]: unknown;
}

// ——— Bundle for pages ———

export function getI18n(locale: unknown) {
  const lang: Lang = locale === 'fil' ? 'fil' : 'en';
  return {
    lang,
    tag: LANG_TAG[lang],
    t: (key: Key, vars?: Vars) => t(lang, key, vars),
    html: (key: Key, vars?: Vars) => tHtml(lang, key, vars),
    path: (href: string) => localizePath(href, lang),
    /** Indicator text (label, short, description, caveat) in this language. */
    pick: <T extends { id: string }, F extends keyof T & string>(entry: T, field: F) => localized(entry, field, lang),
    /** Registry or curated-data text in this language. */
    data: (ns: DataNamespace, id: string, field: string, english: string) => localizedData(ns, id, field, english, lang),
  };
}

export type I18n = ReturnType<typeof getI18n>;
