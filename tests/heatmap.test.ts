/**
 * The dashboard's region × year heatmap: which years it shows and how its
 * colour classes are set, so its national row and its legend never reach
 * across a documented change in method.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heatmapClasses, heatmapYears } from '../src/lib/map-data.ts';
import { quantileBreaks } from '../src/lib/stats.ts';
import type { Observation, Status } from '../src/lib/types.ts';

const obs = (g: string, p: string, v: number | null, s: Status = v === null ? 'not_available' : 'ok', b?: string): Observation => ({
  i: 'rate',
  g,
  p,
  v,
  s,
  d: 'test',
  ...(b ? { b } : {}),
});
const regions = [
  { psgc: 'A', mapped: true },
  { psgc: 'B', mapped: true },
  { psgc: 'X', mapped: false },
];

// National figures from 2015, a change in method in 2018, regional figures
// from 2019 with a survey gap in 2021, and a national-only 2024.
const series: Observation[] = [
  obs('PH', '2015', 300),
  obs('PH', '2016', 280),
  obs('PH', '2017', 260),
  obs('PH', '2018', 120),
  ...['2019', '2020', '2022', '2023'].flatMap((p, i) => [obs('PH', p, 100 - i), obs('A', p, 80 + i), obs('B', p, 120 + i), obs('X', p, 900 + i)]),
  obs('PH', '2021', null),
  obs('A', '2021', null),
  obs('B', '2021', null),
  obs('PH', '2024', 90),
  obs('A', '2016', 0, 'not_disaggregated'),
  obs('A', '2020', 5000, 'ok', 'some-breakdown'),
];

describe('heatmap years', () => {
  it('runs from the first to the latest year with a regional figure', () => {
    expect(heatmapYears(series, 'rate')).toEqual(['2019', '2020', '2021', '2022', '2023']);
  });

  it('keeps a gap year inside that span as a column, so it shows as missing', () => {
    expect(heatmapYears(series, 'rate')).toContain('2021');
  });

  it('leaves out national-only years before and after, and regional statuses without a figure', () => {
    const years = heatmapYears(series, 'rate');
    for (const p of ['2015', '2016', '2017', '2018', '2024']) expect(years).not.toContain(p);
  });

  it('is empty when no region has a figure', () => {
    expect(heatmapYears([obs('PH', '2020', 10), obs('A', '2020', null, 'not_disaggregated')], 'rate')).toEqual([]);
    expect(heatmapYears(series, 'other')).toEqual([]);
  });
});

describe('heatmap colour classes', () => {
  it('pools only the mapped regions in the years shown, without breakdowns', () => {
    const years = heatmapYears(series, 'rate');
    const { breaks } = heatmapClasses(series, regions, 'rate', years);
    expect(breaks).toEqual(quantileBreaks([80, 120, 81, 121, 82, 122, 83, 123]));
  });

  it('sets the legend range from the years shown, national row included', () => {
    const years = heatmapYears(series, 'rate');
    expect(heatmapClasses(series, regions, 'rate', years).domain).toEqual([80, 123]);
    // Without the years, national figures from before the change in method stretch the top class.
    expect(heatmapClasses(series, regions, 'rate').domain).toEqual([80, 300]);
  });

  it('has no range when nothing is shown', () => {
    expect(heatmapClasses(series, regions, 'rate', ['1999'])).toEqual({ breaks: quantileBreaks([]) });
  });
});

const bundlePath = 'public/data/v1/dashboard.json';
describe.skipIf(!existsSync(bundlePath))('dashboard heatmap on the published bundle', () => {
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as {
    observations: Observation[];
    regions: { psgc: string; mapped: boolean }[];
    seriesBreaks: { id: string; indicators: string[]; year: number }[];
  };
  const withRegional = [...new Set(bundle.observations.filter(o => o.g !== 'PH').map(o => o.i))].filter(i => i !== 'population_base');

  it('shows only the years with regional figures for the index crime rate, not its pre-2019 national figures', () => {
    const years = heatmapYears(bundle.observations, 'poi_index_rate');
    expect(years).toEqual(['2023', '2024']);
    const { domain } = heatmapClasses(bundle.observations, bundle.regions, 'poi_index_rate', years);
    const shown = bundle.observations.filter(o => o.i === 'poi_index_rate' && !o.b && years.includes(o.p) && o.v !== null && (o.g === 'PH' || bundle.regions.find(r => r.psgc === o.g)?.mapped));
    expect(domain).toEqual([Math.min(...shown.map(o => o.v!)), Math.max(...shown.map(o => o.v!))]);
    // 103.4 is the 2017 national rate, before the 2019 change in method.
    expect(domain![1]).toBeLessThan(103.4);
  });

  it('starts the all-incidents rate at 2020, the first year counted the new way', () => {
    expect(heatmapYears(bundle.observations, 'all_incidents_rate')).toEqual(['2020', '2021', '2022', '2023', '2024']);
  });

  it('keeps the years the safety survey was not run as missing columns', () => {
    expect(heatmapYears(bundle.observations, 'feel_safe')).toEqual(['2019', '2020', '2021', '2022', '2023', '2024']);
  });

  // The heatmap pools its colours over every column, so a documented change
  // in method inside its years would invite exactly the comparison the site
  // rules out. If new regional figures reach across one, this fails: the
  // heatmap (and the map's pooled classes, the spread and the ridgeline)
  // then need to split the years at the change before it is published.
  it('no indicator with regional figures has a change in method inside its heatmap years', () => {
    for (const id of withRegional) {
      const years = heatmapYears(bundle.observations, id);
      if (!years.length) continue;
      const inside = bundle.seriesBreaks.filter(b => b.indicators.includes(id) && String(b.year) > years[0]! && String(b.year) <= years.at(-1)!);
      expect(inside.map(b => `${id}: ${b.id}`)).toEqual([]);
    }
  });
});
