/**
 * Statistics and layout used by the charts. Pure functions, no DOM, so the
 * build, the islands and the tests compute exactly the same numbers.
 *
 * Conventions (stated on every chart that uses them, see viz.method.*):
 * - Quartiles use linear interpolation between order statistics (Hyndman &
 *   Fan type 7, the default of R, NumPy and spreadsheet QUARTILE.INC).
 * - Outliers are values beyond 1.5 × IQR from the quartiles (Tukey's fences).
 *   An outlier is unusual among the areas compared, not an error.
 * - Change between two periods is a percentage for counts and rates, and a
 *   difference in percentage points for percentages. It is never computed
 *   across a documented change in method (a series break).
 * - Missing values are skipped, never counted as zero.
 */

/** Values that can be used in a calculation. */
export const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Quantile of an ascending, non-empty list (type 7: linear interpolation). */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  if (sorted.length === 1) return sorted[0]!;
  const h = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

export interface Summary {
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  iqr: number;
  /** Tukey's fences: q1 − 1.5 × IQR and q3 + 1.5 × IQR. */
  lowerFence: number;
  upperFence: number;
  /** Most extreme values still inside the fences (the whisker ends). */
  whiskerLow: number;
  whiskerHigh: number;
}

/** Five-number summary and fences of the values present (nulls skipped). */
export function summarize(values: readonly (number | null | undefined)[]): Summary | null {
  const v = values.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const q1 = quantile(v, 0.25);
  const q3 = quantile(v, 0.75);
  const iqr = q3 - q1;
  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  const inside = v.filter(x => x >= lowerFence && x <= upperFence);
  return {
    n: v.length,
    min: v[0]!,
    q1,
    median: quantile(v, 0.5),
    q3,
    max: v.at(-1)!,
    mean: v.reduce((a, b) => a + b, 0) / v.length,
    iqr,
    lowerFence,
    upperFence,
    whiskerLow: inside[0] ?? q1,
    whiskerHigh: inside.at(-1) ?? q3,
  };
}

/** Whether a value lies outside Tukey's fences. */
export const isOutlier = (v: number, s: Summary) => s.n >= 4 && s.iqr > 0 && (v < s.lowerFence || v > s.upperFence);

/** Percentage change from `from` to `to`; null when it cannot be computed (missing or zero base). */
export function pctChange(from: number | null | undefined, to: number | null | undefined): number | null {
  if (!isNum(from) || !isNum(to) || from === 0) return null;
  return ((to - from) / Math.abs(from)) * 100;
}

/**
 * Whether a documented change in method lies between two periods, so the
 * two values must not be compared. A break in year B separates every period
 * before B from B and later.
 */
export function crossesBreak(breakYears: readonly number[], from: string, to: string): boolean {
  const a = Number(from.slice(0, 4));
  const b = Number(to.slice(0, 4));
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  return breakYears.some(y => y > lo && y <= hi);
}

export type Change =
  | { kind: 'pct' | 'points'; value: number }
  | { kind: 'not-comparable' }
  | { kind: 'missing' };

/** Change between two values, as a percentage (counts, rates) or percentage points (percentages). */
export function changeBetween(
  from: number | null | undefined,
  to: number | null | undefined,
  opts: { percent: boolean; breakYears?: readonly number[]; fromPeriod?: string; toPeriod?: string }
): Change {
  if (opts.breakYears?.length && opts.fromPeriod && opts.toPeriod && crossesBreak(opts.breakYears, opts.fromPeriod, opts.toPeriod))
    return { kind: 'not-comparable' };
  if (!isNum(from) || !isNum(to)) return { kind: 'missing' };
  if (opts.percent) return { kind: 'points', value: to - from };
  const pct = pctChange(from, to);
  return pct === null ? { kind: 'missing' } : { kind: 'pct', value: pct };
}

/** Round tick values ("nice" steps of 1, 2, 2.5 or 5 × 10ⁿ) covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!isNum(min) || !isNum(max)) return [0];
  if (min === max) {
    if (min === 0) return [0, 1];
    const pad = Math.abs(min) * 0.1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw) ?? raw;
  const start = Math.floor(min / step + 1e-9) * step;
  const end = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step * 1e-6; t += step) ticks.push(Math.round(t / step) * step);
  return ticks.map(t => Math.round(t * 1e6) / 1e6);
}

/** Ticks for a logarithmic axis: 1, 2 and 5 × 10ⁿ inside [min, max]. */
export function logTicks(min: number, max: number): number[] {
  if (!(min > 0) || !(max > 0)) return [];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++)
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v >= min && v <= max) out.push(v);
    }
  return out;
}

/**
 * Class breaks that put roughly equal numbers of values in each class
 * (quantile classification). Breaks are values from the data, so every
 * class boundary is a real published figure. Used by the map and heatmap,
 * which share one set of classes so a colour means the same in both.
 */
export function quantileBreaks(values: readonly number[], k = 5): number[] {
  const v = [...values].filter(isNum).sort((a, b) => a - b);
  if (!v.length) return [];
  const out: number[] = [];
  for (let i = 1; i < k; i++) out.push(v[Math.min(v.length - 1, Math.floor((i * v.length) / k))]!);
  return [...new Set(out)].filter(b => b > v[0]!);
}

/** Index of the class a value falls in, given ascending breaks. */
export function classOf(value: number, breaks: readonly number[]): number {
  let c = 0;
  while (c < breaks.length && value >= breaks[c]!) c++;
  return c;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Squarified treemap layout (Bruls, Huizing & van Wijk, 2000). Each item's
 * rectangle has an area exactly proportional to its value; zero or missing
 * values get no rectangle. Items keep their input order within the layout,
 * so pass them sorted largest first for the squarest tiles.
 */
export function squarify<T extends { value: number }>(items: readonly T[], box: Rect): (T & Rect)[] {
  const list = items.filter(i => isNum(i.value) && i.value > 0);
  const total = list.reduce((a, b) => a + b.value, 0);
  if (!list.length || box.w <= 0 || box.h <= 0 || total <= 0) return [];
  const scale = (box.w * box.h) / total;
  const out: (T & Rect)[] = [];
  let rect = { ...box };
  let row: T[] = [];

  const worst = (r: T[], side: number) => {
    if (!r.length) return Infinity;
    const areas = r.map(i => i.value * scale);
    const s = areas.reduce((a, b) => a + b, 0);
    const mx = Math.max(...areas);
    const mn = Math.min(...areas);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  const layout = (r: T[]) => {
    const area = r.reduce((a, b) => a + b.value * scale, 0);
    if (rect.w >= rect.h) {
      // Lay the row out as a column on the left.
      const w = rect.h > 0 ? area / rect.h : 0;
      let y = rect.y;
      for (const i of r) {
        const h = w > 0 ? (i.value * scale) / w : 0;
        out.push({ ...i, x: rect.x, y, w, h });
        y += h;
      }
      rect = { x: rect.x + w, y: rect.y, w: Math.max(0, rect.w - w), h: rect.h };
    } else {
      const h = rect.w > 0 ? area / rect.w : 0;
      let x = rect.x;
      for (const i of r) {
        const w = h > 0 ? (i.value * scale) / h : 0;
        out.push({ ...i, x, y: rect.y, w, h });
        x += w;
      }
      rect = { x: rect.x, y: rect.y + h, w: rect.w, h: Math.max(0, rect.h - h) };
    }
  };

  for (const item of list) {
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worst([...row, item], side) <= worst(row, side)) row.push(item);
    else {
      layout(row);
      row = [item];
    }
  }
  if (row.length) layout(row);
  return out;
}

export interface StackBand {
  id: string;
  /** Lower and upper edge per period; null where the stack is incomplete. */
  y0: (number | null)[];
  y1: (number | null)[];
}

/**
 * Stack series on top of each other, period by period. A period where any
 * series is missing is left out of the whole stack (null), because a total
 * built from some of its parts would understate the whole.
 * With `share`, each period is scaled to 100 (percent of the total).
 */
export function stack(series: readonly { id: string; values: readonly (number | null)[] }[], share = false): { bands: StackBand[]; totals: (number | null)[] } {
  const n = Math.max(0, ...series.map(s => s.values.length));
  const totals: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const vals = series.map(s => s.values[i]);
    totals.push(vals.every(isNum) ? (vals as number[]).reduce((a, b) => a + b, 0) : null);
  }
  const base = Array.from({ length: n }, () => 0);
  const bands = series.map(s => {
    const y0: (number | null)[] = [];
    const y1: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      const total = totals[i];
      const v = s.values[i];
      if (total === null || total === undefined || !isNum(v)) {
        y0.push(null);
        y1.push(null);
        continue;
      }
      const k = share ? (total > 0 ? 100 / total : 0) : 1;
      y0.push(base[i]!);
      base[i] = base[i]! + v * k;
      y1.push(base[i]!);
    }
    return { id: s.id, y0, y1 };
  });
  return { bands, totals };
}

/** Linear scale. */
export const linear = (d0: number, d1: number, r0: number, r1: number) => (v: number) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));

/** Logarithmic scale (base 10); values must be positive. */
export const logScale = (d0: number, d1: number, r0: number, r1: number) => {
  const l0 = Math.log10(d0);
  const l1 = Math.log10(d1);
  return (v: number) => (l1 === l0 ? (r0 + r1) / 2 : r0 + ((Math.log10(v) - l0) / (l1 - l0)) * (r1 - r0));
};

/** Bubble radius so that bubble AREA is proportional to the value (never the radius). */
export const areaRadius = (maxValue: number, maxRadius: number) => (v: number) => (maxValue > 0 && v > 0 ? Math.sqrt(v / maxValue) * maxRadius : 0);
