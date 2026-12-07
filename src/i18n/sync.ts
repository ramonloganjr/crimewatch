/**
 * `npm run i18n:sync` — run after changing any English string or registry text.
 *
 * - adds every new en.json key to fil.json as "untranslated", removes keys
 *   that no longer exist, and moves a translation back to "draft" when its
 *   English changed (so it stops being shown until someone updates it);
 * - does the same for indicator, classification and data-label translations
 *   (indicators.fil.json, taxonomy.fil.json, data.fil.json);
 * - regenerates client-messages.json (the subset islands ship) and REVIEW.md.
 *
 * Exits non-zero if a translation is unusable (e.g. a lost placeholder).
 * tests/i18n.test.ts runs buildI18nFiles() and fails if the committed files differ.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { breakdownKey, isPublishable, type RegistryFil } from './core';
import { isClientKey } from './client-keys';
import { flattenTable, lintStrings, renderReview, syncStrings, syncTable, type FilFile, type ReviewTable, type TextRow } from './review';

export const INDICATOR_FIELDS = ['label', 'short', 'description', 'caveat'] as const;
export const GROUP_FIELDS = ['label', 'description'] as const;
export const CATEGORY_FIELDS = ['label', 'note'] as const;

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const toJson = (v: unknown) => JSON.stringify(v, null, 2) + '\n';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Route of a page file, e.g. regions/[slug].astro → /regions/[slug]/ */
export function routeOf(pagesDir: string, file: string): string {
  const rel = relative(pagesDir, file).split(sep).join('/').replace(/\.astro$/, '');
  const route = rel === 'index' ? '' : rel.replace(/\/index$/, '');
  return route ? `/${route}/` : '/';
}

/** English page files (everything in src/pages outside fil/, excluding endpoints). */
export function englishPages(root: string): string[] {
  const pagesDir = resolve(root, 'src/pages');
  return walk(pagesDir)
    .filter(f => f.endsWith('.astro') && !relative(pagesDir, f).split(sep)[0]!.startsWith('fil'))
    .sort();
}

export function untranslatedPages(root: string): string[] {
  const pagesDir = resolve(root, 'src/pages');
  return englishPages(root)
    .filter(f => /<Base\b[^>]*?\buntranslated\b/s.test(readFileSync(f, 'utf8')))
    .map(f => routeOf(pagesDir, f));
}

interface Taxonomy {
  groups: { id: string; label: string; description: string }[];
  categories: { id: string; label: string; note?: string }[];
}

const pickFields = (e: Record<string, unknown>, fields: readonly string[]) =>
  Object.fromEntries(fields.filter(f => typeof e[f] === 'string' && (e[f] as string).trim()).map(f => [f, e[f] as string]));

/** Minimal shape of the generated site bundle used for data labels. */
interface SiteText {
  breakdowns: { id: string; indicator: string; label: string }[];
  sources: { sources: { id: string; offers?: string; access?: string; reason?: string }[] };
  seriesBreaks: { id: string; note: string }[];
  regions: { slug: string; note?: string }[];
  taxonomy: { heinousNote: string };
  curated: {
    pnp: {
      dataset: { title: string; definition: string; caveats: string[] };
      records: { period: { start: string | null; label: string }; comparison: { period: { start: string | null; label: string } } }[];
      reviewed?: { period: { start: string | null; label: string } }[];
    };
    pdea: { dataset: { title: string; definition: string; caveats: string[] } };
    sws: {
      dataset: { title: string; method: string; caveats: string[] };
      measures: Record<string, { label: string; unit: string; definition?: string }>;
      areaLabels: Record<string, string>;
    };
    dahas: { dataset: { title: string; method: string; caveats: string[] } };
  };
}

const rowsOf = (entries: { id: string }[], fields: readonly string[]): TextRow[] =>
  entries.map(e => ({ id: e.id, fields: pickFields(e as Record<string, unknown>, fields) })).filter(r => Object.keys(r.fields).length);

const caveats = (list: string[]) => Object.fromEntries(list.map((c, i) => [`caveat.${i}`, c]));

/**
 * English text of every translatable data label, by namespace. Read from
 * the generated site bundle, i.e. exactly what the pages render.
 */
export function dataText(site: SiteText): Record<string, TextRow[]> {
  const c = site.curated;
  return {
    // Keyed "<indicator>.<breakdown>": the same breakdown can be labelled
    // slightly differently in two source tables (see breakdownKey()).
    breakdowns: site.breakdowns.map(b => ({ id: breakdownKey(b), fields: { label: b.label } })),
    sources: rowsOf(site.sources.sources, ['offers', 'access', 'reason']),
    seriesBreaks: rowsOf(site.seriesBreaks, ['note']),
    regions: rowsOf(site.regions.map(r => ({ id: r.slug, note: r.note })), ['note']),
    taxonomy: [{ id: 'heinous', fields: { note: site.taxonomy.heinousNote } }],
    curated: [
      { id: 'pnp.dataset', fields: { title: c.pnp.dataset.title, definition: c.pnp.dataset.definition, ...caveats(c.pnp.dataset.caveats) } },
      // Periods with no dates keep their recorded wording; dated periods are
      // written out from their dates in each language (periodLabel()).
      {
        id: 'pnp.periods',
        fields: Object.fromEntries(
          [...c.pnp.records.flatMap(r => [r.period, r.comparison.period]), ...(c.pnp.reviewed ?? []).map(r => r.period)].filter(p => !p.start).map(p => [p.label, p.label])
        ),
      },
      { id: 'sws.dataset', fields: { title: c.sws.dataset.title, method: c.sws.dataset.method, ...caveats(c.sws.dataset.caveats) } },
      ...Object.entries(c.sws.measures).map(([m, v]) => ({
        id: `sws.measure.${m}`,
        fields: { label: v.label, unit: v.unit, ...(v.definition ? { definition: v.definition } : {}) },
      })),
      ...Object.entries(c.sws.areaLabels).map(([a, label]) => ({ id: `sws.area.${a}`, fields: { label } })),
      { id: 'dahas.dataset', fields: { title: c.dahas.dataset.title, method: c.dahas.dataset.method, ...caveats(c.dahas.dataset.caveats) } },
      { id: 'pdea.dataset', fields: { title: c.pdea.dataset.title, definition: c.pdea.dataset.definition, ...caveats(c.pdea.dataset.caveats) } },
    ],
  };
}

const DATA_TITLES: Record<string, string> = {
  breakdowns: 'Crime types and other breakdowns',
  sources: 'Data sources directory',
  seriesBreaks: 'Changes in method',
  regions: 'Region notes',
  taxonomy: 'Classification notes',
  curated: '2025–2026 statements, surveys and independent counts',
};

/** The files as they should be: path → contents. */
export function buildI18nFiles(root: string): { files: Record<string, string>; problems: string[] } {
  const p = (...s: string[]) => resolve(root, ...s);
  const en = readJson<Record<string, string>>(p('src/i18n/en.json'));
  const strings = syncStrings(en, readJson<FilFile>(p('src/i18n/fil.json')));

  const indicators = readJson<{ indicators: ({ id: string } & Record<string, unknown>)[] }>(p('data/registry/indicators.json')).indicators;
  const taxonomy = readJson<Taxonomy>(p('data/registry/taxonomy.json'));
  const sitePath = p('src/generated/site.json');
  if (!existsSync(sitePath)) throw new Error('src/generated/site.json is missing: run `npm run data:build` first.');
  const site = readJson<SiteText>(sitePath);

  const indFile = readJson<{ $comment?: string; indicators: RegistryFil }>(p('src/i18n/indicators.fil.json'));
  const taxFile = readJson<{ $comment?: string; groups: RegistryFil; categories: RegistryFil }>(p('src/i18n/taxonomy.fil.json'));
  const dataFile = readJson<{ $comment?: string } & Record<string, RegistryFil>>(p('src/i18n/data.fil.json'));

  const rows = {
    indicators: rowsOf(indicators, INDICATOR_FIELDS),
    groups: rowsOf(taxonomy.groups, GROUP_FIELDS),
    categories: rowsOf(taxonomy.categories, CATEGORY_FIELDS),
  };
  const indicatorsFil = syncTable(indFile.indicators, rows.indicators, true);
  const taxonomyFil = { groups: syncTable(taxFile.groups, rows.groups, true), categories: syncTable(taxFile.categories, rows.categories, true) };
  const data = dataText(site);
  const dataFil = Object.fromEntries(Object.entries(data).map(([ns, r]) => [ns, syncTable((dataFile[ns] as RegistryFil | undefined) ?? {}, r, true)]));

  const tables: ReviewTable[] = [
    { title: 'Indicators', file: 'src/i18n/indicators.fil.json', rows: rows.indicators, fil: indicatorsFil },
    { title: 'Classification groups', file: 'src/i18n/taxonomy.fil.json → groups', rows: rows.groups, fil: taxonomyFil.groups },
    { title: 'Classification categories', file: 'src/i18n/taxonomy.fil.json → categories', rows: rows.categories, fil: taxonomyFil.categories },
    ...Object.entries(data).map(([ns, r]) => ({ title: DATA_TITLES[ns] ?? ns, file: `src/i18n/data.fil.json → ${ns}`, rows: r, fil: dataFil[ns]! })),
  ];

  const problems = [
    ...lintStrings(strings),
    ...lintStrings({ strings: flattenTable('indicators', indicatorsFil) }),
    ...lintStrings({ strings: flattenTable('taxonomy.groups', taxonomyFil.groups) }),
    ...lintStrings({ strings: flattenTable('taxonomy.categories', taxonomyFil.categories) }),
    ...Object.entries(dataFil).flatMap(([ns, table]) => lintStrings({ strings: flattenTable(`data.${ns}`, table) })),
  ];

  // The subset of the catalogue that React islands ship: client-prefixed
  // keys in English, plus their Filipino where it is published.
  const client = {
    $comment: 'Generated by `npm run i18n:sync` from en.json, fil.json, indicators.fil.json and data.fil.json. Do not edit.',
    en: Object.fromEntries(Object.entries(en).filter(([k]) => isClientKey(k))),
    fil: Object.fromEntries(
      Object.entries(en)
        .filter(([k, english]) => isClientKey(k) && isPublishable(strings.strings[k], english, false))
        .map(([k]) => [k, strings.strings[k]!.fil])
    ),
    indicators: Object.fromEntries(
      Object.entries(indicatorsFil)
        .map(([id, fields]) => [
          id,
          Object.fromEntries(Object.entries(fields).filter(([, e]) => isPublishable(e, e.en, false)).map(([f, e]) => [f, { en: e.en, fil: e.fil }])),
        ] as const)
        .filter(([, fields]) => Object.keys(fields).length)
    ),
    // Method-change notes appear on dashboard charts, which render in the browser.
    seriesBreaks: Object.fromEntries(
      Object.entries(dataFil.seriesBreaks ?? {})
        .map(([id, f]) => [id, f.note] as const)
        .filter(([, e]) => e && isPublishable(e, e.en, false))
        .map(([id, e]) => [id, { en: e!.en, fil: e!.fil }])
    ),
  };

  return {
    files: {
      'src/i18n/fil.json': toJson(strings),
      'src/i18n/indicators.fil.json': toJson({ ...(indFile.$comment ? { $comment: indFile.$comment } : {}), indicators: indicatorsFil }),
      'src/i18n/taxonomy.fil.json': toJson({ ...(taxFile.$comment ? { $comment: taxFile.$comment } : {}), ...taxonomyFil }),
      'src/i18n/data.fil.json': toJson({ ...(dataFile.$comment ? { $comment: dataFile.$comment } : {}), ...dataFil }),
      'src/i18n/client-messages.json': toJson(client),
      'src/i18n/REVIEW.md': renderReview({ strings, tables, untranslatedPages: untranslatedPages(root) }),
    },
    problems,
  };
}

/** English pages with no /fil/ twin (the language toggle would 404). */
export function missingFilPages(root: string): string[] {
  const pagesDir = resolve(root, 'src/pages');
  return englishPages(root)
    .map(f => relative(pagesDir, f))
    .filter(rel => !existsSync(join(pagesDir, 'fil', rel)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(import.meta.dirname, '../..');
  const { files, problems } = buildI18nFiles(root);
  for (const [rel, text] of Object.entries(files)) {
    const file = resolve(root, rel);
    const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (before !== text) {
      writeFileSync(file, text);
      console.log(`updated ${rel}`);
    }
  }
  const missing = missingFilPages(root);
  if (missing.length) console.warn(`English pages with no src/pages/fil/ twin: ${missing.join(', ')}`);
  if (problems.length) {
    console.error(problems.map(s => `✗ ${s}`).join('\n'));
    process.exit(1);
  }
  console.log('i18n files are in sync.');
}
