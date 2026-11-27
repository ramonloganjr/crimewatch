/** Build-time helpers that turn observations into chart props. */
import type { TrendSeries } from '../components/islands/TrendChart';
import type { MixType, StackType } from '../components/islands/CrimeMix';
import type { ChartMeta } from '../components/charts/Frame';
import { breakNote, breakdownLabel, breakdownsFor, dataset, geoName, obs, series as seriesOf, site } from './site';
import { formatDate, unitLabel } from './format';
import { CATEGORICAL, NATIONAL } from './viz';
import { t, type Lang } from '../i18n';
import type { Unit } from './types';

export const NATIONAL_COLOR = NATIONAL;
export const SERIES_COLORS = CATEGORICAL.slice(0, 4);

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

/** Source, dates and unit of the datasets behind a chart, for its "about this chart" block. */
export function chartMeta(datasetIds: string[], lang: Lang, extra: Partial<ChartMeta> & { unit?: Unit | string } = {}): ChartMeta {
  const ds = [...new Set(datasetIds)].map(dataset).filter((d): d is NonNullable<typeof d> => !!d);
  const latestOf = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1);
  const updated = latestOf(ds.map(d => d.sourceLastUpdated));
  const retrieved = latestOf(ds.map(d => d.retrievedAt));
  const unit = extra.unit && ['count', 'percent', 'per100k', 'per100k-month', 'persons'].includes(extra.unit) ? unitLabel(extra.unit as Unit, lang) : (extra.unit ?? '');
  return {
    sources: ds.map(d => ({ label: d.sourceLine, table: d.table, href: d.webUrl })),
    period: extra.period ?? '',
    unit,
    ...(updated ? { updated: formatDate(updated, lang) } : {}),
    ...(retrieved ? { retrieved: formatDate(retrieved, lang) } : {}),
    ...(extra.coverage ? { coverage: extra.coverage } : {}),
    ...(extra.method ? { method: extra.method } : {}),
    ...(extra.notes ? { notes: extra.notes } : {}),
  };
}

const ok = (o?: { s: string; v: number | null }) => !!o && (o.s === 'ok' || o.s === 'zero') && o.v !== null;

/** Index-crime types drawn in the stacked area, bottom to top (fixed order, one colour each). */
const STACK_TYPES = ['murder', 'homicide', 'physical-injury', 'rape', 'robbery', 'theft', 'carnapping', 'special-complex'] as const;

/**
 * Props for the national crime-mix island (treemap + stacked area), read
 * from PSA OpenSTAT Table 17.2 and the index / non-index totals of
 * Tables 17.1 and 17.3. Only published numbers are used; the single
 * derived series (carnapping, all vehicles) is the sum of two published
 * lines and is labelled as such.
 */
export function crimeMixProps(lang: Lang) {
  const types = breakdownsFor('poi_by_type');
  const years = [...new Set(site.observations.filter(o => o.i === 'poi_by_type' && o.g === 'PH').map(o => o.p))].sort();
  const mix: MixType[] = types.map(b => ({
    id: b.id,
    label: breakdownLabel(b, lang),
    group: b.order <= 9 ? 'index' : 'non-index',
    values: Object.fromEntries(
      years.map(y => {
        const o = obs('poi_by_type', 'PH', y, b.id);
        return [y, { v: ok(o) ? o!.v : null, s: o?.s ?? 'not_available' }];
      })
    ),
  }));
  const total = (i: string) => Object.fromEntries(years.map(y => [y, ok(obs(i, 'PH', y)) ? obs(i, 'PH', y)!.v : null]));
  const value = (id: string, y: string) => (ok(obs('poi_by_type', 'PH', y, id)) ? obs('poi_by_type', 'PH', y, id)!.v! : null);
  const stackTypes: StackType[] = STACK_TYPES.map(id => {
    if (id === 'carnapping')
      return {
        id,
        label: t(lang, 'viz.stack.carnapping'),
        combined: true,
        // Before 2023 the motor-vehicle line includes motorcycles; from 2023 the two lines are published separately.
        values: years.map(y => {
          const mv = value('carnapping-mv', y);
          const mc = value('carnapping-mc', y);
          if (mv === null) return null;
          return Number(y) >= 2023 ? (mc === null ? null : mv + mc) : mv;
        }),
      };
    const b = types.find(x => x.id === id)!;
    return { id, label: breakdownLabel(b, lang), values: years.map(y => value(id, y)) };
  });
  const breaks = site.seriesBreaks
    .filter(br => br.indicators.some(s => s.startsWith('poi_by_type')))
    .map(br => ({
      year: br.year,
      note: breakNote(br, lang),
      types: br.indicators.filter(s => s.startsWith('poi_by_type')).map(s => (s.includes(':') ? s.split(':')[1]! : '*')),
    }))
    .sort((a, b) => a.year - b.year);
  const range = `${years[0]}–${years.at(-1)}`;
  const notes = breaks.map(b => `${b.year}: ${b.note}`);
  return {
    years,
    types: mix,
    totals: { index: total('poi_index'), 'non-index': total('poi_nonindex'), all: total('poi_total') },
    groupLabels: { index: t(lang, 'national.series.index'), 'non-index': t(lang, 'national.series.nonIndex'), all: t(lang, 'national.series.poi') },
    stackYears: years,
    stackTypes,
    breaks,
    treemapMeta: chartMeta(['psy-17-2', 'psy-17-1', 'psy-17-3'], lang, { period: range, unit: 'count', coverage: t(lang, 'geo.philippines'), notes }),
    stackMeta: chartMeta(['psy-17-2'], lang, { period: range, unit: 'count', coverage: t(lang, 'geo.philippines'), notes: [t(lang, 'viz.stack.combinedNote'), ...notes] }),
  };
}
