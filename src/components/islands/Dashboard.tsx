/**
 * Interactive public safety dashboard. Loads the static data API
 * (/data/v1/dashboard.json) and the regional geometry, keeps its state in
 * the URL so every view can be shared, and exports exactly what it shows.
 *
 * One row of filters (indicator, year, comparison year) scopes every view
 * below it, and the views are linked: pointing at a region in any chart
 * highlights it in all of them, and up to four selected regions keep their
 * colour everywhere (a colour follows its region, never its position).
 *
 * Views: map and table · region details (drill-down) · change between two
 * years · spread across regions · size and rate · over time (lines,
 * heatmap or ridgeline). Views below the first screen are drawn when they
 * come into view.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Topology } from 'topojson-specification';
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, CopyIcon, DownloadIcon, InfoIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import type { Indicator, Observation, QaIssue, Region } from '../../lib/types';
import { flagLabel, formatChange, formatDate, formatPointChange, formatValue, noData, statusLabel, statusShort, unitLabel } from '../../lib/format';
import { getI18n, hasKey, type Key, type Lang } from '../../i18n/client';
import { qaMessage } from '../../lib/quality-rules';
import { changeBetween, quantileBreaks, summarize, type Change } from '../../lib/stats';
import { CATEGORICAL, NATIONAL, SEQUENTIAL } from '../../lib/viz';
import ChoroplethMap, { type MapDatum } from './ChoroplethMap';
import ErrorBoundary from './ErrorBoundary';
import TrendChart, { type TrendSeries } from './TrendChart';
import { ChartFrame, Legend, Segmented, type ChartMeta } from '../charts/Frame';
import { useConsent, useInView } from '../charts/hooks';
import Heatmap from '../charts/Heatmap';
import Ridgeline from '../charts/Ridgeline';
import DivergingBars, { type ChangeRow } from '../charts/DivergingBars';
import Distribution from '../charts/Distribution';
import Bubble, { type BubbleDatum } from '../charts/Bubble';
import type { Cell, RegionPeriodData, RowDef } from '../charts/types';

interface Bundle {
  generatedAt: string;
  indicators: Indicator[];
  regions: Omit<Region, 'aliases'>[];
  observations: Observation[];
  completeness: Record<string, Record<string, number>>;
  seriesBreaks: { id: string; indicators: string[]; year: number; note: string; source: string }[];
  issues: QaIssue[];
  datasets: { id: string; title: string; table: string; webUrl: string; sourceLine: string; sourceLastUpdated: string | null; retrievedAt?: string }[];
  places?: { s: string; n: string; t: string; r: string; pop: number | null }[];
}

type TimeView = 'lines' | 'heatmap' | 'ridges';
const MAX_COMPARE = 4;
const GROUP_KEY: Record<string, Key> = {
  'peace-and-order': 'group.peace-and-order',
  clearance: 'group.clearance',
  'all-incidents': 'group.all-incidents',
  violence: 'group.violence',
  perception: 'group.perception',
  accountability: 'group.accountability',
  'women-and-children': 'group.women-and-children',
  jails: 'group.jails',
  spending: 'group.spending',
};
/** Rates computed from a count and the same population base, so a bubble chart can show all three. */
const COUNT_FOR: Record<string, string> = {
  poi_rate: 'poi_total',
  poi_index_rate: 'poi_index',
  poi_nonindex_rate: 'poi_nonindex',
  all_incidents_rate: 'all_incidents',
};
const DEFAULT_INDICATOR = 'poi_index_rate';
const hasValue = (o?: Observation) => !!o && (o.s === 'ok' || o.s === 'zero');

/** Give up on a request after this long, so a stalled connection ends in a clear error, not an endless spinner. */
const LOAD_TIMEOUT_MS = 20_000;

async function loadJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

function isBundle(b: unknown): b is Bundle {
  const x = b as Bundle | null;
  return !!x && Array.isArray(x.indicators) && Array.isArray(x.regions) && Array.isArray(x.observations) && Array.isArray(x.datasets);
}

function readUrl() {
  if (typeof window === 'undefined') return { i: DEFAULT_INDICATOR, y: '', b: '', c: [] as string[], v: 'lines' as TimeView };
  const q = new URLSearchParams(window.location.search);
  const v = q.get('v');
  return {
    i: q.get('i') ?? DEFAULT_INDICATOR,
    y: q.get('y') ?? '',
    b: q.get('b') ?? '',
    c: (q.get('c') ?? '').split(',').filter(Boolean).slice(0, MAX_COMPARE),
    v: (v === 'heatmap' || v === 'ridges' ? v : 'lines') as TimeView,
  };
}

function download(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Draws its children once they come near the viewport; until then, a placeholder of the same height. */
function Reveal({ children, minHeight, id }: { children: ReactNode; minHeight: number; id?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, '300px');
  return (
    <div ref={ref} id={id} data-reveal={seen ? 'shown' : 'waiting'} style={seen ? undefined : { minHeight }}>
      {seen ? children : <div aria-hidden="true" className="h-full bg-ed-paper-2" style={{ minHeight }} />}
    </div>
  );
}

function Section({ id, title, lede, children, aside }: { id: string; title: string; lede?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className="mt-12 border-t border-ed-rule pt-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id={`${id}-h`} className="font-serif-ed text-[20px] font-semibold text-ed-ink">
            {title}
          </h3>
          {lede && <p className="m-0 mt-1 max-w-measure text-[14px] leading-relaxed text-ed-ink-2">{lede}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function DashboardView({ lang: langProp }: { lang?: Lang }) {
  const { lang, t, path, pick, note } = getI18n(langProp);
  const groupLabel = (g: string) => (GROUP_KEY[g] ? t(GROUP_KEY[g]) : g);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [topo, setTopo] = useState<Topology | null>(null);
  const [error, setError] = useState<string | null>(null);
  const initial = useMemo(readUrl, []);
  const [ind, setInd] = useState(initial.i);
  const [year, setYear] = useState(initial.y);
  const [baseYear, setBaseYear] = useState(initial.b);
  const [compare, setCompare] = useState<string[]>(initial.c);
  // Colour slot per selected region: kept when other regions are removed.
  const [slots, setSlots] = useState<Record<string, number>>(() => Object.fromEntries(initial.c.map((s, i) => [s, i])));
  const [view, setView] = useState<TimeView>(initial.v);
  const [indexed, setIndexed] = useState(false);
  const [showValues, setShowValues] = useState(false);
  const [hoverRow, setHoverRow] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: 'region' | 'value'; dir: 1 | -1 }>({ key: 'region', dir: 1 });
  const [announce, setAnnounce] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Nothing is fetched until the data disclaimer has been acknowledged.
  const consented = useConsent();

  useEffect(() => {
    if (!consented) return;
    const ctrl = new AbortController();
    let cancelled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, LOAD_TIMEOUT_MS);
    setError(null);
    Promise.all([loadJson<unknown>('/data/v1/dashboard.json', ctrl.signal), loadJson<Topology>('/geo/regions.topo.json', ctrl.signal)])
      .then(([b, topology]) => {
        if (!isBundle(b) || !topology?.objects?.['regions']) throw new Error('Unexpected data format');
        if (cancelled) return;
        setBundle(b);
        setTopo(topology);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Dashboard data failed to load', err);
        setError(timedOut ? t('dash.loadTimeout') : t('dash.loadError'));
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, consented]);

  const regions = bundle?.regions ?? [];
  const slugToCode = useMemo(() => new Map(regions.map(r => [r.slug, r.psgc])), [regions]);
  const codeToRegion = useMemo(() => new Map(regions.map(r => [r.psgc, r])), [regions]);
  const index = useMemo(() => {
    const m = new Map<string, Observation>();
    for (const o of bundle?.observations ?? []) m.set(`${o.i}|${o.g}|${o.p}`, o);
    return m;
  }, [bundle]);

  const regionalIndicators = useMemo(() => {
    if (!bundle) return [];
    const withRegional = new Set(bundle.observations.filter(o => o.g !== 'PH').map(o => o.i));
    return bundle.indicators.filter(i => withRegional.has(i.id) && i.id !== 'population_base');
  }, [bundle]);

  const indicator = regionalIndicators.find(i => i.id === ind) ?? regionalIndicators.find(i => i.id === DEFAULT_INDICATOR);
  const years = useMemo(() => {
    if (!bundle || !indicator) return [];
    return [...new Set(bundle.observations.filter(o => o.i === indicator.id && o.g !== 'PH' && hasValue(o)).map(o => o.p))].sort();
  }, [bundle, indicator]);
  const activeYear = years.includes(year) ? year : years.at(-1) ?? '';
  const baseOptions = years.filter(y => y < activeYear);
  const activeBase = baseOptions.includes(baseYear) ? baseYear : baseOptions.at(-1) ?? '';
  const compareCodes = compare.map(s => slugToCode.get(s)).filter((c): c is string => !!c);
  const colorOf = (code: string) => {
    const r = codeToRegion.get(code);
    return r && r.slug in slots ? CATEGORICAL[slots[r.slug]!] : undefined;
  };

  // Keep the URL in step with the view so it can be shared.
  useEffect(() => {
    if (!indicator || !activeYear) return;
    const q = new URLSearchParams();
    q.set('i', indicator.id);
    q.set('y', activeYear);
    if (activeBase && activeBase !== baseOptions.at(-1)) q.set('b', activeBase);
    if (compare.length) q.set('c', compare.join(','));
    if (view !== 'lines') q.set('v', view);
    window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicator, activeYear, activeBase, compare, view]);

  // Pages that carry the same figures without this component.
  const fallback = (
    <p className="m-0 mt-3 text-[14px] text-ed-ink-2">
      {t('dash.fallback')}{' '}
      <a href={path('/national/')}>{t('nav.national')}</a> · <a href={path('/regions/')}>{t('nav.regions')}</a> · <a href={path('/data/')}>{t('nav.openData')}</a>
    </p>
  );
  if (error)
    return (
      <div role="alert" className="border-l-4 border-warning-500 bg-warning-50 p-5 font-sans-ed text-[15px] text-ed-ink">
        <p className="m-0 inline-flex items-start gap-2">
          <TriangleAlertIcon size={16} className="mt-0.5 shrink-0 text-warning-800" aria-hidden="true" />
          <span>{error}</span>
        </p>
        <button
          type="button"
          onClick={() => setAttempt(a => a + 1)}
          className="mt-3 inline-flex h-11 items-center gap-2 border border-ed-navy bg-white px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white"
        >
          {t('dash.retry')}
        </button>
        {fallback}
      </div>
    );
  if (!bundle || !topo)
    return (
      // Distinct keys on the loading and loaded roots make React replace the
      // placeholder rather than reuse its nodes; reusing them was measured as
      // a large layout shift (CLS 0.43) when the data arrived.
      <div key="loading" role="status" aria-busy="true" className="font-sans-ed">
        <span className="visually-hidden">{t('dash.loading')}</span>
        {/* Placeholder in the shape of the filters, map and table, so the page does not jump when the data arrives. */}
        <div aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
          <div className="grid gap-4 border-y border-ed-ink py-5 md:grid-cols-[2fr_1fr_1fr_auto]">
            <div className="h-11 bg-ed-paper-3" />
            <div className="h-11 bg-ed-paper-3" />
            <div className="h-11 bg-ed-paper-3" />
            <div className="h-11 w-64 bg-ed-paper-3 max-md:w-full" />
          </div>
          <div className="mt-6 h-6 w-2/3 bg-ed-paper-3" />
          <div className="mt-3 h-4 w-full max-w-measure bg-ed-paper-2" />
          <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
            <div className="aspect-[38/60] w-full max-w-[460px] bg-ed-paper-2" />
            <div className="space-y-3">
              {Array.from({ length: 10 }, (_, i) => (
                <div key={i} className="h-7 bg-ed-paper-2" />
              ))}
            </div>
          </div>
        </div>
        <p className="m-0 mt-4 text-[14px] text-ed-ink-3" aria-hidden="true">
          {t('dash.loading')}
        </p>
      </div>
    );
  if (!indicator)
    return (
      <div role="status" className="border border-ed-rule bg-ed-paper-2 p-6 font-sans-ed text-[15px] text-ed-ink-2">
        {t('dash.noIndicators')}
        {fallback}
      </div>
    );
  const requestedYearMissing = !!year && year !== activeYear;

  /* ------------------------------------------------------------ data access */
  const unit = indicator.unit;
  const fmt = (v: number) => formatValue(v, unit);
  const get = (g: string, p = activeYear) => index.get(`${indicator.id}|${g}|${p}`);
  const cellOf = (g: string, p: string): Cell | undefined => {
    const o = get(g, p);
    return o ? { v: hasValue(o) ? o.v : null, s: o.s, ...(o.f ? { flags: o.f } : {}) } : undefined;
  };
  const breaks = bundle.seriesBreaks.filter(b => b.indicators.includes(indicator.id));
  const breakYears = breaks.map(b => b.year);
  const prevYear = String(Number(activeYear) - 1);
  const changeOf = (g: string) => {
    const cur = get(g);
    const prev = get(g, prevYear);
    if (!hasValue(cur) || !hasValue(prev)) return null;
    if (cur!.f?.includes('series-break')) return 'break';
    return unit === 'percent' ? formatPointChange(cur!.v! - prev!.v!, lang) : prev!.v ? formatChange(((cur!.v! - prev!.v!) / prev!.v!) * 100) : null;
  };

  const toggle = (code: string) => {
    const r = codeToRegion.get(code);
    if (!r) return;
    setPicked(code);
    if (compare.includes(r.slug)) {
      setAnnounce(t('dash.removed', { name: r.name }));
      setCompare(prev => prev.filter(s => s !== r.slug));
      setSlots(prev => {
        const next = { ...prev };
        delete next[r.slug];
        return next;
      });
      return;
    }
    if (compare.length >= MAX_COMPARE) {
      setAnnounce(t('dash.max', { max: MAX_COMPARE }));
      return;
    }
    const used = new Set(Object.values(slots));
    const slot = [0, 1, 2, 3].find(i => !used.has(i)) ?? 0;
    setAnnounce(t('dash.added', { name: r.name }));
    setCompare(prev => [...prev, r.slug]);
    setSlots(prev => ({ ...prev, [r.slug]: slot }));
  };

  const tableRegions = regions.filter(r => get(r.psgc) || r.mapped);
  const sorted = [...tableRegions].sort((a, b) => {
    if (sort.key === 'region') return 0;
    const va = get(a.psgc)?.v ?? -Infinity;
    const vb = get(b.psgc)?.v ?? -Infinity;
    return (va - vb) * sort.dir;
  });
  if (sort.key === 'region' && sort.dir === -1) sorted.reverse();

  // One set of colour classes for every year, shared by the map and the heatmap.
  // Classes come from the regional values; the legend's range also covers the
  // national row of the heatmap, so no value is ever outside its class label.
  const pooled = bundle.observations.filter(o => o.i === indicator.id && o.g !== 'PH' && hasValue(o) && codeToRegion.get(o.g)?.mapped).map(o => o.v!);
  const shown = [...pooled, ...bundle.observations.filter(o => o.i === indicator.id && o.g === 'PH' && hasValue(o)).map(o => o.v!)];
  const sharedBreaks = quantileBreaks(pooled);
  const domain: [number, number] | undefined = pooled.length ? [Math.min(...pooled), Math.max(...pooled)] : undefined;
  const heatDomain: [number, number] | undefined = shown.length ? [Math.min(...shown), Math.max(...shown)] : undefined;

  const mapData: Record<string, MapDatum | undefined> = {};
  for (const r of regions) {
    const o = get(r.psgc);
    if (o) mapData[r.psgc] = { v: hasValue(o) ? o.v : null, s: o.s, ...(o.f ? { flags: o.f } : {}) };
  }
  const names = Object.fromEntries(regions.map(r => [r.psgc, r.name]));
  const completeness = bundle.completeness[indicator.id]?.[activeYear];
  const published = regions.filter(r => r.mapped && hasValue(get(r.psgc))).length;
  const mapped = regions.filter(r => r.mapped).length;

  const allYears = [...new Set(bundle.observations.filter(o => o.i === indicator.id).map(o => o.p))].sort();
  const trend: TrendSeries[] = [
    {
      id: 'PH',
      label: t('geo.philippines'),
      color: NATIONAL,
      reference: true,
      points: allYears.map(p => {
        const o = get('PH', p);
        return { p, v: hasValue(o) ? o!.v : null, s: o?.s ?? 'not_available', ...(o?.f ? { flags: o.f } : {}) };
      }),
    },
    ...compareCodes.map(code => ({
      id: code,
      label: codeToRegion.get(code)!.name,
      color: colorOf(code)!,
      points: allYears.map(p => {
        const o = get(code, p);
        return { p, v: hasValue(o) ? o!.v : null, s: o?.s ?? 'not_available', ...(o?.f ? { flags: o.f } : {}) };
      }),
    })),
  ];
  const datasets = bundle.datasets.filter(d => indicator.datasets.includes(d.id));
  const yearIssues = bundle.issues.filter(i => i.indicator === indicator.id && i.period === activeYear);

  /* ---------------------------------------------- shared region × year model */
  const chartRegions = regions.filter(r => allYears.some(p => get(r.psgc, p)) || r.mapped);
  const rows: RowDef[] = chartRegions.map(r => ({ id: r.psgc, label: r.name, short: r.short, ...(colorOf(r.psgc) ? { color: colorOf(r.psgc)! } : {}) }));
  const describe = (g: string, p: string) => {
    const name = g === 'PH' ? t('geo.philippines') : names[g] ?? g;
    const c = cellOf(g, p);
    if (!c) return t('map.noDataYear', { name, year: p });
    if (c.v === null) return t('map.statusYear', { name, status: statusLabel(c.s, lang).toLowerCase(), year: p });
    return t('map.valueYear', { name, value: fmt(c.v), year: p });
  };
  const grid = (cols: string[]): RegionPeriodData => ({ rows, cols, get: cellOf, national: p => cellOf('PH', p), unit, describe, format: fmt });
  const unitText = unitLabel(unit, lang);
  const measureKey = `viz.measure.${indicator.measure}`;
  const measure = hasKey(measureKey) ? t(measureKey) : unitText;
  const meta = (extra: Partial<ChartMeta> = {}): ChartMeta => ({
    sources: datasets.map(d => ({ label: d.sourceLine, table: d.table, href: d.webUrl })),
    period: allYears.length ? `${allYears[0]}–${allYears.at(-1)}` : activeYear,
    unit: unitText,
    updated: datasets.map(d => d.sourceLastUpdated).filter(Boolean).sort().at(-1) ? formatDate(datasets.map(d => d.sourceLastUpdated).filter(Boolean).sort().at(-1)!, lang) : undefined,
    retrieved: datasets.map(d => d.retrievedAt).filter(Boolean).sort().at(-1) ? formatDate(datasets.map(d => d.retrievedAt).filter(Boolean).sort().at(-1)!, lang) : undefined,
    notes: [indicator.caveat ? pick(indicator, 'caveat')! : '', ...breaks.map(b => `${b.year}: ${note(b)}`)].filter(Boolean),
    ...extra,
  });
  const coverage = (p: string) => t('viz.meta.coverageRegions', { count: rows.filter(r => hasValue(get(r.id, p))).length, total: rows.length, year: p });

  /* ------------------------------------------------------- change by region */
  const percent = unit === 'percent';
  const toRow = (g: string, label: string, short: string): ChangeRow => {
    const a = get(g, activeBase);
    const b = get(g);
    const change: Change = activeBase
      ? changeBetween(hasValue(a) ? a!.v : null, hasValue(b) ? b!.v : null, { percent, breakYears, fromPeriod: activeBase, toPeriod: activeYear })
      : { kind: 'missing' };
    return { id: g, label, short, ...(colorOf(g) ? { color: colorOf(g)! } : {}), change, fromText: hasValue(a) ? fmt(a!.v!) : '—', toText: hasValue(b) ? fmt(b!.v!) : '—' };
  };
  const changeRows = rows
    .map(r => toRow(r.id, r.label, r.short))
    .sort((a, b) => {
      const va = a.change.kind === 'pct' || a.change.kind === 'points' ? a.change.value : -Infinity;
      const vb = b.change.kind === 'pct' || b.change.kind === 'points' ? b.change.value : -Infinity;
      return vb - va;
    });
  const higherCount = changeRows.filter(r => (r.change.kind === 'pct' || r.change.kind === 'points') && r.change.value > 0).length;
  const lowerCount = changeRows.filter(r => (r.change.kind === 'pct' || r.change.kind === 'points') && r.change.value < 0).length;

  /* --------------------------------------------------------- size and rate */
  const countId = COUNT_FOR[indicator.id];
  const countInd = countId ? bundle.indicators.find(i => i.id === countId) : undefined;
  const bubbleData: BubbleDatum[] = countId
    ? rows.flatMap(r => {
        const rate = get(r.id);
        const count = index.get(`${countId}|${r.id}|${activeYear}`);
        const pop = index.get(`population_base|${r.id}|${activeYear}`);
        return hasValue(rate) && hasValue(count) && hasValue(pop) && pop!.v! > 0
          ? [{ id: r.id, label: r.label, short: r.short, ...(r.color ? { color: r.color } : {}), rate: rate!.v!, count: count!.v!, population: pop!.v! }]
          : [];
      })
    : [];
  const natRate = get('PH');

  /* -------------------------------------------------- region details panel */
  const focus = hoverRow ?? picked ?? compareCodes.at(-1) ?? null;
  const focusRegion = focus ? codeToRegion.get(focus) : undefined;
  const focusPlaces = focusRegion ? (bundle.places ?? []).filter(p => p.r === focusRegion.psgc).sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0)) : [];
  const yearStats = summarize(rows.map(r => get(r.id)).map(o => (hasValue(o) ? o!.v : null)));

  /* ----------------------------------------------------------------- export */
  const exportRows = [{ psgc: 'PH', name: 'Philippines' }, ...tableRegions.map(r => ({ psgc: r.psgc, name: r.name }))].map(r => {
    const o = get(r.psgc);
    return {
      indicator: indicator.id,
      indicator_label: indicator.label,
      unit,
      year: activeYear,
      geo_code: r.psgc,
      geo_name: r.name,
      value: hasValue(o) ? o!.v : null,
      status: o?.s ?? 'not_available',
      flags: (o?.f ?? []).join(';'),
      dataset: o?.d ?? '',
    };
  });
  const toCsv = () => {
    const cols = Object.keys(exportRows[0]!);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.join(','), ...exportRows.map(r => cols.map(c => esc((r as Record<string, unknown>)[c])).join(','))].join('\n') + '\n';
  };
  const fileBase = `crimewatch-${indicator.id}-${activeYear}`;

  const groups = [...new Set(regionalIndicators.map(i => i.group))];
  const th = 'py-2.5 pr-3 text-left font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2';
  const label = 'mb-1.5 block font-mono-ed text-[11px] font-medium uppercase tracking-[0.12em] text-ed-ink-2';
  const select = 'h-11 w-full border border-ed-rule-strong bg-white px-3 text-[15px] text-ed-ink';
  const action = 'inline-flex h-11 items-center gap-2 border border-ed-navy px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white';
  const indLabel = pick(indicator, 'label');

  return (
    <div key="ready" className="font-sans-ed">
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      {/* Filters: one row above everything they scope */}
      <div className="grid gap-4 border-y border-ed-ink py-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
        <div>
          <label htmlFor="dash-indicator" className={label}>
            {t('dash.indicator')}
          </label>
          <select id="dash-indicator" value={indicator.id} onChange={e => setInd(e.target.value)} className={select}>
            {groups.map(g => (
              <optgroup key={g} label={groupLabel(g)}>
                {regionalIndicators
                  .filter(i => i.group === g)
                  .map(i => (
                    <option key={i.id} value={i.id}>
                      {pick(i, 'label')}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dash-year" className={label}>
            {t('common.year')}
          </label>
          <select id="dash-year" value={activeYear} onChange={e => setYear(e.target.value)} className={select}>
            {[...years].reverse().map(y => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dash-base" className={label}>
            {t('viz.dash.compareWith')}
          </label>
          <select id="dash-base" value={activeBase} onChange={e => setBaseYear(e.target.value)} className={select} disabled={!baseOptions.length}>
            {baseOptions.length ? (
              [...baseOptions].reverse().map(y => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))
            ) : (
              <option value="">{t('viz.dash.noEarlier')}</option>
            )}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(window.location.href).then(
                () => setAnnounce(t('dash.copied')),
                () => setAnnounce(t('dash.copyFailed'))
              );
            }}
            className={action}
          >
            <CopyIcon size={15} aria-hidden="true" /> {t('dash.copyLink')}
          </button>
          <button type="button" onClick={() => download(`${fileBase}.csv`, toCsv(), 'text/csv')} className={action}>
            <DownloadIcon size={15} aria-hidden="true" /> CSV
          </button>
          <button
            type="button"
            onClick={() => download(`${fileBase}.json`, JSON.stringify({ indicator, year: activeYear, rows: exportRows, sources: datasets }, null, 2), 'application/json')}
            className={action}
          >
            <DownloadIcon size={15} aria-hidden="true" /> JSON
          </button>
        </div>
      </div>

      {requestedYearMissing && (
        <p role="status" className="m-0 mt-4 inline-flex items-start gap-2 border-l-4 border-ed-navy bg-ed-navy-tint px-4 py-3 text-[14px] text-ed-ink">
          <InfoIcon size={15} className="mt-0.5 shrink-0 text-ed-navy" aria-hidden="true" />
          {t('dash.yearUnavailable', { requested: year, year: activeYear })}
        </p>
      )}

      {/* What this indicator measures */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-navy">
            {indicator.measure === 'rate' ? unitText : `${measure} · ${unitText}`}
            {indicator.derived ? ` · ${t('dash.computed')}` : ''}
          </p>
          <h2 className="mt-2 font-serif-ed text-[24px] font-semibold leading-tight text-ed-ink max-md:text-[19px]">
            {indLabel}, {activeYear}
          </h2>
          <p className="mt-2 max-w-measure text-[15px] leading-relaxed text-ed-ink-2">{pick(indicator, 'description')}</p>
          {indicator.formula && (
            <p className="mt-1 text-[13px] text-ed-ink-3">
              {t('dash.formula')} <span className="font-mono-ed">{indicator.formula}</span>
            </p>
          )}
          <p className="mt-2 max-w-measure text-[13px] leading-relaxed text-ed-ink-3">{t(`viz.measureNote.${indicator.measure === 'rate' ? 'rate' : ['recorded-incidents', 'reported-cases', 'cleared-incidents', 'solved-incidents'].includes(indicator.measure) ? 'count' : 'other'}` as Key)}</p>
        </div>
        <div className="space-y-3">
          {indicator.caveat && (
            <div className="border-l-4 border-warning-500 bg-warning-50 p-4 text-[14px] leading-relaxed text-ed-ink">
              <p className="m-0 mb-1 inline-flex items-center gap-1.5 font-mono-ed text-[11px] uppercase tracking-[0.12em] text-warning-800">
                <TriangleAlertIcon size={13} aria-hidden="true" /> {t('dash.readWithCare')}
              </p>
              <p className="m-0">{pick(indicator, 'caveat')}</p>
            </div>
          )}
          <div className="border border-ed-rule p-4 text-[14px]">
            <p className="m-0 font-mono-ed text-[11px] uppercase tracking-[0.12em] text-ed-ink-2">{t('dash.availability', { year: activeYear })}</p>
            <div className="mt-2 h-2 w-full bg-ed-paper-3" aria-hidden="true">
              <div className="h-2 bg-ed-navy motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${completeness ?? Math.round((published / mapped) * 100)}%` }} />
            </div>
            <p className="m-0 mt-2 text-ed-ink-2">{t('dash.availabilityText', { published, mapped })}</p>
          </div>
        </div>
      </div>

      {/* Highlighted regions: one selection for every view */}
      <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-ed-rule bg-ed-paper-2 px-3 py-2.5 text-[13px]">
        <span className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{t('viz.dash.selection')}</span>
        {compareCodes.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={t('viz.dash.selection')}>
            {compareCodes.map(code => (
              <li key={code}>
                <button
                  type="button"
                  onClick={() => toggle(code)}
                  onPointerEnter={() => setHoverRow(code)}
                  onPointerLeave={() => setHoverRow(null)}
                  className="inline-flex min-h-[32px] items-center gap-1.5 border border-ed-rule-strong bg-white px-2.5 text-[13px] text-ed-ink hover:border-ed-ink"
                >
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colorOf(code) }} aria-hidden="true" />
                  {codeToRegion.get(code)?.name}
                  <XIcon size={12} aria-hidden="true" />
                  <span className="visually-hidden">{t('dash.removeRegion', { name: codeToRegion.get(code)?.name ?? code })}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-ed-ink-3">{t('viz.dash.selectionHint')}</span>
        )}
      </div>

      {/* Map + table */}
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <section aria-labelledby="map-h">
          <h3 id="map-h" className="mb-3 font-serif-ed text-[18px] font-semibold text-ed-ink">
            {t('dash.mapHeading')}
          </h3>
          {indicator.mappable ? (
            <ChoroplethMap
              topology={topo}
              data={mapData}
              names={names}
              unit={unit}
              year={activeYear}
              label={indLabel}
              selected={compareCodes}
              onToggle={toggle}
              breaks={sharedBreaks}
              {...(domain ? { domain } : {})}
              highlight={hoverRow}
              onHover={setHoverRow}
              legendNote={allYears.length > 1 ? t('viz.map.legendShared', { from: years[0] ?? activeYear, to: years.at(-1) ?? activeYear }) : undefined}
              lang={lang}
            />
          ) : (
            <div className="border-l-4 border-ed-navy bg-ed-paper-2 p-5 text-[15px] leading-relaxed text-ed-ink-2">
              <p className="m-0 mb-1 inline-flex items-center gap-1.5 font-mono-ed text-[11px] uppercase tracking-[0.12em] text-ed-navy">
                <InfoIcon size={13} aria-hidden="true" /> {t('dash.notMapped')}
              </p>
              <p className="m-0">{t('dash.notMappedBody')}</p>
              {regionalIndicators.some(i => i.id === `${indicator.id}_rate`) && (
                <button type="button" onClick={() => setInd(`${indicator.id}_rate`)} className="mt-3 text-[14px] font-medium text-ed-navy underline">
                  {t('dash.showRate')}
                </button>
              )}
            </div>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-ed-ink-3">{t('dash.nirNote')}</p>

          {/* Drill-down: the region under the pointer, or the last one chosen */}
          <div className="mt-6 border-t-2 border-ed-navy bg-ed-paper-2 p-4" data-region-panel>
            {focusRegion ? (
              <>
                <p className="m-0 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{t('viz.panel.eyebrow')}</p>
                <p className="m-0 mt-1 font-serif-ed text-[17px] font-semibold text-ed-ink">{focusRegion.name}</p>
                <dl className="m-0 mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                  <dt className="text-ed-ink-3">{activeYear}</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums text-ed-ink">{hasValue(get(focusRegion.psgc)) ? fmt(get(focusRegion.psgc)!.v!) : get(focusRegion.psgc) ? statusShort(get(focusRegion.psgc)!.s, lang) : noData(lang)}</dd>
                  <dt className="text-ed-ink-3">{t('geo.philippines')}</dt>
                  <dd className="m-0 text-right tabular-nums text-ed-ink-2">{hasValue(get('PH')) ? fmt(get('PH')!.v!) : '—'}</dd>
                  {yearStats && (
                    <>
                      <dt className="text-ed-ink-3">{t('viz.dist.median')}</dt>
                      <dd className="m-0 text-right tabular-nums text-ed-ink-2">{fmt(yearStats.median)}</dd>
                    </>
                  )}
                  {activeBase && (
                    <>
                      <dt className="text-ed-ink-3">{t('viz.panel.since', { year: activeBase })}</dt>
                      <dd className="m-0 text-right tabular-nums text-ed-ink-2">
                        {(c => (c.kind === 'pct' ? formatChange(c.value) : c.kind === 'points' ? formatPointChange(c.value, lang) : c.kind === 'not-comparable' ? t('dash.methodChanged') : '—'))(toRow(focusRegion.psgc, '', '').change)}
                      </dd>
                    </>
                  )}
                </dl>
                <p className="m-0 mt-3">
                  <a href={path(`/regions/${focusRegion.slug}/`)} className="inline-flex items-center gap-1 text-[14px] font-medium text-ed-navy underline underline-offset-2">
                    {t('viz.panel.open', { name: focusRegion.short })} <ArrowRightIcon size={14} aria-hidden="true" />
                  </a>
                </p>
                {focusPlaces.length > 0 && (
                  <div className="mt-3 border-t border-ed-rule pt-3">
                    <p className="m-0 text-[12px] leading-relaxed text-ed-ink-2">{t('viz.panel.below', { count: focusPlaces.length })}</p>
                    <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[13px]">
                      {focusPlaces.slice(0, 12).map(p => (
                        <li key={p.s}>
                          <a href={path(`/places/${p.s}/`)} className="text-ed-ink underline-offset-2 hover:text-ed-navy hover:underline">
                            {p.n}
                          </a>
                        </li>
                      ))}
                      {focusPlaces.length > 12 && <li className="text-ed-ink-3">{t('viz.panel.more', { count: focusPlaces.length - 12 })}</li>}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <p className="m-0 text-[13px] leading-relaxed text-ed-ink-2">{t('viz.panel.empty')}</p>
            )}
          </div>
        </section>

        <section aria-labelledby="table-h">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="table-h" className="font-serif-ed text-[18px] font-semibold text-ed-ink">
              {t('dash.tableHeading')}
            </h3>
            <p className="m-0 text-[12px] text-ed-ink-3">{t('dash.tableHint')}</p>
          </div>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-[14px]">
              <caption className="visually-hidden">{t('dash.tableCaption', { indicator: indLabel, year: activeYear })}</caption>
              <thead>
                <tr className="border-b border-ed-ink">
                  <th scope="col" className={th}>
                    <span className="visually-hidden">{t('dash.compare')}</span>
                  </th>
                  <th scope="col" className={th} aria-sort={sort.key === 'region' ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => setSort(s => ({ key: 'region', dir: s.key === 'region' ? (-s.dir as 1 | -1) : 1 }))}>
                      {t('common.region')} {sort.key === 'region' && (sort.dir === 1 ? <ArrowDownIcon size={11} aria-hidden="true" /> : <ArrowUpIcon size={11} aria-hidden="true" />)}
                    </button>
                  </th>
                  <th scope="col" className={`${th} text-right`} aria-sort={sort.key === 'value' ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => setSort(s => ({ key: 'value', dir: s.key === 'value' ? (-s.dir as 1 | -1) : -1 }))}>
                      {activeYear} {sort.key === 'value' && (sort.dir === 1 ? <ArrowUpIcon size={11} aria-hidden="true" /> : <ArrowDownIcon size={11} aria-hidden="true" />)}
                    </button>
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    {t('dash.vs', { year: prevYear })}
                  </th>
                  <th scope="col" className={th}>
                    {t('dash.notes')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {[{ psgc: 'PH', name: t('geo.philippines'), slug: '', mapped: true }, ...sorted].map(r => {
                  const o = get(r.psgc);
                  const ch = changeOf(r.psgc);
                  const isNational = r.psgc === 'PH';
                  const checked = compareCodes.includes(r.psgc);
                  const rowIssues = yearIssues.filter(i => i.geo === r.psgc && i.rule !== 'large-change');
                  return (
                    <tr
                      key={r.psgc}
                      onPointerEnter={() => !isNational && setHoverRow(r.psgc)}
                      onPointerLeave={() => setHoverRow(null)}
                      className={`border-b border-ed-rule transition-colors duration-150 ${isNational ? 'bg-ed-paper-2 font-semibold' : ''} ${checked ? 'bg-ed-navy-tint' : ''} ${hoverRow === r.psgc ? 'bg-ed-paper-3' : ''}`}
                    >
                      <td className="w-10 py-2 pr-2 align-top">
                        {!isNational && (
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-[#0b4fd9]"
                            checked={checked}
                            onChange={() => toggle(r.psgc)}
                            aria-label={t('dash.compareRegion', { name: r.name })}
                          />
                        )}
                      </td>
                      <th scope="row" className="py-2 pr-3 text-left align-top font-normal text-ed-ink">
                        {isNational ? (
                          <a href={path('/national/')} className="font-semibold text-ed-ink underline-offset-2 hover:text-ed-navy">
                            {t('geo.philippines')}
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            {colorOf(r.psgc) && <span className="inline-block h-2 w-2 rounded-full" style={{ background: colorOf(r.psgc) }} aria-hidden="true" />}
                            <a href={path(`/regions/${r.slug}/`)} className="text-ed-ink underline-offset-2 hover:text-ed-navy">
                              {r.name}
                            </a>
                          </span>
                        )}
                      </th>
                      <td className="py-2 pr-3 text-right align-top tabular-nums text-ed-ink">
                        {hasValue(o) ? formatValue(o!.v, unit) : <span className="text-ed-ink-3">{o ? statusShort(o.s, lang) : noData(lang)}</span>}
                      </td>
                      <td className="py-2 pr-3 text-right align-top tabular-nums text-ed-ink-2">
                        {ch === 'break' ? <span className="text-[12px] text-ed-ink-3">{t('dash.methodChanged')}</span> : ch ?? '—'}
                      </td>
                      <td className="py-2 align-top text-[12px] text-ed-ink-3">
                        {(o?.f ?? [])
                          .filter(f => ['preliminary', 'large-change', 'reclassified', 'regional-structure-pre-2024'].includes(f))
                          .map(f => (
                            <span key={f} className="mr-1.5 inline-flex items-center gap-1">
                              {f === 'large-change' && <TriangleAlertIcon size={11} aria-hidden="true" className="text-warning-800" />}
                              {flagLabel(f, lang)}
                            </span>
                          ))}
                        {rowIssues.map((i, k) => (
                          <span key={k} className="mr-1.5 inline-flex items-center gap-1" title={qaMessage(i, lang).text}>
                            <TriangleAlertIcon size={11} aria-hidden="true" className="text-warning-800" /> {t('stat.checkSource')}
                          </span>
                        ))}
                        {o && !hasValue(o) && statusLabel(o.s, lang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Change between two years */}
      <Section
        id="change"
        title={activeBase ? t('viz.div.title', { from: activeBase, to: activeYear }) : t('viz.div.titleNone')}
        lede={t(percent ? 'viz.div.ledePoints' : 'viz.div.ledePct')}
      >
        <Reveal minHeight={420}>
          {activeBase ? (
            <ChartFrame
              id="chart-change"
              lang={lang}
              measure={percent ? t('viz.measure.pointChange') : t('viz.measure.pctChange')}
              title={t('viz.div.chartTitle', { indicator: indLabel, from: activeBase, to: activeYear })}
              subtitle={t('viz.div.summary', { higher: higherCount, lower: lowerCount, total: changeRows.length })}
              meta={meta({
                period: `${activeBase} → ${activeYear}`,
                coverage: coverage(activeYear),
                method: [t(percent ? 'viz.method.pointChange' : 'viz.method.pctChange'), t('viz.method.breaks')],
              })}
            >
              <DivergingBars rows={changeRows} national={toRow('PH', t('geo.philippines'), t('geo.philippines'))} from={activeBase} to={activeYear} percent={percent} hoverRow={hoverRow} onHoverRow={setHoverRow} lang={lang} />
              <p className="m-0 mt-3 max-w-measure text-[13px] leading-relaxed text-ed-ink-2">{t('viz.div.caution')}</p>
            </ChartFrame>
          ) : (
            <p className="m-0 border-l-4 border-ed-navy bg-ed-paper-2 p-4 text-[14px] text-ed-ink-2">{t('viz.div.onlyOne', { year: activeYear })}</p>
          )}
        </Reveal>
      </Section>

      {/* Spread, and size against rate */}
      <Section id="compare" title={t('viz.dash.compareTitle')} lede={t('viz.dash.compareLede')}>
        <Reveal minHeight={460}>
          <div className="grid gap-12 xl:grid-cols-2">
            <ChartFrame
              id="chart-distribution"
              lang={lang}
              measure={measure}
              title={t('viz.dist.title', { indicator: indLabel })}
              subtitle={t('viz.dist.subtitle')}
              meta={meta({ period: years.length ? `${years[0]}–${years.at(-1)}` : activeYear, coverage: coverage(activeYear), method: [t('viz.method.quartiles'), t('viz.method.outliers')] })}
            >
              {years.length ? (
                <Distribution {...grid(years)} hoverRow={hoverRow} onHoverRow={setHoverRow} activeCol={activeYear} tick={v => formatValue(v, unit, { compact: true })} title={t('viz.dist.title', { indicator: indLabel })} lang={lang} />
              ) : (
                <p className="text-[14px] text-ed-ink-2">{t('chart.empty')}</p>
              )}
            </ChartFrame>
            <ChartFrame
              id="chart-bubble"
              lang={lang}
              measure={t('viz.measure.rateAndCount')}
              title={t('viz.bubble.title', { year: activeYear })}
              subtitle={countInd ? t('viz.bubble.subtitle', { count: pick(countInd, 'label') }) : undefined}
              meta={
                countInd
                  ? meta({
                      period: activeYear,
                      coverage: t('viz.meta.coverageRegions', { count: bubbleData.length, total: rows.length, year: activeYear }),
                      method: [t('viz.method.bubbleArea'), t('viz.method.logScale')],
                      notes: [t('viz.bubble.caution'), t('viz.bubble.noDensity'), ...(meta().notes ?? [])],
                    })
                  : undefined
              }
              table={
                bubbleData.length ? (
                  <table className="w-full border-collapse text-left text-[13px]">
                    <caption className="visually-hidden">{t('viz.bubble.title', { year: activeYear })}</caption>
                    <thead>
                      <tr className="border-b border-ed-ink">
                        {[t('common.region'), t('viz.bubble.population'), countInd ? pick(countInd, 'short') : '', indicator.short ? pick(indicator, 'short') : indLabel].map((h, i) => (
                          <th key={i} scope="col" className={`py-2 pr-4 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 ${i ? 'text-right' : ''}`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...bubbleData]
                        .sort((a, b) => b.population - a.population)
                        .map(d => (
                          <tr key={d.id} className="border-b border-ed-rule">
                            <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                              {d.label}
                            </th>
                            <td className="py-1.5 pr-4 text-right tabular-nums">{formatValue(d.population, 'persons')}</td>
                            <td className="py-1.5 pr-4 text-right tabular-nums">{formatValue(d.count, 'count')}</td>
                            <td className="py-1.5 pr-4 text-right tabular-nums">{fmt(d.rate)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                ) : undefined
              }
            >
              {countInd && bubbleData.length >= 3 ? (
                <Bubble
                  data={bubbleData}
                  nationalRate={hasValue(natRate) ? natRate!.v! : null}
                  hoverRow={hoverRow}
                  onHoverRow={setHoverRow}
                  formatRate={v => formatValue(v, unit)}
                  formatCount={v => formatValue(v, 'count')}
                  formatPop={v => formatValue(v, 'persons', { compact: true })}
                  rateLabel={pick(indicator, 'short')}
                  countLabel={pick(countInd, 'short')}
                  title={t('viz.bubble.title', { year: activeYear })}
                  lang={lang}
                />
              ) : (
                <div className="border-l-4 border-ed-navy bg-ed-paper-2 p-4 text-[14px] leading-relaxed text-ed-ink-2">
                  <p className="m-0">{t('viz.bubble.unavailable')}</p>
                  <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
                    {Object.keys(COUNT_FOR)
                      .map(id => regionalIndicators.find(i => i.id === id))
                      .filter((i): i is Indicator => !!i)
                      .map(i => (
                        <li key={i.id}>
                          <button type="button" onClick={() => setInd(i.id)} className="text-[14px] font-medium text-ed-navy underline">
                            {pick(i, 'label')}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </ChartFrame>
          </div>
        </Reveal>
      </Section>

      {/* Over time */}
      <Section
        id="time"
        title={t('dash.overTime')}
        lede={t('viz.time.lede')}
        aside={
          <Segmented
            name="time-view"
            label={t('viz.time.show')}
            value={view}
            onChange={setView}
            options={[
              { value: 'lines', label: t('viz.time.lines') },
              { value: 'heatmap', label: t('viz.time.heatmap') },
              { value: 'ridges', label: t('viz.time.ridges') },
            ]}
          />
        }
      >
        <Reveal minHeight={380} id="time-view">
          {view === 'lines' && (
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Segmented
                  name="time-scale"
                  label={t('viz.trend.scale')}
                  value={indexed ? 'indexed' : 'values'}
                  onChange={v => setIndexed(v === 'indexed')}
                  options={[
                    { value: 'values', label: t('viz.trend.values') },
                    { value: 'indexed', label: t('viz.trend.indexed') },
                  ]}
                />
                {compareCodes.length === 0 && <p className="m-0 text-[13px] text-ed-ink-3">{t('dash.selectHint')}</p>}
              </div>
              <TrendChart
                title={`${indLabel}${indicator.unit !== 'count' ? ` (${unitText})` : ''}`}
                description={allYears.length ? t('dash.trendDescription', { from: allYears[0]!, to: allYears.at(-1)! }) : undefined}
                series={trend}
                unit={unit}
                breaks={breaks.map(b => ({ year: b.year, note: note(b) }))}
                indexed={indexed}
                animate
                measure={indexed ? t('viz.measure.index') : measure}
                meta={meta({ method: indexed ? [t('viz.method.index')] : undefined })}
                lang={lang}
              />
            </div>
          )}
          {view === 'heatmap' && (
            <ChartFrame
              id="chart-heatmap"
              lang={lang}
              measure={measure}
              title={t('viz.heatmap.title', { indicator: indLabel })}
              subtitle={t('viz.heatmap.subtitle')}
              controls={
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] text-ed-ink">
                  <input type="checkbox" checked={showValues} onChange={e => setShowValues(e.target.checked)} className="h-4 w-4 accent-[#0b4fd9]" />
                  {t('viz.heatmap.showValues')}
                </label>
              }
              legend={
                <Legend
                  label={t('chart.legend')}
                  items={[
                    ...SEQUENTIAL.slice(0, sharedBreaks.length + 1).map((c, i, a) => ({
                      id: c,
                      color: c,
                      shape: 'square' as const,
                      label: heatDomain ? `${fmt(i === 0 ? heatDomain[0] : sharedBreaks[i - 1]!)}–${fmt(i === a.length - 1 ? heatDomain[1] : sharedBreaks[i]!)}` : '',
                    })),
                    { id: 'nodata', color: '', shape: 'hatch' as const, label: t('map.noDataPublished') },
                  ]}
                />
              }
              meta={meta({ coverage: coverage(activeYear), method: [t('viz.method.classes')] })}
            >
              <Heatmap
                {...grid(allYears)}
                breaks={sharedBreaks}
                activeCol={activeYear}
                hoverRow={hoverRow}
                onHoverRow={setHoverRow}
                onPick={(row, col) => {
                  if (years.includes(col)) setYear(col);
                  if (row !== 'PH') setPicked(row);
                }}
                showValues={showValues}
                caption={t('viz.heatmap.title', { indicator: indLabel })}
                lang={lang}
              />
            </ChartFrame>
          )}
          {view === 'ridges' && (
            <ChartFrame
              id="chart-ridges"
              lang={lang}
              measure={measure}
              title={t('viz.ridge.title', { indicator: indLabel })}
              subtitle={t('viz.ridge.subtitle')}
              meta={meta({ coverage: coverage(activeYear), method: [t('viz.method.ridge')] })}
            >
              {years.length >= 3 ? (
                <Ridgeline {...grid(years)} hoverRow={hoverRow} onHoverRow={setHoverRow} activeCol={activeYear} title={t('viz.ridge.title', { indicator: indLabel })} lang={lang} />
              ) : (
                <div className="border-l-4 border-ed-navy bg-ed-paper-2 p-4 text-[14px] leading-relaxed text-ed-ink-2">
                  <p className="m-0">{t('viz.ridge.tooShort', { count: years.length })}</p>
                  {indicator.id !== 'murder_rate' && regionalIndicators.some(i => i.id === 'murder_rate') && (
                    <button type="button" onClick={() => setInd('murder_rate')} className="mt-2 text-[14px] font-medium text-ed-navy underline">
                      {t('viz.ridge.tryLongest')}
                    </button>
                  )}
                </div>
              )}
            </ChartFrame>
          )}
        </Reveal>
        {breaks.length > 0 && (
          <ul className="mt-3 list-none space-y-1 p-0 text-[13px] text-ed-ink-2">
            {breaks.map(b => (
              <li key={b.id}>
                <span className="font-semibold">{b.year}:</span> {note(b)}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* Sources and quality notes for this view */}
      <section aria-labelledby="src-h" className="mt-10 border-t border-ed-rule pt-6 text-[13px] leading-relaxed text-ed-ink-3">
        <h3 id="src-h" className="mb-2 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-2">
          {t('dash.sourcesHeading')}
        </h3>
        <ul className="m-0 list-none space-y-1 p-0">
          {datasets.map(d => (
            <li key={d.id}>
              {d.sourceLine} — {d.table}: “{d.title}”. {d.sourceLastUpdated ? `${t('viz.meta.updatedBySource', { date: formatDate(d.sourceLastUpdated, lang) })}. ` : ''}
              <a href={d.webUrl} target="_blank" rel="noopener noreferrer" className="text-ed-ink-3 underline hover:text-ed-navy">
                {t('common.originalTable')}
                <span className="visually-hidden"> {t('common.newTab')}</span>
              </a>{' '}
              ·{' '}
              <a href={path(`/data/#${d.id}`)} className="text-ed-ink-3 underline hover:text-ed-navy">
                {t('common.datasetDetails')}
              </a>
            </li>
          ))}
        </ul>
        {yearIssues.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-ed-navy underline underline-offset-2">
              {t(yearIssues.length === 1 ? 'dash.qualityNotes.one' : 'dash.qualityNotes.other', { count: yearIssues.length, year: activeYear })}
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {yearIssues.map((i, k) => (
                <li key={k}>
                  <span className="font-semibold text-ed-ink-2">{i.geo === 'PH' ? t('geo.philippines') : codeToRegion.get(i.geo ?? '')?.name}:</span>{' '}
                  {(m => <span lang={m.lang === lang ? undefined : 'en'}>{m.text}</span>)(qaMessage(i, lang))}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}

export default function Dashboard(props: { lang?: Lang }) {
  return (
    <ErrorBoundary lang={props.lang}>
      <DashboardView {...props} />
    </ErrorBoundary>
  );
}
