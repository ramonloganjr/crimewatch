/**
 * Data disclaimer governance. The disclaimer's terms are versioned: a
 * material change must bump DISCLAIMER_VERSION so every visitor is asked to
 * acknowledge it again (src/lib/disclaimer.ts). This test fingerprints the
 * English text of the terms, so no change can slip through unnoticed.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import fil from '../src/i18n/fil.json';
import { DISCLAIMER_TEXT_KEYS, DISCLAIMER_TEXT_SHA256, DISCLAIMER_VERSION } from '../src/lib/disclaimer.ts';

const EN = en as Record<string, string>;
const terms = Object.keys(EN).filter(k => DISCLAIMER_TEXT_KEYS.test(k)).sort();
const fingerprint = createHash('sha256')
  .update(terms.map(k => `${k}\u0000${EN[k]}`).join('\n'))
  .digest('hex');

describe('data disclaimer', () => {
  it('covers the dialog and every section of the full disclaimer', () => {
    for (const k of ['gate.intro', 'gate.checkbox', 'gate.point.purpose', 'gate.point.verify', 'gate.point.liability', 'gate.point.use', 'disclaimer.liability.p1', 'disclaimer.changes.p'])
      expect(terms, k).toContain(k);
    // Interface labels are not terms: rewording a button needs no new acknowledgment.
    for (const k of ['gate.agree', 'gate.decline', 'gate.hint', 'disclaimer.title']) expect(terms, k).not.toContain(k);
  });

  it('has a valid version date', () => {
    expect(DISCLAIMER_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(new Date(DISCLAIMER_VERSION).getTime())).toBe(false);
  });

  it('records the terms its version was approved with', () => {
    expect(
      fingerprint,
      [
        'The disclaimer text changed.',
        `If the change is material, set DISCLAIMER_VERSION in src/lib/disclaimer.ts to the date it takes effect (visitors will be asked to acknowledge again).`,
        `Either way, set DISCLAIMER_TEXT_SHA256 to '${fingerprint}'.`,
      ].join(' ')
    ).toBe(DISCLAIMER_TEXT_SHA256);
  });

  it('states the terms in Filipino too, with the same links', () => {
    const strings = (fil as unknown as { strings: Record<string, { en: string; fil: string; status: string }> }).strings;
    for (const k of terms) {
      const e = strings[k]!;
      expect(e.en, k).toBe(EN[k]);
      expect(['translated', 'reviewed'], k).toContain(e.status);
      expect([...e.fil.matchAll(/href="([^"]+)"/g)].map(m => m[1]), k).toEqual([...EN[k]!.matchAll(/href="([^"]+)"/g)].map(m => m[1]));
    }
  });
});
