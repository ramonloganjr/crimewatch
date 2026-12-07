/**
 * The numbers the charts draw, checked against the published data (run
 * `npm run data:build` first): parts add up to their published totals, the
 * one derived series is exactly the sum of the lines it combines, and the
 * calendar holds only figures printed in the cited reports.
 */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const built = existsSync('src/generated/site.json');

describe.skipIf(!built)('national crime mix (treemap and stacked area)', async () => {
  const { crimeMixProps } = await import('../src/lib/charts.ts');
  const { obs } = await import('../src/lib/site.ts');
  const mix = crimeMixProps('en');
  const sum = (group: 'index' | 'non-index', y: string) =>
    mix.types.filter(t => t.group === group).reduce((a, t) => a + (t.values[y]?.v ?? 0), 0);

  it('covers every year of PSA Table 17.2', () => {
    expect(mix.years).toEqual(['2018', '2019', '2020', '2021', '2022', '2023', '2024']);
  });

  it('index and non-index types add up to the published totals in every year', () => {
    for (const y of mix.years) {
      expect(sum('index', y), `index ${y}`).toBe(mix.totals.index[y]);
      expect(sum('non-index', y), `non-index ${y}`).toBe(mix.totals['non-index'][y]);
      expect(mix.totals.index[y]! + mix.totals['non-index'][y]!, `all ${y}`).toBe(mix.totals.all[y]);
    }
  });

  it('stacks to the published index-crime total in every year', () => {
    mix.years.forEach((y, i) => {
      const total = mix.stackTypes.reduce((a, t) => a + (t.values[i] ?? NaN), 0);
      expect(total, y).toBe(obs('poi_index', 'PH', y)!.v);
    });
  });

  it('combines carnapping only as the sum of the two published lines', () => {
    const carnapping = mix.stackTypes.find(t => t.id === 'carnapping')!;
    expect(carnapping.combined).toBe(true);
    const at = (y: string) => carnapping.values[mix.years.indexOf(y)];
    // Table 17.2: motor vehicles 5,039 in 2018 (motorcycles included);
    // 247 + 1,928 in 2023 and 279 + 2,103 in 2024 (counted separately).
    expect(at('2018')).toBe(5039);
    expect(at('2023')).toBe(247 + 1928);
    expect(at('2024')).toBe(279 + 2103);
    expect(mix.stackTypes.filter(t => t.combined).map(t => t.id)).toEqual(['carnapping']);
  });

  it('missing types stay missing, never zero', () => {
    const mc = mix.types.find(t => t.id === 'carnapping-mc')!;
    expect(mc.values['2018']).toEqual({ v: null, s: 'not_available' });
    const other = mix.types.find(t => t.id === 'other-nonindex')!;
    expect(other.values['2019']).toEqual({ v: null, s: 'not_applicable' });
  });

  it('names its sources with links to the official tables', () => {
    expect(mix.treemapMeta.sources.map(s => s.table)).toContain('Philippine Statistical Yearbook Table 17.2');
    for (const s of [...mix.treemapMeta.sources, ...mix.stackMeta.sources]) expect(s.href).toMatch(/^https:\/\/openstat\.psa\.gov\.ph\//);
    expect(mix.treemapMeta.period).toBe('2018–2024');
    expect(mix.stackMeta.notes?.length).toBeGreaterThan(0);
  });
});

describe.skipIf(!built)('calendar of provisional PNP figures', async () => {
  const { monthlyFigures, isSingleMonth } = await import('../src/lib/calendar.ts');
  const { curated } = await import('../src/lib/site.ts');
  const { months, spans } = monthlyFigures(curated.pnp.records, ['2025', '2026']);
  const values = (ym: string) => (months.get(ym) ?? []).map(e => e.value).sort((a, b) => a - b);

  it('places only one-month totals printed in the cited reports', () => {
    expect(values('2025-01')).toEqual([3236]);
    expect(values('2025-07')).toEqual([3458]);
    expect(values('2025-09')).toEqual([3226]);
    expect(values('2025-12')).toEqual([2687]);
    expect(values('2026-02')).toEqual([2269]);
    expect(values('2026-07')).toEqual([2209]);
    expect(values('2025-08')).toEqual([3584]);
    expect(values('2026-08')).toEqual([2087]);
    expect(values('2026-09')).toEqual([2063]);
    // Two reports disagree on January 2026: both are kept.
    expect(values('2026-01')).toEqual([2449, 2581]);
    // February 2025 was compared with, but its count was not printed.
    expect(months.has('2025-02')).toBe(false);
    // Crime-type figures (August and September 2026) are not totals and are not placed.
    expect(months.size).toBe(10);
  });

  it('every figure comes from a record and its source', () => {
    const printed = new Set(curated.pnp.records.flatMap(r => [`${r.value}|${r.source}`, `${r.comparison.value}|${r.source}`]));
    for (const list of months.values()) for (const e of list) expect(printed.has(`${e.value}|${e.source}`)).toBe(true);
  });

  it('keeps longer periods whole', () => {
    expect(spans.some(s => s.start === '2026-07-01' && s.end === '2026-09-30' && s.value === 7233)).toBe(true);
    for (const s of spans) expect(isSingleMonth(s)).toBe(false);
  });
});
