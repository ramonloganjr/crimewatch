/**
 * Builds the CrimeWatch dataset tables from the published open data
 * (public/data/v1, produced by `npm run data:build`) and checks them.
 *
 * Nothing here changes a figure. Tables are reshaped (long format, one fact
 * per row), keyed, labelled and checked; values, statuses, flags and source
 * symbols are copied exactly, and the checks prove it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parquetWriteBuffer } from 'hyparquet-writer';
import { parquetReadObjects } from 'hyparquet';
import { isPublishable, type FilEntry } from '../../src/i18n/core.ts';
import {
  FLAGS,
  GEO_LEVELS,
  LIST_DELIMITER,
  PLACE_TYPES,
  SEVERITIES,
  SOURCE_STATUSES,
  STATUSES,
  TABLE,
  TABLES,
  UNITS,
  VALUE_STATUSES,
  type Field,
  type TableDef,
} from './schema.ts';

// ——— Inputs ———

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Inputs {
  manifest: Json;
  indicators: Json[];
  regions: { regions: Json[]; national: Json };
  breakdowns: Json[];
  seriesBreaks: Json[];
  sources: Json[];
  quality: Json;
  taxonomy: Json;
  curated: Json;
  observations: Json[];
  population: Record<string, string>[];
  en: Record<string, string>;
  fil: Record<string, FilEntry>;
  indicatorsFil: Json;
  dataFil: Json;
  taxonomyFil: Json;
}

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

export function loadInputs(dataDir: string, i18nDir = 'src/i18n'): Inputs {
  const d = (f: string) => readJson(join(dataDir, f));
  const i = (f: string) => readJson(join(i18nDir, f));
  return {
    manifest: d('manifest.json'),
    indicators: d('indicators.json'),
    regions: d('regions.json'),
    breakdowns: d('breakdowns.json'),
    seriesBreaks: d('series-breaks.json'),
    sources: d('sources.json').sources,
    quality: d('quality.json'),
    taxonomy: d('taxonomy.json'),
    curated: d('curated.json'),
    observations: d('observations.json'),
    population: parseCsv(readFileSync(join(dataDir, 'population.csv'), 'utf8')).records,
    en: i('en.json'),
    fil: i('fil.json').strings,
    indicatorsFil: i('indicators.fil.json'),
    dataFil: i('data.fil.json'),
    taxonomyFil: i('taxonomy.fil.json'),
  };
}

// ——— Rows ———

export type Cell = string | number | boolean | null | string[] | Json | Json[];
export type Row = Record<string, Cell>;
export type Tables = Record<string, Row[]>;

/** Text, trimmed and in Unicode NFC; empty becomes null. */
function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).normalize('NFC').trim();
  return s === '' ? null : s;
}
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x): x is string => x !== null) : []);
const int = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const num = int;

/** Filipino text when the site would publish it, else null. */
function filText(entry: FilEntry | undefined, english: unknown): string | null {
  const en = str(english);
  return en !== null && isPublishable(entry, en, false) ? str(entry.fil) : null;
}

export const NATIONAL_CODE = 'PH';
export const obsId = (i: string, b: string | null | undefined, g: string, p: string) => `${i}:${b ?? ''}:${g}:${p}`;

export function buildTables(src: Inputs): Tables {
  const ds = new Map(src.manifest.datasets.map((d: Json) => [d.id, d]));
  const ind = new Map(src.indicators.map(i => [i.id, i]));
  const indOrder = new Map(src.indicators.map((i, n) => [i.id, n]));
  const bdKey = (i: string, b: string) => `${i}|${b}`;
  const bd = new Map(src.breakdowns.map(b => [bdKey(b.indicator, b.id), b]));
  const { national } = src.regions;

  // Geographies first: observations take their names from here.
  const geographies: Row[] = [
    {
      geo_code: NATIONAL_CODE,
      geo_level: 'national',
      psgc: null,
      slug: str(national.slug),
      name: str(national.name),
      short_name: str(national.name),
      island_group: null,
      in_boundary_map: null,
      source_labels: strs(national.aliases),
      note: null,
    },
    ...src.regions.regions.map(r => ({
      geo_code: str(r.psgc),
      geo_level: 'region',
      psgc: str(r.psgc),
      slug: str(r.slug),
      name: str(r.name),
      short_name: str(r.short),
      island_group: str(r.islandGroup),
      in_boundary_map: Boolean(r.mapped),
      source_labels: strs(r.aliases),
      note: str(r.note),
    })),
  ];
  const geo = new Map(geographies.map((g, n) => [String(g.geo_code), { name: String(g.name), order: n }]));

  const observations: Row[] = src.observations
    .map(o => {
      const i = ind.get(o.i);
      const b = o.b ? bd.get(bdKey(o.i, o.b)) : undefined;
      const d = ds.get(o.d) as Json | undefined;
      return {
        observation_id: obsId(o.i, o.b, o.g, o.p),
        indicator_id: str(o.i),
        indicator_label: str(i?.label),
        breakdown_id: str(o.b),
        breakdown_label: str(b?.label),
        geo_code: str(o.g),
        geo_level: o.g === NATIONAL_CODE ? 'national' : 'region',
        geo_name: str(geo.get(o.g)?.name),
        period: str(o.p),
        year: Number.parseInt(o.p, 10),
        value: o.v ?? null,
        unit: str(i?.unit),
        status: str(o.s),
        has_value: (VALUE_STATUSES as readonly string[]).includes(o.s),
        flags: strs(o.f),
        source_symbol: str(o.r),
        dataset_id: str(o.d),
        publisher_id: str(d?.publisher),
        originator_id: str(d?.originator),
        source_table: str(d?.table ?? d?.title),
        source_url: str(d?.webUrl),
      } satisfies Row;
    })
    .sort(
      (a, b) =>
        indOrder.get(a.indicator_id!)! - indOrder.get(b.indicator_id!)! ||
        (a.breakdown_id ? (bd.get(bdKey(a.indicator_id!, a.breakdown_id))?.order ?? 0) : -1) -
          (b.breakdown_id ? (bd.get(bdKey(b.indicator_id!, b.breakdown_id))?.order ?? 0) : -1) ||
        (geo.get(a.geo_code!)?.order ?? 0) - (geo.get(b.geo_code!)?.order ?? 0) ||
        a.year - b.year
    );

  const byIndicator = new Map<string, Row[]>();
  for (const o of observations) byIndicator.set(o.indicator_id as string, [...(byIndicator.get(o.indicator_id as string) ?? []), o]);
  const byDataset = new Map<string, number>();
  for (const o of observations) byDataset.set(o.dataset_id as string, (byDataset.get(o.dataset_id as string) ?? 0) + 1);

  const iFil = src.indicatorsFil.indicators ?? {};
  const indicators: Row[] = src.indicators.map(i => {
    const rows = byIndicator.get(i.id) ?? [];
    const years = rows.filter(r => r.has_value).map(r => r.year as number);
    const f = iFil[i.id] ?? {};
    return {
      indicator_id: str(i.id),
      label: str(i.label),
      short_label: str(i.short),
      description: str(i.description),
      caveat: str(i.caveat),
      unit: str(i.unit),
      measure: str(i.measure),
      group: str(i.group),
      is_derived: Boolean(i.derived),
      formula: str(i.formula),
      mappable: Boolean(i.mappable),
      has_breakdowns: Boolean(i.breakdowns),
      allow_above_100: Boolean(i.allowAbove100),
      dataset_ids: strs(i.datasets),
      first_year: years.length ? Math.min(...years) : null,
      last_year: years.length ? Math.max(...years) : null,
      has_regional_data: rows.some(r => r.geo_level === 'region'),
      n_observations: rows.length,
      n_with_value: rows.filter(r => r.has_value).length,
      label_fil: filText(f.label, i.label),
      short_label_fil: filText(f.short, i.short),
      description_fil: filText(f.description, i.description),
      caveat_fil: filText(f.caveat, i.caveat),
    };
  });

  const breakdowns: Row[] = [...src.breakdowns]
    .sort((a, b) => indOrder.get(a.indicator)! - indOrder.get(b.indicator)! || a.order - b.order)
    .map(b => ({
      indicator_id: str(b.indicator),
      breakdown_id: str(b.id),
      label: str(b.label),
      label_fil: filText(src.dataFil.breakdowns?.[`${b.indicator}.${b.id}`]?.label, b.label),
      category_id: str(b.category),
      parent_id: str(b.parent),
      dimension: str(b.dimension),
      sort_order: int(b.order),
    }));

  // population.csv names the parent (a province, or the BARMM Special Geographic Area); key it by slug.
  const provinces = src.population.filter(p => p.type === 'province' || p.type === 'special-geographic-area');
  const provinceSlug = (name: string, region: string) =>
    (provinces.find(p => p.name === name && p.region_code === region) ?? provinces.find(p => p.name === name))?.slug ?? name;
  const places: Row[] = src.population.map(p => ({
    place_slug: str(p.slug),
    name: str(p.name),
    place_type: str(p.type),
    region_code: str(p.region_code),
    region_name: str(p.region_name),
    parent_slug: p.parent ? str(provinceSlug(p.parent, p.region_code!)) : null,
    pop_2010: int(p.pop_2010),
    pop_2015: int(p.pop_2015),
    pop_2020: int(p.pop_2020),
    pop_2024: int(p.pop_2024),
    growth_2020_2024_pct: num(p.growth_2020_2024_pct),
  }));

  const datasets: Row[] = src.manifest.datasets.map((d: Json) => ({
    dataset_id: str(d.id),
    title: str(d.title),
    source_table: str(d.table),
    kind: str(d.kind),
    publisher_id: str(d.publisher),
    originator_id: str(d.originator),
    origin_system: str(d.originSystem),
    geography: str(d.geography),
    frequency: str(d.frequency),
    units: str(d.units),
    web_url: str(d.webUrl),
    api_url: str(d.apiUrl),
    retrieved_at: d.retrievedAt ? new Date(d.retrievedAt).toISOString() : null,
    source_last_updated: str(d.sourceLastUpdated),
    source_next_update: str(d.sourceNextUpdate),
    sha256: str(d.sha256),
    license: str(d.license),
    periods: strs(d.periods),
    n_observations: byDataset.get(d.id) ?? 0,
    source_line: str(d.sourceLine),
    notes: str(d.notes),
    symbols: d.symbols && Object.keys(d.symbols).length ? d.symbols : null,
  }));

  const sources: Row[] = src.sources.map(s => ({
    source_id: str(s.id),
    name: str(s.name),
    acronym: str(s.acronym),
    type: str(s.type),
    url: str(s.url),
    offers: str(s.offers),
    access: str(s.access),
    status: str(s.status),
    via_id: str(s.via),
    reason: str(s.reason),
  }));

  const series_breaks: Row[] = src.seriesBreaks.flatMap(br =>
    (br.indicators as string[]).map(spec => {
      const [i, b] = spec.split(':');
      return {
        break_id: str(br.id),
        series: str(spec),
        indicator_id: str(i),
        breakdown_id: str(b),
        year: int(br.year),
        starts_in_year: Boolean(br.startsInYear),
        note: str(br.note),
        note_fil: filText(src.dataFil.seriesBreaks?.[br.id]?.note, br.note),
        source: str(br.source),
        reference: str(br.reference),
      };
    })
  );

  const quality_issues: Row[] = (src.quality.issues as Json[]).map((q, n) => ({
    issue_id: `Q${String(n + 1).padStart(4, '0')}`,
    rule: str(q.rule),
    severity: str(q.severity),
    dataset_id: str(q.dataset),
    indicator_id: str(q.indicator),
    geo_code: str(q.geo),
    period: str(q.period),
    message: str(q.message),
    params: q.params && Object.keys(q.params).length ? q.params : null,
  }));

  const reconciliations: Row[] = (src.quality.reconciliations as Json[]).map(r => {
    const [i, b, g, p] = String(r.key).split('|') as [string, string, string, string];
    return {
      reconciliation_id: obsId(i, b || null, g, p),
      indicator_id: str(i),
      breakdown_id: str(b),
      geo_code: str(g),
      period: str(p),
      chosen_dataset_id: str(r.chosen),
      value: r.value ?? null,
      agree: Boolean(r.agree),
      alternatives: r.alternatives ?? [],
    };
  });

  const groups = new Map((src.taxonomy.groups as Json[]).map(g => [g.id, g]));
  const tFil = src.taxonomyFil;
  const crime_categories: Row[] = (src.taxonomy.categories as Json[]).map(c => ({
    category_id: str(c.id),
    label: str(c.label),
    label_fil: filText(tFil.categories?.[c.id]?.label, c.label),
    group_id: str(c.group),
    group_label: str(groups.get(c.group)?.label),
    group_label_fil: filText(tFil.groups?.[c.group]?.label, groups.get(c.group)?.label),
    pnp_group: str(c.pnpGroup),
    legal_basis: strs(c.legalBasis),
    heinous: Boolean(c.heinous),
    indicator_ids: strs(c.indicators),
    note: str(c.note),
  }));

  const codelists = buildCodelists(src);

  // ——— Provisional tier ———
  const cur = src.curated;
  const cite = (collection: string, sources: Json) =>
    Object.entries(sources ?? {}).map(([id, s]) => ({
      citation_id: str(id),
      collection,
      outlet: str(s.outlet),
      headline: str(s.headline),
      url: str(s.url),
      published: str(s.published),
      retrieved: str(s.retrieved),
      attributed_to: str(s.attributedTo),
      notes: str(s.notes),
    }));
  const provisional_citations: Row[] = [
    ...cite('pnp-statements', cur.pnp.sources),
    ...cite('pdea-statements', cur.pdea.sources),
    ...cite('sws-victimization', cur.sws.sources),
    ...cite('dahas', cur.dahas.sources),
  ];
  const citeUrl = new Map(provisional_citations.map(c => [c.citation_id, c.url]));

  const provisional_pnp_statements: Row[] = (cur.pnp.records as Json[]).map(r => ({
    record_id: str(r.id),
    crime_type: str(r.type),
    period_start: str(r.period?.start),
    period_end: str(r.period?.end),
    period_label: str(r.period?.label),
    value: int(r.value),
    comparison_period_start: str(r.comparison?.period?.start),
    comparison_period_end: str(r.comparison?.period?.end),
    comparison_period_label: str(r.comparison?.period?.label),
    comparison_value: int(r.comparison?.value),
    stated_change_pct: num(r.statedChangePct),
    computed_change_pct: num(r.computedChangePct),
    clearance_pct: num(r.efficiency?.clearancePct),
    solution_pct: num(r.efficiency?.solutionPct),
    regions_with_decrease: int(r.efficiency?.regionsWithDecrease),
    flags: strs(r.flags),
    citation_id: str(r.source),
    source_url: citeUrl.get(r.source) ?? null,
    also_reported_by: strs(r.alsoReportedBy),
  }));

  const provisional_pdea_statements: Row[] = (cur.pdea.records as Json[]).map(r => ({
    record_id: str(r.id),
    indicator_id: str(r.indicator),
    period_start: str(r.period?.start),
    period_end: str(r.period?.end),
    period_label: str(r.period?.label),
    value: int(r.value),
    comparison_period_start: str(r.comparison?.period?.start),
    comparison_period_end: str(r.comparison?.period?.end),
    comparison_period_label: str(r.comparison?.period?.label),
    comparison_value: int(r.comparison?.value),
    stated_change_pct: num(r.statedChangePct),
    computed_change_pct: num(r.computedChangePct),
    flags: strs(r.flags),
    citation_id: str(r.source),
    source_url: citeUrl.get(r.source) ?? null,
    comparison_citation_id: str(r.comparisonSource),
    comparison_source_url: r.comparisonSource ? (citeUrl.get(r.comparisonSource) ?? null) : null,
  }));

  const sws = cur.sws;
  const AREA_KEY: Record<string, string> = { national: 'national', ncr: 'ncr', balanceLuzon: 'balance_luzon', visayas: 'visayas', mindanao: 'mindanao' };
  const rounds = new Map((sws.rounds as Json[]).map(r => [r.id, r]));
  const roundOrder = new Map((sws.rounds as Json[]).map((r, n) => [r.id, n]));
  const measureOrder = new Map(Object.keys(sws.measures).map((m, n) => [m, n]));
  const provisional_sws_surveys: Row[] = (sws.values as Json[])
    .flatMap(v =>
      (sws.areas as string[])
        .filter(a => typeof v[a] === 'number')
        .map(a => {
          const m = sws.measures[v.measure] ?? {};
          const round = rounds.get(v.round) ?? {};
          return {
            measure_id: str(v.measure),
            measure_label: str(m.label),
            unit: str(m.unit),
            definition: str(m.definition),
            round_id: str(v.round),
            round_label: str(round.label),
            fieldwork: str(round.fieldwork),
            area: AREA_KEY[a] ?? a,
            area_label: str(sws.areaLabels?.[a]),
            value: v[a] as number,
            margin_of_error_pts: a === 'national' ? sws.dataset.marginOfError.national : sws.dataset.marginOfError.area,
            citation_id: str(round.source),
            source_url: citeUrl.get(round.source) ?? null,
          };
        })
    )
    .sort(
      (a, b) =>
        measureOrder.get(a.measure_id!)! - measureOrder.get(b.measure_id!)! ||
        roundOrder.get(a.round_id!)! - roundOrder.get(b.round_id!)! ||
        (sws.areas as string[]).findIndex(x => AREA_KEY[x] === a.area) - (sws.areas as string[]).findIndex(x => AREA_KEY[x] === b.area)
    );

  const provisional_dahas_killings: Row[] = (cur.dahas.years as Json[]).map(y => ({
    year: int(y.year),
    killings: int(y.killings),
    by_state_agents: int(y.byStateAgents),
    by_unidentified: int(y.byUnidentified),
    by_non_state: int(y.byNonState),
    by_unknown: int(y.byUnknown),
    revised_killings: int(y.revisedValue),
    revised_citation_id: str(y.revisedSource),
    citation_id: str(y.source),
    source_url: citeUrl.get(y.source) ?? null,
  }));

  const provisional_cross_checks: Row[] = (cur.crossChecks as Json[]).map(c => ({
    collection: str(c.collection),
    measure: str(c.measure),
    period: str(c.period),
    provisional_value: int(c.provisional),
    provisional_citation_id: str(c.provisionalSource),
    official_value: int(c.official),
    official_source: str(c.officialDataset),
    difference_pct: num(c.differencePct),
  }));

  return {
    observations,
    indicators,
    breakdowns,
    geographies: geographies.map(g => ({ ...g })),
    places,
    datasets,
    sources,
    series_breaks,
    quality_issues,
    reconciliations,
    crime_categories,
    codelists,
    provisional_pnp_statements,
    provisional_pdea_statements,
    provisional_sws_surveys,
    provisional_dahas_killings,
    provisional_cross_checks,
    provisional_citations,
  };
}

// ——— Code lists ———

const FLAG_DEFINITION: Record<(typeof FLAGS)[number], string> = {
  preliminary: 'The source marks the figure as preliminary (for example "2024 p"); it may be revised in a later release.',
  revised: 'The source marks the figure as revised ("[r] - Revised"). PSA attaches the mark to a row, a column or a year of its table, so it covers every figure in it.',
  'series-break': 'A documented change in what the series counts takes effect this year. Do not compare with earlier years (see series_breaks).',
  'large-change':
    'The change from the previous year is unusually large (counts: at least 100 and more than 35%; percentages: more than 15 points; rates: more than 35%) and no documented series break explains it. Kept as published; check the source before drawing conclusions.',
  derived: 'Computed by CrimeWatch from published figures (see the indicator formula), not published by the source. Released under CC BY 4.0.',
  'population-estimated': 'The rate uses a mid-year (1 July) population interpolated geometrically between the two nearest censuses, not a census count.',
  reclassified:
    'The source printed nil, but the cell is not read as zero: either the category did not exist yet (now not_applicable), or every region shows nil while the national total is positive (now not_disaggregated). See quality_issues.',
  'regional-structure-pre-2024':
    'Region VI or VII including the Negros provinces that form the Negros Island Region since 2024 (Republic Act No. 12000): as police statistics and the 2024 ICT household survey still report them, and survey figures from before 2024 in tables that give the Negros Island Region separately later.',
};
const UNIT_DEFINITION: Record<(typeof UNITS)[number], string> = {
  count: 'A number of incidents, cases or other units, as counted by the source.',
  percent: 'A percentage. Normally 0–100; indicators with allow_above_100 (e.g. jail congestion) can exceed 100.',
  per100k: 'A rate per 100,000 residents per year.',
  'per100k-month': 'A rate per 100,000 residents per month.',
  persons: 'A number of people.',
};
const GEO_DEFINITION: Record<(typeof GEO_LEVELS)[number], [string, string]> = {
  national: ['National', 'The whole Philippines (geo_code PH).'],
  region: ['Region', 'An administrative region, keyed by its 10-digit PSGC code.'],
};
const SEVERITY_DEFINITION: Record<(typeof SEVERITIES)[number], [string, string]> = {
  warning: ['Warning', 'A finding to read with care, such as a large change or parts that do not add up to the total. The figure is kept as published.'],
  info: ['Note', 'How a value was interpreted, such as nil cells read as not applicable.'],
};
const PLACE_DEFINITION: Record<(typeof PLACE_TYPES)[number], string> = {
  province: 'A province.',
  huc: 'A highly urbanized city, independent of the province for most purposes.',
  city: 'A component or independent component city.',
  municipality: 'A municipality.',
  'special-geographic-area': 'The Special Geographic Area of the Bangsamoro Autonomous Region in Muslim Mindanao.',
};
const SOURCE_STATUS_DEFINITION: Record<(typeof SOURCE_STATUSES)[number], string> = {
  ingested: 'Figures from this source are in the dataset.',
  planned: 'On the roadmap; not ingested yet.',
  reference: 'Used for definitions, methodology or context only.',
  evaluated: 'Reviewed and not ingested; the reason is recorded.',
};

function buildCodelists(src: Inputs): Row[] {
  const label = (key: string) => {
    const en = src.en[key];
    if (!en) throw new Error(`Missing English string ${key}`);
    return { label: str(en), label_fil: filText(src.fil[key], en) };
  };
  const rows: Row[] = [];
  for (const s of STATUSES) rows.push({ codelist: 'status', code: s, ...label(`status.${s}`), definition: str(src.en[`method.status.${s}`]) });
  for (const f of FLAGS) rows.push({ codelist: 'flag', code: f, ...label(`flag.${f}`), definition: FLAG_DEFINITION[f] });
  for (const u of UNITS) rows.push({ codelist: 'unit', code: u, ...label(`unit.${u}`), definition: UNIT_DEFINITION[u] });
  for (const g of GEO_LEVELS) rows.push({ codelist: 'geo_level', code: g, label: GEO_DEFINITION[g][0], label_fil: null, definition: GEO_DEFINITION[g][1] });
  for (const s of SEVERITIES) rows.push({ codelist: 'severity', code: s, label: SEVERITY_DEFINITION[s][0], label_fil: null, definition: SEVERITY_DEFINITION[s][1] });
  for (const p of PLACE_TYPES) rows.push({ codelist: 'place_type', code: p, ...label(`placeType.${p}`), definition: PLACE_DEFINITION[p] });
  for (const s of SOURCE_STATUSES) rows.push({ codelist: 'source_status', code: s, ...label(`sources.flag.${s}`), definition: SOURCE_STATUS_DEFINITION[s] });
  return rows;
}

// ——— Validation ———

export interface Check {
  id: string;
  description: string;
  passed: boolean;
  details: string[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
/** Text a spreadsheet could run as a formula. A lone "-" (the nil symbol) is fine. */
const FORMULA = /^(?:[=+@\t\r]|-(?=[^\d.\s]))/;
const isPlain = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Problems with one value against its field, or none. */
export function cellProblems(f: Field, v: Cell): string[] {
  if (v === null || v === undefined) return f.required ? ['is null but required'] : [];
  const out: string[] = [];
  const text = (s: unknown) => {
    if (typeof s !== 'string' || s === '') return out.push('is not non-empty text');
    if (s !== s.trim()) out.push('has surrounding whitespace');
    if (s !== s.normalize('NFC')) out.push('is not Unicode NFC');
    if (FORMULA.test(s)) out.push('starts like a spreadsheet formula');
  };
  switch (f.type) {
    case 'string':
      text(v);
      if (f.enum && !f.enum.includes(v as string)) out.push(`"${String(v)}" is not one of ${f.enum.join(', ')}`);
      break;
    case 'integer':
      if (!Number.isInteger(v) || Math.abs(v as number) > 2 ** 31 - 1) out.push(`${String(v)} is not a 32-bit integer`);
      break;
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) out.push(`${String(v)} is not a finite number`);
      break;
    case 'boolean':
      if (typeof v !== 'boolean') out.push('is not a boolean');
      break;
    case 'date':
      if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) out.push(`"${String(v)}" is not a date (YYYY-MM-DD)`);
      break;
    case 'datetime':
      if (typeof v !== 'string' || !DATETIME.test(v) || Number.isNaN(Date.parse(v))) out.push(`"${String(v)}" is not a UTC datetime`);
      break;
    case 'list':
      if (!Array.isArray(v)) out.push('is not a list');
      else
        for (const item of v) {
          text(item);
          if (typeof item === 'string' && item.includes(LIST_DELIMITER)) out.push(`item "${item}" contains the CSV list delimiter`);
          if (f.enum && !f.enum.includes(item as string)) out.push(`item "${String(item)}" is not one of ${f.enum.join(', ')}`);
        }
      break;
    case 'object':
      if (!isPlain(v)) out.push('is not a JSON object');
      break;
    case 'array':
      if (!Array.isArray(v)) out.push('is not a JSON array');
      break;
  }
  return out;
}

const keyOf = (row: Row, fields: string[]) => JSON.stringify(fields.map(f => row[f]));

export function validate(tables: Tables, src: Inputs): Check[] {
  const checks: Check[] = [];
  const check = (id: string, description: string, problems: string[]) =>
    checks.push({ id, description, passed: problems.length === 0, details: problems.slice(0, 20).concat(problems.length > 20 ? [`… and ${problems.length - 20} more`] : []) });

  // Structure: every table defined, every row exactly its columns, every value its type.
  check(
    'tables-complete',
    'Every defined table is built, and nothing else.',
    [...TABLES.filter(t => !tables[t.name]).map(t => `${t.name} missing`), ...Object.keys(tables).filter(n => !TABLE[n]).map(n => `${n} not defined`)]
  );
  for (const t of TABLES) {
    const rows = tables[t.name] ?? [];
    const names = t.fields.map(f => f.name);
    const problems: string[] = [];
    if (!rows.length) problems.push('no rows');
    rows.forEach((r, n) => {
      const cols = Object.keys(r);
      if (cols.join() !== names.join()) problems.push(`row ${n + 1}: columns ${cols.join()} differ from the schema`);
      for (const f of t.fields) for (const p of cellProblems(f, r[f.name] ?? null)) problems.push(`row ${n + 1} ${f.name} ${p}`);
    });
    check(`schema:${t.name}`, `${t.name}: every row has exactly the schema's columns, types, required values and allowed codes.`, problems);

    const seen = new Set<string>();
    const dup: string[] = [];
    for (const r of rows) {
      const k = keyOf(r, t.primaryKey);
      if (seen.has(k)) dup.push(`duplicate key ${k}`);
      seen.add(k);
    }
    check(`primary-key:${t.name}`, `${t.name}: primary key (${t.primaryKey.join(', ')}) is unique.`, dup);

    for (const fk of t.foreignKeys ?? []) {
      const target = new Set((tables[fk.table] ?? []).map(r => keyOf(r, fk.reference)));
      const missing = rows.filter(r => fk.fields.every(f => r[f] !== null) && !target.has(keyOf(r, fk.fields))).map(r => `${keyOf(r, fk.fields)} not in ${fk.table}`);
      check(`foreign-key:${t.name}.${fk.fields.join('+')}`, `${t.name}.${fk.fields.join(', ')} → ${fk.table}.${fk.reference.join(', ')} resolves.`, [...new Set(missing)]);
    }
  }

  const obs = tables.observations!;
  const ind = new Map(tables.indicators!.map(i => [i.indicator_id, i]));

  check(
    'parity:observations',
    'Observations match the published observations.json one to one: same count, and every value, status, flag, source symbol and dataset copied exactly.',
    (() => {
      const problems: string[] = [];
      if (obs.length !== src.observations.length) problems.push(`${obs.length} rows, ${src.observations.length} published`);
      const byId = new Map(obs.map(o => [o.observation_id, o]));
      for (const o of src.observations) {
        const r = byId.get(obsId(o.i, o.b, o.g, o.p));
        if (!r) {
          problems.push(`${obsId(o.i, o.b, o.g, o.p)} missing`);
          continue;
        }
        const same = r.value === (o.v ?? null) && r.status === o.s && JSON.stringify(r.flags) === JSON.stringify(o.f ?? []) && r.source_symbol === (o.r ?? null) && r.dataset_id === o.d;
        if (!same) problems.push(`${r.observation_id} differs from the published figure`);
      }
      return problems;
    })()
  );

  check(
    'rule:status-value',
    'A value is present exactly when status is ok or zero; zero means the value 0; a source symbol only appears on cells that were not a published number.',
    obs.flatMap(o => {
      const p: string[] = [];
      const valued = (VALUE_STATUSES as readonly string[]).includes(o.status as string);
      if (o.has_value !== valued) p.push(`${o.observation_id}: has_value disagrees with status`);
      if (valued !== (o.value !== null)) p.push(`${o.observation_id}: value ${String(o.value)} with status ${String(o.status)}`);
      if (o.status === 'zero' && o.value !== 0) p.push(`${o.observation_id}: status zero with value ${String(o.value)}`);
      if (o.source_symbol !== null && o.status === 'ok') p.push(`${o.observation_id}: source symbol on a published number`);
      return p;
    })
  );

  check(
    'rule:value-range',
    'Values are not negative, and percentages are at most 100 unless the indicator allows more.',
    obs
      .filter(o => o.value !== null)
      .flatMap(o => {
        const v = o.value as number;
        if (v < 0) return [`${o.observation_id}: negative`];
        if (o.unit === 'percent' && v > 100 && !ind.get(o.indicator_id)?.allow_above_100) return [`${o.observation_id}: ${v}% above 100`];
        return [];
      })
  );

  check(
    'rule:unit-and-derived',
    'Each observation carries its indicator unit, and the flag "derived" appears exactly on the indicators CrimeWatch computes.',
    obs.flatMap(o => {
      const i = ind.get(o.indicator_id);
      const p: string[] = [];
      if (!i) return [`${o.observation_id}: unknown indicator`];
      if (o.unit !== i.unit) p.push(`${o.observation_id}: unit ${String(o.unit)} ≠ ${String(i.unit)}`);
      if ((o.flags as string[]).includes('derived') !== i.is_derived) p.push(`${o.observation_id}: derived flag disagrees with the indicator`);
      return p;
    })
  );

  check(
    'rule:period',
    'Every period is an annual period (YYYY) equal to its year.',
    obs.filter(o => !/^\d{4}$/.test(o.period as string) || Number(o.period) !== o.year).map(o => `${o.observation_id}: period ${String(o.period)}`)
  );

  const bdKeys = new Set(tables.breakdowns!.map(b => `${b.indicator_id}|${b.breakdown_id}`));
  check(
    'foreign-key:observations.indicator_id+breakdown_id',
    'observations (indicator_id, breakdown_id) → breakdowns resolves wherever a breakdown is given.',
    obs.filter(o => o.breakdown_id !== null && !bdKeys.has(`${o.indicator_id}|${o.breakdown_id}`)).map(o => `${o.observation_id}: unknown breakdown`)
  );

  check(
    'trace:dataset-in-indicator',
    "Every observation's source dataset is one its indicator lists.",
    obs.filter(o => !((ind.get(o.indicator_id)?.dataset_ids as string[]) ?? []).includes(o.dataset_id as string)).map(o => `${o.observation_id}: ${String(o.dataset_id)}`)
  );

  check(
    'trace:series-break-flag',
    'Every observation flagged "series-break" falls on a documented break (series_breaks) for its indicator or breakdown and year.',
    (() => {
      const breaks = new Set(tables.series_breaks!.map(b => `${b.indicator_id}|${b.breakdown_id ?? ''}|${b.year}`));
      return obs
        .filter(o => (o.flags as string[]).includes('series-break'))
        .filter(o => !breaks.has(`${o.indicator_id}||${o.year}`) && !breaks.has(`${o.indicator_id}|${o.breakdown_id ?? ''}|${o.year}`))
        .map(o => `${o.observation_id}: no documented break`);
    })()
  );

  check(
    'trace:reconciliations',
    "Every reconciliation names a published observation, from the chosen dataset and with the same value.",
    (() => {
      const byId = new Map(obs.map(o => [o.observation_id, o]));
      return tables.reconciliations!.flatMap(r => {
        const o = byId.get(r.reconciliation_id);
        if (!o) return [`${String(r.reconciliation_id)}: not in observations`];
        return o.dataset_id === r.chosen_dataset_id && o.value === r.value ? [] : [`${String(r.reconciliation_id)}: differs from the published observation`];
      });
    })()
  );

  check(
    'trace:datasets',
    'Every source dataset has a SHA-256 checksum and a retrieval time, and the observation counts per dataset add up to the total.',
    [
      ...tables.datasets!.filter(d => !/^[0-9a-f]{64}$/.test(String(d.sha256))).map(d => `${String(d.dataset_id)}: checksum`),
      ...(tables.datasets!.reduce((n, d) => n + (d.n_observations as number), 0) !== obs.length ? ['dataset counts do not add up'] : []),
    ]
  );

  check(
    'trace:indicator-coverage',
    'Indicator observation counts add up to the total, and every indicator has at least one value.',
    [
      ...(tables.indicators!.reduce((n, i) => n + (i.n_observations as number), 0) !== obs.length ? ['indicator counts do not add up'] : []),
      ...tables.indicators!.filter(i => !(i.n_with_value as number)).map(i => `${String(i.indicator_id)}: no values`),
    ]
  );

  const counts = src.quality.counts ?? {};
  const issues = tables.quality_issues!;
  check(
    'parity:quality',
    'Quality notes match quality.json: same number of warnings and notes.',
    [
      ...(issues.filter(i => i.severity === 'warning').length !== counts.warnings ? [`warnings ${issues.filter(i => i.severity === 'warning').length} ≠ ${counts.warnings}`] : []),
      ...(issues.filter(i => i.severity === 'info').length !== counts.notes ? [`notes ${issues.filter(i => i.severity === 'info').length} ≠ ${counts.notes}`] : []),
      ...(tables.reconciliations!.length !== counts.reconciled ? ['reconciliation count differs'] : []),
    ]
  );

  check(
    'foreign-key:quality_issues.dataset_id',
    'quality_issues.dataset_id names a source dataset or a provisional collection.',
    (() => {
      const known = new Set([...tables.datasets!.map(d => d.dataset_id), 'pnp-statements', 'pdea-statements', 'sws-victimization', 'dahas']);
      return [...new Set(issues.filter(i => !known.has(i.dataset_id)).map(i => `${String(i.dataset_id)} unknown`))];
    })()
  );

  check(
    'rule:provisional-arithmetic',
    'Provisional tier: each computed change matches its two counts, and each provisional-official difference matches its figures (to 0.01 points).',
    [
      ...[...tables.provisional_pnp_statements!, ...tables.provisional_pdea_statements!].flatMap(r => {
        if (r.comparison_value === null || r.computed_change_pct === null) return [];
        const pct = Math.round((((r.value as number) - (r.comparison_value as number)) / (r.comparison_value as number)) * 10000) / 100;
        return Math.abs(pct - (r.computed_change_pct as number)) > 0.01 ? [`${String(r.record_id)}: ${pct} ≠ ${String(r.computed_change_pct)}`] : [];
      }),
      ...tables.provisional_cross_checks!.flatMap(c => {
        const pct = Math.round((((c.provisional_value as number) - (c.official_value as number)) / (c.official_value as number)) * 10000) / 100;
        return Math.abs(pct - (c.difference_pct as number)) > 0.01 ? [`${String(c.measure)} ${String(c.period)}: ${pct} ≠ ${String(c.difference_pct)}`] : [];
      }),
    ]
  );

  check(
    'rule:codelists',
    'Every coded value used in the data has a code-list entry with a label and a definition.',
    (() => {
      const have = new Set(tables.codelists!.map(c => `${c.codelist}|${c.code}`));
      const need = [
        ...obs.map(o => `status|${o.status}`),
        ...obs.flatMap(o => (o.flags as string[]).map(f => `flag|${f}`)),
        ...obs.map(o => `unit|${o.unit}`),
        ...obs.map(o => `geo_level|${o.geo_level}`),
        ...issues.map(i => `severity|${i.severity}`),
        ...tables.places!.map(p => `place_type|${p.place_type}`),
        ...tables.sources!.map(s => `source_status|${s.status}`),
      ];
      return [...new Set(need.filter(k => !have.has(k)))];
    })()
  );

  return checks;
}

// ——— Parquet ———

interface SchemaElement {
  name: string;
  type?: string;
  repetition_type?: string;
  converted_type?: string;
  logical_type?: Json;
  num_children?: number;
}

const UTF8 = { type: 'BYTE_ARRAY', converted_type: 'UTF8', logical_type: { type: 'STRING' } };

export function parquetSchema(t: TableDef): SchemaElement[] {
  const out: SchemaElement[] = [{ name: 'root', num_children: t.fields.length }];
  for (const f of t.fields) {
    const repetition_type = f.required ? 'REQUIRED' : 'OPTIONAL';
    const name = f.name;
    switch (f.type) {
      case 'string':
      case 'object':
      case 'array':
        out.push({ name, ...UTF8, repetition_type });
        break;
      case 'integer':
        out.push({ name, type: 'INT32', repetition_type });
        break;
      case 'number':
        out.push({ name, type: 'DOUBLE', repetition_type });
        break;
      case 'boolean':
        out.push({ name, type: 'BOOLEAN', repetition_type });
        break;
      case 'date':
        out.push({ name, type: 'INT32', converted_type: 'DATE', logical_type: { type: 'DATE' }, repetition_type });
        break;
      case 'datetime':
        out.push({ name, type: 'INT64', converted_type: 'TIMESTAMP_MILLIS', logical_type: { type: 'TIMESTAMP', isAdjustedToUTC: true, unit: 'MILLIS' }, repetition_type });
        break;
      case 'list':
        out.push(
          { name, repetition_type, converted_type: 'LIST', logical_type: { type: 'LIST' }, num_children: 1 },
          { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
          { name: 'element', ...UTF8, repetition_type: 'REQUIRED' }
        );
        break;
    }
  }
  return out;
}

function toParquetValue(f: Field, v: Cell): unknown {
  if (v === null) return null;
  if (f.type === 'date') return new Date(`${v as string}T00:00:00Z`);
  if (f.type === 'datetime') return new Date(v as string);
  if (f.type === 'object' || f.type === 'array') return JSON.stringify(v);
  return v;
}

export function toParquet(t: TableDef, rows: Row[], metadata: Record<string, string>): Uint8Array {
  const buf = parquetWriteBuffer({
    columnData: t.fields.map(f => ({ name: f.name, data: rows.map(r => toParquetValue(f, r[f.name] ?? null)) })),
    schema: parquetSchema(t) as never,
    kvMetadata: Object.entries(metadata).map(([key, value]) => ({ key, value })),
  });
  return new Uint8Array(buf);
}

/** Back from what a Parquet reader returns to the row form used here. */
function fromParquetValue(f: Field, v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (f.type === 'date') return (v as Date).toISOString().slice(0, 10);
  if (f.type === 'datetime') return (v as Date).toISOString();
  if (f.type === 'object' || f.type === 'array') return JSON.parse(v as string);
  if (f.type === 'integer' && typeof v === 'bigint') return Number(v);
  return v as Cell;
}

/** Normalises a datetime to the millisecond form a reader returns. */
const canonical = (f: Field, v: Cell): Cell => (f.type === 'datetime' && typeof v === 'string' ? new Date(v).toISOString() : v);

export async function parquetRoundTrip(t: TableDef, rows: Row[], bytes: Uint8Array): Promise<string[]> {
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const back = (await parquetReadObjects({ file })) as Json[];
  const problems: string[] = [];
  if (back.length !== rows.length) problems.push(`${back.length} rows read, ${rows.length} written`);
  rows.forEach((r, n) => {
    for (const f of t.fields) {
      const a = JSON.stringify(canonical(f, r[f.name] ?? null));
      const b = JSON.stringify(fromParquetValue(f, back[n]?.[f.name]));
      if (a !== b) problems.push(`row ${n + 1} ${f.name}: wrote ${a}, read ${b}`);
    }
  });
  return problems;
}

// ——— CSV (RFC 4180, UTF-8, header row, empty cell = null) ———

function csvText(f: Field, v: Cell): string {
  if (v === null) return '';
  switch (f.type) {
    case 'list':
      return (v as string[]).join(LIST_DELIMITER);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'object':
    case 'array':
      return JSON.stringify(v);
    default:
      return String(v);
  }
}
const quote = (s: string) => (/[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s);

export function toCsv(t: TableDef, rows: Row[]): string {
  const lines = [t.fields.map(f => f.name).join(',')];
  for (const r of rows) lines.push(t.fields.map(f => quote(csvText(f, r[f.name] ?? null))).join(','));
  return `${lines.join('\n')}\n`;
}

export function parseCsv(text: string): { header: string[]; rows: string[][]; records: Record<string, string>[] } {
  const all: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      all.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    all.push(row);
  }
  const [header = [], ...rows] = all;
  return { header, rows, records: rows.map(r => Object.fromEntries(header.map((h, n) => [h, r[n] ?? '']))) };
}

function fromCsvText(f: Field, s: string): Cell {
  if (s === '') return f.type === 'list' ? [] : null;
  switch (f.type) {
    case 'integer':
    case 'number':
      return Number(s);
    case 'boolean':
      return s === 'true';
    case 'list':
      return s.split(LIST_DELIMITER);
    case 'object':
    case 'array':
      return JSON.parse(s);
    default:
      return s;
  }
}

export function csvRoundTrip(t: TableDef, rows: Row[], text: string): string[] {
  const { header, rows: back } = parseCsv(text);
  const problems: string[] = [];
  if (header.join() !== t.fields.map(f => f.name).join()) problems.push('header differs from the schema');
  if (back.length !== rows.length) problems.push(`${back.length} rows read, ${rows.length} written`);
  rows.forEach((r, n) => {
    t.fields.forEach((f, k) => {
      const a = JSON.stringify(r[f.name] ?? null);
      const b = JSON.stringify(fromCsvText(f, back[n]?.[k] ?? ''));
      if (a !== b) problems.push(`row ${n + 1} ${f.name}: wrote ${a}, read ${b}`);
    });
  });
  return problems;
}
