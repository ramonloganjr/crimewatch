/**
 * DOJ Office of Cybercrime reports: tables transcribed by hand from the
 * reports' PDFs into data/transcribed/. A transcription is checked before
 * anything is published: every table's lines must add up to the total the
 * report prints (a mismatch stops the build), and every figure quoted in the
 * report's text must match its table (a mismatch is published as a warning).
 */
import type { Breakdown, Observation, QaIssue } from '../../src/lib/types.ts';
import { emptyResult, obs, type TransformResult } from './common.ts';

export interface TranscribedRow {
  b: string;
  /** The line's label exactly as printed. */
  printed: string;
  label: string;
  /** One value per period, in the order of `periods`. */
  values: number[];
  note?: string;
}

export interface TranscribedTable {
  id: string;
  title: string;
  page: string;
  form: string;
  indicator: string;
  /** Indicator for the table's printed total, when it is published on its own. */
  totalIndicator?: string;
  /** Breakdown for the table's printed total, when the table is one group of a larger breakdown. */
  parent?: { b: string; label: string };
  rows?: TranscribedRow[];
  /** Monthly values by period, when the table prints months; only the annual total is published. */
  months?: Record<string, number[]>;
  total: number[];
}

export interface Statement {
  page: string;
  quote: string;
  indicator: string;
  b?: string;
  /** The statement gives the sum of these breakdowns. */
  sumOf?: string[];
  period: string;
  value: number;
  /** Publish the figure as an observation of this dataset (it appears in no table of the report). */
  publish?: boolean;
}

export interface Transcription {
  dataset: string;
  periods: string[];
  tables: TranscribedTable[];
  statements: Statement[];
}

const val = (v: number) => (v === 0 ? { v: 0, s: 'zero' as const } : { v, s: 'ok' as const });

export function transformTranscription(t: Transcription): TransformResult & { issues: QaIssue[] } {
  const out = emptyResult();
  const issues: QaIssue[] = [];
  const order = new Map<string, number>();
  const nextOrder = (i: string) => {
    const n = (order.get(i) ?? 0) + 1;
    order.set(i, n);
    return n;
  };
  const push = (i: string, b: string | undefined, p: string, v: number) =>
    out.observations.push(obs({ i, ...(b ? { b } : {}), g: 'PH', p, d: t.dataset }, val(v)));

  for (const table of t.tables) {
    if (table.total.length !== t.periods.length) throw new Error(`${t.dataset} ${table.id}: ${table.total.length} totals for ${t.periods.length} periods.`);
    t.periods.forEach((p, k) => {
      const total = table.total[k]!;
      const parts = table.rows ? table.rows.map(r => r.values[k]!) : table.months?.[p];
      if (!parts) throw new Error(`${t.dataset} ${table.id}: no lines for ${p}.`);
      if (parts.some(v => !Number.isInteger(v) || v < 0)) throw new Error(`${t.dataset} ${table.id}: a ${p} value is not a whole number.`);
      const sum = parts.reduce((a, v) => a + v, 0);
      if (sum !== total)
        issues.push({
          rule: 'transcription-total',
          severity: 'error',
          dataset: t.dataset,
          indicator: table.indicator,
          period: p,
          message: `${table.title} (page ${table.page}): the lines add up to ${sum}, but the printed total is ${total}. Check the transcription.`,
        });
      if (table.rows) for (const r of table.rows) push(table.indicator, r.b, p, r.values[k]!);
      if (table.parent) push(table.indicator, table.parent.b, p, total);
      if (table.totalIndicator) push(table.totalIndicator, undefined, p, total);
      if (table.months) push(table.indicator, undefined, p, total);
    });
    if (table.parent)
      out.breakdowns.push({ id: table.parent.b, indicator: table.indicator, label: table.parent.label, category: 'cybercrime', order: nextOrder(table.indicator) });
    for (const r of table.rows ?? []) {
      if (r.values.length !== t.periods.length) throw new Error(`${t.dataset} ${table.id} ${r.b}: ${r.values.length} values for ${t.periods.length} periods.`);
      const bd: Breakdown = { id: r.b, indicator: table.indicator, label: r.label, order: nextOrder(table.indicator) };
      if (table.indicator === 'cyber_complaints_by_offense') bd.category = 'cybercrime';
      if (table.parent) bd.parent = table.parent.b;
      out.breakdowns.push(bd);
    }
  }

  const find = (i: string, b: string | undefined, p: string) => out.observations.find(o => o.i === i && (o.b ?? '') === (b ?? '') && o.p === p);
  for (const s of t.statements) {
    const inTables = s.sumOf
      ? s.sumOf.map(b => find(s.indicator, b, s.period)?.v).reduce<number | null | undefined>((a, v) => (a == null || v == null ? null : a + v), 0)
      : find(s.indicator, s.b, s.period)?.v;
    if (inTables == null) {
      if (!s.publish) throw new Error(`${t.dataset}: the statement on page ${s.page} matches no table figure; mark it "publish" or fix it.`);
      push(s.indicator, s.b, s.period, s.value);
      continue;
    }
    if (inTables !== s.value)
      issues.push({
        rule: 'statement-vs-table',
        severity: 'warning',
        dataset: t.dataset,
        indicator: s.indicator,
        period: s.period,
        message: `${s.period}: the report's text gives ${s.value.toLocaleString('en-PH')}, but its table gives ${inTables.toLocaleString('en-PH')} (page ${s.page}).`,
        params: { period: s.period, stated: s.value.toLocaleString('en-PH'), table: inTables.toLocaleString('en-PH'), page: s.page },
      });
  }
  return { ...out, issues };
}

const OFFENSE_GROUPS = ['core', 'computer-related', 'content-related', 'ict-enabled'];

/**
 * The offense tables and the total complaints come from the same report but
 * do not agree. Say so for every year, rather than pick one.
 */
export function checkComplaintTotals(observations: Observation[]): QaIssue[] {
  const issues: QaIssue[] = [];
  const get = (i: string, b: string | undefined, p: string) => observations.find(o => o.i === i && (o.b ?? '') === (b ?? '') && o.p === p && o.v !== null);
  const periods = [...new Set(observations.filter(o => o.i === 'cyber_complaints').map(o => o.p))].sort();
  for (const p of periods) {
    const total = get('cyber_complaints', undefined, p);
    const groups = OFFENSE_GROUPS.map(b => get('cyber_complaints_by_offense', b, p));
    const ncmec = get('cyber_complaints_by_offense', 'ncmec-reports', p);
    if (!total || groups.some(g => !g) || !ncmec) continue;
    const sum = groups.reduce((a, g) => a + g!.v!, 0) - ncmec.v!;
    if (sum === total.v) continue;
    issues.push({
      rule: 'offense-total-mismatch',
      severity: 'info',
      dataset: total.d,
      indicator: 'cyber_complaints_by_offense',
      period: p,
      message: `${p}: complaints by offense add up to ${sum.toLocaleString('en-PH')}, not counting NCMEC reports, while the same report gives ${total.v!.toLocaleString('en-PH')} complaints received in total. Both are shown as published.`,
      params: { period: p, sum: sum.toLocaleString('en-PH'), total: total.v!.toLocaleString('en-PH') },
    });
  }
  return issues;
}

/**
 * The 2014-2015 report gives PNP-ACG "incidents" for 2014; the 2016-2017
 * report gives PNP-ACG "complaints" for 2014. Different words, different
 * numbers: both are kept, and the difference is noted.
 */
export function checkPnpAcgFigures(observations: Observation[]): QaIssue[] {
  const issues: QaIssue[] = [];
  for (const inc of observations.filter(o => o.i === 'cyber_incidents_pnp_acg' && o.v !== null)) {
    const comp = observations.find(o => o.i === 'cyber_complaints_by_agency' && o.b === 'pnp-acg' && o.p === inc.p && o.v !== null);
    if (!comp || comp.v === inc.v) continue;
    issues.push({
      rule: 'cross-report-difference',
      severity: 'info',
      dataset: inc.d,
      indicator: inc.i,
      period: inc.p,
      message: `${inc.p}: the DOJ's 2014-2015 report gives ${inc.v!.toLocaleString('en-PH')} cybercrime incidents recorded by the PNP Anti-Cybercrime Group; its 2016-2017 report gives ${comp.v!.toLocaleString('en-PH')} complaints received by the group. They may count different things, so both are shown as published.`,
      params: { period: inc.p, incidents: inc.v!.toLocaleString('en-PH'), complaints: comp.v!.toLocaleString('en-PH') },
    });
  }
  return issues;
}
