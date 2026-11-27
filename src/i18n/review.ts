/**
 * Keeps the Filipino files in step with the English and renders the
 * native-speaker review checklist (REVIEW.md). Pure functions, used by the
 * `npm run i18n:sync` CLI (./sync.ts) and by tests/i18n.test.ts, which fails
 * when the committed files are out of date.
 */
import type { FilEntry, RegistryFil, ReviewStatus } from './core';

export interface FilFile {
  $comment?: string;
  strings: Record<string, FilEntry>;
}

/** What a note on an entry asks the reviewer to watch for. */
export const NOTE_MEANING: Record<string, string> = {
  statistical: 'Statistical term or explanation — check the Filipino keeps the exact statistical meaning (see the glossary).',
  legal: 'Legal term or definition — check it against the law it names; official titles stay in English.',
  sentence: 'Full sentence — check it reads naturally, not as a word-for-word rendering.',
  owner: 'Official wording supplied by the project owner.',
  stale: 'The English changed after this was translated: check the Filipino against the new English, then set its status again.',
};

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

/** One entry brought up to date with its current English. */
export function syncEntry(entry: FilEntry | undefined, english: string): FilEntry {
  if (!entry) return { en: english, fil: '', status: 'untranslated' };
  if (entry.en === english) return entry;
  // English changed: the old Filipino may no longer be right, so it is never
  // published again until someone re-checks it.
  const status: ReviewStatus = entry.fil.trim() ? 'draft' : 'untranslated';
  return { en: english, fil: entry.fil, status, ...(entry.fil.trim() ? { note: 'stale' } : entry.note ? { note: entry.note } : {}) };
}

/** fil.json with one entry per en.json key, in en.json order. */
export function syncStrings(en: Record<string, string>, fil: FilFile): FilFile {
  const strings: Record<string, FilEntry> = {};
  for (const [key, english] of Object.entries(en)) strings[key] = syncEntry(fil.strings[key], english);
  return { ...(fil.$comment ? { $comment: fil.$comment } : {}), strings };
}

/** A row of translatable registry text: entry id and its English fields. */
export interface TextRow {
  id: string;
  fields: Record<string, string>;
}

/**
 * Registry translations: keep only ids and fields that still exist, mark
 * stale ones, and (with `fillMissing`) add an "untranslated" entry for
 * every field that has none, so the checklist shows what is left.
 */
export function syncTable(table: RegistryFil, rows: TextRow[], fillMissing = false): RegistryFil {
  const out: RegistryFil = {};
  for (const r of rows) {
    const fil = table[r.id] ?? {};
    const kept: Record<string, FilEntry> = {};
    for (const [field, english] of Object.entries(r.fields)) {
      if (fil[field] || fillMissing) kept[field] = syncEntry(fil[field], english);
    }
    if (Object.keys(kept).length) out[r.id] = kept;
  }
  return out;
}

/** Problems that make a translation unusable, whatever its status. */
export function lintStrings(fil: FilFile): string[] {
  const problems: string[] = [];
  for (const [key, e] of Object.entries(fil.strings)) {
    if (e.fil.trim() && placeholders(e.fil) !== placeholders(e.en)) problems.push(`${key}: placeholders differ from the English (${placeholders(e.en) || 'none'})`);
    if (e.status !== 'untranslated' && !e.fil.trim()) problems.push(`${key}: status "${e.status}" but no Filipino text`);
    // Markup must survive translation: same tags, same link targets.
    const tags = (s: string) => [...s.matchAll(/<\/?[a-z][^>]*>/g)].map(m => m[0]).sort().join('');
    if (e.fil.trim() && tags(e.fil) !== tags(e.en)) problems.push(`${key}: markup differs from the English`);
  }
  return problems;
}

/** Flatten registry tables into lintable entries, e.g. "indicators.poi_total.label". */
export const flattenTable = (prefix: string, table: RegistryFil): Record<string, FilEntry> =>
  Object.fromEntries(Object.entries(table).flatMap(([id, f]) => Object.entries(f).map(([k, e]) => [`${prefix}.${id}.${k}`, e])));

// ——— REVIEW.md ———

export interface ReviewTable {
  title: string;
  file: string;
  rows: TextRow[];
  fil: RegistryFil;
}

export interface ReviewInput {
  strings: FilFile;
  tables: ReviewTable[];
  /** Page routes rendered in English under a "translation coming" notice. */
  untranslatedPages: string[];
}

const md = (s: string) => s.replace(/\\/g, '\\\\').replace(/</g, '&lt;').replace(/([*_[\]|`])/g, '\\$1').replace(/\n/g, ' ');

function tableLines({ title, file, rows, fil }: ReviewTable): string[] {
  const missing: string[] = [];
  const draft: string[] = [];
  const translated: string[] = [];
  let reviewed = 0;
  for (const r of rows) {
    for (const [field, english] of Object.entries(r.fields)) {
      const e = fil[r.id]?.[field];
      const line = (box: string) => `- [${box}] \`${r.id}.${field}\` — “${md(english)}”${e?.fil ? ` → **${md(e.fil)}**` : ''}${e?.note === 'stale' ? ' _(English changed — recheck)_' : ''}`;
      if (!e || e.status === 'untranslated') missing.push(line(' '));
      else if (e.status === 'draft') draft.push(line(' '));
      else if (e.status === 'translated') translated.push(line(' '));
      else reviewed++;
    }
  }
  const lines = [`### ${title} (\`${file}\`)`, ''];
  if (!missing.length && !draft.length && !translated.length) lines.push(`All ${reviewed} reviewed.`, '');
  if (draft.length) lines.push(`Not published — draft or English changed (${draft.length}):`, '', ...draft, '');
  if (missing.length) lines.push(`Not yet translated (${missing.length}):`, '', ...missing, '');
  if (translated.length) lines.push(`Published, awaiting native-speaker review (${translated.length}):`, '', ...translated, '');
  if (reviewed && (missing.length || draft.length || translated.length)) lines.push(`Reviewed: ${reviewed}.`, '');
  return lines;
}

export function renderReview(input: ReviewInput): string {
  const entries = Object.entries(input.strings.strings);
  const by = (s: ReviewStatus) => entries.filter(([, e]) => e.status === s);
  const drafts = by('draft');
  const untranslated = by('untranslated');
  const translated = by('translated');
  const reviewed = by('reviewed');
  const noteGroups = new Map<string, [string, FilEntry][]>();
  for (const pair of translated) {
    const g = pair[1].note && NOTE_MEANING[pair[1].note] ? pair[1].note : 'other';
    noteGroups.set(g, [...(noteGroups.get(g) ?? []), pair]);
  }
  const groupTitle: Record<string, string> = {
    statistical: 'Statistical terms and explanations — review first',
    legal: 'Legal terms and definitions — review first',
    sentence: 'Full sentences',
    owner: 'Supplied by the project owner',
    other: 'Interface text',
  };
  const line = ([k, e]: [string, FilEntry], box = ' ') =>
    `- [${box}] \`${k}\` — “${md(e.en)}”${e.fil ? ` → **${md(e.fil)}**` : ''}${e.note === 'stale' ? ' _(English changed — recheck)_' : ''}`;

  return [
    '# Filipino translation — review checklist',
    '',
    '<!-- Generated by `npm run i18n:sync` from src/i18n/*.json. Do not edit by hand: edit the JSON, then re-run the script. -->',
    '',
    'CrimeWatch serves English and Filipino as equals. Every user-facing string, indicator definition, crime category and data label has a Filipino translation, written for meaning rather than word for word and checked against the glossary below. Translations are published with status `translated`; a native speaker then confirms each one and sets it to `reviewed`.',
    '',
    'A translation is shown only while it still matches its English: if the English changes, `npm run i18n:sync` moves it to `draft` and the English is shown until someone updates the Filipino.',
    '',
    '## Statuses',
    '',
    '| Status | Shown on /fil/? | Meaning |',
    '| --- | --- | --- |',
    '| `reviewed` | Yes | Confirmed by a native speaker. |',
    '| `translated` | Yes | Complete translation, checked against the glossary; awaiting native-speaker review. |',
    '| `draft` | No (English shown) | Unfinished, or the English changed since it was translated. |',
    '| `untranslated` | No (English shown) | No Filipino yet. |',
    '',
    '## How to review',
    '',
    '1. Open the page in context under `/fil/` (`npm run dev`, then use the language toggle).',
    '2. In `src/i18n/fil.json` (interface), `indicators.fil.json`, `taxonomy.fil.json` or `data.fil.json` (data labels), check each entry’s `fil` against its `en`. Correct it if needed, then set `"status": "reviewed"`.',
    '3. Run `npm run i18n:sync` to update this checklist and the client catalogue, then `npm test`.',
    '4. Preview unfinished drafts with `PUBLIC_I18N_SHOW_DRAFTS=true npm run dev`; a banner marks that build, which must never be deployed.',
    '',
    'Placeholders such as `{year}` must stay exactly as they are. Strings with markup (`<a href="{sources}">…</a>`, `<strong>`) keep the same tags; translate only the text. The sync script rejects a translation that loses a placeholder or a tag.',
    '',
    '## Glossary',
    '',
    'Terms the translation keeps consistent. PNP and legal category names stay in English where Filipino has no exact equivalent, so figures can be matched to their sources.',
    '',
    '| English | Filipino |',
    '| --- | --- |',
    '| recorded crime / incidents | naitalang krimen / insidente |',
    '| reported | iniulat |',
    '| rate per 100,000 people | antas bawat 100,000 katao |',
    '| index crimes, non-index crimes, focus crimes | index crimes, non-index crimes, focus crimes (PNP categories, kept) |',
    '| murder, homicide | murder, homicide (distinct crimes under the Revised Penal Code, kept) |',
    '| physical injuries, rape, robbery, theft | pisikal na pinsala (physical injuries), panggagahasa (rape), robbery (pagnanakaw nang may dahas o pananakot), pagnanakaw (theft) |',
    '| carnapping, cattle rustling | carnapping, pagnanakaw ng baka (cattle rustling) |',
    '| clearance / solution efficiency; cleared / solved | crime clearance / solution efficiency; na-clear / nalutas |',
    '| reckless imprudence, quasi-offense | reckless imprudence (kapabayaan), quasi-offense |',
    '| provisional | pansamantala |',
    '| official table | opisyal na talahanayan |',
    '| survey, sampling error | sarbey, sampling error |',
    '| not available / not applicable / not yet released | hindi makukuha / hindi angkop / hindi pa inilalabas |',
    '| not published by region | hindi inilathala ayon sa rehiyon |',
    '| region, province, city, municipality | rehiyon, lalawigan, lungsod, bayan |',
    '| source | pinagmulan |',
    '| jail congestion | pagsisikip ng piitan |',
    '| appropriation | laang-gugulin |',
    '| Revised Penal Code; Republic Act No. | Revised Penal Code (Binagong Kodigo Penal); Republic Act No. (titles kept) |',
    '',
    '## Status',
    '',
    `- Interface strings: ${entries.length} — ${reviewed.length} reviewed, ${translated.length} translated awaiting review, ${drafts.length} drafts (not shown), ${untranslated.length} not yet translated.`,
    `- Long-form pages shown in English: ${input.untranslatedPages.length}.`,
    '',
    '## 1. Not shown in Filipino',
    '',
    ...(drafts.length || untranslated.length ? [...drafts, ...untranslated].map(p => line(p)) : ['None: every interface string has a published translation.']),
    '',
    '## 2. Published translations awaiting native-speaker review',
    '',
    ...['statistical', 'legal', 'owner', 'sentence', 'other'].flatMap(g => {
      const list = noteGroups.get(g);
      if (!list?.length) return [];
      return [`### ${groupTitle[g]} (${list.length})`, '', ...list.map(p => line(p)), ''];
    }),
    ...(translated.length ? [] : ['None.', '']),
    '## 3. Indicator, classification and data labels',
    '',
    ...input.tables.flatMap(tableLines),
    '## 4. Long-form pages shown in English',
    '',
    ...(input.untranslatedPages.length ? input.untranslatedPages.map(p => `- [ ] \`${p}\``) : ['None: every page is translated.']),
    '',
    '## 5. Kept in English by design',
    '',
    '- Official names and titles: agencies, laws, programmes, dataset and table titles, news headlines, region and place names.',
    '- Text quoted from a source: the notes PSA publishes with each table, and source symbols.',
    '- Messages in the data quality report, which are generated by the validation pipeline (the rule names are translated).',
    '- Downloads and the JSON API (column names, codes, labels), so files stay identical across languages.',
    '',
    `## 6. Reviewed (${reviewed.length})`,
    '',
    ...(reviewed.length ? reviewed.map(p => line(p, 'x')) : ['None yet.']),
    '',
  ].join('\n');
}
