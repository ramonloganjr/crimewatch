/**
 * Data quality rules: their readable names and their messages, in either
 * language. Names live in the catalogue as `qa.<rule>`; every rule in
 * quality.json must have one (tests/published.test.ts).
 *
 * Messages are written in English by the data pipeline, which also records
 * the values in each message (`params`). In Filipino the message is rebuilt
 * from the catalogue template `qa.msg.<rule>` with those values, so both
 * languages state the same numbers. tests/published.test.ts renders every
 * published message from its English template and checks it matches the
 * pipeline's text exactly, so the two can never drift apart.
 */
import { hasKey, t, type Key, type Lang } from '../i18n/client';
import { formatDate, periodLabel } from './format';
import type { QaIssue } from './types';

export const QA_RULES = [
  'large-change',
  'rate-inconsistent',
  'source-disagreement',
  'ratio-mismatch',
  'part-exceeds-whole',
  'parts-do-not-add-up',
  'population-reaggregation',
  'zero-reclassified',
  'regional-sum',
  'nil-before-category',
  'recorded-before-category',
  'stated-change-mismatch',
  'conflicting-reports',
  'subperiods-do-not-add-up',
  'types-incomplete',
  'revised-count',
  'provisional-vs-official',
  'pdea-vs-official',
  'survey-share-mismatch',
  'survey-regional-sum',
  'survey-base-disagreement',
  'survey-subset-exceeds',
  'transcription-total',
  'statement-vs-table',
  'offense-total-mismatch',
  'cross-report-difference',
] as const;

/** A rule's name in `lang`; the rule id itself if it has none. */
export const qaRuleLabel = (rule: string, lang: Lang = 'en'): string =>
  (QA_RULES as readonly string[]).includes(rule) ? t(lang, `qa.${rule}` as Key) : rule;

/** English names, by rule id. */
export const QA_RULE_LABEL: Record<string, string> = Object.fromEntries(QA_RULES.map(r => [r, qaRuleLabel(r)]));

/** A crime type named in a PNP statement check (`qa.measure.<code>`), or the code itself. */
export const qaMeasureLabel = (code: string, lang: Lang = 'en'): string => {
  const k = `qa.measure.${code}`;
  return hasKey(k) ? t(lang, k) : code;
};

export interface QaMessageContext {
  /** A documented change in method, explained in the page language (server only). */
  breakNote?: (id: string) => string | undefined;
}

/**
 * The message rebuilt from its template in `lang`, or null when it cannot
 * be (no template, no recorded values, or a value that needs `ctx`).
 */
export function renderQaMessage(issue: QaIssue, lang: Lang, ctx: QaMessageContext = {}): string | null {
  const p = issue.params;
  const key = `qa.msg.${issue.rule}`;
  if (!p || !hasKey(key)) return null;
  const vars: Record<string, string | number> = { ...p };
  if ('label' in p) vars.period = periodLabel({ start: String(p.start) || null, end: String(p.end) || null, label: String(p.label) }, lang);
  if (p.break) {
    const note = ctx.breakNote?.(String(p.break));
    if (note === undefined) return null;
    vars.note = note;
  }
  if ('sums' in p) {
    const parts = String(p.sums).split('|');
    vars.sums = lang === 'en' ? parts.join(' or ') : new Intl.ListFormat(t(lang, 'locale.intl'), { type: 'disjunction' }).format(parts);
  }
  if ('measure' in p) vars.measure = qaMeasureLabel(String(p.measure), lang);
  for (const d of ['dateA', 'dateB']) if (lang !== 'en' && typeof p[d] === 'string' && p[d]) vars[d] = formatDate(String(p[d]), lang);
  let text = t(lang, key, vars);
  if (p.breakdown) text = `[${p.breakdown}] ${text}`;
  if (p.explain) {
    const e = `qa.explain.${p.explain}`;
    if (!hasKey(e)) return null;
    text += ` ${t(lang, e)}`;
  }
  return text;
}

/**
 * A quality message for display: the pipeline's own text in English, the
 * template rendering in Filipino, and the English text (marked `en`) when no
 * translation can be built.
 */
export function qaMessage(issue: QaIssue, lang: Lang, ctx: QaMessageContext = {}): { text: string; lang: Lang } {
  if (lang === 'en') return { text: issue.message, lang: 'en' };
  const text = renderQaMessage(issue, lang, ctx);
  return text === null ? { text: issue.message, lang: 'en' } : { text, lang };
}
