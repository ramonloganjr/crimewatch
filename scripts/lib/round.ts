/**
 * Rounding to a source's published precision. Rounds the decimal digits as
 * written (a PX data token, or the shortest decimal form of a number read
 * from a workbook), half away from zero, so binary floating point never
 * moves a figure: 1.005 rounds to 1.01, as the source would print it.
 */

/** Decimal places of a figure as written ("85.86" → 2, "12" → 0). */
export function decimalsOf(x: number | string): number {
  const s = typeof x === 'number' ? decimalText(x) : x.trim();
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : s.length - dot - 1;
}

/** The shortest decimal text of a number, never in exponent form. */
function decimalText(x: number): string {
  const s = String(x);
  if (!/e/i.test(s)) return s;
  // Exponent form only occurs for very large or very small numbers; write the digits out.
  return x.toFixed(Math.min(100, Math.max(0, -Math.floor(Math.log10(Math.abs(x))) + 20))).replace(/\.?0+$/, '');
}

export function roundDecimal(x: number | string, places: number): number {
  if (!Number.isInteger(places) || places < 0) throw new Error(`Cannot round to ${places} places.`);
  const s = typeof x === 'number' ? decimalText(x) : x.trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && !m[3])) throw new Error(`Not a decimal number: ${JSON.stringify(s)}`);
  const [, sign, int = '', frac = ''] = m;
  if (frac.length <= places) return Number(s);
  let digits = BigInt((int || '0') + frac.slice(0, places));
  if (frac[places]! >= '5') digits += 1n; // half away from zero (the sign is applied after)
  const text = digits.toString().padStart(places + 1, '0');
  const whole = places ? `${text.slice(0, -places)}.${text.slice(-places)}` : text;
  const v = Number(whole);
  return sign === '-' && v !== 0 ? -v : v;
}
