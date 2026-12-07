/**
 * The homepage dashboard's chart data: sparklines that start at zero and
 * break at gaps and changes in method, wholes split only when their parts
 * add up, ranked parts that keep missing figures listed, and meters that
 * mark an earlier figure only when it can be compared. The second half
 * checks the props built from the published data (run `npm run data:build`).
 * The heatmap's years and colour classes are tested in heatmap.test.ts.
 */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cellHasValue, meterFill, meterMax, partsOfWhole, previousFigure, rankParts, sparkline, yearsWithFigures, type Cell } from '../src/lib/home';

const ok = (v: number): Cell => ({ v, s: 'ok' });
const na: Cell = { v: null, s: 'not_available' };

describe('sparkline', () => {
  it('starts the scale at zero and puts the highest value at the top', () => {
    const s = sparkline([{ p: '2020', v: 50 }, { p: '2021', v: 100 }], { width: 100, height: 40, pad: 0 });
    expect(s.domain).toEqual([0, 100]);
    expect(s.points.map(p => p.y)).toEqual([20, 0]);
    expect(s.segments).toEqual(['M0,20L100,0']);
  });

  it('keeps a fixed top for percentages', () => {
    const s = sparkline([{ p: '2023', v: 50 }], { width: 100, height: 40, pad: 0, max: 100 });
    expect(s.domain).toEqual([0, 100]);
    expect(s.points[0]).toMatchObject({ y: 20, alone: true });
    expect(s.segments).toEqual([]);
  });

  it('breaks the line where a year has no figure, and draws a lone year as a dot', () => {
    const s = sparkline(
      [
        { p: '2019', v: 82.9 },
        { p: '2020', v: 89.8 },
        { p: '2021', v: null },
        { p: '2022', v: 95.3 },
        { p: '2023', v: null },
        { p: '2024', v: 96.7 },
      ],
      { max: 100 }
    );
    expect(s.segments).toHaveLength(1);
    expect(s.points.map(p => [p.p, p.alone])).toEqual([
      ['2019', false],
      ['2020', false],
      ['2022', true],
      ['2024', true],
    ]);
    expect(s.first).toEqual({ p: '2019', v: 82.9 });
    expect(s.last).toEqual({ p: '2024', v: 96.7 });
  });

  it('never joins two years separated by a documented change in method', () => {
    const s = sparkline(
      [
        { p: '2017', v: 103.4 },
        { p: '2018', v: 73.4 },
        { p: '2019', v: 63.6 },
        { p: '2020', v: 40.2 },
      ],
      { breakYears: [2019] }
    );
    expect(s.segments).toHaveLength(2);
    expect(s.segments[0]!.match(/[ML]/g)).toHaveLength(2); // 2017–2018
    expect(s.segments[1]!.match(/[ML]/g)).toHaveLength(2); // 2019–2020
  });

  it('orders periods and copes with no figures at all', () => {
    const s = sparkline([{ p: '2024', v: null }]);
    expect(s.points).toEqual([]);
    expect(s.segments).toEqual([]);
    expect(s.last).toBeUndefined();
    const t = sparkline([{ p: '2021', v: 2 }, { p: '2020', v: 1 }], { pad: 0, width: 10 });
    expect(t.points.map(p => p.p)).toEqual(['2020', '2021']);
  });
});

describe('parts of a whole', () => {
  it('gives shares only when the parts add up exactly to the published total', () => {
    const w = partsOfWhole([{ id: 'a', cell: ok(25) }, { id: 'b', cell: ok(75) }], ok(100));
    expect(w).toEqual({ kind: 'complete', total: 100, parts: [{ id: 'a', value: 25, share: 25 }, { id: 'b', value: 75, share: 75 }] });
  });

  it('says which figure is missing instead of computing shares', () => {
    expect(partsOfWhole([{ id: 'a', cell: ok(25) }, { id: 'b', cell: na }], ok(100))).toEqual({ kind: 'incomplete', missing: ['b'] });
    expect(partsOfWhole([{ id: 'a', cell: ok(25) }, { id: 'b' }], undefined, 'all')).toEqual({ kind: 'incomplete', missing: ['b', 'all'] });
  });

  it('reports parts that do not add up to the total', () => {
    expect(partsOfWhole([{ id: 'a', cell: ok(25) }, { id: 'b', cell: ok(70) }], ok(100))).toEqual({ kind: 'mismatch', total: 100, sum: 95 });
  });

  it('treats a published zero as a value', () => {
    const w = partsOfWhole([{ id: 'a', cell: { v: 0, s: 'zero' } }, { id: 'b', cell: ok(10) }], ok(10));
    expect(w.kind).toBe('complete');
  });
});

describe('ranked parts', () => {
  it('orders by size, largest first, and lists missing figures last in their original order', () => {
    const parts = [
      { id: 'a', cell: ok(5) },
      { id: 'x', cell: na },
      { id: 'b', cell: ok(9) },
      { id: 'y' },
      { id: 'c', cell: ok(5) },
    ];
    expect(rankParts(parts).map(p => p.id)).toEqual(['b', 'a', 'c', 'x', 'y']);
  });
});

describe('meters and the previous figure', () => {
  const series: Record<string, Cell> = { '2019': ok(82.9), '2020': ok(89.8), '2021': na, '2022': ok(95.3), '2023': na, '2024': ok(96.7) };

  it('marks the latest earlier published year, skipping years without a figure', () => {
    const r = previousFigure(series, '2024', { percent: true });
    expect(r.kind).toBe('previous');
    if (r.kind === 'previous') {
      expect(r.p).toBe('2022');
      expect(r.change).toBeCloseTo(1.4, 10);
    }
  });

  it('uses percent change for counts and rates', () => {
    const r = previousFigure({ '2023': ok(200), '2024': ok(150) }, '2024');
    expect(r).toEqual({ kind: 'previous', p: '2023', v: 200, change: -25 });
  });

  it('refuses a comparison across a documented change in method', () => {
    expect(previousFigure({ '2018': ok(73.4), '2019': ok(63.6) }, '2019', { breakYears: [2019] })).toEqual({ kind: 'not-comparable', p: '2018' });
  });

  it('has nothing to mark without a figure this year or before', () => {
    expect(previousFigure(series, '2021')).toEqual({ kind: 'none' });
    expect(previousFigure(series, '2019')).toEqual({ kind: 'none' });
  });

  it('scales a meter to the whole, or further if a published ratio exceeds it', () => {
    expect(meterMax([73.1, 97.7, null])).toBe(100);
    expect(meterMax([104.2])).toBe(104.2);
    expect(meterFill(50, 100)).toBe(0.5);
    expect(meterFill(150, 100)).toBe(1);
    expect(meterFill(-1, 100)).toBe(0);
  });

  it('lists the years in which any series has a figure', () => {
    expect(yearsWithFigures([series, { '2018': ok(1), '2021': na }])).toEqual(['2018', '2019', '2020', '2022', '2024']);
    expect(cellHasValue(na)).toBe(false);
  });
});

const built = existsSync('src/generated/site.json');

describe.skipIf(!built)('homepage dashboard props, from the published data', async () => {
  const { homeKpis, homeSnapshotProps, homeTrendsProps } = await import('../src/lib/charts.ts');
  const { obs } = await import('../src/lib/site.ts');
  const kpis = homeKpis('en');
  const snap = homeSnapshotProps('en');
  const trends = homeTrendsProps('en');

  it('draws each headline figure from its own published series, gaps kept', () => {
    for (const k of kpis) {
      for (const pt of k.points) {
        const o = obs(k.id, 'PH', pt.p);
        expect(pt.v, `${k.id} ${pt.p}`).toBe(o && (o.s === 'ok' || o.s === 'zero') ? o.v : null);
      }
    }
    const safe = kpis.find(k => k.id === 'feel_safe')!;
    expect(safe.points.filter(p => p.v === null).map(p => p.p)).toEqual(['2021', '2023']);
    // Index crimes are counted differently from 2019 (focus crimes): the line breaks there.
    expect(kpis.find(k => k.id === 'poi_index_rate')!.breakYears).toContain(2019);
  });

  it('splits all incidents into parts that reconcile with the published total in every year that has them', () => {
    for (const y of snap.years) {
      const c = snap.composition[y]!;
      const w = partsOfWhole(c.parts, c.total);
      if (Number(y) >= 2020) {
        expect(w.kind, y).toBe('complete');
        if (w.kind === 'complete') expect(w.parts.reduce((a, p) => a + p.value, 0)).toBe(obs('all_incidents', 'PH', y)!.v);
        // From 2020 a total that did not add up would be reported, never swapped for another split.
        expect(c.fallback, y).toBeUndefined();
      } else {
        // Public safety incidents were added to the total in 2020: the peace-and-order split is shown, and it adds up.
        expect(w.kind, y).toBe('incomplete');
        const f = partsOfWhole(c.fallback!.parts, c.fallback!.total);
        expect(f.kind, y).toBe('complete');
        if (f.kind === 'complete') expect(f.parts.reduce((a, p) => a + p.value, 0)).toBe(obs('poi_total', 'PH', y)!.v);
      }
    }
  });

  it('lists the index crime types so that they add up to the published index total', () => {
    for (const y of snap.years) {
      const sum = snap.types.reduce((a, t) => a + (t.values[y]?.v ?? NaN), 0);
      expect(sum, y).toBe(snap.indexTotal[y]!.v);
    }
  });

  it('keeps missing survey rounds missing on the meters', () => {
    const safe = snap.meters.find(m => m.id === 'feel_safe')!;
    expect(safe.values['2021']?.v ?? null).toBeNull();
    expect(safe.values['2021']?.s).toBe('not_available');
    expect(safe.values['2024']?.v).toBe(obs('feel_safe', 'PH', '2024')!.v);
  });

  it('offers trend views whose series are the published national figures', () => {
    expect(trends.views.length).toBeGreaterThanOrEqual(4);
    for (const v of trends.views)
      for (const s of v.series)
        for (const pt of s.points) {
          const [i] = s.id.split('-PH-');
          const o = obs(i!, 'PH', pt.p);
          expect(pt.v, `${s.id} ${pt.p}`).toBe(o && (o.s === 'ok' || o.s === 'zero') ? o.v : null);
        }
  });
});
