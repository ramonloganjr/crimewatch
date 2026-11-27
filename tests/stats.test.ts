/**
 * The statistics behind the charts, checked against values worked out by
 * hand (and, for quartiles, against spreadsheet QUARTILE.INC / R type 7).
 */
import { describe, expect, it } from 'vitest';
import {
  areaRadius,
  changeBetween,
  classOf,
  crossesBreak,
  isOutlier,
  logTicks,
  niceTicks,
  pctChange,
  quantile,
  quantileBreaks,
  squarify,
  stack,
  summarize,
} from '../src/lib/stats';

describe('quantiles and summaries', () => {
  it('interpolates linearly between ranked values (type 7)', () => {
    const v = [1, 2, 3, 4];
    expect(quantile(v, 0.25)).toBeCloseTo(1.75, 10);
    expect(quantile(v, 0.5)).toBeCloseTo(2.5, 10);
    expect(quantile(v, 0.75)).toBeCloseTo(3.25, 10);
    expect(quantile([7], 0.3)).toBe(7);
    expect(Number.isNaN(quantile([], 0.5))).toBe(true);
  });

  it('summarises and finds outliers with Tukey fences, skipping missing values', () => {
    const s = summarize([10, 12, 11, 13, 12, null, 11, 40, undefined])!;
    expect(s.n).toBe(7);
    expect(s.median).toBe(12);
    expect(s.q1).toBeCloseTo(11, 10);
    expect(s.q3).toBeCloseTo(12.5, 10);
    expect(s.upperFence).toBeCloseTo(14.75, 10);
    expect(s.whiskerHigh).toBe(13);
    expect(isOutlier(40, s)).toBe(true);
    expect(isOutlier(13, s)).toBe(false);
    expect(summarize([null, undefined])).toBeNull();
  });

  it('never calls a value an outlier when there are too few values or no spread', () => {
    expect(isOutlier(9, summarize([1, 2, 9])!)).toBe(false);
    expect(isOutlier(5, summarize([5, 5, 5, 5, 5])!)).toBe(false);
  });
});

describe('change between periods', () => {
  it('computes percent change and refuses a zero or missing base', () => {
    expect(pctChange(200, 150)).toBeCloseTo(-25, 10);
    expect(pctChange(0, 5)).toBeNull();
    expect(pctChange(null, 5)).toBeNull();
  });

  it('uses percentage points for percentages', () => {
    expect(changeBetween(84.1, 92.1, { percent: true })).toEqual({ kind: 'points', value: expect.closeTo(8, 10) });
    expect(changeBetween(84.1, null, { percent: true })).toEqual({ kind: 'missing' });
  });

  it('never compares across a documented change in method', () => {
    expect(crossesBreak([2020], '2019', '2020')).toBe(true);
    expect(crossesBreak([2020], '2020', '2024')).toBe(false);
    expect(crossesBreak([2020], '2024', '2018')).toBe(true);
    expect(changeBetween(100, 140, { percent: false, breakYears: [2020], fromPeriod: '2019', toPeriod: '2021' })).toEqual({ kind: 'not-comparable' });
    expect(changeBetween(100, 140, { percent: false, breakYears: [2020], fromPeriod: '2020', toPeriod: '2021' })).toEqual({ kind: 'pct', value: expect.closeTo(40, 10) });
  });
});

describe('axes and classes', () => {
  it('makes round ticks that cover the data', () => {
    expect(niceTicks(0, 49.7, 4)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(83, 100, 4)).toEqual([80, 85, 90, 95, 100]);
    const t = niceTicks(0, 50.2, 4);
    expect(t[0]).toBe(0);
    expect(t.at(-1)!).toBeGreaterThanOrEqual(50.2);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
  });

  it('makes 1-2-5 ticks for a log axis', () => {
    expect(logTicks(1_500_000, 18_000_000)).toEqual([2_000_000, 5_000_000, 10_000_000]);
  });

  it('builds class breaks from the data and classifies values', () => {
    const breaks = quantileBreaks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
    expect(breaks).toEqual([3, 5, 7, 9]);
    expect(classOf(1, breaks)).toBe(0);
    expect(classOf(3, breaks)).toBe(1);
    expect(classOf(10, breaks)).toBe(4);
    // No empty first class when many values tie at the minimum.
    expect(quantileBreaks([1, 1, 1, 1, 2, 3], 5)[0]).toBeGreaterThan(1);
  });

  it('sizes bubbles by area, not radius', () => {
    const r = areaRadius(400, 20);
    expect(r(400)).toBeCloseTo(20, 10);
    expect(r(100)).toBeCloseTo(10, 10); // a quarter of the value, a quarter of the area
    expect(r(0)).toBe(0);
  });
});

describe('treemap layout', () => {
  const items = [
    { id: 'a', value: 124_709 },
    { id: 'b', value: 26_868 },
    { id: 'c', value: 6_513 },
    { id: 'd', value: 3_693 },
    { id: 'e', value: 0 },
  ];
  const box = { x: 0, y: 0, w: 800, h: 400 };
  const tiles = squarify(items, box);

  it('gives every positive value a tile whose area is exactly proportional to it', () => {
    expect(tiles.map(t => t.id)).toEqual(['a', 'b', 'c', 'd']);
    const total = items.reduce((a, b) => a + b.value, 0);
    for (const t of tiles) expect((t.w * t.h) / (box.w * box.h)).toBeCloseTo(items.find(i => i.id === t.id)!.value / total, 9);
  });

  it('fills the box without overlaps', () => {
    const area = tiles.reduce((a, t) => a + t.w * t.h, 0);
    expect(area).toBeCloseTo(box.w * box.h, 6);
    for (const t of tiles) {
      expect(t.x).toBeGreaterThanOrEqual(-1e-9);
      expect(t.y).toBeGreaterThanOrEqual(-1e-9);
      expect(t.x + t.w).toBeLessThanOrEqual(box.w + 1e-6);
      expect(t.y + t.h).toBeLessThanOrEqual(box.h + 1e-6);
    }
    for (const a of tiles)
      for (const b of tiles)
        if (a !== b) {
          const overlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
          expect(overlap).toBeLessThan(1e-6);
        }
  });
});

describe('stacking', () => {
  it('stacks values and leaves a period out of the whole stack when any part is missing', () => {
    const { bands, totals } = stack([
      { id: 'a', values: [1, 2, 3] },
      { id: 'b', values: [4, null, 6] },
    ]);
    expect(totals).toEqual([5, null, 9]);
    expect(bands[0]).toEqual({ id: 'a', y0: [0, null, 0], y1: [1, null, 3] });
    expect(bands[1]).toEqual({ id: 'b', y0: [1, null, 3], y1: [5, null, 9] });
  });

  it('scales each period to 100 for shares', () => {
    const { bands } = stack(
      [
        { id: 'a', values: [1, 3] },
        { id: 'b', values: [3, 1] },
      ],
      true
    );
    expect(bands[0]!.y1).toEqual([25, 75]);
    expect(bands[1]!.y1).toEqual([100, 100]);
  });
});
