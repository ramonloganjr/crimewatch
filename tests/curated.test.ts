import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  crossCheckPnp,
  validateDahas,
  validatePnp,
  validateSws,
  type DahasFile,
  type PnpFile,
  type PnpRecord,
  type SwsFile,
} from '../scripts/lib/curated.ts';
import type { Observation } from '../src/lib/types.ts';

const src = {
  s1: { outlet: 'Outlet', headline: 'h', url: 'https://example.org/a', published: '2026-01-03', attributedTo: 'PNP', retrieved: '2026-11-26' },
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

describe('curated files as committed', () => {
  const pnp = JSON.parse(readFileSync('data/curated/pnp-statements.json', 'utf8')) as PnpFile;
  const sws = JSON.parse(readFileSync('data/curated/sws-victimization.json', 'utf8')) as SwsFile;
  const dahas = JSON.parse(readFileSync('data/curated/dahas.json', 'utf8')) as DahasFile;

  it('have no structural errors', () => {
    const all = [...validatePnp(pnp), ...validateSws(sws), ...validateDahas(dahas)];
    expect(all.filter(i => i.severity === 'error')).toEqual([]);
  });

  it('keep the values read from each source (hand-checked)', () => {
    const r = (id: string) => pnp.records.find(x => x.id === id)!;
    expect(r('fy2025-total')).toMatchObject({ value: 35717, comparison: { value: 40771 } });
    expect(r('fy2025-rape')).toMatchObject({ value: 7662, comparison: { value: 9910 } });
    expect(r('2026-q3-yoy')).toMatchObject({ value: 7233, comparison: { value: 10296 } });
    const v = (m: string, round: string) => sws.values.find(x => x.measure === m && x.round === round)!;
    expect(v('any_common', '2026-06').national).toBe(10.0);
    expect(v('cybercrime', '2026-06').ncr).toBe(13.4);
    expect(v('any_common', '2025-06').national).toBe(8.6);
    expect(dahas.years.find(y => y.year === '2025')!.killings).toBe(269);
  });

  it('surface the known problems in the reported figures', () => {
    validatePnp(pnp);
    const flagged = (flag: string) => pnp.records.filter(x => x.flags?.includes(flag)).map(x => x.id);
    expect(flagged('conflicting-reports').sort()).toEqual(['2026-01-mom', '2026-01-yoy']);
    expect(flagged('stated-change-mismatch')).toEqual(['2026-q2-qoq']);
    expect(flagged('subperiods-do-not-add-up')).toEqual(['2026-01-02-yoy']);
  });

  it('attribute every survey round and keep components within totals', () => {
    expect(validateSws(sws).filter(i => i.rule === 'survey-part-exceeds-whole')).toEqual([]);
    for (const round of sws.rounds) expect(sws.sources[round.source]).toBeDefined();
  });
});
