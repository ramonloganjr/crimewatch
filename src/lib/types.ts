/**
 * Canonical data model shared by the data pipeline (scripts/) and the site
 * (src/). Every number on the platform is an Observation that names its
 * indicator, place, period, status and source dataset.
 */
import type { FilFields } from '../i18n';

/**
 * Why a value is or is not a number. Missing data is never shown as zero:
 * - ok: a published figure.
 * - zero: the source explicitly reports nil or zero.
 * - not_applicable: the source says the cell does not apply.
 * - not_available: the source says the figure is not available.
 * - not_yet_available: the source says the figure is not yet released.
 * - not_disaggregated: the source shows nil for every region while the
 *   national total is positive — the figure was not broken down by region.
 */
export type Status =
  | 'ok'
  | 'zero'
  | 'not_applicable'
  | 'not_available'
  | 'not_yet_available'
  | 'not_disaggregated';

export type Flag =
  | 'preliminary'
  | 'revised'
  | 'series-break'
  | 'large-change'
  | 'derived'
  | 'population-estimated'
  | 'reclassified'
  | 'regional-structure-pre-2024';

export interface Observation {
  /** Indicator id from data/registry/indicators.json. */
  i: string;
  /** Breakdown id (e.g. a crime type) for indicators that have breakdowns. */
  b?: string;
  /** 'PH' for the whole country, otherwise a 10-digit PSGC region code. */
  g: string;
  /** Reporting period. Annual periods are 'YYYY'. */
  p: string;
  /** The value, or null when status is not 'ok' or 'zero'. */
  v: number | null;
  s: Status;
  /** Source dataset id from data/registry/datasets.json. */
  d: string;
  f?: Flag[];
  /** The source's own symbol when the cell was not a number. */
  r?: string;
}

export type Unit = 'count' | 'percent' | 'per100k' | 'per100k-month' | 'persons';

export interface Indicator {
  id: string;
  label: string;
  short: string;
  unit: Unit;
  measure: string;
  group: string;
  description: string;
  caveat?: string;
  datasets: string[];
  mappable: boolean;
  /** Percentages that can legitimately exceed 100 (e.g. jail congestion). */
  allowAbove100?: boolean;
  breakdowns?: boolean;
  derived?: boolean;
  formula?: string;
  /**
   * Optional Filipino `label`, `short`, `description` and `caveat`, shown
   * only once reviewed by a native speaker; English is the fallback.
   * See src/i18n/REVIEW.md.
   */
  fil?: FilFields;
}

export interface Region {
  psgc: string;
  slug: string;
  name: string;
  short: string;
  islandGroup: 'Luzon' | 'Visayas' | 'Mindanao';
  mapped: boolean;
  note?: string;
  aliases: string[];
}

export interface Breakdown {
  id: string;
  indicator: string;
  label: string;
  category?: string;
  parent?: string;
  /** For survey breakdowns by population group: the characteristic the group describes. */
  dimension?: 'residence' | 'sex' | 'age' | 'education';
  order: number;
}

export type PlaceType =
  | 'region'
  | 'province'
  | 'huc'
  | 'city'
  | 'municipality'
  | 'special-geographic-area';

export interface Place {
  slug: string;
  name: string;
  type: PlaceType;
  /** PSGC region code of the region the place belongs to (2024 structure). */
  region: string;
  /** Slug of the parent province or HUC, for cities and municipalities. */
  parent?: string;
  /** Census population keyed by census year. */
  pop: Record<string, number | null>;
  /** Footnotes from the PSA census table that apply to this place. */
  notes?: string[];
}

export interface QaIssue {
  rule: string;
  severity: 'error' | 'warning' | 'info';
  dataset?: string;
  indicator?: string;
  geo?: string;
  period?: string;
  /** English text, as published in quality.json. */
  message: string;
  /**
   * The values in `message`, so it can be shown in another language from
   * the catalogue template `qa.msg.<rule>` (see src/lib/quality-rules.ts).
   */
  params?: Record<string, string | number>;
}

export interface DatasetMeta {
  id: string;
  kind: string;
  title: string;
  table: string;
  publisher: string;
  originator: string;
  originSystem: string;
  geography: string;
  frequency: string;
  webUrl: string;
  apiUrl: string;
  license?: string;
  /** Text of the source's own notes, as published. */
  notes: string;
  sourceLine: string;
  units: string;
  sourceLastUpdated: string | null;
  /** When the source says it will next update the table (PX NEXT-UPDATE); a schedule, not a promise. */
  sourceNextUpdate: string | null;
  retrievedAt: string;
  sha256: string;
  symbols: Record<string, string>;
  /** Notes the source table attaches to values of a variable (PX VALUENOTE), e.g. "[r] - Revised" on a year; each covers every figure with that value. */
  valueNotes?: { variable: string; value: string; note: string }[];
  /** The date a point-in-time table describes. */
  referenceDate?: string;
  periods: string[];
  observations: number;
}
