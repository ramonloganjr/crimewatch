/**
 * llms.txt (https://llmstxt.org): a short, plain guide for language models
 * and the tools that read on their behalf, pointing to the API, the MCP
 * server and the rules for reading the figures.
 */
import type { APIRoute } from 'astro';
import { API_URL, ATTRIBUTION, DISCLAIMER, DOCS_URL, MCP_URL, READING_NOTES, SITE_ORIGIN } from '../../api/_lib/meta';

export const GET: APIRoute = () =>
  new Response(
    [
      `# ${ATTRIBUTION}`,
      '',
      '> Official Philippine crime and public-safety statistics (PNP figures as published by the PSA, and related agency data), by region and year, in English and Filipino, with every source cited. Independent and nonpartisan; not a government website.',
      '',
      DISCLAIMER,
      '',
      '## How to read the figures',
      '',
      ...READING_NOTES.map(n => `- ${n}`),
      '',
      '## Data access',
      '',
      `- [MCP server](${MCP_URL}): Streamable HTTP, read-only, no sign-in. Tools: list_indicators, get_indicator, list_regions, get_observations, get_trend, compare_regions, search_places, get_sources, get_quality_issues, get_provisional_figures.`,
      `- [REST API](${API_URL}/): JSON or CSV, no key. Reference: [OpenAPI](${SITE_ORIGIN}/openapi.json).`,
      `- [Developer guide](${DOCS_URL}): setup for Claude, VS Code, Cursor and other clients; limits, errors and versions.`,
      `- [Open data files](${SITE_ORIGIN}/data/): every dataset as JSON and CSV under ${SITE_ORIGIN}/data/v1/.`,
      '',
      '## Pages',
      '',
      `- [Dashboard](${SITE_ORIGIN}/dashboard/): national and regional figures, charts and map.`,
      `- [Cybercrime](${SITE_ORIGIN}/cybercrime/): the PSA's 2024 survey of cybersecurity incidents and DOJ counts of cybercrime complaints, 2013–2016.`,
      `- [Methodology](${SITE_ORIGIN}/methodology/): definitions, computations and how to read crime statistics.`,
      `- [Sources](${SITE_ORIGIN}/sources/): every source agency and table.`,
      `- [Disclaimer](${SITE_ORIGIN}/disclaimer/): terms of use.`,
      `- [Filipino edition](${SITE_ORIGIN}/fil/)`,
      '',
    ].join('\n'),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } }
  );
