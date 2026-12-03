/**
 * CrimeWatch REST API, version 1: /api/v1/…
 *
 * Read-only queries over the published data (the same files as /data/v1/,
 * which stay unchanged). Every response carries the attribution, licence,
 * disclaimer and data version; every figure carries its status and source.
 * Reference: /developers/ and /openapi.json.
 */
import { z } from 'zod';
import { API_URL, API_VERSION, DOCS_URL, MCP_URL, SITE_ORIGIN, responseMeta } from './_lib/meta.js';
import { CompareQuery, DatasetsQuery, IndicatorsQuery, ObservationsQuery, PlacesQuery, QualityQuery, TrendQuery } from './_lib/schemas.js';
import { getStore, type Store } from './_lib/store.js';
import { compareRegions, getIndicator, getObservations, getTrend, listDatasets, listIndicators, listRegions, provisional, qualityIssues, searchPlaces } from './_lib/query.js';
import { ApiError, CACHE_NONE, checkRate, clientKey, corsHeaders, errorResponse, json, rateHeaders, requestId, send, toCsv } from './_lib/http.js';
import { REST_LIMIT } from './_lib/limits.js';

const METHODS = 'GET, HEAD, OPTIONS';
const MAX_URL = 2048;

type Query = Record<string, string>;
interface Route {
  /** What it returns, for the index. */
  summary: string;
  handle: (store: Store, query: Query, params: string[], req: Request) => unknown;
  /** Answered from the live state, never cached. */
  live?: boolean;
}

/** One value per parameter; repeated parameters are refused rather than guessed. */
function readQuery(url: URL): Query {
  const out: Query = {};
  for (const [k, v] of url.searchParams) {
    if (k === 'path') continue; // set by the rewrite in vercel.json
    if (k in out) throw new ApiError('invalid_parameters', `"${k}" is given more than once.`, [{ field: k, problem: 'Give each parameter once.' }]);
    out[k] = v;
  }
  return out;
}

const noParams = (q: Query) => z.object({}).strict().parse(q);
const one = (params: string[], what: string) => {
  if (params.length !== 1 || !/^[a-z0-9_-]{2,60}$/.test(params[0]!)) throw new ApiError('not_found', `No such ${what}.`);
  return params[0]!;
};

const ROUTES: Record<string, Route> = {
  '': { summary: 'This index.', handle: () => index() },
  health: {
    summary: 'Service status and the data version being served.',
    live: true,
    handle: (s, q) => (noParams(q), { status: 'ok', data_version: s.dataVersion, data_generated_at: s.generatedAt, observations: s.observations.length, cached_at: new Date(s.loadedAt).toISOString() }),
  },
  indicators: {
    summary: 'Every indicator with its unit and coverage. ?group= &measure= &mappable= &regional=',
    handle: (s, q, p) => (p.length ? getIndicator(s, (noParams(q), one(p, 'indicator'))) : listIndicators(s, IndicatorsQuery.parse(q))),
  },
  regions: { summary: 'The regions and their codes.', handle: (s, q) => (noParams(q), listRegions(s)) },
  observations: {
    summary: 'Published values for one indicator. ?indicator= (required) &geo= &year= &from= &to= &breakdown= &include_missing= &limit= &offset= &format=json|csv',
    handle: (s, q) => getObservations(s, ObservationsQuery.parse(q)),
  },
  compare: { summary: 'Every region in one year, with the spread and change. ?indicator= &year=', handle: (s, q) => compareRegions(s, CompareQuery.parse(q)) },
  trend: { summary: 'One place over time, with the change each year. ?indicator= &geo= &breakdown=', handle: (s, q) => getTrend(s, TrendQuery.parse(q)) },
  places: { summary: 'Find a province, city or municipality. ?q= &type= &region= &limit=', handle: (s, q) => searchPlaces(s, PlacesQuery.parse(q)) },
  datasets: {
    summary: 'Source datasets with provenance. /datasets/{id} for one.',
    handle: (s, q, p) => (p.length ? listDatasets(s, (noParams(q), one(p, 'dataset'))) : listDatasets(s, DatasetsQuery.parse(q).id)),
  },
  quality: { summary: 'Data quality notes. ?indicator= &dataset= &rule= &severity= &limit= &offset=', handle: (s, q) => qualityIssues(s, QualityQuery.parse(q)) },
  provisional: { summary: 'Provisional 2025–2026 figures (not official statistics).', handle: (s, q) => (noParams(q), provisional(s)) },
};

function index() {
  return {
    name: 'CrimeWatch API',
    version: API_VERSION,
    base_url: API_URL,
    docs: DOCS_URL,
    openapi: `${SITE_ORIGIN}/openapi.json`,
    mcp: MCP_URL,
    static_files: `${SITE_ORIGIN}/data/v1/`,
    rate_limit: `${REST_LIMIT.limit} requests per minute per client; see the RateLimit-* headers.`,
    endpoints: Object.entries(ROUTES).map(([path, r]) => ({ path: `/api/v1/${path}`, summary: r.summary })),
  };
}

/** /api/v1/a/b → ['a','b'], from the rewrite's ?path= or from the URL itself. */
function segments(url: URL): string[] {
  const raw = url.searchParams.get('path') ?? url.pathname.replace(/^\/api\/v1\/?/, '');
  return raw
    .split('/')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      try {
        return decodeURIComponent(s).toLowerCase();
      } catch {
        throw new ApiError('not_found', 'The path is not valid.');
      }
    });
}

async function handle(req: Request): Promise<Response> {
  const id = requestId(req);
  const cors = corsHeaders(METHODS);
  const rate = checkRate('rest', clientKey(req), REST_LIMIT);
  const headers = { ...cors, ...rateHeaders(rate), 'X-Request-Id': id };
  try {
    if (!rate.ok) throw new ApiError('rate_limited', `Too many requests: the limit is ${REST_LIMIT.limit} a minute. Try again in ${rate.resetSeconds} s, or download the static files at ${SITE_ORIGIN}/data/v1/ for bulk use.`);
    if (req.url.length > MAX_URL) throw new ApiError('invalid_parameters', 'The request URL is too long.');
    const url = new URL(req.url);
    const [name = '', ...params] = segments(url);
    const route = ROUTES[name];
    if (!route || (params.length && !['indicators', 'datasets'].includes(name))) throw new ApiError('not_found', `No endpoint /api/v1/${[name, ...params].join('/')}.`, undefined, `See ${API_URL}/ for every endpoint.`);
    const query = readQuery(url);
    // Chosen by the URL only, so the edge cache can never serve one format for the other.
    const csv = name === 'observations' && query.format === 'csv';
    if (query.format !== undefined) {
      if (name !== 'observations' || !['json', 'csv'].includes(query.format)) throw new ApiError('invalid_parameters', 'format is json or csv, on /observations only.', [{ field: 'format', problem: 'Use json or csv.' }]);
      delete query.format;
    }
    const store = await getStore();
    const data = route.handle(store, query, params, req);
    const cache = route.live ? CACHE_NONE : undefined;
    if (csv) {
      const rows = (data as { observations: Record<string, unknown>[] }).observations;
      const cols = ['indicator', 'breakdown', 'geo', 'geo_name', 'period', 'value', 'unit', 'status', 'flags', 'source_symbol', 'dataset', 'source_url'];
      return send(req, toCsv(rows, cols), { type: 'text/csv; charset=utf-8', headers: { ...headers, 'X-Total-Count': String((data as { total: number }).total) }, filename: 'crimewatch-observations.csv', cache });
    }
    return json(req, { data, meta: responseMeta(store) }, { headers, cache });
  } catch (err) {
    return errorResponse(req, err, headers);
  }
}

export const GET = handle;
export const HEAD = handle;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: corsHeaders(METHODS) });
}

const notAllowed = (req: Request) =>
  errorResponse(req, new ApiError('method_not_allowed', 'The API is read-only: use GET.'), { ...corsHeaders(METHODS), Allow: METHODS });
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
