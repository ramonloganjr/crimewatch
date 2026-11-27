/**
 * Monthly figures for the calendar of provisional PNP statements
 * (MonthlyCalendar.astro). Only printed numbers are used:
 * - a one-month total, as stated in a briefing or as the month a briefing
 *   compared with, goes in that month's cell;
 * - a total for a longer period is kept whole as a span, never split;
 * - two different figures for one month are both kept (a conflict).
 */
export interface Period {
  start: string | null;
  end: string | null;
  label: string;
}
export interface StatementRecord {
  type: string | null;
  period: Period;
  value: number;
  comparison: { period: Period; value: number | null };
  source: string;
}
export interface MonthEntry {
  value: number;
  source: string;
  role: 'stated' | 'comparison';
}
export interface Span {
  start: string;
  end: string;
  label: string;
  value: number;
  source: string;
}

const monthStart = (iso: string | null) => !!iso && iso.endsWith('-01');
const monthEnd = (iso: string | null) => {
  if (!iso) return false;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate() === d;
};
/** Whether a period is exactly one calendar month. */
export const isSingleMonth = (p: Pick<Period, 'start' | 'end'>) => monthStart(p.start) && monthEnd(p.end) && p.start!.slice(0, 7) === p.end!.slice(0, 7);

export function monthlyFigures(records: readonly StatementRecord[], years: readonly string[]) {
  const months = new Map<string, MonthEntry[]>();
  const add = (ym: string, e: MonthEntry) => {
    if (!years.includes(ym.slice(0, 4))) return;
    const list = months.get(ym) ?? [];
    if (!list.some(x => x.value === e.value && x.source === e.source)) list.push(e);
    months.set(ym, list);
  };
  const covers = (p: Period) => !!p.start && !!p.end && years.includes(p.start.slice(0, 4));
  const spans: Span[] = [];
  for (const r of records.filter(x => x.type === null)) {
    if (isSingleMonth(r.period)) add(r.period.start!.slice(0, 7), { value: r.value, source: r.source, role: 'stated' });
    else if (covers(r.period)) spans.push({ start: r.period.start!, end: r.period.end!, label: r.period.label, value: r.value, source: r.source });
    const c = r.comparison;
    if (c.value === null) continue;
    if (isSingleMonth(c.period)) add(c.period.start!.slice(0, 7), { value: c.value, source: r.source, role: 'comparison' });
    else if (covers(c.period)) spans.push({ start: c.period.start!, end: c.period.end!, label: c.period.label, value: c.value, source: r.source });
  }
  const uniqueSpans = spans
    .filter((s, i, a) => a.findIndex(x => x.start === s.start && x.end === s.end && x.value === s.value) === i)
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  return { months, spans: uniqueSpans };
}
