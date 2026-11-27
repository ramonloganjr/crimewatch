/**
 * Chart colours and encodings, in one place. Values mirror the BetterGov
 * tokens in src/styles/global.css and were checked with the dataviz palette
 * validator against the white page (light mode; the site has no dark mode):
 *
 * - CATEGORICAL, 8 slots in fixed order, never cycled: passes the adjacent
 *   colour-vision checks (worst ΔE 9.1); slots 3–5 are below 3:1 contrast,
 *   so every chart using them also labels its marks or offers a table.
 *   Forms where every pair is compared (bubble, strip) use at most four
 *   highlighted series and always name them.
 * - SEQUENTIAL, 5 classes of one hue, light → dark (map, heatmap, calendar).
 * - DIVERGING poles for change: blue = lower, orange = higher, neutral gray
 *   in between. They say "lower" and "higher", never "better" or "worse".
 */

export const CATEGORICAL = ['#0b4fd9', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'] as const;
/** The national reference series (ink), drawn under the regional series. */
export const NATIONAL = '#0c1b33';
export const SEQUENTIAL = ['#93b1f1', '#5e8dea', '#2f68df', '#0a44bd', '#08286e'] as const;
export const DIVERGING = { lower: '#0b4fd9', higher: '#eb6834', none: '#c9d3e3' } as const;

/** Chart chrome. */
export const INK = '#0c1b33';
export const INK_2 = '#2b3a55';
export const INK_3 = '#4a5670';
export const GRID = '#e6ecf5';
export const AXIS = '#9fb2cc';
export const SURFACE = '#ffffff';
/** De-emphasised marks (the other regions when one is highlighted). */
export const MUTED = '#b9c6da';

/** Treemap tiles: light tints of slot 1 and 2 so dark labels stay readable (≥ 9:1). */
export const TILE = {
  index: { fill: '#d6e2fb', hover: '#b9cdf6', ink: INK },
  'non-index': { fill: '#fde0d2', hover: '#f9c7b0', ink: INK },
} as const;

/** Text colour that stays readable on a sequential fill. */
export const inkOn = (fill: string) => (SEQUENTIAL.indexOf(fill as (typeof SEQUENTIAL)[number]) >= 2 ? '#ffffff' : INK);
