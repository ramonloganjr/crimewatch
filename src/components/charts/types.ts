import type { Status, Unit } from '../../lib/types';

/** One published value, as the charts receive it. Missing values keep their status. */
export interface Cell {
  v: number | null;
  s: Status;
  flags?: string[];
}

/** A row of a region-by-period chart. */
export interface RowDef {
  id: string;
  label: string;
  short: string;
  /** Series colour when the reader has selected this region for comparison. */
  color?: string;
}

/** What every region-by-period chart needs. */
export interface RegionPeriodData {
  rows: RowDef[];
  cols: string[];
  get: (row: string, col: string) => Cell | undefined;
  national: (col: string) => Cell | undefined;
  unit: Unit;
  /** Readable text for one cell: "NCR, 2024: 205.3". */
  describe: (row: string, col: string) => string;
  format: (v: number) => string;
}

export const hasValue = (c?: Cell): c is Cell & { v: number } => !!c && (c.s === 'ok' || c.s === 'zero') && c.v !== null && Number.isFinite(c.v);
