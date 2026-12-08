/**
 * Every output carries the same figures as observations.json: the bulk CSV,
 * the per-dataset files, the dashboard bundle, the site's own data, the REST
 * API, the MCP server and the Hugging Face tables. For each row the value,
 * status, flags, source symbol and dataset must match, and no row may be
 * missing, extra or repeated. Needs `npm run data:build` first.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildTables, loadInputs, parseCsv } from '../scripts/hf/build.ts';

process.env.CRIMEWATCH_DATA_DIR = 'public/data/v1';

const DATA = 'public/data/v1';
const SITE = 'src/generated/site.json';
const hasData = existsSync(`${DATA}/manifest.json`) && existsSync(SITE);

type Obs = { i: string; b?: string; g: string; p: string; v: number | null; s: string; d: string; f?: string[]; r?: string };
/** One row of an output, reduced to what every output must agree on. */
type Row = { key: string; v: number | null; s: string; f: string; r: string; d: string };

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const csv = (path: string) => parseCsv(readFileSync(path, 'utf8')).records;
const K = (i: string, b: string | undefined | null, g: string, p: string) => `${i}|${b ?? ''}|${g}|${p}`;
const hasValue = (o: Pick<Obs, 's'>) => o.s === 'ok' || o.s === 'zero';
const num = (s: string | undefined) => (s === undefined || s === '' ? null : Number(s));
const fromObs = (o: Obs): Row => ({ key: K(o.i, o.b, o.g, o.p), v: o.v, s: o.s, f: (o.f ?? []).join(';'), r: o.r ?? '', d: o.d });
const fromApi = (x: { indicator: string; breakdown?: string | null; geo: string; period: string; value: number | null; status: string; flags: string[]; source_symbol?: string | null; dataset: string }): Row => ({
  key: K(x.indicator, x.breakdown, x.geo, x.period),
  v: x.value,
  s: x.status,
  f: x.flags.join(';'),
  r: x.source_symbol ?? '',
  d: x.dataset,
});

describe.skipIf(!hasData)('every output agrees with observations.json', () => {
  let ref: Obs[];
  let byKey: Map<string, Obs>;
  let indicators: string[];

  beforeAll(() => {
    ref = json(`${DATA}/observations.json`);
    byKey = new Map(ref.map(o => [K(o.i, o.b, o.g, o.p), o]));
    const reg = json(`${DATA}/indicators.json`);
    indicators = (reg.indicators ?? reg).map((i: { id: string }) => i.id);
  });

  /** What differs between `rows` and the reference (limited to `subset` of it). */
  function differences(rows: Row[], subset: (o: Obs) => boolean = () => true): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.key)) out.push(`repeated ${row.key}`);
      seen.add(row.key);
      const o = byKey.get(row.key);
      if (!o || !subset(o)) {
        out.push(`extra ${row.key}`);
        continue;
      }
      const want = fromObs({ ...o, v: hasValue(o) ? o.v : null });
      for (const f of ['v', 's', 'f', 'r', 'd'] as const) if (row[f] !== want[f]) out.push(`${row.key} ${f}: ${row[f]} instead of ${want[f]}`);
    }
    for (const o of ref) if (subset(o) && !seen.has(K(o.i, o.b, o.g, o.p))) out.push(`missing ${K(o.i, o.b, o.g, o.p)}`);
    return out;
  }

  it('has one row per figure, and no number on a missing figure', () => {
    expect(byKey.size).toBe(ref.length);
    expect(ref.filter(o => !hasValue(o) && o.v !== null)).toEqual([]);
  });

  it('observations.csv', () => {
    const rows = csv(`${DATA}/observations.csv`);
    expect(rows.filter(r => r.flags!.includes(','))).toEqual([]);
    expect(differences(rows.map(r => ({ key: K(r.indicator!, r.breakdown || null, r.geo_code!, r.period!), v: num(r.value), s: r.status!, f: r.flags!, r: r.source_symbol!, d: r.dataset! })))).toEqual([]);
  });

  it('the per-dataset files, JSON and CSV, with any other row a recorded reconciliation', () => {
    const problems: string[] = [];
    const rows = new Map<string, Obs>();
    for (const file of readdirSync(`${DATA}/datasets`).filter(f => f.endsWith('.json'))) {
      const id = file.replace(/\.json$/, '');
      const j = json(`${DATA}/datasets/${file}`);
      const c = csv(`${DATA}/datasets/${id}.csv`);
      if (j.dataset?.id !== id) problems.push(`${file} names ${j.dataset?.id}`);
      if (c.length !== j.observations.length) problems.push(`${id}.csv has ${c.length} rows, ${file} ${j.observations.length}`);
      for (const [n, o] of (j.observations as Obs[]).entries()) {
        const k = K(o.i, o.b, o.g, o.p);
        const r = c[n];
        const fromCsv: Row | null = r ? { key: K(r.indicator!, r.breakdown || null, r.geo_code!, r.period!), v: num(r.value), s: r.status!, f: r.flags!, r: r.source_symbol ?? '', d: id } : null;
        if (JSON.stringify(fromCsv) !== JSON.stringify({ ...fromObs(o), v: hasValue(o) ? o.v : null, d: id })) problems.push(`${id}.csv row ${n} differs from ${file}`);
        if (o.d !== id) problems.push(`${file}: ${k} names dataset ${o.d}`);
        if (rows.has(`${k}|${id}`)) problems.push(`${file}: ${k} repeated`);
        rows.set(`${k}|${id}`, o);
      }
    }
    for (const o of ref) {
      const k = K(o.i, o.b, o.g, o.p);
      const d = rows.get(`${k}|${o.d}`);
      if (!d) problems.push(`${o.d}: missing ${k}`);
      else if (JSON.stringify(fromObs(d)) !== JSON.stringify(fromObs(o))) problems.push(`${o.d}: ${k} differs`);
    }
    const reconciled = new Set<string>(
      (json(`${DATA}/quality.json`).reconciliations ?? []).map((r: { indicator: string; breakdown?: string; geo: string; period: string }) => K(r.indicator, r.breakdown, r.geo, r.period))
    );
    for (const [kd, o] of rows) {
      const k = kd.split('|').slice(0, 4).join('|');
      const pub = byKey.get(k);
      if (!pub) problems.push(`${o.d}: ${k} is not published`);
      else if (pub.d !== o.d && !reconciled.has(k)) problems.push(`${o.d}: ${k} differs from the published ${pub.d} with no reconciliation record`);
    }
    expect(problems).toEqual([]);
  });

  it('the dashboard bundle (figures without breakdowns) and the site data', () => {
    const dash: Obs[] = json(`${DATA}/dashboard.json`).observations;
    expect(differences(dash.map(o => fromObs({ ...o, v: hasValue(o) ? o.v : null })), o => !o.b && o.i !== 'population')).toEqual([]);
    expect(dash.filter(o => !hasValue(o) && o.v !== null)).toEqual([]);
    const site: Obs[] = json(SITE).observations;
    expect(differences(site.map(o => fromObs({ ...o, v: hasValue(o) ? o.v : null })))).toEqual([]);
    expect(site.filter(o => !hasValue(o) && o.v !== null)).toEqual([]);
  });

  it('the REST API, every indicator, every page', async () => {
    const rest = await import('../api/v1');
    const { resetRateLimits } = await import('../api/_lib/http');
    const rows: Row[] = [];
    let ip = 0;
    for (const id of indicators) {
      let offset: number | null = 0;
      while (offset !== null) {
        resetRateLimits();
        const res = await rest.GET(
          new Request(`https://crimewatch.bettergov.ph/api/v1/observations?indicator=${id}&limit=2000&offset=${offset}`, { headers: { 'x-real-ip': `198.51.100.${(ip = (ip % 250) + 1)}` } })
        );
        expect(res.status, id).toBe(200);
        const body = await res.json();
        rows.push(...body.data.observations.map(fromApi));
        offset = body.data.next_offset;
      }
    }
    expect(differences(rows)).toEqual([]);
  }, 60_000);

  it('the MCP server, every indicator, every page, with the same text and structured content', async () => {
    const mcp = await import('../api/mcp');
    const { resetRateLimits } = await import('../api/_lib/http');
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('x-real-ip', '192.0.2.10');
      resetRateLimits();
      const req = new Request(url, { ...init, headers });
      if (req.method === 'POST') return mcp.POST(req);
      if (req.method === 'OPTIONS') return mcp.OPTIONS();
      return mcp.GET(req);
    };
    const client = new Client({ name: 'agreement-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL('https://crimewatch.bettergov.ph/mcp'), { fetch: fetcher }));
    const rows: Row[] = [];
    try {
      for (const id of indicators) {
        let offset: number | null = 0;
        while (offset !== null) {
          const t = await client.callTool({ name: 'get_observations', arguments: { indicator: id, limit: 2000, offset } });
          expect(t.isError, id).toBeFalsy();
          const data = (t.structuredContent as { data: { observations: Parameters<typeof fromApi>[0][]; next_offset: number | null } }).data;
          expect(JSON.parse((t.content as { text: string }[])[0]!.text).data, id).toEqual(data);
          rows.push(...data.observations.map(fromApi));
          offset = data.next_offset;
        }
      }
    } finally {
      await client.close();
    }
    expect(differences(rows)).toEqual([]);
  }, 60_000);

  it('the Hugging Face observations table', () => {
    const tables = buildTables(loadInputs(DATA));
    const rows = tables.observations!.map(r => ({
      key: K(String(r.indicator_id), (r.breakdown_id as string | null) || null, String(r.geo_code), String(r.period)),
      v: r.value === null || r.value === undefined ? null : Number(r.value),
      s: String(r.status),
      f: ((r.flags as string[] | null) ?? []).join(';'),
      r: (r.source_symbol as string | null) ?? '',
      d: String(r.dataset_id),
    }));
    expect(differences(rows)).toEqual([]);
    for (const r of tables.observations!) expect(r.has_value, String(r.observation_id)).toBe(r.value !== null);
  });
});
