import { describe, expect, it } from 'vitest';
import {
  applyCategoryStarts,
  applySeriesBreaks,
  checkLogic,
  checkPublishedRates,
  checkSchema,
  flagLargeChanges,
  reclassifyUndisaggregated,
  reconcile,
} from '../scripts/lib/validate.ts';
import type { Indicator, Observation } from '../src/lib/types.ts';

const ind = (id: string, unit: Indicator['unit'], datasets: string[] = ['a', 'b']): Indicator => ({
  id,
  label: id,
  short: id,
  unit,
  measure: 'recorded-incidents',
  group: 'g',
  description: '',
  datasets,
  mappable: false,
});
const registry = new Map<string, Indicator>([
  ['count', ind('count', 'count')],
  ['pct', ind('pct', 'percent')],
  ['cleared', ind('cleared', 'count')],
  ['total', ind('total', 'count')],
  ['cce', ind('cce', 'percent')],
  ['rate', ind('rate', 'per100k')],
]);
const o = (x: Partial<Observation>): Observation => ({ i: 'count', g: 'PH', p: '2024', v: 1, s: 'ok', d: 'a', ...x });

describe('structure', () => {
  it('passes well-formed observations', () => {
    expect(checkSchema([o({})], registry)).toEqual([]);
  });

  it('rejects negatives, impossible percentages, bad codes and duplicates', () => {
    const issues = checkSchema(
      [o({ v: -1 }), o({ i: 'pct', v: 101 }), o({ g: 'NCR', p: '2023' }), o({ p: '2022' }), o({ p: '2022' })],
      registry
    );
    expect(issues.map(i => i.rule).sort()).toEqual(['duplicate', 'geo-format', 'negative', 'percent-range']);
  });

  it('rejects a value on a missing-data status', () => {
    expect(checkSchema([o({ s: 'not_available', v: 3 })], registry)[0]!.rule).toBe('value-unexpected');
  });
});

describe('nil for every region', () => {
  it('reclassifies when the national count is large', () => {
    const obs = [o({ v: 5000 }), o({ g: '1300000000', v: 0, s: 'zero' }), o({ g: '1400000000', v: 0, s: 'zero' })];
    const issues = reclassifyUndisaggregated(obs, registry);
    expect(issues).toHaveLength(1);
    expect(obs[1]).toMatchObject({ s: 'not_disaggregated', v: null, f: ['reclassified'] });
  });

  it('leaves small national counts alone (national units may hold them)', () => {
    const obs = [o({ v: 3 }), o({ g: '1300000000', v: 0, s: 'zero' }), o({ g: '1400000000', v: 0, s: 'zero' })];
    expect(reclassifyUndisaggregated(obs, registry)).toHaveLength(0);
    expect(obs[1]!.s).toBe('zero');
  });

  it('reclassifies ratios whenever the national value is positive', () => {
    const obs = [o({ i: 'pct', v: 87.3 }), o({ i: 'pct', g: '1300000000', v: 0, s: 'zero' }), o({ i: 'pct', g: '1400000000', v: 0, s: 'zero' })];
    expect(reclassifyUndisaggregated(obs, registry)).toHaveLength(1);
  });
});

describe('reconciliation', () => {
  it('keeps the preferred table and reports agreement', () => {
    const r = reconcile([o({ d: 'b', v: 10 }), o({ d: 'a', v: 10 })], registry);
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0]!.d).toBe('a');
    expect(r.reconciliations[0]!.agree).toBe(true);
  });

  it('warns when tables disagree', () => {
    const r = reconcile([o({ d: 'a', v: 10 }), o({ d: 'b', v: 12 })], registry);
    expect(r.issues[0]!.rule).toBe('source-disagreement');
  });

  it('prefers a published value over a missing one', () => {
    const r = reconcile([o({ d: 'a', v: null, s: 'not_available' }), o({ d: 'b', v: 7 })], registry);
    expect(r.kept[0]!.v).toBe(7);
  });
});

describe('changes over time', () => {
  it('flags a large change and suppresses it at a documented break', () => {
    const a = [o({ p: '2019', v: 1000 }), o({ p: '2020', v: 2000 })];
    expect(flagLargeChanges(a, registry)[0]!.rule).toBe('large-change');

    const b = [o({ p: '2019', v: 1000 }), o({ p: '2020', v: 2000 })];
    applySeriesBreaks(b, [{ id: 'x', indicators: ['count'], year: 2020, note: '', source: '' }]);
    expect(b[1]!.f).toContain('series-break');
    expect(flagLargeChanges(b, registry)).toHaveLength(0);
  });

  it('ignores small absolute changes in counts', () => {
    expect(flagLargeChanges([o({ p: '2023', v: 10 }), o({ p: '2024', v: 40 })], registry)).toHaveLength(0);
  });
});

describe('internal logic', () => {
  it('flags cleared above recorded and ratios that do not match their counts', () => {
    const issues = checkLogic([
      o({ i: 'poi_cleared', v: 120 }),
      o({ i: 'poi_total', v: 100 }),
      o({ i: 'poi_cce', v: 50 }),
    ]);
    expect(issues.map(i => i.rule).sort()).toEqual(['part-exceeds-whole', 'ratio-mismatch']);
  });

  it('flags a published monthly rate inconsistent with counts', () => {
    const issues = checkPublishedRates([o({ i: 'amcr', v: 7 }), o({ i: 'all_incidents_rate', v: 204 })]);
    expect(issues[0]!.rule).toBe('rate-inconsistent');
    expect(checkPublishedRates([o({ i: 'amcr', v: 17 }), o({ i: 'all_incidents_rate', v: 204 })])).toHaveLength(0);
  });
});

describe('categories that begin in a given year', () => {
  const law = [{ id: 'law', indicators: ['vac:new-law'], year: 2019, note: 'Approved in 2019.', source: 't', startsInYear: true }];

  it('shows nil before the start year as not applicable, not zero', () => {
    const rows = [o({ i: 'vac', b: 'new-law', p: '2017', v: 0, s: 'zero' }), o({ i: 'vac', b: 'new-law', p: '2019', v: 0, s: 'zero' })];
    const issues = applyCategoryStarts(rows, law);
    expect(rows[0]).toMatchObject({ s: 'not_applicable', v: null, f: ['reclassified'] });
    expect(rows[1]).toMatchObject({ s: 'zero', v: 0 });
    expect(issues.map(i => i.rule)).toEqual(['nil-before-category']);
  });

  it('keeps counts recorded before the start year and warns about them', () => {
    const rows = [o({ i: 'vac', b: 'new-law', p: '2018', v: 3 })];
    const issues = applyCategoryStarts(rows, law);
    expect(rows[0]).toMatchObject({ s: 'ok', v: 3 });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: 'recorded-before-category', severity: 'warning' });
  });

  it('leaves other breakdowns and breaks without a start alone', () => {
    const rows = [o({ i: 'vac', b: 'old-law', p: '2017', v: 0, s: 'zero' })];
    expect(applyCategoryStarts(rows, [...law, { ...law[0]!, id: 'x', indicators: ['vac:old-law'], startsInYear: undefined }])).toEqual([]);
    expect(rows[0]).toMatchObject({ s: 'zero' });
  });
});
