/**
 * Minimal, dependency-free parser for PC-Axis (.px) files as served by
 * PxWeb (PSA OpenSTAT). PX is self-describing: it carries the value labels,
 * source, notes and the data matrix in one file, which is why the pipeline
 * archives it as the canonical raw format.
 *
 * Spec reference: Statistics Sweden, "PX-file format specification" (2013).
 */

export type PxValue = number | { symbol: string };

export interface PxFile {
  /** Every keyword, keyed as KEY or KEY("subkey"), with parsed values. */
  keywords: Map<string, string[]>;
  title: string;
  contents: string;
  units: string;
  source: string;
  lastUpdated: string | null;
  /** When the publisher says the table will next be updated (NEXT-UPDATE), if stated. */
  nextUpdate: string | null;
  /** Notes as plain text (PX uses '#' for line breaks; HTML tags removed). */
  notes: string;
  /** Variable names in data order: stub variables first, then heading. */
  variables: string[];
  values: Record<string, string[]>;
  codes: Record<string, string[]>;
  /** Flat data in row-major order over `variables` (last varies fastest). */
  data: PxValue[];
}

/** Decode PX bytes using the CODEPAGE the file declares. */
export function decodePx(bytes: Uint8Array): string {
  const probe = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const m = /CODEPAGE="([^"]+)"/.exec(probe);
  const label = (m?.[1] ?? 'iso-8859-1').toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes);
  }
}

type Token = { kind: 'string'; text: string } | { kind: 'bare'; text: string } | { kind: 'comma' };

/**
 * Split the header into `KEY=value;` statements, respecting quotes, then the
 * DATA block, which is handled separately for speed.
 */
export function parsePx(text: string): PxFile {
  const keywords = new Map<string, string[]>();
  let i = 0;
  const n = text.length;
  let dataBlock = '';

  while (i < n) {
    // skip whitespace
    while (i < n && /\s/.test(text[i]!)) i++;
    if (i >= n) break;
    // read key up to '=' (keys may contain ("...") parts with quotes)
    let key = '';
    let inQ = false;
    while (i < n) {
      const c = text[i]!;
      if (c === '"') inQ = !inQ;
      if (c === '=' && !inQ) break;
      key += c;
      i++;
    }
    i++; // skip '='
    key = key.trim();

    if (key === 'DATA') {
      const end = text.indexOf(';', i);
      dataBlock = text.slice(i, end === -1 ? n : end);
      break;
    }

    // read value up to ';' outside quotes
    const tokens: Token[] = [];
    while (i < n) {
      const c = text[i]!;
      if (c === ';') {
        i++;
        break;
      }
      if (/\s/.test(c)) {
        i++;
        continue;
      }
      if (c === ',') {
        tokens.push({ kind: 'comma' });
        i++;
        continue;
      }
      if (c === '"') {
        const end = text.indexOf('"', i + 1);
        tokens.push({ kind: 'string', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
      let bare = '';
      while (i < n && !/[\s,;]/.test(text[i]!)) bare += text[i++];
      tokens.push({ kind: 'bare', text: bare });
    }

    // Adjacent strings without a comma are one string split across lines.
    const values: string[] = [];
    let current: string | null = null;
    for (const t of tokens) {
      if (t.kind === 'comma') {
        if (current !== null) values.push(current);
        current = null;
      } else {
        current = (current ?? '') + t.text;
      }
    }
    if (current !== null) values.push(current);
    keywords.set(normalizeKey(key), values);
  }

  const get = (k: string) => keywords.get(k)?.join('') ?? '';
  const stub = keywords.get('STUB') ?? [];
  const heading = keywords.get('HEADING') ?? [];
  const variables = [...stub, ...heading];
  const values: Record<string, string[]> = {};
  const codes: Record<string, string[]> = {};
  for (const v of variables) {
    values[v] = keywords.get(`VALUES("${v}")`) ?? [];
    codes[v] = keywords.get(`CODES("${v}")`) ?? values[v]!.map((_, idx) => String(idx));
  }

  const data = parseDataBlock(dataBlock);
  const expected = variables.reduce((acc, v) => acc * values[v]!.length, 1);
  if (data.length !== expected) {
    throw new Error(`PX data has ${data.length} cells; variables imply ${expected}`);
  }

  const rawNotes = get('NOTEX') || get('NOTE');
  return {
    keywords,
    title: get('TITLE'),
    contents: get('CONTENTS'),
    units: get('UNITS'),
    // PX separates multiple sources with "#" and pads text with runs of
    // spaces; normalise to one line so citations and CSV cells stay clean.
    source: (keywords.get('SOURCE') ?? [])
      .join('')
      .split('#')
      .map(s => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('; '),
    lastUpdated: get('LAST-UPDATED') || null,
    nextUpdate: get('NEXT-UPDATE') || null,
    notes: cleanNotes(rawNotes),
    variables,
    values,
    codes,
    data,
  };
}

function normalizeKey(key: string): string {
  // Drop language suffixes like KEY[en]; keep spaces inside quoted names.
  return key.replace(/\[[a-z]{2}\]/g, '').trim();
}

function parseDataBlock(block: string): PxValue[] {
  const out: PxValue[] = [];
  const re = /"([^"]*)"|([^\s",]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    if (m[1] !== undefined) {
      out.push({ symbol: m[1] });
    } else {
      const raw = m[2]!;
      const num = Number(raw);
      out.push(Number.isFinite(num) ? num : { symbol: raw });
    }
  }
  return out;
}

export function cleanNotes(raw: string): string {
  return raw
    .replace(/#/g, '\n')
    .replace(/<\/?strong>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/�/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Iterate every cell with its labels keyed by variable name. */
export function* cells(px: PxFile): Generator<{ labels: Record<string, string>; value: PxValue }> {
  const sizes = px.variables.map(v => px.values[v]!.length);
  const idx = new Array(sizes.length).fill(0);
  for (let k = 0; k < px.data.length; k++) {
    const labels: Record<string, string> = {};
    px.variables.forEach((v, j) => (labels[v] = px.values[v]![idx[j]]!));
    yield { labels, value: px.data[k]! };
    for (let j = sizes.length - 1; j >= 0; j--) {
      idx[j]++;
      if (idx[j] < sizes[j]!) break;
      idx[j] = 0;
    }
  }
}

/**
 * Read what each data symbol means from the table's own notes, e.g.
 * "[..] - Not Applicable" or "[...] - Data not yet available". PSA tables
 * do not use the symbols consistently, so the notes are authoritative.
 */
export function symbolMeanings(notes: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /\[(\.{1,6}|-)\]\s*-\s*([^\n]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(notes))) out[m[1]!] = m[2]!.trim();
  return out;
}
