/**
 * Filipino translation infrastructure. The key rules: only complete
 * translations ("translated" or "reviewed") are published, a translation is
 * withdrawn the moment its English changes, every user-facing string has
 * one, and the browser gets the same text from the client catalogue.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import fil from '../src/i18n/fil.json';
import { readdirSync } from 'node:fs';
import { interpolate, isPublishable, localizePath, localizedField, splitLang, t as serverT, type FilEntry, type Key } from '../src/i18n/index.ts';
import { t as clientT } from '../src/i18n/client.ts';
import { isClientKey } from '../src/i18n/client-keys.ts';
import indicatorsFil from '../src/i18n/indicators.fil.json';
import taxonomyFil from '../src/i18n/taxonomy.fil.json';
import dataFil from '../src/i18n/data.fil.json';
import { syncStrings } from '../src/i18n/review.ts';
import { buildI18nFiles, missingFilPages, routeOf } from '../src/i18n/sync.ts';

const root = resolve(import.meta.dirname, '..');
const strings = (fil as unknown as { strings: Record<string, FilEntry> }).strings;

describe('review gate', () => {
  const entry = (status: FilEntry['status'], fil = 'Tahanan', english = 'Home'): FilEntry => ({ en: english, fil, status });

  it('publishes complete translations that still match the English', () => {
    expect(isPublishable(entry('reviewed'), 'Home', false)).toBe(true);
    expect(isPublishable(entry('translated'), 'Home', false)).toBe(true);
    expect(isPublishable(entry('draft'), 'Home', false)).toBe(false);
    // English changed after translation: withheld until updated.
    expect(isPublishable(entry('translated'), 'Home page', false)).toBe(false);
    expect(isPublishable(entry('untranslated', ''), 'Home', false)).toBe(false);
    // English changed after review: withheld until re-reviewed.
    expect(isPublishable(entry('reviewed'), 'Home page', false)).toBe(false);
    expect(isPublishable(entry('reviewed', '  '), 'Home', false)).toBe(false);
  });

  it('shows drafts only in an explicit review preview', () => {
    expect(isPublishable(entry('draft'), 'Home', true)).toBe(true);
    expect(isPublishable(entry('untranslated', ''), 'Home', true)).toBe(false);
  });

  it('falls back to English for registry text without a published translation', () => {
    const table = { poi_total: { label: { en: 'Peace and order crimes recorded', fil: 'X', status: 'draft' as const } } };
    expect(localizedField(table, 'poi_total', 'label', 'Peace and order crimes recorded', 'fil', false)).toBe('Peace and order crimes recorded');
    expect(localizedField(table, 'poi_total', 'label', 'Peace and order crimes recorded', 'fil', true)).toBe('X');
    expect(localizedField(table, 'missing', 'label', 'English', 'fil', true)).toBe('English');
  });

  it('every published entry has Filipino text', () => {
    for (const [key, e] of Object.entries(strings)) if (e.status === 'reviewed' || e.status === 'translated') expect(e.fil.trim(), key).not.toBe('');
  });
});

describe('coverage', () => {
  const published = (e: FilEntry) => isPublishable(e, e.en, false);
  it('every interface string has a published Filipino translation', () => {
    expect(Object.entries(strings).filter(([, e]) => !published(e)).map(([k]) => k)).toEqual([]);
  });

  it('every indicator, classification and data label has one too', () => {
    const tables: Record<string, Record<string, Record<string, FilEntry>>> = {
      indicators: (indicatorsFil as never as { indicators: never }).indicators,
      groups: (taxonomyFil as never as { groups: never }).groups,
      categories: (taxonomyFil as never as { categories: never }).categories,
      ...Object.fromEntries(Object.entries(dataFil).filter(([k]) => k !== '$comment')),
    } as never;
    const gaps = Object.entries(tables).flatMap(([name, table]) =>
      Object.entries(table).flatMap(([id, fields]) => Object.entries(fields).filter(([, e]) => !published(e)).map(([f]) => `${name}.${id}.${f}`))
    );
    expect(gaps).toEqual([]);
  });

  it('the header disclaimer is the official wording, in both languages', () => {
    expect((en as Record<string, string>)['phase.disclaimer']).toBe(
      'CrimeWatch by BetterGov.PH is an independent, open-source civic project. It is not a government website and has no affiliation with the PNP, PSA, or any government agency.'
    );
    expect(strings['phase.disclaimer']!.fil).toBe(
      'Ang CrimeWatch ng BetterGov.PH ay isang independiyente at open-source na proyektong pansibiko. Hindi ito website ng pamahalaan at wala itong kaugnayan sa PNP, PSA, o anumang ahensiya ng pamahalaan.'
    );
  });

  it('the footer description is the official wording', () => {
    expect((en as Record<string, string>)['footer.blurb']).toBe(
      'CrimeWatch by BetterGov.PH is an independent, nonpartisan civic technology project that makes official Philippine crime and public safety statistics easier to find, read, and verify. It is not a government website; every figure links to the agency that published it.'
    );
  });

  it('no English string still uses the old brand name', () => {
    for (const [k, v] of Object.entries(en as Record<string, string>)) expect(v, k).not.toMatch(/CrimeWatch ?PH/);
  });
});

describe('client catalogue', () => {
  const clientFiles = [
    ...readdirSync(resolve(root, 'src/components/islands')).map(f => resolve(root, 'src/components/islands', f)),
    resolve(root, 'src/lib/format.ts'),
    resolve(root, 'src/lib/quality-rules.ts'),
  ];
  const literalKeys = clientFiles.flatMap(f => [...readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([\w.-]+)'/g)].map(m => m[1]!));

  it('holds every key the islands and formatters use', () => {
    expect(literalKeys.length).toBeGreaterThan(50);
    for (const k of literalKeys) {
      expect(k in en, k).toBe(true);
      expect(isClientKey(k), k).toBe(true);
    }
  });

  it('gives the browser exactly the text the server renders', () => {
    for (const k of Object.keys(en).filter(isClientKey) as Key[]) {
      for (const lang of ['en', 'fil'] as const) expect(clientT(lang, k), `${lang} ${k}`).toBe(serverT(lang, k));
    }
  });
});

describe('fil.json mirrors en.json', () => {
  it('has exactly one entry per English key, recording the current English', () => {
    expect(Object.keys(strings)).toEqual(Object.keys(en));
    expect(syncStrings(en, fil as never)).toEqual(fil);
  });

  it('keeps placeholders and never drafts statistical or legal text', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    for (const [key, e] of Object.entries(strings)) {
      if (e.fil) expect(ph(e.fil), key).toEqual(ph(e.en));
      if (e.note === 'statistical' || e.note === 'legal') expect(e.status, key).not.toBe('draft');
    }
  });

  it('REVIEW.md and the Filipino files are up to date (run npm run i18n:sync)', () => {
    const { files, problems } = buildI18nFiles(root);
    expect(problems).toEqual([]);
    for (const [rel, text] of Object.entries(files)) expect(readFileSync(resolve(root, rel), 'utf8'), rel).toBe(text);
  });

  it('REVIEW.md lists every string awaiting review', () => {
    const review = readFileSync(resolve(root, 'src/i18n/REVIEW.md'), 'utf8');
    for (const [key, e] of Object.entries(strings)) if (e.status !== 'reviewed') expect(review, key).toContain(`\`${key}\``);
  });
});

describe('routes', () => {
  it('every English page has a /fil/ twin, so the language toggle never 404s', () => {
    expect(missingFilPages(root)).toEqual([]);
  });

  it('maps page files to routes', () => {
    const pages = resolve(root, 'src/pages');
    expect(routeOf(pages, resolve(pages, 'index.astro'))).toBe('/');
    expect(routeOf(pages, resolve(pages, 'regions/index.astro'))).toBe('/regions/');
    expect(routeOf(pages, resolve(pages, 'about.astro'))).toBe('/about/');
  });

  it('localizes page links but not files, anchors or external URLs', () => {
    expect(localizePath('/', 'fil')).toBe('/fil/');
    expect(localizePath('/dashboard/?i=murder_rate&y=2024', 'fil')).toBe('/fil/dashboard/?i=murder_rate&y=2024');
    expect(localizePath('/data/#quality', 'fil')).toBe('/fil/data/#quality');
    expect(localizePath('/fil/regions/ncr/', 'en')).toBe('/regions/ncr/');
    expect(localizePath('/fil/regions/ncr/', 'fil')).toBe('/fil/regions/ncr/');
    expect(localizePath('/data/v1/observations.csv', 'fil')).toBe('/data/v1/observations.csv');
    expect(localizePath('https://psa.gov.ph/', 'fil')).toBe('https://psa.gov.ph/');
    expect(localizePath('#main', 'fil')).toBe('#main');
    expect(localizePath('/filipino-test/', 'en')).toBe('/filipino-test/');
    expect(splitLang('/fil/')).toEqual({ lang: 'fil', path: '/' });
    expect(splitLang('/fil')).toEqual({ lang: 'fil', path: '/' });
    expect(splitLang('/places/')).toEqual({ lang: 'en', path: '/places/' });
  });

  it('interpolates only known placeholders', () => {
    expect(interpolate('{a} of {b}', { a: 1 })).toBe('1 of {b}');
  });
});
