/**
 * Fixed facts about the public API and MCP server: versions, addresses,
 * licence and the terms every response carries. One place, so the REST API,
 * the MCP server and the documentation never disagree.
 */

/** Version of the query API (/api/v1). Additive changes keep it; a breaking change gets /api/v2. */
export const API_VERSION = '1.0.0';
/** Version of the MCP server's tools and resources. */
export const MCP_VERSION = '1.0.0';

/** The public site. SITE_URL is set in Vercel; the default is production. */
export const SITE_ORIGIN = (process.env.SITE_URL || 'https://crimewatch.bettergov.ph').replace(/\/+$/, '');
export const DOCS_URL = `${SITE_ORIGIN}/developers/`;
export const MCP_URL = `${SITE_ORIGIN}/mcp`;
export const API_URL = `${SITE_ORIGIN}/api/v1`;

export const ATTRIBUTION = 'CrimeWatch by BetterGov.PH';

export const LICENSE =
  'Figures are reproduced from public sources and remain subject to their publishers’ terms; cite the agency named on each dataset. Figures computed by CrimeWatch (flag "derived") are CC BY 4.0. Code: MIT.';

/** The terms of use, in short. The full text: /disclaimer/. */
export const DISCLAIMER =
  'For information only. CrimeWatch by BetterGov.PH is an independent, nonpartisan civic project, not a government website, and is not affiliated with the PNP, PSA or any government agency. Figures are recorded incidents as published by the agencies named, not all crime; they describe areas, not the safety of any place or person. Verify every figure against its official source before relying on it, cite that source, and never use the data to label communities or identify individuals. Provided without warranty.';

/** How to read the figures; shown to AI clients as server instructions. */
export const READING_NOTES = [
  'Recorded crime is not all crime: these are incidents reported to and recorded by the police.',
  'Compare rates per 100,000 people, not counts, across areas of different size.',
  'A missing figure has a status (not_available, not_disaggregated, …); it is never zero.',
  'Do not compare values across a documented change in method (series breaks are listed with each indicator).',
  'Official crime figures stop at the region. Provinces, cities and municipalities have population figures only.',
  'Provisional 2025–2026 statements, surveys and independent counts are a separate tier and are never merged with official statistics.',
  'Cybercrime figures are of two kinds that are never added or compared: PSA survey estimates of the share of people who experienced an incident (2024), and complaints received by law enforcement as published by the DOJ Office of Cybercrime (2013–2016).',
  'Do not rank, label or call places safe or dangerous.',
];

/** What every response carries alongside the figures. */
export function responseMeta(store: { dataVersion: string; generatedAt: string } | null) {
  return {
    attribution: ATTRIBUTION,
    api_version: API_VERSION,
    ...(store ? { data_version: store.dataVersion, data_generated_at: store.generatedAt } : {}),
    license: LICENSE,
    disclaimer: DISCLAIMER,
    docs: DOCS_URL,
  };
}
