/**
 * The archived source files: every one must be byte for byte what its
 * provenance record says the source served, on every platform. Needs no build.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkRawFile, rawFilePath, sha256 } from '../scripts/lib/raw-files.ts';
import registry from '../data/registry/datasets.json';

type Entry = { id: string; kind: string; file?: string };
const datasets = (registry as { datasets: Entry[] }).datasets;
const provenance = (id: string) => JSON.parse(readFileSync(`data/raw/provenance/${id}.json`, 'utf8')) as { sha256: string; bytes: number };

describe('archived source files', () => {
  it.each(datasets.map(d => [d.id, d] as const))('%s matches its provenance record', (_id, d) => {
    const bytes = readFileSync(`data/raw/${rawFilePath(d)}`);
    expect(checkRawFile(d.id, bytes, provenance(d.id))).toEqual([]);
  });

  it('stops the build when git (or anything else) converts line endings', () => {
    const d = datasets.find(x => x.id === 'psy-17-4')!;
    const original = readFileSync(`data/raw/${rawFilePath(d)}`);
    expect(original.includes(Buffer.from('\r\n'))).toBe(true); // PSA serves PX files with CRLF
    const converted = Buffer.from(original.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
    const issues = checkRawFile(d.id, converted, provenance(d.id));
    expect(issues.map(i => i.rule).sort()).toEqual(['raw-file-hash', 'raw-file-size']);
    expect(issues.every(i => i.severity === 'error')).toBe(true);
  });

  it('needs a size in every provenance record', () => {
    expect(checkRawFile('x', new Uint8Array([1]), { sha256: sha256(new Uint8Array([1])) })).toMatchObject([{ rule: 'raw-file-provenance' }]);
  });

  it('keeps git from converting archived files', () => {
    const attrs = readFileSync('.gitattributes', 'utf8').split(/\r?\n/);
    expect(attrs).toContain('data/raw/** -text');
  });
});
