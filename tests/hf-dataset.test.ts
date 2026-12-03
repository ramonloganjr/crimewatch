/**
 * The Hugging Face dataset (scripts/build-hf-dataset.ts): table schemas,
 * the checks that guard every release, lossless Parquet and CSV files, and
 * a card that matches the data. Data tests need `npm run data:build` first.
 */
import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTHOR } from '../src/lib/brand.ts';
import { buildTables, cellProblems, csvRoundTrip, loadInputs, parquetRoundTrip, parseCsv, toCsv, toParquet, validate, type Inputs, type Tables } from '../scripts/hf/build.ts';
import { datasetCard, licenseText } from '../scripts/hf/card.ts';
import { DATASET_VERSION, FLAGS, STATUSES, TABLE, TABLES, type TableDef } from '../scripts/hf/schema.ts';

const DATA = 'public/data/v1';
const hasData = existsSync(`${DATA}/manifest.json`);

describe('table definitions', () => {
  it('have unique names, unique columns and keys that exist', () => {
    expect(new Set(TABLES.map(t => t.name)).size).toBe(TABLES.length);
    for (const t of TABLES) {
      const names = t.fields.map(f => f.name);
      expect(new Set(names).size, t.name).toBe(names.length);
      for (const k of t.primaryKey) expect(names, `${t.name} key ${k}`).toContain(k);
      for (const f of t.fields) {
        expect(f.name, t.name).toMatch(/^[a-z][a-z0-9_]*$/);
        expect(f.description.length, `${t.name}.${f.name}`).toBeGreaterThan(15);
      }
    }
  });

  it('only reference tables and columns that exist', () => {
    for (const t of TABLES)
      for (const fk of t.foreignKeys ?? []) {
        const target = TABLE[fk.table];
        expect(target, `${t.name} → ${fk.table}`).toBeDefined();
        for (const f of fk.fields) expect(t.fields.map(x => x.name)).toContain(f);
        for (const r of fk.reference) expect(target!.fields.map(x => x.name)).toContain(r);
      }
  });

  it('use semantic versioning', () => {
    expect(DATASET_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('cell checks', () => {
  const text = { name: 'x', type: 'string', required: true, description: 'test' } as const;
  it('refuse empty, padded and formula-like text', () => {
    expect(cellProblems(text, 'Central Visayas')).toEqual([]);
    expect(cellProblems(text, '-')).toEqual([]); // the nil symbol
    expect(cellProblems(text, '-12.4')).toEqual([]);
    expect(cellProblems(text, '')).not.toEqual([]);
    expect(cellProblems(text, ' padded')).not.toEqual([]);
    expect(cellProblems(text, '=HYPERLINK("x")')).not.toEqual([]);
    expect(cellProblems(text, '@SUM(A1)')).not.toEqual([]);
    expect(cellProblems(text, null)).not.toEqual([]);
  });

  it('check types, codes and list items', () => {
    const list = { name: 'flags', type: 'list', required: true, description: 'test', enum: FLAGS } as const;
    expect(cellProblems(list, ['derived'])).toEqual([]);
    expect(cellProblems(list, [])).toEqual([]);
    expect(cellProblems(list, ['made-up'])).not.toEqual([]);
    expect(cellProblems(list, ['a|b'])).not.toEqual([]);
    expect(cellProblems({ name: 'n', type: 'integer', description: 'test' }, 2.5)).not.toEqual([]);
    expect(cellProblems({ name: 'n', type: 'number', description: 'test' }, Number.NaN)).not.toEqual([]);
    expect(cellProblems({ name: 'd', type: 'date', description: 'test' }, '2026-02-30')).not.toEqual([]);
    expect(cellProblems({ name: 'd', type: 'datetime', description: 'test' }, '2026-11-26T12:11:08.007Z')).toEqual([]);
    expect(cellProblems({ name: 's', type: 'string', description: 'test', enum: STATUSES }, 'missing')).not.toEqual([]);
  });
});

describe('files', () => {
  const t: TableDef = {
    name: 'sample',
    title: 'Sample',
    description: 'Test table.',
    tier: 'reference',
    primaryKey: ['id'],
    fields: [
      { name: 'id', type: 'string', required: true, description: 'Identifier.' },
      { name: 'note', type: 'string', description: 'Free text.' },
      { name: 'value', type: 'number', description: 'A number.' },
      { name: 'count', type: 'integer', description: 'A count.' },
      { name: 'ok', type: 'boolean', required: true, description: 'A flag.' },
      { name: 'tags', type: 'list', required: true, description: 'Tags.' },
      { name: 'day', type: 'date', description: 'A date.' },
      { name: 'at', type: 'datetime', description: 'A time.' },
      { name: 'extra', type: 'object', description: 'JSON.' },
    ],
  };
  const rows = [
    { id: 'a', note: 'Comma, "quotes" and\na new line', value: 85.86, count: 394468, ok: true, tags: ['derived', 'x'], day: '2026-03-24', at: '2026-11-26T12:11:08.007Z', extra: { k: [1, 'two'] } },
    { id: 'b', note: null, value: null, count: null, ok: false, tags: [], day: null, at: null, extra: null },
    { id: 'c', note: 'Mañana – “Ñ”', value: 0, count: 0, ok: true, tags: ['only'], day: '2024-02-29', at: '2024-01-01T00:00:00.000Z', extra: {} },
  ];

  it('Parquet reads back exactly', async () => {
    expect(await parquetRoundTrip(t, rows, toParquet(t, rows, { k: 'v' }))).toEqual([]);
  });

  it('CSV reads back exactly, with quoting and empty cells', () => {
    const csv = toCsv(t, rows);
    expect(csvRoundTrip(t, rows, csv)).toEqual([]);
    expect(csv.split('\n')[0]).toBe('id,note,value,count,ok,tags,day,at,extra');
    expect(parseCsv(csv).rows[1]).toEqual(['b', '', '', '', 'false', '', '', '', '']);
  });
});

describe.skipIf(!hasData)('the dataset built from the published data', () => {
  let src: Inputs;
  let tables: Tables;
  beforeAll(() => {
    src = loadInputs(DATA);
    tables = buildTables(src);
  });

  it('passes every check', () => {
    const failed = validate(tables, src).filter(c => !c.passed);
    expect(failed.map(c => `${c.id}: ${c.details.join('; ')}`)).toEqual([]);
  });

  it('keeps every published figure, one row each', () => {
    expect(tables.observations!.length).toBe(src.observations.length);
    const murder = tables.observations!.find(o => o.observation_id === 'poi_by_type:murder:PH:2024');
    expect(murder).toMatchObject({ value: 4151, status: 'ok', has_value: true, dataset_id: 'psy-17-2', unit: 'count', geo_level: 'national' });
  });

  it('never turns a missing figure into zero', () => {
    for (const o of tables.observations!) {
      if (o.status === 'zero') expect(o.value).toBe(0);
      else if (o.status !== 'ok') expect(o.value).toBeNull();
    }
    const na = tables.observations!.find(o => o.observation_id === 'poi_by_type:carnapping-mc:PH:2022');
    expect(na).toMatchObject({ status: 'not_available', value: null, has_value: false });
  });

  it('keeps provisional figures apart from official ones', () => {
    const official = new Set(tables.observations!.map(o => o.dataset_id));
    for (const id of ['pnp-statements', 'sws-victimization', 'dahas']) expect(official.has(id)).toBe(false);
    expect(tables.provisional_pnp_statements!.length).toBeGreaterThan(0);
  });

  it('writes lossless Parquet and CSV for every table', async () => {
    for (const t of TABLES) {
      const rows = tables[t.name]!;
      expect(await parquetRoundTrip(t, rows, toParquet(t, rows, {})), t.name).toEqual([]);
      expect(csvRoundTrip(t, rows, toCsv(t, rows)), t.name).toEqual([]);
    }
  });

  it('has a card with a config per table, licensing, and no personal author name', () => {
    const ctx = { repoId: 'example/crimewatch', version: DATASET_VERSION, dataVersion: '1', generatedAt: String(src.manifest.generatedAt), commit: null, dirty: null, tables, checks: validate(tables, src), files: [] };
    const card = datasetCard(ctx);
    const yaml = card.split('\n---')[0]!;
    expect(yaml).toMatch(/^---\npretty_name: /);
    expect(yaml).toContain('license: other');
    expect(yaml).toContain('license_link: LICENSE.md');
    for (const t of TABLES) expect(yaml).toContain(`config_name: ${t.name}\n`);
    for (const section of ['## Quick start', '## Sources and provenance', '## Limitations and biases', '## Licensing', '## Citation', '## Versions and updates'])
      expect(card).toContain(section);
    expect(card).toContain(`${tables.observations!.length.toLocaleString('en-US')} observations`);
    const licence = licenseText(ctx);
    expect(licence).toContain('Republic Act No. 8293');
    for (const text of [card, licence]) expect(text).not.toContain(AUTHOR.name);
  });
});
