# CrimeWatch — Development Blueprint

**Status:** MVP implemented (beta) · **Last revised:** 27 November 2026
**Scope:** platform concept, architecture, data, statistics, design, privacy, delivery and operations for an open, nonpartisan Philippine public-safety statistics platform.

This blueprint describes the system as built in this repository and the path beyond the MVP. Where a section says *implemented*, the code exists and is tested; where it says *planned*, it is roadmap.

---

## Contents

1. [Platform concept and brand identity](#1-platform-concept-and-brand-identity)
2. [System architecture](#2-system-architecture)
3. [Information architecture and sitemap](#3-information-architecture-and-sitemap)
4. [UI/UX design strategy](#4-uiux-design-strategy)
5. [Data acquisition and ingestion pipeline](#5-data-acquisition-and-ingestion-pipeline)
6. [Standardized crime data schema](#6-standardized-crime-data-schema)
7. [Statistical analysis methodology](#7-statistical-analysis-methodology)
8. [Geospatial visualization architecture](#8-geospatial-visualization-architecture)
9. [Interactive dashboard specification](#9-interactive-dashboard-specification)
10. [Data source directory](#10-data-source-directory)
11. [Privacy and security framework](#11-privacy-and-security-framework)
12. [Technology stack](#12-technology-stack)
13. [MVP development roadmap](#13-mvp-development-roadmap)
14. [Testing and quality assurance strategy](#14-testing-and-quality-assurance-strategy)
15. [Deployment and long-term maintenance](#15-deployment-and-long-term-maintenance)
16. [Findings from the first data build](#16-findings-from-the-first-data-build)
17. [2025–2026 data and the curated tier](#17-20252026-data-and-the-curated-tier)
18. [System audit, November 2026](#18-system-audit-november-2026)
19. [Brand and localisation, November 2026](#19-brand-and-localisation-november-2026)
20. [Data visualisation, November 2026](#20-data-visualisation-november-2026)

---

## 1. Platform concept and brand identity

### Mission
Turn fragmented, official Philippine crime and public-safety statistics into verifiable public knowledge — every figure traced to the agency that published it, presented with the context needed to read it fairly.

### Who it serves
| Audience | Primary need | Where the platform meets it |
|---|---|---|
| Citizens | "What do the numbers say about my region?" | Home search, region and place pages, plain-language notices |
| Journalists | Citable figures with sources and caveats | Stat tiles with source lines, dataset pages, CSV export |
| Researchers | Clean, versioned, machine-readable data | Static JSON API, tidy CSV, quality report, raw archives |
| LGUs and policymakers | Regional comparisons on a fair basis | Dashboard rates, clearance, completeness indicators |
| Civil society | Accountability and transparency | Methodology, source directory, open pipeline |

### Positioning principles
- **Verifiable before visual.** No figure without a source, period, status and dataset ID.
- **Neutral by construction.** Geographic ordering instead of rankings; rates instead of counts on maps; neutral ink for change; no red for crime.
- **Honest about gaps.** Missing ≠ zero; coverage limits are stated on every page where they matter.
- **Independent.** A civic project of BetterGov.PH; not a government site and not affiliated with the PNP, the PSA or any government agency. The banner on every page says so, in English and Filipino.

### Brand identity (implemented)
- **Name:** *CrimeWatch* — one word, never "CrimeWatch PH" (`SITE_NAME` in `src/lib/site.ts`; a test fails if the old name returns to the catalogue). Full attribution: *CrimeWatch by BetterGov.PH*. Tagline: *"Recorded crime and public safety statistics for the Philippines, from official sources."*
- **Mark:** the official artwork in `crime-watch-logo/` — the "i" of the wordmark is a magnifying glass over a fingerprint. Light-background and dark-background wordmarks and a square favicon. `npm run icons` (`scripts/make-icons.ts`) derives everything else from it (§19).
- **Visual language:** the BETTERGOV.PH national design guidelines (see §4), used under their MIT licence.
- **Voice:** BetterGov's "helpful clerk on a good day" — direct, warm, plain. Banned words for places: *dangerous, crime-ridden, safest, hotspot* (in copy). Statistics describe recorded events in areas, never people or communities.

---

## 2. System architecture

### Overview

```
 Official sources                       Repository (version-controlled)                          Static hosting (Vercel / any CDN)
 ─────────────────                      ───────────────────────────────                          ────────────────────────────────
 PSA OpenSTAT PxWeb API ──┐
 World Bank Indicators API ├─ ingest ─▶ data/raw/**  (byte-for-byte archives                     dist/
 PSGC boundary TopoJSON ──┘   (weekly,   + provenance: URL, time, SHA-256)                         ├─ 1,757 prerendered HTML pages
                              GH Action)        │                                                  ├─ /data/v1/*.json|csv  (static API)
                                                ▼                                                  ├─ /geo/regions.topo.json
                              data/registry/*.json  (sources, datasets, indicators,                ├─ sw.js (Workbox) + manifest
                                                     taxonomy, regions, series breaks)             └─ _astro/* (hashed JS/CSS/fonts)
                                                │
                                                ▼
                              build-data (offline, deterministic)
                              parse PX → transform → validate → reconcile
                              → derive rates → flag → publish
                                                │
                                                ▼
                              public/data/v1, public/geo, src/generated
                                                │
                                                ▼
                              Astro static build (React islands) ───────────────────────────▶ deploy
```

### Architectural decisions
| Decision | Choice | Why |
|---|---|---|
| Rendering | **Static-first** (Astro, full prerender) | Zero server cost, CDN-cacheable, SEO-complete HTML, works on 2G, no attack surface beyond static files |
| Interactivity | **Islands** (React 19) only where needed: dashboard, charts, search | Pages are complete HTML; JavaScript is needed to acknowledge the data disclaimer (§19), and islands load `client:visible`/`client:idle` |
| Data store | **Git-versioned files**, no database | Every published number is reproducible from a commit; diffs are reviewable; free |
| API | **Static JSON/CSV under `/data/v1/`**, plus a query API (`/api/v1`) and an MCP server (`/mcp`) as two Vercel functions | Static files: no keys, no rate limits, CORS-open, offline-cacheable. The functions read those same files, share one query module and one set of input schemas, are read-only and rate-limited per client, and keep `/data/v1/` unchanged. Versioned paths for breaking changes. Reference: `/developers/`, `/openapi.json`, `/llms.txt` |
| Ingestion | **Scheduled GitHub Action → pull request** | Human review before publication; full audit trail |
| Canonical raw format | **PC-Axis (.px)** from PxWeb | Self-describing (values, notes, units, source, codepage, status symbols) — the only format that keeps the meaning of every empty cell |
| Map | **SVG + d3-geo + TopoJSON**, no tile server | No third-party requests (privacy), 132 KB geometry, keyboard-accessible regions |
| Offline | **Workbox service worker** | Precache ~1.2 MB shell + dashboard data; pages cached on visit |

### Extensibility
New datasets need: (1) an entry in `data/registry/datasets.json` (a file with no API is archived by hand as kind `manual-xlsx` or `manual-pdf`, with provenance `method: "MANUAL"`; figures in a PDF's printed tables are transcribed into `data/transcribed/`, and the build checks every table against its printed total), (2) a transform function in `scripts/transforms/`, (3) indicator definitions in `indicators.json`, (4) regression values in `tests/published.test.ts`. New geographic levels need only PSGC codes (the schema's `g` field already accepts any 10-digit PSGC). New periods (monthly/quarterly) need only a period-format extension (`YYYY-MM`, `YYYY-Qn`) in `parsePeriod` and the schema check. No page or component changes are required for any of these.

---

## 3. Information architecture and sitemap

```
/                         Home — hero search, national stat tiles, reading notice, regions grid, coverage table
├─ /dashboard/            Interactive map + table + trends + exports (URL-stateful: ?i=&y=&c=)
├─ /national/             National figures: peace & order, by type, lethal violence, clearance,
│                         public safety (PSI), drug enforcement, women & children, human rights
├─ /regions/              All regions table (grouped by island group, not ranked)
│  └─ /regions/{slug}/    18 pages — tiles, region vs PH, trends, every published figure, provinces
├─ /places/               Search + browse 1,725 provinces, HUCs, cities, municipalities
│  └─ /places/{slug}/     Population (2010–2024), regional context, how to get local data
├─ /data/                 Downloads, dataset provenance (#dataset-id), static API (#api), quality report (#quality)
├─ /developers/           REST API and MCP server: reference, client setup, limits, versions
├─ /sources/              Source directory: ingested / planned / reference / evaluated (with reasons)
├─ /methodology/          Principles, definitions, rates, status codes, method changes, validation, limits
├─ /classification/       Crime taxonomy with legal basis, PNP grouping, data availability
├─ /about/                Mission, independence, editorial rules, privacy, corrections
├─ /privacy/  /accessibility/  /offline/  /404
└─ /data/v1/*  /geo/*  /sitemap-index.xml  /robots.txt  /manifest.webmanifest
```

**Navigation:** primary nav (Home, Dashboard, National, Regions, Places, Open data, Methodology); utility row (Data sources, Crime classification, Accessibility, Privacy, About); footer columns (Explore, Data, Understand, About). Mobile uses a native `<details>` menu that works without JavaScript.

**Content hierarchy per data page:** masthead (h1 + lede) → caveat notice where needed → headline tiles → comparison → trends → full table → sources. Every chart is followed by its source note.

---

## 4. UI/UX design strategy

### BetterGov.PH compliance (implemented)
The platform implements the BETTERGOV.PH national design guidelines (bettergov.ph/design, source MIT at github.com/bettergovph/bettergov):

| Guideline | Implementation |
|---|---|
| Colour tokens `ed-*` (Ink #0C1B33, Republic Blue #0B4FD9, Band Navy #0A44BD, Paper, Paper Tint, Rule, Alert Red reserved…) | Identical token names and hex values in `src/styles/global.css` `@theme` |
| "Most pages are paper"; red only for urgency | Red is not used anywhere for crime data |
| Figtree = display, Inter = body/UI, JetBrains Mono = labels only | Self-hosted variable fonts; mono only for eyebrows, flags, table headers |
| Type scale: display clamp(32–56px), section 24px, sub 18px, lede 18px, body 17px, UI 14px, label 11px caps | Same values in `PageMasthead`, `SectionHeader`, components |
| Container 1504px / narrow 1040px; gutters 18/24/32px; 4px grid; square corners; hairline rules, no shadows/cards-as-boxes | `Container.astro`, all components |
| Components: Button (solid/ghost, 44/36px fixed heights), Eyebrow, Flag, Card, PageMasthead (light/hero), SectionHeader, BigSearch, ArrowLink, Notice | Ported 1:1 to Astro (`src/components/ui`, `layout`) |
| Masthead pattern: phase banner → utility row → logo row with search + one primary action → primary nav | `Masthead.astro` (phase banner states independence) |
| Footer on navy-ink with mono column headings | `Footer.astro` |
| Accessibility target WCAG 2.2 AA, one h1, no skipped levels, link text describes destination, colour never alone | Enforced across pages; see §14 |
| Voice: plain language, English and Filipino as equals | Every page in both languages, from one catalogue (§19) |

**Affiliation:** CrimeWatch is a BetterGov.PH project. The phase banner carries the official disclaimer in both languages: it is independent, not a government website, and not affiliated with the PNP, the PSA or any government agency.

### Data-visualisation system
- **Crime-rate map gradient** (continuous, `src/lib/map-scale.ts`): light blue for zero to deep red for the highest regional figure in the year shown — `#D8ECFF #BDD5FF #B1B9F6 #AE9CE4 #AD7ECA #AB60A8 #A74180 #9E1F52 #890122`, computed in OKLCH with lightness falling evenly (0.935 → 0.400) while the hue turns through violet and magenta, interpolated in OKLab. Validated: monotone lightness, adjacent ΔL ≥ 0.06. Used only for rates of recorded incidents; the light end deliberately recedes towards the page because it stands for zero. The deep red end sits next to the brand's red ink, an owner-approved exception to "red only for alerts".
- **Sequential navy classes** (light→dark): `#93B1F1 #5E8DEA #2F68DF #0A44BD #08286E` — validated: monotone lightness, adjacent ΔL ≥ 0.06, light end 2.14:1 on paper, single hue. Used for mapped figures that are not crime levels (clearance, sense of safety, jails) and for the heatmap, pooled over all the years it shows.
- **Categorical palette** (fixed order, never cycled): `#0B4FD9 #EB6834 #1BAF7A #EDA100 #E87BA4 #008300 #6250D6 #E34948` — validated on white: adjacent CVD ΔE ≥ 9.1 (target ≥ 8), normal-vision ΔE ≥ 19.6; slots 3–5 are below 3:1 contrast, so every chart ships direct labels or a table view. Compared regions use slots 1–4 and keep their slot when another region is removed (colour follows the region). All-pairs forms (bubble, strip) name every highlighted series.
- **Diverging** (change between years): blue = lower, orange = higher, neutral gray at zero; labelled "lower"/"higher", never better/worse.
- **Treemap tiles:** light tints of slots 1 and 2 (`#D6E2FB`, `#FDE0D2`) so ink labels stay ≥ 9:1.
- **Motion:** only transitions between two correct states or a mark growing from its zero baseline when a browser-drawn chart first appears; ends on the exact value; off under `prefers-reduced-motion`. Server-rendered charts never animate on hydration.
- **Source of truth:** `src/lib/viz.ts` (colours) and `src/lib/stats.ts` (statistics and layout).
- **National reference line** in Ink.
- **Missing data** = 45° hatch pattern, never a pale fill.
- **Marks:** 2px lines, 4px markers with 2px surface ring, ≤16px bars with 4px rounded data end; hairline solid gridlines; one y-axis only.
- **Change** shown with arrow icon + signed text in neutral ink — the platform reports direction, it does not grade it.

### UX principles
1. Answer first (tiles), then context (notices), then depth (charts, tables, downloads).
2. Every interactive view is reproducible by URL and exportable as what you see.
3. Failure states are explicit: loading, offline, no data, not published by region, not yet released.
4. Low-bandwidth first: HTML readable without JS; islands hydrate on visibility.

---

## 5. Data acquisition and ingestion pipeline

### Stages (implemented)
| Stage | Script | Network | Output |
|---|---|---|---|
| 1. Ingest | `scripts/ingest.ts` | Yes | `data/raw/{psa-openstat,world-bank,files}/*` + `data/raw/provenance/*.json` (URL, method, body, retrievedAt, SHA-256, bytes, cell count, source LAST-UPDATED) |
| 2. Parse | `scripts/lib/px.ts` | No | Decodes the declared CODEPAGE; parses keywords, multi-line strings, VALUES/CODES, NOTEX, DATA; verifies cell count = product of dimensions |
| 3. Transform | `scripts/transforms/psa.ts`, `census.ts` | No | Explicit, per-table label maps → canonical observations; unknown labels or symbols **stop the build** |
| 4. Validate | `scripts/lib/validate.ts` | No | Errors (block), warnings and notes (published) — see §14 |
| 5. Reconcile | `reconcile()` | No | One canonical value per (indicator, breakdown, geo, period); cross-table agreement recorded |
| 6. Derive | `build-data.ts` | No | Per-100,000 rates with mid-year population; `population_base` published for transparency |
| 7. Publish | `build-data.ts` | No | Static API, CSV/JSON downloads, map geometry, site bundle |

### Automation
- **Weekly refresh** (`.github/workflows/data-refresh.yml`): downloads all sources; ingest is idempotent (unchanged SHA-256 → no diff). If anything changed, validates, runs tests and opens a PR containing the raw diff, validation output and a review checklist.
- **CI** (`ci.yml`): every push/PR rebuilds data offline from archives, runs 40 tests, type-checks and builds the site.

### Integrity guarantees
- Raw files are archived **unchanged**; transformations are code, reviewed and tested.
- **Status symbols are read from each table's own notes** (PSA uses `..` for "not applicable" in yearbook tables and "not available" in SDG tables).
- **No interpolation of crime figures**; only population is interpolated, and those rates carry `population-estimated`.
- **Deduplication:** duplicates within a dataset are errors; across datasets they are reconciled with a preferred-source order per indicator.

---

## 6. Standardized crime data schema

### Observation (the unit of publication)
```ts
interface Observation {
  i: string;          // indicator id            e.g. "poi_index_rate"
  b?: string;         // breakdown id            e.g. "murder" (poi_by_type)
  g: string;          // "PH" | 10-digit PSGC    e.g. "1300000000" (NCR)
  p: string;          // period                  "2024" (extensible to "2024-Q1", "2024-03")
  v: number | null;   // value; null unless s ∈ {ok, zero}
  s: Status;          // ok | zero | not_applicable | not_available | not_yet_available | not_disaggregated
  d: string;          // source dataset id       e.g. "psy-17-3"
  f?: Flag[];         // preliminary | series-break | large-change | derived | population-estimated | reclassified | regional-structure-pre-2024
  r?: string;         // source's own symbol     e.g. "...", "-"
}
```

### Registries (data/registry)
| File | Purpose |
|---|---|
| `datasets.json` | Every external table: API path, publisher, originator, origin system, coverage, licence, human URL |
| `indicators.json` | 51 indicators: label, unit, **measure** (recorded-incidents, cleared-incidents, solved-incidents, efficiency-ratio, rate, reported-cases, arrests, enforcement-activity, complaints-investigated, complaints-received, perception-survey, survey-estimate, population), mappable, caveat, formula |
| `taxonomy.json` | 7 groups, 27 categories with legal basis, PNP grouping, heinous flag, linked indicators |
| `regions.json` | 18 regions with PSGC, slug, island group, map status, all PSA label aliases |
| `series-breaks.json` | Documented method changes with year, note and source |
| `sources.json` | 20-entry source directory with status and reasons |

The **measure** field enforces the separation of reported incidents, clearances, solutions, arrests, complaints, prosecutions and convictions required by the governance rules.

### Classification (implemented in taxonomy.json)
Crimes against persons (murder, homicide, physical injuries, special complex crimes, kidnapping) · Crimes against property (robbery, theft, carnapping MV/MC, cattle rustling) · Sexual offenses and violence against women and children (rape, VAWC/RA 9262, child abuse/RA 7610, acts of lasciviousness, sexual harassment/RA 7877 & 11313) · Special laws (drugs/RA 9165, firearms/RA 10591, cybercrime/RA 10175, trafficking/RA 9208 as amended, organized crime — no statutory category) · Public order (RPC Title III) · **Quasi-offenses** (reckless imprudence, Art. 365 — PNP Public Safety Indicators, never added to crime) · **Non-criminal** (civil disputes/Katarungang Pambarangay; CHR human-rights complaints). Index vs non-index follows PNP usage.

---

## 7. Statistical analysis methodology

- **Rates:** `incidents ÷ mid-year population × 100,000`, one decimal. Mid-year (1 July) population by geometric interpolation between bracketing PSA censuses (2010-05-01, 2015-08-01, 2020-05-01, 2024-07-01); exact for 2024. No extrapolation.
- **Regional structure alignment:** PNP data through 2024 use 17 regions; PSA's 2024 census restates regions with the Negros Island Region (RA 12000). Denominators for Regions VI and VII re-add Negros Occidental + Bacolod and Negros Oriental + Siquijor (validated: NIR total = sum of transferred units for 2010–2024).
- **Year-on-year change:** percent change for counts and rates; percentage-point change for percentages; suppressed across documented series breaks and when either year lacks a value.
- **Comparisons:** maps show only rates/proportions (`mappable: true`); classes are quantiles (≈ equal regions per class) with ranges in the legend; tables default to geographic order.
- **Source-published rates** (PNP AMCR, SDG indicators) are shown as published and cross-checked against recomputed rates (§14).
- **Recorded vs. prevalence:** stated on every entry page; survey measures (sense of safety) are labelled as perception and kept separate.
- **Small numbers:** large-change flag requires both > 35% and ≥ 100 incidents for counts.
- **Not done, deliberately:** no small-area estimation, no imputation of crime counts, no composite "safety index", no rankings.

---

## 8. Geospatial visualization architecture

- **Geometry:** PSGC Q4-2023 regional boundaries (17 regions; NAMRIA & PSA via OCHA COD-AB, CC BY-IGO; simplified TopoJSON from faeldon/philippines-json-maps, MIT), 132 KB; re-keyed to 10-digit PSGC; properties stripped.
- **Rendering:** `d3-geo` Mercator fitted to extent, SVG paths in React; no tiles, no third-party requests.
- **Accessibility:** each region is a focusable `role="button"` with an `aria-label` giving name, value, year and status; Enter/Space toggles comparison; adjacent table holds the same data.
- **Missing data:** SVG hatch pattern + legend entry "No data published".
- **NIR:** not drawn (not in police data through 2024), explained under the map.
- **One map, two places:** the homepage (`HomeMap.tsx`) and the dashboard use the same `ChoroplethMap` component, the same loader (`useMapBundle`: one request for `/data/v1/dashboard.json` and the geometry, after consent) and the same data and colour functions (`src/lib/map-data.ts`, `src/lib/map-scale.ts`), so a region has the same colour for the same figure on both; a test compares them.
- **Homepage linked views:** below the homepage map, the spread across regions (`Distribution`) and a region × year heatmap (`Heatmap`) share its indicator, year and highlighted region. Like the dashboard's, the homepage heatmap takes its columns from `heatmapYears` and its colour classes from `heatmapClasses` limited to those columns, so an earlier national-only year (for index crime and all-incident rates, one before a change in method) neither adds a column nor stretches the legend; a pick in a column without regional figures selects the region but does not change the map's year (`canPick`).
- **Legend:** for crime rates, a gradient bar from 0 to the year's highest regional figure with round ticks, a mark for every region, the national figure (▲) and a label for the region under the pointer or focus; hatched "no figure published" key; a note that redder means more incidents recorded per person, not a less safe place.
- **Drill-down (implemented):** pointing at or selecting a region fills a details panel with its figure, the national figure, the regional median, its change since the comparison year (dashboard), a link to the region page and its provinces and highly urbanised cities (population only: the official crime tables stop at the region).
- **Planned:** province layer (when provincial crime data exist) using the same component with PSGC province codes and `latest/` boundary vintages.

---

## 9. Interactive dashboard specification

| Element | Behaviour |
|---|---|
| Indicator select | Grouped by theme; only indicators with regional data |
| Year select | Years with ≥ 1 regional value for the indicator; default latest |
| Compare with | Earlier year for the change view; only years with regional values; default the previous one |
| Map | Rates/percentages only; counts show a notice with a one-click switch to the rate |
| Region table | Geographic order by default; sortable by value; national row pinned; change vs previous year; flags (preliminary, large change, reclassified, pre-2024 structure); "check source" warnings |
| Comparison | Up to 4 regions via map or checkbox; chips to remove; screen-reader announcements via `aria-live` |
| Linked views | Pointing at a region in the map, table or any chart highlights it everywhere and fills the region details panel |
| Change view | Diverging bars, percent change (points for percentages), "not comparable" across a series break, national row first |
| Spread view | Box (quartiles, type 7) + every region as a dot + national ring; Tukey outliers named; ←/→/↑/↓ |
| Size and rate | Bubble: population (log) × rate, area = count; only for rates computed from a count and the same population; national reference line |
| Over time | Lines (national + compared regions, values or indexed to a common base), heatmap (an ARIA grid; Enter sets the year; values on demand), ridgeline (≥ 3 years) |
| Availability | "n of 17 regions published" with bar |
| Caveat | Indicator description, formula for derived rates, "read with care" notice |
| Export | CSV and JSON of exactly the current view, with sources; Copy link |
| State | URL query `?i=&y=&b=&c=&v=` — shareable, bookmarkable |
| Sources | Dataset citations with links; per-year quality notes |
| No-JS | Static table fallback in `<noscript>` |

---

## 10. Data source directory

Maintained in `data/registry/sources.json`, rendered at `/sources/`.

| Source | Status | What is used / why not |
|---|---|---|
| PNP (CIRAS) via PSA OpenSTAT | **Ingested** | PSY Tables 17.1, 17.2, 17.3, 17.4, 17.6, 17.11, 17.12; SDG 16.1.1, 16.1.s1 |
| PSA OpenSTAT | **Ingested** | Census population 2010–2024 (1,744 areas); SDG 16.1.4 perception survey |
| PDEA | **Ingested** | PSY 17.16 operations and arrests |
| CHR | **Ingested** | PSY 17.10 investigated cases by region |
| UNODC via World Bank | **Ingested** | VC.IHR.PSRC.P5 intentional homicide rate |
| OCHA COD-AB (NAMRIA, PSA) | **Ingested** | Regional boundaries |
| DOJ (NPS) | Planned | Prosecution statistics (PDF extraction) |
| Supreme Court / OCA | Planned | Court caseflow (PSY 17.18–17.24) |
| BJMP | **Ingested** | Jail population and congestion by region, 30 June 2025 (PSY 17.27, 17.30); SDG 16.3.2 |
| eFOI | Planned | Local PNP statistics by request, ingested only with stated source/period/coverage |
| LGUs (POPS plans) | Planned | Verified against PNP figures before use |
| SWS | **Ingested (survey tier)** | Victimization and fear-of-crime rounds Dec 2023–Jun 2026, with margins of error, in `data/curated/sws-victimization.json` |
| DILG, PCW | Reference | Definitions and context |
| DDB | Evaluated, not ingested | Health-service data, not crime |
| data.gov.ph | Evaluated, not ingested | Nothing more current than OpenSTAT |
| Dahas Project (UP TWSC) | **Ingested (independent tier)** | Reported drug-related killings 2023–2025, separately labelled context |

---

## 11. Privacy and security framework

### Privacy by design
- Aggregates only; nothing below region for crime; no incident locations; no names or case details.
- No cookies, analytics, fingerprinting, forms or accounts; no third-party requests (fonts, map, data all first-party).
- Service-worker cache lives on the user's device only.
- Aligned with the Data Privacy Act of 2012 (RA 10173) principles of transparency, legitimate purpose and proportionality, though no personal data is processed.
- **Small-area rule (for future local data):** suppress cells below a threshold (proposed: counts < 5 and rates on populations < 1,000) and never publish barangay-level sexual-violence or child-victim counts.

### Security by design
- Static output: no server code, database or credentials in production.
- `vercel.json` headers: strict CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), HSTS, `nosniff`, `X-Frame-Options: DENY`, restrictive `Permissions-Policy`, COOP.
- Supply chain: exact dependency pins, `npm ci`, lockfile committed, npm install-scripts not auto-approved; Actions pinned to major versions (pin to SHAs in production).
- Data integrity: SHA-256 per raw file, reviewed data PRs, deterministic rebuilds, regression tests on published values.
- Ingest scripts send a generic User-Agent with no personal details and back off politely.
- `SECURITY.md` defines private vulnerability reporting.

---

## 12. Technology stack

| Layer | Technology (exact versions pinned in package.json) |
|---|---|
| Site generator | Astro 7 (static output, directory format, trailing slashes) |
| Islands | React 19 |
| Styling | Tailwind CSS 4 with BetterGov `ed-*` tokens |
| Fonts | Figtree, Inter, JetBrains Mono via @fontsource-variable (self-hosted, unicode-range subsets) |
| Icons | lucide-react (BetterGov's icon set), rendered server-side where static |
| Maps | d3-geo, topojson-client |
| PWA | @vite-pwa/astro (Workbox generateSW) |
| SEO | @astrojs/sitemap, JSON-LD (WebSite, Dataset, DataCatalog), canonical/OG tags |
| Pipeline | Node 24 + TypeScript via tsx; zero-dependency PX parser |
| Tests | Vitest (40 tests); astro check |
| CI/CD | GitHub Actions; Vercel (any static host works) |
| Icons/OG | sharp |

**Alternatives considered:** Next.js static export (heavier client runtime), SvelteKit (team familiarity with BetterGov's React stack favoured React), Leaflet + tiles (third-party requests, heavier), a database/API server (cost, attack surface, no reproducibility benefit). **Planned optimisation:** swap React for Preact-compat in islands to cut ~50 KB gzipped JS for 2G users.

---

## 13. MVP development roadmap

| Phase | Status | Deliverables |
|---|---|---|
| 0. Foundations | ✅ Done | Repo, design tokens, components, registries, PX parser |
| 1. Data MVP | ✅ Done | 15 datasets ingested, 5,520 observations, validation, static API, 40 tests |
| 2. Product MVP | ✅ Done | Home, dashboard, national, 18 region pages, 1,725 place pages, data/sources/methodology/classification/about/privacy/accessibility, PWA, SEO |
| 3. Launch hardening | Next (2–3 weeks) | Accessibility audit with assistive-tech users and axe in CI (Playwright); Lighthouse budget in CI; pin Actions to SHAs; set `SITE_URL`/`PUBLIC_REPO_URL`; content review by a statistician and a lawyer |
| 4. Filipino | 4–6 weeks | `/fil/` routes with Astro i18n; professional translation + native-speaker review of all statistical and legal text |
| 5. More sources | Ongoing | Court caseflow, jail data, DOJ prosecution, SWS victimization (separately labelled), eFOI-released local data under the small-area rule |
| 6. Deeper analysis | Later | Province map layer when data exist; monthly series if published; uncertainty display for survey indicators; printable region reports (PDF) |
| 7. Community | Later | Contribution guide for data adapters, public data-request tracker, annual methodology review |

**Definition of done for any dataset:** registry entry, transform with explicit label map, indicator definitions with caveats, regression values hand-checked against the source, methodology note if it introduces new concepts, review by a second maintainer.

---

## 14. Testing and quality assurance strategy

### Automated (implemented)
| Layer | What | Where |
|---|---|---|
| Parser | PX keywords, multi-line strings, codepage decoding, symbol meanings, cell-count integrity | `tests/px.test.ts` |
| Transforms | Label cleaning, every PSA region label variant → PSGC, status mapping per table, preliminary periods, offense categorisation, mid-year interpolation | `tests/transforms.test.ts` |
| Validation rules | Schema errors, nil-reclassification thresholds, reconciliation, series breaks, large changes, logic, rate consistency | `tests/validate.test.ts` |
| Published values | Hand-verified figures from each source table; derived-rate arithmetic; no value on a missing status | `tests/published.test.ts` |
| Types | `astro check` across pages, islands, scripts | CI |
| Build | Full site build incl. service worker | CI |
| Accessibility | axe-core WCAG 2.2 A/AA, no horizontal scroll (measured against the viewport, after islands load), one `h1`, on 17 pages including 5 Filipino ones, at 1280, 768 and 360 px; keyboard selection of a map region on the dashboard | `tests/a11y/` (Playwright, `npm run test:a11y`), CI |
| Site audit | Every built page (3,516, both languages): broken internal links and anchors, missing assets, blank `<main>`, unrendered values (`undefined`, `NaN`, `{placeholder}`), duplicate ids, broken ARIA references, one `h1`, title and description. Published CSV/JSON files parse, have no duplicate rows or embedded line breaks, and match the manifest and sitemap. Every `/fil/` page must be declared `fil-PH` and contain no English prose outside elements marked `lang="en"`. `--external` also requests every outside link | `scripts/audit-site.ts` (`npm run audit:site`, `npm run audit:links`), CI |
| Translation | Every interface string, indicator, classification and data label has a published Filipino translation; placeholders and markup survive; the browser catalogue matches the server's; every quality message rebuilds word for word from its template; period labels reproduce the recorded ones | `tests/i18n.test.ts`, `tests/periods.test.ts`, `tests/published.test.ts`, CI |
| Browser smoke | 17 page types load without script errors or blank content, and every island hydrates. Filipino: 15 pages render in Filipino with alternates, the toggle works by keyboard, the dashboard shows identical figures in both languages. Dashboard: loading placeholder, error message with retry and fallback links, recovery after retry, year-not-available notice. Place search: results, `?q=` and the no-JavaScript form, unavailable index | `tests/e2e/` (Playwright, `npm run test:e2e`), CI |
| Lighthouse | Mobile, simulated slow 4G, median of 3 runs on `/`, `/dashboard/`, `/regions/ncr/`: accessibility, best practices, SEO ≥ 0.95; performance ≥ 0.85 | `lighthouserc.json` (`npm run test:lighthouse`), CI |
| Chart statistics | Quartiles, fences, change, ticks, class breaks, squarified treemap (areas exactly proportional, no overlap), stacking (incomplete periods left out) | `tests/stats.test.ts` |
| Chart data | Crime types add up to the published index, non-index and total in every year; the stacked area sums to the published index total; the combined carnapping series equals the two published lines; the calendar holds only printed one-month figures | `tests/charts.test.ts` |
| Chart behaviour | Linked highlighting, colour kept per region, change view, heatmap grid keys, missing ≠ low, ridgeline/bubble keyboard, indexed lines, treemap year and zoom, stacked area → treemap, calendar gaps and conflict, region strip without ranks, reduced motion | `tests/e2e/charts.spec.ts` |
| Chart accessibility | axe WCAG 2.2 AA and no horizontal scroll with every dashboard section drawn, for each over-time view, a percentage indicator, Filipino, and the treemap zoomed, at 1280/768/360 px | `tests/a11y/charts.spec.ts` |
| Visual regression | 10 chart screenshots × 3 widths, motion off, compared with per-machine reference images | `tests/visual/` (`npm run test:visual`; not in CI because images differ by OS) |
| Cross-browser | The browser tests in Firefox, WebKit and iPhone-sized Safari | `playwright.browsers.config.ts` (`npm run test:browsers`) |

### Data validation rules run on every build
Structure (error) · nil before a category existed (a law not yet enacted, a line not yet published) shown as not applicable, with counts recorded before it flagged (note / warning) · nil-for-every-region reclassification (note) · cross-table reconciliation (warning on disagreement) · cleared/solved ≤ recorded and ratio recomputation (warning) · published-rate vs recomputed-rate consistency, 30% tolerance (warning) · regional sums vs national with known explanations (note) · large changes without documented method change (warning) · completeness per indicator-year.

### Manual / release checklist
Keyboard-only walkthrough; NVDA, TalkBack, VoiceOver; 200% text / 400% zoom; 320px width; throttled slow-3G load; print view of region pages; spot-check 10 random figures against the source tables; review new warnings in the quality report.

### Planned automation
Metric budgets in Lighthouse CI (LCP < 2.5 s on slow 4G, JS < 120 KB gz per page).

---

## 15. Deployment and long-term maintenance

### Deployment
- **Vercel** (or GitHub Pages / Netlify / Cloudflare Pages — output is plain static files). `vercel.json` sets build command, output, trailing slashes, security and cache headers. Set `SITE_URL` and `PUBLIC_REPO_URL` env vars.
- Build: `npm ci && npm run build` (prebuild runs `data:build`; offline, deterministic). About 40 s for 3,516 pages (English and Filipino).
- Cost: within free tiers (static hosting, GitHub Actions minutes for weekly refresh).

### Operations
| Cadence | Task |
|---|---|
| Weekly (automated) | Data refresh → PR if any source changed |
| Per data PR | Review diff, warnings, symbols, notes; update series breaks and regression tests |
| Quarterly | Check PSGC releases and boundary vintage; dependency updates; accessibility spot audit |
| Annually | PSA Statistical Yearbook release (new year of data); methodology review; source directory review |

### Governance
Two-maintainer review for data and methodology changes; public corrections log via issues; editorial rules in `/about/`; no commentary attributing trends to officials or parties; conflicts of interest declared by maintainers.

### Sustainability
No paid infrastructure; data adapters isolated per source so a source change breaks one transform, loudly, not the site; raw archives mean the site can always be rebuilt even if a source goes offline.

---

## 16. Findings from the first data build

The validation layer surfaced real issues in official data on its first run — the kind of findings the platform exists to make visible:

- **2018–2022 regional figures in PSY Table 17.3** are printed as "–" (nil) for every region while national totals exceed 200,000 incidents. They are published here as *not published by region*, not as zero.
- **PNP average monthly crime rates for CAR (2021–2023) and BARMM (2021–2023)** differ by 59–130% from rates recomputed from the PNP's own published counts and PSA census population. Shown as published, flagged "check source".
- **Total crime incidents rose 51% from 2019 to 2020** only because road-crash (reckless imprudence) cases were added to the total — a documented series break, not a crime wave.
- **Davao Region's recorded incidents nearly doubled in 2021** (19,106 → 36,196) with no documented method change — flagged as a large change.
- **Cases under RA 11648** (age of sexual consent raised in 2022) rose from 86 to 854 between 2022 and 2023 — a legal change driving recorded figures.
- **49 figures** published in more than one PSA table were reconciled; **all agree**.
- **PSA's SDG murder rate exceeded UNODC's intentional homicide rate in 2016–2017**, a reminder that definitions and population bases differ; the two are never merged.

---

## 17. 2025–2026 data and the curated tier

Official PSA crime tables stop at 2024 (2025–2026 SDG columns are "not yet available"); their own metadata (`NEXT-UPDATE`) schedules the next updates for March–May 2027, shown on `/data/` and in the API as `next_update_by_source`. To cover 2025–2026 without blurring final and provisional figures, the platform has four tiers that are never merged:

| Tier | 2025–2026 content | Where |
|---|---|---|
| Official table | BJMP jail population and congestion by region (30 June 2025), criminal justice budget 2020–2025, SDG 16.3.2 | `datasets.json` (psy-17-27, psy-17-30, psy-17-34, sdg-16-3-2) |
| Provisional statement | PNP focus crimes: full-year 2025 by type; 2026 period comparisons (January–November), August and September 2026 by type | `data/curated/pnp-statements.json` |
| Provisional statement | PDEA anti-drug operations and arrests: full-year 2025, with PDEA's 2024 statement | `data/curated/pdea-statements.json` |
| Survey | SWS victimization and fear of crime, Dec 2023–Jun 2026 | `data/curated/sws-victimization.json` |
| Independent count | Dahas Project drug-related killings 2023–2025 | `data/curated/dahas.json` |

Curated files are validated by `scripts/lib/curated.ts` (source completeness, stated vs recomputed change, conflicting reports, sub-periods adding up, crime types within totals, survey parts ≤ totals, provisional vs official cross-check for PNP and PDEA). A report that repeats figures already recorded is listed in `alsoReportedBy`, not entered twice; statements read but not recorded (a percentage without counts, or rough bounds) are listed under `reviewed` with the reason. Published at `/latest/` and `/data/v1/curated*`.

**Findings:** two different January 2026 totals were reported (2,449 vs 2,581); a stated −20.6% change is −17.1% from its own counts; January–February 2026 (4,532) does not equal its reported months; the PNP's restated 2024 focus crimes (40,771) are 5.4% above the yearbook's like-for-like 38,667 (rape +15.3%).

**December 2026 update.** Added PNP statements for 1 January–12 March, August (with five crime types), September (all eight types, which add up exactly to the month's 2,063 and 3,226) and September–November 2026, and PDEA's 2025 year-end figures (51,614 persons arrested in 39,491 operations). Findings: July–September 2026 is reported as 7,233, but the reported July, August and September totals add up to 6,359 (flagged); one outlet labelled the August 2026 figures as January–August (the August period is confirmed by two others, and the error is noted in the source record); PDEA's 2024 year-end statement was within 0.03% of the yearbook (−10 operations, −11 arrests), so the 2025 statement is shown as provisional rather than discounted. Dahas Project monthly counts for 2026 were not added: the monthly headings and the weekly entries beneath them do not agree. A report that could not be opened (Manila Bulletin, behind a bot check) is mentioned in the source notes but not used for any figure.

---

## 18. System audit, November 2026

A full audit of pages, routes, components and data. What was found and fixed:

- **Broken links.** The language toggle and hreflang tags linked every page to a `/fil/` address that is not built yet (5,272 broken links). Both now appear only when `src/pages/fil/` exists (`HAS_FIL_ROUTES` in `src/i18n/routes.ts`), so they came back on their own with the Filipino edition (§19).
- **Source text.** PX `SOURCE` values that name several sources (`#`-separated) and contain padded spaces put line breaks inside CSV cells (budget and census tables). Sources are now one line, joined with `; `.
- **Misleading zeros.** The source shows nil for offenses under laws that did not yet exist: the Safe Spaces Act (RA 11313, approved 17 April 2019) for 2015–2018, and RA 11648 (approved 4 March 2022) for 2017–2021. It also shows nil for "other non-index crimes" before that line began in 2020, although the 2018–2019 non-index totals equal their other parts. These cells are now *not applicable* with the flag `reclassified` (series breaks marked `startsInYear`, with the law's text as `reference`). Counts the source records before a law existed (RA 11313: one case in each of 2017 and 2018; RA 11648: 6–17 a year in 2017–2021) are kept as published and listed as warnings in the quality report.
- **Cross-checks that pass.** No duplicate figure keys; status and value always agree; index crimes equal the sum of their types for 2018–2024; total incidents equal peace-and-order plus public-safety incidents for 2020–2024; all 474 derived rates recompute exactly; jail populations sum to the national total; regional sums differ from the national total only where the source explains why. Regional populations add up to slightly less than the national total because PSA counts Filipinos in embassies and missions abroad in the national figure only (1,708 people in 2024); the methodology page now says so.
- **Interactive parts.**
  - The dashboard could wait forever on a stalled connection and offered no way forward after an error. It now has a loading placeholder in the shape of the final layout, a 20-second timeout, a retry button, links to pages with the same figures, and a notice when a shared link asks for a year without regional figures.
  - Place search said "no match" when its index failed to load. It now says search is unavailable and links to the directory. It also keeps text typed before the component hydrated, and its form submits to `/places/?q=` without JavaScript.
  - Charts with no published figures say so instead of drawing empty axes, and the map legend can no longer show "Infinity".
  - Every island is wrapped in an error boundary, so a rendering error shows a message and a link to the open data, not a blank space.
- **Quality report.** Every quality rule now has a readable name on `/data/` (`src/lib/quality-rules.ts`, enforced by a test), and warnings are listed before notes.
- **Accessibility.** Inline text links on the home and region pages are underlined (axe `link-in-text-block`).
- **Outside links.** All 68 were requested. News and survey sources answer normally; most government sites refuse automated requests (HTTP 403), and dilg.gov.ph did not answer at all, so these need a periodic manual check (`npm run audit:links`).

---

## 19. Brand and localisation, November 2026

### Brand
- **Link previews.** Every page carries `og:title`, `og:description`, `og:url`, `og:image` (with `secure_url`, type, real width and height, and alt text) and the matching Twitter/X card tags (`summary_large_image`, title, description, image, alt), all as absolute https URLs on `SITE_URL` (default `https://crimewatch.bettergov.ph`). `npm run audit:site` fails if any tag is missing, relative, off-site or not https, if the image is missing from the build, or if its real size differs from the declared one.
- **Name.** *CrimeWatch* everywhere: page titles, Open Graph and Twitter tags, JSON-LD (`publisher`: BetterGov.PH), both web app manifests, accessible names, download file names, docs and licence. "CrimeWatch PH" is gone from the code, the catalogue and the published data.
- **Disclaimer.** The phase banner carries the project owner's wording: "CrimeWatch by BetterGov.PH is an independent, open-source civic project. It is not a government website and has no affiliation with the PNP, PSA, or any government agency." A test pins it, and its Filipino translation, in `tests/i18n.test.ts`.
- **Footer.** The owner's description of the project (also pinned by a test) and, opposite the licence line, the BetterGov.PH mark linking to bettergov.ph, labelled "A project of" so the link reads "A project of BetterGov.PH".
- **Assets** (`npm run icons`, from `crime-watch-logo/`):

| Output | Use |
|---|---|
| `src/assets/brand/crimewatch-logo.svg`, `…-on-dark.svg` | Header and footer wordmark. Served as hashed, long-cached files with fixed width and height (no layout shift), not inlined into 3,516 pages. The artwork's class styles are turned into fill attributes so it renders identically as `<img>`. |
| `public/favicon.svg`, `favicon.ico` (16/32/48) | Browser tabs. The favicon artwork cuts the magnifier out of the blue tile, so a white underlay keeps it white on dark tabs. |
| `public/apple-touch-icon.png` (180, opaque) | iOS home screen. |
| `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | App icons; the maskable one keeps the glyph inside the 80% safe zone. |
| `public/og.png`, `og-fil.png` (1200×630) | Sharing previews, one per language, with `og:image:alt`. |
| `public/og-home.png` (1200×600) | The English homepage's sharing preview: `crime-watch-logo/og.png`, copied unchanged by `npm run icons`; its 2:1 shape is X's large-card size and is shown nearly uncropped elsewhere. |
| `src/assets/brand/bettergov-logo.svg` | Footer mark. The export's empty margins are cropped from the viewBox (the drawing and its proportions are untouched), so it aligns with the text beside it; its width and height attributes come from that viewBox. |

### Localisation architecture
- **One catalogue per kind of text.** Interface and page text: `src/i18n/en.json` (801 strings) mirrored by `fil.json`. Data-registry text: `indicators.fil.json`, `taxonomy.fil.json` and `data.fil.json` (crime-type and budget breakdowns, source descriptions, method-change notes, region notes, survey labels, curated-data caveats), keyed by id and field. Long-form pages (about, privacy, accessibility, methodology, classification, latest figures) are catalogue strings too; pages contain no hard-coded prose.
- **Statuses.** `translated` (complete, checked against the glossary in `REVIEW.md`, awaiting native-speaker review) and `reviewed` are published; `draft` and `untranslated` fall back to English. Each entry records the English it translates, so a translation is withdrawn the moment its English changes (`npm run i18n:sync` marks it stale).
- **Figures are never translated.** Sentences with numbers are templates filled from the data at build time, so both languages state the same figures. Period labels are written out from their dates (`periodLabel()`; in English they reproduce the recorded labels exactly). Numbers keep the `en-PH` grouping in both languages, as the sources do.
- **Quality messages.** The pipeline stores each message's values (`params`) beside the English text; the page rebuilds the message from `qa.msg.<rule>` in the reader's language. A test rebuilds all 164 published messages from the English templates and requires an exact match.
- **Client bundle.** React islands import `src/i18n/client.ts`, which reads a generated subset (`client-messages.json`: island strings, indicator text and method-change notes, published Filipino only). The shared chunk fell from 26.5 KB to 15.7 KB gzipped while gaining the full Filipino text.
- **Kept in English by design** (marked `lang="en"` where it forms a passage): official names and titles (agencies, laws, table titles, news headlines), PSA's own table notes, and the downloads and API, which stay identical in both languages.
- **Launch.** `FIL_LAUNCHED = true`: `/fil/` pages are indexable, listed in the sitemap with hreflang alternates, declared `fil-PH`, and have their own manifest (`/fil/manifest.webmanifest`, starting at `/fil/`) and sharing image. The footer says that the Filipino text awaits native-speaker review and links to the report-an-error section.

### Defects found and fixed along the way
- **Header overflow.** The utility row (date, five links, language toggle) could not wrap, so the longer Filipino labels pushed the page 41 px wider than a 1280 px screen; English overflowed the same way at tablet widths. The row now wraps.
- **Tables widening the page on phones.** Visually hidden "opens in a new tab" text inside wide tables was positioned against the page rather than the table's scroll area, so `/latest/` scrolled sideways at 360 and 768 px. Scroll areas are now positioning contexts. The dashboard's grid had no explicit column on phones, so its map and table sections sized to their content (520 px at 360 px); it now has one.
- **The overflow test could not fail on phones.** Phone emulation zooms out to fit wide content, so comparing with `innerWidth` always passed. It now compares with the configured viewport, after islands load, at three widths.
- **Links.** Several page links ignored the language (`/sources/`, `/classification/`, `/national/#drugs`…) and are now localized.

### Layout and metadata
- **One content width.** Every page section uses the page container, so content lines up with the header and the page title on every page; the narrow centred container is gone. Running text keeps a readable measure through one token (`--container-measure`, 72ch; `max-w-measure`), which replaced scattered `68ch`/`80ch` limits. `.prose-ed` spans the full width and applies the measure only to paragraphs, lists, headings and quotes, so tables use the whole column.
- **Long-form pages** (methodology, about, privacy, accessibility) share `LongForm.astro`: the article plus an "On this page" list, in a sticky side column from 1024 px and above the text on smaller screens. No JavaScript.
- **Responsive footer.** Five columns on desktop, the description across the top with four link columns on tablets, two columns on phones, one below 480 px.
- **Authorship metadata.** `src/lib/brand.ts` separates the project (`SITE_NAME`, schema.org WebSite), the publisher (BetterGov.PH, Organization), the author (Person) and the data sources (credited per figure and in each Dataset's `isBasedOn`). Every page has one `<meta name="author">` and a WebSite node with `author` (Person, one stable `@id`) and `publisher` (Organization); the data catalogue carries the same author. The author is metadata only: `npm run audit:site` fails if the name appears anywhere in a page body, if a page lacks the meta tag or the Person, or if a publisher or creator is ever a Person.
- **Community links.** The About page's independence section ends with a call to action, "About BetterGov.PH" (`CtaPanel.astro`: one flat navy panel, one action), linking to about.bettergov.ph. The footer's About column adds Volunteer (about.bettergov.ph/volunteer/) and GitHub (the repository, `REPOSITORY_URL` in `src/lib/brand.ts`, also used for the report-an-error issue link). All outside addresses live in `brand.ts`.
- **Links that leave the site** open in a new tab with `rel="noopener noreferrer"` (`EXTERNAL_LINK` in `src/lib/links.ts`), show an up-right arrow and tell screen readers "(opens in a new tab)" (`ExternalHint.astro`). `Button` and `ArrowLink` take `external`; `Button` sets it for any absolute URL. The site audit fails on any `target="_blank"` link without `noopener`.

### Data disclaimer and acknowledgment
- **What visitors see.** On a first visit, and after any material change, every page shows only a modal dialog (`DisclaimerGate.astro`, native `<dialog>`) over a plain navy backdrop: the terms in four points (information only, independent verification, limitation of liability, responsible use) and, behind "Read the full disclaimer", the complete text (`DisclaimerTerms.astro`, shared with `/disclaimer/`), so every term can be read before agreeing. "Agree and continue" is enabled only once the acknowledgment checkbox is ticked. Escape does not dismiss the dialog, focus is held inside it, and if a browser closes it anyway it opens again.
- **Declining** stores nothing and replaces the page with `about:blank` (`location.replace`, so Back does not return to it). A note under the buttons says so before anyone chooses.
- **Every page, fail closed.** There is no ungated page and no way to opt one out. An inline script at the top of `<head>` (Base.astro) sets `<html data-gate="granted">` before first paint only when a valid acknowledgment of the current version is stored; global.css hides every child of `<body>` except the gate unless that attribute is present. No JavaScript, a script error, or a missing, outdated or malformed record all leave the page hidden; without JavaScript a notice explains that it is needed. While hidden, the gate script also sets `hidden` on the page's elements, so reader views and unstyled views show nothing either.
- **Bypass checks.** The gate re-checks when a page is restored from the back/forward cache, and when another tab stores or removes the acknowledgment. `tests/e2e/gate.spec.ts` covers direct URLs to every page type in both languages (including the 404 and offline pages), refresh, history, a second tab, a forced close of the dialog, outdated and malformed records, keyboard use, Filipino and JavaScript turned off; `tests/a11y/gate.spec.ts` runs axe on the dialog, collapsed and expanded, at three widths.
- **Consent record.** `{ version, acceptedAt }` in `localStorage` (`crimewatch.disclaimer`), falling back to `sessionStorage`; nothing that identifies anyone, no cookie, never sent anywhere. The privacy notice says so.
- **Versioning.** `DISCLAIMER_VERSION` in `src/lib/disclaimer.ts` is the date the current terms took effect; a stored acknowledgment of any other version is ignored, so visitors are asked again. `tests/disclaimer.test.ts` fingerprints the English terms and fails on any change until a maintainer decides whether it is material (bump the version) or not (keep it), and records the new fingerprint.
- **Limits.** The gate is enforced in the browser. The HTML and the open-data files under `/data/v1/` are static files: a client that ignores scripts (curl, view-source, a scraper) still receives them, and search engines see only the dialog, so pages will largely drop out of search results. Enforcing consent on the server would need Vercel Routing Middleware (or an equivalent edge function) that checks a consent cookie before serving HTML, which would also change the privacy notice (a cookie) and the open-data API (no longer open).
- **Legal note.** The wording follows common practice for open-data disclaimers and is limited "to the extent permitted by applicable law". It has not been reviewed by a lawyer; have Philippine counsel review it before relying on it.

---

## 20. Data visualisation, November 2026

The charts were rebuilt as one system: a shared frame, palette, statistics module and motion rules, then each chart form chosen for a question the data can answer. Accuracy came before form: every requested chart type was checked against what the official tables actually contain, and the ones the data cannot support honestly were adapted or left out, with the reason stated on the Methodology page.

### What the data supports
Official figures are annual, national and regional (17 regions plus the national total); nothing below the region carries a crime figure; monthly figures exist only as a handful of provisional PNP statements.

| Requested form | Built as | Data | Why this form |
|---|---|---|---|
| Choropleth | Regional map on the homepage and the dashboard (one implementation): crime rates on a light-blue-to-deep-red gradient from zero to the year's highest region, other figures on navy classes; gradient legend with every region marked; drill-down panel | Any mappable regional indicator | Province, city and municipal layers need crime figures that are not published; places show population only |
| Heatmap | Region × year ARIA grid with the national row, from the first to the latest year with regional figures; region names stay in view when the years scroll | Every regional indicator | Shows coverage gaps in those years (hatched, with the reason) as clearly as values. National-only years stay in the lines view, where any change in method is marked: in a heatmap every column shares one colour scale, so a column across a change would invite the comparison |
| Ridgeline | One ridge per region's own series on a shared zero-based scale | Indicators with ≥ 3 years of regional figures (murder rate 2016–2024 is the longest) | A smoothed density over 17 values per year would invent shape; the series themselves are real |
| Time series | Lines with keyboard crosshair, year-on-year change in the readout, indexed view | All | Indexing compares regions of different size on one axis without a second y-axis |
| Stacked area | Index crime by type, counts or shares | PSA Table 17.2, 2018–2024 | Types add up exactly to the published index total every year (tested) |
| Treemap | Peace-and-order crime by group and type, zoomable, year by year | PSA Tables 17.1–17.3 | Parts reconcile with the published totals; any gap would be its own "not itemised" tile |
| Bubble | Population (log) × rate, area = count | Rates CrimeWatch computes from a count and the same population | Population density is not shown: no official land-area table is used |
| Diverging bars | Change between two chosen years by region | Every regional indicator | "Not comparable" across a documented change in method; points for percentages |
| Distribution | Box (quartiles, type 7) + dots + national ring, Tukey outliers named | Every regional indicator | 17 values a year are enough for quartiles, not for density curves |
| Calendar heatmap | Monthly calendar of provisional PNP focus-crime totals, 2025–2026 | 8 months with a one-month total printed in a cited report | Months without a figure are hatched; longer periods are kept whole; the conflicting January 2026 figures are both shown. Daily data are not published openly |
| Geospatial drill-down | National → region (figures) → provinces and HUCs (population, links) | Regions; places directory | Stops where the official crime tables stop |
| Region pages | "Compared with other regions" strips | Latest year per indicator | Above/below the median and the national figure, never a rank |

### Conventions
- **Measure first.** Every chart's eyebrow states what is counted (recorded incidents, rate per 100,000 people, percentage, survey estimate, percent change, index). The dashboard adds a sentence on what a rate or a count does and does not show.
- **Transparency block.** "About this chart" lists the source table with a link, period, unit, coverage, the source's last update and CrimeWatch's retrieval date, the method (formula, quartile rule, class rule, scale) and limitations (indicator caveats and every documented change in method).
- **Missing is never low.** Hatching, "not published by region" text and gaps in lines; stacks leave out a period with a missing part rather than understate the whole.
- **Language.** "Higher/lower", "above/below the median", "unusually far from the other regions"; no ranks, no "safest/most dangerous". Bubble and change views carry a note that correlation and recorded change are not causation or prevalence.
- **Interaction.** One filter row (indicator, year, comparison year) scopes every view; hover or keyboard focus on a region highlights it in all views; selected regions keep their colour; state lives in the URL (`?i=&y=&b=&c=&v=`). Each chart is one tab stop with arrow-key navigation and a live readout; tooltips repeat what the table views hold.
- **Progressive rendering.** Dashboard sections below the first screen are drawn when scrolled near (placeholders keep their height, CLS 0). Server-rendered charts (national, region, latest) are complete HTML before any script runs; the treemap lays out in percentages so it fits any screen before it is measured.

### Verification (27 November 2026)
112 unit tests (including the new statistics and chart-data suites), `astro check` 0 errors, site audit 0 errors on 3,518 pages, 78 browser tests (including the consent gate), 189 accessibility checks at three widths (all chart views drawn), 30 visual reference images stable across runs, Lighthouse 1.0 in every category on `/`, `/dashboard/` and `/regions/ncr/` in all nine runs (LCP about 1 s, CLS 0, TBT under 100 ms), measured with the consent gate on.

**Open items.** The dashboard now loads about 130 KB of compressed JavaScript, above the planned 120 KB budget; the planned switch from React to Preact in islands (§12) would recover about 50 KB. Firefox and WebKit runs (`npm run test:browsers`) need `npx playwright install firefox webkit` on this machine. The Filipino chart text is published as `translated` and awaits native-speaker review like the rest of the catalogue.

