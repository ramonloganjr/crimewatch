/** Build-time helpers that turn observations into TrendChart series. */
import type { TrendSeries } from '../components/islands/TrendChart';
import { geoName, series as seriesOf } from './site';
import type { Lang } from '../i18n';

export const NATIONAL_COLOR = '#0c1b33';
export const SERIES_COLORS = ['#0b4fd9', '#eb6834', '#1baf7a', '#eda100'];

export function trend(
  i: string,
  geo: string,
  opts: { label?: string; color?: string; b?: string; reference?: boolean; lang?: Lang } = {}
): TrendSeries {
  const s = seriesOf(i, geo, opts.b);
  return {
    id: `${i}-${geo}-${opts.b ?? ''}`,
    label: opts.label ?? geoName(geo, opts.lang),
    color: opts.color ?? SERIES_COLORS[0]!,
    ...(opts.reference ? { reference: true } : {}),
    points: s.map(o => ({
      p: o.p,
      v: o.s === 'ok' || o.s === 'zero' ? o.v : null,
      s: o.s,
      ...(o.f ? { flags: o.f } : {}),
    })),
  };
}

/** Region against the national figure, for one indicator. */
export function regionVsNation(i: string, geo: string, lang: Lang = 'en'): TrendSeries[] {
  return [trend(i, 'PH', { color: NATIONAL_COLOR, reference: true, lang }), trend(i, geo, { color: SERIES_COLORS[0], lang })];
}
