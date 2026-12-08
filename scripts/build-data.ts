/**
 * Build: data/raw (archived source files) -> validated, published data.
 *
 *   1. Transform every archived table into canonical observations.
 *   2. Check structure, reclassify undisaggregated nils, reconcile tables
 *      that publish the same figure, and derive per-100,000 rates.
 *   3. Flag series breaks and unexplained changes; check internal logic.
 *   4. Write the static data API (public/data/v1), downloads (CSV/JSON),
 *      the map geometry, and the bundle the site renders from.
 *
 * Deterministic and offline: it reads only files committed to the repo.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodePx, isRevisedNote, parsePx, symbolMeanings } from './lib/px.ts';
import { checkRawFile, rawFilePath } from './lib/raw-files.ts';
import { RAW_DIR, readJson, registry, ROOT, writeJson, writeText } from './lib/io.ts';
import {
  applyCategoryStarts,
  applySeriesBreaks,
  checkComponentSums,
  checkLogic,
  checkPrecision,
  checkPublishedRates,
  checkRegionalSums,
  checkSchema,
  completeness,
  flagLargeChanges,
  markNegrosStructure,
  reclassifyUndisaggregated,
  reconcile,
  type SeriesBreak,
} from './lib/validate.ts';
import { makeGeoResolver, type RegionRegistry } from './transforms/common.ts';
import { PSA_TRANSFORMS, TYPE_BREAKDOWNS } from './transforms/psa.ts';
import { midYearPopulation, transformCensus } from './transforms/census.ts';
import { checkNicths, NICTHS_SYMBOLS, nicthsNotes, transformNicths, type ParsedRow } from './transforms/nicths.ts';
import { checkComplaintTotals, checkPnpAcgFigures, transformTranscription, type Transcription } from './transforms/doj-ooc.ts';
import { readXlsx } from './lib/xlsx.ts';
import {
  crossCheckPdea,
  crossCheckPnp,
  validateDahas,
  validatePdea,
  validatePnp,
  validateSws,
  type DahasFile,
  type PdeaFile,
  type PnpFile,
  type SwsFile,
} from './lib/curated.ts';
import type { Breakdown, DatasetMeta, Flag, Indicator, Observation, QaIssue } from '../src/lib/types.ts';
import enStrings from '../src/i18n/en.json' with { type: 'json' };

/** Catalogue text used in quality messages, so each message and its translation share one source. */
const en = enStrings as Record<string, string>;

const OUT = resolve(ROOT, 'public', 'data', 'v1');
const GEN = resolve(ROOT, 'src', 'generated');
const PXWEB_API = 'https://openstat.psa.gov.ph/PXWeb/api/v1/en/DB/';
const DATA_VERSION = '1';

interface DatasetEntry {
  id: string;
  kind: string;
  path?: string;
  title: string;
  table: string;
  publisher: string;
  originator: string;
  originSystem: string;
  geography: string;
  frequency: string;
  webUrl: string;
  license?: string;
  indicator?: string;
  country?: string;
  url?: string;
  /** Files archived by hand (kinds manual-xlsx and manual-pdf), relative to data/raw. */
  file?: string;
  /** Hand transcription of a PDF, relative to data/transcribed. */
  transcription?: string;
  units?: string;
  sourceLine?: string;
  release?: { title: string; reference: string; date: string };
  released?: string;
  /** The date a point-in-time table describes (e.g. jail population as of 30 June 2025). */
  referenceDate?: string;
}

const regionsReg = registry<RegionRegistry>('regions');
const { indicators: indicatorList } = registry<{ indicators: Indicator[] }>('indicators');
const { datasets: datasetList } = registry<{ datasets: DatasetEntry[] }>('datasets');
const { breaks } = registry<{ breaks: SeriesBreak[] }>('series-breaks');
const taxonomy = registry<Record<string, unknown>>('taxonomy');
const sources = registry<Record<string, unknown>>('sources');

const indicators = new Map(indicatorList.map(i => [i.id, i]));
const geo = makeGeoResolver(regionsReg);
const mappedRegions = regionsReg.regions.filter(r => r.mapped).map(r => r.psgc);
const allRegions = regionsReg.regions.map(r => r.psgc);

const observations: Observation[] = [];
const breakdowns: Breakdown[] = [...TYPE_BREAKDOWNS];
const issues: QaIssue[] = [];
const skipped: { dataset: string; label: string; reason: string }[] = [];
const datasetMeta: DatasetMeta[] = [];
const nicthsRows: Record<string, ParsedRow[]> = {};
const transcriptions: Record<string, Transcription> = {};

function provenance(id: string) {
  const p = resolve(RAW_DIR, 'provenance', `${id}.json`);
  if (!existsSync(p)) throw new Error(`No archived snapshot for ${id}. Run \`npm run data:ingest\` first.`);
  return readJson<{ url: string; retrievedAt: string; sha256: string; bytes?: number; sourceLastUpdated: string | null }>(p);
}

/** PX "20260324 08:00" -> "2026-03-24" */
function pxDate(s: string | null): string | null {
  const m = s && /^(\d{4})(\d{2})(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s;
}

// ---------------------------------------------------------------- 1. transform
let census: ReturnType<typeof transformCensus> | null = null;

for (const d of datasetList) {
  const prov = provenance(d.id);
  // The archived file must be byte for byte what the source served.
  issues.push(...checkRawFile(d.id, readFileSync(resolve(RAW_DIR, rawFilePath(d))), prov));
  const base = {
    id: d.id,
    kind: d.kind,
    title: d.title,
    table: d.table,
    publisher: d.publisher,
    originator: d.originator,
    originSystem: d.originSystem,
    geography: d.geography,
    frequency: d.frequency,
    webUrl: d.webUrl,
    ...(d.license ? { license: d.license } : {}),
    retrievedAt: prov.retrievedAt,
    sha256: prov.sha256,
  };

  if (d.kind === 'pxweb') {
    const px = parsePx(decodePx(readFileSync(resolve(RAW_DIR, 'psa-openstat', `${d.id}.px`))));
    let produced: Observation[] = [];
    if (d.id === 'census-population') {
      census = transformCensus(px, geo);
      produced = census.observations;
    } else {
      const t = PSA_TRANSFORMS[d.id];
      if (!t) throw new Error(`No transform registered for ${d.id}`);
      const r = t({ id: d.id, px, geo });
      produced = r.observations;
      breakdowns.push(...r.breakdowns);
      skipped.push(...r.skipped.map(s => ({ dataset: d.id, ...s })));
    }
    observations.push(...produced);
    datasetMeta.push({
      ...base,
      apiUrl: PXWEB_API + d.path,
      notes: px.notes,
      sourceLine: px.source,
      units: px.units,
      sourceLastUpdated: pxDate(px.lastUpdated),
      sourceNextUpdate: pxDate(px.nextUpdate),
      symbols: symbolMeanings(px.notes),
      ...(px.valueNotes.length ? { valueNotes: px.valueNotes } : {}),
      ...(d.referenceDate ? { referenceDate: d.referenceDate } : {}),
      periods: [...new Set(produced.map(o => o.p))].sort(),
      observations: produced.length,
    });
    // A table that marks figures as revised must have them flagged.
    if (px.valueNotes.some(n => isRevisedNote(n.note)) && !produced.some(o => o.f?.includes('revised')))
      issues.push({ rule: 'revised-not-carried', severity: 'error', dataset: d.id, message: 'The table marks figures as revised ("[r]"), but no observation from it carries the revised flag. Map the note in its transform.' });
    // No figure more precise than the table publishes (computed figures aside).
    if (px.decimals !== null) issues.push(...checkPrecision(produced, px.decimals, d.id));
  } else if (d.kind === 'worldbank') {
    const [meta, rows] = readJson<[{ lastupdated: string }, { date: string; value: number | null }[]]>(
      resolve(RAW_DIR, 'world-bank', `${d.id}.json`)
    );
    const produced: Observation[] = rows
      .filter(r => r.value !== null)
      .map(r => ({ i: 'homicide_rate_unodc', g: 'PH', p: r.date, v: Math.round(r.value! * 100) / 100, s: 'ok' as const, d: d.id }));
    observations.push(...produced);
    datasetMeta.push({
      ...base,
      apiUrl: `https://api.worldbank.org/v2/country/${d.country}/indicator/${d.indicator}?format=json`,
      notes:
        'Years for which the World Bank API returns no value are not published here; they are shown as not available. Source: UNODC International Homicide Statistics database.',
      sourceLine: 'UNODC International Homicide Statistics database, via World Bank World Development Indicators',
      units: 'per 100,000 people',
      sourceLastUpdated: meta.lastupdated,
      sourceNextUpdate: null,
      symbols: {},
      periods: produced.map(o => o.p).sort(),
      observations: produced.length,
    });
  } else if (d.kind === 'manual-xlsx') {
    // PSA NICTHS tables, downloaded by hand (psa.gov.ph blocks automated download).
    const sheets = readXlsx(readFileSync(resolve(RAW_DIR, d.file!)));
    const r = transformNicths(d.id, sheets, geo);
    nicthsRows[d.id] = r.rows;
    observations.push(...r.observations);
    breakdowns.push(...r.breakdowns);
    skipped.push(...r.skipped.map(s => ({ dataset: d.id, ...s })));
    const notes = nicthsNotes(d.id, sheets);
    datasetMeta.push({
      ...base,
      apiUrl: '',
      notes: notes.notes,
      sourceLine: notes.sourceLine,
      units: d.units!,
      sourceLastUpdated: d.release?.date ?? null,
      sourceNextUpdate: null,
      symbols: NICTHS_SYMBOLS,
      periods: [...new Set(r.observations.map(o => o.p))].sort(),
      observations: r.observations.length,
    });
  } else if (d.kind === 'manual-pdf') {
    // DOJ reports: figures transcribed by hand from the archived PDF.
    const t = readJson<Transcription>(resolve(ROOT, 'data', 'transcribed', d.transcription!));
    if (t.dataset !== d.id) throw new Error(`${d.transcription} is for ${t.dataset}, not ${d.id}`);
    transcriptions[d.id] = t;
    const r = transformTranscription(t);
    observations.push(...r.observations);
    breakdowns.push(...r.breakdowns);
    issues.push(...r.issues);
    datasetMeta.push({
      ...base,
      apiUrl: '',
      notes: '',
      sourceLine: d.sourceLine!,
      units: d.units!,
      sourceLastUpdated: d.released ?? null,
      sourceNextUpdate: null,
      symbols: {},
      periods: [...new Set(r.observations.map(o => o.p))].sort(),
      observations: r.observations.length,
    });
  } else if (d.kind === 'file') {
    datasetMeta.push({
      ...base,
      apiUrl: d.url!,
      notes:
        'Simplified (0.1%) boundaries for the 17 regions in the PSGC 4th quarter 2023 vintage, matching how police statistics report regions through 2024.',
      sourceLine: 'NAMRIA and PSA via OCHA COD-AB; TopoJSON build by faeldon/philippines-json-maps',
      units: 'geometry',
      sourceLastUpdated: null,
      sourceNextUpdate: null,
      symbols: {},
      periods: [],
      observations: 0,
    });
  } else {
    throw new Error(`Unknown dataset kind "${d.kind}" for ${d.id}`);
  }
}
if (!census) throw new Error('Census population dataset missing');
issues.push(...checkNicths(nicthsRows));

// ------------------------------------------------------------- 2. structure
issues.push(...checkSchema(observations, indicators));
issues.push(...applyCategoryStarts(observations, breaks));
issues.push(...reclassifyUndisaggregated(observations, indicators));
const { kept, reconciliations, issues: recIssues } = reconcile(observations, indicators);
issues.push(...recIssues);

for (const c of census.checks) {
  if (c.published !== c.reaggregated)
    issues.push({
      rule: 'population-reaggregation',
      severity: 'warning',
      dataset: 'census-population',
      geo: c.geo,
      period: c.year,
      message: `NIR population ${c.published} differs from the sum of transferred provinces ${c.reaggregated}.`,
    });
}

// Derived per-100,000 rates and the population base behind them.
const RATE_OF: Record<string, string> = {
  poi_total: 'poi_rate',
  poi_index: 'poi_index_rate',
  poi_nonindex: 'poi_nonindex_rate',
  all_incidents: 'all_incidents_rate',
};
const natSeries: Record<string, number> = {};
for (const o of census.observations) if (o.g === 'PH' && o.v !== null) natSeries[o.p] = o.v;
const derived: Observation[] = [];
const baseSeen = new Set<string>();
for (const o of kept) {
  const target = RATE_OF[o.i];
  if (!target || o.b) continue;
  const series = o.g === 'PH' ? natSeries : census.pnpStructure[o.g];
  if (!series) continue;
  const pop = midYearPopulation(series, Number(o.p));
  if (!pop) continue;
  const flags: Flag[] = ['derived'];
  if (pop.estimated) flags.push('population-estimated');
  if (o.g === '0600000000' || o.g === '0700000000') flags.push('regional-structure-pre-2024');
  const hasVal = o.s === 'ok' || o.s === 'zero';
  derived.push({
    i: target,
    g: o.g,
    p: o.p,
    v: hasVal ? Math.round((o.v! / pop.value) * 100_000 * 10) / 10 : null,
    s: o.s,
    d: o.d,
    f: flags,
  });
  const bk = `${o.g}|${o.p}`;
  if (!baseSeen.has(bk)) {
    baseSeen.add(bk);
    derived.push({ i: 'population_base', g: o.g, p: o.p, v: pop.value, s: 'ok', d: 'census-population', f: [...flags] });
  }
}
const published = [...kept, ...derived];

// ----------------------------------------------------------- 3. QA and flags
applySeriesBreaks(published, breaks);
markNegrosStructure(published);
issues.push(...flagLargeChanges(published, indicators));
issues.push(...checkLogic(published));
issues.push(...checkComponentSums(published, breakdowns));
issues.push(...checkPublishedRates(published));
issues.push(
  ...checkRegionalSums(published, indicators, allRegions, {
    'psy-17-12': en['qa.explain.psy-17-12']!,
    'psy-17-10': en['qa.explain.psy-17-10']!,
    'psy-17-6': '',
  })
);
issues.push(...checkComplaintTotals(published), ...checkPnpAcgFigures(published));
const complete = completeness(published, indicatorList, mappedRegions);

// ------------------------------------------------- curated tier (2025–2026)
// Provisional statements, surveys and independent monitoring, entered by hand
// with citations. Validated here, published separately, never merged.
const CURATED = resolve(ROOT, 'data', 'curated');
const pnp = readJson<PnpFile>(resolve(CURATED, 'pnp-statements.json'));
const sws = readJson<SwsFile>(resolve(CURATED, 'sws-victimization.json'));
const dahas = readJson<DahasFile>(resolve(CURATED, 'dahas.json'));
const pdea = readJson<PdeaFile>(resolve(CURATED, 'pdea-statements.json'));
issues.push(...validatePnp(pnp), ...validateSws(sws), ...validateDahas(dahas), ...validatePdea(pdea));
const crossChecks = [...crossCheckPnp(pnp, published), ...crossCheckPdea(pdea, published)];
for (const c of crossChecks)
  issues.push({
    rule: c.collection === 'pdea-statements' ? 'pdea-vs-official' : 'provisional-vs-official',
    severity: 'info',
    dataset: c.collection,
    indicator: c.measure,
    period: c.period,
    message: `For ${c.period}, ${c.collection === 'pdea-statements' ? "PDEA's year-end statement" : 'a PNP statement'} gives ${c.provisional.toLocaleString('en-PH')} (${en[`qa.measure.${c.measure}`] ?? c.measure}); the official yearbook gives ${c.official.toLocaleString('en-PH')} (${c.differencePct > 0 ? '+' : ''}${c.differencePct}%). Figures can differ because the yearbook uses records as of a cut-off date, while a later statement may include cases recorded afterwards.`,
    params: {
      period: c.period,
      provisional: c.provisional.toLocaleString('en-PH'),
      measure: c.measure,
      official: c.official.toLocaleString('en-PH'),
      diff: `${c.differencePct > 0 ? '+' : ''}${c.differencePct}`,
    },
  });
const curated = { pnp, sws, dahas, pdea, crossChecks };

const errors = issues.filter(i => i.severity === 'error');
if (errors.length) {
  for (const e of errors.slice(0, 30)) console.error(`✗ [${e.rule}] ${e.dataset ?? ''} ${e.indicator ?? ''} ${e.geo ?? ''} ${e.period ?? ''}: ${e.message}`);
  console.error(`\n${errors.length} error(s). Nothing was published.`);
  process.exit(1);
}

// Sort for stable diffs: indicator, breakdown, geo (PH first), period.
const geoRank = (g: string) => (g === 'PH' ? '0' : '1' + g);
published.sort((a, b) =>
  a.i.localeCompare(b.i) || (a.b ?? '').localeCompare(b.b ?? '') || geoRank(a.g).localeCompare(geoRank(b.g)) || a.p.localeCompare(b.p)
);
for (const dm of datasetMeta) dm.observations = published.filter(o => o.d === dm.id).length;

// ----------------------------------------------------------------- 4. output
if (existsSync(OUT)) rmSync(OUT, { recursive: true });
const generatedAt = new Date().toISOString();
const geoName = (g: string) => (g === 'PH' ? 'Philippines' : regionsReg.regions.find(r => r.psgc === g)?.name ?? g);
const bdLabel = new Map(breakdowns.map(b => [`${b.indicator}|${b.id}`, b.label]));
const dsById = new Map(datasetMeta.map(d => [d.id, d]));

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const CSV_HEADER = [
  'indicator',
  'indicator_label',
  'breakdown',
  'breakdown_label',
  'geo_code',
  'geo_name',
  'period',
  'value',
  'unit',
  'status',
  'flags',
  'source_symbol',
  'dataset',
  'dataset_title',
  'source',
  'source_url',
];
function toCsv(rows: Observation[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const o of rows) {
    const ind = indicators.get(o.i)!;
    const ds = dsById.get(o.d);
    lines.push(
      [
        o.i,
        ind.label,
        o.b ?? '',
        o.b ? bdLabel.get(`${o.i}|${o.b}`) ?? '' : '',
        o.g,
        geoName(o.g),
        o.p,
        o.v,
        ind.unit,
        o.s,
        (o.f ?? []).join(';'),
        o.r ?? '',
        o.d,
        ds?.title ?? '',
        ds?.sourceLine ?? '',
        ds?.webUrl ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}

writeJson(resolve(OUT, 'observations.json'), published, false);
writeText(resolve(OUT, 'observations.csv'), toCsv(published));
for (const d of datasetMeta) {
  const rows = published.filter(o => o.d === d.id);
  if (!rows.length) continue;
  writeText(resolve(OUT, 'datasets', `${d.id}.csv`), toCsv(rows));
  writeJson(resolve(OUT, 'datasets', `${d.id}.json`), { dataset: d, observations: rows });
}

// Places: full directory download and a compact search index.
const regionName = (code: string) => regionsReg.regions.find(r => r.psgc === code)?.name ?? code;
const placeName = new Map(census.places.map(p => [p.slug, p.name]));
writeText(
  resolve(OUT, 'population.csv'),
  [
    'slug,name,type,region_code,region_name,parent,pop_2010,pop_2015,pop_2020,pop_2024,growth_2020_2024_pct',
    ...census.places.map(p =>
      [p.slug, p.name, p.type, p.region, regionName(p.region), p.parent ? placeName.get(p.parent) : '', p.pop['2010'], p.pop['2015'], p.pop['2020'], p.pop['2024'], p.pop['growth20_24']]
        .map(csvCell)
        .join(',')
    ),
  ].join('\n') + '\n'
);
writeJson(
  resolve(OUT, 'places-index.json'),
  census.places.map(p => ({
    s: p.slug,
    n: p.name,
    t: p.type,
    r: p.region,
    ...(p.parent ? { pa: placeName.get(p.parent) } : {}),
    pop: p.pop['2024'] ?? null,
  })),
  false
);

const qaSummary = {
  generatedAt,
  counts: {
    observations: published.length,
    errors: 0,
    warnings: issues.filter(i => i.severity === 'warning').length,
    notes: issues.filter(i => i.severity === 'info').length,
    reconciled: reconciliations.length,
    sourceDisagreements: reconciliations.filter(r => !r.agree).length,
  },
  issues,
  reconciliations,
  completeness: complete,
  skipped,
};
writeJson(resolve(OUT, 'quality.json'), qaSummary);
writeJson(resolve(OUT, 'indicators.json'), indicatorList);
writeJson(resolve(OUT, 'regions.json'), regionsReg);
writeJson(resolve(OUT, 'breakdowns.json'), breakdowns);
writeJson(resolve(OUT, 'taxonomy.json'), taxonomy);
writeJson(resolve(OUT, 'sources.json'), sources);
writeJson(resolve(OUT, 'series-breaks.json'), breaks);

// Curated tier downloads.
writeJson(resolve(OUT, 'curated.json'), { generatedAt, ...curated });
writeText(
  resolve(OUT, 'curated', 'pnp-statements.csv'),
  [
    'id,crime_type,period_label,period_start,period_end,value,comparison_label,comparison_start,comparison_end,comparison_value,stated_change_pct,computed_change_pct,flags,outlet,headline,url,published,attributed_to,also_reported_by',
    ...pnp.records.map(r => {
      const s = pnp.sources[r.source]!;
      return [
        r.id,
        r.type ?? 'all focus crimes',
        r.period.label,
        r.period.start,
        r.period.end,
        r.value,
        r.comparison.period.label,
        r.comparison.period.start,
        r.comparison.period.end,
        r.comparison.value,
        r.statedChangePct,
        r.computedChangePct,
        (r.flags ?? []).join(';'),
        s.outlet,
        s.headline,
        s.url,
        s.published,
        s.attributedTo,
        (r.alsoReportedBy ?? []).map(id => pnp.sources[id]!.url).join(' '),
      ]
        .map(csvCell)
        .join(',');
    }),
  ].join('\n') + '\n'
);
writeText(
  resolve(OUT, 'curated', 'pdea-statements.csv'),
  [
    'id,indicator,indicator_label,period_label,period_start,period_end,value,comparison_label,comparison_start,comparison_end,comparison_value,stated_change_pct,computed_change_pct,flags,outlet,headline,url,published,attributed_to,comparison_source_url',
    ...pdea.records.map(r => {
      const s = pdea.sources[r.source]!;
      return [
        r.id,
        r.indicator,
        indicators.get(r.indicator)?.label ?? '',
        r.period.label,
        r.period.start,
        r.period.end,
        r.value,
        r.comparison.period.label,
        r.comparison.period.start,
        r.comparison.period.end,
        r.comparison.value,
        r.statedChangePct,
        r.computedChangePct,
        (r.flags ?? []).join(';'),
        s.outlet,
        s.headline,
        s.url,
        s.published,
        s.attributedTo,
        r.comparisonSource ? pdea.sources[r.comparisonSource]!.url : '',
      ]
        .map(csvCell)
        .join(',');
    }),
  ].join('\n') + '\n'
);
writeText(
  resolve(OUT, 'curated', 'sws-victimization.csv'),
  [
    'measure,measure_label,unit,round,round_label,fieldwork,area,value_pct,margin_of_error_pts,source_url',
    ...sws.values.flatMap(v =>
      sws.areas
        .filter(a => typeof v[a] === 'number')
        .map(a => {
          const round = sws.rounds.find(r => r.id === v.round)!;
          const m = sws.measures[v.measure]!;
          return [v.measure, m.label, m.unit, v.round, round.label, round.fieldwork, sws.areaLabels[a], v[a], a === 'national' ? sws.dataset.marginOfError.national : sws.dataset.marginOfError.area, sws.sources[round.source]!.url]
            .map(csvCell)
            .join(',');
        })
    ),
  ].join('\n') + '\n'
);
writeText(
  resolve(OUT, 'curated', 'dahas.csv'),
  [
    'year,reported_drug_related_killings,by_state_agents,by_unidentified,by_non_state,by_unknown,revised_value,source_url',
    ...dahas.years.map(y =>
      [y.year, y.killings, y.byStateAgents, y.byUnidentified, y.byNonState, y.byUnknown, y.revisedValue, dahas.sources[y.source]!.url].map(csvCell).join(',')
    ),
  ].join('\n') + '\n'
);

// Hand transcriptions, with the page each figure was read from.
for (const [id, t] of Object.entries(transcriptions)) writeJson(resolve(OUT, 'transcribed', `${id}.json`), t);

// Compact bundle for the interactive dashboard (no breakdowns).
const dashboardObs = published.filter(o => !o.b && o.i !== 'population');
writeJson(
  resolve(OUT, 'dashboard.json'),
  {
    generatedAt,
    indicators: indicatorList.filter(i => !i.breakdowns),
    regions: regionsReg.regions.map(({ aliases: _a, ...r }) => r),
    observations: dashboardObs,
    completeness: complete,
    seriesBreaks: breaks,
    issues: issues.filter(i => i.severity === 'warning' && !/^\[/.test(i.message)),
    datasets: datasetMeta.map(d => ({ id: d.id, title: d.title, table: d.table, webUrl: d.webUrl, sourceLine: d.sourceLine, sourceLastUpdated: d.sourceLastUpdated, retrievedAt: d.retrievedAt })),
    // Drill-down below the region: provinces and highly urbanised cities.
    // The official crime tables stop at the region, so these carry
    // population only, never a crime figure.
    places: census.places
      .filter(p => p.type === 'province' || p.type === 'huc' || p.type === 'special-geographic-area')
      .map(p => ({ s: p.slug, n: p.name, t: p.type, r: p.region, pop: p.pop['2024'] ?? null })),
  },
  false
);

// Map geometry: keep only what the map needs.
const topo = readJson<{ type: string; transform: unknown; arcs: unknown; objects: Record<string, { type: string; geometries: { type: string; arcs: unknown; id?: unknown; properties?: Record<string, unknown> }[] }> }>(
  resolve(RAW_DIR, 'files', 'boundaries-regions-2023.json')
);
const obj = Object.values(topo.objects)[0]!;
writeJson(
  resolve(ROOT, 'public', 'geo', 'regions.topo.json'),
  {
    type: topo.type,
    transform: topo.transform,
    arcs: topo.arcs,
    objects: {
      regions: {
        type: obj.type,
        geometries: obj.geometries.map(g => ({ type: g.type, arcs: g.arcs, id: String(g.id).padStart(10, '0') })),
      },
    },
  },
  false
);

const manifest = {
  name: 'CrimeWatch open data',
  version: DATA_VERSION,
  generatedAt,
  license:
    'Figures are reproduced from public sources and remain subject to their terms; cite the original publisher shown on each dataset. Platform-derived figures (flag "derived") are released under CC BY 4.0.',
  files: {
    observations: ['/data/v1/observations.json', '/data/v1/observations.csv'],
    datasets: datasetMeta.filter(d => d.observations > 0).map(d => `/data/v1/datasets/${d.id}.csv`),
    /** The same per-table figures as JSON, each with its dataset metadata. */
    datasetBundles: datasetMeta.filter(d => d.observations > 0).map(d => `/data/v1/datasets/${d.id}.json`),
    population: '/data/v1/population.csv',
    placesIndex: '/data/v1/places-index.json',
    /** Compact bundle used by the interactive dashboard (no breakdowns). */
    dashboard: '/data/v1/dashboard.json',
    quality: '/data/v1/quality.json',
    indicators: '/data/v1/indicators.json',
    regions: '/data/v1/regions.json',
    taxonomy: '/data/v1/taxonomy.json',
    sources: '/data/v1/sources.json',
    breakdowns: '/data/v1/breakdowns.json',
    seriesBreaks: '/data/v1/series-breaks.json',
    geometry: '/geo/regions.topo.json',
    curated: ['/data/v1/curated.json', '/data/v1/curated/pnp-statements.csv', '/data/v1/curated/pdea-statements.csv', '/data/v1/curated/sws-victimization.csv', '/data/v1/curated/dahas.csv'],
    /** Figures transcribed by hand from PDF reports, with the page each was read from. */
    transcribed: Object.keys(transcriptions).map(id => `/data/v1/transcribed/${id}.json`),
  },
  datasets: datasetMeta,
};
writeJson(resolve(OUT, 'manifest.json'), manifest);

// Bundle for static page generation.
writeJson(
  resolve(GEN, 'site.json'),
  {
    generatedAt,
    version: DATA_VERSION,
    indicators: indicatorList,
    regions: regionsReg.regions,
    breakdowns,
    taxonomy,
    sources,
    datasets: datasetMeta,
    seriesBreaks: breaks,
    observations: published,
    quality: { counts: qaSummary.counts, issues, completeness: complete, skipped, reconciliations },
    curated,
  },
  false
);
writeJson(resolve(GEN, 'places.json'), census.places, false);

// ------------------------------------------------------------------- report
const w = qaSummary.counts;
console.log(`Published ${w.observations} observations from ${datasetMeta.length} datasets and ${census.places.length} places.`);
console.log(`QA: ${w.warnings} warning(s), ${w.notes} note(s); ${w.reconciled} figures reconciled across tables (${w.sourceDisagreements} disagreement(s)).`);
for (const i of issues.filter(x => x.severity === 'warning')) console.log(`  ! [${i.rule}] ${i.indicator ?? ''} ${i.geo ?? ''} ${i.period ?? ''} ${i.message}`);
