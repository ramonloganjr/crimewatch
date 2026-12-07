/**
 * The public REST API (/api/v1) and MCP server (/mcp): the same figures as
 * the published files, strict input rules, one error shape, limits, caching
 * headers, and a real MCP client talking to the handler.
 *
 * Needs the published files (npm run data:build), like the site's own tests.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

process.env.CRIMEWATCH_DATA_DIR = 'public/data/v1';

const rest = await import('../api/v1');
const mcp = await import('../api/mcp');
const { resetRateLimits, toCsv } = await import('../api/_lib/http');
const { REST_LIMIT, MCP_LIMIT, MAX_BODY_BYTES } = await import('../api/_lib/limits');
const { DISCLAIMER, ATTRIBUTION } = await import('../api/_lib/meta');

type Obs = { i: string; b?: string; g: string; p: string; v: number | null; s: string; d: string; f?: string[] };
const observations: Obs[] = JSON.parse(readFileSync('public/data/v1/observations.json', 'utf8'));
const regions: { psgc: string; slug: string }[] = JSON.parse(readFileSync('public/data/v1/regions.json', 'utf8')).regions;

const ORIGIN = 'https://crimewatch.bettergov.ph';
let ip = 0;
/** Each test gets its own client address, so the rate limit never leaks between tests. */
const nextIp = () => `203.0.113.${(ip = (ip % 250) + 1)}`;

async function call(path: string, init: RequestInit & { ip?: string } = {}) {
  const req = new Request(ORIGIN + path, { ...init, headers: { 'x-real-ip': init.ip ?? nextIp(), ...(init.headers as Record<string, string>) } });
  const method = (init.method ?? 'GET').toUpperCase() as 'GET' | 'HEAD' | 'POST' | 'OPTIONS';
  const res = method === 'OPTIONS' ? rest.OPTIONS() : await (rest as Record<string, (r: Request) => Response | Promise<Response>>)[method]!(req);
  const text = await res.text();
  return { res, text, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
}

beforeEach(() => resetRateLimits());

describe('REST API: same figures as the published files', () => {
  it('returns every observation of an indicator and place, unchanged, with missing values kept', async () => {
    const { res, body } = await call('/api/v1/observations?indicator=poi_index_rate&geo=central-visayas');
    expect(res.status).toBe(200);
    const expected = observations.filter(o => o.i === 'poi_index_rate' && o.g === '0700000000');
    expect(body.data.total).toBe(expected.length);
    for (const row of body.data.observations) {
      const o = expected.find(e => e.p === row.period)!;
      expect(row.value).toBe(o.s === 'ok' || o.s === 'zero' ? o.v : null);
      expect(row.status).toBe(o.s);
      expect(row.flags).toEqual(o.f ?? []);
      if (o.s !== 'ok' && o.s !== 'zero') expect(row.value).toBeNull(); // never zero
    }
  });

  it('compares regions with exactly the published regional values, in geographic order', async () => {
    const { body } = await call('/api/v1/compare?indicator=poi_index_rate&year=2024');
    expect(body.data.regions.map((r: { psgc: string }) => r.psgc)).toEqual(regions.map(r => r.psgc));
    for (const r of body.data.regions) {
      const o = observations.find(x => x.i === 'poi_index_rate' && !x.b && x.g === r.psgc && x.p === '2024');
      expect(r.value).toBe(o && (o.s === 'ok' || o.s === 'zero') ? o.v : null);
    }
    const nat = observations.find(x => x.i === 'poi_index_rate' && !x.b && x.g === 'PH' && x.p === '2024');
    expect(body.data.national.value).toBe(nat?.v ?? null);
  });

  it('never computes a change across a documented change in method', async () => {
    const { body } = await call('/api/v1/trend?indicator=all_incidents');
    const p2020 = body.data.points.find((p: { period: string }) => p.period === '2020');
    expect(p2020.change).toBeNull();
    expect(p2020.change_note).toMatch(/Not comparable/);
    expect(body.data.series_breaks.some((b: { year: number }) => b.year === 2020)).toBe(true);
  });

  it('accepts a region by code, slug, short name, full name or a source alias', async () => {
    for (const geo of ['0700000000', 'central-visayas', 'Region VII', 'Central Visayas', 'region%20vii']) {
      const { res, body } = await call(`/api/v1/trend?indicator=poi_index_rate&geo=${encodeURIComponent(decodeURIComponent(geo))}`);
      expect(res.status, geo).toBe(200);
      expect(body.data.geo.code).toBe('0700000000');
    }
  });

  it('wraps every success in data and meta, with the attribution, licence and disclaimer', async () => {
    const { body } = await call('/api/v1/regions');
    expect(body.meta.attribution).toBe(ATTRIBUTION);
    expect(body.meta.disclaimer).toBe(DISCLAIMER);
    expect(body.meta.license).toMatch(/CC BY 4\.0/);
    expect(body.meta.data_version).toBeTruthy();
    expect(body.data.regions).toHaveLength(regions.length);
  });

  it('serves CSV with the same rows, and neutralises formula-like text', async () => {
    const { res, text } = await call('/api/v1/observations?indicator=poi_index_rate&geo=PH&format=csv');
    expect(res.headers.get('content-type')).toMatch(/text\/csv/);
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toBe('indicator,breakdown,geo,geo_name,period,value,unit,status,flags,source_symbol,dataset,source_url');
    expect(lines).toHaveLength(1 + observations.filter(o => o.i === 'poi_index_rate' && o.g === 'PH').length);
    expect(toCsv([{ a: '=HYPERLINK("x")', b: 'x,"y"', c: -5 }], ['a', 'b', 'c'])).toBe('a,b,c\r\n"\'=HYPERLINK(""x"")","x,""y""",-5\r\n');
  });

  it('pages large results', async () => {
    const { body } = await call('/api/v1/observations?indicator=poi_by_type&limit=10&offset=5');
    expect(body.data.observations).toHaveLength(10);
    expect(body.data.offset).toBe(5);
    expect(body.data.next_offset).toBe(15);
  });

  it('finds places and says crime figures stop at the region', async () => {
    const { body } = await call('/api/v1/places?q=iloilo&limit=3');
    expect(body.data.results[0].name).toMatch(/Iloilo/);
    expect(body.data.note).toMatch(/region/);
  });

  it("gives each dataset's next update as the source scheduled it, and null where it gives none", async () => {
    const manifest = JSON.parse(readFileSync('public/data/v1/manifest.json', 'utf8')) as { datasets: { id: string; sourceNextUpdate?: string | null }[] };
    const { body } = await call('/api/v1/datasets?id=psy-17-16');
    expect(body.data.next_update_by_source).toBe(manifest.datasets.find(d => d.id === 'psy-17-16')!.sourceNextUpdate);
    expect(body.data.next_update_by_source).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await call('/api/v1/datasets?id=wb-homicide')).body.data.next_update_by_source).toBeNull();
  });

  it('serves the provisional tier apart, with PDEA statements and their check against the yearbook', async () => {
    const { body } = await call('/api/v1/provisional');
    expect(body.data.tier).toMatch(/not official/);
    const arrests = body.data.data.pdea.records.find((r: { id: string }) => r.id === 'fy2025-arrests');
    expect(arrests).toMatchObject({ indicator: 'drug_arrests', value: 51614, comparison: { value: 51264 } });
    const check = body.data.data.crossChecks.find((c: { collection: string; measure: string }) => c.collection === 'pdea-statements' && c.measure === 'drug_arrests');
    const official = observations.find(o => o.i === 'drug_arrests' && !o.b && o.g === 'PH' && o.p === '2024')!;
    expect(check).toMatchObject({ period: '2024', provisional: 51264, official: official.v });
    const issues = (await call('/api/v1/quality?dataset=pdea-statements')).body.data.issues;
    expect(issues.map((i: { rule: string }) => i.rule)).toEqual(['pdea-vs-official', 'pdea-vs-official']);
    // Never merged: the official series has no 2025 value from the statement.
    expect(observations.some(o => o.i === 'drug_arrests' && o.p === '2025' && o.v === 51614)).toBe(false);
  });
});

describe('REST API: validation and errors', () => {
  it.each([
    ['/api/v1/observations', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=DROP%20TABLE', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=poi_total&limit=999999', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=poi_total&year=24', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=poi_total&unknown=1', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=poi_total&geo=a&geo=b', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=poi_total&geo=%3Cscript%3E', 'invalid_parameters', 400],
    ['/api/v1/regions?format=csv', 'invalid_parameters', 400],
    ['/api/v1/observations?indicator=no_such_thing', 'not_found', 404],
    ['/api/v1/observations?indicator=poi_total&geo=atlantis', 'not_found', 404],
    ['/api/v1/compare?indicator=poi_total&year=1901', 'not_found', 404],
    ['/api/v1/nothing-here', 'not_found', 404],
    ['/api/v1/regions/extra', 'not_found', 404],
    ['/api/v1/%E0%A4%A', 'not_found', 404],
  ])('%s → %s', async (path, code, status) => {
    const { res, body } = await call(path);
    expect(res.status).toBe(status);
    expect(body.error.code).toBe(code);
    expect(body.error.message).toBeTruthy();
    expect(body.error.request_id).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/at .*\.ts:\d+|node_modules/); // no stack traces
  });

  it('names each invalid field', async () => {
    const { body } = await call('/api/v1/observations?indicator=x&year=abc');
    expect(body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(['indicator', 'year']);
  });

  it('is read-only', async () => {
    const { res, body } = await call('/api/v1/regions', { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
    expect(body.error.code).toBe('method_not_allowed');
  });
});

describe('REST API: headers, caching and limits', () => {
  it('is open to every origin and answers preflight', async () => {
    const { res } = await call('/api/v1/regions', { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('GET');
  });

  it('sends security and cache headers, and 304 for an unchanged ETag', async () => {
    const a = await call('/api/v1/indicators');
    expect(a.res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(a.res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(a.res.headers.get('cache-control')).toMatch(/s-maxage=\d+/);
    const etag = a.res.headers.get('etag')!;
    expect(etag).toMatch(/^W\/".+"$/);
    const b = await call('/api/v1/indicators', { headers: { 'if-none-match': etag } });
    expect(b.res.status).toBe(304);
    expect(b.text).toBe('');
  });

  it('never caches errors or the health check at the edge', async () => {
    expect((await call('/api/v1/observations')).res.headers.get('cache-control')).toBe('no-store');
    expect((await call('/api/v1/health')).res.headers.get('cache-control')).toBe('no-store');
  });

  it('answers HEAD without a body', async () => {
    const { res, text } = await call('/api/v1/regions', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(text).toBe('');
  });

  it(`limits each client to ${REST_LIMIT.limit} requests a minute, with RateLimit headers and Retry-After`, async () => {
    const who = '198.51.100.7';
    for (let i = 0; i < REST_LIMIT.limit; i++) expect((await call('/api/v1/health', { ip: who })).res.status).toBe(200);
    const { res, body } = await call('/api/v1/health', { ip: who });
    expect(res.status).toBe(429);
    expect(body.error.code).toBe('rate_limited');
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(res.headers.get('ratelimit-remaining')).toBe('0');
    expect((await call('/api/v1/health', { ip: '198.51.100.8' })).res.status).toBe(200); // others unaffected
  });
});

/* ------------------------------------------------------------------- MCP */

/** Routes the SDK client's requests to the handler, as Vercel would. */
const mcpFetch = async (url: string | URL | Request, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  headers.set('x-real-ip', '192.0.2.10');
  const req = new Request(url, { ...init, headers });
  if (req.method === 'POST') return mcp.POST(req);
  if (req.method === 'OPTIONS') return mcp.OPTIONS();
  return mcp.GET(req);
};

describe('MCP server', () => {
  let client: Client;
  beforeAll(async () => {
    client = new Client({ name: 'crimewatch-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { fetch: mcpFetch }));
  });

  it('introduces itself with the reading notes and disclaimer', () => {
    expect(client.getServerVersion()?.name).toBe('crimewatch');
    const instructions = client.getInstructions() ?? '';
    expect(instructions).toMatch(/Recorded crime is not all crime/);
    expect(instructions).toContain(DISCLAIMER);
  });

  it('offers only read-only tools, each documented on /developers/', async () => {
    const { tools } = await client.listTools();
    const names = tools.map(t => t.name).sort();
    expect(names).toEqual(
      ['compare_regions', 'get_indicator', 'get_observations', 'get_provisional_figures', 'get_quality_issues', 'get_sources', 'get_trend', 'list_indicators', 'list_regions', 'search_places'].sort()
    );
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
      expect(t.annotations?.destructiveHint, t.name).toBe(false);
      expect(t.description?.length, t.name).toBeGreaterThan(40);
    }
    const page = readFileSync('src/pages/developers.astro', 'utf8');
    const documented = /const tools = \[([^\]]+)\]/.exec(page)![1]!.match(/'([a-z_]+)'/g)!.map(s => s.slice(1, -1)).sort();
    expect(documented).toEqual(names);
  });

  it('gives the same figures as the REST API', async () => {
    const tool = await client.callTool({ name: 'get_trend', arguments: { indicator: 'poi_index_rate', geo: 'ncr' } });
    const { body } = await call('/api/v1/trend?indicator=poi_index_rate&geo=ncr');
    expect((tool.structuredContent as { data: unknown }).data).toEqual(body.data);
    const text = JSON.parse((tool.content as { type: string; text: string }[])[0]!.text);
    expect(text.data).toEqual(body.data);
    expect(text.meta.disclaimer).toBe(DISCLAIMER);
  });

  it('pages observations by default to keep answers small', async () => {
    const r = await client.callTool({ name: 'get_observations', arguments: { indicator: 'poi_by_type' } });
    const data = (r.structuredContent as { data: { observations: unknown[]; limit: number; next_offset: number | null } }).data;
    expect(data.limit).toBe(200);
    expect(data.observations.length).toBeLessThanOrEqual(200);
  });

  it('reports bad input and unknown ids as tool errors, not crashes', async () => {
    const bad = await client.callTool({ name: 'get_trend', arguments: { indicator: 'Bad Id!' } });
    expect(bad.isError).toBe(true);
    const missing = await client.callTool({ name: 'get_indicator', arguments: { indicator: 'no_such_indicator' } });
    expect(missing.isError).toBe(true);
    expect((missing.content as { text: string }[])[0]!.text).toMatch(/No indicator/);
  });

  it('serves the about resource and the prompt', async () => {
    const { resources } = await client.listResources();
    expect(resources.map(r => r.uri).sort()).toEqual(['crimewatch://about', 'crimewatch://indicators', 'crimewatch://regions']);
    const about = await client.readResource({ uri: 'crimewatch://about' });
    expect((about.contents[0] as { text: string }).text).toContain(DISCLAIMER);
    const prompt = await client.getPrompt({ name: 'explain_indicator', arguments: { indicator: 'poi_index_rate' } });
    expect(JSON.stringify(prompt.messages)).toMatch(/get_trend/);
  });
});

describe('MCP endpoint: transport safeguards', () => {
  const post = (body: string, headers: Record<string, string> = {}, who = nextIp()) =>
    mcp.POST(new Request(`${ORIGIN}/mcp`, { method: 'POST', body, headers: { 'content-type': 'application/json', accept: 'application/json', 'x-real-ip': who, ...headers } }));

  it('answers a plain JSON client (Accept: application/json only)', async () => {
    const res = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect((await res.json()).result.tools.length).toBe(10);
  });

  it('rejects malformed JSON, wrong content types, oversized bodies and huge batches', async () => {
    const parse = await post('{not json');
    expect(parse.status).toBe(400);
    expect((await parse.json()).error.code).toBe(-32700);
    expect((await post('{}', { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post('x'.repeat(MAX_BODY_BYTES + 1))).status).toBe(413);
    const batch = JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'tools/list' })));
    expect((await post(batch)).status).toBe(400);
  });

  it('has no stream or sessions to open or close', async () => {
    for (const fn of [mcp.GET, mcp.DELETE]) {
      const res = fn(new Request(`${ORIGIN}/mcp`));
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST, OPTIONS');
    }
    expect(mcp.OPTIONS().status).toBe(204);
  });

  it(`limits each client to ${MCP_LIMIT.limit} requests a minute`, async () => {
    const who = '198.51.100.20';
    const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
    for (let i = 0; i < MCP_LIMIT.limit; i++) expect((await post(ping, {}, who)).status).toBe(200);
    const res = await post(ping, {}, who);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
  });
});

describe('Documentation matches the API', () => {
  it('lists every REST endpoint in the OpenAPI description', async () => {
    const { GET } = await import('../src/pages/openapi.json');
    const doc = await (GET as unknown as () => Response)().json();
    const { body } = await call('/api/v1/');
    const indexed = body.data.endpoints.map((e: { path: string }) => e.path.replace('/api/v1', '') || '/').map((p: string) => (p === '/' ? '/' : p.replace(/\/$/, '')));
    const documented = Object.keys(doc.paths).filter(p => !p.includes('{'));
    expect(documented.sort()).toEqual(indexed.sort());
    expect(doc.paths['/observations'].get.parameters.find((p: { name: string }) => p.name === 'indicator').required).toBe(true);
  });
});
