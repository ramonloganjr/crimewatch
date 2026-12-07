/**
 * A small reader for Excel workbooks (.xlsx), enough to read the cell values
 * of a statistical table: shared and inline strings, numbers and the text
 * results of formulas. No styles, dates or charts. An .xlsx file is a zip
 * archive of XML parts, so this reads the zip directory, inflates the parts
 * it needs with node:zlib and pulls the cells out of the sheet XML.
 *
 * Anything it does not understand (encryption, zip64, an unknown cell type)
 * throws, so a changed file fails the build instead of being misread.
 */
import { inflateRawSync } from 'node:zlib';

export type CellValue = string | number;

export interface Sheet {
  name: string;
  /** Rows by 1-based row number; cells by 0-based column index. */
  rows: Map<number, Map<number, CellValue>>;
}

/** Read every entry of a zip archive into memory, by file name. */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: 22 bytes plus an optional comment of up to 64 KiB.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip archive (no end of central directory).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('Zip64 archives are not supported.');
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip central directory.');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x1) throw new Error(`Encrypted zip entry ${name} is not supported.`);
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`Corrupt zip local header for ${name}.`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + compressed);
    if (method === 0) out.set(name, new Uint8Array(data));
    else if (method === 8) out.set(name, new Uint8Array(inflateRawSync(data)));
    else throw new Error(`Zip compression method ${method} (${name}) is not supported.`);
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode the five XML entities and numeric character references. */
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

/** All text runs (<t>) inside an XML fragment, joined. */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decodeXml(m[1]!)).join('');

/** 'B12' -> 1 (0-based column index). */
export function columnIndex(ref: string): number {
  const letters = /^([A-Z]+)\d+$/.exec(ref)?.[1];
  if (!letters) throw new Error(`Bad cell reference "${ref}".`);
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

export function readXlsx(bytes: Uint8Array): Sheet[] {
  const parts = unzip(bytes);
  const text = (name: string) => {
    const b = parts.get(name);
    if (!b) throw new Error(`Workbook part ${name} is missing.`);
    return new TextDecoder('utf-8').decode(b);
  };
  const shared = parts.has('xl/sharedStrings.xml') ? [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]!)) : [];
  const rels = new Map(
    [...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id')!, attr(m[0], 'Target')!])
  );
  const sheets: Sheet[] = [];
  for (const m of text('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXml(attr(m[0], 'name') ?? '');
    const target = rels.get(attr(m[0], 'r:id') ?? '');
    if (!target) throw new Error(`Sheet "${name}" has no part.`);
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const rows = new Map<number, Map<number, CellValue>>();
    for (const c of text(path).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = c[1]!;
      const body = c[2] ?? '';
      const ref = attr(tag, 'r');
      if (!ref) throw new Error(`A cell in sheet "${name}" has no reference.`);
      const type = attr(tag, 't') ?? 'n';
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: CellValue | undefined;
      if (type === 's') value = raw === undefined ? undefined : shared[Number(raw)];
      else if (type === 'inlineStr') value = textOf(body);
      else if (type === 'str') value = raw === undefined ? undefined : decodeXml(raw);
      else if (type === 'n') value = raw === undefined ? undefined : Number(raw);
      else if (type === 'b') value = raw === undefined ? undefined : raw === '1' ? 'TRUE' : 'FALSE';
      else if (type === 'e') value = raw === undefined ? undefined : decodeXml(raw);
      else throw new Error(`Unknown cell type "${type}" at ${name}!${ref}.`);
      if (value === undefined || value === '') continue;
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`Unreadable number at ${name}!${ref}.`);
      const row = Number(/\d+$/.exec(ref)![0]);
      if (!rows.has(row)) rows.set(row, new Map());
      rows.get(row)!.set(columnIndex(ref), value);
    }
    sheets.push({ name, rows });
  }
  return sheets;
}
