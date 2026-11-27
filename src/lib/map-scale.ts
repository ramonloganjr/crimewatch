/**
 * Colour scales for the regional map, shared by every map instance (the
 * homepage and the dashboard) so a region always gets the same colour for
 * the same figure.
 *
 * Crime rates use a continuous gradient from light blue (zero recorded
 * incidents) to deep red (the highest regional figure in the year shown).
 * The nine stops were computed in OKLCH with lightness falling evenly
 * (0.935 → 0.400) while the hue turns from blue through violet and magenta
 * to red, so equal steps in value look like equal steps in colour, and
 * higher always reads darker, also for colour-blind readers. Checked with
 * the dataviz palette validator: lightness monotone, adjacent ΔL ≥ 0.06.
 * Values between stops are interpolated in OKLab.
 *
 * Every other mappable indicator (clearance, sense of safety, jails) is not
 * a crime level, so it keeps the neutral navy classes: red would wrongly
 * suggest that a high clearance rate or a high sense of safety is alarming.
 */
import { classOf, isNum, niceTicks, quantileBreaks } from './stats';
import { SEQUENTIAL } from './viz';

/** Light blue (zero) → deep red (highest). */
export const CRIME_RAMP = ['#d8ecff', '#bdd5ff', '#b1b9f6', '#ae9ce4', '#ad7eca', '#ab60a8', '#a74180', '#9e1f52', '#890122'] as const;

type Lab = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export function hexToOklab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => toLinear(v / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function oklabToHex([L, a, b]: Lab): string {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return '#' + rgb.map(c => Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255).toString(16).padStart(2, '0')).join('');
}

const RAMP_LAB = CRIME_RAMP.map(hexToOklab);

/** Colour at position t (0 = zero, 1 = highest) along the crime gradient. */
export function crimeColor(t: number): string {
  const x = Math.min(1, Math.max(0, isNum(t) ? t : 0)) * (RAMP_LAB.length - 1);
  const i = Math.min(RAMP_LAB.length - 2, Math.floor(x));
  const f = x - i;
  const [a, b] = [RAMP_LAB[i]!, RAMP_LAB[i + 1]!];
  return oklabToHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

/** CSS background for a legend bar that matches crimeColor exactly at the stops. */
export const crimeGradientCss = (direction = 'to right') => `linear-gradient(${direction}, ${CRIME_RAMP.map((c, i) => `${c} ${((i / (CRIME_RAMP.length - 1)) * 100).toFixed(1)}%`).join(', ')})`;

export type MapScale =
  | {
      kind: 'gradient';
      /** [0, highest regional figure in the year shown]. */
      domain: [number, number];
      ticks: number[];
      color: (v: number) => string;
    }
  | {
      kind: 'classes';
      domain: [number, number];
      breaks: number[];
      colors: readonly string[];
      color: (v: number) => string;
    };

/** Indicators whose map shows a level of recorded crime (rates per 100,000 people). */
export const isCrimeRate = (indicator: { measure: string }) => indicator.measure === 'rate';

/** Gradient from zero to the highest value given (the highest region in the year shown). */
export function gradientScale(values: readonly number[]): MapScale {
  const max = Math.max(0, ...values.filter(isNum));
  const top = max > 0 ? max : 1;
  const ticks = niceTicks(0, top, 4).filter(v => v < top * 0.92);
  return { kind: 'gradient', domain: [0, top], ticks, color: v => crimeColor(v / top) };
}

/** Five navy classes holding roughly equal numbers of values (pooled over all years). */
export function classScale(values: readonly number[]): MapScale {
  const v = values.filter(isNum);
  const breaks = quantileBreaks(v);
  const colors = SEQUENTIAL.slice(0, breaks.length + 1);
  return {
    kind: 'classes',
    domain: v.length ? [Math.min(...v), Math.max(...v)] : [0, 0],
    breaks,
    colors,
    color: x => colors[Math.min(colors.length - 1, classOf(x, breaks))]!,
  };
}

/** Text colour that stays readable on a crime-gradient fill. */
export const inkOnCrime = (fill: string) => (hexToOklab(fill)[0] < 0.62 ? '#ffffff' : '#0c1b33');
