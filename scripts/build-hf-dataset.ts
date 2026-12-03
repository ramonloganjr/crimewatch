/**
 * Builds the CrimeWatch dataset for Hugging Face: `npm run data:hf`.
 *
 *   npm run data:build   # first: the published open data in public/data/v1
 *   npm run data:hf      # then: dist-hf/, ready to upload as a dataset repo
 *
 * Options: --out <dir> (default dist-hf), --data <dir> (default
 * public/data/v1), --repo <owner/name> (default $HF_REPO_ID, else
 * DEFAULT_REPO). The repo id appears in the card's examples, links and citation.
 *
 * Every table is validated, written as Parquet and CSV, read back and
 * compared. The output is assembled in a staging folder and moved into
 * place only when every check passes, so a failed build never leaves files
 * that look publishable. Nothing is uploaded: publishing is a separate,
 * deliberate step (see docs/DATASET.md).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { AUTHOR, REPOSITORY_URL } from '../src/lib/brand.ts';
import { ATTRIBUTION, SITE_ORIGIN } from '../api/_lib/meta.ts';
import { buildTables, csvRoundTrip, loadInputs, parquetRoundTrip, toCsv, toParquet, validate, type Check } from './hf/build.ts';
import { changelogMd, citationCff, datasetCard, licenseText, type CardContext, type FileEntry } from './hf/card.ts';
import { DATASET_NAME, DATASET_TITLE, DATASET_VERSION, LIST_DELIMITER, TABLES, type Field, type TableDef } from './hf/schema.ts';

const DEFAULT_REPO = `ramonloganjr/${DATASET_NAME}`;
const NAME = DATASET_NAME;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const root = process.cwd();
const outDir = resolve(arg('out', 'dist-hf'));
const dataDir = resolve(arg('data', 'public/data/v1'));
const repoId = arg('repo', process.env.HF_REPO_ID || DEFAULT_REPO);
if (!/^[\w.-]+\/[\w.-]+$/.test(repoId)) throw new Error(`--repo must look like owner/name, got "${repoId}".`);
if (!existsSync(join(dataDir, 'manifest.json'))) {
  console.error(`No published data in ${relative(root, dataDir) || dataDir}. Run "npm run data:build" first.`);
  process.exit(1);
}

/** Only ever replace a folder this script made (or an empty one). */
function assertOurs(dir: string) {
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir);
  if (!entries.length) return;
  const manifest = join(dir, 'manifest.json');
  const ours = existsSync(manifest) && (() => { try { return JSON.parse(readFileSync(manifest, 'utf8')).name === NAME; } catch { return false; } })();
  if (!ours) throw new Error(`${dir} exists and was not made by this script; refusing to replace it. Use --out with another folder.`);
}

const sha256 = (buf: Uint8Array | string) => createHash('sha256').update(buf).digest('hex');

function git(...args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

// ——— Build and check the tables ———

const src = loadInputs(dataDir);
const tables = buildTables(src);
const checks: Check[] = validate(tables, src);
const failed = () => checks.filter(c => !c.passed);
if (failed().length) {
  for (const c of failed()) console.error(`✗ ${c.id}: ${c.description}\n    ${c.details.join('\n    ')}`);
  console.error(`\n${failed().length} check(s) failed. Nothing was written.`);
  process.exit(1);
}

const generatedAt = String(src.manifest.generatedAt);
const dataVersion = String(src.manifest.version);
const commit = git('rev-parse', 'HEAD');
const dirty = commit ? (git('status', '--porcelain') ?? '') !== '' : null;
const writerVersion = JSON.parse(readFileSync(join(root, 'node_modules/hyparquet-writer/package.json'), 'utf8')).version as string;

assertOurs(outDir);
const stage = `${outDir}.staging`;
assertOurs(stage);
rmSync(stage, { recursive: true, force: true });

const written = new Map<string, FileEntry>();
function write(path: string, content: Uint8Array | string) {
  const full = join(stage, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  const bytes = typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength;
  written.set(path, { path, bytes, sha256: sha256(content) });
}

const parquetMeta = (t: TableDef) => ({
  'crimewatch.dataset': NAME,
  'crimewatch.table': t.name,
  'crimewatch.version': DATASET_VERSION,
  'crimewatch.data_version': dataVersion,
  'crimewatch.data_generated_at': generatedAt,
  'crimewatch.attribution': ATTRIBUTION,
  'crimewatch.license': 'Mixed terms: see LICENSE.md. Figures with the flag "derived" and the compilation: CC BY 4.0.',
  'crimewatch.source': `${SITE_ORIGIN}/data/v1/`,
});

const tableFiles: Record<string, { parquet: FileEntry; csv: FileEntry }> = {};
for (const t of TABLES) {
  const rows = tables[t.name]!;
  const parquet = toParquet(t, rows, parquetMeta(t));
  const csv = toCsv(t, rows);
  write(`data/${t.name}.parquet`, parquet);
  write(`csv/${t.name}.csv`, csv);
  tableFiles[t.name] = { parquet: written.get(`data/${t.name}.parquet`)!, csv: written.get(`csv/${t.name}.csv`)! };
  const problems = [...(await parquetRoundTrip(t, rows, parquet)).map(p => `parquet: ${p}`), ...csvRoundTrip(t, rows, csv).map(p => `csv: ${p}`)];
  checks.push({
    id: `roundtrip:${t.name}`,
    description: `${t.name}: the Parquet and CSV files read back to exactly the rows written.`,
    passed: problems.length === 0,
    details: problems.slice(0, 20),
  });
}

// ——— Frictionless Data Package (v2) ———

function frictionlessField(f: Field) {
  const base: Record<string, unknown> = { name: f.name, description: f.description };
  switch (f.type) {
    case 'list':
      Object.assign(base, { type: 'list', delimiter: LIST_DELIMITER, itemType: 'string' });
      break;
    case 'datetime':
      Object.assign(base, { type: 'datetime', format: '%Y-%m-%dT%H:%M:%S.%fZ' });
      break;
    default:
      base.type = f.type;
  }
  const constraints: Record<string, unknown> = {};
  if (f.required && f.type !== 'list') constraints.required = true;
  if (f.enum && f.type === 'string') constraints.enum = [...f.enum];
  if (Object.keys(constraints).length) base.constraints = constraints;
  return base;
}

const datapackage = {
  $schema: 'https://datapackage.org/profiles/2.0/datapackage.json',
  name: NAME,
  id: `https://huggingface.co/datasets/${repoId}`,
  title: DATASET_TITLE,
  description:
    'Official crime, justice and public-safety statistics for the Philippines and its regions, in long format with provenance, status codes, series breaks and quality notes. Each resource below is a CSV file; data/<name>.parquet holds the same rows with the same columns.',
  version: DATASET_VERSION,
  created: generatedAt,
  homepage: `${SITE_ORIGIN}/data/`,
  keywords: ['Philippines', 'crime', 'public safety', 'official statistics', 'PSGC', 'SDG 16'],
  licenses: [
    { name: 'CC-BY-4.0', path: 'https://creativecommons.org/licenses/by/4.0/', title: 'CC BY 4.0: compilation, documentation and figures computed by CrimeWatch (flag "derived"); World Bank / UNODC series' },
    { path: 'LICENSE.md', title: 'Philippine government works (Republic Act No. 8293, Section 176) and other terms: see LICENSE.md' },
  ],
  contributors: [{ title: ATTRIBUTION, path: `${SITE_ORIGIN}/`, roles: ['publisher'] }],
  sources: tables.datasets!.map(d => ({ title: String(d.source_table ?? d.title), path: String(d.web_url) })),
  resources: TABLES.map(t => ({
    name: t.name.replace(/_/g, '-'),
    title: t.title,
    description: t.description,
    path: `csv/${t.name}.csv`,
    format: 'csv',
    mediatype: 'text/csv',
    encoding: 'utf-8',
    bytes: tableFiles[t.name]!.csv.bytes,
    hash: `sha256:${tableFiles[t.name]!.csv.sha256}`,
    schema: {
      fields: t.fields.map(frictionlessField),
      missingValues: [''],
      primaryKey: t.primaryKey,
      ...(t.foreignKeys?.length
        ? {
            foreignKeys: t.foreignKeys.map(k => ({
              fields: k.fields,
              reference: k.table === t.name ? { fields: k.reference } : { resource: k.table.replace(/_/g, '-'), fields: k.reference },
            })),
          }
        : {}),
    },
  })),
};
write('datapackage.json', `${JSON.stringify(datapackage, null, 2)}\n`);

// ——— Card and companions ———

const docsFor = (all: Check[]): Omit<CardContext, 'files'> => ({ repoId, version: DATASET_VERSION, dataVersion, generatedAt, commit, dirty, tables, checks: all });
write('LICENSE.md', licenseText({ ...docsFor(checks), files: [] }));
write('CITATION.cff', citationCff({ ...docsFor(checks), files: [] }));
write('CHANGELOG.md', changelogMd());

// The publisher is credited; the people who build it are not named in any
// published file (the same rule the site's audit enforces on its pages).
const privacyCheck = (texts: string[]): Check => {
  const hits = texts.filter(x => x.includes(AUTHOR.name)).length;
  return {
    id: 'privacy:attribution',
    description: `Only the publisher, ${ATTRIBUTION}, is credited: no personal name of the dataset's builders appears in any file.`,
    passed: hits === 0,
    details: hits ? [`${hits} file(s) name a builder`] : [],
  };
};
const listed = () => [...written.values()].sort((a, b) => a.path.localeCompare(b.path));
const draft = datasetCard({ ...docsFor([...checks, privacyCheck([])]), files: listed() });
const texts = [...written.keys()].filter(p => !p.endsWith('.parquet')).map(p => readFileSync(join(stage, p), 'utf8'));
checks.push(privacyCheck([...texts, draft, ...TABLES.map(t => tables[t.name]!.map(r => JSON.stringify(r)).join('\n'))]));
const files = listed();
write('README.md', datasetCard({ ...docsFor(checks), files }));

// ——— Manifest and checksums ———

const manifest = {
  name: NAME,
  title: DATASET_TITLE,
  version: DATASET_VERSION,
  repo_id: repoId,
  attribution: ATTRIBUTION,
  license: 'Mixed terms: see LICENSE.md',
  data: { version: dataVersion, generated_at: generatedAt, observations: tables.observations!.length, published_files: `${SITE_ORIGIN}/data/v1/` },
  build: { source_repository: REPOSITORY_URL, commit, uncommitted_changes: dirty, builder: 'scripts/build-hf-dataset.ts', node: process.version, parquet_writer: `hyparquet-writer ${writerVersion}` },
  tables: TABLES.map(t => ({ name: t.name, title: t.title, tier: t.tier, rows: tables[t.name]!.length, primary_key: t.primaryKey, parquet: tableFiles[t.name]!.parquet, csv: tableFiles[t.name]!.csv })),
  files: [...written.values()].sort((a, b) => a.path.localeCompare(b.path)),
  validation: { passed: checks.filter(c => c.passed).length, total: checks.length, checks },
};
write('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
write(
  'SHA256SUMS',
  [...written.values()]
    .filter(f => f.path !== 'SHA256SUMS')
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(f => `${f.sha256}  ${f.path}`)
    .join('\n') + '\n'
);

if (failed().length) {
  for (const c of failed()) console.error(`✗ ${c.id}: ${c.description}\n    ${c.details.join('\n    ')}`);
  rmSync(stage, { recursive: true, force: true });
  console.error(`\n${failed().length} check(s) failed. Nothing was written.`);
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
renameSync(stage, outDir);

const total = [...written.values()].reduce((n, f) => n + f.bytes, 0);
console.log(`CrimeWatch dataset ${DATASET_VERSION} → ${relative(root, outDir) || outDir}  (${(total / 1024 / 1024).toFixed(2)} MB, ${written.size} files)`);
for (const t of TABLES) console.log(`  ${t.name.padEnd(28)} ${String(tables[t.name]!.length).padStart(6)} rows  ${(statSync(join(outDir, 'data', `${t.name}.parquet`)).size / 1024).toFixed(1).padStart(7)} KB parquet`);
console.log(`  ${checks.length} checks passed. Hugging Face repository: ${repoId}`);
if (dirty) console.log('  Note: built from a working tree with uncommitted changes. Commit, then rebuild before publishing.');
