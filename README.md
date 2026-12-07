<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="src/assets/brand/crimewatch-logo-on-dark.svg">
  <img src="src/assets/brand/crimewatch-logo.svg" alt="CrimeWatch" width="360">
</picture>

### Open, nonpartisan public safety statistics for the Philippines — every figure traced to an official source.

[![CI](https://github.com/ramonloganjr/crimewatch/actions/workflows/ci.yml/badge.svg)](https://github.com/ramonloganjr/crimewatch/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0A44BD?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2022.23-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![MCP server](https://img.shields.io/badge/MCP-server-274FD8?style=flat-square)](#api-and-mcp-server)
[![WCAG 2.2 AA](https://img.shields.io/badge/WCAG-2.2%20AA-0A44BD?style=flat-square)](#accessibility-performance-and-security)
[![Lighthouse](https://img.shields.io/badge/Lighthouse-100%20%C2%B7%20100%20%C2%B7%20100%20%C2%B7%20100-F44B21?style=flat-square&logo=lighthouse&logoColor=white)](#accessibility-performance-and-security)
[![Languages](https://img.shields.io/badge/languages-English%20%C2%B7%20Filipino-0C1B33?style=flat-square)](#internationalisation)

[![Astro](https://img.shields.io/badge/Astro-7-BC52EE?style=flat-square&logo=astro&logoColor=white)](https://astro.build)
[![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![d3-geo](https://img.shields.io/badge/d3--geo-3-F9A03C?style=flat-square&logo=d3&logoColor=white)](https://d3js.org/d3-geo)
[![PWA](https://img.shields.io/badge/PWA-Workbox-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](https://vite-pwa-org.netlify.app)
[![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev)
[![Playwright](https://img.shields.io/badge/Playwright-1.65-2EAD33?style=flat-square)](https://playwright.dev)
[![axe-core](https://img.shields.io/badge/axe--core-4.14-663399?style=flat-square)](https://github.com/dequelabs/axe-core)
[![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-CI-2088FF?style=flat-square&logo=githubactions&logoColor=white)](.github/workflows)
[![Vercel](https://img.shields.io/badge/Vercel-hosting-000000?style=flat-square&logo=vercel&logoColor=white)](vercel.json)

**CrimeWatch by BetterGov.PH** · [Blueprint](docs/BLUEPRINT.md) · [Contributing](CONTRIBUTING.md) · [Open data](#open-data)

</div>

> [!IMPORTANT]
> CrimeWatch by BetterGov.PH is an independent, open-source civic project. It is not a government website and has no affiliation with the PNP, PSA, or any government agency. Figures are for information only: verify them against the agency that published them before you rely on them.

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Data sources and integrity](#data-sources-and-integrity)
- [Data visualisation](#data-visualisation)
- [Consent gate](#consent-gate)
- [Internationalisation](#internationalisation)
- [Accessibility, performance and security](#accessibility-performance-and-security)
- [Getting started](#getting-started)
- [Testing and quality assurance](#testing-and-quality-assurance)
- [Project structure](#project-structure)
- [Configuration and deployment](#configuration-and-deployment)
- [Open data](#open-data)
- [API and MCP server](#api-and-mcp-server)
- [Contributing](#contributing)
- [Licences and acknowledgements](#licences-and-acknowledgements)

## Overview

CrimeWatch collects recorded crime, police clearance and public safety figures released through the Philippine Statistics Authority by the PNP, PDEA, CHR, BJMP and DBM, with UNODC figures for international context. It checks every number against its source, keeps what was recorded apart from what was estimated or surveyed, and presents the result for the whole country and every region, with population context for every province, city and municipality.

It is a static site: fast on slow connections, installable, readable offline, and built on the open-source [BETTERGOV.PH design guidelines](https://bettergov.ph/design).

| | |
|---|---|
| **Data** | 25 registered source tables (PSA OpenSTAT and survey files, World Bank, OCHA, DOJ reports), 3 curated tiers for 2025–2026, 51 indicators, 6,067 published observations |
| **Coverage** | National, 18 regions, and 1,725 provinces, cities and municipalities (population only below the region) |
| **Site** | 3,522 static pages in English and Filipino, a REST API and an MCP server |
| **Principles** | Official sources only · missing is never zero · rates, not counts, on maps · no rankings or labels for places |

## Features

| Area | What it offers |
|---|---|
| **Homepage dashboard** | Headline national figures with zero-based sparklines that break at gaps and changes in method; the crime map with a table, plus the spread across regions and a region × year heatmap linked to it; national trends by measure (one axis each); and a year-by-year view of what is recorded: the total split into parts only when they add up, index crimes by type ranked on one baseline, published ratios as 0–100% bars marked with their earlier figure, and the stacked area over time. Every chart states its measure, source, period and coverage and has a table; a closing section says which common chart forms were left out and why. |
| **Dashboard** | One row of filters (indicator, year, comparison year) driving linked views: choropleth with region drill-down, change between two years, spread across regions, population–count–rate bubbles, and lines, heatmap or ridgeline over time. Shareable URLs; CSV and JSON export of exactly what is shown. |
| **National** | Headline figures; crime by type as a zoomable treemap and a stacked area; violence; clearance and solution efficiency; public safety; drugs; justice and jails. |
| **Latest figures** | Official 2025 releases, provisional PNP statements with a monthly calendar, PDEA's provisional 2025 year-end figures, SWS victimization surveys and independent monitoring, each in its own clearly labelled tier. |
| **Regions and places** | 18 region pages with trends and a "compared with other regions" view; 1,725 place pages with census population, and place search. |
| **Open data** | Static JSON/CSV files under `/data/v1/`, per-dataset provenance with SHA-256 hashes, and a full data quality report. |
| **API and MCP** | A read-only REST API (`/api/v1`) and an MCP server (`/mcp`) for AI assistants, both public, rate-limited and documented at `/developers/`, answering from the same files. |
| **Trust** | Every chart names its measure, source, period, coverage, update dates and method; every figure links to the official table. |

## Technology stack

| Layer | Technology | Role |
|---|---|---|
| Framework | <img src="https://cdn.simpleicons.org/astro/BC52EE" width="16" height="16" alt=""> **Astro 7** | Static site generation, file-based and i18n routing, islands architecture |
| UI | <img src="https://cdn.simpleicons.org/react/149ECA" width="16" height="16" alt=""> **React 19** | Interactive islands only: dashboard, charts, place search |
| Language | <img src="https://cdn.simpleicons.org/typescript/3178C6" width="16" height="16" alt=""> **TypeScript 5.9** (strict) | Pages, islands, data pipeline and tests |
| Styling | <img src="https://cdn.simpleicons.org/tailwindcss/06B6D4" width="16" height="16" alt=""> **Tailwind CSS 4** | BetterGov design tokens (`ed-*`) and a validated chart palette |
| Build | <img src="https://cdn.simpleicons.org/vite/646CFF" width="16" height="16" alt=""> **Vite 8** | Bundling and code splitting per island |
| Maps and charts | <img src="https://cdn.simpleicons.org/d3/F9A03C" width="16" height="16" alt=""> **d3-geo**, **topojson-client**, hand-built SVG | Map projection; every chart is dependency-free SVG/HTML on a tested statistics module |
| Icons and type | <img src="https://cdn.simpleicons.org/lucide/F56565" width="16" height="16" alt=""> **Lucide**; Inter, Figtree and JetBrains Mono (Fontsource) | BetterGov icon set and typefaces, self-hosted |
| Offline | <img src="https://cdn.simpleicons.org/pwa/5A0FC8" width="16" height="16" alt=""> **@vite-pwa/astro** (Workbox) | Service worker and web app manifests in both languages |
| Data pipeline | <img src="https://cdn.simpleicons.org/nodedotjs/5FA04E" width="16" height="16" alt=""> **Node.js ≥ 22.23**, tsx | PC-Axis parser, transforms, validation, reconciliation, publishing |
| Images | <img src="https://cdn.simpleicons.org/sharp/99CC00" width="16" height="16" alt=""> **sharp** | Favicons, app icons and sharing images from the brand artwork |
| Unit tests | <img src="https://cdn.simpleicons.org/vitest/6E9F18" width="16" height="16" alt=""> **Vitest 5** | Parser, transforms, validation, published values, statistics, translations |
| Browser tests | **Playwright 1.65**, **axe-core 4.14** | End-to-end, WCAG 2.2 AA, visual regression, cross-browser |
| Performance | <img src="https://cdn.simpleicons.org/lighthouse/F44B21" width="16" height="16" alt=""> **Lighthouse CI** | Score budgets on every push |
| CI and hosting | <img src="https://cdn.simpleicons.org/githubactions/2088FF" width="16" height="16" alt=""> **GitHub Actions**, <img src="https://cdn.simpleicons.org/vercel/000000" width="16" height="16" alt=""> **Vercel** | Build, test and weekly data refresh; static hosting with security headers |

## Architecture

```mermaid
flowchart LR
  R["data/registry/*.json<br/>sources · datasets · indicators<br/>taxonomy · regions · series breaks"] --> I["scripts/ingest.ts<br/>archive every source with<br/>URL, time and SHA-256"]
  I --> RAW[("data/raw/<br/>committed archives")]
  RAW --> B["scripts/build-data.ts<br/>parse PX → transform → validate<br/>→ reconcile → derive rates → flag"]
  C["data/curated/*.json<br/>2025–2026 tiers, every figure cited"] --> B
  B --> API[("public/data/v1/<br/>JSON · CSV · quality report")]
  B --> GEN[("src/generated/<br/>build bundle")]
  GEN --> A["Astro build<br/>3,520 static pages<br/>+ React islands"]
  API --> A
  A --> V["Vercel<br/>static hosting"]
  API --> F["api/v1.ts · api/mcp.ts<br/>Vercel functions:<br/>REST API and MCP server"]
  F --> V
```

- **Static first.** Every page is complete HTML. JavaScript loads only for islands (`client:load` for the dashboard, `client:visible` for charts), so pages stay light on slow connections.
- **Reproducible data.** Nothing in `public/data`, `public/geo` or `src/generated` is committed: it is rebuilt from the archived sources in `data/raw` on every build, offline and deterministically.
- **One dataset, three interfaces.** The site, the REST API and the MCP server all read the files in `/data/v1/`; the API and the MCP tools share one query module (`api/_lib/query.ts`), so they always return the same figures.
- **One source of truth per concern.** Indicators, crime classification, regions and changes in method live in `data/registry`; chart colours in `src/lib/viz.ts`; statistics in `src/lib/stats.ts`; brand constants in `src/lib/brand.ts`; the disclaimer version in `src/lib/disclaimer.ts`.

## Data sources and integrity

| Publisher | Origin | Content |
|---|---|---|
| Philippine Statistics Authority (OpenSTAT) | PNP CIRAS, PDEA, CHR, BJMP, DBM, PSA surveys and census | Recorded crime, crime by type, clearance and solution efficiency, kidnapping, human rights cases, violence against women and children, drug operations, jails, justice budget, SDG 16 indicators, population |
| Philippine Statistics Authority (psa.gov.ph) | 2024 National ICT Household Survey | Share of people who experienced a cybersecurity incident, reported it, or are aware of cybersecurity, by region and population group (2024); spreadsheets downloaded by hand |
| Department of Justice – Office of Cybercrime | PNP Anti-Cybercrime Group, NBI Cybercrime Division, DOJ | Cybercrime complaints received, by agency and offense (2014–2016), and PNP-ACG incidents recorded (2013–2014), transcribed by hand from the Office's reports and checked against their printed totals |
| World Bank | UNODC | Intentional homicide rate, for international context |
| OCHA (COD-AB) | NAMRIA and PSA | Regional boundaries |
| Curated tiers | PNP and PDEA statements, SWS, Dahas Project (UP TWSC) | Provisional 2025–2026 figures, victimization surveys, independent monitoring, never merged with official statistics |

Rules enforced on every build:

- **Status-aware parsing.** Every source symbol maps to a status (`ok`, `zero`, `not_applicable`, `not_available`, `not_yet_available`, `not_disaggregated`); missing is never shown as zero.
- **Reconciliation.** Totals are checked across tables, parts against wholes, cleared against recorded, and published rates against recomputed ones.
- **Series breaks.** Documented changes in method suppress comparisons across them, everywhere on the site.
- **Hand-checked regression tests** against values read from the official tables.

## Data visualisation

Each chart form answers a question the data can answer honestly. See "How the charts work" on the Methodology page and [BLUEPRINT §20](docs/BLUEPRINT.md#20-data-visualisation-november-2026).

| Chart | Where | What it shows |
|---|---|---|
| Crime map with drill-down | Homepage, dashboard | One shared map: crime rates on a light-blue (zero) to deep-red (highest region) gradient, other figures on navy classes; every region marked on the legend; region details with links to provinces and cities |
| Heatmap (ARIA grid) | Dashboard | Every region across the years with regional figures, including where a figure is missing |
| Ridgeline | Dashboard | Each region's own trend on one shared scale |
| Lines (values or indexed) | Dashboard, national, regions | National and selected regions over time, with year-on-year change |
| Diverging bars | Dashboard | Change between two chosen years; "not comparable" across a change in method |
| Distribution plot | Dashboard | Quartiles, median and named outliers among the regions |
| Bubble chart | Dashboard | Population, recorded count and rate together |
| Treemap and stacked area | National | Crime by type for any year, and how the mix changed |
| Calendar heatmap | Latest figures | Monthly provisional PNP figures, with the gaps left visible |
| Strip plots | Region pages | Where the region sits among all regions, without ranks |

Colours come from a palette checked for colour-vision deficiency, and colour is never the only cue. Every chart has a table view, works by keyboard, and turns its motion off under `prefers-reduced-motion`.

## Consent gate

Every page requires visitors to acknowledge the data disclaimer before anything else is shown.

- **Fail closed.** A script in each page's `<head>` checks for a stored acknowledgment of the current disclaimer version before anything is painted. Without one — or without JavaScript, or after a script error — the header, content and footer stay hidden (by the stylesheet and the `hidden` attribute), and only the dialog is shown.
- **Explicit consent.** A native modal dialog holds the terms in brief and in full; "Agree and continue" is enabled only once the acknowledgment box is ticked. Escape does not dismiss it, and it reopens if a browser closes it.
- **Declining** stores nothing and replaces the page with `about:blank`.
- **Tested against workarounds:** direct URLs to every page type in both languages, refresh, back and forward history, other tabs, outdated or malformed records, keyboard use and JavaScript turned off (`tests/e2e/gate.spec.ts`).
- **Privacy.** The acknowledgment (`{ version, acceptedAt }`) stays in the visitor's own browser storage and is never sent anywhere. A material change to the terms bumps `DISCLAIMER_VERSION` and asks everyone again.

> [!NOTE]
> The gate is enforced in the browser. The HTML pages and the open-data files remain static files that a non-browser client can still fetch; closing that gap would need server-side enforcement, such as Vercel Routing Middleware checking a consent cookie.

## Internationalisation

English and Filipino are equals: every page exists under `/` and `/fil/`, from one versioned catalogue (`src/i18n/en.json` and `fil.json`, plus registry translations for indicators, classification and data labels). A translation is shown only while it matches its current English; `npm run i18n:sync` withdraws stale ones automatically and regenerates the review checklist (`src/i18n/REVIEW.md`). Official names, laws and source titles stay in English and are marked `lang="en"`.

## Accessibility, performance and security

| | |
|---|---|
| **Accessibility** | WCAG 2.2 AA, checked with axe-core at 1280, 768 and 360 px on every page type and every chart view; keyboard-operable maps and charts; a table for every chart; reduced-motion support |
| **Performance** | Lighthouse 100 in performance, accessibility, best practices and SEO on mobile with simulated slow 4G (three runs each on the home page, dashboard and a region page); LCP about 1 s, CLS 0; fonts self-hosted and preloaded; islands load no data before consent |
| **Offline** | Installable PWA; core pages, the dashboard data and the map are cached on the first visit |
| **Security** | Static pages; two read-only functions for the API and MCP server with strict input validation, per-client rate limits, body size limits and no stack traces in errors; Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer and permissions policies (`vercel.json`); every outside link opens with `rel="noopener noreferrer"` |
| **Privacy** | No accounts, cookies, analytics or third-party requests; nothing about visitors is collected |

## Getting started

**Requirements:** Node.js 22.23.4 or newer (24 recommended) and npm.

```bash
git clone https://github.com/ramonloganjr/crimewatch.git
cd crimewatch
npm ci
npm run dev        # builds the data from data/raw, then serves http://localhost:4321
```

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Build the data, then start the development server |
| `npm run build` | Build the data, then the static site into `dist/` |
| `npm run preview` | Serve `dist/` |
| `npm run data:build` | Parse, validate, reconcile, derive and publish the data |
| `npm run data:ingest` | Download every registered dataset again (unchanged sources produce no diff) |
| `npm run data:refresh` | Ingest, then build the data |
| `npm run data:hf` | Build the Hugging Face dataset (Parquet, CSV, dataset card) into `dist-hf/`; see [docs/DATASET.md](docs/DATASET.md) |
| `npm run i18n:sync` | After changing English text: update the Filipino files, client catalogue and review checklist |
| `npm run icons` | Regenerate favicons, app icons and sharing images from the brand artwork |
| `npm run check` | Type-check pages, islands and scripts (`astro check`) |

## Testing and quality assurance

| Command | Suite |
|---|---|
| `npm test` | Unit and regression tests (Vitest): PX parser, transforms, validation rules, hand-checked published values, chart statistics and data, translations, disclaimer governance, and the REST API and MCP server (same figures as the files, validation, errors, limits, a real MCP client) |
| `npm run audit:site` | Every built page: broken links and anchors, blank pages, unrendered values, ARIA references, language markup, metadata, and data files against the manifest |
| `npm run test:e2e` | Browser tests (Playwright): every page type, islands, loading and error states, linked charts, the consent gate |
| `npm run test:a11y` | axe-core WCAG 2.2 AA and layout at three widths, with every chart view drawn |
| `npm run test:visual` | Screenshots of every chart at three widths against saved reference images |
| `npm run test:browsers` | The browser tests in Firefox, WebKit and iPhone-sized Safari |
| `npm run test:lighthouse` | Lighthouse CI score budgets on the built site |

Run `npm run build` before the browser suites, which test `dist/`. Install the browsers once with `npx playwright install chromium` (add `firefox webkit` for `test:browsers`). Visual reference images differ between operating systems, so they are kept per machine: create them on a known-good build with `npm run test:visual -- --update-snapshots`.

Continuous integration (`.github/workflows/ci.yml`) builds the data and the site and runs the unit tests, type check, site audit, browser and accessibility suites and Lighthouse on every push and pull request. A weekly workflow (`data-refresh.yml`) downloads the sources again and opens a pull request when anything has changed.

## Project structure

```text
data/
  registry/            sources, datasets, indicators, taxonomy, regions, series breaks
  raw/                 archived source files with provenance (committed)
  curated/             2025–2026 tiers, every figure cited
scripts/
  ingest.ts            download and archive
  build-data.ts        parse, validate, reconcile, derive, publish
  build-hf-dataset.ts  Hugging Face dataset; hf/ holds its schema, builder and card
  lib/, transforms/    PX parser, validation, per-table transforms
  audit-site.ts        built-site audit
api/
  v1.ts                REST API (/api/v1/…)
  mcp.ts               MCP server (/mcp), Streamable HTTP, stateless
  _lib/                shared queries, input schemas, data loader, HTTP and rate limits
src/
  pages/               routes in English, and pages/fil/ in Filipino
  layouts/Base.astro   document shell, metadata, consent check
  components/
    layout/            masthead, footer, consent gate, long-form layout
    ui/                BetterGov-style building blocks
    data/              server-rendered data sections and charts
    islands/           Dashboard, HomeMap, ChoroplethMap, TrendChart, CrimeMix, PlaceSearch
    charts/            chart frame, heatmap, ridgeline, change bars, distribution, bubble
  lib/                 data access, map data and colour scales, formatting, statistics, colours, brand, disclaimer
  i18n/                catalogues, sync and review tooling
  styles/global.css    design tokens and base styles
tests/                 unit (Vitest), e2e/, a11y/ and visual/ (Playwright)
docs/BLUEPRINT.md      development blueprint
docs/DATASET.md        Hugging Face dataset: build, checks, releases
```

## Configuration and deployment

| Variable | Purpose |
|---|---|
| `SITE_URL` | Canonical URL for the sitemap, canonical links and Open Graph tags (default `https://crimewatch.bettergov.ph`) |
| `CRIMEWATCH_DATA_DIR` | API and MCP only: read the published files from a folder (for tests and local runs) instead of fetching them from `SITE_URL` |
| `PUBLIC_REPO_URL` | Repository URL for the footer's GitHub link and the "report an error" link (default in `src/lib/brand.ts`) |

The pages are plain static files and can be deployed to any static host; the API and MCP server are two Vercel functions in `api/`. `vercel.json` sets the build command, output directory, trailing-slash redirects (which leave `/api` and `/mcp` alone), the `/mcp` and `/api/v1/…` rewrites, security headers and cache rules. A full build takes about a minute.

## Open data

All published figures are available without the site:

- `/data/v1/observations.csv` and `.json`: every observation with its status, flags, dataset and source URL
- `/data/v1/datasets/*.csv` and `*.json`: one file per source table
- `/data/v1/curated/*.csv`: the 2025–2026 tiers
- `/data/v1/manifest.json` and `quality.json`: what was published, and every data quality finding

The same data is packaged for [Hugging Face](https://huggingface.co/docs/hub/datasets) with `npm run data:hf`: seventeen keyed tables in Parquet and CSV (every figure in long format, with its indicator, geography, source dataset, status and flags), a Frictionless Data Package descriptor, checksums and a dataset card covering sources, methods, limitations and licensing. Every figure is checked against the published files before anything is written. See [docs/DATASET.md](docs/DATASET.md).

## API and MCP server

Full reference, client setup and examples: [`/developers/`](https://crimewatch.bettergov.ph/developers/) · [OpenAPI 3.1](https://crimewatch.bettergov.ph/openapi.json) · [llms.txt](https://crimewatch.bettergov.ph/llms.txt).

**REST API**, `https://crimewatch.bettergov.ph/api/v1/`: read-only, no key, JSON or CSV. Endpoints: `indicators`, `indicators/{id}`, `regions`, `observations`, `trend`, `compare`, `places`, `datasets`, `datasets/{id}`, `quality`, `provisional`, `health`.

```bash
curl "https://crimewatch.bettergov.ph/api/v1/trend?indicator=poi_index_rate&geo=central-visayas"
```

**MCP server**, `https://crimewatch.bettergov.ph/mcp`: Streamable HTTP, stateless, no sign-in. Ten read-only tools (`list_indicators`, `get_indicator`, `list_regions`, `get_observations`, `get_trend`, `compare_regions`, `search_places`, `get_sources`, `get_quality_issues`, `get_provisional_figures`), three resources and one prompt. The server's instructions carry the reading notes (recorded crime is not all crime, compare rates, missing is not zero, no comparisons across changes in method, no rankings).

```bash
claude mcp add --transport http crimewatch https://crimewatch.bettergov.ph/mcp
```

| | REST API | MCP server | Static files |
|---|---|---|---|
| Limit per client | 120 requests a minute | 60 requests a minute | none |
| Caching | 1 h at the edge, `ETag` / `304` | none | 1 h, offline in the PWA |
| Errors | `{ error: { code, message, details } }` | JSON-RPC | — |

Every response carries the attribution, licence and disclaimer. Inputs are validated against strict schemas shared by both interfaces (`api/_lib/schemas.ts`); unknown parameters are refused. `/api/v1` is stable: additions only, and a breaking change would get `/api/v2`. The static files are unchanged.

## Contributing

Corrections and improvements are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: it sets the data rules (official sources only, never impute, missing is not zero, keep measures apart) and the editorial rules (plain language, no rankings or labels for places). To report a wrong figure, open an issue with the page address, the figure shown and a link to the official source.

## Licences and acknowledgements

- **Code:** [MIT](LICENSE).
- **Figures computed by this project** (flag `derived`): CC BY 4.0.
- **Source figures** remain subject to their publishers' terms; cite the agency named on each dataset.
- **Design:** the [BETTERGOV.PH design guidelines](https://bettergov.ph/design) (MIT).
- **Boundaries:** NAMRIA and PSA via OCHA COD-AB (CC BY-IGO); TopoJSON build by faeldon/philippines-json-maps (MIT).

<div align="center">
<br>
<a href="https://bettergov.ph/"><img src="src/assets/brand/bettergov-logo.svg" alt="BetterGov.PH" height="28"></a>
<br>
<sub>A civic technology project of BetterGov.PH. Not a government website.</sub>
</div>
