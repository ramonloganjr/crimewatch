# Data audit, December 2026

An audit of every figure CrimeWatch publishes, from the archived source files to each output, carried out on 8 December 2026 on branch `qa/data-audit-2026-12` (cut from `72ac73b`).

**Standard.** Every figure must match its source exactly, in value, unit, period, place and status. Nothing is estimated, extrapolated or filled in. Where a source is inconsistent with itself, the figures stay as published and are flagged. Only our own errors are corrected. A source that could not be opened is listed as not verified.

**Result.** We found eight errors of our own:

- one in how source files are archived;
- two in the precision of PSA figures;
- two marks PSA makes that we did not carry;
- two missing checks, one of which hid four unrecorded figures;
- one missing flag.

All are fixed, each with a test. Nine new checks guard against the same errors: five stop the build, two fail the test suite, and two put a flag or warning next to the figures. Thirteen inconsistencies in the sources are published as given and flagged. Six items could not be verified, and one decision is left to the maintainers.

## Contents

1. [Commits](#1-commits)
2. [What was checked](#2-what-was-checked)
3. [Our errors, fixed](#3-our-errors-fixed)
4. [New validation checks](#4-new-validation-checks)
5. [Source inconsistencies, published as given and flagged](#5-source-inconsistencies-published-as-given-and-flagged)
6. [A finding withdrawn](#6-a-finding-withdrawn)
7. [Not verified](#7-not-verified)
8. [Open decision](#8-open-decision)
9. [What readers will see change](#9-what-readers-will-see-change)
10. [Test and build results](#10-test-and-build-results)

## 1. Commits

| Commit | Change |
| --- | --- |
| `8628ab4` | Keep archived source files byte for byte and check them on every build (F1) |
| `d443ff0` | Publish PSA NICTHS shares to the decimal PSA prints (F2) |
| `8891bca` | Check the earlier figures in PNP statements too, and add January 2026 types (F6) |
| `b1412f4` | Keep PSA table precision, revision marks and value notes (F3, F4, F5) |
| `1cae3ea` | Check that published totals equal their published parts (F7) |
| `10c2cac` | Test that every output carries the same figures |
| `3659c09` | Flag earlier Region VI and VII survey figures that include Negros (F8) |

The Hugging Face dataset version is raised to 1.3.0, with these changes in its changelog (`scripts/hf/schema.ts`). The new version is built and checked locally; it has not been uploaded.

## 2. What was checked

All re-derivations were made independently of the pipeline: the archived files were parsed with separate code and compared, figure by figure, with the published data.

| Check | Method | Coverage | Result |
| --- | --- | --- | --- |
| Archived files match their provenance | SHA-256 and size of each committed file against `data/raw/provenance` | 25 files | **17 did not match** (F1); all match now |
| PSA OpenSTAT figures | PX files re-parsed with a separate reader; every cell mapped to indicator, breakdown, region code and year, and compared with the published value and status | 5,157 figures from 16 tables | All match after F3; precision differed in Table 17.3 (F3) |
| PX metadata | `DECIMALS`, `SHOWDECIMALS`, `NOTE`, `VALUENOTE` and symbol notes read for every table | 16 tables | Precision (F3), revision marks (F4) and a basis change (F5) were not carried |
| Units and periods | Unit against each table's `UNITS` and contents; periods against `VALUES("Year")`, with `p` (preliminary) carried as a flag | All indicators | Match |
| Region codes | Source labels against PSGC codes in `data/registry/regions.json`, including former names and the Negros Island Region | 18 regions and PH | Match; one unmarked structure change (F8) |
| Status codes | Source symbols (`..`, `...`, `-`, `0`) against each table's symbol notes | All tables | Match; nil is never published as zero where a category did not exist |
| Duplicates | One figure per indicator, breakdown, place and year in each output | 6,067 figures | None |
| Totals against parts | Totals against the lines published with them (all incidents, peace and order, index and non-index, public safety, crime types, budget agencies, offense groups) | 6 PSA identities and 11 breakdown parents | All hold; now checked on every build (F7) |
| Regions against nation | Sum of regions against the national count | Every count indicator and year | Gaps are where the source says regions are incomplete (10 notes, unchanged) |
| Rates against counts and population | Each derived rate recomputed from the published count and the census mid-year population | 474 rates | Match to the published decimal |
| Published rates against counts | Source rates against counts and population | `amcr`, `index_rate_sdg` | 11 differ by more than 30%; flagged, unchanged (section 5) |
| Census population | 2010, 2015, 2020 and 2024 regional totals, and the Negros Island Region restatement | All regions | Match |
| World Bank homicide | Archived API response against the published series | All years | Match |
| PSA NICTHS 2024 | Workbook cells against published shares, with each cell's number format | 178 figures | **18 published with a decimal PSA does not print** (F2) |
| DOJ Office of Cybercrime reports | Transcriptions against the report tables and text; offense totals against their parts | 2014–2015 and 2016–2017 reports | Match; source inconsistencies flagged (section 5) |
| Year-on-year changes | Every stated change in PNP statements against its own counts | 38 statements | 1 differs; flagged, unchanged |
| Changes in method | Changes the large-change rule picks up, and every table's notes, against documented series breaks | All series | 1 unmarked basis change (F5) and 1 unmarked structure change (F8) |
| Provisional statements | Every PNP, PDEA, SWS and Dahas figure against the page it cites | 38 PNP records (14 pages), 2 PDEA, SWS rounds, 3 Dahas years | All match; 4 January 2026 crime types were missing (F6) |
| Provenance completeness | Each dataset has a source, URL, retrieval date, hash and size; each statement has outlet, date and URL | 25 archived sources, 4 curated files | Complete, apart from section 7 |
| Agreement across outputs | `observations.json` against `observations.csv`, the per-dataset JSON and CSV files, `dashboard.json`, `src/generated/site.json`, the REST API, the MCP server, and the Hugging Face CSV and Parquet | 6,067 figures, 8 outputs | All agree in value, status, flags, symbol and dataset |
| Data labels in both languages | Every flag, quality rule and series-break note has English and Filipino text | All keys | Complete |

## 3. Our errors, fixed

### F1. Archived source files were not kept byte for byte

**Evidence.** The repository converted line endings in `data/raw` (`core.autocrlf`, with no rule for the folder). 17 PSA PX files were committed with LF line endings, while PSA serves them with CRLF, so their SHA-256 no longer matched the hash recorded in `data/raw/provenance` when they were downloaded. Anyone checking an archived file against its provenance would have found it altered.

**Fix.** `.gitattributes` keeps `data/raw/**` byte for byte (`-text`) and the files were renormalised. All 25 committed files now hash to their provenance. The build checks every file's hash and size before reading it (`scripts/lib/raw-files.ts`; errors `raw-file-hash`, `raw-file-size`, `raw-file-provenance`).

**Test.** `tests/raw-files.test.ts`: every dataset matches its provenance, a CRLF-to-LF conversion is caught, and so is a missing size.

### F2. NICTHS shares carried a decimal PSA does not print, and read 0.1 high on the site

**Evidence.** The 2024 National ICT Household Survey workbook stores unrounded shares and prints them to one decimal (cell format `#,##0.0`). We published them to two decimals; the site then rounded these again for display. The national share of people who reported a cybersecurity incident is 1.9489… in the workbook and prints as **1.9**. We published 1.95, which the site displayed as **2.0**. SMS fraud printed as 57.1 was published as 57.09.

**Fix.** Each share is rounded, as a decimal string and half away from zero, to the decimals of its own cell's number format, read from the workbook's styles (`scripts/lib/xlsx.ts`, `scripts/lib/round.ts`). A share with no fixed number format stops the build. 18 displayed figures change, all by 0.1.

**Test.** `tests/cybercrime.test.ts`: every share equals its exact value rounded to its cell's decimals; number-format parsing; a General-format cell throws.

### F3. Table 17.3 published 12 decimals where PSA shows 2

**Evidence.** Table 17.3 (crime clearance efficiency by region) stores values to 12 decimals (`DECIMALS=12`) and shows them to 2 (`SHOWDECIMALS=2`). We published the stored digits, for example national 2018 clearance efficiency as 87.3176… instead of **87.32**.

**Fix.** The PX reader rounds to `SHOWDECIMALS` when it is lower than `DECIMALS` (`scripts/lib/px.ts`). The build checks that no figure has more decimals than its source shows (error `precision`; figures we compute, flagged `derived`, follow their own rounding).

**Test.** `tests/precision.test.ts`: rounding rules, Table 17.3 values, and the `precision` check.

### F4. Figures PSA marks as revised did not say so

**Evidence.** Table 17.4 marks Total Crime Incidents, Total Crimes Solved and the year 2020 as revised (`VALUENOTE`: "[r] - Revised"). The mark was dropped.

**Fix.** A new flag, `revised` ("Revised by the source"), in English, Filipino and the Hugging Face flag table. 216 figures carry it. The build fails if a table has a revision note and none of its figures carries the flag (error `revised-not-carried`). Value notes are now kept in each dataset's metadata (`valueNotes`).

**Test.** `tests/precision.test.ts`: the notes are read, and exactly the noted cells (216 figures) are flagged.

### F5. A change in budget basis was not marked

**Evidence.** Table 17.34 (criminal justice budget) gives actual obligations for 2020–2023 and General Appropriations Act amounts for 2024–2025 (note 1/ and the notes on each year, "Actual" and "GAA"). The change in basis was unmarked, so 2023 to 2024 read as real changes, and two of them (NAPOLCOM and NBI) raised large-change warnings.

**Fix.** Series break `budget-basis-2024` for `cjs_budget`, with its note in both languages. The large-change warnings it explains no longer appear.

**Test.** `tests/precision.test.ts` and the existing heatmap guard (`tests/heatmap.test.ts`).

### F6. PNP statements: the figures each statement compares with were not checked

**Evidence.** Each PNP statement gives a figure and the earlier figure it is compared with. Only the first was checked for valid values, valid periods, conflicts between reports and periods that should add up. Checking both found:

- the July–September 2025 total of 10,296 given in a later report against 10,268 for its months;
- four January 2026 crime-type figures in GMA News (26 February 2026) that we had not recorded: murder 284 (319 a year earlier), physical injury 299 (427), rape 400 (516) and motorcycle theft 149 (162). Each was checked against the article.

**Fix.** The comparison figure gets the same checks as the main one (`curated-value`, `curated-period`). A stated difference must equal the difference of the two counts (`curated-field`). Comparison figures join the conflicting-reports and subperiods-do-not-add-up checks. The four records were added. January 2026 rape is now flagged conflicting-reports (331 on 2 February and 400 on 26 February).

**Test.** `tests/curated.test.ts`: rules for comparison figures, a conflict found through a comparison figure, comparison sub-periods, and the four new records.

### F7. Totals were never checked against their parts

**Evidence.** Nothing checked that a total equals the lines published with it, so a wrong label mapping could publish a part that silently broke its total. Every identity holds in today's tables:

- all incidents = peace and order + public safety (2020–2024; before 2020 PSA gives no public safety line and all incidents equal peace and order);
- peace and order = index + non-index (all 42 places and years);
- index = its nine crime types;
- non-index = special laws + attempted and frustrated focus crimes + other non-index (one focus line to 2022, two from 2023);
- public safety = road accidents + other quasi-offences;
- the 11 breakdown parents that their lines divide completely (road accidents, other quasi-offences, budget sectors, offense groups).

"Of which" lines are not checked as parts: incestuous rape, for example, is part of rape cases, not a division of them.

**Fix.** `checkComponentSums` in `scripts/lib/validate.ts` runs on every build. A gap is published as the warning `parts-do-not-add-up`, because it could be a correction by the source as well as our error, with English and Filipino text.

**Test.** `tests/validate.test.ts`: the rules, including parts the source marks as missing, parts not published at all, and lines split in two. The published data has no gap, and raising one 2024 murder count by 1 breaks exactly the 2024 index total.

### F8. Survey figures for Regions VI and VII changed area without a mark

**Evidence.** PSA's SDG 16.1.4 table (families who feel safe walking alone at night) lists the Negros Island Region and gives it a figure for 2024 only (97.8, preliminary). Republic Act No. 12000 re-established the region in 2024. Its 2019, 2020 and 2022 figures for Regions VI and VII date from before then, when the Negros provinces were part of those regions. Read as one series, Region VI runs 88.9, 93.4, 96.3, then 98.6 for a smaller area.

**Fix.** The existing flag `regional-structure-pre-2024` ("Includes Negros provinces (pre-2024 regions)") now marks those 6 figures. The rule applies to any table that gives Regions VI and VII in a year without the Negros Island Region and gives that region in another year. The census, which is restated to the current regions for every year, is left alone. The flag's definition in the Hugging Face card was widened to match.

**Test.** `tests/validate.test.ts`: survey-style tables are flagged once; restated tables and tables without the region are not.

## 4. New validation checks

| Check | Where | Effect |
| --- | --- | --- |
| Archived file hash and size against provenance | `scripts/lib/raw-files.ts` | Build error |
| No more decimals than the source shows | `checkPrecision` in `scripts/lib/validate.ts` | Build error |
| Revision marks carried as the `revised` flag | `scripts/build-data.ts` | Build error |
| NICTHS shares need a fixed number format | `scripts/transforms/nicths.ts` | Build error |
| PNP comparison figures: values, periods, stated differences | `scripts/lib/curated.ts` | Build error |
| PNP comparison figures in conflict and sub-period checks | `scripts/lib/curated.ts` | Published warning |
| Totals equal their published parts | `checkComponentSums` in `scripts/lib/validate.ts` | Published warning; `tests/validate.test.ts` fails while any exists |
| VI and VII before a table adds the Negros Island Region | `markNegrosStructure` in `scripts/lib/validate.ts` | Flag on the figures |
| Every output carries the same figures | `tests/agreement.test.ts` | Test failure |

## 5. Source inconsistencies, published as given and flagged

| Source | What it says | How it is shown |
| --- | --- | --- |
| PNP, 6 April – 4 July 2026 | States a 20.6% drop; its own counts (7,883 against 9,506) give 17.07% | `stated-change-mismatch` |
| PNP, January 2026 total | 2,449 (GMA News, 2 February) and 2,581 (GMA News, 26 February) | `conflicting-reports` |
| PNP, January 2026 rape | 331 (2 February) and 400 (26 February) | `conflicting-reports` |
| PNP, January–February 2026 | 4,532, against 4,718 or 4,850 for its months, depending on which January figure is used | `subperiods-do-not-add-up` |
| PNP, July–September 2026 | 7,233, against 6,359 for its months | `subperiods-do-not-add-up` |
| PNP, July–September 2025 | 10,296 in a later report, against 10,268 for its months | `subperiods-do-not-add-up` |
| PNP, January–February 2025 | 6,081, against January 3,236 plus February 2,835 implied by another report (6,071). February is not printed, so this cannot be checked automatically. | Not flagged; noted here |
| PDEA, 2024 year-end | Prints 5,201 PNP operations; operations add up to 38,545 only with 35,201 | Kept as printed, explained in the record's notes |
| Dahas, 2024 | 364 killings (January 2025 report) and 367 (February 2026 report) | `revised-count`; both shown |
| PSA Table 17.1, note 2 | Says non-index crimes include reckless imprudence, which PSA has counted under public safety since 2020 | Kept with the dataset's notes; the 2020 series break already covers the change |
| PSA Table 17.12 | "..." (data not available) in some 2021 cells | Published as not available |
| PNP monthly crime rate and SDG index crime rate | 11 published rates differ by over 30% from the published counts and census population | `rate-inconsistent` |
| PSA SDG 16.1.1 | Uses a 2015-based population projection (note 1/), not the census population used for CrimeWatch's own rates | Shown as published; the methodology page explains that published rates use the source's own base |

## 6. A finding withdrawn

Index crime rates (SDG 16.1.s1) looked higher than the PSA index crime counts could explain. PSA's metadata for the indicator includes cattle rustling among index crimes, which Table 17.2 does not list, so the two are not expected to match. No change was made.

## 7. Not verified

| Item | Why |
| --- | --- |
| Download URLs of the DOJ Office of Cybercrime reports | cybercrime.doj.gov.ph blocks automated reading. The archived files match their recorded hashes, but the live URLs could not be re-opened. |
| Release date of the DOJ 2016–2017 report | Not printed in the report, and the site could not be read |
| `sourceLastUpdated` of the regional boundaries | The source does not state a date |
| PDEA's 2025 year-end figures in Manila Bulletin (7 January 2026) | The page could not be opened; already noted in the record, and the figures are taken from the other cited page |
| Whether SDG 16.1.4's 2024 figures for Regions VI and VII leave out the Negros provinces | Likely, since the table gives the Negros Island Region separately that year, but the table does not say. F8 marks only the earlier figures, which certainly include them. |
| PNP January–February 2025 | February 2025 is not printed separately (section 5) |

## 8. Open decision

**CHR cases, 2024 (Table 17.10, note a/).** PSA attaches "Excluding requests for Legal Aid Services and Other Protection Services" to 2024 only, so 2024 counts less than earlier years. This should be a series break, but the dashboard heatmap shows `hr_cases` for years that include 2024, and the heatmap guard (`tests/heatmap.test.ts`) does not allow a break inside the years a heatmap shows. Adding the break means limiting or splitting that heatmap, which is a product decision. Until then, the note is published in the dataset's notes and `valueNotes`.

## 9. What readers will see change

- **NICTHS 2024**: 18 shares now read 0.1 lower than before, matching PSA's tables (for example, people who reported an incident: 1.9%, previously shown as 2.0%).
- **Clearance efficiency by region**: three 2023 figures move by 0.1 because they are now rounded from PSA's two decimals: index crimes in Region VI (93.3 to 93.4) and Region XII (94.0 to 94.1), and non-index crimes in the Cordillera Administrative Region (97.6 to 97.7).
- **Flags**: 216 figures say "Revised by the source"; 6 Region VI and VII figures for feeling safe at night say they include the Negros provinces; the criminal justice budget shows a change in basis in 2024.
- **Provisional figures**: four January 2026 crime types, and the flags in section 5.

## 10. Test and build results

Run on the final code of the branch. `npm run i18n:sync` after the data build leaves the language files unchanged.

| Suite | Result |
| --- | --- |
| `npx vitest run` | 19 files, 297 tests passed |
| `npx astro check` | 0 errors, 0 warnings (4 hints) |
| `npm run data:build` | 0 errors; 118 warnings and 77 notes published; 50 figures reconciled, 0 disagreements |
| `npx astro build` | 3,522 pages built |
| `npm run audit:site` | 0 errors, 0 warnings |
| `npm run data:hf` | 91 checks passed |
| `npm run test:e2e` | 104 passed |
| `npm run test:a11y` | 237 passed |
