/**
 * Regression checks on the published bundle (run `npm run data:build`
 * first). Each expected value was read by hand from the official PSA
 * OpenSTAT table named in the comment, so a transform change can never
 * silently alter a published figure.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Observation, QaIssue } from '../src/lib/types.ts';
import { QA_RULE_LABEL, renderQaMessage } from '../src/lib/quality-rules.ts';

const path = 'src/generated/site.json';
const site = existsSync(path)
  ? (JSON.parse(readFileSync(path, 'utf8')) as { observations: Observation[]; quality: { issues: QaIssue[] }; seriesBreaks: { id: string; note: string }[] })
  : null;
const find = (i: string, g: string, p: string, b?: string) =>
  site!.observations.find(o => o.i === i && o.g === g && o.p === p && (o.b ?? '') === (b ?? ''));

describe.skipIf(!site)('published figures match the official tables', () => {
  it('Table 17.1/17.3: national index and non-index crimes', () => {
    expect(find('poi_index', 'PH', '2024')?.v).toBe(38844);
    expect(find('poi_nonindex', 'PH', '2024')?.v).toBe(161783);
    expect(find('poi_index', 'PH', '2017')?.v).toBe(107653);
  });

  it('PSA 2024 NICTHS Tables 2, 3a and 3b: cybersecurity incidents, with suppressed cells never zero', () => {
    // Table 2, PHILIPPINES: 62.496688… percent; Table 3a: 1.948962…; Table 3b, SMS fraud: 57.090708…
    expect(find('cyber_incidents', 'PH', '2024')?.v).toBe(62.5);
    expect(find('cyber_reported', 'PH', '2024')?.v).toBe(1.95);
    expect(find('cyber_incident_types', 'PH', '2024', 'sms-fraud')?.v).toBe(57.09);
    // Table 3a, Region I - Ilocos Region: "*" (fewer than 25 unweighted cases).
    expect(find('cyber_reported', '0100000000', '2024')).toMatchObject({ v: null, s: 'not_available', r: '*' });
  });

  it('DOJ Office of Cybercrime reports: complaints received and PNP-ACG incidents', () => {
    // 2016-2017 Philippine Cybercrime Report, page 8: "Cybercrime Complaints 2014-2016".
    expect(find('cyber_complaints', 'PH', '2016')?.v).toBe(3951);
    expect(find('cyber_complaints_by_agency', 'PH', '2016', 'nbi-ccd')?.v).toBe(1964);
    // Page 10, trafficking in persons, 2014: printed 0.
    expect(find('cyber_complaints_by_offense', 'PH', '2014', 'trafficking')).toMatchObject({ v: 0, s: 'zero' });
    // 2014-2015 Cybercrime Report, page 13: 288 incidents in 2013.
    expect(find('cyber_incidents_pnp_acg', 'PH', '2013')?.v).toBe(288);
  });

  it('Table 17.2: crime by type, including not-available cells', () => {
    expect(find('poi_by_type', 'PH', '2024', 'murder')?.v).toBe(4151);
    expect(find('poi_by_type', 'PH', '2024', 'theft')?.v).toBe(12931);
    expect(find('poi_by_type', 'PH', '2022', 'carnapping-mc')?.s).toBe('not_available');
  });

  it('nil before a category existed is not applicable, not zero (Tables 17.2, 17.11, 17.12)', () => {
    // Other non-index crimes became a separate line in 2020; the 2018 non-index total equals its other parts.
    expect(find('poi_by_type', 'PH', '2018', 'other-nonindex')).toMatchObject({ s: 'not_applicable', v: null });
    expect(find('poi_by_type', 'PH', '2020', 'other-nonindex')?.v).toBe(53582);
    // Safe Spaces Act, RA 11313, approved 17 April 2019.
    expect(find('vaw_cases', 'PH', '2015', 'safe-spaces-act-gender-based-sexual-harassment-ra-11313')?.s).toBe('not_applicable');
    expect(find('vaw_cases', 'PH', '2021', 'safe-spaces-act-gender-based-sexual-harassment-ra-11313')?.v).toBe(181);
    // Counts the source records before the law are kept as given.
    expect(find('vac_cases', 'PH', '2017', 'safe-spaces-act-gender-based-sexual-harassment-ra-11313')?.v).toBe(1);
  });

  it('Table 17.3: regional clearance, and 2018–2022 regional nils read as not broken down', () => {
    expect(find('poi_cce', '1300000000', '2024')?.v).toBe(99.57);
    expect(find('poi_index', '1900000000', '2024')?.v).toBe(850);
    expect(find('poi_index', '1300000000', '2020')?.s).toBe('not_disaggregated');
  });

  it('Table 17.4: all incidents and monthly rate by region', () => {
    expect(find('all_incidents', '1100000000', '2021')?.v).toBe(36196);
    // The PX file stores 27.28; PSA's web view rounds it to 27 for display.
    expect(find('amcr', 'PH', '2024')?.v).toBe(27.28);
  });

  it('SDG tables: murder rate, preliminary sense of safety', () => {
    expect(find('murder_rate', 'PH', '2024')?.v).toBe(3.6);
    const safe = find('feel_safe', 'PH', '2024');
    expect(safe?.v).toBe(96.7);
    expect(safe?.f).toContain('preliminary');
  });

  it('PDEA Table 17.16 and population', () => {
    expect(find('drug_arrests', 'PH', '2016')?.v).toBe(53674);
    expect(find('population', 'PH', '2024')?.v).toBe(112729484);
  });

  it('derived rates use the published count and the 2024 census exactly', () => {
    const rate = find('poi_index_rate', 'PH', '2024')!;
    expect(rate.v).toBe(Math.round((38844 / 112729484) * 100000 * 10) / 10);
    expect(rate.f).toContain('derived');
    expect(rate.f).not.toContain('population-estimated');
  });

  it('never publishes a value on a missing-data status', () => {
    const bad = site!.observations.filter(o => !(o.s === 'ok' || o.s === 'zero') && o.v !== null);
    expect(bad).toEqual([]);
  });
});

describe.skipIf(!site)('2025 official tables match PSA OpenSTAT', () => {
  it('Table 17.27: BJMP jail population on 30 June 2025', () => {
    expect(find('jail_population', 'PH', '2025')?.v).toBe(114889);
    expect(find('jail_detainees', 'PH', '2025')?.v).toBe(100193);
    expect(find('jail_count', 'PH', '2025')?.v).toBe(484);
    expect(find('jail_detainee_share', 'PH', '2025')?.v).toBe(Math.round((100193 / 114889) * 1000) / 10);
  });

  it('Table 17.30: average congestion of congested jails (values above 100% are valid)', () => {
    expect(find('jail_congestion_avg', 'PH', '2025')?.v).toBe(290);
    expect(find('jail_congestion_avg', '1300000000', '2025')?.v).toBe(410);
    expect(find('jail_congested', 'PH', '2025')?.v).toBe(337);
  });

  it('Table 17.34: criminal justice system budget, 2025', () => {
    expect(find('cjs_budget', 'PH', '2025')?.v).toBe(362548785);
    expect(find('cjs_budget', 'PH', '2025', 'philippine-national-police-pnp')?.v).toBe(206018504);
  });
});

describe.skipIf(!site)('quality report', () => {
  it('names every rule it reports, so the open data page never shows a raw rule id', () => {
    const unnamed = [...new Set(site!.quality.issues.map(i => i.rule))].filter(r => !QA_RULE_LABEL[r]);
    expect(unnamed).toEqual([]);
  });

  it('every message can be rebuilt from its template, word for word in English', () => {
    const breakNote = (id: string) => site!.seriesBreaks.find(b => b.id === id)?.note;
    const mismatched = site!.quality.issues
      .map(i => ({ rule: i.rule, published: i.message, rebuilt: renderQaMessage(i, 'en', { breakNote }) }))
      .filter(x => x.rebuilt !== x.published);
    expect(mismatched).toEqual([]);
  });

  it('every message can be shown in Filipino', () => {
    const breakNote = (id: string) => site!.seriesBreaks.find(b => b.id === id)?.note;
    expect(site!.quality.issues.filter(i => renderQaMessage(i, 'fil', { breakNote }) === null).map(i => i.rule)).toEqual([]);
  });
});
