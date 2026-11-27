/**
 * Interactive public safety dashboard. Loads the static data API
 * (/data/v1/dashboard.json) and the regional geometry, keeps its state in
 * the URL so every view can be shared, and exports exactly what it shows.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Topology } from 'topojson-specification';
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, DownloadIcon, InfoIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import type { Indicator, Observation, QaIssue, Region } from '../../lib/types';
import { flagLabel, formatChange, formatPointChange, formatValue, noData, statusLabel, statusShort, unitLabel } from '../../lib/format';
import { getI18n, type Key, type Lang } from '../../i18n/client';
import { qaMessage } from '../../lib/quality-rules';
import ChoroplethMap, { type MapDatum } from './ChoroplethMap';
import ErrorBoundary from './ErrorBoundary';
import TrendChart, { type TrendSeries } from './TrendChart';

interface Bundle {
  generatedAt: string;
  indicators: Indicator[];
  regions: Omit<Region, 'aliases'>[];
  observations: Observation[];
  completeness: Record<string, Record<string, number>>;
  seriesBreaks: { id: string; indicators: string[]; year: number; note: string; source: string }[];
  issues: QaIssue[];
  datasets: { id: string; title: string; table: string; webUrl: string; sourceLine: string; sourceLastUpdated: string | null }[];
}

const SERIES_COLORS = ['#0b4fd9', '#eb6834', '#1baf7a', '#eda100'];
const NATIONAL_COLOR = '#0c1b33';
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
  if (typeof window === 'undefined') return { i: DEFAULT_INDICATOR, y: '', c: [] as string[] };
  const q = new URLSearchParams(window.location.search);
  return { i: q.get('i') ?? DEFAULT_INDICATOR, y: q.get('y') ?? '', c: (q.get('c') ?? '').split(',').filter(Boolean) };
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

function DashboardView({ lang: langProp }: { lang?: Lang }) {
  const { lang, t, path, pick, note } = getI18n(langProp);
  const groupLabel = (g: string) => (GROUP_KEY[g] ? t(GROUP_KEY[g]) : g);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [topo, setTopo] = useState<Topology | null>(null);
  const [error, setError] = useState<string | null>(null);
  const initial = useMemo(readUrl, []);
  const [ind, setInd] = useState(initial.i);
  const [year, setYear] = useState(initial.y);
  const [compare, setCompare] = useState<string[]>(initial.c);
  const [sort, setSort] = useState<{ key: 'region' | 'value'; dir: 1 | -1 }>({ key: 'region', dir: 1 });
  const [announce, setAnnounce] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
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
  }, [attempt]);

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
  const compareCodes = compare.map(s => slugToCode.get(s)).filter((c): c is string => !!c);

  // Keep the URL in step with the view so it can be shared.
  useEffect(() => {
    if (!indicator || !activeYear) return;
    const q = new URLSearchParams();
    q.set('i', indicator.id);
    q.set('y', activeYear);
    if (compare.length) q.set('c', compare.join(','));
    window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}`);
  }, [indicator, activeYear, compare]);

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
          <div className="grid gap-4 border-y border-ed-ink py-5 md:grid-cols-[2fr_1fr_auto]">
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

  const unit = indicator.unit;
  const get = (g: string, p = activeYear) => index.get(`${indicator.id}|${g}|${p}`);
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
    setCompare(prev => {
      if (prev.includes(r.slug)) {
        setAnnounce(t('dash.removed', { name: r.name }));
        return prev.filter(s => s !== r.slug);
      }
      if (prev.length >= MAX_COMPARE) {
        setAnnounce(t('dash.max', { max: MAX_COMPARE }));
        return prev;
      }
      setAnnounce(t('dash.added', { name: r.name }));
      return [...prev, r.slug];
    });
  };

  const tableRegions = regions.filter(r => get(r.psgc) || r.mapped);
  const sorted = [...tableRegions].sort((a, b) => {
    if (sort.key === 'region') return 0;
    const va = get(a.psgc)?.v ?? -Infinity;
    const vb = get(b.psgc)?.v ?? -Infinity;
    return (va - vb) * sort.dir;
  });
  if (sort.key === 'region' && sort.dir === -1) sorted.reverse();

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
      color: NATIONAL_COLOR,
      reference: true,
      points: allYears.map(p => {
        const o = get('PH', p);
        return { p, v: hasValue(o) ? o!.v : null, s: o?.s ?? 'not_available', ...(o?.f ? { flags: o.f } : {}) };
      }),
    },
    ...compareCodes.map((code, i) => ({
      id: code,
      label: codeToRegion.get(code)!.name,
      color: SERIES_COLORS[i]!,
      points: allYears.map(p => {
        const o = get(code, p);
        return { p, v: hasValue(o) ? o!.v : null, s: o?.s ?? 'not_available', ...(o?.f ? { flags: o.f } : {}) };
      }),
    })),
  ];
  const breaks = bundle.seriesBreaks.filter(b => b.indicators.includes(indicator.id));
  const datasets = bundle.datasets.filter(d => indicator.datasets.includes(d.id));
  const yearIssues = bundle.issues.filter(i => i.indicator === indicator.id && i.period === activeYear);

  const exportRows = [
    { psgc: 'PH', name: 'Philippines' },
    ...tableRegions.map(r => ({ psgc: r.psgc, name: r.name })),
  ].map(r => {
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

  return (
    <div key="ready" className="font-sans-ed">
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>

      {/* Filters: one row above the charts */}
      <div className="grid gap-4 border-y border-ed-ink py-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end">
        <div>
          <label htmlFor="dash-indicator" className="mb-1.5 block font-mono-ed text-[11px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
            {t('dash.indicator')}
          </label>
          <select
            id="dash-indicator"
            value={indicator.id}
            onChange={e => setInd(e.target.value)}
            className="h-11 w-full border border-ed-rule-strong bg-white px-3 text-[15px] text-ed-ink"
          >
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
          <label htmlFor="dash-year" className="mb-1.5 block font-mono-ed text-[11px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
            {t('common.year')}
          </label>
          <select
            id="dash-year"
            value={activeYear}
            onChange={e => setYear(e.target.value)}
            className="h-11 w-full border border-ed-rule-strong bg-white px-3 text-[15px] text-ed-ink"
          >
            {[...years].reverse().map(y => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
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
            className="inline-flex h-11 items-center gap-2 border border-ed-navy px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white"
          >
            <CopyIcon size={15} aria-hidden="true" /> {t('dash.copyLink')}
          </button>
          <button
            type="button"
            onClick={() => download(`${fileBase}.csv`, toCsv(), 'text/csv')}
            className="inline-flex h-11 items-center gap-2 border border-ed-navy px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white"
          >
            <DownloadIcon size={15} aria-hidden="true" /> CSV
          </button>
          <button
            type="button"
            onClick={() => download(`${fileBase}.json`, JSON.stringify({ indicator, year: activeYear, rows: exportRows, sources: datasets }, null, 2), 'application/json')}
            className="inline-flex h-11 items-center gap-2 border border-ed-navy px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white"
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
            {groupLabel(indicator.group)} · {unitLabel(unit, lang)}
            {indicator.derived ? ` · ${t('dash.computed')}` : ''}
          </p>
          <h2 className="mt-2 font-serif-ed text-[24px] font-semibold leading-tight text-ed-ink max-md:text-[19px]">
            {pick(indicator, 'label')}, {activeYear}
          </h2>
          <p className="mt-2 max-w-measure text-[15px] leading-relaxed text-ed-ink-2">{pick(indicator, 'description')}</p>
          {indicator.formula && (
            <p className="mt-1 text-[13px] text-ed-ink-3">
              {t('dash.formula')} <span className="font-mono-ed">{indicator.formula}</span>
            </p>
          )}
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
              <div className="h-2 bg-ed-navy" style={{ width: `${completeness ?? Math.round((published / mapped) * 100)}%` }} />
            </div>
            <p className="m-0 mt-2 text-ed-ink-2">
              {t('dash.availabilityText', { published, mapped })}
            </p>
          </div>
        </div>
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
              label={pick(indicator, 'label')}
              selected={compareCodes}
              onToggle={toggle}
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
          <p className="mt-3 text-[12px] leading-relaxed text-ed-ink-3">
            {t('dash.nirNote')}
          </p>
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
              <caption className="visually-hidden">
                {t('dash.tableCaption', { indicator: pick(indicator, 'label'), year: activeYear })}
              </caption>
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
                    <tr key={r.psgc} className={`border-b border-ed-rule ${isNational ? 'bg-ed-paper-2 font-semibold' : ''} ${checked ? 'bg-ed-navy-tint' : ''}`}>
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
                          <a href={path(`/regions/${r.slug}/`)} className="text-ed-ink underline-offset-2 hover:text-ed-navy">
                            {r.name}
                          </a>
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

      {/* Compare over time */}
      <section aria-labelledby="trend-h" className="mt-12 border-t border-ed-rule pt-8">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h3 id="trend-h" className="font-serif-ed text-[20px] font-semibold text-ed-ink">
            {t('dash.overTime')}
          </h3>
          {compareCodes.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {compareCodes.map(code => (
                <button
                  key={code}
                  type="button"
                  onClick={() => toggle(code)}
                  className="inline-flex items-center gap-1.5 border border-ed-rule-strong px-2.5 py-1 text-[13px] text-ed-ink hover:border-ed-ink"
                >
                  {codeToRegion.get(code)?.short} <XIcon size={12} aria-hidden="true" />
                  <span className="visually-hidden">{t('dash.removeRegion', { name: codeToRegion.get(code)?.name ?? code })}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="m-0 text-[13px] text-ed-ink-3">{t('dash.selectHint')}</p>
          )}
        </div>
        <TrendChart
          title={`${pick(indicator, 'label')}${indicator.unit !== 'count' ? ` (${unitLabel(unit, lang)})` : ''}`}
          description={allYears.length ? t('dash.trendDescription', { from: allYears[0]!, to: allYears.at(-1)! }) : undefined}
          series={trend}
          unit={unit}
          breaks={breaks.map(b => ({ year: b.year, note: note(b) }))}
          lang={lang}
        />
        {breaks.length > 0 && (
          <ul className="mt-3 list-none space-y-1 p-0 text-[13px] text-ed-ink-2">
            {breaks.map(b => (
              <li key={b.id}>
                <span className="font-semibold">{b.year}:</span> {note(b)}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Sources and quality notes for this view */}
      <section aria-labelledby="src-h" className="mt-10 border-t border-ed-rule pt-6 text-[13px] leading-relaxed text-ed-ink-3">
        <h3 id="src-h" className="mb-2 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink-2">
          {t('dash.sourcesHeading')}
        </h3>
        <ul className="m-0 list-none space-y-1 p-0">
          {datasets.map(d => (
            <li key={d.id}>
              {d.sourceLine} — {d.table}: “{d.title}”.{' '}
              <a href={d.webUrl} target="_blank" rel="noopener noreferrer" className="text-ed-ink-3 underline hover:text-ed-navy">
                {t('common.originalTable')}<span className="visually-hidden"> {t('common.newTab')}</span>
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
                  <span className="font-semibold text-ed-ink-2">{i.geo === 'PH' ? t('geo.philippines') : codeToRegion.get(i.geo ?? '')?.name}:</span> {(m => <span lang={m.lang === lang ? undefined : 'en'}>{m.text}</span>)(qaMessage(i, lang))}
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
