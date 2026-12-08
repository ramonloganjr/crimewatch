import { describe, expect, it } from 'vitest';
import {
  applyCategoryStarts,
  applySeriesBreaks,
  checkComponentSums,
  checkLogic,
  checkPublishedRates,
  checkSchema,
  flagLargeChanges,
  markNegrosStructure,
  reclassifyUndisaggregated,
  reconcile,
} from '../scripts/lib/validate.ts';
import { readFileSync } from 'node:fs';
import type { Breakdown, Indicator, Observation } from '../src/lib/types.ts';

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

describe('totals and their parts', () => {
  const bd = (id: string, indicator: string, parent?: string) => ({ id, indicator, ...(parent ? { parent } : {}) });

  it('checks a total against its parts and reports the gap', () => {
    const rows = [o({ i: 'poi_total', v: 300 }), o({ i: 'poi_index', v: 100 }), o({ i: 'poi_nonindex', v: 200 })];
    expect(checkComponentSums(rows, [])).toEqual([]);
    rows[2]!.v = 190;
    const [issue, ...rest] = checkComponentSums(rows, []);
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ rule: 'parts-do-not-add-up', severity: 'warning', indicator: 'poi_total', geo: 'PH', period: '2024' });
    expect(issue!.params).toEqual({ breakdown: '', value: '300', sum: '290' });
    expect(issue!.message).toBe('Published as 300, but the parts published with it add up to 290. Both are shown as published; check the source before using them.');
  });

  it('counts a part the source marks as missing as nothing, and skips a total whose part is not published at all', () => {
    // PSA published no public safety line before 2020; all incidents were peace and order.
    const national = [o({ i: 'all_incidents', v: 100 }), o({ i: 'poi_total', v: 100 }), o({ i: 'psi_total', v: null, s: 'not_available' })];
    expect(checkComponentSums(national, [])).toEqual([]);
    // Regional tables give all incidents and peace and order, but no public safety line.
    const regional = [o({ i: 'all_incidents', g: '0100000000', v: 150 }), o({ i: 'poi_total', g: '0100000000', v: 100 })];
    expect(checkComponentSums(regional, [])).toEqual([]);
    regional.push(o({ i: 'psi_total', g: '0100000000', v: 40 }));
    expect(checkComponentSums(regional, []).map(i => i.params?.sum)).toEqual(['140']);
  });

  it('uses the finer lines when the source split one line in two', () => {
    const t = (b: string, v: number | null) => o({ i: 'poi_by_type', b, v, s: v === null ? 'not_available' : 'ok' });
    const to2022 = [o({ i: 'poi_nonindex', v: 60 }), t('special-laws', 40), t('focus-attempted-frustrated', 15), t('other-nonindex', 5)];
    const from2023 = [o({ i: 'poi_nonindex', v: 60 }), t('special-laws', 40), t('focus-attempted-frustrated', null), t('focus-attempted', 9), t('focus-frustrated', 6), t('other-nonindex', 5)];
    expect(checkComponentSums(to2022, [])).toEqual([]);
    expect(checkComponentSums(from2023, [])).toEqual([]);
    from2023[4]!.v = 5;
    expect(checkComponentSums(from2023, []).map(i => i.params?.sum)).toEqual(['59']);
  });

  it('checks breakdown lines against their parent only where the children divide it', () => {
    const budget = [o({ i: 'cjs_budget', b: 'prosecution', v: 3.3 }), o({ i: 'cjs_budget', b: 'napros', v: 1.1 }), o({ i: 'cjs_budget', b: 'omb', v: 2.2 })];
    const tree = [bd('prosecution', 'cjs_budget'), bd('napros', 'cjs_budget', 'prosecution'), bd('omb', 'cjs_budget', 'prosecution')];
    expect(checkComponentSums(budget, tree)).toEqual([]); // 1.1 + 2.2 is not exactly 3.3 in binary
    budget[2]!.v = 2.3;
    const [issue] = checkComponentSums(budget, tree);
    expect(issue!.message).toMatch(/^\[prosecution\] Published as 3\.3, but the parts published with it add up to 3\.4\./);
    expect(issue!.params).toMatchObject({ breakdown: 'prosecution', value: '3.3', sum: '3.4' });
    // An "of which" line is a subset, not a division.
    const vaw = [o({ i: 'vaw_cases', b: 'anti-rape', v: 2678 }), o({ i: 'vaw_cases', b: 'incestuous-rape', v: 198 })];
    expect(checkComponentSums(vaw, [bd('anti-rape', 'vaw_cases'), bd('incestuous-rape', 'vaw_cases', 'anti-rape')])).toEqual([]);
  });

  it('finds every published total equal to its published parts', () => {
    const published: Observation[] = JSON.parse(readFileSync('public/data/v1/observations.json', 'utf8'));
    const breakdowns: Breakdown[] = JSON.parse(readFileSync('public/data/v1/breakdowns.json', 'utf8'));
    expect(checkComponentSums(published, breakdowns)).toEqual([]);
    // The check reaches the real lines: a murder count one too high breaks the national index total.
    const murder = published.findIndex(x => x.i === 'poi_by_type' && x.b === 'murder' && x.g === 'PH' && x.p === '2024');
    const changed = published.map((x, n) => (n === murder ? { ...x, v: x.v! + 1 } : x));
    expect(checkComponentSums(changed, breakdowns).map(i => `${i.indicator} ${i.period}`)).toEqual(['poi_index 2024']);
  });
});

describe('the Negros Island Region (Republic Act No. 12000, 2024)', () => {
  const VI = '0600000000';
  const VII = '0700000000';
  const NIR = '1800000000';
  const flagged = (rows: Observation[]) => rows.filter(r => r.f?.includes('regional-structure-pre-2024')).map(r => `${r.g} ${r.p}`);

  it('flags earlier Region VI and VII figures in a table that starts giving NIR', () => {
    // PSA SDG 16.1.4 (feeling safe at night): NIR from 2024 only.
    const rows = [VI, VII].flatMap(g => ['2022', '2024'].map(p => o({ i: 'feel_safe', d: 'sdg-16-1-4', g, p })));
    rows.push(o({ i: 'feel_safe', d: 'sdg-16-1-4', g: NIR, p: '2024' }), o({ i: 'feel_safe', d: 'sdg-16-1-4', g: VI, p: '2023', v: null, s: 'not_available' }));
    expect(markNegrosStructure(rows)).toBe(2);
    expect(flagged(rows)).toEqual([`${VI} 2022`, `${VII} 2022`]);
    expect(markNegrosStructure(rows)).toBe(0); // flagged once
  });

  it('leaves tables restated to the new regions, and tables without NIR, as they are', () => {
    // The 2024 census restates 2010-2020 to the 18 regions, NIR included.
    const census = ['2020', '2024'].flatMap(p => [VI, VII, NIR].map(g => o({ i: 'population', d: 'census-population', g, p })));
    const police = [VI, VII].map(g => o({ i: 'poi_total', d: 'psy-17-3', g, p: '2022' }));
    expect(markNegrosStructure([...census, ...police])).toBe(0);
    expect(flagged([...census, ...police])).toEqual([]);
  });
});
