/**
 * Build-time data access for Astro pages. Reads the bundle produced by
 * `npm run data:build`; never imported into client-side islands (they load
 * the static JSON API under /data/v1 instead, which the service worker caches).
 */
import siteJson from '../generated/site.json';
import placesJson from '../generated/places.json';
import type { Breakdown, DatasetMeta, Indicator, Observation, Place, QaIssue, Region } from './types';
import { breakdownKey, localizedData, t, type FilFields, type Lang } from '../i18n';
import type { CrossCheck, DahasFile, PdeaFile, PnpFile, SwsFile } from '../../scripts/lib/curated';

interface Source {
  id: string;
  name: string;
  acronym: string;
  type: string;
  url: string;
  offers: string;
  access: string;
  status: 'ingested' | 'planned' | 'reference' | 'evaluated';
  via?: string;
  reason?: string;
}

interface TaxonomyCategory {
  id: string;
  label: string;
  group: string;
  pnpGroup: string;
  legalBasis: string[];
  heinous?: boolean;
  note?: string;
  indicators: string[];
  /** Optional reviewed Filipino `label` and `note` (see src/i18n/REVIEW.md). */
  fil?: FilFields;
}

export interface TaxonomyGroup {
  id: string;
  label: string;
  description: string;
  /** Optional reviewed Filipino `label` and `description`. */
  fil?: FilFields;
}

interface SiteData {
  generatedAt: string;
  version: string;
  indicators: Indicator[];
  regions: Region[];
  breakdowns: Breakdown[];
  taxonomy: {
    groups: TaxonomyGroup[];
    categories: TaxonomyCategory[];
    heinousNote: string;
  };
  sources: { sources: Source[] };
  datasets: DatasetMeta[];
  seriesBreaks: { id: string; indicators: string[]; year: number; note: string; source: string }[];
  observations: Observation[];
  quality: {
    counts: Record<string, number>;
    issues: QaIssue[];
    completeness: Record<string, Record<string, number>>;
    skipped: { dataset: string; label: string; reason: string }[];
    reconciliations: { key: string; chosen: string; agree: boolean }[];
  };
  /** Provisional statements, surveys and independent monitoring (2025–2026). */
  curated: {
    pnp: PnpFile;
    sws: SwsFile;
    dahas: DahasFile;
    pdea: PdeaFile;
    crossChecks: CrossCheck[];
  };
}

export const site = siteJson as unknown as SiteData;
export const curated = site.curated;
export const places = placesJson as unknown as Place[];
import { REPOSITORY_URL } from './brand';
export { AUTHOR, PUBLISHER, PUBLISHER_LD, REPOSITORY_URL, SITE_NAME, authorLd } from './brand';

const byKey = new Map<string, Observation>();
for (const o of site.observations) byKey.set(`${o.i}|${o.b ?? ''}|${o.g}|${o.p}`, o);

export const indicator = (id: string): Indicator => {
  const i = site.indicators.find(x => x.id === id);
  if (!i) throw new Error(`Unknown indicator ${id}`);
  return i;
};

export const dataset = (id: string) => site.datasets.find(d => d.id === id);
export const source = (id: string) => site.sources.sources.find(s => s.id === id);

export function obs(i: string, g: string, p: string, b?: string): Observation | undefined {
  return byKey.get(`${i}|${b ?? ''}|${g}|${p}`);
}

export function series(i: string, g: string, b?: string): Observation[] {
  return site.observations
    .filter(o => o.i === i && o.g === g && (o.b ?? '') === (b ?? ''))
    .sort((a, c) => a.p.localeCompare(c.p));
}

/** Most recent observation with a value. */
export function latest(i: string, g: string, b?: string): Observation | undefined {
  return series(i, g, b)
    .filter(o => o.s === 'ok' || o.s === 'zero')
    .at(-1);
}

export function previous(o: Observation): Observation | undefined {
  return obs(o.i, o.g, String(Number(o.p) - 1), o.b);
}

/**
 * Year-on-year change, or null when it would mislead: a value is missing,
 * the later year starts a documented series break, or the base is zero.
 */
export function change(o: Observation | undefined): { pct: number | null; diff: number | null; suppressed?: 'series-break' } {
  if (!o || !(o.s === 'ok' || o.s === 'zero')) return { pct: null, diff: null };
  const prev = previous(o);
  if (!prev || !(prev.s === 'ok' || prev.s === 'zero')) return { pct: null, diff: null };
  if (o.f?.includes('series-break')) return { pct: null, diff: null, suppressed: 'series-break' };
  const diff = o.v! - prev.v!;
  return { pct: prev.v ? (diff / prev.v) * 100 : null, diff };
}

export function issuesFor(i: string, g: string, p: string): QaIssue[] {
  return site.quality.issues.filter(x => x.indicator === i && (x.geo === g || !x.geo) && x.period === p && x.severity !== 'info');
}

export const regionByPsgc = (code: string) => site.regions.find(r => r.psgc === code);
export const regionBySlug = (slug: string) => site.regions.find(r => r.slug === slug);
export const geoName = (g: string, lang: Lang = 'en') => (g === 'PH' ? t(lang, 'geo.philippines') : regionByPsgc(g)?.name ?? g);

export const breakdownsFor = (indicatorId: string) =>
  site.breakdowns.filter(b => b.indicator === indicatorId).sort((a, b) => a.order - b.order);

/** A breakdown's label (crime type, budget pillar…) in `lang`. */
export const breakdownLabel = (b: Breakdown, lang: Lang = 'en') => localizedData('breakdowns', breakdownKey(b), 'label', b.label, lang);

/** A documented change in method, explained in `lang`. */
export const breakNote = (b: { id: string; note: string }, lang: Lang = 'en') => localizedData('seriesBreaks', b.id, 'note', b.note, lang);

/** A data source's description fields in `lang`. */
export const sourceText = (s: { id: string } & Partial<Record<'offers' | 'access' | 'reason', string>>, field: 'offers' | 'access' | 'reason', lang: Lang = 'en') =>
  s[field] ? localizedData('sources', s.id, field, s[field]!, lang) : '';

export function seriesBreaksFor(i: string, b?: string) {
  return site.seriesBreaks.filter(br =>
    br.indicators.some(spec => {
      const [si, sb] = spec.split(':');
      return si === i && (sb === undefined || sb === b);
    })
  );
}

/** Citation line for one or more datasets. */
export function citation(datasetIds: string[]): { text: string; links: { label: string; href: string }[] } {
  const ds = datasetIds.map(dataset).filter((d): d is DatasetMeta => !!d);
  return {
    text: ds.map(d => `${d.sourceLine} — ${d.table}`).join('; '),
    links: ds.map(d => ({ label: d.table, href: d.webUrl })),
  };
}

export const placeBySlug = (slug: string) => places.find(p => p.slug === slug);
export const placesInRegion = (psgc: string) => places.filter(p => p.region === psgc);

export const latestYear = (i: string, g = 'PH') => latest(i, g)?.p;

/** Public source repository; PUBLIC_REPO_URL overrides the default at build time. */
export const REPO_URL: string = ((import.meta.env.PUBLIC_REPO_URL as string | undefined) || REPOSITORY_URL).replace(/\/+$/, '');
