/**
 * The map's colour scales: the crime gradient runs from light blue (zero)
 * to deep red (highest), darkens evenly and never runs backwards, and both
 * maps on the site get their data and colours from the same functions.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CRIME_RAMP, classScale, crimeColor, crimeGradientCss, gradientScale, hexToOklab, inkOnCrime, isCrimeRate, oklabToHex } from '../src/lib/map-scale.ts';

const L = (hex: string) => hexToOklab(hex)[0];

describe('crime gradient', () => {
  it('runs from light blue at zero to deep red at the top', () => {
    expect(crimeColor(0)).toBe(CRIME_RAMP[0]);
    expect(crimeColor(1)).toBe(CRIME_RAMP.at(-1));
    const [, a0, b0] = hexToOklab(crimeColor(0));
    const [, a1, b1] = hexToOklab(crimeColor(1));
    expect(b0).toBeLessThan(0); // blue
    expect(a1).toBeGreaterThan(0.1); // red
    expect(Math.abs(b1)).toBeLessThan(a1);
  });

  it('gets darker at every step, by similar amounts', () => {
    const steps = Array.from({ length: 41 }, (_, i) => L(crimeColor(i / 40)));
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeLessThan(steps[i - 1]!);
    const diffs = steps.slice(1).map((v, i) => steps[i]! - v);
    expect(Math.max(...diffs) / Math.min(...diffs)).toBeLessThan(1.6);
    expect(steps[0]! - steps.at(-1)!).toBeGreaterThan(0.5);
  });

  it('clamps out-of-range and missing positions instead of inventing colours', () => {
    expect(crimeColor(-1)).toBe(CRIME_RAMP[0]);
    expect(crimeColor(2)).toBe(CRIME_RAMP.at(-1));
    expect(crimeColor(Number.NaN)).toBe(CRIME_RAMP[0]);
  });

  it('round-trips colours through OKLab', () => {
    for (const hex of CRIME_RAMP) expect(oklabToHex(hexToOklab(hex))).toBe(hex);
  });

  it('draws the legend bar with the same stops', () => {
    const css = crimeGradientCss();
    for (const hex of CRIME_RAMP) expect(css).toContain(hex);
  });

  it('keeps labels readable on any fill', () => {
    expect(inkOnCrime(CRIME_RAMP[0])).toBe('#0c1b33');
    expect(inkOnCrime(CRIME_RAMP.at(-1)!)).toBe('#ffffff');
  });
});

describe('scales', () => {
  it('maps zero to light blue and the highest region to deep red', () => {
    const s = gradientScale([18.7, 32.0, 49.7]);
    expect(s.kind).toBe('gradient');
    expect(s.domain).toEqual([0, 49.7]);
    expect(s.color(0)).toBe(CRIME_RAMP[0]);
    expect(s.color(49.7)).toBe(CRIME_RAMP.at(-1));
    expect(L(s.color(18.7))).toBeGreaterThan(L(s.color(32)));
    if (s.kind === 'gradient') expect(s.ticks.every(t => t >= 0 && t < 49.7)).toBe(true);
  });

  it('uses the crime gradient only for crime rates', () => {
    expect(isCrimeRate({ measure: 'rate' })).toBe(true);
    for (const m of ['efficiency-ratio', 'perception-survey', 'congestion-rate', 'custody-population']) expect(isCrimeRate({ measure: m })).toBe(false);
    const c = classScale([80, 85, 90, 95, 99]);
    expect(c.kind).toBe('classes');
    expect(CRIME_RAMP).not.toContain(c.color(99));
  });
});

const bundlePath = 'public/data/v1/dashboard.json';
describe.skipIf(!existsSync(bundlePath))('shared map data', async () => {
  const { indexObservations, mapDataFor, mapScaleFor, regionalYears } = await import('../src/lib/map-data.ts');
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8'));
  const index = indexObservations(bundle.observations);
  const ind = bundle.indicators.find((i: { id: string }) => i.id === 'poi_index_rate');

  it('keeps missing regional figures missing, with their status', () => {
    expect(regionalYears(bundle.observations, 'poi_index_rate')).toEqual(['2023', '2024']);
    const d2020 = mapDataFor(index, bundle.regions, 'poi_index_rate', '2020');
    expect(d2020['1300000000']).toMatchObject({ v: null, s: 'not_disaggregated' });
  });

  it('colours the highest mapped region deep red and matches the published values', () => {
    const data = mapDataFor(index, bundle.regions, 'poi_index_rate', '2024');
    const scale = mapScaleFor(ind, bundle.observations, bundle.regions, '2024');
    const mapped = bundle.regions.filter((r: { mapped: boolean }) => r.mapped);
    const values = mapped.map((r: { psgc: string }) => data[r.psgc]!.v as number);
    const top = Math.max(...values);
    expect(scale.domain).toEqual([0, top]);
    const topRegion = mapped.find((r: { psgc: string }) => data[r.psgc]!.v === top);
    expect(scale.color(data[topRegion.psgc]!.v as number)).toBe(CRIME_RAMP.at(-1));
    for (const r of mapped) expect(data[r.psgc]!.v).toBe(index.get(`poi_index_rate|${r.psgc}|2024`)!.v);
  });
});
