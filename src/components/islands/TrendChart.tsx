/**
 * Accessible multi-series line chart (SVG). Renders on the server as static
 * SVG and hydrates for the crosshair tooltip. Every chart has a table view;
 * gaps in data are drawn as gaps, never interpolated.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Unit } from '../../lib/types';
import { formatValue, noData, statusShort } from '../../lib/format';
import type { Status } from '../../lib/types';
import { getI18n, type Lang } from '../../i18n/client';
import ErrorBoundary from './ErrorBoundary';

export interface TrendPoint {
  p: string;
  v: number | null;
  s: Status;
  flags?: string[];
}

export interface TrendSeries {
  id: string;
  label: string;
  color: string;
  points: TrendPoint[];
  /** De-emphasised reference series (e.g. the national figure). */
  reference?: boolean;
}

interface Props {
  title: string;
  description?: string;
  series: TrendSeries[];
  unit: Unit;
  breaks?: { year: number; note: string }[];
  height?: number;
  /** Start the y axis at zero (default true). */
  zero?: boolean;
  lang?: Lang;
}

const M = { top: 16, right: 20, bottom: 30, left: 56 };

function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step * 0.001; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

function tickLabel(v: number, unit: Unit): string {
  if (unit === 'count' || unit === 'persons') {
    if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
    if (v >= 10_000) return `${+(v / 1000).toFixed(0)}K`;
    return v.toLocaleString('en-PH');
  }
  if (unit === 'percent') return `${v}%`;
  return String(v);
}

function TrendChartView({ title, description, series, unit, breaks = [], height = 280, zero = true, lang: langProp }: Props) {
  const { lang, t } = getI18n(langProp);
  const cell = (pt: TrendPoint | undefined) => (pt ? (pt.v === null ? statusShort(pt.s, lang) || noData(lang) : formatValue(pt.v, unit)) : noData(lang));
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => setWidth(Math.max(280, Math.round(entries[0]!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const years = useMemo(() => [...new Set(series.flatMap(s => s.points.map(p => p.p)))].sort(), [series]);
  const values = series.flatMap(s => s.points.filter(p => p.v !== null && Number.isFinite(p.v)).map(p => p.v!));
  const empty = values.length === 0;
  const max = Math.max(0, ...values);
  const min = empty ? 0 : Math.min(...values);
  const ticks = niceTicks(max);
  const yMax = ticks.at(-1) ?? 1;
  const yMin = zero ? 0 : Math.max(0, Math.floor(min * 0.9));
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const x = (i: number) => (years.length <= 1 ? iw / 2 : (i / (years.length - 1)) * iw);
  const y = (v: number) => ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
  const yearIndex = new Map(years.map((yr, i) => [yr, i]));
  const labelEvery = Math.ceil(years.length / Math.max(2, Math.floor(iw / 56)));

  const paths = series.map(s => {
    let d = '';
    let pen = false;
    for (const yr of years) {
      const pt = s.points.find(p => p.p === yr);
      if (!pt || pt.v === null) {
        pen = false;
        continue;
      }
      const cmd = pen ? 'L' : 'M';
      d += `${cmd}${x(yearIndex.get(yr)!).toFixed(1)},${y(pt.v).toFixed(1)}`;
      pen = true;
    }
    return d;
  });

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * iw;
    let best = 0;
    years.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    setHover(best);
  };

  const hoverYear = hover !== null ? years[hover] : null;
  const summary = series
    .map(s => {
      const last = [...s.points].reverse().find(p => p.v !== null);
      return last ? t('chart.latest', { label: s.label, value: formatValue(last.v, unit), year: last.p }) : t('chart.noData', { label: s.label });
    })
    .join('; ');

  const caption = (
    <figcaption className="mb-3">
      <span className="block font-serif-ed text-[18px] font-semibold leading-snug text-ed-ink">{title}</span>
      {description && <span className="mt-1 block font-sans-ed text-[13px] text-ed-ink-3">{description}</span>}
    </figcaption>
  );

  // Nothing published: say so, rather than drawing empty axes.
  if (empty)
    return (
      <figure className="m-0">
        {caption}
        <div className="flex min-h-[120px] items-center border border-dashed border-ed-rule-strong bg-ed-paper-2 px-5 py-6 font-sans-ed text-[14px] text-ed-ink-2">
          <p className="m-0">
            {t('chart.empty')}
            {years.length > 0 && <span className="mt-1 block text-[13px] text-ed-ink-3">{series.map(s => t('chart.noData', { label: s.label })).join('; ')}</span>}
          </p>
        </div>
      </figure>
    );

  return (
    <figure className="m-0">
      {caption}

      {series.length > 1 && (
        <ul className="m-0 mb-3 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 font-sans-ed text-[13px] text-ed-ink-2" aria-label={t('chart.legend')}>
          {series.map(s => (
            <li key={s.id} className="inline-flex items-center gap-2">
              <svg width="18" height="10" aria-hidden="true">
                <line x1="0" y1="5" x2="18" y2="5" stroke={s.color} strokeWidth={s.reference ? 2 : 2.5} />
                <circle cx="9" cy="5" r="3.5" fill={s.color} stroke="#fff" strokeWidth="1.5" />
              </svg>
              {s.label}
            </li>
          ))}
        </ul>
      )}

      <div ref={ref} className="relative w-full">
        <svg
          width="100%"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-labelledby={`${uid}-desc`}
          className="block overflow-visible"
        >
          <desc id={`${uid}-desc`}>{`${title}. ${summary}.`}</desc>
          <g transform={`translate(${M.left},${M.top})`}>
            {ticks.map(t => (
              <g key={t} transform={`translate(0,${y(t)})`}>
                <line x1={0} x2={iw} stroke="#E6ECF5" strokeWidth={1} />
                <text x={-8} dy="0.32em" textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                  {tickLabel(t, unit)}
                </text>
              </g>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke="#9FB2CC" strokeWidth={1} />
            {years.map((yr, i) =>
              (i % labelEvery === 0 && years.length - 1 - i >= labelEvery) || i === years.length - 1 ? (
                <text key={yr} x={x(i)} y={ih + 18} textAnchor="middle" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                  {yr}
                </text>
              ) : null
            )}
            {breaks
              .filter(b => yearIndex.has(String(b.year)))
              .map(b => {
                const bx = x(yearIndex.get(String(b.year))!) - (years.length > 1 ? iw / (years.length - 1) / 2 : 0);
                return (
                  <g key={b.year}>
                    <line x1={bx} x2={bx} y1={0} y2={ih} stroke="#9FB2CC" strokeWidth={1} />
                    <text x={bx + 4} y={10} className="fill-ed-ink-3 font-mono-ed text-[9px] uppercase tracking-[0.1em]">
                      {t('chart.methodChange')}
                    </text>
                  </g>
                );
              })}
            {series.map((s, si) => (
              <g key={s.id}>
                <path d={paths[si]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {s.points.map(pt =>
                  pt.v === null ? null : (
                    <circle
                      key={pt.p}
                      cx={x(yearIndex.get(pt.p)!)}
                      cy={y(pt.v)}
                      r={hoverYear === pt.p ? 5 : 4}
                      fill={s.color}
                      stroke="#fff"
                      strokeWidth={2}
                    />
                  )
                )}
              </g>
            ))}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={ih} stroke="#0C1B33" strokeWidth={1} strokeOpacity={0.35} />}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              style={{ touchAction: 'pan-y' }}
            />
          </g>
        </svg>
        {hoverYear && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[180px] border border-ed-rule-strong bg-white px-3 py-2 font-sans-ed text-[12px] shadow-[0_8px_24px_rgba(8,40,110,0.12)]"
            style={{
              left: Math.min(width - 200, Math.max(0, M.left + x(hover!) + 12)),
            }}
            role="presentation"
          >
            <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{hoverYear}</div>
            {series.map(s => {
              const pt = s.points.find(p => p.p === hoverYear);
              return (
                <div key={s.id} className="flex items-center justify-between gap-4 text-ed-ink">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                    {s.label}
                  </span>
                  <span className="font-semibold tabular-nums">{cell(pt)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <details className="mt-3 font-sans-ed text-[13px]">
        <summary className="cursor-pointer text-ed-navy underline underline-offset-2">{t('chart.showTable')}</summary>
        {/* Focusable so a wide table can be scrolled with the keyboard. */}
        <div className="relative mt-2 overflow-x-auto" role="region" aria-label={t('chart.tableRegion', { title })} tabIndex={0}>
          <table className="w-full border-collapse text-left text-[13px]">
            <caption className="visually-hidden">{title}</caption>
            <thead>
              <tr className="border-b border-ed-ink">
                <th scope="col" className="py-2 pr-4 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
                  {t('common.year')}
                </th>
                {series.map(s => (
                  <th key={s.id} scope="col" className="py-2 pr-4 text-right font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map(yr => (
                <tr key={yr} className="border-b border-ed-rule">
                  <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink-2">
                    {yr}
                  </th>
                  {series.map(s => {
                    const pt = s.points.find(p => p.p === yr);
                    return (
                      <td key={s.id} className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">
                        {cell(pt)}
                        {pt?.flags?.includes('preliminary') ? t('chart.preliminaryMark') : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export default function TrendChart(props: Props) {
  return (
    <ErrorBoundary lang={props.lang} label={props.title}>
      <TrendChartView {...props} />
    </ErrorBoundary>
  );
}
