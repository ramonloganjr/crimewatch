/**
 * The data behind the regional map, computed one way for every map on the
 * site (homepage and dashboard), from the same published bundle
 * (/data/v1/dashboard.json). Missing figures keep their status; they are
 * never coloured as a value.
 */
import type { Indicator, Observation, QaIssue, Region, Status } from './types';
import { classScale, gradientScale, isCrimeRate, type MapScale } from './map-scale';

export interface MapBundle {
  generatedAt: string;
  indicators: Indicator[];
  regions: Omit<Region, 'aliases'>[];
  observations: Observation[];
  completeness: Record<string, Record<string, number>>;
  seriesBreaks: { id: string; indicators: string[]; year: number; note: string; source: string }[];
  issues: QaIssue[];
  datasets: { id: string; title: string; table: string; webUrl: string; sourceLine: string; sourceLastUpdated: string | null; retrievedAt?: string }[];
  places?: { s: string; n: string; t: string; r: string; pop: number | null }[];
}

export interface MapDatum {
  v: number | null;
  s: Status;
  flags?: string[];
}

export const hasValue = (o?: Observation) => !!o && (o.s === 'ok' || o.s === 'zero') && o.v !== null;

export const isBundle = (b: unknown): b is MapBundle => {
  const x = b as MapBundle | null;
  return !!x && Array.isArray(x.indicators) && Array.isArray(x.regions) && Array.isArray(x.observations) && Array.isArray(x.datasets);
};

/** Observations keyed `indicator|geo|period`. */
export function indexObservations(observations: readonly Observation[]): Map<string, Observation> {
  const m = new Map<string, Observation>();
  for (const o of observations) if (!o.b) m.set(`${o.i}|${o.g}|${o.p}`, o);
  return m;
}

/** Years in which at least one region has a published figure. */
export function regionalYears(observations: readonly Observation[], indicatorId: string): string[] {
  return [...new Set(observations.filter(o => o.i === indicatorId && o.g !== 'PH' && hasValue(o)).map(o => o.p))].sort();
}

/** One datum per region for the map, keeping the status of missing figures. */
export function mapDataFor(index: Map<string, Observation>, regions: readonly { psgc: string }[], indicatorId: string, year: string): Record<string, MapDatum | undefined> {
  const out: Record<string, MapDatum | undefined> = {};
  for (const r of regions) {
    const o = index.get(`${indicatorId}|${r.psgc}|${year}`);
    if (o) out[r.psgc] = { v: hasValue(o) ? o.v : null, s: o.s, ...(o.f ? { flags: o.f } : {}) };
  }
  return out;
}

/**
 * The colour scale for an indicator and year: crime rates run from zero
 * (light blue) to the highest mapped regional figure that year (deep red);
 * other indicators use navy classes pooled over every year.
 */
export function mapScaleFor(indicator: Indicator, observations: readonly Observation[], regions: readonly { psgc: string; mapped: boolean }[], year: string): MapScale {
  const mapped = new Set(regions.filter(r => r.mapped).map(r => r.psgc));
  const regional = observations.filter(o => o.i === indicator.id && mapped.has(o.g) && hasValue(o) && !o.b);
  return isCrimeRate(indicator) ? gradientScale(regional.filter(o => o.p === year).map(o => o.v!)) : classScale(regional.map(o => o.v!));
}
