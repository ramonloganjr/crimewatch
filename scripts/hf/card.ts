/**
 * The dataset card (README.md) and its companions: LICENSE.md, CITATION.cff
 * and CHANGELOG.md. Counts, coverage, the data dictionary and the validation
 * results are generated from the tables, so the card cannot drift from the
 * data it describes.
 */
import { PUBLISHER, REPOSITORY_URL, SITE_NAME } from '../../src/lib/brand.ts';
import { ATTRIBUTION, DISCLAIMER, READING_NOTES, SITE_ORIGIN, API_URL, MCP_URL, DOCS_URL } from '../../api/_lib/meta.ts';
import { CHANGELOG, DATASET_NAME, DATASET_TITLE, LIST_DELIMITER, TABLES, type TableDef } from './schema.ts';
import type { Check, Tables } from './build.ts';

export interface FileEntry {
  path: string;
  bytes: number;
  sha256: string;
}

export interface CardContext {
  repoId: string;
  version: string;
  dataVersion: string;
  generatedAt: string;
  commit: string | null;
  /** Built from a working tree with uncommitted changes. */
  dirty: boolean | null;
  tables: Tables;
  checks: Check[];
  files: FileEntry[];
}

const HF_URL = (repoId: string) => `https://huggingface.co/datasets/${repoId}`;
const fmt = (n: number) => n.toLocaleString('en-US');
const cell = (v: unknown) =>
  String(v ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
const table = (head: string[], rows: unknown[][]) =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const date = (iso: string) => iso.slice(0, 10);
const year = (iso: string) => iso.slice(0, 4);
const size = (b: number) => (b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1024 ** 2).toFixed(2)} MB`);

/** The first sentence of a table's description. */
const summary = (d: TableDef) => d.description.split(/(?<=\.)\s/)[0]!.replace(/\.$/, '');

const TIER_LABEL = { official: 'Official statistics', reference: 'Reference', provisional: 'Provisional / independent' } as const;

function sizeCategory(n: number): string {
  if (n < 1_000) return 'n<1K';
  if (n < 10_000) return '1K<n<10K';
  if (n < 100_000) return '10K<n<100K';
  return '100K<n<1M';
}

function coverage(t: Tables) {
  const obs = t.observations!;
  const valued = obs.filter(o => o.has_value);
  const years = valued.map(o => o.year as number);
  const police = valued.filter(o => o.publisher_id === 'psa' && o.originator_id === 'pnp').map(o => o.year as number);
  const regions = new Set(obs.filter(o => o.geo_level === 'region').map(o => o.geo_code));
  return {
    first: Math.min(...years),
    last: Math.max(...years),
    policeFirst: Math.min(...police),
    policeLast: Math.max(...police),
    regions: regions.size,
    valued: valued.length,
  };
}

/** The YAML header Hugging Face reads: licence, languages, tags and one config per table. */
function frontMatter(ctx: CardContext): string {
  const n = ctx.tables.observations!.length;
  const configs = TABLES.map(
    (d, i) => `- config_name: ${d.name}${i === 0 ? '\n  default: true' : ''}\n  data_files:\n  - split: train\n    path: data/${d.name}.parquet`
  ).join('\n');
  return `---
pretty_name: "${DATASET_TITLE}"
license: other
license_name: crimewatch-open-data
license_link: LICENSE.md
language:
- en
- fil
size_categories:
- ${sizeCategory(n)}
task_categories:
- tabular-regression
- time-series-forecasting
- table-question-answering
tags:
- philippines
- crime
- public-safety
- criminal-justice
- official-statistics
- government-data
- open-data
- time-series
- panel-data
- psgc
- sdg-16
- tabular
configs:
${configs}
---`;
}

function dictionary(d: TableDef): string {
  const pk = new Set(d.primaryKey);
  const rows = d.fields.map(f => [
    `\`${f.name}\`${pk.has(f.name) ? ' 🔑' : ''}`,
    f.type === 'list' ? 'list<string>' : f.type === 'object' || f.type === 'array' ? `string (JSON ${f.type})` : f.type,
    f.required ? 'no' : 'yes',
    f.description + (f.enum && f.type !== 'list' && f.enum.length <= 8 ? ` Values: ${f.enum.map(e => `\`${e}\``).join(', ')}.` : ''),
  ]);
  const fks = (d.foreignKeys ?? []).map(k => `\`${k.fields.join(', ')}\` → \`${k.table}.${k.reference.join(', ')}\``);
  return [table(['Column', 'Type', 'Nullable', 'Description'], rows), fks.length ? `\nReferences: ${fks.join('; ')}.` : ''].join('\n');
}

function codelistTable(t: Tables, list: string): string {
  return table(
    ['Code', 'Label', 'Meaning'],
    t.codelists!.filter(c => c.codelist === list).map(c => [`\`${c.code}\``, c.label, c.definition])
  );
}

function indicatorTable(t: Tables): string {
  return table(
    ['Indicator', 'Name', 'Unit', 'Years', 'Regional', 'Rows'],
    t.indicators!.map(i => [
      `\`${i.indicator_id}\``,
      `${i.label}${i.is_derived ? ' (computed)' : ''}`,
      i.unit,
      i.first_year === null ? '—' : i.first_year === i.last_year ? i.first_year : `${i.first_year}–${i.last_year}`,
      i.has_regional_data ? 'yes' : 'national only',
      fmt(i.n_observations as number),
    ])
  );
}

function datasetTable(t: Tables): string {
  const src = new Map(t.sources!.map(s => [String(s.source_id), s]));
  const who = (id: unknown) => (src.get(String(id))?.acronym as string) ?? (src.get(String(id))?.name as string) ?? String(id);
  return table(
    ['Dataset', 'Source table', 'Published by', 'Compiled by', 'Periods', 'Rows', 'Retrieved'],
    t.datasets!.map(d => {
      const periods = d.periods as string[];
      return [
        `\`${d.dataset_id}\``,
        `[${cell(d.source_table ?? d.title)}](${d.web_url})`,
        who(d.publisher_id),
        who(d.originator_id),
        !periods.length ? '—' : periods.length === 1 ? periods[0] : `${periods[0]}–${periods[periods.length - 1]}`,
        fmt(d.n_observations as number),
        date(d.retrieved_at as string),
      ];
    })
  );
}

const yes = (c: Check) => (c.passed ? '✅ pass' : '❌ fail');

export function datasetCard(ctx: CardContext): string {
  const t = ctx.tables;
  const c = coverage(t);
  const repo = ctx.repoId;
  const n = t.observations!.length;
  const ingested = t.sources!.filter(s => s.status === 'ingested');
  const allPass = ctx.checks.every(x => x.passed);
  const checksByKind = new Map<string, Check[]>();
  for (const x of ctx.checks) {
    const kind = x.id.split(':')[0]!;
    checksByKind.set(kind, [...(checksByKind.get(kind) ?? []), x]);
  }
  const KIND_LABEL: Record<string, string> = {
    'tables-complete': 'Completeness',
    schema: 'Schema conformance',
    'primary-key': 'Primary keys',
    'foreign-key': 'Referential integrity',
    parity: 'Parity with the published data',
    rule: 'Statistical rules',
    trace: 'Traceability',
    roundtrip: 'File round trips',
    privacy: 'Attribution and privacy',
  };

  return `${frontMatter(ctx)}

# ${DATASET_TITLE}

Official crime, justice and public-safety statistics for the Philippines and its regions, in one clean, documented and machine-readable dataset. Every figure keeps the agency that published it, the table it came from, a link to check it, and the reason when there is no figure. Built and maintained by **${ATTRIBUTION}**, an independent, nonpartisan civic project; the data also powers [${SITE_NAME}](${SITE_ORIGIN}/).

[Website](${SITE_ORIGIN}/) · [Methodology](${SITE_ORIGIN}/methodology/) · [Data page](${SITE_ORIGIN}/data/) · [REST API and MCP server](${DOCS_URL}) · [Source code](${REPOSITORY_URL})

| | |
| --- | --- |
| **Version** | ${ctx.version} (CrimeWatch data version ${ctx.dataVersion}, generated ${date(ctx.generatedAt)}) |
| **Size** | ${fmt(n)} observations (${fmt(c.valued)} with a value) across ${t.indicators!.length} indicators; ${TABLES.length} tables in all |
| **Coverage** | The Philippines and ${c.regions} regions, ${c.first}–${c.last}; police statistics ${c.policeFirst}–${c.policeLast} |
| **Sources** | ${t.datasets!.length} source tables from ${ingested.length} organisations, led by the Philippine Statistics Authority (PSA) and the Philippine National Police (PNP) |
| **Formats** | Parquet (primary), CSV, and a Frictionless Data Package descriptor |
| **Languages** | English; Filipino labels where a translation is published |
| **Licence** | Mixed; see [Licensing](#licensing) and [LICENSE.md](LICENSE.md) |
| **Validation** | ${ctx.checks.filter(x => x.passed).length} of ${ctx.checks.length} automated checks pass${allPass ? '' : ' (see below)'} |

> **Read before use.**
${READING_NOTES.map(note => `> - ${note}`).join('\n')}

## Contents

- [Quick start](#quick-start)
- [Dataset structure](#dataset-structure)
- [Indicators](#indicators)
- [Sources and provenance](#sources-and-provenance)
- [How the dataset is made](#how-the-dataset-is-made)
- [Uses](#uses)
- [Limitations and biases](#limitations-and-biases)
- [Personal and sensitive information](#personal-and-sensitive-information)
- [Licensing](#licensing)
- [Citation](#citation)
- [Versions and updates](#versions-and-updates)
- [Files and checksums](#files-and-checksums)

## Quick start

Each table is a configuration. \`observations\` is the default.

\`\`\`python
from datasets import load_dataset

obs = load_dataset("${repo}", "observations", split="train")
indicators = load_dataset("${repo}", "indicators", split="train")
print(obs[0])
\`\`\`

Pin a release for reproducible work: \`load_dataset("${repo}", "observations", revision="v${ctx.version}")\`.

**pandas** (needs \`huggingface_hub\` for \`hf://\` paths):

\`\`\`python
import pandas as pd

obs = pd.read_parquet("hf://datasets/${repo}/data/observations.parquet")

# Regional index-crime rates for one year, keeping only real figures
rates = obs.query("indicator_id == 'poi_index_rate' and year == 2024 and has_value")
print(rates[["geo_name", "value", "unit", "flags", "source_table"]])
\`\`\`

**Polars**:

\`\`\`python
import polars as pl

obs = pl.read_parquet("hf://datasets/${repo}/data/observations.parquet")
national = obs.filter((pl.col("geo_code") == "PH") & pl.col("breakdown_id").is_null())
\`\`\`

**DuckDB** (SQL):

\`\`\`sql
SELECT o.geo_name, o.year, o.value, i.label, o.source_url
FROM 'hf://datasets/${repo}/data/observations.parquet' AS o
JOIN 'hf://datasets/${repo}/data/indicators.parquet' AS i USING (indicator_id)
WHERE o.indicator_id = 'murder_rate' AND o.has_value
ORDER BY o.geo_name, o.year;
\`\`\`

**R** (arrow):

\`\`\`r
library(arrow)
obs <- read_parquet("https://huggingface.co/datasets/${repo}/resolve/main/data/observations.parquet")
\`\`\`

CSV copies of every table are in \`csv/\`. Read \`geo_code\` as text: region codes have leading zeros.

## Dataset structure

The data is in long (tidy) format: one figure per row in \`observations\`, described by dimension tables. Columns are snake_case; keys are stable across releases.

\`\`\`text
indicators ──< observations >── geographies          (geo_code)
     │              │   └──────── datasets ──> sources  (dataset_id, publisher_id)
     └──< breakdowns┘   (indicator_id, breakdown_id) ──> crime_categories
series_breaks, quality_issues, reconciliations ──> observations / indicators / datasets
places ──> geographies                                (population only, no crime figures)
provisional_* ──> provisional_citations               (separate tier, never merged)
codelists: every coded value (status, flag, unit, …) with its meaning
\`\`\`

${table(
    ['Configuration', 'Rows', 'Tier', 'What it holds', 'Key'],
    TABLES.map(d => [`\`${d.name}\``, fmt(t[d.name]!.length), TIER_LABEL[d.tier], summary(d), d.primaryKey.map(k => `\`${k}\``).join(' + ')])
  )}

**Tiers.** *Official statistics* are figures published by government agencies, or computed by CrimeWatch from them (flag \`derived\`). *Reference* tables describe places, sources and codes. *Provisional / independent* tables hold 2025–2026 PNP press statements, PDEA year-end statements, Social Weather Stations survey estimates and Dahas Project counts: separately labelled context that is never merged with official statistics.

### Conventions

- **Missing is not zero.** \`value\` is null unless \`status\` is \`ok\` or \`zero\`, and \`has_value\` says which. \`zero\` means the source printed nil or zero. Other statuses give the reason a figure is absent; \`source_symbol\` keeps the symbol printed in the source cell.
- **Geography.** \`geo_code\` is \`PH\` for the country or the 10-digit [PSGC](https://psa.gov.ph/classification/psgc) code of a region, stored as text.
- **Periods.** Annual periods are \`YYYY\` (\`period\`, text) with the same year as an integer (\`year\`).
- **Text** is UTF-8 in Unicode NFC, trimmed. Empty text is stored as null.
- **Lists** (\`flags\`, \`dataset_ids\`, …) are Parquet lists of strings; in CSV they are joined with \`${LIST_DELIMITER}\`. Empty list, empty cell.
- **JSON columns** (\`symbols\`, \`params\`, \`alternatives\`) hold JSON text.
- **Dates** are ISO 8601 (\`YYYY-MM-DD\`); \`retrieved_at\` is a UTC timestamp.
- **CSV** files are UTF-8 without BOM, comma-separated with a header row, quoted with double quotes as in RFC 4180, with LF line endings; an empty cell is null.
- **Labels** in \`observations\` (\`indicator_label\`, \`geo_name\`, …) are copies from the dimension tables, for convenience. The dimension tables are authoritative.

### Status codes

${codelistTable(t, 'status')}

### Flags

${codelistTable(t, 'flag')}

### Units

${codelistTable(t, 'unit')}

### Data dictionary

Column types are Parquet logical types. 🔑 marks the primary key. \`datapackage.json\` holds the same schema as a [Frictionless Data Package](https://datapackage.org/) (v2), with primary and foreign keys, for validation with standard tools.

${TABLES.map((d, i) => `<details${i === 0 ? ' open' : ''}>\n<summary><b>${d.name}</b>: ${d.title} (${fmt(t[d.name]!.length)} rows)</summary>\n\n${d.description}\n\n${dictionary(d)}\n\n</details>`).join('\n\n')}

## Indicators

${indicatorTable(t)}

"Years" spans the years with a value; "Rows" also counts figures without one (status other than \`ok\` or \`zero\`). Indicators marked *computed* are derived by CrimeWatch from published figures (see \`indicators.formula\`), such as rates per 100,000 from police counts and PSA census population.

## Sources and provenance

Every observation names its \`dataset_id\`, and every dataset records where it was published, by whom, when it was retrieved and the SHA-256 checksum of the retrieved file. Use \`source_url\` to check any figure against the official table.

${datasetTable(t)}

Most police, jail, drug-enforcement and human-rights figures are published by the PSA in the *Philippine Statistical Yearbook* (Chapter 17) and the Philippine SDG indicators on [PSA OpenSTAT](https://openstat.psa.gov.ph/), compiled from the agencies named under "Compiled by": PNP, Bureau of Jail Management and Penology (BJMP), Philippine Drug Enforcement Agency (PDEA), Commission on Human Rights (CHR) and Department of Budget and Management (DBM). The international homicide series is from the World Bank's World Development Indicators, based on UNODC data. Cybercrime figures come from two official publications that offer no API: the PSA's 2024 National ICT Household Survey tables (spreadsheets), and the DOJ Office of Cybercrime's 2014-2015 and 2016-2017 reports (PDF), whose printed tables of complaints received and incidents recorded for 2013 to 2016 are transcribed by hand. The \`sources\` table lists ${t.sources!.length} organisations that publish crime and justice data on the Philippines, including those not ingested and why.

**Attribution.** Cite the agency that published a figure, not only this dataset. For example: *"Source: Philippine Statistics Authority, Philippine Statistical Yearbook Table 17.3 (PNP data), via ${ATTRIBUTION}."*

## How the dataset is made

1. **Ingest.** Source tables are downloaded through the PSA OpenSTAT PxWeb API and the World Bank API. Each raw file is stored with its URL, retrieval time and SHA-256 checksum. Nothing is fetched that is not listed in the registry. Files with no API (the PSA's survey spreadsheets and the DOJ Office of Cybercrime reports) are downloaded by hand and archived byte for byte; figures printed in the reports' tables are transcribed by hand, every table is checked against the total the report prints, and the transcriptions are published with page references.
2. **Transform.** Unit-tested transforms map the exact labels each table uses to indicators, breakdowns and PSGC regions, and source symbols to statuses. Values are not edited.
3. **Interpret, never alter.** Automated rules mark how cells are read: nil cells before a category existed become \`not_applicable\`; nil in every region while the national total is positive becomes \`not_disaggregated\`; documented changes in method are flagged \`series-break\`; unexplained large changes are flagged \`large-change\`. Every such decision is recorded in \`quality_issues\`.
4. **Reconcile.** When more than one table publishes the same figure, one is chosen and all are recorded in \`reconciliations\`, with whether they agree.
5. **Derive.** Rates per 100,000 are computed from police counts and PSA census population, interpolated geometrically to 1 July between censuses (flags \`derived\` and \`population-estimated\`).
6. **Export (this dataset).** The published files are reshaped into keyed tables, text is normalised (Unicode NFC, trimmed), each table is written as typed Parquet and CSV, and the checks below must all pass or nothing is written. Every Parquet and CSV file is read back and compared with the data written.

### Validation in this release

${table(
    ['Check', 'Result', 'Count'],
    [...checksByKind].map(([kind, list]) => [KIND_LABEL[kind] ?? kind, list.every(x => x.passed) ? '✅ pass' : '❌ fail', `${list.filter(x => x.passed).length}/${list.length}`])
  )}

<details>
<summary>All ${ctx.checks.length} checks</summary>

${table(
    ['Check', 'Result', 'What it verifies'],
    ctx.checks.map(x => [`\`${x.id}\``, yes(x), x.description])
  )}

</details>

The results are also in \`manifest.json\`.

## Uses

**Suited to**

- Statistical analysis of recorded crime, clearance and solution efficiency, violence against women and children, drug enforcement, jail congestion and the justice budget, nationally and by region; and of cybercrime complaints (2013–2016) and survey estimates of cybersecurity incidents (2024).
- Journalism, research and fact-checking that needs each figure traced to its official table.
- Machine learning on small public-sector panels: forecasting, panel regression, anomaly detection on reporting patterns, with the caveats below.
- AI applications: grounding answers in cited figures (retrieval-augmented generation), table question answering, tool use, and evaluating whether a model reports numbers, units, statuses and sources faithfully. The same data is available live through the [REST API](${API_URL}) and an [MCP server](${MCP_URL}) for AI assistants.

**Examples**

Compare regions over time without crossing a change in method:

\`\`\`python
import pandas as pd

base = "hf://datasets/${repo}/data/"
obs = pd.read_parquet(base + "observations.parquet")

s = obs[(obs["indicator_id"] == "all_incidents_rate") & obs["has_value"] & obs["breakdown_id"].isna()]
s = s.sort_values(["geo_code", "year"]).copy()
# A series break means the year is not comparable with the one before it.
# (Use obs["flags"], not obs.flags: pandas reserves DataFrame.flags.)
s["comparable_with_previous"] = ~s["flags"].apply(lambda f: "series-break" in f)
s["change_pct"] = s.groupby("geo_code")["value"].pct_change(fill_method=None) * 100
s.loc[~s["comparable_with_previous"], "change_pct"] = None
\`\`\`

Build a region-by-year panel for modelling, keeping the missing-data reasons:

\`\`\`python
panel = (
    obs[obs["geo_level"].eq("region") & obs["indicator_id"].isin(["poi_index_rate", "murder_rate"])]
    .pivot_table(index=["geo_code", "year"], columns="indicator_id", values="value", aggfunc="first")
)
reasons = obs.pivot_table(index=["geo_code", "year"], columns="indicator_id", values="status", aggfunc="first")
\`\`\`

Turn rows into citable statements for retrieval-augmented generation:

\`\`\`python
import pandas as pd

units = {"count": "", "percent": "%", "per100k": " per 100,000 people a year", "per100k-month": " per 100,000 people a month", "persons": " people"}

def statement(r):
    what = r.indicator_label + (f" ({r.breakdown_label})" if pd.notna(r.breakdown_label) else "")
    if not r.has_value:
        return f"{what}, {r.geo_name}, {r.period}: no figure ({r.status}). Source: {r.source_table}, {r.source_url}"
    return f"{what}, {r.geo_name}, {r.period}: {r.value:,.10g}{units[r.unit]}. Source: {r.source_table}, {r.source_url}"

docs = [statement(r) for r in obs.itertuples()]
\`\`\`

**Not suited to, and not to be used for**

- Ranking, labelling or describing any place or community as safe or dangerous. The figures describe recorded incidents in large areas, not the safety of any place or person.
- Predictive policing, risk scores, or any decision about individuals or neighbourhoods.
- Comparing counts across areas of different size (use rates), or values across a documented series break.
- Treating recorded crime as all crime: most incidents are never reported to police.
- Combining provisional statements, survey estimates or independent counts with official statistics.
- Province, city or municipal crime analysis: official crime figures stop at the region. \`places\` holds population only.

## Limitations and biases

- **Recorded crime is not crime.** Figures count incidents reported to and recorded by the police. Reporting depends on trust, access to police and protection desks, and the kind of crime; SWS surveys find far more victimization than police records show. Drug-enforcement figures largely reflect police activity.
- **Two kinds of cybercrime figure.** PSA survey estimates (share of people who experienced a cybersecurity incident, reported it, or are aware of cybersecurity, 2024) and complaints received by law enforcement (DOJ Office of Cybercrime, 2014–2016) measure different things and are never added or compared. The PSA tables publish no sampling errors and suppress figures based on fewer than 25 cases (\`not_available\`, source symbol \`*\`). The DOJ offense groups do not add up to the total complaints in the same report, and two reports give different 2014 figures for the PNP Anti-Cybercrime Group; \`quality_issues\` records both as published.
- **Definitions change.** From 2020 total crime includes Public Safety Indicators (mostly road crashes); some categories start with new laws (e.g. the Safe Spaces Act, 2019). These are documented in \`series_breaks\` and flagged; compare only within a consistent series.
- **Regional structure.** The Negros Island Region was re-established in 2024, but police statistics and the PSA's 2024 ICT household survey so far still report its provinces under Regions VI and VII (flag \`regional-structure-pre-2024\`). Some regional cells are not broken down by region at all (\`not_disaggregated\`).
- **Revisions.** Source tables carry "as of" dates in their notes, and later releases can revise earlier years. Provisional 2025–2026 statements differ from final figures (see \`provisional_cross_checks\`).
- **Denominators.** Rates use census counts or populations interpolated between censuses (\`population-estimated\`), not annual population registers.
- **Small numbers.** With ${c.regions} regions and a few years per series, panels are small and rates for small regions are volatile. Validate models out of time, expect structural breaks, and do not treat year-on-year noise as signal.
- **Gaps.** Coverage differs by indicator: some are national only, years vary, and \`quality_issues\` lists totals that do not add up across regions or types.
- **Published rates.** Some rates are published by the source rather than computed here; where they disagree with counts and population, \`quality_issues\` says so (rule \`rate-inconsistent\`) and the published value is kept.
- **Translations.** Filipino labels are complete translations checked against a glossary and awaiting review by a native speaker; English is authoritative.

## Personal and sensitive information

The dataset holds aggregate statistics only: no records of individual people, victims, suspects or incidents. Provisional citations name the public offices and officials to whom news reports attribute figures, as published. The subject matter (violence against women and children, killings, detention) is sensitive: report it with care, and never use it to stigmatise communities.

## Licensing

The dataset combines material under different terms; [LICENSE.md](LICENSE.md) has the full text.

- **Philippine government figures** (PSA, and agency data published by the PSA): under Section 176 of the Intellectual Property Code of the Philippines (Republic Act No. 8293), no copyright subsists in works of the Government of the Philippines, but prior approval of the government agency is required for exploitation of such works for profit. Cite the agency. Commercial users should check the agency's terms.
- **World Bank / UNODC homicide series** (\`wb-homicide\`): CC BY 4.0, as stated by the World Bank.
- **Figures computed by CrimeWatch** (flag \`derived\`), and the compilation, structure, documentation and metadata of this dataset: [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/), attributed to ${ATTRIBUTION}.
- **Provisional figures** are facts reported in the cited news reports and releases; the reports themselves remain their publishers' works and are linked, not reproduced.
- **Code** that builds the dataset: MIT, in the [source repository](${REPOSITORY_URL}).

This summary is not legal advice.

## Citation

> ${ATTRIBUTION}. *${DATASET_TITLE}* (version ${ctx.version}) [Data set]. Hugging Face. ${HF_URL(repo)}

\`\`\`bibtex
@misc{${DATASET_NAME}_${year(ctx.generatedAt)},
  title        = {${DATASET_TITLE}},
  author       = {{${ATTRIBUTION}}},
  year         = {${year(ctx.generatedAt)}},
  version      = {${ctx.version}},
  publisher    = {Hugging Face},
  howpublished = {\\url{${HF_URL(repo)}}},
  note         = {Data from the Philippine Statistics Authority, Philippine National Police and other agencies named in each record}
}
\`\`\`

Also cite the agency and table for the figures you use (see [Sources and provenance](#sources-and-provenance)). \`CITATION.cff\` has machine-readable citation metadata.

## Versions and updates

Releases follow [semantic versioning](https://semver.org/): a removed, renamed or retyped column or a changed key is a major version; new tables, columns, indicators or years are minor; corrected or revised figures and documentation are a patch. Each release is tagged in this repository (\`v${ctx.version}\`), so \`revision="v${ctx.version}"\` always returns the same data. The PSA publishes the Statistical Yearbook once a year; the dataset is rebuilt when sources are updated.

${CHANGELOG.map(r => `**${r.version}** (${r.date})\n\n${r.changes.map(x => `- ${x}`).join('\n')}`).join('\n\n')}

**Reproduce this release** from the [source repository](${REPOSITORY_URL})${ctx.commit ? ` at commit \`${ctx.commit.slice(0, 12)}\`${ctx.dirty ? ' (built with uncommitted changes)' : ''}` : ''}:

\`\`\`bash
npm ci
npm run data:build   # official tables to public/data/v1 (validated, checksummed)
npm run data:hf      # this dataset to dist-hf/
\`\`\`

## Files and checksums

${table(
    ['File', 'Size', 'SHA-256'],
    ctx.files.map(f => [`\`${f.path}\``, size(f.bytes), `\`${f.sha256}\``])
  )}

\`SHA256SUMS\` lists the same checksums for \`sha256sum -c\`; \`manifest.json\` adds row counts, build provenance and the validation results.

## Disclaimer and contact

${DISCLAIMER}

Report an error or suggest a source through the [corrections page](${SITE_ORIGIN}/about/#corrections) or the [issue tracker](${REPOSITORY_URL}/issues). ${SITE_NAME} is a project of [${PUBLISHER.name}](${PUBLISHER.url}).
`;
}

export function licenseText(ctx: CardContext): string {
  return `# Licence and terms of use

${DATASET_TITLE}, version ${ctx.version}
Published by ${ATTRIBUTION} (${SITE_ORIGIN}/)

This dataset combines material under different terms. Each part is listed below. If you use it, follow the terms of every part you use, and cite the agency that published each figure.

## 1. Compilation, structure, documentation and derived figures: CC BY 4.0

The selection, arrangement, schema, identifiers, documentation and metadata of this dataset, and every figure computed by CrimeWatch (observations with the flag \`derived\`, such as rates per 100,000 people), are licensed under the Creative Commons Attribution 4.0 International licence (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/legalcode

Attribution: "${ATTRIBUTION}", with a link to ${HF_URL(ctx.repoId)} or ${SITE_ORIGIN}/.

## 2. Philippine government figures

Figures published by the Philippine Statistics Authority (PSA), including data compiled by the Philippine National Police (PNP), Bureau of Jail Management and Penology (BJMP), Philippine Drug Enforcement Agency (PDEA), Commission on Human Rights (CHR) and Department of Budget and Management (DBM), are works of the Government of the Philippines.

Section 176 of the Intellectual Property Code of the Philippines (Republic Act No. 8293) provides that no copyright subsists in any work of the Government of the Philippines, and that prior approval of the government agency or office wherein the work is created is necessary for exploitation of such work for profit.

Cite the publishing agency and table for every figure you use (each observation names them in \`dataset_id\`, \`publisher_id\`, \`originator_id\`, \`source_table\` and \`source_url\`). If you intend to use these figures for profit, check with the agency concerned.

## 3. World Bank / UNODC

The international homicide series (dataset \`wb-homicide\`, World Development Indicators VC.IHR.PSRC.P5, based on UNODC data) is licensed by the World Bank under CC BY 4.0. Cite: World Bank, World Development Indicators; UNODC.

## 4. Provisional and independent figures

The \`provisional_*\` tables record numbers stated in news reports, press briefings, Social Weather Stations releases and Dahas Project reports, each with a citation and link. The numbers are facts reported by those sources; the reports themselves remain the works of their publishers and are linked, not reproduced. Cite the original report.

## 5. Boundaries

The regional boundary vintage referred to in \`geographies.in_boundary_map\` comes from NAMRIA and PSA administrative boundaries via OCHA COD-AB (CC BY-IGO). No boundary geometry is included in this dataset.

## 6. Code

The code that builds this dataset is released under the MIT licence: ${REPOSITORY_URL}

## No warranty

${DISCLAIMER}

This summary of terms is provided for convenience and is not legal advice.
`;
}

export function citationCff(ctx: CardContext): string {
  return `cff-version: 1.2.0
message: "If you use this dataset, please cite it as below, and cite the agency that published each figure you use."
type: dataset
title: "${DATASET_TITLE}"
version: "${ctx.version}"
date-released: "${date(ctx.generatedAt)}"
authors:
  - name: "${ATTRIBUTION}"
    website: "${SITE_ORIGIN}/"
url: "${HF_URL(ctx.repoId)}"
repository: "${HF_URL(ctx.repoId)}"
repository-code: "${REPOSITORY_URL}"
license-url: "${HF_URL(ctx.repoId)}/blob/main/LICENSE.md"
abstract: >-
  Official crime, justice and public-safety statistics for the Philippines and
  its regions, from the Philippine Statistics Authority, the Philippine
  National Police and other agencies, with provenance, status codes, series
  breaks and quality notes for every figure.
keywords:
  - Philippines
  - crime statistics
  - public safety
  - official statistics
  - open data
`;
}

export function changelogMd(): string {
  return `# Changelog\n\nVersions follow semantic versioning (see the dataset card).\n\n${CHANGELOG.map(r => `## ${r.version} (${r.date})\n\n${r.changes.map(x => `- ${x}`).join('\n')}`).join('\n\n')}\n`;
}
