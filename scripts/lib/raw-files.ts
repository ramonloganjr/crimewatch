/**
 * Raw files are archived byte for byte, and each one's provenance sidecar
 * records the SHA-256 and size of what the source served. The build
 * recomputes both before reading the file, so a file that changed on disk (a
 * line-ending conversion by git, an edit, a partial download) stops the build
 * instead of being read as the source, and the published SHA-256 always
 * describes the bytes the figures came from.
 */
import { createHash } from 'node:crypto';
import type { QaIssue } from '../../src/lib/types.ts';

export interface RawProvenance {
  sha256: string;
  bytes?: number;
}

/** Where a dataset's archived file lives, relative to data/raw. */
export function rawFilePath(d: { id: string; kind: string; file?: string }): string {
  if (d.kind === 'pxweb') return `psa-openstat/${d.id}.px`;
  if (d.kind === 'worldbank') return `world-bank/${d.id}.json`;
  if (d.kind === 'file') return `files/${d.id}.json`;
  if (d.kind.startsWith('manual-')) {
    if (!d.file) throw new Error(`${d.id}: a hand-archived dataset needs "file" in the registry.`);
    return d.file;
  }
  throw new Error(`Unknown dataset kind "${d.kind}" for ${d.id}`);
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The archived bytes must be exactly the ones the provenance record describes. */
export function checkRawFile(dataset: string, bytes: Uint8Array, prov: RawProvenance): QaIssue[] {
  const out: QaIssue[] = [];
  const issue = (rule: string, message: string): QaIssue => ({ rule, severity: 'error', dataset, message });
  if (typeof prov.bytes !== 'number') out.push(issue('raw-file-provenance', 'The provenance record does not give the size of the archived file.'));
  else if (bytes.length !== prov.bytes)
    out.push(issue('raw-file-size', `The archived file has ${bytes.length} bytes; its provenance records ${prov.bytes}.`));
  const hash = sha256(bytes);
  if (hash !== prov.sha256)
    out.push(
      issue(
        'raw-file-hash',
        `The archived file's SHA-256 is ${hash}; its provenance records ${prov.sha256}. The file is not what the source served (a line-ending conversion by git is the usual cause: see .gitattributes).`
      )
    );
  return out;
}
