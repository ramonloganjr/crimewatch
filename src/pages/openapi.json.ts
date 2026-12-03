/**
 * OpenAPI 3.1 description of the REST API (/api/v1), generated at build time
 * from the same input schemas the endpoints validate with, so the reference
 * and the behaviour cannot drift apart.
 */
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { API_URL, API_VERSION, ATTRIBUTION, DISCLAIMER, DOCS_URL, LICENSE, MCP_URL, SITE_ORIGIN } from '../../api/_lib/meta';
import { REST_LIMIT } from '../../api/_lib/limits';
import { CompareQuery, DatasetsQuery, IndicatorsQuery, ObservationsQuery, PlacesQuery, QualityQuery, TrendQuery } from '../../api/_lib/schemas';

type Shape = Record<string, z.ZodType>;
const BOOLEAN_PARAMS = new Set(['include_missing', 'mappable', 'regional']);
const INTEGER_PARAMS = new Set(['limit', 'offset']);

/** Query parameters from a strict zod object. */
function parameters(shape: Shape, extra: object[] = []) {
  return [
    ...Object.entries(shape).map(([name, field]) => {
      const optional = field.safeParse(undefined).success;
      let schema: Record<string, unknown> = z.toJSONSchema(field, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
      delete schema.$schema;
      if (BOOLEAN_PARAMS.has(name)) schema = { type: 'boolean' };
      if (INTEGER_PARAMS.has(name)) schema = { ...schema, type: 'integer' };
      const description = (field.description ?? (field as unknown as { unwrap?: () => z.ZodType }).unwrap?.()?.description) as string | undefined;
      return { name, in: 'query', required: !optional, ...(description ? { description } : {}), schema };
    }),
    ...extra,
  ];
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description: string, data: object = { type: 'object' }) => ({
  description,
  headers: { ETag: { schema: { type: 'string' } }, 'RateLimit-Remaining': { $ref: '#/components/headers/RateLimitRemaining' } },
  content: { 'application/json': { schema: { type: 'object', required: ['data', 'meta'], properties: { data, meta: ref('Meta') } } } },
});
const errors = (...codes: number[]) =>
  Object.fromEntries(codes.map(c => [String(c), { $ref: `#/components/responses/${({ 400: 'InvalidParameters', 404: 'NotFound', 429: 'RateLimited', 503: 'DataUnavailable' } as Record<number, string>)[c]}` }]));
const common = errors(400, 429, 503);
const get = (summary: string, description: string, params: object[], response: object, tag: string, extraErrors: object = {}) => ({
  get: { tags: [tag], summary, description, parameters: params, responses: { '200': response, '304': { description: 'Not modified (If-None-Match matched the ETag).' }, ...common, ...extraErrors } },
});
const idParam = (name: string, description: string) => ({ name, in: 'path', required: true, description, schema: { type: 'string', pattern: '^[a-z0-9_-]{2,60}$' } });

export const GET: APIRoute = () => {
  const doc = {
    openapi: '3.1.0',
    info: {
      title: 'CrimeWatch API',
      version: API_VERSION,
      summary: 'Official Philippine crime and public-safety statistics, by region and year, with every source cited.',
      description: [
        `${ATTRIBUTION}. Read-only, free, no key. Every success is { data, meta }; meta carries the attribution, licence and disclaimer.`,
        '',
        `Limit: ${REST_LIMIT.limit} requests per minute per client (RateLimit-* headers; 429 with Retry-After beyond it). Cached responses do not count. Bulk data: ${SITE_ORIGIN}/data/v1/. MCP server for AI assistants: ${MCP_URL}.`,
        '',
        `Licence: ${LICENSE}`,
        '',
        `Disclaimer: ${DISCLAIMER}`,
      ].join('\n'),
      license: { name: 'Source terms apply; derived figures CC BY 4.0; code MIT', url: `${SITE_ORIGIN}/disclaimer/` },
      termsOfService: `${SITE_ORIGIN}/disclaimer/`,
      contact: { name: 'CrimeWatch', url: `${SITE_ORIGIN}/about/#corrections` },
    },
    externalDocs: { description: 'Developer guide', url: DOCS_URL },
    servers: [{ url: API_URL }],
    tags: [
      { name: 'Figures', description: 'Published values and summaries of them.' },
      { name: 'Reference', description: 'Indicators, regions, places and sources.' },
      { name: 'Service', description: 'Status and index.' },
    ],
    paths: {
      '/': get('Index', 'Every endpoint, with links to the docs and the MCP server.', [], ok('The index.'), 'Service'),
      '/health': get('Status', 'Service status and the data version being served. Not cached.', [], ok('Status.'), 'Service'),
      '/indicators': get('List indicators', 'Every indicator with its unit and coverage.', parameters(IndicatorsQuery.shape as Shape), ok('Indicators.', { type: 'array', items: ref('IndicatorSummary') }), 'Reference'),
      '/indicators/{id}': get('Describe an indicator', 'Definition, caveat, breakdowns, changes in method and sources.', [idParam('id', 'Indicator id, e.g. poi_index_rate.')], ok('The indicator.'), 'Reference', errors(404)),
      '/regions': get('List regions', 'The 18 regions with their codes, and PH for the country.', [], ok('Regions.'), 'Reference'),
      '/observations': get(
        'Get observations',
        'Published values for one indicator, filtered and paged. Missing values keep their status and are never zero. format=csv returns CSV with the same columns.',
        parameters(ObservationsQuery.shape as Shape, [{ name: 'format', in: 'query', required: false, description: 'json (default) or csv.', schema: { type: 'string', enum: ['json', 'csv'] } }]),
        {
          ...ok('A page of observations.', {
            type: 'object',
            properties: {
              indicator: { type: 'object' },
              total: { type: 'integer' },
              offset: { type: 'integer' },
              limit: { type: 'integer' },
              next_offset: { type: ['integer', 'null'] },
              observations: { type: 'array', items: ref('Observation') },
              series_breaks: { type: 'array', items: { type: 'object' } },
              sources: { type: 'array', items: { type: 'object' } },
            },
          }),
        },
        'Figures',
        errors(404)
      ),
      '/trend': get('Trend over time', 'One place over every published year, with the change from each previous year (never across a change in method).', parameters(TrendQuery.shape as Shape), ok('The series.'), 'Figures', errors(404)),
      '/compare': get('Compare regions', 'Every region in one year with the national figure, quartiles and change from the previous year. Geographic order, not ranked.', parameters(CompareQuery.shape as Shape), ok('The comparison.'), 'Figures', errors(404)),
      '/places': get('Search places', 'Provinces, cities and municipalities with their region and 2024 population. Crime figures are published by region only.', parameters(PlacesQuery.shape as Shape), ok('Matching places.'), 'Reference', errors(404)),
      '/datasets': get('List source datasets', 'Every source dataset with provenance (publisher, link, retrieval date, SHA-256).', parameters(DatasetsQuery.shape as Shape), ok('Datasets.'), 'Reference', errors(404)),
      '/datasets/{id}': get('Describe a source dataset', 'One source dataset with provenance.', [idParam('id', 'Dataset id, e.g. psy-17-1.')], ok('The dataset.'), 'Reference', errors(404)),
      '/quality': get('Data quality notes', 'Notes from the automatic checks run on every build.', parameters(QualityQuery.shape as Shape), ok('Quality notes.'), 'Reference', errors(404)),
      '/provisional': get('Provisional figures', 'Provisional 2025–2026 statements, surveys and independent counts: not official statistics, never merged with them.', [], ok('The provisional tier.'), 'Figures'),
    },
    components: {
      headers: {
        RateLimitRemaining: { description: 'Requests left in the current window.', schema: { type: 'integer' } },
      },
      schemas: {
        Meta: {
          type: 'object',
          required: ['attribution', 'api_version', 'license', 'disclaimer', 'docs'],
          properties: {
            attribution: { type: 'string', example: ATTRIBUTION },
            api_version: { type: 'string', example: API_VERSION },
            data_version: { type: 'string' },
            data_generated_at: { type: 'string', format: 'date-time' },
            license: { type: 'string' },
            disclaimer: { type: 'string' },
            docs: { type: 'string', format: 'uri' },
          },
        },
        IndicatorSummary: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            unit: { type: 'string', enum: ['count', 'percent', 'per100k', 'per100k-month', 'persons'] },
            measure: { type: 'string' },
            group: { type: 'string' },
            mappable: { type: 'boolean', description: 'May be compared across regions (rates and percentages).' },
            coverage: { type: 'object', properties: { years: { type: 'array', items: { type: 'string' } }, national: { type: 'boolean' }, regional_years: { type: 'array', items: { type: 'string' } } } },
          },
        },
        Observation: {
          type: 'object',
          required: ['indicator', 'geo', 'period', 'value', 'status', 'dataset'],
          properties: {
            indicator: { type: 'string' },
            breakdown: { type: 'string' },
            breakdown_label: { type: 'string' },
            geo: { type: 'string', description: 'PH or a 10-digit PSGC region code.' },
            geo_name: { type: 'string' },
            period: { type: 'string', example: '2024' },
            value: { type: ['number', 'null'], description: 'null when there is no figure; see status.' },
            unit: { type: 'string' },
            status: { type: 'string', enum: ['ok', 'zero', 'not_applicable', 'not_available', 'not_yet_available', 'not_disaggregated'] },
            flags: { type: 'array', items: { type: 'string' } },
            source_symbol: { type: 'string', description: 'The symbol the source printed in place of a value.' },
            dataset: { type: 'string' },
            source_url: { type: ['string', 'null'], format: 'uri' },
          },
        },
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', enum: ['invalid_parameters', 'not_found', 'method_not_allowed', 'rate_limited', 'data_unavailable', 'internal_error'] },
                message: { type: 'string' },
                details: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, problem: { type: 'string' } } } },
                hint: { type: 'string' },
                request_id: { type: 'string' },
              },
            },
            meta: ref('Meta'),
          },
        },
      },
      responses: {
        InvalidParameters: { description: 'A parameter is missing, unknown or malformed.', content: { 'application/json': { schema: ref('Error') } } },
        NotFound: { description: 'No such endpoint, indicator, region or dataset.', content: { 'application/json': { schema: ref('Error') } } },
        RateLimited: { description: 'Too many requests.', headers: { 'Retry-After': { schema: { type: 'integer' } } }, content: { 'application/json': { schema: ref('Error') } } },
        DataUnavailable: { description: 'The data could not be loaded.', content: { 'application/json': { schema: ref('Error') } } },
      },
    },
  };
  return new Response(JSON.stringify(doc, null, 2), { headers: { 'content-type': 'application/json; charset=utf-8' } });
};
