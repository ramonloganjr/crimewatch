/**
 * Accessible multi-series line chart (SVG). Renders on the server as static
 * SVG and hydrates for the crosshair readout. Every chart has a table view;
 * gaps in data are drawn as gaps, never interpolated.
 *
 * - The crosshair follows the pointer, or the ←/→ keys once the chart has
 *   focus; the readout lists every series and its change from the previous
 *   period (suppressed across a documented change in method).
 * - `indexed` redraws every series relative to a common base period (= 100),
 *   so areas of very different size can be compared on one axis.
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Unit } from '../../lib/types';
import { formatValue, noData, statusShort } from '../../lib/format';
import type { Status } from '../../lib/types';
import { getI18n, type Lang } from '../../i18n/client';
import { crossesBreak, niceTicks } from '../../lib/stats';
import { AXIS, GRID, INK, SURFACE } from '../../lib/viz';
import { useTween, useWidth } from '../charts/hooks';
import { MetaBlock, type ChartMeta } from '../charts/Frame';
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
  /** Show each series relative to the first period in which all have a value (= 100). */
  indexed?: boolean;
  /** Draw the lines in when the chart first appears (browser-drawn charts only). */
  animate?: boolean;
  /** Small label above the title: what is counted. */
  measure?: string;
  meta?: ChartMeta;
  lang?: Lang;
}

const M = { top: 16, right: 20, bottom: 30, left: 56 };
const nf1 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function tickLabel(v: number, unit: Unit | 'index'): string {
  if (unit === 'index') return String(v);
  if (unit === 'count' || unit === 'persons') {
    if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
    if (v >= 10_000) return `${+(v / 1000).toFixed(0)}K`;
    return v.toLocaleString('en-PH');
  }
  if (unit === 'percent') return `${v}%`;
  return String(v);
}

function TrendChartView({ title, description, series, unit, breaks = [], height = 280, zero = true, indexed = false, animate = false, measure, meta, lang: langProp }: Props) {
  const { lang, t } = getI18n(langProp);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 640, 280);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const uid = useId();

  const years = useMemo(() => [...new Set(series.flatMap(s => s.points.map(p => p.p)))].sort(), [series]);
  const breakYears = breaks.map(b => b.year);
  // Base period for the indexed view: the first one where every series has a value.
  const base = indexed ? years.find(yr => series.every(s => s.points.some(p => p.p === yr && p.v !== null && p.v !== 0))) : undefined;
  const scaled = (s: TrendSeries, pt: TrendPoint): number | null => {
    if (pt.v === null) return null;
    if (!indexed) return pt.v;
    const b = s.points.find(p => p.p === base)?.v;
    if (!b || crossesBreak(breakYears, base!, pt.p)) return null;
    return (pt.v / b) * 100;
  };
  const shownUnit: Unit | 'index' = indexed && base ? 'index' : unit;
  const cell = (pt: TrendPoint | undefined) => (pt ? (pt.v === null ? statusShort(pt.s, lang) || noData(lang) : formatValue(pt.v, unit)) : noData(lang));

  const values = series.flatMap(s => s.points.map(p => scaled(s, p)).filter((v): v is number => v !== null && Number.isFinite(v)));
  const empty = values.length === 0;
  const max = Math.max(0, ...values);
  const min = empty ? 0 : Math.min(...values);
  const ticks = niceTicks(zero && shownUnit !== 'index' ? 0 : Math.max(0, Math.floor(min * 0.9)), max, 4);
  const yMax = ticks.at(-1) ?? 1;
  const yMin = ticks[0] ?? 0;
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const x = (i: number) => (years.length <= 1 ? iw / 2 : (i / (years.length - 1)) * iw);
  const y = (v: number) => ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
  const yearIndex = new Map(years.map((yr, i) => [yr, i]));
  const labelEvery = Math.ceil(years.length / Math.max(2, Math.floor(iw / 56)));

  // Point positions, tweened when the view changes (values ↔ indexed).
  const targets: Record<string, number[]> = {};
  for (const s of series)
    for (const pt of s.points) {
      const v = scaled(s, pt);
      if (v !== null && yearIndex.has(pt.p)) targets[`${s.id}|${pt.p}`] = [x(yearIndex.get(pt.p)!), y(v)];
    }
  const frame = useTween(targets, { enter: (_id, tg) => [tg[0]!, ih] });

  const paths = series.map(s => {
    let d = '';
    let pen = false;
    for (const yr of years) {
      const f = frame[`${s.id}|${yr}`];
      if (!f) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${f[0]!.toFixed(1)},${f[1]!.toFixed(1)}`;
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
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    let c = cursor ?? years.length;
    if (e.key === 'ArrowRight') c = Math.min(years.length - 1, c + 1);
    else if (e.key === 'ArrowLeft') c = Math.max(0, (cursor ?? years.length) - 1);
    else if (e.key === 'Home') c = 0;
    else if (e.key === 'End') c = years.length - 1;
    else if (e.key === 'Escape') {
      setCursor(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(c);
  };

  const at = cursor ?? hover;
  const hoverYear = at !== null ? years[at] : null;
  const changeText = (s: TrendSeries, yr: string) => {
    const i = years.indexOf(yr);
    if (i <= 0) return '';
    const prev = s.points.find(p => p.p === years[i - 1]);
    const cur = s.points.find(p => p.p === yr);
    if (!prev || !cur || prev.v === null || cur.v === null) return '';
    if (crossesBreak(breakYears, years[i - 1]!, yr)) return t('chart.methodChange');
    if (unit === 'percent') {
      const d = cur.v - prev.v;
      return t('change.points', { value: `${d > 0 ? '+' : d < 0 ? '−' : '±'}${nf1.format(Math.abs(d))}` });
    }
    if (!prev.v) return '';
    const c = ((cur.v - prev.v) / prev.v) * 100;
    return `${c > 0 ? '+' : c < 0 ? '−' : '±'}${nf1.format(Math.abs(c))}%`;
  };
  const summary = series
    .map(s => {
      const last = [...s.points].reverse().find(p => p.v !== null);
      return last ? t('chart.latest', { label: s.label, value: formatValue(last.v, unit), year: last.p }) : t('chart.noData', { label: s.label });
    })
    .join('; ');

  const caption = (
    <figcaption className="mb-3">
      {measure && <span className="mb-1 block font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-navy">{measure}</span>}
      <span className="block font-serif-ed text-[18px] font-semibold leading-snug text-ed-ink">{title}</span>
      {description && <span className="mt-1 block font-sans-ed text-[13px] text-ed-ink-3">{description}</span>}
      {indexed && base && <span className="mt-1 block font-sans-ed text-[13px] text-ed-ink-3">{t('viz.trend.indexedNote', { year: base })}</span>}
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

      <div
        ref={ref}
        className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
        tabIndex={0}
        role="group"
        aria-label={`${title}. ${t('viz.trend.keys')}`}
        onKeyDown={onKey}
        onBlur={() => setCursor(null)}
      >
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${uid}-desc`} className="block overflow-visible">
          <desc id={`${uid}-desc`}>{`${title}. ${summary}.`}</desc>
          <g transform={`translate(${M.left},${M.top})`}>
            {ticks.map(tk => (
              <g key={tk} transform={`translate(0,${y(tk)})`}>
                <line x1={0} x2={iw} stroke={GRID} strokeWidth={1} />
                <text x={-8} dy="0.32em" textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                  {tickLabel(tk, shownUnit)}
                </text>
              </g>
            ))}
            {shownUnit === 'index' && yMin <= 100 && yMax >= 100 && <line x1={0} x2={iw} y1={y(100)} y2={y(100)} stroke={INK} strokeOpacity={0.5} strokeWidth={1} />}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke={AXIS} strokeWidth={1} />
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
                    <line x1={bx} x2={bx} y1={0} y2={ih} stroke={AXIS} strokeWidth={1} />
                    <text x={bx + 4} y={10} className="fill-ed-ink-3 font-mono-ed text-[9px] uppercase tracking-[0.1em]">
                      {t('chart.methodChange')}
                    </text>
                  </g>
                );
              })}
            {series.map((s, si) => (
              <g key={s.id}>
                <path
                  d={paths[si]}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pathLength={animate ? 1 : undefined}
                  className={animate ? 'cw-draw' : undefined}
                />
                {s.points.map(pt => {
                  const f = frame[`${s.id}|${pt.p}`];
                  return f ? <circle key={pt.p} cx={f[0]} cy={f[1]} r={hoverYear === pt.p ? 5 : 4} fill={s.color} stroke={SURFACE} strokeWidth={2} /> : null;
                })}
              </g>
            ))}
            {at !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={ih} stroke={INK} strokeWidth={1} strokeOpacity={0.35} />}
            <rect width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ touchAction: 'pan-y' }} />
          </g>
        </svg>
        {hoverYear && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[200px] border border-ed-rule-strong bg-white px-3 py-2 font-sans-ed text-[12px] shadow-[0_8px_24px_rgba(8,40,110,0.12)]"
            style={{ left: Math.min(width - 220, Math.max(0, M.left + x(at!) + 12)) }}
            role="presentation"
          >
            <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{hoverYear}</div>
            {series.map(s => {
              const pt = s.points.find(p => p.p === hoverYear);
              const ch = changeText(s, hoverYear);
              const idx = pt && indexed ? scaled(s, pt) : null;
              return (
                <div key={s.id} className="flex items-baseline justify-between gap-4 text-ed-ink">
                  <span className="inline-flex items-center gap-1.5 text-ed-ink-2">
                    <span className="inline-block h-[3px] w-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                    {s.label}
                  </span>
                  <span className="text-right">
                    <span className="font-semibold tabular-nums">{cell(pt)}</span>
                    {idx !== null && <span className="ml-1 tabular-nums text-ed-ink-3">({nf1.format(idx)})</span>}
                    {ch && <span className="block text-[11px] tabular-nums text-ed-ink-3">{ch}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <p className="visually-hidden" aria-live="polite">
          {cursor !== null && hoverYear
            ? `${hoverYear}: ${series.map(s => `${s.label} ${cell(s.points.find(p => p.p === hoverYear))}${changeText(s, hoverYear) ? ` (${changeText(s, hoverYear)})` : ''}`).join('; ')}`
            : ''}
        </p>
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
      {meta && <MetaBlock meta={meta} lang={lang} />}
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
