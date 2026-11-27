import type { Breakdown, Flag, Observation, Region, Status } from '../../src/lib/types.ts';
import type { PxValue } from '../lib/px.ts';

export interface RegionRegistry {
  regions: Region[];
  national: { code: string; aliases: string[] };
}

/** Collapse spacing, drop leading hierarchy dots and footnote markers. */
export function cleanLabel(label: string): string {
  return label
    .replace(/^\.+/, '')
    .replace(/\s+\d+\/\s*\*?$/, '')
    .replace(/\s+\*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeGeoResolver(reg: RegionRegistry) {
  const map = new Map<string, string>();
  for (const r of reg.regions) for (const a of r.aliases) map.set(cleanLabel(a).toLowerCase(), r.psgc);
  for (const a of reg.national.aliases) map.set(a.toLowerCase(), reg.national.code);
  return (label: string): string | null => map.get(cleanLabel(label).toLowerCase()) ?? null;
}

/**
 * Turn a PX cell into a value and status, using the meanings the table
 * itself gives for its symbols. An undefined symbol stops the build: a
 * person must decide what it means before anything is published.
 */
export function toValue(
  cell: PxValue,
  meanings: Record<string, string>,
  context: string
): { v: number | null; s: Status; r?: string } {
  if (typeof cell === 'number') return { v: cell, s: 'ok' };
  const sym = cell.symbol;
  const meaning = meanings[sym];
  if (!meaning) throw new Error(`Undefined data symbol "${sym}" in ${context}. Add its meaning before publishing.`);
  if (/nil|zero/i.test(meaning)) return { v: 0, s: 'zero', r: sym };
  if (/not yet/i.test(meaning)) return { v: null, s: 'not_yet_available', r: sym };
  if (/not applicable/i.test(meaning)) return { v: null, s: 'not_applicable', r: sym };
  if (/not available/i.test(meaning)) return { v: null, s: 'not_available', r: sym };
  throw new Error(`Unrecognised meaning "${meaning}" for symbol "${sym}" in ${context}.`);
}

/** '2024 p' -> { period: '2024', flags: ['preliminary'] } */
export function parsePeriod(label: string): { p: string; flags: Flag[] } {
  const m = /^(\d{4})\s*(p)?$/i.exec(label.trim());
  if (!m) throw new Error(`Unrecognised period label "${label}"`);
  return { p: m[1]!, flags: m[2] ? ['preliminary'] : [] };
}

export function obs(
  base: Omit<Observation, 'v' | 's' | 'r' | 'f'>,
  val: { v: number | null; s: Status; r?: string },
  flags: Flag[] = []
): Observation {
  const o: Observation = { ...base, v: val.v, s: val.s };
  if (val.r !== undefined) o.r = val.r;
  if (flags.length) o.f = [...flags];
  return o;
}

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export interface TransformResult {
  observations: Observation[];
  breakdowns: Breakdown[];
  /** Rows deliberately not published, with the reason. */
  skipped: { label: string; reason: string }[];
}

export function emptyResult(): TransformResult {
  return { observations: [], breakdowns: [], skipped: [] };
}
