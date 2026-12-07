/**
 * The data behind the regional map, computed one way for every map on the
 * site (homepage and dashboard), from the same published bundle
 * (/data/v1/dashboard.json). Missing figures keep their status; they are
 * never coloured as a value.
 */
import type { Indicator, Observation, QaIssue, Region, Status } from './types';
import { classScale, gradientScale, isCrimeRate, type MapScale } from './map-scale';
import { quantileBreaks } from './stats';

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

/**
 * The columns of the dashboard's region × year heatmap: every published
 * year from the first to the latest with a regional figure. Years in
 * between stay as columns, so a gap in a survey shows as missing rather
 * than vanishing. Years with only a national figure are left out: they
 * add a grid of empty cells, and for some rates they sit before a change
 * in method that the national row would then invite comparing across.
 */
export function heatmapYears(observations: readonly Observation[], indicatorId: string): string[] {
  const years = regionalYears(observations, indicatorId);
  if (!years.length) return [];
  const first = years[0]!;
  const last = years.at(-1)!;
  return [...new Set(observations.filter(o => o.i === indicatorId && !o.b && o.p >= first && o.p <= last).map(o => o.p))].sort();
}

/**
 * The region × year heatmap's navy classes: quantile breaks pooled over
 * the mapped regions in every year shown, so a colour means the same value
 * in every column. The legend's range also covers the national row. Given
 * `periods`, only those columns count, so figures in years the heatmap
 * leaves out cannot stretch its classes.
 */
export function heatmapClasses(
  observations: readonly Observation[],
  regions: readonly { psgc: string; mapped: boolean }[],
  indicatorId: string,
  periods?: readonly string[],
): { breaks: number[]; domain?: [number, number] } {
  const mapped = new Set(regions.filter(r => r.mapped).map(r => r.psgc));
  const inView = periods ? new Set(periods) : null;
  const rows = observations.filter(o => o.i === indicatorId && !o.b && hasValue(o) && (!inView || inView.has(o.p)));
  const pooled = rows.filter(o => o.g !== 'PH' && mapped.has(o.g)).map(o => o.v!);
  const shown = [...pooled, ...rows.filter(o => o.g === 'PH').map(o => o.v!)];
  return { breaks: quantileBreaks(pooled), ...(shown.length ? { domain: [Math.min(...shown), Math.max(...shown)] as [number, number] } : {}) };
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
