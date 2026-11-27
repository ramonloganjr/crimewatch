import { describe, expect, it } from 'vitest';
import { cleanLabel, makeGeoResolver, parsePeriod, slugify, toValue } from '../scripts/transforms/common.ts';
import { categoriseOffense } from '../scripts/transforms/psa.ts';
import { midYearPopulation } from '../scripts/transforms/census.ts';
import regions from '../data/registry/regions.json';

describe('labels and geography', () => {
  const geo = makeGeoResolver(regions as never);

  it('cleans hierarchy dots, spacing and footnote marks', () => {
    expect(cleanLabel('..IV-A  CALABARZON')).toBe('IV-A CALABARZON');
    expect(cleanLabel('....City of Makati  1/')).toBe('City of Makati');
    expect(cleanLabel('....Negros Occidental 7/*')).toBe('Negros Occidental');
    expect(cleanLabel('....Benguet  *')).toBe('Benguet');
  });

  it('maps every label variant used by PSA tables to one PSGC code', () => {
    expect(geo('..IV-A  CALABARZON')).toBe('0400000000');
    expect(geo('Region  IV-A')).toBe('0400000000');
    expect(geo('..Region IV-A')).toBe('0400000000');
    expect(geo('..Bangsamoro Autonomous Region In Muslim Mindanao (BARMM)')).toBe('1900000000');
    expect(geo('..Negros Island Region (NIR)  6/')).toBe('1800000000');
    expect(geo('PHILIPPINES')).toBe('PH');
    expect(geo('Total')).toBe('PH');
    expect(geo('CIDG')).toBeNull();
  });

  it('makes stable slugs', () => {
    expect(slugify('City of Las Piñas')).toBe('city-of-las-pinas');
  });
});

describe('status mapping', () => {
  const yearbook = { '-': 'Nil or zero', '..': 'Not Applicable', '...': 'Data Not Available' };
  const sdg = { '..': 'Data not available', '...': 'Data not yet available' };

  it('keeps numbers as published', () => {
    expect(toValue(42, yearbook, 't')).toEqual({ v: 42, s: 'ok' });
  });

  it('only reports zero when the source says nil or zero', () => {
    expect(toValue({ symbol: '-' }, yearbook, 't')).toEqual({ v: 0, s: 'zero', r: '-' });
  });

  it('reads the same symbol differently per table, from its own notes', () => {
    expect(toValue({ symbol: '..' }, yearbook, 't').s).toBe('not_applicable');
    expect(toValue({ symbol: '..' }, sdg, 't').s).toBe('not_available');
    expect(toValue({ symbol: '...' }, sdg, 't').s).toBe('not_yet_available');
  });

  it('stops on a symbol the table does not define', () => {
    expect(() => toValue({ symbol: '....' }, yearbook, 'ctx')).toThrow(/Undefined data symbol/);
  });

  it('parses preliminary years', () => {
    expect(parsePeriod('2024 p')).toEqual({ p: '2024', flags: ['preliminary'] });
    expect(parsePeriod('2023')).toEqual({ p: '2023', flags: [] });
    expect(() => parsePeriod('Q1 2024')).toThrow();
  });
});

describe('offense categories', () => {
  it('maps laws to the taxonomy', () => {
    expect(categoriseOffense('Anti-Rape Law of 1997 - RA 8353')).toBe('rape');
    expect(categoriseOffense('Anti-violence against women and their children act of 2004-RA 9262')).toBe('vawc');
    expect(categoriseOffense('Anti-trafficking in Person Act of 2003 - RA 9208 as amended by RA 10364')).toBe('human-trafficking');
    expect(categoriseOffense('Act Promoting Stronger Protection Against Rape, Sexual Exploitation, Abuse, Amending Act No. 3815, RA No. 8353, RA No. 7610-RA 11648')).toBe('child-abuse');
    expect(categoriseOffense('Bigamy - RPC Art. 349')).toBeUndefined();
  });
});

describe('mid-year population', () => {
  const series = { '2015': 1000, '2020': 1100, '2024': 1200 };

  it('is exact in 2024, whose census date is 1 July', () => {
    expect(midYearPopulation(series, 2024)).toEqual({ value: 1200, estimated: false });
  });

  it('interpolates geometrically between censuses and flags it', () => {
    const r = midYearPopulation(series, 2022)!;
    expect(r.estimated).toBe(true);
    expect(r.value).toBeGreaterThan(1100);
    expect(r.value).toBeLessThan(1200);
  });

  it('does not extrapolate beyond the census range', () => {
    expect(midYearPopulation(series, 2026)).toBeNull();
    expect(midYearPopulation(series, 2012)).toBeNull();
  });
});
