/**
 * The CrimeWatch MCP server: read-only tools over the same queries as the
 * REST API (api/_lib/query.ts), so an AI assistant and a script calling
 * /api/v1 always get the same figures, statuses, caveats and sources.
 *
 * Stateless: a fresh server answers each HTTP request (api/mcp.ts).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ATTRIBUTION, API_URL, DISCLAIMER, DOCS_URL, LICENSE, MCP_VERSION, READING_NOTES, SITE_ORIGIN, responseMeta } from './meta.js';
import { mcp } from './schemas.js';
import { getStore, type Store } from './store.js';
import { compareRegions, getIndicator, getObservations, getTrend, listDatasets, listIndicators, listRegions, provisional, qualityIssues, searchPlaces } from './query.js';
import { toApiError } from './http.js';

/** Rows per call when the client does not ask: enough to read, small enough for a context window. */
const MCP_DEFAULT_ROWS = 200;

export const INSTRUCTIONS = [
  `${ATTRIBUTION}: official Philippine crime and public-safety statistics (PNP figures as published by the PSA, and related agency data), by region and year, with every source cited.`,
  'Start with list_indicators to find an indicator id, then get_trend (one place over time), compare_regions (every region in one year) or get_observations (raw rows).',
  'How to read the figures:',
  ...READING_NOTES.map(n => `- ${n}`),
  'Cite the agency and dataset named in each result, mention the caveats that come with it, and link to the source.',
  `Disclaimer: ${DISCLAIMER}`,
].join('\n');

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** Text for models that read text, structured content for clients that read JSON. Same object. */
function ok(data: unknown, store: Store): CallToolResult {
  const payload = { data, meta: responseMeta(store) };
  return { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload };
}

function fail(err: unknown): CallToolResult {
  const e = toApiError(err);
  if (e.code === 'internal_error') console.error('[mcp]', err instanceof Error ? `${err.name}: ${err.message}` : err);
  const text = [e.message, e.hint, e.details ? JSON.stringify(e.details) : ''].filter(Boolean).join(' ');
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Runs a query against the current data and wraps the result or the error. */
const run =
  <A>(query: (store: Store, args: A) => unknown) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      const store = await getStore();
      return ok(query(store, args), store);
    } catch (err) {
      return fail(err);
    }
  };

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'crimewatch', title: 'CrimeWatch', version: MCP_VERSION, websiteUrl: SITE_ORIGIN },
    { instructions: INSTRUCTIONS, capabilities: { tools: {}, resources: {}, prompts: {} } }
  );

  server.registerTool(
    'list_indicators',
    {
      title: 'List indicators',
      description:
        'Every published indicator (crime volume, index crime rate, clearance and solution efficiency, perception surveys, cybercrime surveys and complaints, jails, spending, …) with its unit, what it counts, and the years and places it covers. Filter by theme or keep only regional or mappable ones.',
      inputSchema: mcp.listIndicators,
      annotations: { title: 'List indicators', ...READ_ONLY },
    },
    run((s, a) => listIndicators(s, a))
  );

  server.registerTool(
    'get_indicator',
    {
      title: 'Describe an indicator',
      description: 'One indicator in full: definition, caveat, formula if computed, coverage, breakdowns (e.g. crime types), documented changes in method, and its sources.',
      inputSchema: mcp.getIndicator,
      annotations: { title: 'Describe an indicator', ...READ_ONLY },
    },
    run((s, a) => getIndicator(s, a.indicator))
  );

  server.registerTool(
    'list_regions',
    {
      title: 'List regions',
      description: 'The 18 regions with their PSGC codes, slugs and short names (e.g. NCR, Region VII), plus PH for the whole country. Use these as the geo argument.',
      annotations: { title: 'List regions', ...READ_ONLY },
    },
    run(s => listRegions(s))
  );

  server.registerTool(
    'get_observations',
    {
      title: 'Get observations',
      description: `Raw published values for one indicator, filtered by place, year range and breakdown. Missing values are kept with their status (never zero). Paged: ${MCP_DEFAULT_ROWS} rows by default; follow next_offset for more.`,
      inputSchema: mcp.getObservations,
      annotations: { title: 'Get observations', ...READ_ONLY },
    },
    run((s, a) => getObservations(s, { ...a, limit: a.limit ?? MCP_DEFAULT_ROWS }))
  );

  server.registerTool(
    'get_trend',
    {
      title: 'Trend over time',
      description:
        'One place (default: the whole country) over every published year, with the change from each previous year. Change is not computed across a documented change in method.',
      inputSchema: mcp.getTrend,
      annotations: { title: 'Trend over time', ...READ_ONLY },
    },
    run((s, a) => getTrend(s, a))
  );

  server.registerTool(
    'compare_regions',
    {
      title: 'Compare regions',
      description:
        'Every region in one year (default: the latest with regional figures) with the national figure, the spread (quartiles) and each region’s change from the previous year. Regions are listed in geographic order, not ranked. Prefer rates (per 100,000) to counts.',
      inputSchema: mcp.compareRegions,
      annotations: { title: 'Compare regions', ...READ_ONLY },
    },
    run((s, a) => compareRegions(s, a))
  );

  server.registerTool(
    'search_places',
    {
      title: 'Search places',
      description:
        'Find a province, city or municipality by name and the region it belongs to, with its 2024 census population. Official crime figures are not published below the region: use the region for crime figures.',
      inputSchema: mcp.searchPlaces,
      annotations: { title: 'Search places', ...READ_ONLY },
    },
    run((s, a) => searchPlaces(s, a))
  );

  server.registerTool(
    'get_sources',
    {
      title: 'Sources and provenance',
      description: 'The source datasets: publisher, table, official link, when the source last updated it, when CrimeWatch retrieved it, and a SHA-256 of the retrieved file. Give an id for one dataset.',
      inputSchema: mcp.getDataset,
      annotations: { title: 'Sources and provenance', ...READ_ONLY },
    },
    run((s, a) => listDatasets(s, a.id))
  );

  server.registerTool(
    'get_quality_issues',
    {
      title: 'Data quality notes',
      description: 'The automatic checks run on every build: large changes, regional sums, rate consistency, conflicting reports and how each was read. Check these before drawing conclusions.',
      inputSchema: mcp.qualityIssues,
      annotations: { title: 'Data quality notes', ...READ_ONLY },
    },
    run((s, a) => qualityIssues(s, a))
  );

  server.registerTool(
    'get_provisional_figures',
    {
      title: 'Provisional 2025–2026 figures',
      description:
        'PNP press statements, PDEA year-end statements on anti-drug operations and arrests, SWS surveys and Dahas Project counts for 2025–2026. NOT official statistics: a separate tier, never to be merged or compared directly with the official series; some are contradicted by later reports (flagged). crossChecks shows how earlier statements compared with the official tables.',
      annotations: { title: 'Provisional figures', ...READ_ONLY },
    },
    run(s => provisional(s))
  );

  /* ---------------------------------------------------------- resources */

  server.registerResource(
    'about',
    'crimewatch://about',
    { title: 'About CrimeWatch data', description: 'Terms, licence, how to read and cite the figures.', mimeType: 'text/markdown' },
    async (uri): Promise<ReadResourceResult> => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: [
            `# ${ATTRIBUTION}`,
            '',
            DISCLAIMER,
            '',
            '## How to read the figures',
            ...READING_NOTES.map(n => `- ${n}`),
            '',
            '## Licence',
            LICENSE,
            '',
            '## Cite',
            `Name the agency and dataset given with each figure, then: "via ${ATTRIBUTION}, ${SITE_ORIGIN}".`,
            '',
            '## Also available',
            `- REST API: ${API_URL}`,
            `- Static files: ${SITE_ORIGIN}/data/v1/`,
            `- Documentation: ${DOCS_URL}`,
          ].join('\n'),
        },
      ],
    })
  );

  const jsonResource = (name: string, uriPath: string, title: string, description: string, read: (s: Store) => unknown) =>
    server.registerResource(name, `crimewatch://${uriPath}`, { title, description, mimeType: 'application/json' }, async (uri): Promise<ReadResourceResult> => {
      const store = await getStore();
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ data: read(store), meta: responseMeta(store) }) }] };
    });
  jsonResource('indicators', 'indicators', 'Indicators', 'Every indicator with its unit and coverage.', s => listIndicators(s));
  jsonResource('regions', 'regions', 'Regions', 'The regions and their codes.', s => listRegions(s));

  /* ------------------------------------------------------------ prompt */

  server.registerPrompt(
    'explain_indicator',
    {
      title: 'Explain an indicator for a place',
      description: 'A careful, cited summary of one indicator for one place, following the reading notes.',
      argsSchema: {
        indicator: z.string().describe('Indicator id, e.g. poi_index_rate.'),
        geo: z.string().optional().describe('PH or a region (default PH).'),
      },
    },
    ({ indicator, geo }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Using the CrimeWatch tools, explain "${indicator}" for ${geo || 'the Philippines (PH)'}.`,
              '1. Call get_indicator for its definition, caveat and changes in method.',
              `2. Call get_trend with geo "${geo || 'PH'}".`,
              '3. If it is published by region, call compare_regions for the latest year to give context, without ranking.',
              'Then write a short, neutral summary: what is counted, the latest value and year, how it changed (only where comparable), and the caveats. Cite the agency and dataset with links. Follow the server’s reading notes.',
            ].join('\n'),
          },
        },
      ],
    })
  );

  return server;
}
