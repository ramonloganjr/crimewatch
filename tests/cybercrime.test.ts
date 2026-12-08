/**
 * Cybercrime sources: the xlsx reader, the PSA NICTHS 2024 tables and the
 * hand transcriptions of the DOJ Office of Cybercrime reports. Reads the
 * archived files in data/raw and data/transcribed, so it needs no build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { columnIndex, decodeXml, formatDecimals, readXlsx, unzip, type CellValue, type Sheet } from '../scripts/lib/xlsx.ts';
import { makeGeoResolver } from '../scripts/transforms/common.ts';
import { areaLabel, checkNicths, NICTHS_TABLES, parseNicthsTable, transformNicths, type ParsedRow } from '../scripts/transforms/nicths.ts';
import { checkComplaintTotals, checkPnpAcgFigures, transformTranscription, type Transcription } from '../scripts/transforms/doj-ooc.ts';
import regions from '../data/registry/regions.json';

const geo = makeGeoResolver(regions as never);
const NICTHS = ['nicths-2024-t1', 'nicths-2024-t2', 'nicths-2024-t3a', 'nicths-2024-t3b'];
const workbook = (id: string) => readXlsx(readFileSync(`data/raw/psa-web/${id}.xlsx`));
const transcription = (id: string) => JSON.parse(readFileSync(`data/transcribed/${id}.json`, 'utf8')) as Transcription;

/** A stored (uncompressed) zip archive of the given text files. */
function zip(files: Record<string, string>, flags = 0): Uint8Array {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(flags, 8);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(dir, n);
    offset += 30 + n.length + data.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, dirBytes, end]));
}

const tinyWorkbook = (cells: string, flags = 0) =>
  zip(
    {
      'xl/workbook.xml': '<workbook><sheets><sheet name="T&amp;1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Region I</t></si><si><r><t>Two </t></r><r><t>runs</t></r></si></sst>',
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`,
    },
    flags
  );

/** A deep copy of a workbook, so a test can change cells. */
const copy = (sheets: Sheet[]): Sheet[] =>
  sheets.map(s => ({
    name: s.name,
    rows: new Map([...s.rows].map(([r, cells]) => [r, new Map(cells)])),
    formats: new Map([...(s.formats ?? [])].map(([r, cells]) => [r, new Map(cells)])),
  }));
const setCell = (sheets: Sheet[], name: string, r: number, c: number, v: CellValue) => sheets.find(s => s.name === name)!.rows.get(r)!.set(c, v);

describe('xlsx reader', () => {
  it('turns cell references into column indexes', () => {
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('D7')).toBe(3);
    expect(columnIndex('AA10')).toBe(26);
    expect(() => columnIndex('7A')).toThrow(/Bad cell reference/);
  });

  it('decodes XML entities and character references', () => {
    expect(decodeXml('a &amp; b &lt;c&gt; &#233; &#x41; &quot;&apos;')).toBe(`a & b <c> é A "'`);
  });

  it('reads shared, inline and formula strings, numbers and booleans', () => {
    const [sheet] = readXlsx(
      tinyWorkbook(
        '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>62.496688844492233</v></c>' +
          '<c r="D1" t="inlineStr"><is><t>*</t></is></c><c r="E1" t="str"><f>A1</f><v>x &amp; y</v></c><c r="F1" t="b"><v>1</v></c><c r="G1"/>'
      )
    );
    expect(sheet!.name).toBe('T&1');
    expect([...sheet!.rows.get(1)!]).toEqual([
      [0, 'Region I'],
      [1, 'Two runs'],
      [2, 62.496688844492233],
      [3, '*'],
      [4, 'x & y'],
      [5, 'TRUE'],
    ]);
  });

  it('refuses what it cannot read rather than misread it', () => {
    expect(() => unzip(new Uint8Array([1, 2, 3]))).toThrow(/Not a zip archive/);
    expect(() => readXlsx(tinyWorkbook('<c r="A1"><v>1</v></c>', 0x1))).toThrow(/Encrypted/);
    expect(() => readXlsx(tinyWorkbook('<c r="A1" t="d"><v>2024-01-01</v></c>'))).toThrow(/Unknown cell type/);
  });

  it('reads an archived PSA workbook as published', () => {
    const t3a = workbook('nicths-2024-t3a').find(s => s.name === NICTHS_TABLES['nicths-2024-t3a']!.sheet)!;
    expect(t3a.rows.get(6)!.get(0)).toBe('PHILIPPINES');
    expect(t3a.rows.get(6)!.get(3)).toBeCloseTo(1.9489622069438983, 12);
    expect(t3a.rows.get(10)!.get(0)).toBe('Region I - Ilocos Region');
    expect(t3a.rows.get(10)!.get(3)).toBe('*');
  });

  it('reads how many decimals a number format prints', () => {
    expect(formatDecimals('_-* #,##0.0_-;\\-* #,##0.0_-;_-* "-"??_-;_-@_-')).toBe(1);
    expect(formatDecimals('_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@_-')).toBe(0);
    expect(formatDecimals('#,##0.00')).toBe(2);
    expect(formatDecimals('0.000%')).toBe(3);
    expect(formatDecimals('"Total: "0.0')).toBe(1);
    expect(formatDecimals('General')).toBeNull();
    expect(formatDecimals('@')).toBeNull();
  });

  it('reads the number format of each cell of an archived workbook', () => {
    const t3a = workbook('nicths-2024-t3a').find(s => s.name === NICTHS_TABLES['nicths-2024-t3a']!.sheet)!;
    // PHILIPPINES: the count (thousands) prints whole, the percentage to one decimal.
    expect(formatDecimals(t3a.formats!.get(6)!.get(2)!)).toBe(0);
    expect(formatDecimals(t3a.formats!.get(6)!.get(3)!)).toBe(1);
  });
});

describe('PSA NICTHS 2024 shares, as printed', () => {
  it('publishes every share to the decimals its own cell prints, never more', () => {
    for (const id of NICTHS) {
      const sheets = workbook(id);
      const sheet = sheets.find(s => s.name === NICTHS_TABLES[id]!.sheet)!;
      for (const row of parseNicthsTable(id, sheets, geo))
        for (const [col, share] of Object.entries(row.shares)) {
          if (share.v === null) continue;
          const r = [...sheet.rows].find(([n, cells]) => n > 4 && String(cells.get(0) ?? '').replace(/\s+/g, ' ').trim() === row.label)![0];
          const places = formatDecimals(sheet.formats!.get(r)!.get(Number(col))!)!;
          expect(share.v, `${id} ${row.label} column ${col}`).toBe(Number(share.exact!.toFixed(places)));
          expect(Math.abs(share.v - share.exact!), `${id} ${row.label}`).toBeLessThanOrEqual(0.5 / 10 ** places + 1e-9);
        }
    }
  });

  it('refuses a share whose cell prints no fixed number of decimals', () => {
    const id = 'nicths-2024-t3a';
    const sheets = copy(workbook(id));
    sheets.find(s => s.name === NICTHS_TABLES[id]!.sheet)!.formats!.get(6)!.set(3, 'General');
    expect(() => parseNicthsTable(id, sheets, geo)).toThrow(/no fixed number format/);
  });
});

describe('PSA NICTHS 2024 tables', () => {
  it('reads region labels with footnote numbers', () => {
    expect(areaLabel('BARMM 2')).toBe('BARMM');
    expect(geo(areaLabel('Region I - Ilocos Region'))).toBe('0100000000');
  });

  it('publishes a suppressed share as not available, never as zero', () => {
    const r = transformNicths('nicths-2024-t3a', workbook('nicths-2024-t3a'), geo);
    const ilocos = r.observations.find(o => o.i === 'cyber_reported' && o.g === '0100000000');
    expect(ilocos).toMatchObject({ v: null, s: 'not_available', r: '*' });
    expect(r.observations.filter(o => o.r === '*').every(o => o.v === null && o.s === 'not_available')).toBe(true);
    // The workbook stores 1.9489…; the table prints 1.9 (format #,##0.0), and so does CrimeWatch.
    expect(r.observations.find(o => o.i === 'cyber_reported' && o.g === 'PH')?.v).toBe(1.9);
  });

  it('flags Regions VI and VII, which still include the Negros Island Region provinces', () => {
    const r = transformNicths('nicths-2024-t2', workbook('nicths-2024-t2'), geo);
    expect(r.observations.find(o => o.g === '0600000000')?.f).toEqual(['regional-structure-pre-2024']);
    expect(r.observations.find(o => o.g === '0400000000')?.f).toBeUndefined();
    expect(r.observations.find(o => o.i === 'cyber_incidents' && o.g === 'PH')?.v).toBe(62.5);
  });

  it('publishes population groups with their dimension, and records the two-way table it skips', () => {
    const t1 = transformNicths('nicths-2024-t1', workbook('nicths-2024-t1'), geo);
    expect(t1.breakdowns.find(b => b.id === 'female')).toMatchObject({ indicator: 'cyber_awareness_by_group', dimension: 'sex' });
    expect(t1.breakdowns.map(b => b.dimension)).toContain('education');
    const t3b = transformNicths('nicths-2024-t3b', workbook('nicths-2024-t3b'), geo);
    expect(t3b.breakdowns.map(b => b.id)).toEqual(['sms-fraud', 'hacking', 'phishing', 'cyberbullying']);
    expect(t3b.skipped).toHaveLength(1);
    expect(t3b.observations.some(o => o.i === 'cyber_incident_types' && o.g === 'PH' && o.b === 'sms-fraud' && o.v === 57.1)).toBe(true);
  });

  it('stops on a label, header or cell it does not know', () => {
    const id = 'nicths-2024-t3a';
    const sheet = NICTHS_TABLES[id]!.sheet;
    const renamed = copy(workbook(id));
    setCell(renamed, sheet, 10, 0, 'Region of Atlantis');
    expect(() => parseNicthsTable(id, renamed, geo)).toThrow(/unknown geography/);
    const header = copy(workbook(id));
    setCell(header, sheet, 3, 1, 'Number of households');
    expect(() => parseNicthsTable(id, header, geo)).toThrow(/header changed/);
    const cell = copy(workbook(id));
    setCell(cell, sheet, 10, 3, 'n/a');
    expect(() => parseNicthsTable(id, cell, geo)).toThrow(/unexpected percentage cell/);
  });

  it('finds the four tables consistent with each other', () => {
    const rows = Object.fromEntries(NICTHS.map(id => [id, parseNicthsTable(id, workbook(id), geo)]));
    expect(checkNicths(rows)).toEqual([]);
  });

  it('reports a share that does not match its counts, and regions that do not add up', () => {
    const id = 'nicths-2024-t2';
    const col = NICTHS_TABLES[id]!.shares[0]!.col;
    const rows = Object.fromEntries(NICTHS.map(t => [t, parseNicthsTable(t, workbook(t), geo)])) as Record<string, ParsedRow[]>;
    const ph = rows[id]!.find(r => r.g === 'PH')!;
    ph.shares[col] = { v: 70, s: 'ok' };
    const region = rows[id]!.find(r => r.g === '0400000000')!;
    region.base += 1000;
    const issues = checkNicths(rows);
    expect(issues.find(i => i.rule === 'survey-share-mismatch')).toMatchObject({ severity: 'warning', params: { published: 70, computed: '62.50' } });
    expect(issues.some(i => i.rule === 'survey-regional-sum')).toBe(true);
  });
});

describe('DOJ Office of Cybercrime transcriptions', () => {
  const small = (): Transcription => ({
    dataset: 'test',
    periods: ['2015', '2016'],
    tables: [
      {
        id: 'complaints',
        title: 'Complaints',
        page: '8',
        form: 'Table',
        indicator: 'cyber_complaints_by_agency',
        totalIndicator: 'cyber_complaints',
        rows: [
          { b: 'a', printed: 'A', label: 'A', values: [1, 0] },
          { b: 'b', printed: 'B', label: 'B', values: [2, 5] },
        ],
        total: [3, 5],
      },
    ],
    statements: [],
  });

  it('publishes every line and the printed total, and a printed 0 as zero', () => {
    const r = transformTranscription(small());
    expect(r.issues).toEqual([]);
    expect(r.observations).toHaveLength(6);
    expect(r.observations.find(o => o.b === 'a' && o.p === '2016')).toMatchObject({ v: 0, s: 'zero' });
    expect(r.observations.find(o => o.i === 'cyber_complaints' && o.p === '2015')).toMatchObject({ v: 3, s: 'ok', d: 'test' });
    expect(r.breakdowns.map(b => [b.id, b.order])).toEqual([['a', 1], ['b', 2]]);
  });

  it('stops the build when lines do not add up to the printed total', () => {
    const t = small();
    t.tables[0]!.total = [3, 6];
    expect(transformTranscription(t).issues).toEqual([expect.objectContaining({ rule: 'transcription-total', severity: 'error', period: '2016' })]);
  });

  it('rejects a value that is not a whole number', () => {
    const t = small();
    t.tables[0]!.rows![0]!.values = [1.5, 0];
    expect(() => transformTranscription(t)).toThrow(/not a whole number/);
  });

  it('checks the report text against its tables', () => {
    const t = small();
    t.statements = [
      { page: '8', quote: 'five', indicator: 'cyber_complaints', period: '2016', value: 5 },
      { page: '8', quote: 'three', indicator: 'cyber_complaints_by_agency', sumOf: ['a', 'b'], period: '2015', value: 3 },
      { page: '9', quote: 'four', indicator: 'cyber_complaints', period: '2015', value: 4 },
    ];
    expect(transformTranscription(t).issues).toEqual([
      expect.objectContaining({ rule: 'statement-vs-table', severity: 'warning', params: { period: '2015', stated: '4', table: '3', page: '9' } }),
    ]);
  });

  it('publishes a figure found only in the text when asked to, and otherwise stops', () => {
    const t = small();
    t.statements = [{ page: '25', quote: 'reports', indicator: 'cyber_complaints_by_offense', b: 'ncmec-reports', period: '2015', value: 12 }];
    expect(() => transformTranscription(t)).toThrow(/matches no table figure/);
    t.statements[0]!.publish = true;
    expect(transformTranscription(t).observations.find(o => o.b === 'ncmec-reports')).toMatchObject({ v: 12, p: '2015' });
  });

  it('publishes only the annual total of a monthly table', () => {
    const r = transformTranscription(transcription('doj-ooc-2014-2015'));
    expect(r.issues).toEqual([]);
    expect(r.observations.filter(o => o.i === 'cyber_incidents_pnp_acg').map(o => [o.p, o.v])).toEqual([
      ['2013', 288],
      ['2014', 614],
    ]);
  });

  it('finds the archived transcriptions consistent with their printed totals and text', () => {
    for (const id of ['doj-ooc-2016-2017', 'doj-ooc-2014-2015']) expect(transformTranscription(transcription(id)).issues).toEqual([]);
  });

  it('notes, without resolving, where the reports disagree with themselves and each other', () => {
    const a = transformTranscription(transcription('doj-ooc-2016-2017')).observations;
    const b = transformTranscription(transcription('doj-ooc-2014-2015')).observations;
    expect(checkComplaintTotals(a).map(i => [i.period, i.params!.sum, i.params!.total, i.severity])).toEqual([
      ['2014', '1,620', '1,599', 'info'],
      ['2015', '2,448', '2,567', 'info'],
      ['2016', '3,370', '3,951', 'info'],
    ]);
    expect(checkPnpAcgFigures([...a, ...b]).map(i => [i.period, i.params])).toEqual([['2014', { period: '2014', incidents: '614', complaints: '540' }]]);
  });
});
