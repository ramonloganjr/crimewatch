/**
 * PSA census population table -> places directory, regional population
 * observations, and the population base used for per-100,000 rates.
 */
import { cells, type PxFile } from '../lib/px.ts';
import type { Observation, Place, PlaceType } from '../../src/lib/types.ts';
import { cleanLabel, slugify } from './common.ts';

/** Census reference dates (PSA). */
export const CENSUS_DATES: Record<string, string> = {
  '2010': '2010-05-01',
  '2015': '2015-08-01',
  '2020': '2020-05-01',
  '2024': '2024-07-01',
};

const NIR = '1800000000';
const REGION_VI = '0600000000';
const REGION_VII = '0700000000';

/**
 * Provinces and HUCs moved into the Negros Island Region by Republic Act
 * No. 12000 (2024), with the region they belonged to before. Crime data up
 * to 2024 still reports them under these former regions.
 */
export const NIR_TRANSFERS: Record<string, string> = {
  'Negros Occidental': REGION_VI,
  'City of Bacolod': REGION_VI,
  'Negros Oriental': REGION_VII,
  Siquijor: REGION_VII,
};

export interface CensusResult {
  places: Place[];
  /** Region and national population as published (2024 regional structure). */
  observations: Observation[];
  /**
   * Census population re-aggregated to the 17-region structure used by PNP
   * statistics through 2024, keyed by geo then census year.
   */
  pnpStructure: Record<string, Record<string, number>>;
  checks: { geo: string; year: string; published: number; reaggregated: number }[];
}

function placeType(level: number, name: string, regionCode: string): PlaceType {
  // Also matches "Science City of Muñoz" and "Island Garden City of Samal".
  const isCity = /\bCity of\b/i.test(name) || /\bCity$/i.test(name);
  if (level === 4) {
    if (/special geographic area/i.test(name)) return 'special-geographic-area';
    if (regionCode === '1300000000') return isCity ? 'huc' : 'municipality';
    return isCity ? 'huc' : 'province';
  }
  return isCity ? 'city' : 'municipality';
}

/** "City of Caloocan" -> "Caloocan City" for readable slugs. */
function slugBase(name: string): string {
  const m = /^City of (.+)$/i.exec(name);
  return slugify(m ? `${m[1]} City` : name);
}

export function transformCensus(px: PxFile, geo: (l: string) => string | null): CensusResult {
  const geoVar = 'Geographic Location';
  const paramVar = 'Parameter';
  const labels = px.values[geoVar]!;
  const params = px.values[paramVar]!;
  const yearOf = (param: string) => /Total Population \(\d{2} \w+ (\d{4})\)/.exec(param)?.[1];

  // Footnotes like "6/ - Re-established into a region ..."
  const footnotes = new Map<string, string>();
  for (const line of px.notes.split('\n')) {
    const m = /^(\d+)\/\s*-\s*(.+)$/.exec(line.trim());
    if (m) footnotes.set(m[1]!, m[2]!.trim());
  }

  const values = new Map<string, Record<string, number | null>>();
  const growth = new Map<string, number | null>();
  for (const { labels: l, value } of cells(px)) {
    const year = yearOf(l[paramVar]!);
    const row = values.get(l[geoVar]!) ?? {};
    if (year) row[year] = typeof value === 'number' ? Math.round(value) : null;
    else if (/2020 - 2024/.test(l[paramVar]!)) growth.set(l[geoVar]!, typeof value === 'number' ? value : null);
    values.set(l[geoVar]!, row);
  }
  void params;

  const places: Place[] = [];
  const observations: Observation[] = [];
  const used = new Set<string>();
  let region = '';
  let parentSlug: string | undefined;
  let parentName = '';

  for (const raw of labels) {
    const level = /^\.*/.exec(raw)![0].length;
    const marks = [...raw.matchAll(/(\d+)\//g)].map(m => m[1]!);
    const excludesHuc = /\*\s*$/.test(raw);
    const name = cleanLabel(raw).replace(/\s*\(Not a Province\)$/i, '');
    const pop = values.get(raw)!;

    if (level === 0) {
      for (const [y, v] of Object.entries(pop))
        observations.push({ i: 'population', g: 'PH', p: y, v, s: v === null ? 'not_available' : 'ok', d: 'census-population' });
      continue;
    }
    if (level === 2) {
      const code = geo(raw);
      if (!code) throw new Error(`census: unknown region "${raw}"`);
      region = code;
      for (const [y, v] of Object.entries(pop))
        observations.push({ i: 'population', g: code, p: y, v, s: v === null ? 'not_available' : 'ok', d: 'census-population' });
      continue;
    }

    // PSA lists the component City of Isabela beside provinces, marked
    // "(Not a Province)"; it is a city, not a highly urbanized city.
    const type = /\(Not a Province\)/i.test(raw) ? 'city' : placeType(level, name, region);
    let slug = level === 4 ? slugBase(name) : `${slugBase(name)}-${slugify(parentName)}`;
    if (used.has(slug)) slug = `${slug}-${region.slice(0, 2)}`;
    if (used.has(slug)) throw new Error(`census: duplicate slug ${slug}`);
    used.add(slug);

    const notes = marks.map(m => footnotes.get(m)).filter((x): x is string => !!x);
    if (excludesHuc) notes.push('Population excludes highly urbanized cities, which are counted separately.');
    if (/\(Not a Province\)/i.test(cleanLabel(raw))) notes.push('Listed separately by PSA; not a province.');

    places.push({
      slug,
      name,
      type,
      region,
      ...(level === 6 && parentSlug ? { parent: parentSlug } : {}),
      pop: { ...pop, growth20_24: growth.get(raw) ?? null },
      ...(notes.length ? { notes } : {}),
    });

    if (level === 4) {
      parentSlug = slug;
      parentName = name;
    }
  }

  // Re-aggregate to the pre-2024 (17-region) structure for crime-rate bases.
  const pnpStructure: Record<string, Record<string, number>> = {};
  const checks: CensusResult['checks'] = [];
  for (const o of observations) {
    if (o.g === NIR || o.v === null) continue;
    (pnpStructure[o.g] ??= {})[o.p] = o.v;
  }
  for (const place of places) {
    const target = NIR_TRANSFERS[place.name];
    // Only the transferred provinces and HUC themselves — a municipality can share a province's name (e.g. Siquijor).
    if (!target || place.region !== NIR || (place.type !== 'province' && place.type !== 'huc')) continue;
    for (const y of Object.keys(CENSUS_DATES)) {
      const v = place.pop[y];
      if (typeof v === 'number' && pnpStructure[target]?.[y] !== undefined) pnpStructure[target]![y]! += v;
    }
  }
  // NIR's own published total must equal the sum of what was moved.
  for (const y of Object.keys(CENSUS_DATES)) {
    const nir = observations.find(o => o.g === NIR && o.p === y)?.v ?? null;
    const moved = places
      .filter(p => p.region === NIR && NIR_TRANSFERS[p.name] && (p.type === 'province' || p.type === 'huc'))
      .reduce((a, p) => a + (typeof p.pop[y] === 'number' ? (p.pop[y] as number) : 0), 0);
    if (nir !== null) checks.push({ geo: NIR, year: y, published: nir, reaggregated: moved });
  }

  return { places, observations, pnpStructure, checks };
}

/** Days between two ISO dates. */
function days(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 86_400_000;
}

/**
 * Mid-year (1 July) population by geometric interpolation between the two
 * censuses that bracket the year. Exact for 2024, whose census reference
 * date is 1 July. Returns null outside the census range.
 */
export function midYearPopulation(
  series: Record<string, number>,
  year: number
): { value: number; estimated: boolean } | null {
  const target = `${year}-07-01`;
  const points = Object.keys(CENSUS_DATES)
    .filter(y => typeof series[y] === 'number')
    .map(y => ({ date: CENSUS_DATES[y]!, value: series[y]! }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const exact = points.find(p => p.date === target);
  if (exact) return { value: exact.value, estimated: false };
  for (let k = 0; k < points.length - 1; k++) {
    const a = points[k]!;
    const b = points[k + 1]!;
    if (target > a.date && target < b.date) {
      const t = days(a.date, target) / days(a.date, b.date);
      return { value: Math.round(a.value * Math.pow(b.value / a.value, t)), estimated: true };
    }
  }
  return null;
}
