/**
 * Ridgeline: one ridge per region, drawn on a shared scale so heights can be
 * compared, stacked with a little overlap so the shape of every region's
 * trend reads at a glance. Each ridge is the region's own published series,
 * not a smoothed or estimated distribution; a missing period breaks the
 * ridge rather than being bridged.
 *
 * One tab stop; ↑/↓ move between regions, ←/→ between periods.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { AXIS, GRID, INK, SURFACE } from '../../lib/viz';

/** Regions not selected: a quiet slate, so selected regions keep their own colour. */
const RIDGE = '#6b7f9e';
import { linear } from '../../lib/stats';
import { getI18n, type Lang } from '../../i18n/client';
import { hasValue, type RegionPeriodData } from './types';
import { Tooltip, TipRow } from './Frame';
import { useWidth } from './hooks';

interface Props extends RegionPeriodData {
  hoverRow: string | null;
  onHoverRow: (id: string | null) => void;
  activeCol?: string;
  title: string;
  lang?: Lang;
}

const ROW = 30;
const PEAK = 46;
const M = { top: PEAK - ROW + 8, right: 70, bottom: 26, left: 92 };

export default function Ridgeline({ rows, cols, get, national, format, describe, hoverRow, onHoverRow, activeCol, title, lang: langProp }: Props) {
  const { t } = getI18n(langProp);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [cursor, setCursor] = useState<{ r: number; c: number } | null>(null);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const compact = width < 520;
  const left = compact ? 74 : M.left;
  const right = compact ? 44 : M.right;
  const iw = width - left - right;
  const height = M.top + rows.length * ROW + M.bottom;
  const max = Math.max(1, ...cols.flatMap(c => rows.map(r => get(r.id, c)).filter(hasValue).map(x => x.v)));
  const x = linear(0, Math.max(1, cols.length - 1), 0, iw);
  const h = linear(0, max, 0, PEAK);
  const base = (ri: number) => M.top + (ri + 1) * ROW;

  const segments = (rowId: string) => {
    const segs: [number, number][][] = [];
    let cur: [number, number][] = [];
    cols.forEach((c, ci) => {
      const v = get(rowId, c);
      if (hasValue(v)) cur.push([x(ci), v.v]);
      else if (cur.length) {
        segs.push(cur);
        cur = [];
      }
    });
    if (cur.length) segs.push(cur);
    return segs;
  };

  const pos = cursor ?? hover;
  const focusRow = pos ? rows[pos.r] : undefined;
  const focusCol = pos ? cols[pos.c] : undefined;
  const focusCell = focusRow && focusCol ? get(focusRow.id, focusCol) : undefined;
  const emphasis = hoverRow ?? focusRow?.id ?? null;

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * (iw + left + right) - left;
    const py = ((e.clientY - box.top) / box.height) * height;
    const c = Math.max(0, Math.min(cols.length - 1, Math.round((px / Math.max(1, iw)) * (cols.length - 1))));
    const r = Math.max(0, Math.min(rows.length - 1, Math.floor((py - M.top - 4) / ROW)));
    setHover({ r, c });
    onHoverRow(rows[r]!.id);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = cursor ?? { r: 0, c: activeCol ? Math.max(0, cols.indexOf(activeCol)) : cols.length - 1 };
    let next = cur;
    if (e.key === 'ArrowDown') next = { ...cur, r: Math.min(rows.length - 1, cur.r + 1) };
    else if (e.key === 'ArrowUp') next = { ...cur, r: Math.max(0, cur.r - 1) };
    else if (e.key === 'ArrowRight') next = { ...cur, c: Math.min(cols.length - 1, cur.c + 1) };
    else if (e.key === 'ArrowLeft') next = { ...cur, c: Math.max(0, cur.c - 1) };
    else if (e.key === 'Escape') {
      setCursor(null);
      onHoverRow(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(next);
    onHoverRow(rows[next.r]!.id);
  };

  const labelEvery = Math.ceil(cols.length / Math.max(2, Math.floor(iw / 48)));

  return (
    <div
      ref={ref}
      className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
      tabIndex={0}
      role="group"
      aria-label={`${title}. ${t('viz.ridge.keys')}`}
      onKeyDown={onKey}
      onBlur={() => {
        setCursor(null);
        onHoverRow(null);
      }}
    >
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} className="block" aria-hidden="true">
        <g transform={`translate(${left},0)`}>
          {cols.map((c, ci) =>
            ci % labelEvery === 0 || ci === cols.length - 1 ? (
              <g key={c}>
                <line x1={x(ci)} x2={x(ci)} y1={M.top - 6} y2={height - M.bottom} stroke={c === activeCol ? AXIS : GRID} />
                <text x={x(ci)} y={height - 8} textAnchor="middle" className={`font-sans-ed text-[11px] tabular-nums ${c === activeCol ? 'fill-ed-ink font-semibold' : 'fill-ed-ink-3'}`}>
                  {c}
                </text>
              </g>
            ) : null
          )}
          {rows.map((r, ri) => {
            const by = base(ri);
            const isEm = emphasis === r.id;
            const color = r.color ?? (isEm ? INK : RIDGE);
            const segs = segments(r.id);
            const last = [...cols].reverse().find(c => hasValue(get(r.id, c)));
            const lastCell = last ? get(r.id, last) : undefined;
            return (
              <g key={r.id} className="motion-safe:transition-opacity motion-safe:duration-150" opacity={emphasis && !isEm && !r.color ? 0.45 : 1}>
                <line x1={0} x2={iw} y1={by} y2={by} stroke={GRID} />
                {segs.map((s, si) => {
                  const line = s.map(([px, v], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${(by - h(v)).toFixed(1)}`).join('');
                  const area = `${line}L${s.at(-1)![0].toFixed(1)},${by}L${s[0]![0].toFixed(1)},${by}Z`;
                  return (
                    <g key={si}>
                      <path d={area} fill={color} fillOpacity={isEm ? 0.28 : 0.16} stroke="none" />
                      {/* A surface-coloured underlay keeps each ridge's line clear of the one in front. */}
                      <path d={line} fill="none" stroke={SURFACE} strokeWidth={4} strokeLinejoin="round" />
                      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                      {s.length === 1 && <circle cx={s[0]![0]} cy={by - h(s[0]![1])} r={3.5} fill={color} />}
                    </g>
                  );
                })}
                {!segs.length && (
                  <text x={4} y={by - 4} className="fill-ed-ink-3 font-sans-ed text-[10px]">
                    {t('map.noDataPublished')}
                  </text>
                )}
                <text x={-8} y={by - 4} textAnchor="end" className={`font-sans-ed text-[11px] ${isEm ? 'fill-ed-ink font-semibold' : 'fill-ed-ink-2'}`}>
                  {r.short}
                </text>
                {hasValue(lastCell) && (
                  <text x={iw + 6} y={by - 4} className="fill-ed-ink-3 font-sans-ed text-[10px] tabular-nums">
                    {format(lastCell.v)}
                  </text>
                )}
              </g>
            );
          })}
          {pos && <line x1={x(pos.c)} x2={x(pos.c)} y1={M.top - 6} y2={height - M.bottom} stroke={INK} strokeOpacity={0.35} />}
        </g>
        <rect x={0} y={0} width={width} height={height} fill="transparent" onPointerMove={onMove} onPointerLeave={() => (setHover(null), onHoverRow(null))} style={{ touchAction: 'pan-y' }} />
      </svg>
      {pos && focusRow && focusCol && (
        <Tooltip x={left + x(pos.c)} y={base(pos.r) + 6} width={width}>
          <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">
            {focusRow.label} · {focusCol}
          </div>
          {hasValue(focusCell) ? <div className="text-[15px] font-semibold tabular-nums">{format(focusCell.v)}</div> : <div className="text-ed-ink-2">{t('map.noDataPublished')}</div>}
          {hasValue(national(focusCol)) && <TipRow label={t('geo.philippines')} value={format(national(focusCol)!.v!)} muted />}
        </Tooltip>
      )}
      <p className="visually-hidden" aria-live="polite">
        {cursor && focusRow && focusCol ? describe(focusRow.id, focusCol) : ''}
      </p>
      <p className="m-0 mt-1 text-[12px] text-ed-ink-3">{t('viz.ridge.scaleNote', { max: format(max) })}</p>
    </div>
  );
}
