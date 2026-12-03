# Hugging Face dataset

CrimeWatch's published data is also packaged as a dataset for Hugging Face: every table in Parquet and CSV, a Frictionless Data Package descriptor, checksums and a full dataset card. This page explains how it is built, how it is checked and how a release is published.

```bash
npm run data:build   # the published data in public/data/v1
npm run data:hf      # the dataset in dist-hf/ (git-ignored)
```

`npm run data:hf` never uploads anything. Publishing is a separate step, below.

## What is built

```text
dist-hf/
  README.md           dataset card: YAML metadata (licence, tags, one config per table) and documentation
  LICENSE.md          terms for each part of the data
  CITATION.cff        citation metadata
  CHANGELOG.md        releases
  datapackage.json    Frictionless Data Package (v2): schemas, primary and foreign keys, checksums
  manifest.json       row counts, file checksums, build provenance and every check result
  SHA256SUMS          checksums for `sha256sum -c`
  data/<table>.parquet
  csv/<table>.csv
```

Seventeen tables: `observations` (every figure, long format) with its dimensions (`indicators`, `breakdowns`, `geographies`, `datasets`, `sources`, `crime_categories`, `codelists`), the interpretation records (`series_breaks`, `quality_issues`, `reconciliations`), `places` (population only) and the separate provisional tier (`provisional_*`).

## How it works

| File | Role |
|---|---|
| `scripts/hf/schema.ts` | One definition per table: columns, types, keys, descriptions. Also the dataset version and changelog. |
| `scripts/hf/build.ts` | Reads `public/data/v1` and the Filipino catalogues, builds the tables, runs the checks, writes and reads back Parquet and CSV. |
| `scripts/hf/card.ts` | The dataset card, licence, citation and changelog, generated from the tables. |
| `scripts/build-hf-dataset.ts` | The command: build, check, write to a staging folder, move into place only when every check passes. |
| `tests/hf-dataset.test.ts` | Unit tests and the same checks, in `npm test`. |

The schema in `schema.ts` drives the Parquet schema, the CSV header, `datapackage.json` and the card's data dictionary, so they cannot disagree.

Nothing changes a figure. Rows are reshaped, keyed and labelled; text is trimmed and put in Unicode NFC; values, statuses, flags and source symbols are copied exactly, and a parity check proves it against `observations.json`.

## Checks

The build stops, and writes nothing, unless all of these pass:

- **Schema**: every row has exactly its table's columns, with the right types, no nulls where a value is required, only known codes, no empty or padded text, and no text that a spreadsheet would run as a formula.
- **Keys**: primary keys are unique; every foreign key resolves (including observation breakdowns and provisional citations).
- **Parity**: one row per published observation, each identical to the published figure; quality-note and reconciliation counts match `quality.json`.
- **Statistical rules**: a value exists exactly when the status is `ok` or `zero`; `zero` is 0; no negative values; percentages at most 100 unless the indicator allows more; units match the indicator; the `derived` flag appears exactly on computed indicators; provisional percentages match their counts.
- **Traceability**: every observation's dataset is listed by its indicator; every `series-break` flag falls on a documented break; every reconciliation points to the published figure; every source dataset has a checksum.
- **Round trips**: each Parquet and CSV file is read back and compared with the rows written.
- **Attribution**: only the publisher, "CrimeWatch by BetterGov.PH", is credited; no builder's personal name appears in any file.

The results are listed in the card and in `manifest.json`.

Optional checks with standard tools (Python):

```bash
pip install frictionless datasets
cd dist-hf && frictionless validate datapackage.json
python -c "from datasets import load_dataset; print(load_dataset('dist-hf', 'observations'))"
```

## Versions

`DATASET_VERSION` and `CHANGELOG` in `scripts/hf/schema.ts` follow semantic versioning:

- **Major**: a column removed, renamed or retyped, or a key changed.
- **Minor**: a new table, column, indicator or year.
- **Patch**: corrected or revised figures, or documentation.

Each release is tagged on the Hub (`v1.0.0`), so users can pin `revision="v1.0.0"`.

## Publishing a release

Publishing makes the data public under the publisher's name. It needs the maintainer's own Hugging Face account; never commit a token or put it in a file in this repository.

1. Refresh and check the data: `npm run data:build` (or `npm run data:refresh`), then `npm test`.
2. Update `DATASET_VERSION` and add a `CHANGELOG` entry in `scripts/hf/schema.ts`.
3. Commit, so the manifest records a clean commit.
4. Build. The repository is `ramonloganjr/crimewatch` (`DEFAULT_REPO` in `scripts/build-hf-dataset.ts`); it appears in the card's examples, links and citation. To build for another, set `HF_REPO_ID=<owner>/<name>` or pass `--repo <owner>/<name>`.

   ```bash
   npm run data:hf
   ```

5. Sign in and publish (Hugging Face CLI, `pip install -U huggingface_hub`):

   ```bash
   hf auth login
   hf repos create ramonloganjr/crimewatch --repo-type dataset --exist-ok
   hf upload ramonloganjr/crimewatch dist-hf . --repo-type dataset --delete "*" --commit-message "Release v1.0.0"
   hf repos tag create ramonloganjr/crimewatch v1.0.0 --repo-type dataset -m "Release v1.0.0"
   ```

   `--delete "*"` removes files from an earlier release that this one no longer has.

6. Check the dataset page: the viewer shows every configuration, and the card renders.
