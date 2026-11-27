/**
 * Period and month labels are generated from dates in every language. In
 * English they must reproduce the labels recorded with the curated data, so
 * translating a page can never change which period a figure belongs to.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatMonth, listJoin, periodLabel } from '../src/lib/format.ts';

const root = resolve(import.meta.dirname, '..');
const curated = (f: string) => JSON.parse(readFileSync(resolve(root, 'data/curated', f), 'utf8'));
const pnp = curated('pnp-statements.json') as { records: { period: Period; comparison: { period: Period } }[] };
const sws = curated('sws-victimization.json') as { rounds: { id: string; label: string }[] };
type Period = { start: string | null; end: string | null; label: string };

describe('period labels', () => {
  it('reproduce every recorded PNP period label in English', () => {
    for (const r of pnp.records) for (const p of [r.period, r.comparison.period]) expect(periodLabel(p, 'en')).toBe(p.label);
  });

  it('reproduce every SWS round label in English', () => {
    for (const r of sws.rounds) expect(formatMonth(r.id, 'en')).toBe(r.label);
  });

  it('use Filipino month names and order', () => {
    expect(periodLabel({ start: '2026-01-01', end: '2026-02-28' }, 'fil')).toBe('Enero–Pebrero 2026');
    expect(periodLabel({ start: '2026-07-01', end: '2026-07-31' }, 'fil')).toBe('Hulyo 2026');
    expect(periodLabel({ start: '2026-04-06', end: '2026-07-04' }, 'fil')).toBe('Abril 6 – Hulyo 4, 2026');
    expect(periodLabel({ start: '2025-01-01', end: '2025-12-31' }, 'fil')).toBe('2025');
    expect(formatMonth('2023-12', 'fil')).toBe('Disyembre 2023');
  });

  it('keeps the recorded label when a period has no dates', () => {
    expect(periodLabel({ start: null, end: null, label: 'previous period' }, 'fil')).toBe('previous period');
  });

  it('joins lists with the language’s conjunction', () => {
    expect(listJoin(['10', '12'], 'en')).toBe('10 and 12');
  });
});
