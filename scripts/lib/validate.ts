/**
 * Quality assurance for published observations. Pure functions so every
 * rule is unit-tested. Errors stop the build; warnings and notes are
 * published in /data/v1/quality.json and shown next to affected figures.
 */
import type { Breakdown, Flag, Indicator, Observation, QaIssue } from '../../src/lib/types.ts';
import { decimalsOf } from './round.ts';

export const key = (o: Pick<Observation, 'i' | 'b' | 'g' | 'p'>) => `${o.i}|${o.b ?? ''}|${o.g}|${o.p}`;
const hasValue = (o: Observation) => o.s === 'ok' || o.s === 'zero';

export interface SeriesBreak {
  id: string;
  indicators: string[];
  year: number;
  note: string;
  source: string;
  /**
   * The category did not exist before `year` (a law not yet enacted, or a
   * line the source did not yet publish). Nil before then is shown as "not
   * applicable", not as zero, and any count recorded before then is flagged
   * for review.
   */
  startsInYear?: boolean;
  /** Primary reference for the start date, e.g. the law's text. */
  reference?: string;
}

const matchesSpec = (spec: string, o: Pick<Observation, 'i' | 'b'>) => {
  const [i, b] = spec.split(':');
  return i === o.i && (b === undefined || b === o.b);
};

/**
 * Nil before a category existed is not a count of zero: "0 cases under the
 * Safe Spaces Act" in 2016 would suggest the offence was recorded and none
 * occurred, when the law did not yet exist. Such cells become
 * not_applicable (flag "reclassified"). Counts the source does publish
 * before the start are kept as given and reported as warnings.
 */
export function applyCategoryStarts(observations: Observation[], breaks: SeriesBreak[]): QaIssue[] {
  const issues: QaIssue[] = [];
  for (const br of breaks.filter(b => b.startsInYear)) {
    const before = observations.filter(o => Number(o.p) < br.year && br.indicators.some(s => matchesSpec(s, o)));
    const byDataset = new Map<string, Observation[]>();
    for (const o of before) byDataset.set(`${o.d}|${o.i}|${o.b ?? ''}`, [...(byDataset.get(`${o.d}|${o.i}|${o.b ?? ''}`) ?? []), o]);
    for (const [k, group] of byDataset) {
      const [d, i, b] = k.split('|') as [string, string, string];
      const nil = group.filter(o => o.s === 'zero');
      for (const o of nil) {
        o.s = 'not_applicable';
        o.v = null;
        addFlag(o, 'reclassified');
      }
      if (nil.length) {
        issues.push({
          rule: 'nil-before-category',
          severity: 'info',
          dataset: d,
          indicator: i,
          message: `${b ? `[${b}] ` : ''}${nil.length} nil cell(s) before ${br.year} are shown as not applicable: ${br.note}`,
          params: { breakdown: b ?? '', count: nil.length, year: br.year, break: br.id },
        });
      }
      const counted = group.filter(o => o.s === 'ok' && (o.v ?? 0) > 0).sort((x, y) => x.p.localeCompare(y.p) || x.g.localeCompare(y.g));
      if (counted.length) {
        const national = counted.filter(o => o.g === 'PH');
        const shown = (national.length ? national : counted).map(o => `${o.p}${o.g === 'PH' ? '' : ` (${o.g})`}: ${o.v}`).join(', ');
        issues.push({
          rule: 'recorded-before-category',
          severity: 'warning',
          dataset: d,
          indicator: i,
          message: `${b ? `[${b}] ` : ''}The source records cases before ${br.year}, when this category began (${shown}). They are published as the source gives them; check the source before using them. ${br.note}`,
          params: { breakdown: b ?? '', year: br.year, shown, break: br.id },
        });
      }
    }
  }
  return issues;
}

export interface Reconciliation {
  key: string;
  chosen: string;
  value: number | null;
  alternatives: { dataset: string; value: number | null; status: string }[];
  agree: boolean;
}

function addFlag(o: Observation, f: Flag) {
  o.f = o.f ? (o.f.includes(f) ? o.f : [...o.f, f]) : [f];
}

/** Structural checks that must pass before anything is published. */
export function checkSchema(observations: Observation[], indicators: Map<string, Indicator>): QaIssue[] {
  const issues: QaIssue[] = [];
  const seen = new Map<string, string>();
  for (const o of observations) {
    const ctx = { dataset: o.d, indicator: o.i, geo: o.g, period: o.p };
    const ind = indicators.get(o.i);
    if (!ind) issues.push({ rule: 'unknown-indicator', severity: 'error', ...ctx, message: `Indicator "${o.i}" is not in the registry.` });
    if (!/^\d{4}$/.test(o.p)) issues.push({ rule: 'period-format', severity: 'error', ...ctx, message: `Period "${o.p}" is not a year.` });
    if (!(o.g === 'PH' || /^\d{10}$/.test(o.g)))
      issues.push({ rule: 'geo-format', severity: 'error', ...ctx, message: `Geography "${o.g}" is not PH or a PSGC code.` });
    if (hasValue(o) && (o.v === null || !Number.isFinite(o.v)))
      issues.push({ rule: 'value-missing', severity: 'error', ...ctx, message: 'Status says a value exists but none is present.' });
    if (!hasValue(o) && o.v !== null)
      issues.push({ rule: 'value-unexpected', severity: 'error', ...ctx, message: 'A value is present on a missing-data status.' });
    if (o.v !== null && o.v < 0) issues.push({ rule: 'negative', severity: 'error', ...ctx, message: `Negative value ${o.v}.` });
    if (ind?.unit === 'percent' && !ind.allowAbove100 && o.v !== null && o.v > 100)
      issues.push({ rule: 'percent-range', severity: 'error', ...ctx, message: `Percentage ${o.v} exceeds 100.` });
    const k = `${key(o)}|${o.d}`;
    if (seen.has(k)) issues.push({ rule: 'duplicate', severity: 'error', ...ctx, message: 'Duplicate observation within one dataset.' });
    seen.set(k, o.d);
  }
  return issues;
}

/**
 * When several tables publish the same figure, keep one canonical value
 * (the indicator's preferred dataset, falling back to any with a value) and
 * record whether the sources agree.
 */
export function reconcile(
  observations: Observation[],
  indicators: Map<string, Indicator>
): { kept: Observation[]; reconciliations: Reconciliation[]; issues: QaIssue[] } {
  const groups = new Map<string, Observation[]>();
  for (const o of observations) groups.set(key(o), [...(groups.get(key(o)) ?? []), o]);
  const kept: Observation[] = [];
  const reconciliations: Reconciliation[] = [];
  const issues: QaIssue[] = [];
  for (const [k, group] of groups) {
    if (group.length === 1) {
      kept.push(group[0]!);
      continue;
    }
    const pref = indicators.get(group[0]!.i)?.datasets ?? [];
    const rank = (o: Observation) => {
      const r = pref.indexOf(o.d);
      return (hasValue(o) ? 0 : 1000) + (r === -1 ? 100 : r);
    };
    const sorted = [...group].sort((a, b) => rank(a) - rank(b));
    const chosen = sorted[0]!;
    const others = sorted.slice(1);
    const agree = others.every(o => !hasValue(o) || !hasValue(chosen) || Math.abs((o.v ?? 0) - (chosen.v ?? 0)) < 0.5);
    reconciliations.push({
      key: k,
      chosen: chosen.d,
      value: chosen.v,
      alternatives: others.map(o => ({ dataset: o.d, value: o.v, status: o.s })),
      agree,
    });
    if (!agree)
      issues.push({
        rule: 'source-disagreement',
        severity: 'warning',
        dataset: chosen.d,
        indicator: chosen.i,
        geo: chosen.g,
        period: chosen.p,
        message: `Sources disagree: ${chosen.d} = ${chosen.v}; ${others.map(o => `${o.d} = ${o.v ?? o.s}`).join('; ')}. Published value is from ${chosen.d}.`,
      });
    kept.push(chosen);
  }
  return { kept, reconciliations, issues };
}

/**
 * A source can print "-" (nil) for every region in a year while its national
 * total is positive. That means "not broken down by region", not zero crime,
 * so those cells are reclassified and the change is logged.
 */
export function reclassifyUndisaggregated(
  observations: Observation[],
  indicators: Map<string, Indicator>
): QaIssue[] {
  const issues: QaIssue[] = [];
  const byIndPeriod = new Map<string, Observation[]>();
  for (const o of observations) {
    const k = `${o.i}|${o.b ?? ''}|${o.p}|${o.d}`;
    byIndPeriod.set(k, [...(byIndPeriod.get(k) ?? []), o]);
  }
  for (const [k, group] of byIndPeriod) {
    const national = group.find(o => o.g === 'PH');
    const regional = group.filter(o => o.g !== 'PH');
    if (!national || regional.length < 2) continue;
    // Small national counts can come entirely from national units that are not
    // assigned to a region, so counts are only reclassified when that cannot
    // explain it. Ratios and rates have no such units.
    const minimum = indicators.get(national.i)?.unit === 'count' ? 100 : Number.MIN_VALUE;
    if (!(national.s === 'ok' && (national.v ?? 0) >= minimum)) continue;
    if (!regional.every(o => o.s === 'zero')) continue;
    for (const o of regional) {
      o.s = 'not_disaggregated';
      o.v = null;
      addFlag(o, 'reclassified');
    }
    const [i, , p, d] = k.split('|');
    issues.push({
      rule: 'zero-reclassified',
      severity: 'info',
      dataset: d,
      indicator: i,
      period: p,
      message: `${k.split('|')[1] ? `[${k.split('|')[1]}] ` : ''}Every region shows nil while the national total is ${national.v}. Regional cells are treated as not broken down by region, not as zero.`,
      params: { breakdown: k.split('|')[1] ?? '', national: national.v! },
    });
  }
  return issues;
}

const NIR = '1800000000';
const NEGROS_PARENTS = ['0600000000', '0700000000'];

/**
 * Republic Act No. 12000 (2024) moved the Negros provinces from Regions VI
 * and VII into the Negros Island Region. A table that gives Regions VI and
 * VII in years with no figure for NIR, and NIR in other years, changed
 * structure: its VI and VII figures from before 2024 include the Negros
 * provinces and are flagged, so they are not read as the same areas as the
 * later ones. Tables restated to the new regions for every year (NIR given
 * each year) and tables that never give NIR are left as they are.
 * Returns the number of figures flagged.
 */
export function markNegrosStructure(observations: Observation[]): number {
  const nirYears = new Map<string, Set<string>>();
  const group = (o: Observation) => `${o.d}|${o.i}|${o.b ?? ''}`;
  for (const o of observations) if (o.g === NIR && hasValue(o)) nirYears.set(group(o), (nirYears.get(group(o)) ?? new Set()).add(o.p));
  let n = 0;
  for (const o of observations) {
    const years = nirYears.get(group(o));
    if (!years || !NEGROS_PARENTS.includes(o.g) || !hasValue(o) || years.has(o.p) || Number(o.p) >= 2024) continue;
    if (!o.f?.includes('regional-structure-pre-2024')) n++;
    addFlag(o, 'regional-structure-pre-2024');
  }
  return n;
}

export function applySeriesBreaks(observations: Observation[], breaks: SeriesBreak[]): void {
  for (const o of observations) {
    for (const br of breaks) {
      if (Number(o.p) !== br.year) continue;
      if (br.indicators.some(spec => matchesSpec(spec, o))) addFlag(o, 'series-break');
    }
  }
}

/** Flag large year-on-year changes that no documented series break explains. */
export function flagLargeChanges(observations: Observation[], indicators: Map<string, Indicator>): QaIssue[] {
  const issues: QaIssue[] = [];
  const idx = new Map(observations.map(o => [key(o), o]));
  for (const o of observations) {
    if (!hasValue(o)) continue;
    const ind = indicators.get(o.i);
    if (!ind || ind.measure === 'perception-survey' || ind.measure === 'survey-estimate' || ind.unit === 'persons') continue;
    const prev = idx.get(key({ ...o, p: String(Number(o.p) - 1) }));
    if (!prev || !hasValue(prev) || o.f?.includes('series-break')) continue;
    const a = prev.v!;
    const b = o.v!;
    let large = false;
    if (ind.unit === 'percent') large = Math.abs(b - a) > 15;
    else if (ind.unit === 'count') large = a > 0 && Math.abs(b - a) >= 100 && Math.abs(b - a) / a > 0.35;
    else large = a >= 1 && Math.abs(b - a) / a > 0.35;
    if (!large) continue;
    addFlag(o, 'large-change');
    issues.push({
      rule: 'large-change',
      severity: 'warning',
      dataset: o.d,
      indicator: o.i,
      geo: o.g,
      period: o.p,
      message: `${o.b ? `[${o.b}] ` : ''}Changed from ${a} to ${b} (${(((b - a) / (a || 1)) * 100).toFixed(1)}%) with no documented change in method. Shown as published; check the source before drawing conclusions.`,
      params: { breakdown: o.b ?? '', from: a, to: b, pct: (((b - a) / (a || 1)) * 100).toFixed(1) },
    });
  }
  return issues;
}

/**
 * No figure is published with more decimals than its source shows: a value
 * stored to 12 places but printed to 2 is published to 2, so the open data
 * never claims precision the source does not. Figures CrimeWatch computes
 * (flag `derived`) follow their own rounding and are not checked here.
 */
export function checkPrecision(observations: Observation[], places: number, dataset: string): QaIssue[] {
  const issues: QaIssue[] = [];
  for (const o of observations) {
    if (o.v === null || o.f?.includes('derived') || decimalsOf(o.v) <= places) continue;
    issues.push({
      rule: 'precision',
      severity: 'error',
      dataset,
      indicator: o.i,
      geo: o.g,
      period: o.p,
      message: `${o.b ? `[${o.b}] ` : ''}${o.v} has more decimals than the source publishes (${places}).`,
    });
  }
  return issues;
}

/**
 * A total the source publishes with its parts, as `indicator` or
 * `indicator:breakdown`. Each part lists alternatives, tried in order: the
 * source replaced a line with finer lines in some years (attempted and
 * frustrated focus crimes, one line to 2022 and two from 2023). An
 * alternative joins several lines with `+`.
 */
export interface SumIdentity {
  whole: string;
  parts: string[][];
}

const INDEX_TYPES = ['murder', 'homicide', 'physical-injury', 'rape', 'robbery', 'theft', 'carnapping-mv', 'carnapping-mc', 'special-complex'];

/** PSA Tables 17.1 to 17.4: crime totals and the lines they are made of. */
export const SUM_IDENTITIES: SumIdentity[] = [
  { whole: 'all_incidents', parts: [['poi_total'], ['psi_total']] },
  { whole: 'poi_total', parts: [['poi_index'], ['poi_nonindex']] },
  { whole: 'poi_cleared', parts: [['poi_index_cleared'], ['poi_nonindex_cleared']] },
  { whole: 'poi_index', parts: INDEX_TYPES.map(b => [`poi_by_type:${b}`]) },
  {
    whole: 'poi_nonindex',
    parts: [
      ['poi_by_type:special-laws'],
      ['poi_by_type:focus-attempted-frustrated', 'poi_by_type:focus-attempted+poi_by_type:focus-frustrated'],
      ['poi_by_type:other-nonindex'],
    ],
  },
  { whole: 'psi_total', parts: [['psi_by_type:rir-vehicular'], ['psi_by_type:quasi-other']] },
];

/**
 * Indicators whose child lines (breakdowns with a `parent`) divide their
 * parent line completely. Elsewhere a child can be an "of which" line, such
 * as incestuous rape within cases under the Anti-Rape Law, and is not checked.
 */
export const PARTITIONED_BREAKDOWNS = ['psi_by_type', 'cjs_budget', 'cyber_complaints_by_offense'];

/**
 * Totals must equal the sum of the parts published with them. A part the
 * source marks as not available or not applicable counts as nothing; a part
 * with no line at all for that place and year (regional tables that leave
 * out road accidents, say) means the total cannot be checked there. These
 * identities all hold in the published tables, so a gap points to a mapping
 * error on our side or a correction by the source: either needs a look
 * before the figures are used.
 */
export function checkComponentSums(
  observations: Observation[],
  breakdowns: Pick<Breakdown, 'id' | 'indicator' | 'parent'>[],
  identities: SumIdentity[] = SUM_IDENTITIES,
  partitioned: string[] = PARTITIONED_BREAKDOWNS
): QaIssue[] {
  const rules = [...identities];
  const children = new Map<string, string[]>();
  for (const b of breakdowns) {
    if (!b.parent || !partitioned.includes(b.indicator)) continue;
    const k = `${b.indicator}:${b.parent}`;
    children.set(k, [...(children.get(k) ?? []), `${b.indicator}:${b.id}`]);
  }
  for (const [whole, parts] of children) rules.push({ whole, parts: [[parts.join('+')]] });

  const idx = new Map(observations.map(o => [key(o), o]));
  const find = (spec: string, g: string, p: string) => {
    const [i, b] = spec.split(':');
    return idx.get(key({ i: i!, b, g, p }));
  };
  const places = new Map<string, Set<string>>();
  for (const o of observations) places.set(`${o.i}:${o.b ?? ''}`, (places.get(`${o.i}:${o.b ?? ''}`) ?? new Set()).add(`${o.g}|${o.p}`));

  const issues: QaIssue[] = [];
  for (const rule of rules) {
    const [wi, wb] = rule.whole.split(':');
    for (const gp of places.get(`${wi}:${wb ?? ''}`) ?? []) {
      const [g, p] = gp.split('|') as [string, string];
      const whole = find(rule.whole, g, p);
      if (!whole || !hasValue(whole)) continue;
      let sum = 0;
      let counted = 0;
      let checkable = true;
      let decimals = decimalsOf(whole.v!);
      for (const alternatives of rule.parts) {
        const lines = alternatives.map(a => a.split('+').map(s => find(s, g, p)));
        const chosen = lines.find(ls => ls.some(o => o && hasValue(o)));
        if (!chosen) {
          // Nothing published for this part: fine if the source marks it, not if it is absent.
          if (!lines.some(ls => ls.some(Boolean))) checkable = false;
          continue;
        }
        for (const o of chosen)
          if (o && hasValue(o)) {
            sum += o.v!;
            counted++;
            decimals = Math.max(decimals, decimalsOf(o.v!));
          }
      }
      if (!checkable || counted === 0) continue;
      if (Math.abs(sum - whole.v!) < 0.5 * 10 ** -decimals) continue;
      const fmt = (n: number) => n.toLocaleString('en-PH', { maximumFractionDigits: decimals });
      issues.push({
        rule: 'parts-do-not-add-up',
        severity: 'warning',
        dataset: whole.d,
        indicator: whole.i,
        geo: g,
        period: p,
        message: `${whole.b ? `[${whole.b}] ` : ''}Published as ${fmt(whole.v!)}, but the parts published with it add up to ${fmt(sum)}. Both are shown as published; check the source before using them.`,
        params: { breakdown: whole.b ?? '', value: fmt(whole.v!), sum: fmt(sum) },
      });
    }
  }
  return issues;
}

/** Cleared must not exceed recorded; published ratios must match their parts. */
export function checkLogic(observations: Observation[]): QaIssue[] {
  const issues: QaIssue[] = [];
  const idx = new Map(observations.map(o => [key(o), o]));
  const get = (i: string, g: string, p: string) => idx.get(`${i}||${g}|${p}`);
  const pairs: [string, string, string, number][] = [
    ['poi_cleared', 'poi_total', 'poi_cce', 0.06],
    ['poi_index_cleared', 'poi_index', 'poi_index_cce', 0.06],
    ['poi_nonindex_cleared', 'poi_nonindex', 'poi_nonindex_cce', 0.06],
    ['all_solved', 'all_incidents', 'all_cse', 0.6],
  ];
  for (const o of observations) {
    for (const [part, whole, ratio, tol] of pairs) {
      if (o.i !== part || !hasValue(o)) continue;
      const w = get(whole, o.g, o.p);
      if (!w || !hasValue(w) || o.d !== w.d) continue;
      const ctx = { dataset: o.d, indicator: part, geo: o.g, period: o.p };
      if (o.v! > w.v!) issues.push({ rule: 'part-exceeds-whole', severity: 'warning', ...ctx, message: `${part} (${o.v}) exceeds ${whole} (${w.v}).` });
      const r = get(ratio, o.g, o.p);
      if (r && hasValue(r) && w.v! > 0) {
        const computed = (o.v! / w.v!) * 100;
        if (Math.abs(computed - r.v!) > tol)
          issues.push({
            rule: 'ratio-mismatch',
            severity: 'warning',
            ...ctx,
            indicator: ratio,
            message: `Published ${ratio} is ${r.v}; recomputed from counts it is ${computed.toFixed(2)}.`,
          });
      }
    }
  }
  return issues;
}

/**
 * Rates published by the source should be consistent with the counts it
 * publishes. Compare each published monthly rate with the platform's own
 * annual rate ÷ 12 from the same counts; large gaps are flagged.
 */
export function checkPublishedRates(observations: Observation[], tolerance = 0.3): QaIssue[] {
  const issues: QaIssue[] = [];
  const idx = new Map(observations.map(o => [key(o), o]));
  const pairs: [string, string][] = [
    ['amcr', 'all_incidents_rate'],
    ['index_rate_sdg', 'poi_index_rate'],
  ];
  for (const [published, derived] of pairs) {
    for (const o of observations) {
      if (o.i !== published || !hasValue(o) || !o.v) continue;
      const d = idx.get(`${derived}||${o.g}|${o.p}`);
      if (!d || !hasValue(d)) continue;
      const monthly = d.v! / 12;
      const gap = Math.abs(o.v - monthly) / monthly;
      if (gap <= tolerance) continue;
      issues.push({
        rule: 'rate-inconsistent',
        severity: 'warning',
        dataset: o.d,
        indicator: published,
        geo: o.g,
        period: o.p,
        message: `Published rate is ${o.v}, but the published counts and PSA census population give about ${monthly.toFixed(1)} per 100,000 per month (${(gap * 100).toFixed(0)}% apart). Treat this published rate with caution.`,
        params: { value: o.v, computed: monthly.toFixed(1), gap: (gap * 100).toFixed(0) },
      });
    }
  }
  return issues;
}

/** Compare the sum of regions with the national figure for count indicators. */
export function checkRegionalSums(
  observations: Observation[],
  indicators: Map<string, Indicator>,
  regionCodes: string[],
  explanations: Record<string, string> = {}
): QaIssue[] {
  const issues: QaIssue[] = [];
  const groups = new Map<string, Observation[]>();
  for (const o of observations) {
    if (indicators.get(o.i)?.unit !== 'count' || o.b) continue;
    const k = `${o.i}|${o.p}|${o.d}`;
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  for (const [k, group] of groups) {
    const nat = group.find(o => o.g === 'PH');
    const regs = group.filter(o => regionCodes.includes(o.g) && hasValue(o));
    if (!nat || !hasValue(nat) || regs.length < 2) continue;
    const sum = regs.reduce((a, o) => a + o.v!, 0);
    const diff = nat.v! === 0 ? 0 : (sum - nat.v!) / nat.v!;
    if (Math.abs(diff) <= 0.005) continue;
    const [i, p, d] = k.split('|');
    issues.push({
      rule: 'regional-sum',
      severity: 'info',
      dataset: d,
      indicator: i,
      period: p,
      message: `Regions sum to ${sum.toLocaleString('en-PH')}, ${(diff * 100).toFixed(1)}% from the national total of ${nat.v!.toLocaleString('en-PH')}.${explanations[d!] ? ' ' + explanations[d!] : ''}`,
      params: { sum: sum.toLocaleString('en-PH'), diff: (diff * 100).toFixed(1), national: nat.v!.toLocaleString('en-PH'), explain: explanations[d!] ? d! : '' },
    });
  }
  return issues;
}

/** Share of mapped regions with a published value, per indicator and year. */
export function completeness(
  observations: Observation[],
  indicators: Indicator[],
  regionCodes: string[]
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const ind of indicators) {
    if (ind.breakdowns) continue;
    const obs = observations.filter(o => o.i === ind.id && !o.b && regionCodes.includes(o.g));
    const periods = [...new Set(obs.map(o => o.p))].sort();
    if (!periods.length) continue;
    out[ind.id] = {};
    for (const p of periods) {
      const n = obs.filter(o => o.p === p && hasValue(o)).length;
      out[ind.id]![p] = Math.round((n / regionCodes.length) * 100);
    }
  }
  return out;
}
