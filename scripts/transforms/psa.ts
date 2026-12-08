/**
 * Explicit mappings from PSA OpenSTAT tables to canonical observations.
 * Each table gets its own function with a hard-coded label map, so a change
 * in the source layout fails loudly instead of being silently misread.
 */
import { cells, isRevisedNote, type PxFile, symbolMeanings } from '../lib/px.ts';
import type { Breakdown } from '../../src/lib/types.ts';
import {
  cleanLabel,
  emptyResult,
  obs,
  parsePeriod,
  slugify,
  toValue,
  type TransformResult,
} from './common.ts';

type GeoResolver = (label: string) => string | null;

interface Ctx {
  id: string;
  px: PxFile;
  geo: GeoResolver;
}

const norm = (s: string) => cleanLabel(s).toLowerCase();

function lookup<T>(table: Record<string, T>, label: string): T | undefined {
  const key = norm(label);
  for (const [k, v] of Object.entries(table)) if (norm(k) === key) return v;
  return undefined;
}

function requireGeo(ctx: Ctx, label: string): string {
  const g = ctx.geo(label);
  if (!g) throw new Error(`${ctx.id}: unknown geography "${label}"`);
  return g;
}

/** Table 17.1 — national totals by indicator group. */
function t17_1(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const map: Record<string, { i: string; b?: string }> = {
    'Total Crime Incidents|Total': { i: 'all_incidents' },
    'Peace and Order Indicator|Index': { i: 'poi_index' },
    'Peace and Order Indicator|Non-Index': { i: 'poi_nonindex' },
    'Peace and Order Indicator|Total Peace and Order Indicator (POI)': { i: 'poi_total' },
    'Public Safety Indicator|Total Public Safety Indicator (PSI)': { i: 'psi_total' },
    'Public Safety Indicator|RIRs (Vehicular Accidents)': { i: 'psi_by_type', b: 'rir-vehicular' },
    'Public Safety Indicator|Other Quasi Offenses': { i: 'psi_by_type', b: 'quasi-other' },
  };
  for (const { labels, value } of cells(ctx.px)) {
    const key = `${cleanLabel(labels['Item']!)}|${cleanLabel(labels['Indicators']!)}`;
    const target = lookup(map, key);
    if (!target) continue; // structural cross-tab cells ("..": not applicable)
    const { p, flags } = parsePeriod(labels['Year']!);
    const val = toValue(value, meanings, `${ctx.id} ${key} ${p}`);
    out.observations.push(obs({ i: target.i, ...(target.b ? { b: target.b } : {}), g: 'PH', p, d: ctx.id }, val, flags));
  }
  return out;
}

const POI_TYPES: Record<string, { i: string; b?: string }> = {
  'Peace and Order Indicator|Total Peace and Order Indicator (POI)': { i: 'poi_total' },
  'Peace and Order Indicator|Total Index Crimes': { i: 'poi_index' },
  'Peace and Order Indicator|Index Crimes: Murder': { i: 'poi_by_type', b: 'murder' },
  'Peace and Order Indicator|Index Crimes: Homicide': { i: 'poi_by_type', b: 'homicide' },
  'Peace and Order Indicator|Index Crimes: Physical Injury': { i: 'poi_by_type', b: 'physical-injury' },
  'Peace and Order Indicator|Index Crimes: Rape': { i: 'poi_by_type', b: 'rape' },
  'Peace and Order Indicator|Index Crimes: Robbery': { i: 'poi_by_type', b: 'robbery' },
  'Peace and Order Indicator|Index Crimes: Theft': { i: 'poi_by_type', b: 'theft' },
  'Peace and Order Indicator|Index Crimes: Carnapping MV': { i: 'poi_by_type', b: 'carnapping-mv' },
  'Peace and Order Indicator|Index Crimes: Carnapping MC': { i: 'poi_by_type', b: 'carnapping-mc' },
  'Peace and Order Indicator|Index Crimes: Special Complex Crimes': { i: 'poi_by_type', b: 'special-complex' },
  'Peace and Order Indicator|Total Non-Index Crimes': { i: 'poi_nonindex' },
  'Peace and Order Indicator|Non-Index Crimes Violation of Special Laws': { i: 'poi_by_type', b: 'special-laws' },
  'Peace and Order Indicator|Non-Index Crimes: Frustrated and Attempted Stages Focus Crimes': {
    i: 'poi_by_type',
    b: 'focus-attempted-frustrated',
  },
  'Peace and Order Indicator|Non-Index Crimes: Attempted Stages Focus Crimes': { i: 'poi_by_type', b: 'focus-attempted' },
  'Peace and Order Indicator|Non-Index Crimes: Frustrated Stages Focus Crimes': { i: 'poi_by_type', b: 'focus-frustrated' },
  'Peace and Order Indicator|Non-Index Crimes: Other Non-Index Crimes:': { i: 'poi_by_type', b: 'other-nonindex' },
  'Public Safety Indicator (PSI)|Total Public Safety Indicator (PSI)': { i: 'psi_total' },
  'Public Safety Indicator (PSI)|Reckless Imprudence Resulting To: Total (Vehicular Accidents)': {
    i: 'psi_by_type',
    b: 'rir-vehicular',
  },
  'Public Safety Indicator (PSI)|Reckless Imprudence Resulting To: Homicide': { i: 'psi_by_type', b: 'rir-vehicular-homicide' },
  'Public Safety Indicator (PSI)|Reckless Imprudence Resulting To: Physical Injury': {
    i: 'psi_by_type',
    b: 'rir-vehicular-physical-injury',
  },
  'Public Safety Indicator (PSI)|Reckless Imprudence Resulting To: Damage to Property': {
    i: 'psi_by_type',
    b: 'rir-vehicular-damage-property',
  },
  'Public Safety Indicator (PSI)|Total Other Quasi Offenses': { i: 'psi_by_type', b: 'quasi-other' },
  'Public Safety Indicator (PSI)|Other Quasi Offenses: Homicide': { i: 'psi_by_type', b: 'quasi-other-homicide' },
  'Public Safety Indicator (PSI)|Other Quasi Offense: Physical Injury': { i: 'psi_by_type', b: 'quasi-other-physical-injury' },
  'Public Safety Indicator (PSI)|Other Quasi Offenses: Damage to Property': {
    i: 'psi_by_type',
    b: 'quasi-other-damage-property',
  },
  'Total|Crime Incidents Total': { i: 'all_incidents' },
};

export const TYPE_BREAKDOWNS: Breakdown[] = [
  { id: 'murder', indicator: 'poi_by_type', label: 'Murder', category: 'murder', order: 1 },
  { id: 'homicide', indicator: 'poi_by_type', label: 'Homicide', category: 'homicide', order: 2 },
  { id: 'physical-injury', indicator: 'poi_by_type', label: 'Physical injuries', category: 'physical-injury', order: 3 },
  { id: 'rape', indicator: 'poi_by_type', label: 'Rape', category: 'rape', order: 4 },
  { id: 'robbery', indicator: 'poi_by_type', label: 'Robbery', category: 'robbery', order: 5 },
  { id: 'theft', indicator: 'poi_by_type', label: 'Theft', category: 'theft', order: 6 },
  { id: 'carnapping-mv', indicator: 'poi_by_type', label: 'Carnapping — motor vehicles', category: 'carnapping-mv', order: 7 },
  { id: 'carnapping-mc', indicator: 'poi_by_type', label: 'Carnapping — motorcycles', category: 'carnapping-mc', order: 8 },
  { id: 'special-complex', indicator: 'poi_by_type', label: 'Special complex crimes', category: 'special-complex', order: 9 },
  { id: 'special-laws', indicator: 'poi_by_type', label: 'Violations of special laws', category: 'special-laws-other', order: 10 },
  {
    id: 'focus-attempted-frustrated',
    indicator: 'poi_by_type',
    label: 'Attempted and frustrated focus crimes (to 2022)',
    category: 'focus-attempted-frustrated',
    order: 11,
  },
  { id: 'focus-attempted', indicator: 'poi_by_type', label: 'Attempted focus crimes (from 2023)', category: 'focus-attempted-frustrated', order: 12 },
  { id: 'focus-frustrated', indicator: 'poi_by_type', label: 'Frustrated focus crimes (from 2023)', category: 'focus-attempted-frustrated', order: 13 },
  { id: 'other-nonindex', indicator: 'poi_by_type', label: 'Other non-index crimes', category: 'other-nonindex', order: 14 },
  { id: 'rir-vehicular', indicator: 'psi_by_type', label: 'Reckless imprudence — vehicular (total)', category: 'reckless-imprudence', order: 1 },
  { id: 'rir-vehicular-homicide', indicator: 'psi_by_type', label: 'Vehicular — resulting in homicide', category: 'reckless-imprudence', parent: 'rir-vehicular', order: 2 },
  { id: 'rir-vehicular-physical-injury', indicator: 'psi_by_type', label: 'Vehicular — resulting in physical injury', category: 'reckless-imprudence', parent: 'rir-vehicular', order: 3 },
  { id: 'rir-vehicular-damage-property', indicator: 'psi_by_type', label: 'Vehicular — resulting in damage to property', category: 'reckless-imprudence', parent: 'rir-vehicular', order: 4 },
  { id: 'quasi-other', indicator: 'psi_by_type', label: 'Other quasi-offenses (total)', category: 'reckless-imprudence', order: 5 },
  { id: 'quasi-other-homicide', indicator: 'psi_by_type', label: 'Other — resulting in homicide', category: 'reckless-imprudence', parent: 'quasi-other', order: 6 },
  { id: 'quasi-other-physical-injury', indicator: 'psi_by_type', label: 'Other — resulting in physical injury', category: 'reckless-imprudence', parent: 'quasi-other', order: 7 },
  { id: 'quasi-other-damage-property', indicator: 'psi_by_type', label: 'Other — resulting in damage to property', category: 'reckless-imprudence', parent: 'quasi-other', order: 8 },
];

/** Table 17.2 — national incidents by type of crime. */
function t17_2(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  for (const { labels, value } of cells(ctx.px)) {
    const key = `${cleanLabel(labels['Indicators']!)}|${cleanLabel(labels['Type of Crime']!)}`;
    const target = lookup(POI_TYPES, key);
    if (!target) continue; // cross-tab cells that pair a group with another group's rows
    const { p, flags } = parsePeriod(labels['Year']!);
    const val = toValue(value, meanings, `${ctx.id} ${key} ${p}`);
    out.observations.push(obs({ i: target.i, ...(target.b ? { b: target.b } : {}), g: 'PH', p, d: ctx.id }, val, flags));
  }
  return out;
}

/** Table 17.3 — recorded and cleared peace-and-order crimes by region. */
function t17_3(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const map: Record<string, string> = {
    'Total Peace and Order Indicator (POI)': 'poi_total',
    'Total Peace and Order Crimes Cleared': 'poi_cleared',
    'POI - Crime Clearance Efficiency (CCE)': 'poi_cce',
    'Index Crimes Total Index Crimes': 'poi_index',
    'Index Crimes Total Index Crimes Cleared': 'poi_index_cleared',
    'Index Crimes Total Index Crimes Clearance Efficiency (%)': 'poi_index_cce',
    'Non-Index Total Non-Index Crimes': 'poi_nonindex',
    'Non-Index Total Non-Index Crimes Cleared': 'poi_nonindex_cleared',
    'Non-Index Total Non-Index Crime Clearance Efficiency (%)': 'poi_nonindex_cce',
  };
  for (const { labels, value } of cells(ctx.px)) {
    const i = lookup(map, labels['Peace and Order Indicator']!);
    if (!i) throw new Error(`${ctx.id}: unmapped indicator "${labels['Peace and Order Indicator']}"`);
    const g = requireGeo(ctx, labels['Region']!);
    const { p, flags } = parsePeriod(labels['Year']!);
    const val = toValue(value, meanings, `${ctx.id} ${i} ${g} ${p}`);
    out.observations.push(obs({ i, g, p, d: ctx.id }, val, flags));
  }
  return out;
}

/** Table 17.4 — all incidents, solved, solution efficiency, monthly rate. */
function t17_4(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const map: Record<string, string> = {
    'Total Crime Incidents': 'all_incidents',
    'Total Crimes Solved': 'all_solved',
    'Total Crime Solution Efficiency (%)': 'all_cse',
    'Average Monthly Crime Rate': 'amcr',
  };
  for (const { labels, value, notes } of cells(ctx.px)) {
    const i = lookup(map, labels['Total and Average']!);
    if (!i) throw new Error(`${ctx.id}: unmapped measure "${labels['Total and Average']}"`);
    const g = requireGeo(ctx, labels['Region']!);
    const { p, flags } = parsePeriod(labels['Year']!);
    // The table marks "Total Crime Incidents", "Total Crimes Solved" and the
    // year 2020 as "[r] - Revised"; a note on a value covers every cell with it.
    if (notes.some(isRevisedNote)) flags.push('revised');
    out.observations.push(obs({ i, g, p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${i} ${g} ${p}`), flags));
  }
  return out;
}

/** Table 17.6 — kidnap-for-ransom incidents by region (single year). */
function t17_6(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const year = /(\d{4})\s*$/.exec(ctx.px.contents.trim())?.[1];
  if (!year) throw new Error(`${ctx.id}: cannot read the reference year from "${ctx.px.contents}"`);
  for (const { labels, value } of cells(ctx.px)) {
    if (cleanLabel(labels['Disposition']!) !== 'Incidents' || cleanLabel(labels['Status']!) !== 'Number of Incidents') continue;
    const g = requireGeo(ctx, labels['Region']!);
    out.observations.push(obs({ i: 'kfr_incidents', g, p: year, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${g}`)));
  }
  return out;
}

/** Table 17.10 — CHR investigated cases by region. */
function t17_10(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  for (const { labels, value } of cells(ctx.px)) {
    const label = labels['Region']!;
    const g = ctx.geo(label);
    if (!g) {
      if (/investigation office/i.test(label)) continue;
      throw new Error(`${ctx.id}: unknown geography "${label}"`);
    }
    const { p, flags } = parsePeriod(labels['Year']!);
    out.observations.push(obs({ i: 'hr_cases', g, p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${g} ${p}`), flags));
  }
  out.skipped.push({
    label: 'CHR Investigation Office',
    reason: 'Cases handled by the CHR central investigation office are not assigned to a region; they are included in the national total only.',
  });
  return out;
}

/** Categorise an offense label from the VAW/VAC tables into the taxonomy. */
export function categoriseOffense(label: string): string | undefined {
  const l = label.toLowerCase();
  if (/ra 11648|stronger protection against rape/.test(l)) return 'child-abuse';
  if (/8353|rape/.test(l)) return 'rape';
  if (/lascivious/.test(l)) return 'acts-of-lasciviousness';
  if (/9262|violence against women/.test(l)) return 'vawc';
  if (/9208|traffick/.test(l)) return 'human-trafficking';
  if (/7610|9775|child abuse|child pornography/.test(l)) return 'child-abuse';
  if (/9995|11313|7877|voyeurism|harassment/.test(l)) return 'sexual-harassment';
  if (/kidnapping|abduction/.test(l)) return 'kidnapping';
  return undefined;
}

function offenseBreakdowns(indicator: string, labels: string[]): { ids: Map<string, string>; list: Breakdown[] } {
  const ids = new Map<string, string>();
  const list: Breakdown[] = [];
  let lastTop: string | undefined;
  labels.forEach((raw, order) => {
    const label = cleanLabel(raw);
    if (label.toLowerCase() === 'total') return;
    const isChild = /^\.\./.test(raw);
    const id = slugify(label);
    ids.set(raw, id);
    const cat = categoriseOffense(label);
    list.push({
      id,
      indicator,
      label,
      ...(cat ? { category: cat } : {}),
      ...(isChild && lastTop ? { parent: lastTop } : {}),
      order,
    });
    if (!isChild) lastTop = id;
  });
  return { ids, list };
}

/** Table 17.11 — VAW cases handled by WCPC/WCPD, national, by offense. */
function t17_11(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const offenses = ctx.px.values['Classification of Offense']!;
  const { ids, list } = offenseBreakdowns('vaw_cases', offenses);
  out.breakdowns.push(...list);
  for (const { labels, value } of cells(ctx.px)) {
    const raw = labels['Classification of Offense']!;
    const b = ids.get(raw);
    const { p, flags } = parsePeriod(labels['Year']!);
    out.observations.push(
      obs({ i: 'vaw_cases', ...(b ? { b } : {}), g: 'PH', p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${raw} ${p}`), flags)
    );
  }
  return out;
}

/** Table 17.12 — VAC cases by region and offense. */
function t17_12(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const { ids, list } = offenseBreakdowns('vac_cases', ctx.px.values['Offense']!);
  out.breakdowns.push(...list);
  const nationalUnits = new Set(['ACG', 'CIDG', 'WCPC']);
  for (const { labels, value } of cells(ctx.px)) {
    const regionLabel = cleanLabel(labels['Region']!);
    if (nationalUnits.has(regionLabel)) continue;
    const g = requireGeo(ctx, regionLabel);
    const raw = labels['Offense']!;
    const b = ids.get(raw);
    const { p, flags } = parsePeriod(labels['Year']!);
    out.observations.push(
      obs({ i: 'vac_cases', ...(b ? { b } : {}), g, p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${g} ${raw} ${p}`), flags)
    );
  }
  out.skipped.push({
    label: 'ACG, CIDG, WCPC',
    reason:
      'Cases recorded by national PNP units (Anti-Cybercrime Group, Criminal Investigation and Detection Group, Women and Children Protection Center) are not assigned to a region; they are included in the national total only.',
  });
  return out;
}

/** Table 17.16 — PDEA operations and arrests (national). */
function t17_16(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const map: Record<string, string> = { 'Operations Conducted': 'drug_operations', 'Persons Arrested': 'drug_arrests' };
  for (const { labels, value } of cells(ctx.px)) {
    const i = lookup(map, labels['Operations and Arrested']!);
    if (!i) throw new Error(`${ctx.id}: unmapped row "${labels['Operations and Arrested']}"`);
    const { p, flags } = parsePeriod(labels['Year']!);
    out.observations.push(obs({ i, g: 'PH', p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${i} ${p}`), flags));
  }
  return out;
}

/** SDG tables — one indicator by geolocation and year. */
function sdg(indicator: string) {
  return (ctx: Ctx): TransformResult => {
    const out = emptyResult();
    const meanings = symbolMeanings(ctx.px.notes);
    for (const { labels, value } of cells(ctx.px)) {
      const g = requireGeo(ctx, labels['Geolocation']!);
      const { p, flags } = parsePeriod(labels['Year']!);
      const val = toValue(value, meanings, `${ctx.id} ${g} ${p}`);
      // The SDG tables pre-fill future years with "not yet available"; keep
      // only years up to the latest with any data, plus explicit gaps.
      out.observations.push(obs({ i: indicator, g, p, d: ctx.id }, val, flags));
    }
    const years = out.observations.filter(o => o.s === 'ok').map(o => Number(o.p));
    const first = Math.min(...years);
    const last = Math.max(...years);
    out.observations = out.observations.filter(o => Number(o.p) >= first && Number(o.p) <= last);
    return out;
  };
}

/** Reference year of a point-in-time table, e.g. "... as of 30 June 2025". */
function yearFromContents(ctx: Ctx): string {
  const y = /(\d{4})\s*$/.exec(ctx.px.contents.trim())?.[1];
  if (!y) throw new Error(`${ctx.id}: cannot read the reference year from "${ctx.px.contents}"`);
  return y;
}

/** Table 17.27 — BJMP jail population by region on 30 June. */
function t17_27(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const year = yearFromContents(ctx);
  const map: Record<string, string> = {
    'Number of Jail': 'jail_count',
    Detainees: 'jail_detainees',
    'Grand Total (Detainees and Sentenced)': 'jail_population',
  };
  const parts = new Map<string, { det?: number; total?: number }>();
  for (const { labels, value } of cells(ctx.px)) {
    if (cleanLabel(labels['Gender']!) !== 'Total') continue;
    const i = lookup(map, labels['Jail Population Data']!);
    if (!i) continue; // sentenced sub-categories are not published separately here
    const g = requireGeo(ctx, labels['Region']!);
    const val = toValue(value, meanings, `${ctx.id} ${i} ${g}`);
    out.observations.push(obs({ i, g, p: year, d: ctx.id }, val));
    const rec = parts.get(g) ?? {};
    if (i === 'jail_detainees' && val.v !== null) rec.det = val.v;
    if (i === 'jail_population' && val.v !== null) rec.total = val.v;
    parts.set(g, rec);
  }
  for (const [g, r] of parts) {
    if (r.det === undefined || !r.total) continue;
    out.observations.push(
      obs({ i: 'jail_detainee_share', g, p: year, d: ctx.id }, { v: Math.round((r.det / r.total) * 1000) / 10, s: 'ok' }, ['derived'])
    );
  }
  return out;
}

/** Table 17.30 — congestion of congested BJMP jails by region on 30 June. */
function t17_30(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const year = yearFromContents(ctx);
  const map: Record<string, string> = {
    'Number of Congested Jails': 'jail_congested',
    'Average Congestion Rate': 'jail_congestion_avg',
  };
  for (const { labels, value } of cells(ctx.px)) {
    const i = lookup(map, labels['Statistics']!);
    if (!i) continue; // areas, capacities and min/median/max are kept in the raw file
    const g = requireGeo(ctx, labels['Region']!);
    out.observations.push(obs({ i, g, p: year, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${i} ${g}`)));
  }
  return out;
}

/** Table 17.34 — criminal justice system budget by pillar and agency. */
function t17_34(ctx: Ctx): TransformResult {
  const out = emptyResult();
  const meanings = symbolMeanings(ctx.px.notes);
  const ids = new Map<string, string>();
  let pillar: string | undefined;
  ctx.px.values['Pillar/Agency']!.forEach((raw, order) => {
    const label = cleanLabel(raw);
    if (label.toLowerCase() === 'total') return;
    const isPillar = /^\d+\.\s/.test(label);
    const name = label.replace(/^(\d+|[a-z])\.\s*/, '');
    const id = slugify(name);
    ids.set(raw, id);
    out.breakdowns.push({ id, indicator: 'cjs_budget', label: name, ...(isPillar ? {} : pillar ? { parent: pillar } : {}), order });
    if (isPillar) pillar = id;
  });
  for (const { labels, value } of cells(ctx.px)) {
    if (!/thousand/i.test(labels['Percentage']!)) continue; // shares are recomputable from amounts
    const b = ids.get(labels['Pillar/Agency']!);
    const { p, flags } = parsePeriod(labels['Year']!);
    out.observations.push(
      obs({ i: 'cjs_budget', ...(b ? { b } : {}), g: 'PH', p, d: ctx.id }, toValue(value, meanings, `${ctx.id} ${b ?? 'total'} ${p}`), flags)
    );
  }
  return out;
}

export const PSA_TRANSFORMS: Record<string, (ctx: Ctx) => TransformResult> = {
  'psy-17-27': t17_27,
  'psy-17-30': t17_30,
  'psy-17-34': t17_34,
  'sdg-16-3-2': sdg('unsentenced_share'),
  'psy-17-1': t17_1,
  'psy-17-2': t17_2,
  'psy-17-3': t17_3,
  'psy-17-4': t17_4,
  'psy-17-6': t17_6,
  'psy-17-10': t17_10,
  'psy-17-11': t17_11,
  'psy-17-12': t17_12,
  'psy-17-16': t17_16,
  'sdg-16-1-1': sdg('murder_rate'),
  'sdg-16-1-s1': sdg('index_rate_sdg'),
  'sdg-16-1-4': sdg('feel_safe'),
};
