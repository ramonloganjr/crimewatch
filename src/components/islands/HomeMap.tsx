/**
 * The crime map on the homepage: the same map component, data loader,
 * colour scale and published figures as the dashboard (ChoroplethMap,
 * useMapBundle, src/lib/map-data.ts), so the two maps always agree. It
 * offers the crime rates published by region, the years they cover, the
 * national figure, details for the region under the pointer or chosen, and
 * a link that opens the same view in the dashboard.
 */
import { useMemo, useState } from 'react';
import { ArrowRightIcon, TriangleAlertIcon } from 'lucide-react';
import { formatValue, statusLabel, unitLabel } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';
import { hasValue, indexObservations, mapDataFor, mapScaleFor, regionalYears } from '../../lib/map-data';
import { summarize } from '../../lib/stats';
import { useMapBundle } from '../charts/useMapBundle';
import { Segmented } from '../charts/Frame';
import ChoroplethMap from './ChoroplethMap';
import ErrorBoundary from './ErrorBoundary';

/** Crime rates published by region, in the order offered. */
const OPTIONS = ['poi_index_rate', 'murder_rate', 'all_incidents_rate'] as const;

function HomeMapView({ lang: langProp }: { lang?: Lang }) {
  const { lang, t, path, pick } = getI18n(langProp);
  const { bundle, topo, error, retry } = useMapBundle();
  const [ind, setInd] = useState<string>(OPTIONS[0]);
  const [year, setYear] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const index = useMemo(() => indexObservations(bundle?.observations ?? []), [bundle]);

  const shell = 'grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:gap-12';
  if (error)
    return (
      <div role="alert" className="border-l-4 border-warning-500 bg-warning-50 p-5 font-sans-ed text-[15px] text-ed-ink">
        <p className="m-0 inline-flex items-start gap-2">
          <TriangleAlertIcon size={16} className="mt-0.5 shrink-0 text-warning-800" aria-hidden="true" />
          <span>{t(error === 'timeout' ? 'dash.loadTimeout' : 'dash.loadError')}</span>
        </p>
        <button type="button" onClick={retry} className="mt-3 inline-flex h-11 items-center border border-ed-navy bg-white px-4 text-sm font-medium text-ed-navy hover:bg-ed-navy hover:text-white">
          {t('dash.retry')}
        </button>
      </div>
    );
  if (!bundle || !topo)
    return (
      <div role="status" aria-busy="true" className={`${shell} font-sans-ed`}>
        <span className="visually-hidden">{t('dash.loading')}</span>
        <div aria-hidden="true" className="aspect-[38/60] w-full max-w-[460px] animate-pulse bg-ed-paper-2 motion-reduce:animate-none" />
        <div aria-hidden="true" className="animate-pulse space-y-4 motion-reduce:animate-none">
          <div className="h-10 w-3/4 bg-ed-paper-3" />
          <div className="h-24 bg-ed-paper-2" />
          <div className="h-40 bg-ed-paper-2" />
        </div>
      </div>
    );

  const indicators = OPTIONS.map(id => bundle.indicators.find(i => i.id === id)).filter((i): i is NonNullable<typeof i> => !!i);
  const indicator = indicators.find(i => i.id === ind) ?? indicators[0];
  if (!indicator) return null;
  const years = regionalYears(bundle.observations, indicator.id);
  const activeYear = years.includes(year) ? year : years.at(-1) ?? '';
  const regions = bundle.regions;
  const unit = indicator.unit;
  const fmt = (v: number) => formatValue(v, unit);
  const data = mapDataFor(index, regions, indicator.id, activeYear);
  const scale = mapScaleFor(indicator, bundle.observations, regions, activeYear);
  const nat = index.get(`${indicator.id}|PH|${activeYear}`);
  const national = hasValue(nat) ? nat!.v! : null;
  const names = Object.fromEntries(regions.map(r => [r.psgc, r.name]));
  const shortNames = Object.fromEntries(regions.map(r => [r.psgc, r.short]));
  const stats = summarize(regions.filter(r => r.mapped).map(r => data[r.psgc]?.v ?? null));
  const focus = hover ?? chosen;
  const focusRegion = focus ? regions.find(r => r.psgc === focus) : undefined;
  const focusDatum = focus ? data[focus] : undefined;
  const label = pick(indicator, 'label');
  // One line per publisher, its tables listed once: "PNP CIRAS (Tables 17.1, 17.3); PSA census".
  const bySource = new Map<string, string[]>();
  for (const d of bundle.datasets.filter(x => indicator.datasets.includes(x.id))) bySource.set(d.sourceLine, [...(bySource.get(d.sourceLine) ?? []), d.table]);
  const sources = [...bySource].map(([line, tables]) => `${line} (${[...new Set(tables)].join('; ')})`).join('; ');
  const compare = (v: number) =>
    national === null ? '' : v > national ? t('viz.home.aboveNational', { national: fmt(national) }) : v < national ? t('viz.home.belowNational', { national: fmt(national) }) : t('viz.home.equalNational', { national: fmt(national) });
  const dashboardHref = `${path('/dashboard/')}?i=${indicator.id}&y=${activeYear}${chosen ? `&c=${regions.find(r => r.psgc === chosen)?.slug ?? ''}` : ''}`;

  return (
    <div className="font-sans-ed" data-home-map>
      <div className="mb-6 flex flex-wrap items-end gap-x-6 gap-y-3">
        <Segmented
          name="home-map-indicator"
          label={t('viz.home.show')}
          value={indicator.id}
          onChange={v => setInd(v)}
          options={indicators.map(i => ({ value: i.id, label: pick(i, 'short') }))}
        />
        <label className="inline-flex items-center gap-2">
          <span className="font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{t('common.year')}</span>
          <select value={activeYear} onChange={e => setYear(e.target.value)} className="h-9 border border-ed-rule-strong bg-white px-2 text-[14px] text-ed-ink">
            {[...years].reverse().map(y => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={shell}>
        <ChoroplethMap
          topology={topo}
          data={data}
          names={names}
          shortNames={shortNames}
          unit={unit}
          year={activeYear}
          label={label}
          scale={scale}
          national={national}
          selected={chosen ? [chosen] : []}
          onToggle={id => setChosen(c => (c === id ? null : id))}
          highlight={hover}
          onHover={setHover}
          ariaLabel={t('viz.home.mapAria', { label, year: activeYear })}
          lang={lang}
        />

        <div className="min-w-0">
          <p className="m-0 font-mono-ed text-[11px] font-medium uppercase tracking-[0.14em] text-ed-navy">
            {unitLabel(unit, lang)} · {activeYear}
          </p>
          <h3 className="mt-2 font-serif-ed text-[22px] font-semibold leading-snug text-ed-ink">{label}</h3>

          <div className="mt-5 grid grid-cols-2 gap-px border border-ed-rule bg-ed-rule max-sm:grid-cols-1">
            <div className="bg-white p-4">
              <p className="m-0 text-[12px] text-ed-ink-3">{t('geo.philippines')}</p>
              <p className="m-0 mt-1 text-[32px] font-semibold leading-none text-ed-ink">{national === null ? '—' : fmt(national)}</p>
            </div>
            <div className="bg-white p-4">
              <p className="m-0 text-[12px] text-ed-ink-3">{t('viz.home.range')}</p>
              <p className="m-0 mt-1 text-[20px] font-semibold leading-tight text-ed-ink tabular-nums">{stats ? `${fmt(stats.min)}–${fmt(stats.max)}` : '—'}</p>
              {stats && <p className="m-0 mt-1 text-[12px] text-ed-ink-3">{t('viz.home.median', { value: fmt(stats.median) })}</p>}
            </div>
          </div>

          <div className="mt-4 min-h-[148px] border-l-4 border-ed-navy bg-ed-paper-2 p-4" data-home-region>
            {focusRegion ? (
              <>
                <p className="m-0 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">
                  {focusRegion.short} · {focusRegion.islandGroup}
                </p>
                <p className="m-0 mt-1 font-serif-ed text-[18px] font-semibold text-ed-ink">{focusRegion.name}</p>
                {focusDatum && focusDatum.v !== null ? (
                  <>
                    <p className="m-0 mt-2 text-[15px] text-ed-ink">
                      <span className="text-[22px] font-semibold">{fmt(focusDatum.v)}</span> <span className="text-ed-ink-2">{unitLabel(unit, lang)}</span>
                    </p>
                    <p className="m-0 mt-1 text-[13px] text-ed-ink-2">{compare(focusDatum.v)}</p>
                  </>
                ) : (
                  <p className="m-0 mt-2 text-[14px] text-ed-ink-2">{focusDatum ? statusLabel(focusDatum.s, lang) : t('map.noDataPublished')}</p>
                )}
                <a href={path(`/regions/${focusRegion.slug}/`)} className="mt-3 inline-flex items-center gap-1 text-[14px] font-medium text-ed-navy underline underline-offset-2">
                  {t('viz.panel.open', { name: focusRegion.short })} <ArrowRightIcon size={14} aria-hidden="true" />
                </a>
              </>
            ) : (
              <p className="m-0 text-[14px] leading-relaxed text-ed-ink-2">{t('viz.home.hint')}</p>
            )}
          </div>

          <p className="mt-4 text-[13px] leading-relaxed text-ed-ink-2">{t('viz.home.caution')}</p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <a href={dashboardHref} className="inline-flex h-11 items-center gap-2 bg-ed-navy px-5 text-[15px] font-medium text-white hover:bg-ed-navy-2" data-home-dashboard>
              {t('viz.home.dashboard')} <ArrowRightIcon size={16} aria-hidden="true" />
            </a>
            <a href={path('/methodology/#charts')} className="text-[14px] font-medium text-ed-navy underline underline-offset-2">
              {t('viz.home.howToRead')}
            </a>
          </div>

          <p className="mt-5 text-[12px] leading-relaxed text-ed-ink-3">
            {t('common.source')}: <span lang="en">{sources}</span>. {t('dash.nirNote')}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function HomeMap(props: { lang?: Lang }) {
  return (
    <ErrorBoundary lang={props.lang}>
      <HomeMapView {...props} />
    </ErrorBoundary>
  );
}
