/**
 * The queries behind the REST API and the MCP tools. Pure functions over the
 * published data: they never estimate, fill or round a figure, keep every
 * missing value's status, and refuse comparisons across a documented change
 * in method (the same rules as the site, from src/lib/stats.ts).
 */
import { changeBetween, summarize, type Change } from '../../src/lib/stats.js';
import { DEFAULT_LIMIT } from './schemas.js';
import type { Dataset, Indicator, Observation, Place, QualityIssue, Region, Store } from './store.js';

export class NotFoundError extends Error {
  constructor(
    message: string,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'NotFoundError';
  }
}

const hasValue = (o?: Observation): o is Observation & { v: number } => !!o && (o.s === 'ok' || o.s === 'zero') && o.v !== null;
const NATIONAL = { code: 'PH', slug: 'philippines', name: 'Philippines', short: 'PH' };
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/* ------------------------------------------------------------ look-ups */

export function findIndicator(store: Store, id: string): Indicator {
  const ind = store.indicators.find(i => i.id === id);
  if (!ind) {
    const near = store.indicators.filter(i => i.id.includes(id.split('_')[0] ?? id)).slice(0, 5).map(i => i.id);
    throw new NotFoundError(`No indicator "${id}".`, near.length ? `Did you mean: ${near.join(', ')}? See /api/v1/indicators.` : 'See /api/v1/indicators for every id.');
  }
  return ind;
}

/** PH, a PSGC code, a slug, a short name (NCR, Region VII) or a full name. */
export function resolveGeo(store: Store, input: string): { code: string; name: string; slug: string; short: string } {
  const q = norm(input);
  if (['ph', 'philippines', 'national', 'pilipinas'].includes(q)) return NATIONAL;
  const r = store.regions.find(
    x => x.psgc === input.trim() || norm(x.slug) === q || norm(x.short) === q || norm(x.name) === q || (x.aliases ?? []).some(a => norm(a) === q)
  );
  if (!r) throw new NotFoundError(`No region "${input}".`, 'Use PH, a 10-digit PSGC code, or a region slug such as ncr or central-visayas. See /api/v1/regions.');
  return { code: r.psgc, name: r.name, slug: r.slug, short: r.short };
}

const geoName = (store: Store, code: string) => (code === 'PH' ? NATIONAL.name : (store.regions.find(r => r.psgc === code)?.name ?? code));
const datasetOf = (store: Store, id: string) => store.datasets.find(d => d.id === id);
const breakYearsFor = (store: Store, indicator: string, breakdown?: string) =>
  store.seriesBreaks
    .filter(b => b.indicators.some(s => {
      const [i, br] = s.split(':');
      return i === indicator && (br === undefined || br === breakdown);
    }))
    .map(b => b.year);
const breaksFor = (store: Store, indicator: string) =>
  store.seriesBreaks.filter(b => b.indicators.some(s => s.split(':')[0] === indicator)).map(b => ({ id: b.id, year: b.year, applies_to: b.indicators.filter(s => s.split(':')[0] === indicator), note: b.note, source: b.source }));

function sourceRef(d?: Dataset) {
  if (!d) return null;
  return { dataset: d.id, title: d.title, table: d.table, source: d.sourceLine ?? d.publisher, url: d.webUrl, last_updated_by_source: d.sourceLastUpdated ?? null, next_update_by_source: d.sourceNextUpdate ?? null, retrieved: d.retrievedAt ?? null };
}

function row(store: Store, o: Observation, ind: Indicator) {
  const d = datasetOf(store, o.d);
  return {
    indicator: o.i,
    ...(o.b ? { breakdown: o.b, breakdown_label: store.breakdowns.find(b => b.indicator === o.i && b.id === o.b)?.label ?? o.b } : {}),
    geo: o.g,
    geo_name: geoName(store, o.g),
    period: o.p,
    value: hasValue(o) ? o.v : null,
    unit: ind.unit,
    status: o.s,
    flags: o.f ?? [],
    ...(o.r ? { source_symbol: o.r } : {}),
    dataset: o.d,
    source_url: d?.webUrl ?? null,
  };
}

/* ------------------------------------------------------------- queries */

/** Years and places each indicator covers. */
function coverage(store: Store, id: string) {
  const obs = store.observations.filter(o => o.i === id);
  const withValue = obs.filter(hasValue);
  const years = [...new Set(withValue.map(o => o.p))].sort();
  const regionalYears = [...new Set(withValue.filter(o => o.g !== 'PH').map(o => o.p))].sort();
  return { years, national: withValue.some(o => o.g === 'PH'), regional_years: regionalYears };
}

export function listIndicators(store: Store, f: { group?: string; measure?: string; mappable?: boolean; regional?: boolean } = {}) {
  return store.indicators
    .filter(i => (f.group ? i.group === f.group : true) && (f.measure ? i.measure === f.measure : true) && (f.mappable === undefined ? true : i.mappable === f.mappable))
    .map(i => ({
      id: i.id,
      label: i.label,
      short: i.short,
      unit: i.unit,
      measure: i.measure,
      group: i.group,
      mappable: i.mappable,
      derived: !!i.derived,
      has_breakdowns: !!i.breakdowns,
      coverage: coverage(store, i.id),
    }))
    .filter(i => (f.regional === undefined ? true : f.regional === i.coverage.regional_years.length > 0));
}

export function getIndicator(store: Store, id: string) {
  const ind = findIndicator(store, id);
  return {
    ...ind,
    coverage: coverage(store, id),
    breakdowns: ind.breakdowns ? store.breakdowns.filter(b => b.indicator === id).sort((a, b) => a.order - b.order).map(b => ({ id: b.id, label: b.label, ...(b.parent ? { parent: b.parent } : {}) })) : [],
    series_breaks: breaksFor(store, id),
    sources: ind.datasets.map(d => sourceRef(datasetOf(store, d))).filter(Boolean),
  };
}

export function listRegions(store: Store) {
  return {
    national: NATIONAL,
    regions: store.regions.map(r => ({ psgc: r.psgc, slug: r.slug, name: r.name, short: r.short, island_group: r.islandGroup, mapped: r.mapped, ...(r.note ? { note: r.note } : {}) })),
    note: 'Official crime figures are published for the country and its regions only. The Negros Island Region (re-established in 2024) has no separate police figures through 2024.',
  };
}

export function getObservations(
  store: Store,
  q: { indicator: string; geo?: string; year?: string; from?: string; to?: string; breakdown?: string; include_missing?: boolean; limit?: number; offset?: number }
) {
  const ind = findIndicator(store, q.indicator);
  const g = q.geo ? resolveGeo(store, q.geo) : null;
  if (q.breakdown && !store.breakdowns.some(b => b.indicator === ind.id && b.id === q.breakdown))
    throw new NotFoundError(`Indicator "${ind.id}" has no breakdown "${q.breakdown}".`, ind.breakdowns ? `See /api/v1/indicators/${ind.id} for its breakdowns.` : `"${ind.id}" has no breakdowns.`);
  const includeMissing = q.include_missing ?? true;
  const all = store.observations.filter(
    o =>
      o.i === ind.id &&
      (g ? o.g === g.code : true) &&
      (q.breakdown ? o.b === q.breakdown : true) &&
      (q.year ? o.p === q.year : true) &&
      (q.from ? o.p >= q.from : true) &&
      (q.to ? o.p <= q.to : true) &&
      (includeMissing ? true : hasValue(o))
  );
  const offset = q.offset ?? 0;
  const limit = q.limit ?? DEFAULT_LIMIT;
  const page = all.slice(offset, offset + limit);
  return {
    indicator: { id: ind.id, label: ind.label, unit: ind.unit, measure: ind.measure, ...(ind.caveat ? { caveat: ind.caveat } : {}), ...(ind.formula ? { formula: ind.formula } : {}) },
    filters: { geo: g?.code ?? null, year: q.year ?? null, from: q.from ?? null, to: q.to ?? null, breakdown: q.breakdown ?? null, include_missing: includeMissing },
    total: all.length,
    offset,
    limit,
    next_offset: offset + limit < all.length ? offset + limit : null,
    observations: page.map(o => row(store, o, ind)),
    series_breaks: breaksFor(store, ind.id),
    sources: ind.datasets.map(d => sourceRef(datasetOf(store, d))).filter(Boolean),
  };
}

function describeChange(c: Change, percent: boolean) {
  if (c.kind === 'pct') return { change: Math.round(c.value * 10) / 10, change_unit: 'percent' };
  if (c.kind === 'points') return { change: Math.round(c.value * 10) / 10, change_unit: 'percentage_points' };
  if (c.kind === 'not-comparable') return { change: null, change_unit: percent ? 'percentage_points' : 'percent', change_note: 'Not comparable: a documented change in method lies between the two years.' };
  return { change: null, change_unit: percent ? 'percentage_points' : 'percent', change_note: 'No figure for one of the two years.' };
}

/** Every region in one year, with the national figure, the spread and the change from the previous year. */
export function compareRegions(store: Store, q: { indicator: string; year?: string }) {
  const ind = findIndicator(store, q.indicator);
  const regionalYears = coverage(store, ind.id).regional_years;
  if (!regionalYears.length) throw new NotFoundError(`"${ind.id}" is not published by region.`, 'Use /api/v1/indicators?regional=true for indicators with regional figures.');
  const year = q.year ?? regionalYears.at(-1)!;
  if (!regionalYears.includes(year)) throw new NotFoundError(`"${ind.id}" has no regional figures for ${year}.`, `Years with regional figures: ${regionalYears.join(', ')}.`);
  const prev = regionalYears.filter(y => y < year).at(-1);
  const percent = ind.unit === 'percent';
  const breaks = breakYearsFor(store, ind.id);
  const get = (g: string, p: string) => store.observations.find(o => o.i === ind.id && !o.b && o.g === g && o.p === p);
  const regions = store.regions.map(r => {
    const o = get(r.psgc, year);
    const before = prev ? get(r.psgc, prev) : undefined;
    return {
      psgc: r.psgc,
      name: r.name,
      short: r.short,
      value: hasValue(o) ? o.v : null,
      status: o?.s ?? 'not_available',
      flags: o?.f ?? [],
      ...(prev ? describeChange(changeBetween(hasValue(before) ? before.v : null, hasValue(o) ? o.v : null, { percent, breakYears: breaks, fromPeriod: prev, toPeriod: year }), percent) : {}),
    };
  });
  const nat = get('PH', year);
  const s = summarize(regions.map(r => r.value));
  return {
    indicator: { id: ind.id, label: ind.label, unit: ind.unit, measure: ind.measure, ...(ind.caveat ? { caveat: ind.caveat } : {}) },
    year,
    compared_with: prev ?? null,
    national: { value: hasValue(nat) ? nat.v : null, status: nat?.s ?? 'not_available' },
    summary: s ? { regions_with_figures: s.n, min: s.min, q1: round(s.q1), median: round(s.median), q3: round(s.q3), max: s.max } : null,
    regions,
    method: 'Regions in geographic order (no ranking). Quartiles by linear interpolation (type 7). Change is a percentage for counts and rates and percentage points for percentages, never computed across a documented change in method.',
    series_breaks: breaksFor(store, ind.id),
    sources: ind.datasets.map(d => sourceRef(datasetOf(store, d))).filter(Boolean),
  };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** One place's series over time, with the change from each previous year. */
export function getTrend(store: Store, q: { indicator: string; geo?: string; breakdown?: string }) {
  const ind = findIndicator(store, q.indicator);
  const g = resolveGeo(store, q.geo ?? 'PH');
  const percent = ind.unit === 'percent';
  const breaks = breakYearsFor(store, ind.id, q.breakdown);
  const series = store.observations.filter(o => o.i === ind.id && o.g === g.code && (q.breakdown ? o.b === q.breakdown : !o.b)).sort((a, b) => a.p.localeCompare(b.p));
  if (!series.length) throw new NotFoundError(`No figures for "${ind.id}" in ${g.name}.`, 'Check the indicator\'s coverage at /api/v1/indicators/' + ind.id + '.');
  return {
    indicator: { id: ind.id, label: ind.label, unit: ind.unit, measure: ind.measure, ...(ind.caveat ? { caveat: ind.caveat } : {}) },
    geo: g,
    ...(q.breakdown ? { breakdown: q.breakdown } : {}),
    points: series.map((o, i) => {
      const prev = series[i - 1];
      return {
        period: o.p,
        value: hasValue(o) ? o.v : null,
        status: o.s,
        flags: o.f ?? [],
        ...(prev ? describeChange(changeBetween(hasValue(prev) ? prev.v : null, hasValue(o) ? o.v : null, { percent, breakYears: breaks, fromPeriod: prev.p, toPeriod: o.p }), percent) : {}),
      };
    }),
    series_breaks: breaksFor(store, ind.id),
    sources: ind.datasets.map(d => sourceRef(datasetOf(store, d))).filter(Boolean),
  };
}

export function searchPlaces(store: Store, q: { q: string; type?: string; region?: string; limit?: number }) {
  const needle = norm(q.q);
  const region = q.region ? resolveGeo(store, q.region) : null;
  const scored = store.places
    .filter(p => (q.type ? p.t === q.type : true) && (region ? p.r === region.code : true))
    .map(p => {
      const n = norm(p.n);
      const score = n === needle ? 0 : n.startsWith(needle) ? 1 : n.split(' ').some(w => w.startsWith(needle)) ? 2 : n.includes(needle) ? 3 : 9;
      return { p, score };
    })
    .filter(x => x.score < 9)
    .sort((a, b) => a.score - b.score || (b.p.pop ?? 0) - (a.p.pop ?? 0))
    .slice(0, q.limit ?? 20);
  return {
    query: q.q,
    results: scored.map(({ p }: { p: Place }) => ({
      slug: p.s,
      name: p.n,
      type: p.t,
      region: geoName(store, p.r),
      region_code: p.r,
      ...(p.pa ? { within: p.pa } : {}),
      population_2024: p.pop,
      page: `/places/${p.s}/`,
    })),
    note: 'Official crime figures are not published below the region. Places carry 2024 census population only; use the region for crime figures.',
  };
}

export function listDatasets(store: Store, id?: string) {
  const pick = (d: Dataset) => ({
    id: d.id,
    title: d.title,
    table: d.table,
    publisher: d.publisher,
    originator: d.originator ?? null,
    origin_system: d.originSystem ?? null,
    geography: d.geography ?? null,
    frequency: d.frequency ?? null,
    url: d.webUrl,
    kind: d.kind ?? null,
    // Files archived by hand have no machine-readable endpoint.
    api_url: d.apiUrl || null,
    last_updated_by_source: d.sourceLastUpdated ?? null,
    next_update_by_source: d.sourceNextUpdate ?? null,
    retrieved: d.retrievedAt ?? null,
    sha256: d.sha256 ?? null,
    periods: d.periods ?? [],
    observations: d.observations ?? null,
    files: {
      json: `/data/v1/datasets/${d.id}.json`,
      csv: `/data/v1/datasets/${d.id}.csv`,
      // Figures transcribed by hand from a PDF: the transcription, with page references.
      ...(d.kind === 'manual-pdf' ? { transcription: `/data/v1/transcribed/${d.id}.json` } : {}),
    },
  });
  if (id) {
    const d = store.datasets.find(x => x.id === id);
    if (!d) throw new NotFoundError(`No dataset "${id}".`, 'See /api/v1/datasets for every dataset.');
    return pick(d);
  }
  return store.datasets.map(pick);
}

export function qualityIssues(store: Store, q: { indicator?: string; dataset?: string; rule?: string; severity?: string; limit?: number; offset?: number }) {
  if (q.indicator) findIndicator(store, q.indicator);
  // A source dataset, or a provisional collection (e.g. pnp-statements, pdea-statements) the checks name.
  if (q.dataset && !store.datasets.some(d => d.id === q.dataset) && !store.quality.issues.some(i => i.dataset === q.dataset))
    throw new NotFoundError(`No dataset "${q.dataset}".`, 'See /api/v1/datasets for every dataset.');
  const issues = store.quality.issues.filter(
    (i: QualityIssue) =>
      (q.indicator ? i.indicator === q.indicator : true) &&
      (q.dataset ? i.dataset === q.dataset : true) &&
      (q.rule ? i.rule === q.rule : true) &&
      (q.severity ? i.severity === q.severity : true)
  );
  const offset = q.offset ?? 0;
  const limit = q.limit ?? 100;
  return {
    counts: store.quality.counts,
    total: issues.length,
    offset,
    limit,
    next_offset: offset + limit < issues.length ? offset + limit : null,
    issues: issues.slice(offset, offset + limit),
    note: 'Automatic checks run on every data build. warning: worth checking before use; info: how a value was read. Full report: /data/#quality.',
  };
}

/** The provisional 2025–2026 tier, labelled as such and kept apart from official statistics. */
export function provisional(store: Store) {
  return {
    tier: 'provisional and independent figures, not official statistics',
    note: 'PNP press statements, PDEA year-end statements, SWS surveys and Dahas Project counts, each read from the cited page. They are not official statistics, are never merged with them, and some are contradicted by later reports (flagged). crossChecks compares statements with the official tables wherever both cover the same period.',
    data: store.curated,
  };
}

export const NATIONAL_GEO = NATIONAL;
export type { Region };
