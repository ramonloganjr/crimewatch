/**
 * Minimal, dependency-free parser for PC-Axis (.px) files as served by
 * PxWeb (PSA OpenSTAT). PX is self-describing: it carries the value labels,
 * source, notes and the data matrix in one file, which is why the pipeline
 * archives it as the canonical raw format.
 *
 * Spec reference: Statistics Sweden, "PX-file format specification" (2013).
 */

import { decimalsOf, roundDecimal } from './round.ts';

export type PxValue = number | { symbol: string };

/** A note the table attaches to one value of a variable (VALUENOTE), e.g. "[r] - Revised" on a year. */
export interface PxValueNote {
  variable: string;
  value: string;
  note: string;
}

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
  /** Notes attached to values of a variable; they apply to every cell with that value. */
  valueNotes: PxValueNote[];
  /**
   * Decimal places the figures are published with: SHOWDECIMALS where the
   * file stores more digits than it shows (DECIMALS), else DECIMALS. Null when
   * the file declares neither.
   */
  decimals: number | null;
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

  const stored = keywords.has('DECIMALS') ? Number(get('DECIMALS')) : null;
  const shown = keywords.has('SHOWDECIMALS') ? Number(get('SHOWDECIMALS')) : null;
  const places = shownPlaces(stored, shown);
  const data = parseDataBlock(dataBlock, places);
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
    valueNotes: [...keywords].flatMap(([k, v]) => {
      const m = /^VALUENOTEX?\("([^"]*)","([^"]*)"\)$/.exec(k);
      return m ? [{ variable: m[1]!, value: m[2]!, note: cleanNotes(v.join('')) }] : [];
    }),
    decimals: places ?? stored,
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

/**
 * The places a table's figures are published with, when the file stores
 * more: Table 17.3 stores clearance efficiencies with 12 decimals
 * (DECIMALS=12) and shows 2 (SHOWDECIMALS=2), so 87.324048697727 is
 * published as 87.32. A SHOWDECIMALS of 0 is not applied: Table 17.4
 * declares it beside DECIMALS=2, yet its rates and solution efficiencies
 * carry two real decimals, which rounding to whole numbers would destroy.
 */
export function shownPlaces(stored: number | null, shown: number | null): number | null {
  if (stored === null || shown === null || !Number.isInteger(stored) || !Number.isInteger(shown)) return null;
  return shown > 0 && shown < stored ? shown : null;
}

function parseDataBlock(block: string, places: number | null = null): PxValue[] {
  const out: PxValue[] = [];
  const re = /"([^"]*)"|([^\s",]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    if (m[1] !== undefined) {
      out.push({ symbol: m[1] });
    } else {
      const raw = m[2]!;
      const num = Number(raw);
      if (!Number.isFinite(num)) out.push({ symbol: raw });
      else out.push(places !== null && decimalsOf(raw) > places ? roundDecimal(raw, places) : num);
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

/**
 * Iterate every cell with its labels keyed by variable name, and the value
 * notes that apply to it (a note on a value applies to every cell with it).
 */
export function* cells(px: PxFile): Generator<{ labels: Record<string, string>; value: PxValue; notes: string[] }> {
  const sizes = px.variables.map(v => px.values[v]!.length);
  const idx = new Array(sizes.length).fill(0);
  const noteKey = (variable: string, value: string) => JSON.stringify([variable, value]);
  const notesOf = new Map<string, string[]>();
  for (const n of px.valueNotes ?? []) notesOf.set(noteKey(n.variable, n.value), [...(notesOf.get(noteKey(n.variable, n.value)) ?? []), n.note]);
  for (let k = 0; k < px.data.length; k++) {
    const labels: Record<string, string> = {};
    const notes: string[] = [];
    px.variables.forEach((v, j) => {
      labels[v] = px.values[v]![idx[j]]!;
      notes.push(...(notesOf.get(noteKey(v, labels[v]!)) ?? []));
    });
    yield { labels, value: px.data[k]!, notes };
    for (let j = sizes.length - 1; j >= 0; j--) {
      idx[j]++;
      if (idx[j] < sizes[j]!) break;
      idx[j] = 0;
    }
  }
}

/** A value note that marks figures as revised, e.g. "[r] - Revised". */
export const isRevisedNote = (note: string) => /^\s*\[r\]|\brevised\b/i.test(note);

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
