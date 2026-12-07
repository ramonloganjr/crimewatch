/** Build-time helpers that turn observations into chart props. */
import type { TrendSeries } from '../components/islands/TrendChart';
import type { MixType, StackType } from '../components/islands/CrimeMix';
import type { ChartMeta } from '../components/charts/Frame';
import { breakNote, breakdownLabel, breakdownsFor, dataset, geoName, indicator, obs, series as seriesOf, seriesBreaksFor, site } from './site';
import { formatDate, unitLabel } from './format';
import { CATEGORICAL, NATIONAL } from './viz';
import { getI18n, t, type Key, type Lang } from '../i18n';
import type { Unit } from './types';
import type { Cell, SparkPoint } from './home';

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

/* ------------------------------------------------------------- homepage */

/** A published national value with its status; undefined when the source has no cell for that year. */
function nationalCell(i: string, p: string, b?: string): Cell | undefined {
  const o = obs(i, 'PH', p, b);
  return o ? { v: ok(o) ? o.v : null, s: o.s } : undefined;
}

/** Years of documented changes in method that apply to a whole indicator. */
const breakYearsOf = (i: string) => seriesBreaksFor(i).map(b => b.year);

const measureOf = (i: string, lang: Lang) => t(lang, `viz.measure.${indicator(i).measure}` as Key);

/** The headline figures on the homepage, each with its national series for a sparkline. */
export const HOME_KPIS = ['poi_total', 'poi_index_rate', 'murder_rate', 'poi_index_cce', 'feel_safe'] as const;

export function homeKpis(lang: Lang) {
  const { pick } = getI18n(lang);
  return HOME_KPIS.map(id => {
    const ind = indicator(id);
    const s = seriesOf(id, 'PH');
    return {
      id,
      label: pick(ind, 'short'),
      unit: ind.unit,
      measure: measureOf(id, lang),
      points: s.map((o): SparkPoint => ({ p: o.p, v: ok(o) ? o.v : null })),
      breakYears: breakYearsOf(id),
      ...(ind.unit === 'percent' ? { max: 100 } : {}),
      datasets: [...new Set(s.map(o => o.d))],
    };
  });
}

/**
 * National trends on the homepage: one line chart, several published
 * measures to choose from. Each view keeps its own unit (never two scales
 * on one axis), its own changes in method and its own sources.
 */
export function homeTrendsProps(lang: Lang) {
  const { pick } = getI18n(lang);
  const line = (i: string, key: Key, color: string, from?: string): TrendSeries => {
    const s = trend(i, 'PH', { label: t(lang, key), color, lang });
    return from ? { ...s, points: s.points.filter(p => p.p >= from) } : s;
  };
  const range = (ss: TrendSeries[]) => {
    const ps = ss.flatMap(s => s.points.filter(p => p.v !== null).map(p => p.p)).sort();
    return ps.length ? `${ps[0]}–${ps.at(-1)}` : '';
  };
  const view = (o: { id: string; label: Key; title: Key; description: Key; unit: Unit; indicators: string[]; series: TrendSeries[]; breaksFrom?: string; notes?: string[] }) => {
    const breaks = o.breaksFrom ? seriesBreaksFor(o.breaksFrom).map(b => ({ year: b.year, note: breakNote(b, lang) })) : [];
    const caveats = o.indicators.map(i => indicator(i)).filter(i => i.caveat).map(i => pick(i, 'caveat')!);
    const datasets = [...new Set(o.indicators.flatMap(i => indicator(i).datasets))];
    return {
      id: o.id,
      label: t(lang, o.label),
      title: t(lang, o.title),
      description: t(lang, o.description),
      unit: o.unit,
      measure: measureOf(o.indicators[0]!, lang),
      series: o.series,
      breaks,
      meta: chartMeta(datasets, lang, {
        period: range(o.series),
        unit: o.unit,
        coverage: t(lang, 'geo.philippines'),
        notes: [...(o.notes ?? []), ...caveats, ...breaks.map(b => `${b.year}: ${b.note}`)],
      }),
    };
  };
  const views = [
    view({
      id: 'recorded',
      label: 'home.trends.view.recorded',
      title: 'national.poi.chart',
      description: 'national.poi.chartDesc',
      unit: 'count',
      indicators: ['poi_index', 'poi_nonindex'],
      series: [line('poi_index', 'national.series.index', SERIES_COLORS[0]!), line('poi_nonindex', 'national.series.nonIndex', SERIES_COLORS[1]!)],
      breaksFrom: 'poi_index',
      notes: [t(lang, 'home.trends.recordedNote')],
    }),
    view({
      id: 'rates',
      label: 'home.trends.view.rates',
      title: 'home.trends.rates.title',
      description: 'national.poi.rateDesc',
      unit: 'per100k',
      indicators: ['poi_index_rate', 'poi_nonindex_rate'],
      series: [line('poi_index_rate', 'national.series.index', SERIES_COLORS[0]!), line('poi_nonindex_rate', 'national.series.nonIndex', SERIES_COLORS[1]!)],
      breaksFrom: 'poi_index_rate',
    }),
    view({
      id: 'violence',
      label: 'home.trends.view.violence',
      title: 'national.violence.chart',
      description: 'national.violence.chartDesc',
      unit: 'per100k',
      indicators: ['murder_rate', 'homicide_rate_unodc'],
      // The UNODC series reaches back to 1990; it is shown over the years the PSA murder rate covers.
      series: [
        line('murder_rate', 'national.series.murderSdg', SERIES_COLORS[0]!),
        line('homicide_rate_unodc', 'national.series.unodc', SERIES_COLORS[1]!, seriesOf('murder_rate', 'PH')[0]?.p),
      ],
      notes: [t(lang, 'home.trends.violenceNote')],
    }),
    view({
      id: 'clearance',
      label: 'home.trends.view.clearance',
      title: 'national.clearance.chart',
      description: 'national.clearance.chartDesc',
      unit: 'percent',
      indicators: ['poi_index_cce', 'poi_nonindex_cce', 'all_cse'],
      series: [
        line('poi_index_cce', 'national.series.index', SERIES_COLORS[0]!),
        line('poi_nonindex_cce', 'national.series.nonIndex', SERIES_COLORS[1]!),
        line('all_cse', 'national.series.solution', SERIES_COLORS[2]!),
      ],
    }),
    view({
      id: 'drugs',
      label: 'home.trends.view.drugs',
      title: 'national.drugs.chart',
      description: 'national.drugs.chartDesc',
      unit: 'count',
      indicators: ['drug_operations', 'drug_arrests'],
      series: [line('drug_operations', 'national.series.operations', SERIES_COLORS[0]!), line('drug_arrests', 'national.series.arrests', SERIES_COLORS[1]!)],
    }),
  ];
  return { views };
}

/** Ratios drawn as meters on the homepage, each from zero to the whole. */
const HOME_METERS = ['poi_index_cce', 'poi_nonindex_cce', 'all_cse', 'feel_safe', 'unsentenced_share'] as const;

/**
 * The national snapshot on the homepage, scoped by one year: what the
 * recorded total is made of, index crimes by type, and published ratios as
 * meters, with the stacked area of index crimes by type for context.
 */
export function homeSnapshotProps(lang: Lang) {
  const { pick } = getI18n(lang);
  const mix = crimeMixProps(lang);
  const years = mix.years;
  const psiBreak = site.seriesBreaks.find(b => b.id === 'psi-added-2020');
  const composition = Object.fromEntries(
    years.map(y => [
      y,
      {
        total: nationalCell('all_incidents', y),
        parts: [
          { id: 'index', cell: nationalCell('poi_index', y) },
          { id: 'non-index', cell: nationalCell('poi_nonindex', y) },
          { id: 'public-safety', cell: nationalCell('psi_total', y) },
        ],
        // Before 2020 public safety incidents were not part of the total: the
        // peace-and-order split is shown instead. Only for those years: from
        // 2020 a total that does not add up is reported as such.
        ...(psiBreak && Number(y) < psiBreak.year
          ? {
              fallback: {
                total: nationalCell('poi_total', y),
                parts: [
                  { id: 'index', cell: nationalCell('poi_index', y) },
                  { id: 'non-index', cell: nationalCell('poi_nonindex', y) },
                ],
              },
            }
          : {}),
      },
    ])
  );
  // The eight index-crime types of the stacked area (carnapping combined as stated there), by year.
  const types = mix.stackTypes.map(st => ({
    id: st.id,
    label: st.label,
    ...(st.combined ? { combined: true } : {}),
    values: Object.fromEntries(
      years.map(y => {
        const v = st.values[mix.stackYears.indexOf(y)] ?? null;
        return [y, v === null ? (st.combined ? undefined : nationalCell('poi_by_type', y, st.id)) : ({ v, s: 'ok' } as Cell)];
      })
    ) as Record<string, Cell | undefined>,
  }));
  const meters = HOME_METERS.map(id => {
    const ind = indicator(id);
    const periods = [...new Set([...seriesOf(id, 'PH').map(o => o.p), ...years])].sort();
    return {
      id,
      label: pick(ind, 'label'),
      short: pick(ind, 'short'),
      measure: measureOf(id, lang),
      values: Object.fromEntries(periods.map(y => [y, nationalCell(id, y)])) as Record<string, Cell | undefined>,
      breakYears: breakYearsOf(id),
      source: [...new Set(ind.datasets.map(d => dataset(d)?.sourceLine.split(',')[0]).filter((s): s is string => !!s))].join('; '),
      ...(ind.caveat ? { caveat: pick(ind, 'caveat')! } : {}),
    };
  });
  const range = `${years[0]}–${years.at(-1)}`;
  const coverage = t(lang, 'geo.philippines');
  return {
    years,
    composition,
    partLabels: { index: t(lang, 'national.series.index'), 'non-index': t(lang, 'national.series.nonIndex'), 'public-safety': t(lang, 'national.series.psi') } as Record<string, string>,
    types,
    indexTotal: Object.fromEntries(years.map(y => [y, nationalCell('poi_index', y)])) as Record<string, Cell | undefined>,
    meters,
    stack: { years: mix.stackYears, types: mix.stackTypes, breaks: mix.breaks, meta: mix.stackMeta },
    metas: {
      composition: chartMeta(['psy-17-1', 'psy-17-3', 'psy-17-4'], lang, {
        period: range,
        unit: 'count',
        coverage,
        method: [t(lang, 'home.mix.method')],
        notes: psiBreak ? [`${psiBreak.year}: ${breakNote(psiBreak, lang)}`] : [],
      }),
      types: chartMeta(['psy-17-2', 'psy-17-3'], lang, { period: range, unit: 'count', coverage, method: [t(lang, 'home.types.method')], notes: mix.stackMeta.notes ?? [] }),
      meters: chartMeta([...new Set(HOME_METERS.flatMap(i => indicator(i).datasets))], lang, {
        period: range,
        unit: 'percent',
        coverage,
        method: [t(lang, 'home.meters.method')],
        notes: meters.filter(m => m.caveat).map(m => `${m.short}: ${m.caveat}`),
      }),
    },
  };
}
