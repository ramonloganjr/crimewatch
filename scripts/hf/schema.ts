/**
 * Table definitions for the CrimeWatch dataset on Hugging Face.
 *
 * One definition per table drives everything that describes it: the Parquet
 * schema, the CSV header, the Frictionless Table Schema in datapackage.json,
 * the validation and the data dictionary in the dataset card. Change a table
 * here and every output follows.
 *
 * Versioning (semantic): a removed, renamed or retyped column, or a changed
 * primary key, is a MAJOR change; a new table, column, indicator or year is
 * MINOR; corrected values, revised source figures and documentation are PATCH.
 */

export const DATASET_VERSION = '1.3.0';

/** Repository and package name, and the title. The platform's name never takes a "PH" suffix (src/lib/brand.ts). */
export const DATASET_NAME = 'crimewatch';
export const DATASET_TITLE = 'CrimeWatch: Philippine Public Safety Statistics';

/** Releases, newest first. Shown in CHANGELOG.md and the dataset card. */
export const CHANGELOG: { version: string; date: string; changes: string[] }[] = [
  {
    version: '1.3.0',
    date: '2026-12-08',
    changes: [
      'Corrections from a data audit (docs/QA-AUDIT-2026-12.md). observations: PSA NICTHS 2024 shares are published to the one decimal PSA prints (for example 1.9, not 1.95), so they no longer read 0.1 higher than PSA once rounded for display. Table 17.3 clearance efficiencies are published to the two decimals PSA shows, not the 12 stored in the source file.',
      'New flag revised: Table 17.4 marks Total Crime Incidents, Total Crimes Solved and the year 2020 as revised ("[r] - Revised"); the figures it covers now carry the flag.',
      'series_breaks: budget-basis-2024 (Table 17.34 gives actual obligations for 2020–2023 and General Appropriations Act amounts for 2024–2025).',
      'Flag regional-structure-pre-2024 now also marks Regions VI and VII in SDG 16.1.4 (feeling safe at night) for 2019–2022: the table gives the Negros Island Region separately from 2024, so the earlier figures for both regions include the Negros provinces.',
      'Every release is now checked for totals that differ from their published parts (rule parts-do-not-add-up) and for agreement between all outputs.',
      'provisional_pnp_statements: four January 2026 crime-type figures from GMA News (26 February 2026). January 2026 rape is flagged conflicting-reports (331 and 400 reported), and the July–September 2025 figure a later report compares with is flagged subperiods-do-not-add-up (10,296 against 10,268 for its months).',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-07',
    changes: [
      'Cybercrime: 11 new indicators. PSA 2024 National ICT Household Survey estimates (people who experienced a cybersecurity incident, reported it, or are aware of cybersecurity), national and by region, with national figures by type of incident and by population group.',
      'Cybercrime: complaints received by the PNP Anti-Cybercrime Group, NBI Cybercrime Division and DOJ Office of Cybercrime for 2014 to 2016, by agency and offense, and PNP-ACG incidents for 2013 and 2014, transcribed from the DOJ Office of Cybercrime reports.',
      'breakdowns: new dimension column (residence, sex, age or education) for survey estimates by population group.',
      'datasets: new kinds manual-xlsx and manual-pdf for files downloaded by hand, which have no api_url.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-07',
    changes: [
      'New table provisional_pdea_statements: PDEA year-end figures on anti-drug operations and arrests for 2025, with PDEA\'s 2024 statement for comparison.',
      'provisional_pnp_statements: more 2026 statements (January–12 March, August by crime type, September by crime type, September–November) and a new also_reported_by column listing other reports that give the same figures.',
      'provisional_cross_checks: new collection column; PDEA\'s 2024 statement compared with the official yearbook (Table 17.16).',
      'datasets: new source_next_update column, the next update each source has scheduled in its own metadata.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-03',
    changes: [
      'First release: 17 tables built from the CrimeWatch open data (data version 1).',
      'Official statistics in long format (observations) with indicator, breakdown, geography, source-dataset and code-list tables.',
      'Provisional 2025–2026 PNP statements, SWS survey results and Dahas Project counts as separate tables, never merged with official figures.',
      'Parquet and CSV for every table, a Frictionless Data Package (v2) descriptor, and SHA-256 checksums.',
    ],
  },
];

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'list' | 'date' | 'datetime' | 'object' | 'array';

export interface Field {
  name: string;
  type: FieldType;
  /** Never null. Lists are never null either; they may be empty. */
  required?: boolean;
  description: string;
  /** Allowed values. */
  enum?: readonly string[];
}

export interface ForeignKey {
  fields: string[];
  table: string;
  reference: string[];
}

export type Tier = 'official' | 'reference' | 'provisional';

export interface TableDef {
  name: string;
  title: string;
  description: string;
  tier: Tier;
  primaryKey: string[];
  foreignKeys?: ForeignKey[];
  fields: Field[];
}

export const STATUSES = ['ok', 'zero', 'not_applicable', 'not_available', 'not_yet_available', 'not_disaggregated'] as const;
export const VALUE_STATUSES = ['ok', 'zero'] as const;
export const FLAGS = ['preliminary', 'revised', 'series-break', 'large-change', 'derived', 'population-estimated', 'reclassified', 'regional-structure-pre-2024'] as const;
export const UNITS = ['count', 'percent', 'per100k', 'per100k-month', 'persons'] as const;
export const GEO_LEVELS = ['national', 'region'] as const;
export const BREAKDOWN_DIMENSIONS = ['residence', 'sex', 'age', 'education'] as const;
export const SEVERITIES = ['warning', 'info'] as const;
export const PLACE_TYPES = ['province', 'huc', 'city', 'municipality', 'special-geographic-area'] as const;
export const SOURCE_STATUSES = ['ingested', 'planned', 'reference', 'evaluated'] as const;
export const SWS_AREAS = ['national', 'ncr', 'balance_luzon', 'visayas', 'mindanao'] as const;
export const LIST_DELIMITER = '|';

const s = (name: string, description: string, extra: Partial<Field> = {}): Field => ({ name, type: 'string', required: true, description, ...extra });
const opt = (name: string, type: FieldType, description: string, extra: Partial<Field> = {}): Field => ({ name, type, required: false, description, ...extra });
const req = (name: string, type: FieldType, description: string, extra: Partial<Field> = {}): Field => ({ name, type, required: true, description, ...extra });
const fil = (name: string, of: string): Field =>
  opt(name, 'string', `Filipino ${of}, only where a translation is published on the site (status "translated" or "reviewed" and still matching the English). Null otherwise; use the English.`);

export const TABLES: TableDef[] = [
  {
    name: 'observations',
    title: 'Observations',
    tier: 'official',
    description:
      'Every published figure, one row per indicator, breakdown, geography and year (long format). Values come from the official tables listed in `datasets`, or are computed by CrimeWatch from them (flag `derived`). A missing figure keeps the reason the source gives (status) and is never zero.',
    primaryKey: ['observation_id'],
    foreignKeys: [
      { fields: ['indicator_id'], table: 'indicators', reference: ['indicator_id'] },
      { fields: ['geo_code'], table: 'geographies', reference: ['geo_code'] },
      { fields: ['dataset_id'], table: 'datasets', reference: ['dataset_id'] },
    ],
    fields: [
      s('observation_id', 'Stable identifier: `indicator_id:breakdown_id:geo_code:period` (breakdown empty when there is none). Unique.'),
      s('indicator_id', 'Indicator (see `indicators`).'),
      s('indicator_label', 'Indicator name in English (copied from `indicators` for convenience).'),
      opt('breakdown_id', 'string', 'Breakdown within the indicator, e.g. a crime type (see `breakdowns`, keyed with `indicator_id`). Null for the indicator total.'),
      opt('breakdown_label', 'string', 'Breakdown name in English. Null for the indicator total.'),
      s('geo_code', '`PH` for the whole country, otherwise the 10-digit PSGC code of a region (kept as text: it has leading zeros).'),
      s('geo_level', 'Geographic level.', { enum: GEO_LEVELS }),
      s('geo_name', 'Name of the country or region.'),
      s('period', 'Reporting period as published. Annual periods are `YYYY`.'),
      req('year', 'integer', 'Calendar year of the period.'),
      opt('value', 'number', 'The figure. Null unless status is `ok` or `zero`; 0 only when the source reports nil or zero.'),
      s('unit', 'Unit of the value (see code list `unit`).', { enum: UNITS }),
      s('status', 'Why there is or is not a value (see code list `status`).', { enum: STATUSES }),
      req('has_value', 'boolean', 'True when status is `ok` or `zero`, so value holds a number.'),
      req('flags', 'list', 'Notes on the figure (see code list `flag`). Empty when there are none. In CSV the codes are joined with `|`.', { enum: FLAGS }),
      opt('source_symbol', 'string', 'The symbol printed in the source cell when it was not a number (`-` nil, `..` not applicable, `...` not available).'),
      s('dataset_id', 'Source dataset the figure was read from or computed from (see `datasets`).'),
      s('publisher_id', 'Organisation that publishes the source table (see `sources`).'),
      opt('originator_id', 'string', 'Organisation that compiled the figures, which may be the publisher itself (see `sources`).'),
      s('source_table', 'Name of the source table, e.g. "Philippine Statistical Yearbook Table 17.1".'),
      s('source_url', 'Page of the source table, to check the figure.'),
    ],
  },
  {
    name: 'indicators',
    title: 'Indicators',
    tier: 'official',
    description: 'What each indicator measures, its unit, how it is computed when CrimeWatch derives it, its caveat and its coverage in this release.',
    primaryKey: ['indicator_id'],
    fields: [
      s('indicator_id', 'Identifier used across CrimeWatch, its API and this dataset.'),
      s('label', 'Name in English.'),
      s('short_label', 'Short name in English, for charts and tables.'),
      s('description', 'What is counted, in English.'),
      opt('caveat', 'string', 'How not to read the figures, in English.'),
      s('unit', 'Unit of every value of the indicator.', { enum: UNITS }),
      s('measure', 'Kind of measure, e.g. recorded-incidents, rate, clearance-efficiency, perception-survey.'),
      s('group', 'Topic group, e.g. peace-and-order, women-and-children, justice.'),
      req('is_derived', 'boolean', 'Computed by CrimeWatch from published figures (see formula). Its observations carry the flag `derived`.'),
      opt('formula', 'string', 'How a derived indicator is computed.'),
      req('mappable', 'boolean', 'Comparable across regions on a map (a rate or share, not a count).'),
      req('has_breakdowns', 'boolean', 'Published by breakdown (e.g. crime type) as well as in total.'),
      req('allow_above_100', 'boolean', 'A percentage that can legitimately exceed 100 (e.g. jail congestion).'),
      req('dataset_ids', 'list', 'Source datasets used (see `datasets`). In CSV joined with `|`.'),
      opt('first_year', 'integer', 'Earliest year with a value in this release.'),
      opt('last_year', 'integer', 'Latest year with a value in this release.'),
      req('has_regional_data', 'boolean', 'Has region-level observations as well as national ones.'),
      req('n_observations', 'integer', 'Rows in `observations` for the indicator.'),
      req('n_with_value', 'integer', 'Of those, rows with a value (status `ok` or `zero`).'),
      fil('label_fil', 'name'),
      fil('short_label_fil', 'short name'),
      fil('description_fil', 'description'),
      fil('caveat_fil', 'caveat'),
    ],
  },
  {
    name: 'breakdowns',
    title: 'Breakdowns',
    tier: 'official',
    description: 'The categories an indicator is published by, such as crime types, with their place in the crime classification. Identifiers are unique within an indicator.',
    primaryKey: ['indicator_id', 'breakdown_id'],
    foreignKeys: [
      { fields: ['indicator_id'], table: 'indicators', reference: ['indicator_id'] },
      { fields: ['category_id'], table: 'crime_categories', reference: ['category_id'] },
    ],
    fields: [
      s('indicator_id', 'Indicator the breakdown belongs to.'),
      s('breakdown_id', 'Breakdown identifier, unique within the indicator.'),
      s('label', 'Name in English, as published (lightly normalised).'),
      fil('label_fil', 'name'),
      opt('category_id', 'string', 'Crime category in the classification (see `crime_categories`), when the breakdown maps to one.'),
      opt('parent_id', 'string', 'Breakdown this one is part of, within the same indicator.'),
      opt('dimension', 'string', 'For survey estimates by population group: the dimension the group belongs to (residence, sex, age or education).', { enum: BREAKDOWN_DIMENSIONS }),
      req('sort_order', 'integer', 'Order used in the source and on the site.'),
    ],
  },
  {
    name: 'geographies',
    title: 'Geographies',
    tier: 'reference',
    description:
      'The country and its administrative regions, keyed by PSGC code, with the labels the source tables use for them. Police statistics are published for the country and its regions only.',
    primaryKey: ['geo_code'],
    fields: [
      s('geo_code', '`PH`, or the 10-digit PSGC region code (text, with leading zeros).'),
      s('geo_level', 'Geographic level.', { enum: GEO_LEVELS }),
      opt('psgc', 'string', 'Philippine Standard Geographic Code of the region. Null for the country.'),
      s('slug', 'Identifier used in CrimeWatch URLs.'),
      s('name', 'Official name of the country or region.'),
      s('short_name', 'Short name, e.g. NCR or Region VII.'),
      opt('island_group', 'string', 'Luzon, Visayas or Mindanao. Null for the country.'),
      opt('in_boundary_map', 'boolean', 'Present in the 2023 boundary vintage used by the regional map. Null for the country.'),
      req('source_labels', 'list', 'Labels the source tables use for this place; each maps to exactly one geography. In CSV joined with `|`.'),
      opt('note', 'string', 'Note, e.g. on the Negros Island Region re-established in 2024.'),
    ],
  },
  {
    name: 'places',
    title: 'Places (population only)',
    tier: 'reference',
    description:
      'Provinces, cities and municipalities with their census population. Official crime figures are not published at this level; this table is for context, population bases and linking, not crime statistics.',
    primaryKey: ['place_slug'],
    foreignKeys: [
      { fields: ['region_code'], table: 'geographies', reference: ['geo_code'] },
      { fields: ['parent_slug'], table: 'places', reference: ['place_slug'] },
    ],
    fields: [
      s('place_slug', 'Identifier used in CrimeWatch URLs.'),
      s('name', 'Official name of the province, city or municipality.'),
      s('place_type', 'Kind of place (see code list `place_type`).', { enum: PLACE_TYPES }),
      s('region_code', 'PSGC code of the region it is in.'),
      s('region_name', 'Name of the region it is in.'),
      opt('parent_slug', 'string', 'Province (or the Special Geographic Area) it is part of, as its `place_slug`. Null when the source lists none: provinces, highly urbanized cities, Pateros and Isabela City.'),
      opt('pop_2010', 'integer', 'Population, 2010 Census (PSA).'),
      opt('pop_2015', 'integer', 'Population, 2015 Census (PSA).'),
      opt('pop_2020', 'integer', 'Population, 2020 Census (PSA).'),
      opt('pop_2024', 'integer', 'Population, 2024 Census (PSA).'),
      opt('growth_2020_2024_pct', 'number', 'Average annual growth rate 2020–2024, percent, as published by the PSA.'),
    ],
  },
  {
    name: 'datasets',
    title: 'Source datasets',
    tier: 'reference',
    description:
      'Provenance of every source table: publisher, original compiler, where to find it, when it was retrieved, the SHA-256 of the retrieved file and the source’s own notes and symbols.',
    primaryKey: ['dataset_id'],
    foreignKeys: [
      { fields: ['publisher_id'], table: 'sources', reference: ['source_id'] },
      { fields: ['originator_id'], table: 'sources', reference: ['source_id'] },
    ],
    fields: [
      s('dataset_id', 'Identifier used in `observations`.'),
      s('title', 'Title as published.'),
      opt('source_table', 'string', 'Table name, e.g. "Philippine Statistical Yearbook Table 17.1".'),
      s('kind', 'How it is retrieved, e.g. pxweb (PSA OpenSTAT API), worldbank, file, manual-xlsx (spreadsheet downloaded by hand) or manual-pdf (figures transcribed by hand from a PDF).'),
      s('publisher_id', 'Organisation that publishes it (see `sources`).'),
      opt('originator_id', 'string', 'Organisation that compiled the figures, which may be the publisher itself (see `sources`).'),
      opt('origin_system', 'string', 'System the figures come from, e.g. the PNP Crime Information Reporting and Analysis System.'),
      opt('geography', 'string', 'Geographic detail as published.'),
      opt('frequency', 'string', 'Publication frequency.'),
      opt('units', 'string', 'Units as stated by the source.'),
      s('web_url', 'Page to view the source table.'),
      opt('api_url', 'string', 'Machine-readable endpoint the file was retrieved from.'),
      req('retrieved_at', 'datetime', 'When the file was retrieved (UTC).'),
      opt('source_last_updated', 'date', 'Last update date stated by the source.'),
      opt('source_next_update', 'date', 'Next update the source has scheduled, as stated in its own metadata. A plan, not a promise.'),
      s('sha256', 'SHA-256 of the retrieved file, to verify the input.'),
      opt('license', 'string', 'Licence stated by the publisher, where one is stated.'),
      req('periods', 'list', 'Periods covered. In CSV joined with `|`.'),
      req('n_observations', 'integer', 'Rows in `observations` read from or computed from this dataset.'),
      opt('source_line', 'string', 'Source line printed with the table.'),
      opt('notes', 'string', 'The source’s own notes, verbatim.'),
      opt('symbols', 'object', 'Symbols used by the source and their meaning (JSON object).'),
    ],
  },
  {
    name: 'sources',
    title: 'Sources directory',
    tier: 'reference',
    description: 'Organisations that publish crime, justice and public-safety data about the Philippines, what they offer, and whether CrimeWatch ingests them.',
    primaryKey: ['source_id'],
    foreignKeys: [{ fields: ['via_id'], table: 'sources', reference: ['source_id'] }],
    fields: [
      s('source_id', 'Identifier, used in datasets.publisher_id and originator_id.'),
      s('name', 'Name of the organisation.'),
      opt('acronym', 'string', 'Acronym of the organisation, e.g. PSA, PNP.'),
      s('type', 'Kind of organisation, e.g. national-government, international, civil-society.'),
      opt('url', 'string', 'Website of the organisation.'),
      opt('offers', 'string', 'What it publishes.'),
      opt('access', 'string', 'How its data can be obtained.'),
      s('status', 'Whether CrimeWatch uses it (see code list `source_status`).', { enum: SOURCE_STATUSES }),
      opt('via_id', 'string', 'Source through which its figures are obtained, e.g. PSA OpenSTAT.'),
      opt('reason', 'string', 'Why it is not ingested, where evaluated.'),
    ],
  },
  {
    name: 'series_breaks',
    title: 'Series breaks',
    tier: 'official',
    description:
      'Documented changes in what a series counts. Do not compare values across a break: the change reflects the method, not crime. One row per break and affected series.',
    primaryKey: ['break_id', 'series'],
    foreignKeys: [{ fields: ['indicator_id'], table: 'indicators', reference: ['indicator_id'] }],
    fields: [
      s('break_id', 'Identifier of the break.'),
      s('series', 'Series affected: `indicator_id` or `indicator_id:breakdown_id`.'),
      s('indicator_id', 'Indicator affected.'),
      opt('breakdown_id', 'string', 'Breakdown affected, when the break concerns one breakdown only.'),
      req('year', 'integer', 'First year under the new method.'),
      req('starts_in_year', 'boolean', 'The category itself starts this year; earlier nil cells are shown as not applicable.'),
      s('note', 'What changed, in English.'),
      fil('note_fil', 'note'),
      s('source', 'Where the change is documented.'),
      opt('reference', 'string', 'Link to the law or notice behind the change.'),
    ],
  },
  {
    name: 'quality_issues',
    title: 'Quality notes',
    tier: 'official',
    description:
      'Findings of the automated checks run on every build: large year-on-year changes, regional sums that differ from the national total, nil cells reclassified, and more. Warnings ask for care, not correction; figures are never altered to make them agree.',
    primaryKey: ['issue_id'],
    fields: [
      s('issue_id', 'Sequential identifier within this release.'),
      s('rule', 'Check that raised it, e.g. large-change, regional-sum, zero-reclassified.'),
      s('severity', 'warning (read with care) or info (how a value was interpreted).', { enum: SEVERITIES }),
      s('dataset_id', 'Dataset checked: a source dataset (see `datasets`) or a provisional collection (pnp-statements, pdea-statements, sws-victimization, dahas).'),
      opt('indicator_id', 'string', 'Indicator concerned, where there is one.'),
      opt('geo_code', 'string', 'Geography concerned, where there is one.'),
      opt('period', 'string', 'Period concerned, where there is one.'),
      s('message', 'The finding, in English.'),
      opt('params', 'object', 'Details of the finding (JSON object).'),
    ],
  },
  {
    name: 'reconciliations',
    title: 'Reconciliations',
    tier: 'official',
    description:
      'Figures published in more than one source table, which table was used, and whether the tables agree. Every disagreement is listed rather than averaged away.',
    primaryKey: ['reconciliation_id'],
    foreignKeys: [
      { fields: ['reconciliation_id'], table: 'observations', reference: ['observation_id'] },
      { fields: ['indicator_id'], table: 'indicators', reference: ['indicator_id'] },
      { fields: ['chosen_dataset_id'], table: 'datasets', reference: ['dataset_id'] },
    ],
    fields: [
      s('reconciliation_id', 'The `observation_id` of the published figure.'),
      s('indicator_id', 'Indicator of the figure (see indicators).'),
      opt('breakdown_id', 'string', 'Breakdown, or null for the total.'),
      s('geo_code', 'Geography of the figure (see geographies).'),
      s('period', 'Period of the figure, YYYY.'),
      s('chosen_dataset_id', 'Dataset whose figure is published in `observations`.'),
      opt('value', 'number', 'Figure published in observations, from the chosen dataset.'),
      req('agree', 'boolean', 'All tables give the same figure.'),
      req('alternatives', 'array', 'The other tables and their figures (JSON array of {dataset, value, status}).'),
    ],
  },
  {
    name: 'crime_categories',
    title: 'Crime classification',
    tier: 'reference',
    description:
      'The crime classification used across CrimeWatch, following the Revised Penal Code and special penal laws and mirroring how the PNP groups incidents (index, non-index, public safety).',
    primaryKey: ['category_id'],
    fields: [
      s('category_id', 'Identifier, used in breakdowns.category_id.'),
      s('label', 'Name in English.'),
      fil('label_fil', 'name'),
      s('group_id', 'Group of offenses, e.g. crimes-against-persons.'),
      s('group_label', 'Group name in English.'),
      fil('group_label_fil', 'group name'),
      opt('pnp_group', 'string', 'Where PNP statistics place the offense: index, non-index or public-safety.'),
      req('legal_basis', 'list', 'Laws and articles defining it. In CSV joined with `|`.'),
      req('heinous', 'boolean', 'Includes offenses listed as heinous crimes in Republic Act No. 7659 (not every incident in the category is one).'),
      req('indicator_ids', 'list', 'Indicators that carry this category. Empty when no official series has been ingested yet (missing data, not zero). In CSV joined with `|`.'),
      opt('note', 'string', 'Note, in English.'),
    ],
  },
  {
    name: 'codelists',
    title: 'Code lists',
    tier: 'reference',
    description: 'Every coded value used in the other tables, with its label and definition: statuses, flags, units, geographic levels, severities, place types and source statuses.',
    primaryKey: ['codelist', 'code'],
    fields: [
      s('codelist', 'Code list: status, flag, unit, geo_level, severity, place_type or source_status.'),
      s('code', 'The code as it appears in the data.'),
      s('label', 'Label in English.'),
      fil('label_fil', 'label'),
      s('definition', 'What it means, in English.'),
    ],
  },
  {
    name: 'provisional_pnp_statements',
    title: 'Provisional: PNP statements on focus crimes, 2025–2026',
    tier: 'provisional',
    description:
      'Provisional PNP figures on the eight focus crimes, as announced in press briefings and reported by news outlets. Not official statistics and never merged with them. Each row was read on the cited page; contradictions are flagged, not resolved.',
    primaryKey: ['record_id'],
    foreignKeys: [{ fields: ['citation_id'], table: 'provisional_citations', reference: ['citation_id'] }],
    fields: [
      s('record_id', 'Identifier of the statement.'),
      opt('crime_type', 'string', 'Focus crime, or null for all eight together.'),
      opt('period_start', 'date', 'First day of the period.'),
      opt('period_end', 'date', 'Last day of the period.'),
      s('period_label', 'Period as described in the report.'),
      req('value', 'integer', 'Incidents reported for the period.'),
      opt('comparison_period_start', 'date', 'First day of the period compared with, where stated.'),
      opt('comparison_period_end', 'date', 'Last day of the period compared with, where stated.'),
      opt('comparison_period_label', 'string', 'Period compared with, as described.'),
      opt('comparison_value', 'integer', 'Incidents in the period compared with.'),
      opt('stated_change_pct', 'number', 'Percentage change as stated in the report.'),
      opt('computed_change_pct', 'number', 'Percentage change computed from the two counts, to check the stated one.'),
      opt('clearance_pct', 'number', 'Crime clearance efficiency stated in the same report, percent.'),
      opt('solution_pct', 'number', 'Crime solution efficiency stated in the same report, percent.'),
      opt('regions_with_decrease', 'integer', 'Number of regions said to have a decrease.'),
      req('flags', 'list', 'Consistency problems: conflicting-reports, stated-change-mismatch, subperiods-do-not-add-up. In CSV joined with `|`.'),
      s('citation_id', 'News report the figures were read from (see `provisional_citations`).'),
      s('source_url', 'Link to that report (copied for convenience).'),
      req('also_reported_by', 'list', 'Other reports giving the same figures for the same period (citation ids, see `provisional_citations`). Recorded once, not as separate rows. In CSV joined with `|`.'),
    ],
  },
  {
    name: 'provisional_pdea_statements',
    title: 'Provisional: PDEA year-end statements on anti-drug operations and arrests',
    tier: 'provisional',
    description:
      'Anti-drug operations and persons arrested nationwide in a year, as stated by PDEA after the year ends and reported by news outlets. Provisional: the final figures for the same series are published later by PSA in Philippine Statistical Yearbook Table 17.16 (indicators drug_operations and drug_arrests in `observations`). Never merged with them.',
    primaryKey: ['record_id'],
    foreignKeys: [
      { fields: ['indicator_id'], table: 'indicators', reference: ['indicator_id'] },
      { fields: ['citation_id'], table: 'provisional_citations', reference: ['citation_id'] },
      { fields: ['comparison_citation_id'], table: 'provisional_citations', reference: ['citation_id'] },
    ],
    fields: [
      s('record_id', 'Identifier of the statement.'),
      s('indicator_id', 'Official indicator measuring the same thing (see `indicators`).'),
      opt('period_start', 'date', 'First day of the period.'),
      opt('period_end', 'date', 'Last day of the period.'),
      s('period_label', 'Period as described in the report.'),
      req('value', 'integer', 'Figure stated for the period.'),
      opt('comparison_period_start', 'date', 'First day of the period compared with.'),
      opt('comparison_period_end', 'date', 'Last day of the period compared with.'),
      opt('comparison_period_label', 'string', 'Period compared with, as described.'),
      opt('comparison_value', 'integer', 'Figure for the period compared with, as stated by PDEA.'),
      opt('stated_change_pct', 'number', 'Percentage change as stated in the report.'),
      opt('computed_change_pct', 'number', 'Percentage change computed from the two figures.'),
      req('flags', 'list', 'Consistency problems: conflicting-reports, stated-change-mismatch. In CSV joined with `|`.'),
      s('citation_id', 'News report the figure was read from (see `provisional_citations`).'),
      s('source_url', 'Link to that report (copied for convenience).'),
      opt('comparison_citation_id', 'string', 'Report the comparison figure was read from, when it is not the same report.'),
      opt('comparison_source_url', 'string', 'Link to that report (copied for convenience).'),
    ],
  },
  {
    name: 'provisional_sws_surveys',
    title: 'Survey: SWS crime victimization and public safety, 2023–2026',
    tier: 'provisional',
    description:
      'Social Weather Stations survey results: share of families victimized by crime in the past six months, and fear items. Survey estimates (±3 points nationally, ±6 by area) that include crimes never reported to police; never combined with police statistics.',
    primaryKey: ['measure_id', 'round_id', 'area'],
    foreignKeys: [{ fields: ['citation_id'], table: 'provisional_citations', reference: ['citation_id'] }],
    fields: [
      s('measure_id', 'Survey measure, e.g. any_common (families victimized by any common crime).'),
      s('measure_label', 'Measure name in English.'),
      s('unit', 'Unit as published, e.g. "percent of families".'),
      opt('definition', 'string', 'What the measure covers, where SWS defines it.'),
      s('round_id', 'Survey round, `YYYY-MM`.'),
      s('round_label', 'Round name, e.g. June 2025.'),
      opt('fieldwork', 'string', 'Fieldwork dates, `start/end`, where stated.'),
      s('area', 'Survey area: the country or one of four study areas.', { enum: SWS_AREAS }),
      s('area_label', 'Name of the survey area.'),
      req('value', 'number', 'Estimate, percent.'),
      req('margin_of_error_pts', 'number', 'Sampling margin of error, percentage points (95% confidence).'),
      s('citation_id', 'Release the figure was read from (see `provisional_citations`).'),
      s('source_url', 'Link to that release (copied for convenience).'),
    ],
  },
  {
    name: 'provisional_dahas_killings',
    title: 'Independent count: Dahas Project drug-related killings',
    tier: 'provisional',
    description:
      'Reported drug-related killings counted by the Dahas Project (UP Third World Studies Center) from news reports. An independent count, not an official statistic, and not comparable with police-recorded murder or homicide.',
    primaryKey: ['year'],
    foreignKeys: [{ fields: ['citation_id'], table: 'provisional_citations', reference: ['citation_id'] }],
    fields: [
      req('year', 'integer', 'Calendar year counted.'),
      req('killings', 'integer', 'Reported drug-related killings.'),
      opt('by_state_agents', 'integer', 'Of which by state agents, where reported.'),
      opt('by_unidentified', 'integer', 'Of which by unidentified perpetrators, where reported.'),
      opt('by_non_state', 'integer', 'Of which by non-state actors, where reported.'),
      opt('by_unknown', 'integer', 'Of which by unknown perpetrators, where reported.'),
      opt('revised_killings', 'integer', 'A later, revised figure from the project, where published.'),
      opt('revised_citation_id', 'string', 'Report with the revised figure.'),
      s('citation_id', 'Report the figure was read from (see `provisional_citations`).'),
      s('source_url', 'Link to that report (copied for convenience).'),
    ],
  },
  {
    name: 'provisional_cross_checks',
    title: 'Provisional against official',
    tier: 'provisional',
    description: 'Where a provisional PNP or PDEA figure and the later official figure cover the same period, both are shown with the difference, to show how much provisional figures move.',
    primaryKey: ['measure', 'period'],
    fields: [
      s('collection', 'Provisional table the figure comes from.', { enum: ['pnp-statements', 'pdea-statements'] }),
      s('measure', 'What is compared: total focus crimes, one focus crime, or a PDEA indicator (drug_operations, drug_arrests).'),
      s('period', 'Period compared, YYYY.'),
      req('provisional_value', 'integer', 'Provisional figure.'),
      s('provisional_citation_id', 'Report of the provisional figure.'),
      req('official_value', 'integer', 'Official figure.'),
      s('official_source', 'Official table used, and how the figure was assembled.'),
      req('difference_pct', 'number', 'Provisional minus official, as a percentage of official.'),
    ],
  },
  {
    name: 'provisional_citations',
    title: 'Citations for provisional figures',
    tier: 'provisional',
    description: 'The news reports and releases the provisional figures were read from, with the people or offices the figures are attributed to.',
    primaryKey: ['citation_id'],
    fields: [
      s('citation_id', 'Identifier, used in the provisional tables.'),
      s('collection', 'Which provisional table it supports.', { enum: ['pnp-statements', 'pdea-statements', 'sws-victimization', 'dahas'] }),
      s('outlet', 'Publisher of the report.'),
      s('headline', 'Headline or title.'),
      s('url', 'Link to the report or release.'),
      opt('published', 'date', 'Publication date.'),
      opt('retrieved', 'date', 'When CrimeWatch read it.'),
      opt('attributed_to', 'string', 'Office or official the figures are attributed to, as reported.'),
      opt('notes', 'string', 'What the report does and does not state.'),
    ],
  },
];

export const TABLE = Object.fromEntries(TABLES.map(t => [t.name, t])) as Record<string, TableDef>;
