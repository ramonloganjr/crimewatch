import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crossCheckPdea,
  crossCheckPnp,
  validateDahas,
  validatePdea,
  validatePnp,
  validateSws,
  type DahasFile,
  type PdeaFile,
  type PdeaRecord,
  type PnpFile,
  type PnpRecord,
  type SwsFile,
} from '../scripts/lib/curated.ts';
import type { Observation } from '../src/lib/types.ts';

const src = {
  s1: { outlet: 'Outlet', headline: 'h', url: 'https://example.org/a', published: '2026-01-03', attributedTo: 'PNP', retrieved: '2026-11-26' },
  s2: { outlet: 'Other outlet', headline: 'h', url: 'https://example.org/b', published: '2026-01-04', attributedTo: 'PNP', retrieved: '2026-11-26' },
};
const rec = (x: Partial<PnpRecord>): PnpRecord => ({
  id: Math.random().toString(36).slice(2),
  type: null,
  period: { start: '2026-01-01', end: '2026-01-31', label: 'January 2026' },
  value: 100,
  comparison: { period: { start: '2025-01-01', end: '2025-01-31', label: 'January 2025' }, value: 200 },
  statedChangePct: -50,
  source: 's1',
  ...x,
});
const file = (records: PnpRecord[]): PnpFile => ({
  dataset: { id: 'pnp-statements', title: '', tier: '', publisher: 'pnp', definition: '', caveats: [] },
  records,
  sources: src,
});

describe('provisional statements', () => {
  it('accepts a consistent record and computes the change', () => {
    const f = file([rec({})]);
    expect(validatePnp(f)).toEqual([]);
    expect(f.records[0]!.computedChangePct).toBe(-50);
  });

  it('flags a stated percentage that its own counts do not support', () => {
    const f = file([rec({ value: 7883, comparison: { period: { start: null, end: null, label: 'previous' }, value: 9506 }, statedChangePct: -20.6 })]);
    const issues = validatePnp(f);
    expect(issues.map(i => i.rule)).toContain('stated-change-mismatch');
    expect(f.records[0]!.flags).toContain('stated-change-mismatch');
  });

  it('flags two different totals for the same period without choosing one', () => {
    const f = file([rec({ value: 2449, statedChangePct: null }), rec({ value: 2581, statedChangePct: null })]);
    const issues = validatePnp(f);
    expect(issues.filter(i => i.rule === 'conflicting-reports')).toHaveLength(1);
    expect(f.records.every(r => r.flags!.includes('conflicting-reports'))).toBe(true);
  });

  it('checks that months add up to the two-month total', () => {
    const jan = rec({ value: 2449, statedChangePct: null });
    const feb = rec({ value: 2269, statedChangePct: null, period: { start: '2026-02-01', end: '2026-02-28', label: 'February 2026' } });
    const both = rec({ value: 4532, statedChangePct: null, period: { start: '2026-01-01', end: '2026-02-28', label: 'January–February 2026' } });
    expect(validatePnp(file([jan, feb, both])).map(i => i.rule)).toContain('subperiods-do-not-add-up');
    const ok = rec({ value: 4718, statedChangePct: null, period: { start: '2026-01-01', end: '2026-02-28', label: 'January–February 2026' } });
    expect(validatePnp(file([jan, feb, ok])).map(i => i.rule)).not.toContain('subperiods-do-not-add-up');
  });

  it('rejects missing sources, bad dates and negative values', () => {
    const issues = validatePnp(file([rec({ source: 'nope' }), rec({ value: -1 }), rec({ period: { start: '2026-02-01', end: '2026-01-01', label: 'x' } })]));
    expect(issues.filter(i => i.severity === 'error').map(i => i.rule).sort()).toEqual(['curated-period', 'curated-source-missing', 'curated-value']);
  });

  it('holds the earlier figure to the same rules: a whole number, real dates, a difference that matches', () => {
    const jan25 = { start: '2025-01-01', end: '2025-01-31', label: 'January 2025' };
    const errors = (r: PnpRecord) => validatePnp(file([r])).filter(i => i.severity === 'error').map(i => i.rule);
    expect(errors(rec({ comparison: { period: jan25, value: -5 }, statedChangePct: null }))).toEqual(['curated-value']);
    expect(errors(rec({ comparison: { period: jan25, value: 12.5 }, statedChangePct: null }))).toEqual(['curated-value']);
    expect(errors(rec({ comparison: { period: { start: '2025-01-01', end: null, label: 'x' }, value: 200 } }))).toEqual(['curated-period']);
    expect(errors(rec({ comparison: { period: { start: '2025-02-01', end: '2025-01-01', label: 'x' }, value: 200 } }))).toEqual(['curated-period']);
    // No dates at all is allowed: some reports do not say which period they compare with.
    expect(errors(rec({ comparison: { period: { start: null, end: null, label: 'previous period' }, value: 200 } }))).toEqual([]);
    // "566 fewer than February 2025": value minus the earlier figure.
    expect(errors(rec({ value: 2269, comparison: { period: jan25, value: null, statedDifference: -566 }, statedChangePct: null }))).toEqual([]);
    expect(errors(rec({ value: 2269, comparison: { period: jan25, value: 2835, statedDifference: -566 }, statedChangePct: null }))).toEqual([]);
    expect(errors(rec({ value: 2269, comparison: { period: jan25, value: 2800, statedDifference: -566 }, statedChangePct: null }))).toEqual(['curated-field']);
  });

  it('flags a later report that gives a different figure for an earlier period', () => {
    // Two reports compare with January 2025 but print different counts for it.
    const a = rec({ value: 2449, comparison: { period: { start: '2025-01-01', end: '2025-01-31', label: 'January 2025' }, value: 3236 }, statedChangePct: null });
    const b = rec({ value: 900, period: { start: '2025-01-01', end: '2025-01-31', label: 'January 2025' }, comparison: { period: { start: '2024-01-01', end: '2024-01-31', label: 'January 2024' }, value: 1000 }, statedChangePct: null, source: 's2' });
    const issues = validatePnp(file([a, b])).filter(i => i.rule === 'conflicting-reports');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.params).toMatchObject({ a: '3,236', b: '900', outletB: 'Other outlet' });
    expect(a.flags).toEqual(['conflicting-reports']);
    expect(b.flags).toEqual(['conflicting-reports']);
  });

  it('checks that the earlier months add up to the earlier quarter a report compares with', () => {
    const month = (m: string, label: string, end: string, v: number, base: number) =>
      rec({ value: v, period: { start: `2026-${m}-01`, end: `2026-${m}-${end}`, label: `${label} 2026` }, comparison: { period: { start: `2025-${m}-01`, end: `2025-${m}-${end}`, label: `${label} 2025` }, value: base }, statedChangePct: null });
    const months = [month('07', 'July', '31', 2209, 3458), month('08', 'August', '31', 2087, 3584), month('09', 'September', '30', 2063, 3226)];
    const quarter = (base: number) =>
      rec({ value: 6359, period: { start: '2026-07-01', end: '2026-09-30', label: 'July–September 2026' }, comparison: { period: { start: '2025-07-01', end: '2025-09-30', label: 'July–September 2025' }, value: base }, statedChangePct: null });
    const bad = quarter(10296);
    const issues = validatePnp(file([...months, bad])).filter(i => i.rule === 'subperiods-do-not-add-up');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ period: 'July–September 2025', params: { value: '10,296', sums: '10,268' } });
    expect(bad.flags).toEqual(['subperiods-do-not-add-up']);
    const good = quarter(10268);
    expect(validatePnp(file([...months, good])).filter(i => i.rule === 'subperiods-do-not-add-up')).toEqual([]);
    expect(good.flags).toEqual([]);
  });

  it('rejects unknown crime types and repeated corroborating reports', () => {
    const issues = validatePnp(file([rec({ type: 'arson' }), rec({ alsoReportedBy: ['s1'] }), rec({ alsoReportedBy: ['nope'] })]));
    expect(issues.filter(i => i.severity === 'error').map(i => i.rule).sort()).toEqual(['curated-field', 'curated-source-missing', 'curated-type']);
  });

  it('checks crime types against a total that another outlet printed alongside them', () => {
    const total = rec({ value: 100, comparison: { period: { start: '2025-01-01', end: '2025-01-31', label: 'January 2025' }, value: 200 }, alsoReportedBy: ['s2'] });
    const a = rec({ type: 'theft', value: 70, comparison: { period: total.comparison.period, value: 120 }, statedChangePct: null, source: 's2' });
    const b = rec({ type: 'rape', value: 40, comparison: { period: total.comparison.period, value: 90 }, statedChangePct: null, source: 's2' });
    expect(validatePnp(file([total, a, b])).filter(i => i.rule === 'types-exceed-total')).toHaveLength(2);
    const c = rec({ type: 'rape', value: 20, comparison: { period: total.comparison.period, value: 60 }, statedChangePct: null, source: 's2' });
    const issues = validatePnp(file([total, a, c]));
    expect(issues.map(i => i.rule)).not.toContain('types-exceed-total');
    expect(issues.find(i => i.rule === 'types-incomplete')?.params).toMatchObject({ sum: '90', total: '100', rest: '10' });
  });

  it('compares like with like against the official yearbook', () => {
    const fy = rec({
      period: { start: '2025-01-01', end: '2025-12-31', label: '2025' },
      comparison: { period: { start: '2024-01-01', end: '2024-12-31', label: '2024' }, value: 40771 },
      value: 35717,
      statedChangePct: -12.4,
    });
    const official: Observation[] = [
      { i: 'poi_index', g: 'PH', p: '2024', v: 38844, s: 'ok', d: 'psy-17-3' },
      { i: 'poi_by_type', b: 'special-complex', g: 'PH', p: '2024', v: 177, s: 'ok', d: 'psy-17-2' },
    ];
    const checks = crossCheckPnp(file([fy]), official);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ period: '2024', provisional: 40771, official: 38667 });
  });
});

describe('PDEA statements', () => {
  const pdeaRec = (x: Partial<PdeaRecord>): PdeaRecord => ({
    id: Math.random().toString(36).slice(2),
    indicator: 'drug_arrests',
    period: { start: '2025-01-01', end: '2025-12-31', label: '2025' },
    value: 51614,
    comparison: { period: { start: '2024-01-01', end: '2024-12-31', label: '2024' }, value: 51264 },
    statedChangePct: null,
    source: 's1',
    ...x,
  });
  const pdeaFile = (records: PdeaRecord[]): PdeaFile => ({
    dataset: { id: 'pdea-statements', title: '', tier: '', publisher: 'pdea', definition: '', caveats: [] },
    records,
    sources: src,
  });

  it('computes the change and flags a stated one its counts do not support', () => {
    const f = pdeaFile([pdeaRec({}), pdeaRec({ indicator: 'drug_operations', value: 39491, comparison: { period: { start: '2024-01-01', end: '2024-12-31', label: '2024' }, value: 38545 }, statedChangePct: 5 })]);
    const issues = validatePdea(f);
    expect(f.records[0]!.computedChangePct).toBe(0.68);
    expect(f.records[1]!.computedChangePct).toBe(2.45);
    expect(issues.map(i => i.rule)).toEqual(['stated-change-mismatch']);
  });

  it('rejects unknown indicators, missing sources and conflicting totals', () => {
    const issues = validatePdea(pdeaFile([pdeaRec({ indicator: 'drug_seizures' as PdeaRecord['indicator'] }), pdeaRec({ comparisonSource: 'nope' }), pdeaRec({ value: 51000 })]));
    expect(issues.filter(i => i.severity === 'error').map(i => i.rule).sort()).toEqual(['curated-indicator', 'curated-source-missing']);
    expect(issues.filter(i => i.rule === 'conflicting-reports').length).toBeGreaterThan(0);
  });

  it('compares the earlier statement with the yearbook, citing the report it came from', () => {
    const official: Observation[] = [
      { i: 'drug_arrests', g: 'PH', p: '2024', v: 51275, s: 'ok', d: 'psy-17-16' },
      { i: 'drug_arrests', g: 'NCR', p: '2024', v: 1, s: 'ok', d: 'psy-17-16' },
    ];
    const checks = crossCheckPdea(pdeaFile([pdeaRec({ comparisonSource: 's2' })]), official);
    expect(checks).toEqual([
      { collection: 'pdea-statements', measure: 'drug_arrests', period: '2024', provisional: 51264, provisionalSource: 's2', official: 51275, officialDataset: 'psy-17-16', differencePct: -0.02 },
    ]);
  });
});

describe('curated files as committed', () => {
  const pnp = JSON.parse(readFileSync('data/curated/pnp-statements.json', 'utf8')) as PnpFile;
  const sws = JSON.parse(readFileSync('data/curated/sws-victimization.json', 'utf8')) as SwsFile;
  const dahas = JSON.parse(readFileSync('data/curated/dahas.json', 'utf8')) as DahasFile;
  const pdea = JSON.parse(readFileSync('data/curated/pdea-statements.json', 'utf8')) as PdeaFile;

  it('have no structural errors', () => {
    const all = [...validatePnp(pnp), ...validateSws(sws), ...validateDahas(dahas), ...validatePdea(pdea)];
    expect(all.filter(i => i.severity === 'error')).toEqual([]);
  });

  it('keep the values read from each source (hand-checked)', () => {
    const r = (id: string) => pnp.records.find(x => x.id === id)!;
    expect(r('fy2025-total')).toMatchObject({ value: 35717, comparison: { value: 40771 } });
    expect(r('fy2025-rape')).toMatchObject({ value: 7662, comparison: { value: 9910 } });
    expect(r('2026-q3-yoy')).toMatchObject({ value: 7233, comparison: { value: 10296 } });
    expect(r('2026-01-03-12-yoy')).toMatchObject({ value: 6377, comparison: { value: 7301 }, statedChangePct: -12.66 });
    expect(r('2026-08-yoy')).toMatchObject({ value: 2087, comparison: { value: 3584 }, alsoReportedBy: ['philstar-2026-09-09'] });
    expect(r('2026-08-rape')).toMatchObject({ value: 318, comparison: { value: 769 } });
    expect(r('2026-09-murder')).toMatchObject({ value: 242, comparison: { value: 237 } });
    expect(r('2026-09-theft')).toMatchObject({ value: 803, comparison: { value: 1176 } });
    expect(r('2026-09-11-yoy')).toMatchObject({ value: 7340, comparison: { value: 9849 }, statedChangePct: -25 });
    // September 2026: the eight focus crimes add up exactly to the reported total in both years.
    const sept = pnp.records.filter(x => x.type !== null && x.id.startsWith('2026-09-') && x.period.start === '2026-09-01' && x.period.end === '2026-09-30');
    expect(sept).toHaveLength(8);
    expect(sept.reduce((a, x) => a + x.value, 0)).toBe(r('2026-09-yoy').value);
    expect(sept.reduce((a, x) => a + x.comparison.value!, 0)).toBe(r('2026-09-yoy').comparison.value);
    // Statements read but not recorded, each with its reason.
    expect(pnp.reviewed?.map(x => `${x.outlet} ${x.published} ${x.reason}`)).toEqual([
      'The Manila Times 2026-05-04 no-counts',
      'The Philippine Star 2026-05-26 approximate-counts',
      'GMA News 2026-03-18 all-crimes-no-counts',
    ]);
    const p = (id: string) => pdea.records.find(x => x.id === id)!;
    expect(p('fy2025-arrests')).toMatchObject({ value: 51614, comparison: { value: 51264 } });
    expect(p('fy2025-operations')).toMatchObject({ value: 39491, comparison: { value: 38545 } });
    const v = (m: string, round: string) => sws.values.find(x => x.measure === m && x.round === round)!;
    expect(v('any_common', '2026-06').national).toBe(10.0);
    expect(v('cybercrime', '2026-06').ncr).toBe(13.4);
    expect(v('any_common', '2025-06').national).toBe(8.6);
    expect(dahas.years.find(y => y.year === '2025')!.killings).toBe(269);
  });

  it('surface the known problems in the reported figures', () => {
    validatePnp(pnp);
    const flagged = (flag: string) => pnp.records.filter(x => x.flags?.includes(flag)).map(x => x.id);
    // January 2026: GMA News gave 2,449 focus crimes and 331 rapes on 2 February, and 2,581 and 400 on 26 February.
    expect(flagged('conflicting-reports').sort()).toEqual(['2026-01-mom', '2026-01-rape-mom', '2026-01-rape-yoy', '2026-01-yoy']);
    expect(flagged('stated-change-mismatch')).toEqual(['2026-q2-qoq']);
    // July–September 2026 is reported as 7,233, but the monthly figures add up to 6,359; and the
    // July–September 2025 figure it is compared with (10,296) is not the sum of the months reported for 2025 (10,268).
    expect(flagged('subperiods-do-not-add-up').sort()).toEqual(['2026-01-02-yoy', '2026-q3-yoy']);
    const subperiods = validatePnp(pnp).filter(i => i.rule === 'subperiods-do-not-add-up');
    expect(subperiods.map(i => i.period)).toEqual(['January–February 2026', 'July–September 2026', 'July–September 2025']);
    expect(subperiods.at(-1)!.params).toMatchObject({ value: '10,296', sums: '10,268' });
  });

  it('keep the crime types GMA News gave for January 2026 against December 2025 (26 February 2026)', () => {
    const r = (id: string) => pnp.records.find(x => x.id === id)!;
    expect(r('2026-01-murder-mom')).toMatchObject({ value: 284, comparison: { value: 319 }, source: 'gma-2026-02-26' });
    expect(r('2026-01-physical-injury-mom')).toMatchObject({ value: 299, comparison: { value: 427 } });
    expect(r('2026-01-rape-mom')).toMatchObject({ value: 400, comparison: { value: 516 } });
    expect(r('2026-01-carnapping-mc-mom')).toMatchObject({ value: 149, comparison: { value: 162 } });
  });

  it('attribute every survey round and keep components within totals', () => {
    expect(validateSws(sws).filter(i => i.rule === 'survey-part-exceeds-whole')).toEqual([]);
    for (const round of sws.rounds) expect(sws.sources[round.source]).toBeDefined();
  });
});
