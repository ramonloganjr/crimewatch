/**
 * Regional choropleth. Rates and proportions only — never raw counts.
 * Missing data is a hatched pattern, never a pale colour that could be read
 * as "low". Every region is keyboard-focusable and announces its value.
 */
import { useId, useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { FeatureCollection, Geometry } from 'geojson';
import type { Status, Unit } from '../../lib/types';
import { formatValue, statusLabel } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';

export const RAMP = ['#93b1f1', '#5e8dea', '#2f68df', '#0a44bd', '#08286e'];

export interface MapDatum {
  v: number | null;
  s: Status;
  flags?: string[];
}

interface Props {
  topology: Topology;
  data: Record<string, MapDatum | undefined>;
  names: Record<string, string>;
  unit: Unit;
  year: string;
  label: string;
  selected: string[];
  onToggle: (psgc: string) => void;
  lang?: Lang;
}

const W = 380;
const H = 600;

/** Five classes with roughly equal numbers of regions in each. */
export function quantileBreaks(values: number[], k = 5): number[] {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return [];
  const out: number[] = [];
  for (let i = 1; i < k; i++) out.push(v[Math.min(v.length - 1, Math.floor((i * v.length) / k))]!);
  return [...new Set(out)];
}

export function classOf(value: number, breaks: number[]): number {
  let c = 0;
  while (c < breaks.length && value >= breaks[c]!) c++;
  return c;
}

export default function ChoroplethMap({ topology, data, names, unit, year, label, selected, onToggle, lang: langProp }: Props) {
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
  const breaks = quantileBreaks(values);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // No values at all: no colour classes (and no "Infinity" in the legend).
  const legend = (values.length ? RAMP.slice(0, breaks.length + 1) : []).map((color, i) => ({
    color,
    from: i === 0 ? min : breaks[i - 1]!,
    to: i === breaks.length ? max : breaks[i]!,
  }));
  const hasMissing = features.some(f => !data[f.id] || data[f.id]!.v === null);

  const describe = (id: string) => {
    const d = data[id];
    const name = names[id] ?? id;
    if (!d) return t('map.noDataYear', { name, year });
    if (d.v === null) return t('map.statusYear', { name, status: statusLabel(d.s, lang).toLowerCase(), year });
    return t('map.valueYear', { name, value: formatValue(d.v, unit), year }) + (d.flags?.includes('preliminary') ? t('map.preliminarySuffix') : '');
  };

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-w-[460px]" role="group" aria-label={t('map.aria', { label, year })}>
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#ffffff" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#9FB2CC" strokeWidth="1.5" />
          </pattern>
        </defs>
        {features.map(f => {
          const d = data[f.id];
          const fill = d && d.v !== null ? RAMP[classOf(d.v, breaks)]! : `url(#${hatchId})`;
          const isSel = selected.includes(f.id);
          const c = path.centroid(f);
          return (
            <path
              key={f.id}
              d={path(f) ?? ''}
              fill={fill}
              stroke={isSel ? '#0C1B33' : '#ffffff'}
              strokeWidth={isSel ? 2 : 0.75}
              tabIndex={0}
              role="button"
              aria-pressed={isSel}
              aria-label={describe(f.id)}
              className="cursor-pointer outline-none focus-visible:stroke-ed-ink focus-visible:[stroke-width:3]"
              onClick={() => onToggle(f.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggle(f.id);
                }
              }}
              onPointerEnter={() => setFocus({ id: f.id, x: c[0], y: c[1] })}
              onPointerLeave={() => setFocus(null)}
              onFocus={() => setFocus({ id: f.id, x: c[0], y: c[1] })}
              onBlur={() => setFocus(null)}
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

      <div className="mt-3 font-sans-ed text-[12px] text-ed-ink-2" role="group" aria-label={t('map.legend')}>
        {!values.length && <p className="m-0 mb-1.5 text-[13px] text-ed-ink">{t('map.noValues', { year })}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {legend.map((l, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-5" style={{ background: l.color }} aria-hidden="true" />
              <span className="tabular-nums">
                {formatValue(l.from, unit)}–{formatValue(l.to, unit)}
              </span>
            </span>
          ))}
          {hasMissing && (
            <span className="inline-flex items-center gap-1.5">
              <span className="no-data-swatch inline-block h-3 w-5 border border-ed-rule-strong" aria-hidden="true" />
              {t('map.noDataPublished')}
            </span>
          )}
        </div>
        {values.length > 0 && <p className="m-0 mt-1.5 text-ed-ink-3">{t('map.legendNote')}</p>}
      </div>
    </div>
  );
}
