/**
 * Regional choropleth, used by every map on the site (homepage and
 * dashboard). Rates and proportions only, never raw counts.
 *
 * - Colours come from a MapScale (src/lib/map-scale.ts): crime rates on a
 *   continuous gradient from light blue (zero) to deep red (the highest
 *   regional figure in the year shown); other indicators on navy classes.
 * - Missing data is a hatched pattern, never a pale colour that could be
 *   read as "low", and the legend says why a region has no colour.
 * - The gradient legend marks where every region sits on the scale, and the
 *   region under the pointer or keyboard focus is labelled on it.
 * - Every region is keyboard-focusable and announces its value.
 */
import { useId, useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { FeatureCollection, Geometry } from 'geojson';
import type { Unit } from '../../lib/types';
import { formatValue, statusLabel } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';
import { classOf, quantileBreaks } from '../../lib/stats';
import { SEQUENTIAL } from '../../lib/viz';
import { crimeGradientCss, type MapScale } from '../../lib/map-scale';
import type { MapDatum } from '../../lib/map-data';

export const RAMP: readonly string[] = SEQUENTIAL;
export { classOf, quantileBreaks };
export type { MapDatum };

interface Props {
  topology: Topology;
  data: Record<string, MapDatum | undefined>;
  names: Record<string, string>;
  /** Short names for labels on the legend (NCR, Region VII…). */
  shortNames?: Record<string, string>;
  unit: Unit;
  year: string;
  label: string;
  scale: MapScale;
  /** The national figure, marked on the gradient legend. */
  national?: number | null;
  selected: string[];
  onToggle: (psgc: string) => void;
  /** Region highlighted from another view, and a callback when the pointer or focus moves here. */
  highlight?: string | null;
  onHover?: (psgc: string | null) => void;
  /** Replaces the default legend note. */
  legendNote?: string;
  /** Replaces the map's accessible name (what selecting a region does). */
  ariaLabel?: string;
  lang?: Lang;
}

const W = 380;
const H = 600;

export default function ChoroplethMap({ topology, data, names, shortNames, unit, year, label, scale, national = null, selected, onToggle, highlight = null, onHover, legendNote, ariaLabel, lang: langProp }: Props) {
  const { lang, t } = getI18n(langProp);
  const [focus, setFocus] = useState<{ id: string; x: number; y: number } | null>(null);
  const hatchId = `nodata-hatch-${useId().replace(/:/g, '')}`;

  const features = useMemo(() => {
    const obj = topology.objects['regions'] as GeometryCollection;
    return (feature(topology, obj) as unknown as FeatureCollection<Geometry, Record<string, unknown>>).features.map(f => ({
      ...f,
      id: String(f.id),
    }));
  }, [topology]);

  const path = useMemo(() => {
    const proj = geoMercator().fitExtent(
      [
        [8, 8],
        [W - 8, H - 8],
      ],
      { type: 'FeatureCollection', features } as FeatureCollection
    );
    return geoPath(proj);
  }, [features]);

  const values = Object.values(data)
    .filter((d): d is MapDatum => !!d && d.v !== null)
    .map(d => d.v!);
  const hasMissing = features.some(f => !data[f.id] || data[f.id]!.v === null);
  const active = focus?.id ?? highlight;

  const describe = (id: string) => {
    const d = data[id];
    const name = names[id] ?? id;
    if (!d) return t('map.noDataYear', { name, year });
    if (d.v === null) return t('map.statusYear', { name, status: statusLabel(d.s, lang).toLowerCase(), year });
    return t('map.valueYear', { name, value: formatValue(d.v, unit), year }) + (d.flags?.includes('preliminary') ? t('map.preliminarySuffix') : '');
  };

  // Draw the highlighted region last, so its outline is not hidden by its neighbours.
  const ordered = [...features].sort((a, b) => Number(a.id === active) - Number(b.id === active));

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-w-[460px]" role="group" aria-label={ariaLabel ?? t('map.aria', { label, year })}>
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#ffffff" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#9FB2CC" strokeWidth="1.5" />
          </pattern>
        </defs>
        {ordered.map(f => {
          const d = data[f.id];
          const fill = d && d.v !== null ? scale.color(d.v) : `url(#${hatchId})`;
          const isSel = selected.includes(f.id);
          const isHi = active === f.id;
          const c = path.centroid(f);
          return (
            <path
              key={f.id}
              d={path(f) ?? ''}
              fill={fill}
              data-region={f.id}
              stroke={isSel || isHi ? '#0C1B33' : '#ffffff'}
              strokeWidth={isHi ? 2.5 : isSel ? 2 : 0.75}
              tabIndex={0}
              role="button"
              aria-pressed={isSel}
              aria-label={describe(f.id)}
              className="cursor-pointer outline-none transition-[fill] duration-500 focus-visible:stroke-ed-ink focus-visible:[stroke-width:3] motion-reduce:transition-none"
              onClick={() => onToggle(f.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggle(f.id);
                }
              }}
              onPointerEnter={() => (setFocus({ id: f.id, x: c[0], y: c[1] }), onHover?.(f.id))}
              onPointerLeave={() => (setFocus(null), onHover?.(null))}
              onFocus={() => (setFocus({ id: f.id, x: c[0], y: c[1] }), onHover?.(f.id))}
              onBlur={() => (setFocus(null), onHover?.(null))}
            />
          );
        })}
      </svg>

      {focus && (
        <div
          className="pointer-events-none absolute z-10 max-w-[220px] border border-ed-rule-strong bg-white px-3 py-2 font-sans-ed text-[12px] text-ed-ink shadow-[0_8px_24px_rgba(8,40,110,0.12)]"
          style={{ left: `${Math.min(70, (focus.x / W) * 100)}%`, top: `${(focus.y / H) * 100}%` }}
          role="presentation"
        >
          <div className="font-semibold">{names[focus.id]}</div>
          <div className="tabular-nums">
            {data[focus.id]?.v != null ? formatValue(data[focus.id]!.v, unit) : data[focus.id] ? statusLabel(data[focus.id]!.s, lang) : t('map.noDataPublished')}
          </div>
        </div>
      )}

      {scale.kind === 'gradient' ? (
        <GradientLegend
          scale={scale}
          data={data}
          names={shortNames ?? names}
          active={active}
          national={national}
          unit={unit}
          year={year}
          hasMissing={hasMissing}
          note={legendNote}
          lang={lang}
        />
      ) : (
        <div className="mt-3 font-sans-ed text-[12px] text-ed-ink-2" role="group" aria-label={t('map.legend')}>
          {!values.length && <p className="m-0 mb-1.5 text-[13px] text-ed-ink">{t('map.noValues', { year })}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {(values.length ? scale.colors : []).map((color, i) => (
              <span key={i} className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-5" style={{ background: color }} aria-hidden="true" />
                <span className="tabular-nums">
                  {formatValue(i === 0 ? scale.domain[0] : scale.breaks[i - 1]!, unit)}–{formatValue(i === scale.colors.length - 1 ? scale.domain[1] : scale.breaks[i]!, unit)}
                </span>
              </span>
            ))}
            {hasMissing && <NoDataKey label={t('map.noDataPublished')} />}
          </div>
          {values.length > 0 && <p className="m-0 mt-1.5 text-ed-ink-3">{legendNote ?? t('map.legendNote')}</p>}
        </div>
      )}
    </div>
  );
}

function NoDataKey({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="no-data-swatch inline-block h-3 w-5 border border-ed-rule-strong" aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * Continuous legend: the gradient from zero to the highest regional figure,
 * round ticks, a mark for every region, the national figure, and a label
 * for the region under the pointer or focus.
 */
function GradientLegend({
  scale,
  data,
  names,
  active,
  national,
  unit,
  year,
  hasMissing,
  note,
  lang,
}: {
  scale: Extract<MapScale, { kind: 'gradient' }>;
  data: Record<string, MapDatum | undefined>;
  names: Record<string, string>;
  active: string | null;
  national: number | null;
  unit: Unit;
  year: string;
  hasMissing: boolean;
  note?: string;
  lang: Lang;
}) {
  const { t } = getI18n(lang);
  const max = scale.domain[1];
  const pos = (v: number) => Math.min(100, Math.max(0, (v / max) * 100));
  const marks = Object.entries(data).filter((e): e is [string, MapDatum & { v: number }] => !!e[1] && e[1].v !== null);
  const activeDatum = active ? data[active] : undefined;
  const fmt = (v: number) => formatValue(v, unit);
  const anchor = (p: number) => (p < 12 ? 'translate-x-0' : p > 88 ? '-translate-x-full' : '-translate-x-1/2');

  if (!marks.length)
    return (
      <div className="mt-3 font-sans-ed text-[13px] text-ed-ink" role="group" aria-label={t('map.legend')}>
        <p className="m-0">{t('map.noValues', { year })}</p>
        {hasMissing && (
          <p className="m-0 mt-1.5 text-[12px] text-ed-ink-2">
            <NoDataKey label={t('map.noDataPublished')} />
          </p>
        )}
      </div>
    );

  return (
    <div className="mt-4 max-w-[460px] font-sans-ed text-[12px] text-ed-ink-2" role="group" aria-label={t('map.legend')} data-map-legend>
      <p className="visually-hidden">{t('viz.map.scaleAria', { max: fmt(max), year })}</p>
      {/* Region marks and the active region's label sit above the bar. */}
      <div className="relative h-7" aria-hidden="true">
        {marks.map(([id, d]) => (
          <span
            key={id}
            className={`absolute bottom-0 w-px -translate-x-1/2 motion-safe:transition-[left] motion-safe:duration-500 ${id === active ? 'z-10 h-4 w-[2px] bg-ed-ink' : 'h-2 bg-ed-ink-3/60'}`}
            style={{ left: `${pos(d.v)}%` }}
          />
        ))}
        {activeDatum && activeDatum.v !== null && (
          <span
            className={`absolute bottom-4 whitespace-nowrap rounded-[2px] bg-ed-ink px-1.5 py-0.5 text-[11px] font-medium text-white ${anchor(pos(activeDatum.v))}`}
            style={{ left: `${pos(activeDatum.v)}%` }}
          >
            {names[active!] ?? active} {fmt(activeDatum.v)}
          </span>
        )}
      </div>
      <div className="relative h-3.5 rounded-[2px]" style={{ background: crimeGradientCss() }} aria-hidden="true">
        {national !== null && (
          <span className="absolute -bottom-[7px] -translate-x-1/2 text-[9px] leading-none text-ed-ink" style={{ left: `${pos(national)}%` }}>
            ▲
          </span>
        )}
      </div>
      <div className="relative mt-2 h-4 tabular-nums text-ed-ink-3" aria-hidden="true">
        {scale.ticks.map(v => (
          <span key={v} className={`absolute top-0 ${anchor(pos(v))}`} style={{ left: `${pos(v)}%` }}>
            {Number.isInteger(v) ? v.toLocaleString('en-PH') : fmt(v)}
          </span>
        ))}
        <span className="absolute right-0 top-0 font-semibold text-ed-ink">{fmt(max)}</span>
      </div>
      <div className="mt-0.5 flex justify-between gap-3 text-[11px] text-ed-ink-3" aria-hidden="true">
        <span>{t('viz.map.low')}</span>
        <span className="text-right">{t('viz.map.high', { year })}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-px bg-ed-ink-3" aria-hidden="true" />
          {t('viz.map.regionMark')}
        </span>
        {national !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-[9px] text-ed-ink" aria-hidden="true">
              ▲
            </span>
            {t('viz.map.nationalMark', { value: fmt(national) })}
          </span>
        )}
        {hasMissing && <NoDataKey label={t('map.noDataPublished')} />}
      </div>
      <p className="m-0 mt-2 leading-relaxed text-ed-ink-3">{note ?? t('viz.map.gradientNote', { year })}</p>
    </div>
  );
}
