import { describe, expect, it } from 'vitest';
import { cells, cleanNotes, decodePx, parsePx, symbolMeanings } from '../scripts/lib/px.ts';

const SAMPLE = `CHARSET="ANSI";
CODEPAGE="iso-8859-15";
CONTENTS="TABLE 99 Test";
UNITS="Counts";
STUB="Region";
HEADING="Year";
VALUES("Region")="Total","..NCR","..City of Las Piñas";
VALUES("Year")="2023","2024 p";
SOURCE="Philippine National Police";
LAST-UPDATED="20260324 08:00";
NOTEX="<strong>Note/s:</strong>#1. Data as of 2025#[-] - Nil or zero#[..] - Not Applicable#[...] - Data"
" Not Available";
DATA=
10 20
".." "-"
"..." 5;
`;

describe('PX parser', () => {
  const px = parsePx(SAMPLE);

  it('reads variables, values and metadata', () => {
    expect(px.variables).toEqual(['Region', 'Year']);
    expect(px.values['Region']).toEqual(['Total', '..NCR', '..City of Las Piñas']);
    expect(px.contents).toBe('TABLE 99 Test');
    expect(px.source).toBe('Philippine National Police');
    expect(px.lastUpdated).toBe('20260324 08:00');
  });

  it('keeps numbers and symbols in row-major order', () => {
    expect(px.data).toEqual([10, 20, { symbol: '..' }, { symbol: '-' }, { symbol: '...' }, 5]);
    const all = [...cells(px)];
    expect(all[3]).toEqual({ labels: { Region: '..NCR', Year: '2024 p' }, value: { symbol: '-' }, notes: [] });
  });

  it('joins strings split across lines and cleans notes', () => {
    expect(px.notes).toContain('[...] - Data Not Available');
    expect(px.notes).not.toContain('<strong>');
  });

  it('reads symbol meanings from the notes', () => {
    expect(symbolMeanings(px.notes)).toEqual({
      '-': 'Nil or zero',
      '..': 'Not Applicable',
      '...': 'Data Not Available',
    });
  });

  it('rejects a data block that does not match the variables', () => {
    expect(() => parsePx(SAMPLE.replace('"..." 5;', '"...";'))).toThrow(/cells/);
  });

  it('decodes using the declared codepage', () => {
    const bytes = new Uint8Array([...Buffer.from('CODEPAGE="iso-8859-15";\nX="Pi', 'latin1'), 0xf1, ...Buffer.from('as";', 'latin1')]);
    expect(decodePx(bytes)).toContain('Piñas');
  });

  it('turns PX line breaks into newlines', () => {
    expect(cleanNotes('a#b')).toBe('a\nb');
  });
});

describe('PX source line', () => {
  it('joins multiple sources on one line and collapses padding', () => {
    const px = parsePx(SAMPLE.replace('SOURCE="Philippine National Police";', 'SOURCE="Department of Budget  and Management  #Department of the Interior#";'));
    expect(px.source).toBe('Department of Budget and Management; Department of the Interior');
    expect(px.source).not.toMatch(/\n|\s{2}/);
  });
});
