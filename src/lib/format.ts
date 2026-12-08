import type { Flag, Observation, PlaceType, Status, Unit } from './types';
import { t, type Key, type Lang } from '../i18n/client';

// Numbers keep the en-PH grouping (1,234.5) in every language: it is the
// convention of the official sources, and identical in Filipino.
const nf0 = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });

const STATUS_KEY = {
  ok: 'status.ok',
  zero: 'status.zero',
  not_applicable: 'status.not_applicable',
  not_available: 'status.not_available',
  not_yet_available: 'status.not_yet_available',
  not_disaggregated: 'status.not_disaggregated',
} as const satisfies Record<Status, Key>;

/** Short text shown in place of a number. Never "0" unless the source says zero. */
const STATUS_SHORT_KEY = {
  ok: null,
  zero: null,
  not_applicable: 'statusShort.not_applicable',
  not_available: 'statusShort.not_available',
  not_yet_available: 'statusShort.not_yet_available',
  not_disaggregated: 'statusShort.not_disaggregated',
} as const satisfies Record<Status, Key | null>;

const UNIT_KEY = {
  count: 'unit.count',
  percent: 'unit.percent',
  per100k: 'unit.per100k',
  'per100k-month': 'unit.per100k-month',
  persons: 'unit.persons',
} as const satisfies Record<Unit, Key>;

const FLAG_KEY = {
  preliminary: 'flag.preliminary',
  revised: 'flag.revised',
  'series-break': 'flag.series-break',
  'large-change': 'flag.large-change',
  derived: 'flag.derived',
  'population-estimated': 'flag.population-estimated',
  reclassified: 'flag.reclassified',
  'regional-structure-pre-2024': 'flag.regional-structure-pre-2024',
} as const satisfies Record<Flag, Key>;

const PLACE_TYPE_KEY = {
  region: 'placeType.region',
  province: 'placeType.province',
  huc: 'placeType.huc',
  city: 'placeType.city',
  municipality: 'placeType.municipality',
  'special-geographic-area': 'placeType.special-geographic-area',
} as const satisfies Record<PlaceType, Key>;

export const STATUSES = Object.keys(STATUS_KEY) as Status[];
export const FLAGS = Object.keys(FLAG_KEY) as Flag[];

export const statusLabel = (s: Status, lang: Lang = 'en') => t(lang, STATUS_KEY[s]);
export function statusShort(s: Status, lang: Lang = 'en'): string {
  if (s === 'ok') return '';
  if (s === 'zero') return '0';
  return t(lang, STATUS_SHORT_KEY[s]);
}
export const unitLabel = (u: Unit, lang: Lang = 'en') => t(lang, UNIT_KEY[u]);
export const flagLabel = (f: string, lang: Lang = 'en') => (f in FLAG_KEY ? t(lang, FLAG_KEY[f as Flag]) : f);
export const placeTypeLabel = (p: string, lang: Lang = 'en') => (p in PLACE_TYPE_KEY ? t(lang, PLACE_TYPE_KEY[p as PlaceType]) : p);
export const noData = (lang: Lang = 'en') => t(lang, 'value.noData');

/** English label maps, kept for code that lists the codes. */
export const STATUS_LABEL = Object.fromEntries(STATUSES.map(s => [s, statusLabel(s)])) as Record<Status, string>;
export const STATUS_SHORT = Object.fromEntries(STATUSES.map(s => [s, statusShort(s)])) as Record<Status, string>;
export const FLAG_LABEL: Record<string, string> = Object.fromEntries(FLAGS.map(f => [f, flagLabel(f)]));
export const UNIT_LABEL = Object.fromEntries((Object.keys(UNIT_KEY) as Unit[]).map(u => [u, unitLabel(u)])) as Record<Unit, string>;
export const PLACE_TYPE_LABEL: Record<string, string> = Object.fromEntries(Object.keys(PLACE_TYPE_KEY).map(p => [p, placeTypeLabel(p)]));

export function formatValue(v: number | null | undefined, unit: Unit, opts: { compact?: boolean } = {}): string {
  if (v === null || v === undefined) return '—';
  switch (unit) {
    case 'percent':
      return `${nf1.format(v)}%`;
    case 'per100k':
      return nf1.format(v);
    case 'per100k-month':
      return nf2.format(v);
    case 'persons':
    case 'count':
      if (opts.compact && Math.abs(v) >= 10_000) {
        return new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
      }
      return nf0.format(v);
  }
}

export function formatObs(o: Observation | undefined, unit: Unit, opts: { compact?: boolean } = {}, lang: Lang = 'en'): string {
  if (!o) return noData(lang);
  if (o.s === 'ok' || o.s === 'zero') return formatValue(o.v, unit, opts);
  return statusShort(o.s, lang);
}

export function formatChange(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '';
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±';
  return `${sign}${nf1.format(Math.abs(pct))}%`;
}

export function formatPointChange(d: number | null, lang: Lang = 'en'): string {
  if (d === null || !Number.isFinite(d)) return '';
  const sign = d > 0 ? '+' : d < 0 ? '−' : '±';
  return t(lang, 'change.points', { value: `${sign}${nf1.format(Math.abs(d))}` });
}

export function formatDate(iso: string | null | undefined, lang: Lang = 'en'): string {
  if (!iso) return t(lang, 'date.notStated');
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+08:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  // The date locale is itself a reviewed string, so Filipino month names
  // appear only once the Filipino edition is published.
  return d.toLocaleDateString(t(lang, 'locale.intl'), { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
}

const MANILA = 'Asia/Manila';
const at = (iso: string) => new Date(`${iso}T00:00:00+08:00`);
const isMonthStart = (iso: string) => iso.endsWith('-01');
const isMonthEnd = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate() === d;
};

/** "July 2026" / "Hulyo 2026" for a year-month such as "2026-07". */
export function formatMonth(yearMonth: string, lang: Lang = 'en'): string {
  return at(`${yearMonth}-01`).toLocaleDateString(t(lang, 'locale.intl'), { year: 'numeric', month: 'long', timeZone: MANILA });
}

/**
 * A reporting period in words, from its dates: "2025", "January 2026",
 * "January–February 2026", "6 April – 4 July 2026" (Filipino: "Enero–Pebrero
 * 2026", "Abril 6 – Hulyo 4, 2026"). Periods without dates keep `fallback`.
 * In English this reproduces the labels recorded in data/curated exactly
 * (tests/curated.test.ts checks it), so translation never changes a period.
 */
export function periodLabel(p: { start: string | null; end: string | null; label?: string }, lang: Lang = 'en', fallback = p.label ?? ''): string {
  const { start, end } = p;
  if (!start || !end) return fallback;
  const locale = t(lang, 'locale.intl');
  const month = (iso: string) => at(iso).toLocaleDateString(locale, { month: 'long', timeZone: MANILA });
  const [y1, y2] = [start.slice(0, 4), end.slice(0, 4)];
  if (isMonthStart(start) && isMonthEnd(end)) {
    if (start.slice(5, 7) === '01' && end.slice(5, 10) === '12-31' && y1 === y2) return y1;
    if (start.slice(0, 7) === end.slice(0, 7)) return `${month(start)} ${y1}`;
    if (y1 === y2) return `${month(start)}–${month(end)} ${y1}`;
  }
  const day = (iso: string) => String(Number(iso.slice(8, 10)));
  if (lang === 'fil') return y1 === y2 ? `${month(start)} ${day(start)} – ${month(end)} ${day(end)}, ${y2}` : `${formatDate(start, lang)} – ${formatDate(end, lang)}`;
  return y1 === y2 ? `${day(start)} ${month(start)} – ${day(end)} ${month(end)} ${y2}` : `${day(start)} ${month(start)} ${y1} – ${day(end)} ${month(end)} ${y2}`;
}

/** "a and b", "a, b and c" — with the language's own conjunction. */
export function listJoin(items: string[], lang: Lang = 'en'): string {
  return new Intl.ListFormat(t(lang, 'locale.intl'), { type: 'conjunction' }).format(items);
}
