/**
 * Size and rate side by side: each region's population (across, on a log
 * scale), its rate per 100,000 people (up), and its recorded count (bubble
 * area, never radius). It shows why counts and rates rank regions
 * differently. It does not show that population causes crime, and a high
 * rate does not make a place unsafe for any one person.
 *
 * One tab stop; ←/→ step through the regions from smallest to largest.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { AXIS, GRID, INK, MUTED, NATIONAL, SURFACE } from '../../lib/viz';
import { areaRadius, linear, logScale, logTicks, niceTicks } from '../../lib/stats';
import { getI18n, type Lang } from '../../i18n/client';
import { Tooltip, TipRow } from './Frame';
import { useTween, useWidth } from './hooks';

export interface BubbleDatum {
  id: string;
  label: string;
  short: string;
  color?: string;
  population: number;
  rate: number;
  count: number;
}

interface Props {
  data: BubbleDatum[];
  nationalRate: number | null;
  hoverRow: string | null;
  onHoverRow: (id: string | null) => void;
  formatRate: (v: number) => string;
  formatCount: (v: number) => string;
  formatPop: (v: number) => string;
  rateLabel: string;
  countLabel: string;
  title: string;
  lang?: Lang;
}

const M = { top: 16, right: 20, bottom: 40, left: 56 };

export default function Bubble({ data, nationalRate, hoverRow, onHoverRow, formatRate, formatCount, formatPop, rateLabel, countLabel, title, lang: langProp }: Props) {
  const { t } = getI18n(langProp);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const height = Math.round(Math.min(380, Math.max(280, width * 0.6)));
  const [cursor, setCursor] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;

  const pops = data.map(d => d.population);
  const pMin = Math.min(...pops) * 0.8;
  const pMax = Math.max(...pops) * 1.25;
  const x = logScale(pMin, pMax, 0, iw);
  const yTicks = niceTicks(0, Math.max(...data.map(d => d.rate), nationalRate ?? 0), 4);
  const y = linear(0, yTicks.at(-1)!, ih, 0);
  const rMax = Math.max(14, Math.min(34, iw / 16));
  const r = areaRadius(Math.max(...data.map(d => d.count)), rMax);
  const xTicks = logTicks(pMin, pMax).filter((_, i, a) => a.length <= 7 || i % 2 === 0);

  const byX = [...data].sort((a, b) => a.population - b.population);
  const targets = Object.fromEntries(data.map(d => [d.id, [x(d.population), y(d.rate), r(d.count)]]));
  const frame = useTween(targets, { enter: (_id, tg) => [tg[0]!, tg[1]!, 0], animateOnMount: true });

  const active = cursor !== null ? byX[cursor]?.id ?? null : hover;
  const emphasis = hoverRow ?? active;
  const focusD = data.find(d => d.id === active);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * iw;
    const py = ((e.clientY - box.top) / box.height) * ih;
    // Nearest bubble edge, so small bubbles next to large ones stay reachable.
    let best: { id: string; d: number } | null = null;
    for (const [id, [bx, by, br]] of Object.entries(frame)) {
      const d = Math.max(0, Math.hypot(bx! - px, by! - py) - br!);
      if (!best || d < best.d) best = { id, d };
    }
    const id = best && best.d < 24 ? best.id : null;
    setHover(id);
    onHoverRow(id);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    let c = cursor ?? -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') c = Math.min(byX.length - 1, c + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') c = Math.max(0, c - 1);
    else if (e.key === 'Escape') {
      setCursor(null);
      onHoverRow(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(c);
    onHoverRow(byX[c]!.id);
  };

  // Largest first, so smaller bubbles sit on top.
  const order = [...data].sort((a, b) => b.count - a.count);

  // Direct labels: highlighted and selected regions first, then the largest
  // bubbles, skipping any label that would overlap one already placed (the
  // tooltip and the table still name every region).
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  if (nationalRate !== null) placed.push({ x0: 0, x1: 150, y0: y(nationalRate) - 18, y1: y(nationalRate) });
  const labels = [...data]
    .sort((a, b) => Number(b.id === emphasis) - Number(a.id === emphasis) || Number(!!b.color) - Number(!!a.color) || b.count - a.count)
    .filter(d => d.color || d.id === emphasis || r(d.count) >= rMax * 0.55)
    .flatMap(d => {
      const f = frame[d.id];
      if (!f) return [];
      const w = d.short.length * 6.4 + 6;
      const box = { x0: f[0]! - w / 2, x1: f[0]! + w / 2, y0: f[1]! - f[2]! - 17, y1: f[1]! - f[2]! - 3 };
      if (placed.some(p => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0)) return [];
      placed.push(box);
      return [{ id: d.id, text: d.short, x: f[0]!, y: f[1]! - f[2]! - 6 }];
    });

  return (
    <div
      ref={ref}
      className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
      tabIndex={0}
      role="group"
      aria-label={`${title}. ${t('viz.bubble.keys')}`}
      onKeyDown={onKey}
      onBlur={() => {
        setCursor(null);
        onHoverRow(null);
      }}
    >
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" aria-hidden="true">
        <g transform={`translate(${M.left},${M.top})`}>
          {yTicks.map(v => (
            <g key={v} transform={`translate(0,${y(v)})`}>
              <line x1={0} x2={iw} stroke={v === 0 ? AXIS : GRID} />
              <text x={-8} dy="0.32em" textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                {formatRate(v)}
              </text>
            </g>
          ))}
          {xTicks.map(v => (
            <text key={v} x={x(v)} y={ih + 18} textAnchor="middle" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
              {formatPop(v)}
            </text>
          ))}
          <text x={iw} y={ih + 34} textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px]">
            {t('viz.bubble.xAxis')} →
          </text>
          <text x={0} y={-4} className="fill-ed-ink-3 font-sans-ed text-[11px]">
            ↑ {rateLabel}
          </text>
          {nationalRate !== null && (
            <g>
              <line x1={0} x2={iw} y1={y(nationalRate)} y2={y(nationalRate)} stroke={NATIONAL} strokeOpacity={0.55} strokeWidth={1} />
              <text x={4} y={y(nationalRate) - 5} textAnchor="start" className="fill-ed-ink-2 font-sans-ed text-[11px]" paintOrder="stroke" stroke={SURFACE} strokeWidth={3}>
                {t('viz.bubble.national', { value: formatRate(nationalRate) })}
              </text>
            </g>
          )}
          {order.map(d => {
            const f = frame[d.id];
            if (!f) return null;
            const isEm = emphasis === d.id;
            const base = d.color ?? '#5e8dea';
            return (
              <circle
                key={d.id}
                cx={f[0]}
                cy={f[1]}
                r={Math.max(0, f[2]!)}
                fill={emphasis && !isEm && !d.color ? MUTED : base}
                fillOpacity={isEm || d.color ? 0.85 : 0.55}
                stroke={isEm ? INK : SURFACE}
                strokeWidth={isEm ? 2 : 1.5}
                className="motion-safe:transition-[fill,fill-opacity] motion-safe:duration-150"
              />
            );
          })}
          {labels.map(l => (
            <text key={l.id} x={l.x} y={l.y} textAnchor="middle" className="pointer-events-none fill-ed-ink font-sans-ed text-[11px] font-medium" paintOrder="stroke" stroke={SURFACE} strokeWidth={3}>
              {l.text}
            </text>
          ))}
          <rect width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => (setHover(null), onHoverRow(null))} style={{ touchAction: 'pan-y' }} />
        </g>
      </svg>
      {focusD && frame[focusD.id] && (
        <Tooltip x={M.left + frame[focusD.id]![0]!} y={M.top + frame[focusD.id]![1]! + 8} width={width}>
          <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{focusD.label}</div>
          <TipRow label={rateLabel} value={formatRate(focusD.rate)} />
          <TipRow label={countLabel} value={formatCount(focusD.count)} />
          <TipRow label={t('viz.bubble.population')} value={formatPop(focusD.population)} muted />
        </Tooltip>
      )}
      <p className="visually-hidden" aria-live="polite">
        {focusD && cursor !== null ? t('viz.bubble.describe', { name: focusD.label, rate: formatRate(focusD.rate), count: formatCount(focusD.count), population: formatPop(focusD.population) }) : ''}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ed-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <svg width="34" height="20" aria-hidden="true">
            <circle cx="8" cy="12" r="4" fill="#5e8dea" fillOpacity="0.55" />
            <circle cx="24" cy="10" r="9" fill="#5e8dea" fillOpacity="0.55" />
          </svg>
          {t('viz.bubble.sizeLegend', { measure: countLabel.toLowerCase() })}
        </span>
      </div>
    </div>
  );
}
