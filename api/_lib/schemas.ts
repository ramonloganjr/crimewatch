/**
 * Input rules shared by the REST API and the MCP tools, so both accept and
 * reject exactly the same requests. Everything is bounded: identifiers
 * follow the published formats, years are four digits, text is short, and
 * page sizes have a ceiling.
 */
import { z } from 'zod';

export const MAX_LIMIT = 2000;
export const DEFAULT_LIMIT = 500;

export const indicatorId = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,47}$/, 'An indicator id is lower-case letters, digits and underscores, e.g. poi_index_rate.')
  .describe('Indicator id, e.g. poi_index_rate (see /api/v1/indicators or the list_indicators tool).');

export const geo = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[\p{L}\p{N} ._()'-]+$/u, 'Use PH, a 10-digit PSGC region code, or a region slug or name.')
  .describe('PH for the whole country, a 10-digit PSGC region code (1300000000), or a region slug or short name (ncr, central-visayas, Region VII).');

export const year = z
  .string()
  .regex(/^(19|20)\d{2}$/, 'A year is four digits, e.g. 2024.')
  .describe('Reporting year, e.g. 2024.');

export const breakdownId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,119}$/, 'A breakdown id is lower-case letters, digits and hyphens.')
  .describe('Breakdown (e.g. crime type) id for indicators that have breakdowns, e.g. murder.');

export const limit = z.coerce.number().int().min(1).max(MAX_LIMIT).describe(`Maximum rows to return (1–${MAX_LIMIT}).`);
export const offset = z.coerce.number().int().min(0).max(1_000_000).describe('Rows to skip, for paging.');
const flag = z.preprocess(v => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : v), z.boolean());

export const ObservationsQuery = z
  .object({
    indicator: indicatorId,
    geo: geo.optional(),
    year: year.optional(),
    from: year.optional().describe('First year to include.'),
    to: year.optional().describe('Last year to include.'),
    breakdown: breakdownId.optional(),
    include_missing: flag.optional().describe('Also return rows with no value (status not_available, not_disaggregated, …). Default true.'),
    limit: limit.optional(),
    offset: offset.optional(),
  })
  .strict();

export const IndicatorsQuery = z
  .object({
    group: z.string().regex(/^[a-z-]{2,40}$/).optional().describe('Theme, e.g. peace-and-order, clearance, violence.'),
    measure: z.string().regex(/^[a-z-]{2,40}$/).optional().describe('What is counted, e.g. rate, recorded-incidents, perception-survey.'),
    mappable: flag.optional().describe('Only indicators that may be compared across regions (rates and percentages).'),
    regional: flag.optional().describe('Only indicators published by region.'),
  })
  .strict();

export const CompareQuery = z
  .object({
    indicator: indicatorId,
    year: year.optional().describe('Year to compare; defaults to the latest year with regional figures.'),
  })
  .strict();

export const TrendQuery = z.object({ indicator: indicatorId, geo: geo.optional().describe('Defaults to PH (the whole country).'), breakdown: breakdownId.optional() }).strict();

export const PlacesQuery = z
  .object({
    q: z.string().trim().min(2).max(80).describe('Name to search for, e.g. Iloilo.'),
    type: z.enum(['province', 'huc', 'city', 'municipality', 'special-geographic-area']).optional(),
    region: geo.optional().describe('Only places in this region.'),
    limit: z.coerce.number().int().min(1).max(100).optional().describe('Maximum places to return (1–100, default 20).'),
  })
  .strict();

export const DatasetsQuery = z.object({ id: z.string().regex(/^[a-z0-9-]{2,60}$/).optional().describe('Dataset id, e.g. psy-17-1.') }).strict();

export const QualityQuery = z
  .object({
    indicator: indicatorId.optional(),
    dataset: z.string().regex(/^[a-z0-9-]{2,60}$/).optional().describe('Only issues in this dataset, e.g. psy-17-1.'),
    rule: z.string().regex(/^[a-z-]{2,60}$/).optional().describe('Only issues from this check, e.g. large-change or regional-sum.'),
    severity: z.enum(['warning', 'info']).optional().describe('warning: worth checking before use; info: how a value was read.'),
    limit: z.coerce.number().int().min(1).max(500).optional().describe('Maximum issues to return (1–500, default 100).'),
    offset: offset.optional(),
  })
  .strict();

/** Readable summary of what was wrong with a request. */
export function describeIssues(error: z.ZodError): { field: string; problem: string }[] {
  return error.issues.map(i => ({ field: i.path.join('.') || '(request)', problem: i.message }));
}

/*
 * The same rules for MCP tool arguments. MCP clients send typed JSON, so
 * numbers and booleans are plain types here (the REST API coerces them from
 * query strings), and the shapes convert cleanly to JSON Schema.
 */
const mcpLimit = z.number().int().min(1).max(MAX_LIMIT).describe(`Maximum rows to return (1–${MAX_LIMIT}, default ${DEFAULT_LIMIT}).`);
const mcpOffset = z.number().int().min(0).max(1_000_000).describe('Rows to skip, for paging (default 0).');

export const mcp = {
  listIndicators: {
    group: IndicatorsQuery.shape.group,
    measure: IndicatorsQuery.shape.measure,
    mappable: z.boolean().optional().describe('Only indicators that may be compared across regions (rates and percentages).'),
    regional: z.boolean().optional().describe('Only indicators published by region.'),
  },
  getIndicator: { indicator: indicatorId },
  getObservations: {
    indicator: indicatorId,
    geo: geo.optional(),
    year: year.optional(),
    from: year.optional().describe('First year to include.'),
    to: year.optional().describe('Last year to include.'),
    breakdown: breakdownId.optional(),
    include_missing: z.boolean().optional().describe('Also return rows with no value, each with its status. Default true.'),
    limit: mcpLimit.optional(),
    offset: mcpOffset.optional(),
  },
  compareRegions: CompareQuery.shape,
  getTrend: TrendQuery.shape,
  searchPlaces: {
    q: PlacesQuery.shape.q,
    type: PlacesQuery.shape.type,
    region: PlacesQuery.shape.region,
    limit: z.number().int().min(1).max(100).optional().describe('Maximum places to return (1–100, default 20).'),
  },
  getDataset: { id: z.string().regex(/^[a-z0-9-]{2,60}$/).optional().describe('Dataset id, e.g. psy-17-1. Omit to list every dataset.') },
  qualityIssues: {
    indicator: indicatorId.optional(),
    dataset: QualityQuery.shape.dataset,
    rule: QualityQuery.shape.rule,
    severity: QualityQuery.shape.severity,
    limit: z.number().int().min(1).max(500).optional().describe('Maximum issues to return (1–500, default 100).'),
    offset: mcpOffset.optional(),
  },
};
