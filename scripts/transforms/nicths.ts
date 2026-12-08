/**
 * PSA 2024 National Information and Communications Technology Household
 * Survey (NICTHS): the four cybersecurity tables released on 16 June 2026
 * (PSA Reference No. 2026-184). The tables are Excel workbooks on
 * psa.gov.ph, archived by hand under data/raw/psa-web/.
 *
 * Each table is read by the exact header text and row labels it carries, so
 * a changed layout stops the build instead of being misread. A "*" in a
 * percentage column is PSA's mark for "based on fewer than 25 unweighted
 * cases and has been suppressed": it becomes not_available, never zero, even
 * where the table prints "0" in the count column beside it.
 */
import type { Breakdown, Flag, QaIssue, Status } from '../../src/lib/types.ts';
import { formatDecimals, type CellValue, type Sheet } from '../lib/xlsx.ts';
import { roundDecimal } from '../lib/round.ts';
import { cleanLabel, emptyResult, obs, type TransformResult } from './common.ts';

type GeoResolver = (label: string) => string | null;

export const NICTHS_PERIOD = '2024';
export const SUPPRESSED = '*';
export const NICTHS_SYMBOLS: Record<string, string> = {
  [SUPPRESSED]: 'Indicates that a figure is based on fewer than 25 unweighted cases and has been suppressed.',
};

export type Dimension = 'residence' | 'sex' | 'age' | 'education';

/** Section headings in the tables, and the population group each introduces. */
const SECTIONS: Record<string, Dimension> = {
  'type of residence': 'residence',
  sex: 'sex',
  'age group': 'age',
  'highest grade completed': 'education',
};

/** Every population group the tables publish, with each label the tables use for it. */
export const GROUPS: { id: string; dimension: Dimension; label: string; labels: string[] }[] = [
  { id: 'urban', dimension: 'residence', label: 'Urban', labels: ['Urban'] },
  { id: 'rural', dimension: 'residence', label: 'Rural', labels: ['Rural'] },
  {
    id: 'residence-not-classified',
    dimension: 'residence',
    label: 'Not yet classified as urban or rural',
    labels: ['Not Yet Classified**', 'Not Yet Classified'],
  },
  { id: 'male', dimension: 'sex', label: 'Male', labels: ['Male'] },
  { id: 'female', dimension: 'sex', label: 'Female', labels: ['Female'] },
  { id: 'age-10-14', dimension: 'age', label: 'Aged 10–14', labels: ['Age 10 - 14', 'Aged 10 - 14'] },
  { id: 'age-15-24', dimension: 'age', label: 'Aged 15–24', labels: ['Age 15 - 24', 'Aged 15 - 24'] },
  { id: 'age-25-34', dimension: 'age', label: 'Aged 25–34', labels: ['Age 25 - 34', 'Aged 25 - 34'] },
  { id: 'age-35-44', dimension: 'age', label: 'Aged 35–44', labels: ['Age 35 - 44', 'Aged 35 - 44'] },
  { id: 'age-45-54', dimension: 'age', label: 'Aged 45–54', labels: ['Age 45 - 54', 'Aged 45 - 54'] },
  { id: 'age-55-64', dimension: 'age', label: 'Aged 55–64', labels: ['Age 55 - 64', 'Aged 55 - 64'] },
  { id: 'age-65-74', dimension: 'age', label: 'Aged 65–74', labels: ['Age 65 - 74', 'Aged 65 - 74'] },
  { id: 'age-75-plus', dimension: 'age', label: 'Aged 75 and over', labels: ['Age 75 and over', 'Aged 75 and over'] },
  { id: 'age-not-reported', dimension: 'age', label: 'Age not reported', labels: ['Age not reported'] },
  { id: 'education-primary', dimension: 'education', label: 'Primary education or lower', labels: ['Primary education or lower'] },
  { id: 'education-lower-secondary', dimension: 'education', label: 'Lower secondary education', labels: ['Lower secondary education'] },
  {
    id: 'education-upper-secondary',
    dimension: 'education',
    label: 'Upper secondary or post-secondary non-tertiary',
    labels: ['Upper secondary or post-secondary non-tertiary'],
  },
  {
    id: 'education-tertiary',
    dimension: 'education',
    label: 'Tertiary or post-tertiary education',
    labels: ['Tertiary or post-tertiary education'],
  },
];

/** Types of incident in Table 3b. */
export const INCIDENT_TYPES: { id: string; label: string; header: string }[] = [
  { id: 'sms-fraud', label: 'SMS fraud', header: 'Victim of SMS Fraud' },
  { id: 'hacking', label: 'Hacking', header: 'Victim of Hacking' },
  { id: 'phishing', label: 'Phishing', header: 'Victim of Phishing' },
  { id: 'cyberbullying', label: 'Cyberbullying or cyber libel', header: 'Victim of Cyber Bullying/Cyber Libel' },
];

interface ShareColumn {
  col: number;
  /** Header text the column must carry (row 4 of the sheet). */
  header: string;
  indicator: string;
  breakdown?: string;
  /** Column holding the count the share is computed from, if the table publishes it. */
  part?: number;
}

export interface TableSpec {
  sheet: string;
  /** Header text of the base column (row 3, column B): the population the shares are of. */
  base: string;
  shares: ShareColumn[];
  /** Indicator for the population groups (residence, sex, age, education), or null when they are not published here. */
  byGroup: string | null;
}

export const NICTHS_TABLES: Record<string, TableSpec> = {
  'nicths-2024-t1': {
    sheet: 'T1',
    base: 'Total Number of Individuals Aged 10 Years and Over',
    shares: [{ col: 3, header: 'Percent', indicator: 'cyber_awareness', part: 2 }],
    byGroup: 'cyber_awareness_by_group',
  },
  'nicths-2024-t2': {
    sheet: 'T2',
    base: 'Number of Individuals Aged 10 Years and Over Who Used an ICT Device',
    shares: [{ col: 3, header: 'Percent', indicator: 'cyber_incidents', part: 2 }],
    byGroup: 'cyber_incidents_by_group',
  },
  'nicths-2024-t3a': {
    sheet: 'T3a',
    base: 'Number of Individuals 10 Years and Over Who Experienced Any',
    shares: [{ col: 3, header: 'Percent', indicator: 'cyber_reported', part: 2 }],
    byGroup: 'cyber_reported_by_group',
  },
  'nicths-2024-t3b': {
    sheet: 'T3b',
    base: 'Number of Individuals 10 Years and Over Who Experienced Any Cybersecurity Incidents',
    shares: INCIDENT_TYPES.map((t, k) => ({ col: 2 + k, header: t.header, indicator: 'cyber_incident_types', breakdown: t.id })),
    byGroup: null,
  },
};

/** One row of a table as published: the base (in thousands) and each share. */
export interface ParsedRow {
  label: string;
  /** 'PH' or a PSGC region code; absent for population groups. */
  g?: string;
  group?: string;
  base: number;
  /** Count behind each share (in thousands), by column, or null where the table marks it suppressed. */
  parts: Record<number, number | null>;
  shares: Record<number, Share>;
}

/** A share as published (v, to the printed decimals), with the workbook's full value for checks. */
export interface Share {
  v: number | null;
  s: Status;
  r?: string;
  /** The value the workbook stores, before rounding to the printed decimals. */
  exact?: number;
}

const norm = (s: string) => cleanLabel(s).toLowerCase();
const text = (v: CellValue | undefined) => (v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());

/** Region labels carry trailing footnote numbers ("BARMM 2") and spaces. */
export const areaLabel = (label: string) => cleanLabel(label.replace(/\s+\d+\s*$/, ''));

/**
 * A share as the table prints it. The workbooks store more digits than they
 * show (1.9489… is printed as 1.9 by the cell's number format, #,##0.0), so
 * the share is published to the decimals of its own cell's format, as PSA
 * prints it, and the full value is kept only for the consistency checks.
 * Publishing more digits would let a second rounding change the figure
 * (1.95 shown to one decimal reads 2.0, against PSA's 1.9).
 */
function shareValue(cell: CellValue | undefined, format: string | undefined, ctx: string): Share {
  if (typeof cell === 'number') {
    const places = format === undefined ? null : formatDecimals(format);
    if (places === null) throw new Error(`${ctx}: the share has no fixed number format (${JSON.stringify(format)}), so its printed precision is unknown.`);
    return cell === 0 ? { v: 0, s: 'zero', exact: 0 } : { v: roundDecimal(cell, places), s: 'ok', exact: cell };
  }
  if (cell === SUPPRESSED) return { v: null, s: 'not_available', r: SUPPRESSED };
  throw new Error(`${ctx}: unexpected percentage cell ${JSON.stringify(cell)}.`);
}

/** Read a table into rows, checking its headers, labels and cell types. */
export function parseNicthsTable(id: string, sheets: Sheet[], geo: GeoResolver): ParsedRow[] {
  const spec = NICTHS_TABLES[id];
  if (!spec) throw new Error(`No NICTHS table spec for ${id}`);
  const sheet = sheets.find(s => s.name === spec.sheet);
  if (!sheet) throw new Error(`${id}: sheet "${spec.sheet}" not found (found ${sheets.map(s => s.name).join(', ')}).`);
  const cell = (r: number, c: number) => sheet.rows.get(r)?.get(c);
  if (!text(cell(3, 1)).startsWith(spec.base)) throw new Error(`${id}: base column header changed: ${JSON.stringify(text(cell(3, 1)))}`);
  for (const s of spec.shares)
    if (!text(cell(4, s.col)).startsWith(s.header)) throw new Error(`${id}: column ${s.col} header changed: ${JSON.stringify(text(cell(4, s.col)))}`);

  const rows: ParsedRow[] = [];
  let dimension: Dimension | null = null;
  for (const r of [...sheet.rows.keys()].sort((a, b) => a - b)) {
    if (r <= 4) continue;
    const raw = text(cell(r, 0));
    // Rows without a label hold no figure the table attributes to anyone
    // (Table 2 has a stray "0" beside its residence block).
    if (!raw) continue;
    // Footnotes end the table.
    if (/^(\*|notes?:|source:|¹|\d+\.\s)/i.test(raw)) break;
    const section = SECTIONS[raw.toLowerCase()];
    if (section) {
      dimension = section;
      continue;
    }
    const ctx = `${id} row ${r} "${raw}"`;
    const row: Omit<ParsedRow, 'base' | 'parts' | 'shares'> = { label: raw };
    if (dimension === null) {
      const g = geo(areaLabel(raw));
      if (!g) throw new Error(`${ctx}: unknown geography.`);
      row.g = g;
    } else {
      const group = GROUPS.find(x => x.dimension === dimension && x.labels.some(l => norm(l) === norm(raw)));
      if (!group) throw new Error(`${ctx}: unknown ${dimension} group.`);
      row.group = group.id;
    }
    const base = cell(r, 1);
    if (typeof base !== 'number') throw new Error(`${ctx}: base is not a number (${JSON.stringify(base)}).`);
    const shares: ParsedRow['shares'] = {};
    const parts: ParsedRow['parts'] = {};
    for (const s of spec.shares) {
      shares[s.col] = shareValue(cell(r, s.col), sheet.formats?.get(r)?.get(s.col), `${ctx} column ${s.col}`);
      if (s.part === undefined) continue;
      const p = cell(r, s.part);
      if (typeof p === 'number') parts[s.col] = p;
      // PSA prints a text "0" beside a suppressed share: no count is given.
      else if (shares[s.col]!.r === SUPPRESSED && (p === '0' || p === SUPPRESSED)) parts[s.col] = null;
      else throw new Error(`${ctx}: count in column ${s.part} is not a number (${JSON.stringify(p)}).`);
    }
    rows.push({ ...row, base, parts, shares });
  }
  if (!rows.some(x => x.g === 'PH')) throw new Error(`${id}: no national row.`);
  return rows;
}

const PRE_2024_REGIONS = new Set(['0600000000', '0700000000']);

export function transformNicths(id: string, sheets: Sheet[], geo: GeoResolver): TransformResult & { rows: ParsedRow[] } {
  const spec = NICTHS_TABLES[id]!;
  const rows = parseNicthsTable(id, sheets, geo);
  const out = emptyResult();
  for (const row of rows) {
    for (const s of spec.shares) {
      const val = row.shares[s.col]!;
      if (row.g) {
        // Survey regions follow the 17-region structure: the Negros Island
        // Region's provinces are still counted under Regions VI and VII.
        const flags: Flag[] = PRE_2024_REGIONS.has(row.g) ? ['regional-structure-pre-2024'] : [];
        out.observations.push(obs({ i: s.indicator, ...(s.breakdown ? { b: s.breakdown } : {}), g: row.g, p: NICTHS_PERIOD, d: id }, val, flags));
      } else if (spec.byGroup) {
        out.observations.push(obs({ i: spec.byGroup, b: row.group!, g: 'PH', p: NICTHS_PERIOD, d: id }, val));
      }
    }
  }
  if (spec.byGroup) {
    const present = new Set(rows.map(r => r.group).filter(Boolean));
    out.breakdowns.push(
      ...GROUPS.filter(g => present.has(g.id)).map(
        (g, k): Breakdown => ({ id: g.id, indicator: spec.byGroup!, label: g.label, dimension: g.dimension, order: k + 1 })
      )
    );
  } else {
    out.breakdowns.push(
      ...INCIDENT_TYPES.map((t, k): Breakdown => ({ id: t.id, indicator: 'cyber_incident_types', label: t.label, category: 'cybercrime', order: k + 1 }))
    );
    if (rows.some(r => r.group))
      out.skipped.push({
        label: 'Types of incident by type of residence, sex, age group and highest grade completed',
        reason:
          'Published by PSA in the same table. Each figure combines a type of incident with a population group, a two-way breakdown the platform does not yet publish; national and regional figures by type are published.',
      });
  }
  return { ...out, rows };
}

/**
 * Checks across the four tables. Each share must match the counts printed
 * beside it; the regions must add up to the national figure; and the tables
 * that describe the same people must agree on how many they are.
 */
export function checkNicths(tables: Record<string, ParsedRow[]>): QaIssue[] {
  const issues: QaIssue[] = [];
  const where = (r: ParsedRow) => (r.g ? { geo: r.g } : {});
  for (const [id, rows] of Object.entries(tables)) {
    const spec = NICTHS_TABLES[id]!;
    for (const s of spec.shares) {
      if (s.part === undefined) continue;
      for (const r of rows) {
        const share = r.shares[s.col]!;
        const part = r.parts[s.col];
        if (share.v === null || part === null || part === undefined || r.base <= 0) continue;
        const computed = (part / r.base) * 100;
        // Against the workbook's full value: the published one is rounded to the printed decimals.
        if (Math.abs(computed - (share.exact ?? share.v)) <= 0.01) continue;
        issues.push({
          rule: 'survey-share-mismatch',
          severity: 'warning',
          dataset: id,
          indicator: r.g ? s.indicator : spec.byGroup ?? s.indicator,
          ...where(r),
          period: NICTHS_PERIOD,
          message: `${r.label}: the published share is ${share.v}%, but the counts in the same table give ${computed.toFixed(2)}%.`,
          params: { row: r.label, published: share.v, computed: computed.toFixed(2) },
        });
      }
      // Regional counts should add up to the national count, unless a
      // regional count is suppressed.
      const regions = rows.filter(r => r.g && r.g !== 'PH');
      const nat = rows.find(r => r.g === 'PH')!;
      const sums: [string, number, number | null | undefined][] = [
        ['base', regions.reduce((a, r) => a + r.base, 0), nat.base],
        ...(regions.every(r => typeof r.parts[s.col] === 'number')
          ? [['part', regions.reduce((a, r) => a + (r.parts[s.col] as number), 0), nat.parts[s.col]] as [string, number, number | null | undefined]]
          : []),
      ];
      for (const [what, sum, national] of sums) {
        if (typeof national !== 'number' || national === 0 || Math.abs(sum - national) / national <= 0.005) continue;
        issues.push({
          rule: 'survey-regional-sum',
          severity: 'warning',
          dataset: id,
          indicator: s.indicator,
          period: NICTHS_PERIOD,
          message: `Regional estimates sum to ${sum.toFixed(3)} thousand, against ${national} thousand for the Philippines.`,
          params: { sum: sum.toFixed(3), national, column: what === 'base' ? 1 : s.part! },
        });
      }
    }
  }
  // Tables 3a and 3b are about the people Table 2 counts as having experienced
  // an incident; Table 2's ICT users are a subset of Table 1's population.
  const key = (r: ParsedRow) => r.g ?? `group:${r.group}`;
  const experienced = new Map((tables['nicths-2024-t2'] ?? []).map(r => [key(r), r.parts[3]]));
  const population = new Map((tables['nicths-2024-t1'] ?? []).map(r => [key(r), r.base]));
  for (const id of ['nicths-2024-t3a', 'nicths-2024-t3b']) {
    for (const r of tables[id] ?? []) {
      const e = experienced.get(key(r));
      if (typeof e !== 'number' || Math.abs(e - r.base) < 0.0005) continue;
      issues.push({
        rule: 'survey-base-disagreement',
        severity: 'warning',
        dataset: id,
        ...where(r),
        period: NICTHS_PERIOD,
        message: `${r.label}: this table gives ${r.base} thousand people who experienced an incident; Table 2 gives ${e} thousand.`,
        params: { row: r.label, value: r.base, other: e },
      });
    }
  }
  for (const r of tables['nicths-2024-t2'] ?? []) {
    const pop = population.get(key(r));
    if (typeof pop !== 'number' || r.base <= pop) continue;
    issues.push({
      rule: 'survey-subset-exceeds',
      severity: 'warning',
      dataset: 'nicths-2024-t2',
      ...where(r),
      period: NICTHS_PERIOD,
      message: `${r.label}: this table gives ${r.base} thousand ICT device users, more than the ${pop} thousand people aged 10 and over in Table 1.`,
      params: { row: r.label, value: r.base, other: pop },
    });
  }
  return issues;
}

/**
 * The table's own footnotes, as printed (a note split over two rows is
 * joined), and its source line.
 */
export function nicthsNotes(id: string, sheets: Sheet[]): { notes: string; sourceLine: string } {
  const sheet = sheets.find(s => s.name === NICTHS_TABLES[id]!.sheet)!;
  const lines: string[] = [];
  let started = false;
  let sourceLine = '';
  for (const r of [...sheet.rows.keys()].sort((a, b) => a - b)) {
    const t = text(sheet.rows.get(r)!.get(0));
    if (r <= 4 || !t) continue;
    if (/^(\*|notes?:|source:|¹|\d+\.\s)/i.test(t)) started = true;
    if (!started) continue;
    if (/^(\*|notes?:|source:|¹|\d+\.\s)/i.test(t) || !lines.length) lines.push(t);
    else lines[lines.length - 1] += ` ${t}`;
    if (/^source:/i.test(t)) {
      sourceLine = t.replace(/^source:\s*/i, '').replace(/\.$/, '');
      break;
    }
  }
  if (!sourceLine) throw new Error(`${id}: no source line in the table's notes.`);
  return { notes: lines.join('\n'), sourceLine };
}
