/**
 * Figures as the source prints them: published to the source's own
 * precision, with the source's notes and revision marks kept. Reads the
 * archived PX files, so it needs no build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cells, decodePx, isRevisedNote, parsePx, shownPlaces } from '../scripts/lib/px.ts';
import { decimalsOf, roundDecimal } from '../scripts/lib/round.ts';
import { checkPrecision } from '../scripts/lib/validate.ts';
import { makeGeoResolver } from '../scripts/transforms/common.ts';
import { PSA_TRANSFORMS } from '../scripts/transforms/psa.ts';
import regions from '../data/registry/regions.json';
import seriesBreaks from '../data/registry/series-breaks.json';
import type { Observation } from '../src/lib/types.ts';

const geo = makeGeoResolver(regions as never);
const px = (id: string) => parsePx(decodePx(readFileSync(`data/raw/psa-openstat/${id}.px`)));
const transform = (id: string) => PSA_TRANSFORMS[id]!({ id, px: px(id), geo }).observations;

describe('rounding to a printed precision', () => {
  it('rounds the decimal digits as written, half away from zero', () => {
    expect(roundDecimal('87.324048697727', 2)).toBe(87.32);
    expect(roundDecimal('93.345935727788', 2)).toBe(93.35);
    expect(roundDecimal(1.9489622069438983, 1)).toBe(1.9);
    expect(roundDecimal(57.090708, 1)).toBe(57.1);
    // Binary floating point would print 1.00 and 2.67; the decimal digits say 1.01 and 2.68.
    expect(roundDecimal(1.005, 2)).toBe(1.01);
    expect(roundDecimal('2.675', 2)).toBe(2.68);
    expect(roundDecimal('-0.05', 1)).toBe(-0.1);
    expect(roundDecimal('-0.04', 1)).toBe(0);
    expect(roundDecimal('99.96', 1)).toBe(100);
    expect(roundDecimal('12', 2)).toBe(12);
    expect(() => roundDecimal('abc', 1)).toThrow(/Not a decimal/);
  });

  it('counts the decimals of a figure', () => {
    expect(decimalsOf(85.86)).toBe(2);
    expect(decimalsOf('87.324048697727')).toBe(12);
    expect(decimalsOf(12)).toBe(0);
  });
});

describe('PX precision', () => {
  const SAMPLE = (decimals: string) => `DECIMALS=${decimals};
STUB="Region";
HEADING="Year";
VALUES("Region")="Philippines";
VALUES("Year")="2023","2024";
DATA=
87.324048697727 93.345;
`;

  it('publishes what SHOWDECIMALS shows when the file stores more (Table 17.3: 12 stored, 2 shown)', () => {
    expect(parsePx(SAMPLE('12;\nSHOWDECIMALS=2')).data).toEqual([87.32, 93.35]);
    expect(parsePx(SAMPLE('12;\nSHOWDECIMALS=2')).decimals).toBe(2);
  });

  it('keeps real decimals when SHOWDECIMALS is 0 (Table 17.4 declares 0 beside DECIMALS=2)', () => {
    expect(shownPlaces(2, 0)).toBeNull();
    expect(parsePx(SAMPLE('2;\nSHOWDECIMALS=0')).data).toEqual([87.324048697727, 93.345]);
    expect(parsePx(SAMPLE('2;\nSHOWDECIMALS=0')).decimals).toBe(2);
  });

  it('publishes Table 17.3 clearance efficiencies to two decimals, as PSA shows them', () => {
    const t = px('psy-17-3');
    expect(t.decimals).toBe(2);
    const cce = transform('psy-17-3').filter(o => o.i.endsWith('_cce') && o.v !== null);
    expect(cce.length).toBeGreaterThan(100);
    expect(cce.every(o => decimalsOf(o.v!) <= 2)).toBe(true);
    // Stored as 87.324048697727 for the Philippines, 2018.
    expect(cce.find(o => o.i === 'poi_cce' && o.g === 'PH' && o.p === '2018')?.v).toBe(87.32);
  });

  it('stops the build on a figure more precise than its source publishes, but not on computed ones', () => {
    const o = (v: number, f?: Observation['f']): Observation => ({ i: 'poi_cce', g: 'PH', p: '2024', v, s: 'ok', d: 'psy-17-3', ...(f ? { f } : {}) });
    expect(checkPrecision([o(87.32), o(90)], 2, 'psy-17-3')).toEqual([]);
    expect(checkPrecision([o(87.324)], 2, 'psy-17-3')).toMatchObject([{ rule: 'precision', severity: 'error' }]);
    expect(checkPrecision([o(87.324, ['derived'])], 2, 'psy-17-3')).toEqual([]);
  });
});

describe('PX value notes', () => {
  it('reads the notes a table attaches to values, and which cells they cover', () => {
    const t = px('psy-17-4');
    expect(t.valueNotes).toEqual([
      { variable: 'Total and Average', value: 'Total Crime Incidents', note: '[r] - Revised' },
      { variable: 'Total and Average', value: 'Total Crimes Solved', note: '[r] - Revised' },
      { variable: 'Total and Average', value: 'Average Monthly Crime Rate', note: 'a/' },
      { variable: 'Year', value: '2020', note: '[r] - Revised' },
    ]);
    const first = [...cells(t)][0]!;
    expect(first.labels).toEqual({ Region: 'Philippines', 'Total and Average': 'Total Crime Incidents', Year: '2020' });
    expect(first.notes).toEqual(['[r] - Revised', '[r] - Revised']);
  });

  it('recognises a revision mark, and nothing else', () => {
    expect(isRevisedNote('[r] - Revised')).toBe(true);
    expect(isRevisedNote('Revised figures')).toBe(true);
    expect(isRevisedNote('a/')).toBe(false);
    expect(isRevisedNote('Actual')).toBe(false);
    expect(isRevisedNote('(congested jails only)')).toBe(false);
  });

  it('flags every Table 17.4 figure the table marks as revised: its two count rows, and 2020', () => {
    const obs = transform('psy-17-4');
    const revised = (o: Observation) => !!o.f?.includes('revised');
    for (const o of obs) {
      const marked = o.i === 'all_incidents' || o.i === 'all_solved' || o.p === '2020';
      expect(revised(o), `${o.i} ${o.g} ${o.p}`).toBe(marked);
    }
    expect(obs.filter(revised)).toHaveLength(2 * 5 * 18 + 2 * 18);
  });

  it('marks the change from spending to appropriations in Table 17.34 as a series break', () => {
    const breaks = (seriesBreaks as { breaks: { id: string; indicators: string[]; year: number }[] }).breaks;
    expect(breaks.find(b => b.id === 'budget-basis-2024')).toMatchObject({ indicators: ['cjs_budget'], year: 2024 });
    const budgetYears = Object.fromEntries(px('psy-17-34').valueNotes.filter(n => n.variable === 'Year').map(n => [n.value, n.note]));
    expect(budgetYears).toEqual({ '2020': 'Actual', '2021': 'Actual', '2022': 'Actual', '2023': 'Actual', '2024': 'GAA', '2025': 'GAA' });
  });

  it('keeps the note Table 17.10 attaches to 2024 alone (excluding legal aid requests)', () => {
    // Not a series break yet: the table does not say earlier years included those requests (see the audit report).
    expect(px('psy-17-10').valueNotes).toEqual([{ variable: 'Year', value: '2024', note: 'a/' }]);
    expect(px('psy-17-10').notes).toContain('a/ - Excluding requests for Legal Aid Services and Other Protection Services');
  });
});
