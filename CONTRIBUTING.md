# Contributing

Thank you for helping make Philippine public safety data easier to understand. A few rules keep the platform trustworthy.

## Data rules (non-negotiable)

1. **Official, verifiable sources only.** Every dataset must come from a named publisher with a stable URL or API, and be archived through `npm run data:ingest`.
2. **Never invent, estimate or impute crime figures.** Derived rates are allowed only from published counts and PSA census population, with the formula documented in `indicators.json`.
3. **Missing is not zero.** Map every source symbol to a status using the table's own notes. If a symbol is undefined, the build stops — do not work around it.
4. **Keep measures apart.** Reported incidents, clearances, arrests, complaints, prosecutions and convictions get different `measure` values and are never summed together. Quasi-offenses and non-criminal matters are never added to crime totals.
5. **Document method changes** in `data/registry/series-breaks.json` with the source of the information.
6. **Hand-check new figures.** Add at least three values read directly from the source table to `tests/published.test.ts`.
7. **Privacy.** Nothing below the regional level unless a small-area suppression rule is applied; never publish names, case details or incident locations.

## Editorial rules

- Plain language, calm tone. No "dangerous", "crime-ridden", "safest" or "hotspot" for places.
- No commentary attributing trends to any official, administration or party.
- Regions in geographic order by default; no rankings; raw counts never on maps.
- Follow the BETTERGOV.PH design guidelines; do not add colours outside the tokens in `src/styles/global.css`. Red is reserved for urgent alerts and for the top of the crime-rate map gradient (`src/lib/map-scale.ts`); use those scales, never ad-hoc colours, for maps.

## Workflow

1. Open an issue describing the change (for data: link the official source).
2. Branch, make the change, run `npm run data:build && npm test && npx astro check && npx astro build`, then `npm run test:a11y` for changes to pages or components.
3. Open a pull request. Data and methodology changes need review from a second maintainer.

## Reporting a wrong figure

Open an issue with the page address, the figure shown, and a link to the official source showing the correct value.

## Text and translations

- Never write user-facing text in a page or component: add a key to `src/i18n/en.json` and use `t()` (or `html()` for text with links). Sentences with numbers are templates with `{placeholders}` filled from the data.
- Run `npm run i18n:sync` after changing English text. It withdraws any Filipino translation whose English changed and updates `src/i18n/REVIEW.md`; add or update the Filipino in `src/i18n/fil.json` (status `translated`), then a native speaker sets `reviewed`.
- Official names (agencies, laws, table titles) stay as published. Follow the glossary in `src/i18n/REVIEW.md` for statistical and legal terms.
- `npm run audit:site` fails if a `/fil/` page shows English prose outside an element marked `lang="en"`.

## Changing the data disclaimer

The terms shown in the disclaimer dialog and on `/disclaimer/` are versioned. If you change their English (`disclaimer.*`, `gate.intro`, `gate.point.*`, `gate.checkbox` in `src/i18n/en.json`), `npm test` fails until you decide:

- **Material change** (what users agree to changes): set `DISCLAIMER_VERSION` in `src/lib/disclaimer.ts` to the date it takes effect. Every visitor is asked to acknowledge again.
- **Not material** (typo, clearer wording): keep the version.

Either way, copy the new fingerprint the test prints into `DISCLAIMER_TEXT_SHA256`, and update the Filipino translation.

