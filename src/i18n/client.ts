/**
 * Translation helper for React islands and shared formatters.
 *
 *   const { t, path, pick } = getI18n(lang);   // `lang` passed as a prop
 *
 * Same behaviour as the server catalogue (./index.ts) for the strings it
 * holds, but reads client-messages.json: a generated subset with only the
 * interface strings islands use (see CLIENT_PREFIXES in ./client-keys.ts)
 * and only Filipino text that is published. That keeps translations of
 * long-form pages out of every visitor's JavaScript.
 * `npm run i18n:sync` regenerates the file; tests fail if it is stale.
 */
import messages from './client-messages.json';
import type en from './en.json';
import { LANG_TAG, type Lang } from './config';
import { escapeVars, interpolate, localizePath, type Vars } from './core';

export type Key = keyof typeof en;
export type { Lang } from './config';

interface ClientMessages {
  en: Record<string, string>;
  fil: Record<string, string>;
  /** Published Filipino indicator text: id → field → { en, fil }. */
  indicators: Record<string, Record<string, { en: string; fil: string }>>;
  /** Published Filipino method-change notes: id → { en, fil }. */
  seriesBreaks: Record<string, { en: string; fil: string }>;
}
const M = messages as unknown as ClientMessages;

export function t(lang: Lang, key: Key, vars?: Vars): string {
  const text = (lang === 'fil' ? M.fil[key] : undefined) ?? M.en[key] ?? key;
  return interpolate(text, vars);
}

/** Whether the client catalogue holds `key` (for keys built at run time). */
export const hasKey = (key: string): key is Key => key in M.en;

export function tHtml(lang: Lang, key: Key, vars: Vars = {}): string {
  return t(lang, key, escapeVars(vars));
}

/** An indicator's label, short label, description or caveat in `lang`; English when no current translation exists. */
export function localized<T extends { id: string }, F extends keyof T & string>(entry: T, field: F, lang: Lang): T[F] {
  const english = entry[field];
  if (lang === 'en' || typeof english !== 'string') return english;
  const e = M.indicators[entry.id]?.[field];
  return (e && e.en === english ? e.fil : english) as T[F];
}

/** A documented change in method, explained in `lang`; English when no current translation exists. */
export function breakNote(b: { id: string; note: string }, lang: Lang): string {
  if (lang === 'en') return b.note;
  const e = M.seriesBreaks[b.id];
  return e && e.en === b.note ? e.fil : b.note;
}

export function getI18n(locale: Lang | undefined) {
  const lang: Lang = locale === 'fil' ? 'fil' : 'en';
  return {
    lang,
    tag: LANG_TAG[lang],
    t: (key: Key, vars?: Vars) => t(lang, key, vars),
    html: (key: Key, vars?: Vars) => tHtml(lang, key, vars),
    path: (href: string) => localizePath(href, lang),
    pick: <T extends { id: string }, F extends keyof T & string>(entry: T, field: F) => localized(entry, field, lang),
    note: (b: { id: string; note: string }) => breakNote(b, lang),
  };
}
