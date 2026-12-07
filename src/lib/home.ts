/**
 * Chart data for the homepage dashboard. Pure functions, no DOM and no
 * site bundle, so the build, the islands and the tests compute exactly the
 * same numbers.
 *
 * - Sparklines start at zero (percentages run 0–100), so a small change
 *   never looks large, and the line breaks wherever a year has no figure or
 *   a documented change in method separates two years.
 * - A whole is split into parts only when every part is published and the
 *   parts add up exactly to the published total; otherwise the chart says
 *   which is the case and shows no shares.
 * - Meters run from zero to the whole (100%), never to a target: no target
 *   is published with these figures. A previous figure is marked only when
 *   no change in method lies between the two years.
 */
import { crossesBreak, isNum, pctChange } from './stats';
import type { Status } from './types';

/** One published value as the homepage charts receive it. Missing values keep their status. */
export interface Cell {
  v: number | null;
  s: Status;
}

export const cellHasValue = (c?: Cell | null): c is Cell & { v: number } => !!c && (c.s === 'ok' || c.s === 'zero') && isNum(c.v);

/* --------------------------------------------------------------- sparkline */

export interface SparkPoint {
  p: string;
  v: number | null;
}

export interface Spark {
  width: number;
  height: number;
  /** One SVG path per unbroken run of two or more years. */
  segments: string[];
  /** Every published point, positioned. Runs of one year are drawn as a dot. */
  points: { p: string; v: number; x: number; y: number; alone: boolean }[];
  /** [0, top of the scale]. */
  domain: [number, number];
  first?: { p: string; v: number };
  last?: { p: string; v: number };
}

/**
 * Geometry for a small line of one series. Periods are spaced evenly in the
 * order given (pass every period in the range, missing ones included, so a
 * gap shows as a gap). The scale starts at zero; `max` fixes its top (100
 * for percentages), otherwise the highest value is the top.
 */
export function sparkline(points: readonly SparkPoint[], opts: { width?: number; height?: number; pad?: number; max?: number; breakYears?: readonly number[] } = {}): Spark {
  const { width = 160, height = 40, pad = 4, breakYears = [] } = opts;
  const sorted = [...points].sort((a, b) => a.p.localeCompare(b.p));
  const values = sorted.map(p => p.v).filter(isNum);
  const top = Math.max(opts.max ?? 0, ...values, 0) || 1;
  const n = sorted.length;
  const x = (i: number) => (n <= 1 ? width / 2 : pad + (i / (n - 1)) * (width - 2 * pad));
  const y = (v: number) => pad + (1 - Math.max(0, v) / top) * (height - 2 * pad);

  // Runs of consecutive published years with no change in method between them.
  const runs: number[][] = [];
  let run: number[] = [];
  sorted.forEach((pt, i) => {
    if (!isNum(pt.v)) {
      if (run.length) runs.push(run);
      run = [];
      return;
    }
    const prev = run.at(-1);
    if (prev !== undefined && crossesBreak(breakYears, sorted[prev]!.p, pt.p)) {
      runs.push(run);
      run = [];
    }
    run.push(i);
  });
  if (run.length) runs.push(run);

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const segments = runs.filter(r => r.length > 1).map(r => r.map((i, k) => `${k ? 'L' : 'M'}${r1(x(i))},${r1(y(sorted[i]!.v!))}`).join(''));
  const alone = new Set(runs.filter(r => r.length === 1).map(r => r[0]!));
  const positioned = sorted.flatMap((pt, i) => (isNum(pt.v) ? [{ p: pt.p, v: pt.v, x: r1(x(i)), y: r1(y(pt.v)), alone: alone.has(i) }] : []));
  const first = positioned[0];
  const last = positioned.at(-1);
  return {
    width,
    height,
    segments,
    points: positioned,
    domain: [0, top],
    ...(first ? { first: { p: first.p, v: first.v } } : {}),
    ...(last ? { last: { p: last.p, v: last.v } } : {}),
  };
}

/* ------------------------------------------------------------ part-to-whole */

export interface Part {
  id: string;
  cell?: Cell;
}

export type Whole =
  /** Every part is published and they add up exactly to the published total. */
  | { kind: 'complete'; total: number; parts: { id: string; value: number; share: number }[] }
  /** A part or the total has no published figure. */
  | { kind: 'incomplete'; missing: string[] }
  /** Every figure is published, but the parts do not add up to the total. */
  | { kind: 'mismatch'; total: number; sum: number };

/**
 * Split a published total into published parts. Shares (in percent) are
 * given only when the parts reconcile exactly with the total, so a share
 * is never computed from a whole that the parts do not make up.
 */
export function partsOfWhole(parts: readonly Part[], total: Cell | undefined, totalId = 'total'): Whole {
  const missing = [...parts.filter(p => !cellHasValue(p.cell)).map(p => p.id), ...(cellHasValue(total) ? [] : [totalId])];
  if (missing.length) return { kind: 'incomplete', missing };
  const values = parts.map(p => p.cell!.v!);
  const sum = values.reduce((a, b) => a + b, 0);
  const t = total!.v!;
  if (Math.abs(sum - t) > 1e-9 * Math.max(1, Math.abs(t))) return { kind: 'mismatch', total: t, sum };
  return { kind: 'complete', total: t, parts: parts.map((p, i) => ({ id: p.id, value: values[i]!, share: t > 0 ? (values[i]! / t) * 100 : 0 })) };
}

/**
 * Parts in order of size, largest first, for a ranked bar chart. Parts
 * without a published figure keep their place at the end, in input order,
 * so they are listed rather than dropped. Ties keep their input order.
 */
export function rankParts<T extends { cell?: Cell }>(parts: readonly T[]): T[] {
  const withIndex = parts.map((p, i) => ({ p, i }));
  return withIndex
    .sort((a, b) => {
      const va = cellHasValue(a.p.cell) ? a.p.cell.v : null;
      const vb = cellHasValue(b.p.cell) ? b.p.cell.v : null;
      if (va === null && vb === null) return a.i - b.i;
      if (va === null) return 1;
      if (vb === null) return -1;
      return vb - va || a.i - b.i;
    })
    .map(x => x.p);
}

/* ------------------------------------------------------------------- meters */

export type Reference =
  | { kind: 'previous'; p: string; v: number; change: number }
  | { kind: 'not-comparable'; p: string }
  | { kind: 'none' };

/**
 * The figure to mark beside this year's: the latest earlier year with a
 * published value. A documented change in method between the two makes it
 * "not comparable" (no mark, no change). `percent` reports the change in
 * percentage points, otherwise in percent.
 */
export function previousFigure(values: Readonly<Record<string, Cell | undefined>>, year: string, opts: { breakYears?: readonly number[]; percent?: boolean } = {}): Reference {
  const cur = values[year];
  const earlier = Object.keys(values)
    .filter(p => p < year && cellHasValue(values[p]))
    .sort();
  const p = earlier.at(-1);
  if (!p || !cellHasValue(cur)) return { kind: 'none' };
  if (crossesBreak(opts.breakYears ?? [], p, year)) return { kind: 'not-comparable', p };
  const v = values[p]!.v!;
  const change = opts.percent ? cur.v - v : pctChange(v, cur.v);
  return change === null ? { kind: 'none' } : { kind: 'previous', p, v, change };
}

/** Top of a meter's scale: the whole (100%), or more if a published ratio exceeds it. */
export const meterMax = (values: readonly (number | null | undefined)[]) => Math.max(100, ...values.filter(isNum));

/** Position of a value along a meter, from 0 to 1. */
export const meterFill = (v: number, max: number) => (max > 0 ? Math.min(1, Math.max(0, v / max)) : 0);

/** Years, ascending, in which at least one of the given series has a published value. */
export function yearsWithFigures(series: readonly Readonly<Record<string, Cell | undefined>>[]): string[] {
  const out = new Set<string>();
  for (const s of series) for (const [p, c] of Object.entries(s)) if (cellHasValue(c)) out.add(p);
  return [...out].sort();
}
