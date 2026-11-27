# CrimeWatch

Open, nonpartisan public safety statistics for the Philippines — every figure traced to an official source.

CrimeWatch collects recorded crime, police clearance and public safety figures published by the PNP, PSA, PDEA and CHR (and UNODC for international context), checks them, and presents them for the whole country, every region, and — with population and regional context — every province, city and municipality. It is static, fast on slow connections, works offline, and follows the open-source [BETTERGOV.PH design guidelines](https://bettergov.ph/design).

> **CrimeWatch by BetterGov.PH** is an independent, open-source civic project. It is not a government website and has no affiliation with the PNP, PSA, or any government agency.

Every page is published in **English and Filipino** (`/fil/`).

- **Development blueprint:** [docs/BLUEPRINT.md](docs/BLUEPRINT.md) — concept, architecture, schema, methodology, design, privacy, roadmap, QA and operations.
- **Methodology for readers:** `/methodology/` on the site.

## What is in the MVP

| | |
|---|---|
| Data | 15 official datasets, 5,520 published observations, 1,725 places, regional boundaries |
| Pages | Home, dashboard, national, latest figures, 18 regions, 1,725 places, open data, sources, methodology, classification, about, privacy, accessibility — each in English and Filipino |
| Dashboard | Choropleth (rates only), region table, up to 4-region trend comparison, CSV/JSON export, shareable URLs |
| Open data | Static JSON/CSV API under `/data/v1/`, per-dataset provenance with SHA-256, full quality report |
| Quality | Status-aware parsing (missing ≠ zero), cross-table reconciliation, rate consistency checks, series-break handling, 40 tests |
| Platform | Astro 7 static build, React islands, Tailwind 4 with BetterGov tokens, PWA/offline, sitemap, JSON-LD |

## Quick start

Requires Node.js 22.23.4 or newer (24 recommended).

```bash
npm ci
npm run dev          # builds data from data/raw, then starts http://localhost:4321
npm test             # unit and regression tests (run `npm run data:build` first)
npm run build        # data build + static site into dist/
npm run preview      # serve dist/
npm run audit:site   # every page in dist/: broken links, blank pages, unrendered values; data files vs manifest
npm run audit:links  # the same, and also requests every outside link
npm run test:e2e     # browser smoke tests: islands load; loading, empty and error states
npm run test:a11y    # axe-core, layout and keyboard checks on dist/ (run `npx playwright install chromium` once)
npm run test:lighthouse  # Lighthouse CI budgets on dist/ (needs Chrome)
npm run i18n:sync    # after changing English text: updates the Filipino files, client catalogue and src/i18n/REVIEW.md
npm run icons        # after changing the logo artwork in crime-watch-logo/: regenerates favicon, app icons, sharing images
```

### Refreshing data from the official sources

```bash
npm run data:ingest  # downloads every registered dataset; unchanged sources produce no diff
npm run data:build   # parse, validate, reconcile, derive, publish
```

In production this runs weekly in GitHub Actions (`.github/workflows/data-refresh.yml`) and opens a pull request for review whenever a source changes.

## How the data flows

```
data/registry/*.json      what to fetch, what each indicator means, crime taxonomy, regions, method changes
        │
scripts/ingest.ts         → data/raw/**            byte-for-byte archives + provenance (URL, time, SHA-256)
        │
scripts/build-data.ts     parse PX → transform → validate → reconcile → derive rates → flag
        │
public/data/v1/**         static API and downloads        src/generated/*   bundle for page generation
public/geo/**             map geometry
```

Nothing in `public/data`, `public/geo` or `src/generated` is committed — it is rebuilt from `data/raw` on every build.

## Project layout

```
data/registry/        sources, datasets, indicators, taxonomy, regions, series breaks
data/raw/             archived source files and provenance (committed)
scripts/              ingest, PX parser, transforms, validation, build, icon generation
src/components/ui/    BetterGov-style components (Container, Eyebrow, Flag, Button, Card, Notice, StatTile…)
src/components/layout Masthead, PageMasthead, Footer, Logo
src/components/islands Dashboard, ChoroplethMap, TrendChart, PlaceSearch (React)
src/pages/            routes
tests/                Vitest suites
docs/BLUEPRINT.md     development blueprint
```

## Adding a dataset

1. Add it to `data/registry/datasets.json`.
2. Write a transform with an explicit label map in `scripts/transforms/` and register it.
3. Define its indicators (with caveats) in `data/registry/indicators.json`.
4. Run `npm run data:ingest -- <dataset-id>` and `npm run data:build`; read the quality output.
5. Add hand-checked values to `tests/published.test.ts`.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Configuration

| Variable | Purpose |
|---|---|
| `SITE_URL` | Canonical site URL for sitemap, canonical and Open Graph tags |
| `PUBLIC_REPO_URL` | Public repository URL for the footer's GitHub link and the "report an error" issue link. Defaults to `https://github.com/ramonloganjr/crimewatch` (`src/lib/brand.ts`). |

## Licences

- Code: [MIT](LICENSE).
- Figures computed by this project (flag `derived`): CC BY 4.0.
- Source figures remain subject to their publishers' terms; cite the agency named on each dataset.
- Visual design follows the BETTERGOV.PH design guidelines (MIT).
- Boundaries: NAMRIA and PSA via OCHA COD-AB (CC BY-IGO); TopoJSON build by faeldon/philippines-json-maps (MIT).
