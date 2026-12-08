/**
 * Curated tier: figures entered by hand from provisional statements,
 * surveys and independent monitoring. They are validated as strictly as the
 * official tables, but kept in their own structures and never merged with
 * official observations. Every check here is pure and unit-tested.
 */
import type { Observation, QaIssue } from '../../src/lib/types.ts';

export interface Period {
  start: string | null;
  end: string | null;
  label: string;
}

export interface CuratedSource {
  outlet: string;
  headline: string;
  url: string;
  published: string;
  attributedTo: string;
  retrieved: string;
  notes?: string;
}

export interface PnpRecord {
  id: string;
  type: string | null;
  period: Period;
  value: number;
  comparison: { period: Period; value: number | null; statedDifference?: number };
  statedChangePct: number | null;
  efficiency?: { clearancePct?: number; solutionPct?: number; regionsWithDecrease?: number };
  source: string;
  /** Other reports that print the same figures for the same period (corroboration, never a second record). */
  alsoReportedBy?: string[];
  /** Added by the build. */
  computedChangePct?: number | null;
  flags?: string[];
}

/** A statement that was read and deliberately not recorded, with the reason, so it is not re-added later. */
export interface ReviewedStatement {
  url: string;
  outlet: string;
  published: string;
  period: Period;
  /** no-counts: a percentage without counts; all-crimes-no-counts: the same, for index and non-index crimes together; approximate-counts: only rough bounds. */
  reason: 'no-counts' | 'all-crimes-no-counts' | 'approximate-counts';
  note: string;
}

export interface PnpFile {
  dataset: { id: string; title: string; tier: string; publisher: string; definition: string; caveats: string[] };
  records: PnpRecord[];
  sources: Record<string, CuratedSource>;
  reviewed?: ReviewedStatement[];
}

/** The PNP's eight focus crimes, with the ids the official breakdowns use. */
export const FOCUS_TYPES = ['murder', 'homicide', 'physical-injury', 'rape', 'robbery', 'theft', 'carnapping-mv', 'carnapping-mc'] as const;

/** Official series that PDEA year-end statements give provisional figures for (PSY Table 17.16). */
export const PDEA_INDICATORS = ['drug_operations', 'drug_arrests'] as const;

export interface PdeaRecord {
  id: string;
  indicator: (typeof PDEA_INDICATORS)[number];
  period: Period;
  value: number;
  comparison: { period: Period; value: number | null };
  statedChangePct: number | null;
  source: string;
  /** The earlier statement the comparison figure first appeared in, where it was read there too. */
  comparisonSource?: string;
  /** Added by the build. */
  computedChangePct?: number | null;
  flags?: string[];
}

export interface PdeaFile {
  dataset: { id: string; title: string; tier: string; publisher: string; definition: string; caveats: string[] };
  records: PdeaRecord[];
  sources: Record<string, CuratedSource>;
}

export interface SwsFile {
  dataset: { id: string; title: string; tier: string; publisher: string; method: string; marginOfError: { national: number; area: number }; caveats: string[] };
  areas: string[];
  areaLabels: Record<string, string>;
  measures: Record<string, { label: string; unit: string; definition?: string }>;
  rounds: { id: string; label: string; fieldwork: string | null; source: string }[];
  values: ({ measure: string; round: string } & Record<string, number | string>)[];
  sources: Record<string, CuratedSource>;
}

export interface DahasFile {
  dataset: { id: string; title: string; tier: string; publisher: string; method: string; caveats: string[] };
  years: {
    year: string;
    killings: number;
    byStateAgents?: number;
    byUnidentified?: number;
    byNonState?: number;
    byUnknown?: number;
    source: string;
    revisedValue?: number;
    revisedSource?: string;
  }[];
  sources: Record<string, CuratedSource>;
}

export interface CrossCheck {
  /** Which provisional collection the figure comes from. */
  collection: 'pnp-statements' | 'pdea-statements';
  measure: string;
  period: string;
  provisional: number;
  provisionalSource: string;
  official: number;
  officialDataset: string;
  differencePct: number;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const issue = (rule: string, severity: QaIssue['severity'], dataset: string, message: string, period?: string, params?: QaIssue['params']): QaIssue => ({
  rule,
  severity,
  dataset,
  ...(period ? { period } : {}),
  message,
  ...(params ? { params } : {}),
});
/** A reporting period as message parameters: its dates, so it can be written out in any language. */
const periodParams = (p: { start: string | null; end: string | null; label: string }) => ({ start: p.start ?? '', end: p.end ?? '', label: p.label });

export function checkSources(dataset: string, sources: Record<string, CuratedSource>, used: string[]): QaIssue[] {
  const out: QaIssue[] = [];
  for (const id of new Set(used)) {
    const s = sources[id];
    if (!s) {
      out.push(issue('curated-source-missing', 'error', dataset, `Source "${id}" is referenced but not defined.`));
      continue;
    }
    if (!/^https:\/\//.test(s.url)) out.push(issue('curated-source-url', 'error', dataset, `Source "${id}" needs an https URL.`));
    if (!ISO.test(s.published) || !ISO.test(s.retrieved)) out.push(issue('curated-source-date', 'error', dataset, `Source "${id}" needs ISO publication and retrieval dates.`));
    if (!s.attributedTo) out.push(issue('curated-source-attribution', 'error', dataset, `Source "${id}" must say who the figures are attributed to.`));
  }
  return out;
}

const pct = (a: number, b: number) => Math.round(((a - b) / b) * 10000) / 100;
const samePeriod = (a: Period, b: Period) => a.start === b.start && a.end === b.end && a.start !== null;
/** Every report a record's figures were read in. */
const reportsOf = (r: Pick<PnpRecord, 'source' | 'alsoReportedBy'>) => [r.source, ...(r.alsoReportedBy ?? [])];
const periodOk = (p: Period) => !!p.start && !!p.end && ISO.test(p.start) && ISO.test(p.end) && p.start <= p.end;
/** One figure a report printed: a record's reported value, or the earlier value it was compared with. */
interface Figure {
  record: PnpRecord;
  type: string | null;
  period: Period;
  value: number;
}

/** Statements read and not recorded: each needs a link, a date and a reason. */
export function checkReviewed(dataset: string, reviewed: ReviewedStatement[] = []): QaIssue[] {
  const out: QaIssue[] = [];
  for (const r of reviewed) {
    if (!/^https:\/\//.test(r.url)) out.push(issue('curated-source-url', 'error', dataset, `Reviewed statement ${r.url} needs an https URL.`));
    if (!ISO.test(r.published)) out.push(issue('curated-source-date', 'error', dataset, `Reviewed statement ${r.url} needs an ISO publication date.`));
    if (!['no-counts', 'all-crimes-no-counts', 'approximate-counts'].includes(r.reason)) out.push(issue('curated-field', 'error', dataset, `Reviewed statement ${r.url}: unknown reason ${r.reason}.`));
  }
  return out;
}

/**
 * Validate provisional PNP statements. Never changes a value: adds the
 * computed change and flags, and returns issues for the quality report.
 */
export function validatePnp(file: PnpFile): QaIssue[] {
  const ds = file.dataset.id;
  const out = [...checkSources(ds, file.sources, file.records.flatMap(reportsOf)), ...checkReviewed(ds, file.reviewed)];
  const ids = new Set<string>();
  for (const r of file.records) {
    r.flags = [];
    if (ids.has(r.id)) out.push(issue('curated-duplicate-id', 'error', ds, `Duplicate record id ${r.id}.`));
    ids.add(r.id);
    if (r.type !== null && !(FOCUS_TYPES as readonly string[]).includes(r.type))
      out.push(issue('curated-type', 'error', ds, `${r.id}: unknown crime type ${r.type}; use one of ${FOCUS_TYPES.join(', ')}.`));
    const also = r.alsoReportedBy ?? [];
    if (also.includes(r.source) || new Set(also).size !== also.length)
      out.push(issue('curated-field', 'error', ds, `${r.id}: alsoReportedBy must list other reports, once each.`));
    if (!Number.isInteger(r.value) || r.value < 0) out.push(issue('curated-value', 'error', ds, `${r.id}: value must be a non-negative whole number.`));
    if (!r.period.start || !r.period.end || !ISO.test(r.period.start) || !ISO.test(r.period.end) || r.period.start > r.period.end)
      out.push(issue('curated-period', 'error', ds, `${r.id}: period needs valid start and end dates.`));
    // The earlier figure is held to the same rules as the reported one.
    const cmp = r.comparison;
    if (cmp.value !== null && (!Number.isInteger(cmp.value) || cmp.value < 0))
      out.push(issue('curated-value', 'error', ds, `${r.id}: comparison value must be a non-negative whole number or null.`));
    if ((cmp.period.start !== null || cmp.period.end !== null) && !periodOk(cmp.period))
      out.push(issue('curated-period', 'error', ds, `${r.id}: the comparison period needs valid start and end dates, or neither when the report gives none.`));
    if (cmp.statedDifference !== undefined) {
      if (!Number.isInteger(cmp.statedDifference)) out.push(issue('curated-value', 'error', ds, `${r.id}: the stated difference must be a whole number.`));
      else if (cmp.value !== null && r.value - cmp.value !== cmp.statedDifference)
        out.push(issue('curated-field', 'error', ds, `${r.id}: the stated difference (${cmp.statedDifference}) does not match the counts (${r.value} − ${cmp.value}).`));
    }

    const base = r.comparison.value;
    r.computedChangePct = base ? pct(r.value, base) : null;
    if (r.statedChangePct !== null && r.computedChangePct !== null && Math.abs(r.statedChangePct - r.computedChangePct) > 0.6) {
      r.flags.push('stated-change-mismatch');
      out.push(
        issue(
          'stated-change-mismatch',
          'warning',
          ds,
          `${r.period.label}: the report states ${r.statedChangePct}% but its own counts (${r.value.toLocaleString('en-PH')} vs ${base!.toLocaleString('en-PH')}) give ${r.computedChangePct}%.`,
          r.period.label,
          { ...periodParams(r.period), stated: r.statedChangePct, value: r.value.toLocaleString('en-PH'), base: base!.toLocaleString('en-PH'), computed: r.computedChangePct }
        )
      );
    }
  }

  // Every figure a report prints: the reported one, and the earlier one it is
  // compared with (a later report's "same period last year" is a figure too).
  const figures: Figure[] = file.records.flatMap(r => [
    { record: r, type: r.type, period: r.period, value: r.value },
    ...(r.comparison.value !== null ? [{ record: r, type: r.type, period: r.comparison.period, value: r.comparison.value }] : []),
  ]);
  const flag = (r: PnpRecord, f: string) => {
    if (!r.flags!.includes(f)) r.flags!.push(f);
  };

  // Conflicting figures for the same crime type and period.
  for (let i = 0; i < figures.length; i++) {
    for (let j = i + 1; j < figures.length; j++) {
      const a = figures[i]!;
      const b = figures[j]!;
      if (a.record !== b.record && a.type === b.type && samePeriod(a.period, b.period) && a.value !== b.value) {
        flag(a.record, 'conflicting-reports');
        flag(b.record, 'conflicting-reports');
        out.push(
          issue(
            'conflicting-reports',
            'warning',
            ds,
            `${a.period.label}: two different totals were reported — ${a.value.toLocaleString('en-PH')} (${file.sources[a.record.source]?.outlet}, ${file.sources[a.record.source]?.published}) and ${b.value.toLocaleString('en-PH')} (${file.sources[b.record.source]?.outlet}, ${file.sources[b.record.source]?.published}). Neither is shown as correct.`,
            a.period.label,
            {
              ...periodParams(a.period),
              a: a.value.toLocaleString('en-PH'),
              outletA: file.sources[a.record.source]?.outlet ?? '',
              dateA: file.sources[a.record.source]?.published ?? '',
              b: b.value.toLocaleString('en-PH'),
              outletB: file.sources[b.record.source]?.outlet ?? '',
              dateB: file.sources[b.record.source]?.published ?? '',
            }
          )
        );
      }
    }
  }

  // Sub-periods that exactly tile a longer period must add up to it. Earlier
  // figures count too: a report's "July–September last year" must equal the
  // months other reports gave for those three months last year.
  const totals = file.records.filter(r => r.type === null);
  const totalFigures = figures.filter(f => f.type === null && periodOk(f.period));
  for (const whole of totalFigures) {
    const parts = totalFigures.filter(
      p => p !== whole && p.period.start! >= whole.period.start! && p.period.end! <= whole.period.end! && !samePeriod(p.period, whole.period)
    );
    const byPeriod = new Map<string, Figure[]>();
    for (const p of parts) byPeriod.set(`${p.period.start}|${p.period.end}`, [...(byPeriod.get(`${p.period.start}|${p.period.end}`) ?? []), p]);
    const periods = [...byPeriod.keys()].map(k => k.split('|') as [string, string]).sort((x, y) => x[0].localeCompare(y[0]));
    if (periods.length < 2 || periods[0]![0] !== whole.period.start || periods.at(-1)![1] !== whole.period.end) continue;
    let tiles = true;
    for (let k = 1; k < periods.length; k++) {
      const prevEnd = new Date(periods[k - 1]![1] + 'T00:00:00Z');
      prevEnd.setUTCDate(prevEnd.getUTCDate() + 1);
      if (prevEnd.toISOString().slice(0, 10) !== periods[k]![0]) tiles = false;
    }
    if (!tiles) continue;
    // Try every combination of reported values for the parts.
    let sums = [0];
    for (const key of periods.map(p => p.join('|'))) sums = sums.flatMap(s => byPeriod.get(key)!.map(r => s + r.value));
    if (!sums.includes(whole.value)) {
      flag(whole.record, 'subperiods-do-not-add-up');
      out.push(
        issue(
          'subperiods-do-not-add-up',
          'warning',
          ds,
          `${whole.period.label} is reported as ${whole.value.toLocaleString('en-PH')}, but the reported figures for its parts add up to ${[...new Set(sums)].map(s => s.toLocaleString('en-PH')).join(' or ')}.`,
          whole.period.label,
          { ...periodParams(whole.period), value: whole.value.toLocaleString('en-PH'), sums: [...new Set(sums)].map(s => s.toLocaleString('en-PH')).join('|') }
        )
      );
    }
  }

  // Crime types reported for a period cannot exceed that period's total.
  // Types and total are compared when one report prints both (a total
  // corroborated by another outlet counts as printed there too).
  for (const whole of totals) {
    const wholeReports = reportsOf(whole);
    const types = file.records.filter(r => r.type !== null && samePeriod(r.period, whole.period) && reportsOf(r).some(s => wholeReports.includes(s)));
    if (types.length < 2) continue;
    const sum = types.reduce((a, r) => a + r.value, 0);
    const base = whole.comparison.value;
    if (base !== null && types.every(r => r.comparison.value !== null && samePeriod(r.comparison.period, whole.comparison.period))) {
      const baseSum = types.reduce((a, r) => a + r.comparison.value!, 0);
      if (baseSum > base)
        out.push(issue('types-exceed-total', 'warning', ds, `${whole.comparison.period.label}: crime types add up to more than the reported total.`, whole.comparison.period.label));
    }
    if (sum > whole.value) out.push(issue('types-exceed-total', 'warning', ds, `${whole.period.label}: crime types add up to more than the reported total.`, whole.period.label));
    else if (sum < whole.value)
      out.push(
        issue(
          'types-incomplete',
          'info',
          ds,
          `${whole.period.label}: the crime types reported add up to ${sum.toLocaleString('en-PH')} of ${whole.value.toLocaleString('en-PH')}; the rest (${(whole.value - sum).toLocaleString('en-PH')}) was not broken down in the report.`,
          whole.period.label,
          { ...periodParams(whole.period), sum: sum.toLocaleString('en-PH'), total: whole.value.toLocaleString('en-PH'), rest: (whole.value - sum).toLocaleString('en-PH') }
        )
      );
  }
  return out;
}

/** Map PNP statement crime types to official breakdown ids. */
const OFFICIAL_TYPE: Record<string, string> = {
  murder: 'murder',
  homicide: 'homicide',
  'physical-injury': 'physical-injury',
  rape: 'rape',
  robbery: 'robbery',
  theft: 'theft',
  'carnapping-mv': 'carnapping-mv',
  'carnapping-mc': 'carnapping-mc',
};

/**
 * Compare full-year figures restated in provisional statements with the
 * official yearbook figures for the same year. Differences are expected —
 * the yearbook captures data as of a cut-off date — and are published.
 */
export function crossCheckPnp(file: PnpFile, official: Observation[]): CrossCheck[] {
  const out: CrossCheck[] = [];
  const find = (i: string, p: string, b?: string) => official.find(o => o.i === i && o.g === 'PH' && o.p === p && (o.b ?? '') === (b ?? '') && o.v !== null);
  for (const r of file.records) {
    const candidates: { period: Period; value: number | null }[] = [{ period: r.period, value: r.value }, r.comparison];
    for (const c of candidates) {
      const y = c.period.start?.slice(0, 4);
      if (!y || c.value === null || c.period.start !== `${y}-01-01` || c.period.end !== `${y}-12-31`) continue;
      if (out.some(x => x.measure === (r.type ?? 'total') && x.period === y)) continue;
      let officialValue: number | undefined;
      let officialDataset: string | undefined;
      if (r.type === null) {
        // Focus crimes are the eight index crimes without special complex
        // crimes, so compare like with like.
        const index = find('poi_index', y);
        const complex = find('poi_by_type', y, 'special-complex');
        if (index && complex) {
          officialValue = index.v! - complex.v!;
          officialDataset = `${index.d} (index crimes less special complex crimes)`;
        }
      } else if (OFFICIAL_TYPE[r.type]) {
        const o = find('poi_by_type', y, OFFICIAL_TYPE[r.type]);
        if (o) {
          officialValue = o.v!;
          officialDataset = o.d;
        }
      }
      if (officialValue === undefined || !officialDataset) continue;
      out.push({
        collection: 'pnp-statements',
        measure: r.type ?? 'total',
        period: y,
        provisional: c.value,
        provisionalSource: r.source,
        official: officialValue,
        officialDataset,
        differencePct: pct(c.value, officialValue),
      });
    }
  }
  return out;
}

export function validateSws(file: SwsFile): QaIssue[] {
  const ds = file.dataset.id;
  const out = checkSources(ds, file.sources, file.rounds.map(r => r.source));
  const rounds = new Set(file.rounds.map(r => r.id));
  const seen = new Set<string>();
  for (const v of file.values) {
    const key = `${v.measure}|${v.round}`;
    if (seen.has(key)) out.push(issue('curated-duplicate', 'error', ds, `Duplicate value for ${key}.`));
    seen.add(key);
    if (!file.measures[v.measure]) out.push(issue('curated-measure', 'error', ds, `Unknown measure ${v.measure}.`));
    if (!rounds.has(v.round)) out.push(issue('curated-round', 'error', ds, `Unknown survey round ${v.round}.`));
    for (const a of file.areas) {
      const x = v[a];
      if (x === undefined) continue;
      if (typeof x !== 'number' || x < 0 || x > 100) out.push(issue('curated-percent', 'error', ds, `${key} ${a}: must be a percentage.`));
    }
    for (const k of Object.keys(v)) if (!['measure', 'round', ...file.areas].includes(k)) out.push(issue('curated-field', 'error', ds, `${key}: unknown field ${k}.`));
  }
  // A component cannot exceed the total it belongs to.
  const get = (m: string, r: string) => file.values.find(v => v.measure === m && v.round === r)?.national as number | undefined;
  for (const r of rounds) {
    for (const [part, whole] of [
      ['property', 'any_common'],
      ['physical_violence', 'any_common'],
      ['street_robbery', 'property'],
      ['break_ins', 'property'],
    ] as const) {
      const a = get(part, r);
      const b = get(whole, r);
      if (a !== undefined && b !== undefined && a > b)
        out.push(issue('survey-part-exceeds-whole', 'warning', ds, `${r}: ${part} (${a}%) exceeds ${whole} (${b}%).`, r));
    }
  }
  return out;
}

export function validateDahas(file: DahasFile): QaIssue[] {
  const ds = file.dataset.id;
  const out = checkSources(ds, file.sources, file.years.flatMap(y => [y.source, ...(y.revisedSource ? [y.revisedSource] : [])]));
  for (const y of file.years) {
    const parts = [y.byStateAgents, y.byUnidentified, y.byNonState, y.byUnknown];
    if (parts.every(p => p !== undefined)) {
      const sum = parts.reduce((a, b) => a! + b!, 0)!;
      if (sum !== y.killings) out.push(issue('perpetrator-sum', 'warning', ds, `${y.year}: perpetrator groups add up to ${sum}, not ${y.killings}.`, y.year));
    }
    if (y.revisedValue !== undefined && y.revisedValue !== y.killings)
      out.push(
        issue(
          'revised-count',
          'info',
          ds,
          `${y.year}: reported as ${y.killings} in one Dahas publication and ${y.revisedValue} in a later one. Both are shown.`,
          y.year,
          { year: y.year, first: y.killings, revised: y.revisedValue }
        )
      );
  }
  return out;
}

/**
 * Validate provisional PDEA year-end statements. Never changes a value: adds
 * the computed change and flags, and returns issues for the quality report.
 */
export function validatePdea(file: PdeaFile): QaIssue[] {
  const ds = file.dataset.id;
  const out = checkSources(ds, file.sources, file.records.flatMap(r => [r.source, ...(r.comparisonSource ? [r.comparisonSource] : [])]));
  const ids = new Set<string>();
  for (const r of file.records) {
    r.flags = [];
    if (ids.has(r.id)) out.push(issue('curated-duplicate-id', 'error', ds, `Duplicate record id ${r.id}.`));
    ids.add(r.id);
    if (!(PDEA_INDICATORS as readonly string[]).includes(r.indicator))
      out.push(issue('curated-indicator', 'error', ds, `${r.id}: indicator must be one of ${PDEA_INDICATORS.join(', ')}.`));
    if (!Number.isInteger(r.value) || r.value < 0) out.push(issue('curated-value', 'error', ds, `${r.id}: value must be a non-negative whole number.`));
    const base = r.comparison.value;
    if (base !== null && (!Number.isInteger(base) || base < 0)) out.push(issue('curated-value', 'error', ds, `${r.id}: comparison value must be a non-negative whole number.`));
    if (!periodOk(r.period) || !periodOk(r.comparison.period)) out.push(issue('curated-period', 'error', ds, `${r.id}: periods need valid start and end dates.`));
    r.computedChangePct = base ? pct(r.value, base) : null;
    if (r.statedChangePct !== null && r.computedChangePct !== null && Math.abs(r.statedChangePct - r.computedChangePct) > 0.6) {
      r.flags.push('stated-change-mismatch');
      out.push(
        issue('stated-change-mismatch', 'warning', ds, `${r.period.label}: the report states ${r.statedChangePct}% but its own counts (${r.value.toLocaleString('en-PH')} vs ${base!.toLocaleString('en-PH')}) give ${r.computedChangePct}%.`, r.period.label, {
          ...periodParams(r.period),
          stated: r.statedChangePct,
          value: r.value.toLocaleString('en-PH'),
          base: base!.toLocaleString('en-PH'),
          computed: r.computedChangePct,
        })
      );
    }
  }
  for (let i = 0; i < file.records.length; i++)
    for (let j = i + 1; j < file.records.length; j++) {
      const a = file.records[i]!;
      const b = file.records[j]!;
      if (a.indicator === b.indicator && samePeriod(a.period, b.period) && a.value !== b.value) {
        a.flags!.push('conflicting-reports');
        b.flags!.push('conflicting-reports');
        out.push(
          issue('conflicting-reports', 'warning', ds, `${a.period.label}: two different totals were reported — ${a.value.toLocaleString('en-PH')} (${file.sources[a.source]?.outlet}, ${file.sources[a.source]?.published}) and ${b.value.toLocaleString('en-PH')} (${file.sources[b.source]?.outlet}, ${file.sources[b.source]?.published}). Neither is shown as correct.`, a.period.label, {
            ...periodParams(a.period),
            a: a.value.toLocaleString('en-PH'),
            outletA: file.sources[a.source]?.outlet ?? '',
            dateA: file.sources[a.source]?.published ?? '',
            b: b.value.toLocaleString('en-PH'),
            outletB: file.sources[b.source]?.outlet ?? '',
            dateB: file.sources[b.source]?.published ?? '',
          })
        );
      }
    }
  return out;
}

/**
 * Compare full-year figures in PDEA statements with the official yearbook
 * (PSY Table 17.16) for the same year and series, wherever both exist.
 */
export function crossCheckPdea(file: PdeaFile, official: Observation[]): CrossCheck[] {
  const out: CrossCheck[] = [];
  for (const r of file.records) {
    const candidates = [
      { period: r.period, value: r.value as number | null, source: r.source },
      { period: r.comparison.period, value: r.comparison.value, source: r.comparisonSource ?? r.source },
    ];
    for (const c of candidates) {
      const y = c.period.start?.slice(0, 4);
      if (!y || c.value === null || c.period.start !== `${y}-01-01` || c.period.end !== `${y}-12-31`) continue;
      if (out.some(x => x.measure === r.indicator && x.period === y)) continue;
      const o = official.find(x => x.i === r.indicator && x.g === 'PH' && x.p === y && !x.b && x.v !== null);
      if (!o) continue;
      out.push({ collection: 'pdea-statements', measure: r.indicator, period: y, provisional: c.value, provisionalSource: c.source, official: o.v!, officialDataset: o.d, differencePct: pct(c.value, o.v!) });
    }
  }
  return out;
}
