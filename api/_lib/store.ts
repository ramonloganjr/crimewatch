/**
 * The published data, loaded once per server instance and kept for
 * CACHE_TTL_MS. Both the REST API and the MCP server read it from the same
 * static files the site publishes under /data/v1/, so all three always give
 * the same figures.
 *
 * - In production the files are fetched from the site itself (SITE_URL).
 * - Locally and in tests, CRIMEWATCH_DATA_DIR points at a folder of the
 *   same files (public/data/v1 after `npm run data:build`).
 * - If a refresh fails, the last good copy keeps being served; if there is
 *   none, the request fails with a clear "data unavailable" error.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SITE_ORIGIN } from './meta.js';

export type Status = 'ok' | 'zero' | 'not_applicable' | 'not_available' | 'not_yet_available' | 'not_disaggregated';

export interface Observation {
  i: string;
  b?: string;
  g: string;
  p: string;
  v: number | null;
  s: Status;
  d: string;
  f?: string[];
  r?: string;
}
export interface Indicator {
  id: string;
  label: string;
  short: string;
  unit: string;
  measure: string;
  group: string;
  description: string;
  caveat?: string;
  datasets: string[];
  mappable: boolean;
  breakdowns?: boolean;
  derived?: boolean;
  formula?: string;
}
export interface Region {
  psgc: string;
  slug: string;
  name: string;
  short: string;
  islandGroup: string;
  mapped: boolean;
  note?: string;
  /** Other spellings used by the sources, for matching names. */
  aliases?: string[];
}
export interface Breakdown {
  id: string;
  indicator: string;
  label: string;
  category?: string;
  parent?: string;
  order: number;
}
export interface SeriesBreak {
  id: string;
  indicators: string[];
  year: number;
  note: string;
  source: string;
}
export interface Dataset {
  id: string;
  /** How the file was retrieved: pxweb, worldbank, file, manual-xlsx or manual-pdf. */
  kind?: string;
  title: string;
  table: string;
  publisher: string;
  originator?: string;
  originSystem?: string;
  geography?: string;
  frequency?: string;
  webUrl: string;
  apiUrl?: string;
  retrievedAt?: string;
  sha256?: string;
  sourceLine?: string;
  sourceLastUpdated?: string | null;
  /** The next update the source has scheduled, from its own metadata; null when it gives none. */
  sourceNextUpdate?: string | null;
  periods?: string[];
  observations?: number;
}
export interface QualityIssue {
  rule: string;
  severity: string;
  dataset?: string;
  indicator?: string;
  message: string;
  params?: Record<string, unknown>;
}
export interface Place {
  s: string;
  n: string;
  t: string;
  r: string;
  pa?: string;
  pop: number | null;
}

export interface Store {
  generatedAt: string;
  dataVersion: string;
  license: string;
  indicators: Indicator[];
  regions: Region[];
  breakdowns: Breakdown[];
  seriesBreaks: SeriesBreak[];
  datasets: Dataset[];
  observations: Observation[];
  quality: { issues: QualityIssue[]; counts: Record<string, number> };
  places: Place[];
  curated: Record<string, unknown>;
  loadedAt: number;
}

export class DataUnavailableError extends Error {
  constructor(message = 'The published data could not be loaded. Try again shortly.') {
    super(message);
    this.name = 'DataUnavailableError';
  }
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const FILES = ['manifest', 'indicators', 'regions', 'breakdowns', 'series-breaks', 'observations', 'quality', 'places-index', 'curated'] as const;

async function readJson(name: string, fromDir?: string): Promise<unknown> {
  const dir = fromDir ?? process.env.CRIMEWATCH_DATA_DIR;
  if (dir) return JSON.parse(await readFile(join(dir, `${name}.json`), 'utf8'));
  const res = await fetch(`${SITE_ORIGIN}/data/v1/${name}.json`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json', 'user-agent': 'crimewatch-api' },
  });
  if (!res.ok) throw new DataUnavailableError(`Could not load ${name}.json (HTTP ${res.status}).`);
  return res.json();
}

const arr = <T>(v: unknown, what: string): T[] => {
  if (!Array.isArray(v)) throw new DataUnavailableError(`Unexpected format in ${what}.`);
  return v as T[];
};

async function load(dir?: string): Promise<Store> {
  const raw = Object.fromEntries(await Promise.all(FILES.map(async f => [f, await readJson(f, dir)] as const))) as Record<(typeof FILES)[number], Record<string, unknown>>;
  const manifest = raw.manifest;
  const regions = raw.regions as unknown as { regions: unknown };
  const quality = raw.quality as unknown as { issues: unknown; counts: Record<string, number> };
  return {
    generatedAt: String(manifest['generatedAt'] ?? ''),
    dataVersion: String(manifest['version'] ?? '1'),
    license: String(manifest['license'] ?? ''),
    datasets: arr<Dataset>(manifest['datasets'], 'manifest.json'),
    indicators: arr<Indicator>(raw.indicators, 'indicators.json'),
    regions: arr<Region>(regions.regions, 'regions.json'),
    breakdowns: arr<Breakdown>(raw.breakdowns, 'breakdowns.json'),
    seriesBreaks: arr<SeriesBreak>(raw['series-breaks'], 'series-breaks.json'),
    observations: arr<Observation>(raw.observations, 'observations.json'),
    quality: { issues: arr<QualityIssue>(quality.issues, 'quality.json'), counts: quality.counts ?? {} },
    places: arr<Place>(raw['places-index'], 'places-index.json'),
    curated: raw.curated,
    loadedAt: Date.now(),
  };
}

let current: Store | null = null;
let pending: Promise<Store> | null = null;

/** The data, from memory when fresh; refreshed at most once at a time. */
export async function getStore(): Promise<Store> {
  if (current && Date.now() - current.loadedAt < CACHE_TTL_MS) return current;
  if (!pending)
    pending = load(undefined)
      .then(s => (current = s))
      .catch(err => {
        if (current) return current; // keep serving the last good copy
        throw err instanceof DataUnavailableError ? err : new DataUnavailableError();
      })
      .finally(() => {
        pending = null;
      });
  return pending;
}

/** The data from a folder of the published files, uncached (for the build and tests). */
export const loadStoreFrom = (dir: string) => load(dir);

/** For tests: forget the cached copy. */
export const resetStore = () => {
  current = null;
  pending = null;
};
