/**
 * Ingest: download every dataset listed in data/registry/datasets.json and
 * archive it byte-for-byte under data/raw/, with a provenance sidecar
 * (URL, retrieval time, SHA-256). Nothing is transformed here.
 *
 * Run by hand (`npm run data:ingest`) or by the scheduled GitHub Action,
 * which opens a pull request so every data change is reviewed before it
 * is published.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodePx, parsePx } from './lib/px.ts';
import { fetchWithRetry, RAW_DIR, readJson, registry, sha256, writeBytes, writeJson } from './lib/io.ts';

const PXWEB_API = 'https://openstat.psa.gov.ph/PXWeb/api/v1/en/DB/';

interface DatasetEntry {
  id: string;
  /** manual-* datasets are archived by hand: their publishers block automated download. */
  kind: 'pxweb' | 'worldbank' | 'file' | 'manual-xlsx' | 'manual-pdf';
  path?: string;
  indicator?: string;
  country?: string;
  url?: string;
}

async function ingestPxweb(d: DatasetEntry) {
  const url = PXWEB_API + d.path;
  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: [], response: { format: 'px' } }),
  });
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Parse once to fail fast on truncated or malformed downloads.
  const px = parsePx(decodePx(bytes));
  writeBytes(resolve(RAW_DIR, 'psa-openstat', `${d.id}.px`), bytes);
  return { url, method: 'POST', body: { query: [], response: { format: 'px' } }, bytes, cells: px.data.length, lastUpdated: px.lastUpdated };
}

async function ingestWorldBank(d: DatasetEntry) {
  const url = `https://api.worldbank.org/v2/country/${d.country}/indicator/${d.indicator}?format=json&per_page=200`;
  const res = await fetchWithRetry(url);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(parsed) || !Array.isArray(parsed[1])) throw new Error('Unexpected World Bank response');
  writeBytes(resolve(RAW_DIR, 'world-bank', `${d.id}.json`), bytes);
  return { url, method: 'GET', bytes, cells: parsed[1].length, lastUpdated: parsed[0]?.lastupdated ?? null };
}

async function ingestFile(d: DatasetEntry) {
  const res = await fetchWithRetry(d.url!);
  const bytes = new Uint8Array(await res.arrayBuffer());
  JSON.parse(new TextDecoder().decode(bytes));
  writeBytes(resolve(RAW_DIR, 'files', `${d.id}.json`), bytes);
  return { url: d.url!, method: 'GET', bytes, cells: null, lastUpdated: null };
}

async function main() {
  const only = process.argv.slice(2);
  const { datasets } = registry<{ datasets: DatasetEntry[] }>('datasets');
  const failures: string[] = [];
  const changed: string[] = [];

  for (const d of datasets) {
    if (only.length && !only.includes(d.id)) continue;
    if (d.kind.startsWith('manual-')) {
      console.log(`- ${d.id.padEnd(24)} archived by hand; not downloaded`);
      continue;
    }
    try {
      const r =
        d.kind === 'pxweb'
          ? await ingestPxweb(d)
          : d.kind === 'worldbank'
            ? await ingestWorldBank(d)
            : d.kind === 'file'
              ? await ingestFile(d)
              : (() => {
                  throw new Error(`Unknown dataset kind "${d.kind}"`);
                })();
      const provPath = resolve(RAW_DIR, 'provenance', `${d.id}.json`);
      const hash = sha256(r.bytes);
      // Unchanged source: keep the existing record so a scheduled refresh
      // produces no diff (and no pull request) unless the data changed.
      if (existsSync(provPath) && readJson<{ sha256: string }>(provPath).sha256 === hash) {
        console.log(`= ${d.id.padEnd(24)} unchanged`);
        continue;
      }
      changed.push(d.id);
      writeJson(provPath, {
        datasetId: d.id,
        url: r.url,
        method: r.method,
        ...('body' in r ? { requestBody: r.body } : {}),
        retrievedAt: new Date().toISOString(),
        sha256: hash,
        bytes: r.bytes.length,
        cells: r.cells,
        sourceLastUpdated: r.lastUpdated,
      });
      console.log(`✓ ${d.id.padEnd(24)} ${String(r.bytes.length).padStart(8)} bytes  ${r.lastUpdated ?? ''}`);
    } catch (err) {
      failures.push(d.id);
      console.error(`✗ ${d.id}: ${(err as Error).message}`);
    }
    // Be gentle with public APIs.
    await new Promise(r => setTimeout(r, 400));
  }

  console.log(`\n${changed.length} dataset(s) changed${changed.length ? `: ${changed.join(', ')}` : ''}.`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.join(',')}\n`);

  if (failures.length) {
    console.error(`\n${failures.length} dataset(s) failed: ${failures.join(', ')}. Previous snapshots were kept.`);
    process.exit(1);
  }
}

main();
