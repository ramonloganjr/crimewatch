/**
 * How the regions' values spread out in each period: a box from the first
 * to the third quartile, the median, whiskers to the furthest values inside
 * Tukey's fences, every region as a dot, and the national figure as a ring.
 * Outliers are named: they are unusual among the regions compared, which is
 * a reason to read the source, not a verdict on the place.
 *
 * One tab stop; ←/→ move between periods, ↑/↓ between regions.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AXIS, GRID, INK, INK_3, MUTED, NATIONAL, SURFACE } from '../../lib/viz';
import { isOutlier, linear, niceTicks, summarize, type Summary } from '../../lib/stats';
import { getI18n, type Lang } from '../../i18n/client';
import { hasValue, type RegionPeriodData } from './types';
import { Tooltip, TipRow } from './Frame';
import { useTween, useWidth } from './hooks';

interface Props extends RegionPeriodData {
  hoverRow: string | null;
  onHoverRow: (id: string | null) => void;
  activeCol?: string;
  height?: number;
  tick: (v: number) => string;
  lang?: Lang;
  title: string;
}

const M = { top: 14, right: 16, bottom: 28, left: 52 };

export default function Distribution({ rows, cols, get, national, describe, format, hoverRow, onHoverRow, activeCol, height = 320, tick, title, lang: langProp }: Props) {
  const { t } = getI18n(langProp);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [cursor, setCursor] = useState<{ c: number; r: number } | null>(null);

  const stats = useMemo(() => {
    const out: Record<string, Summary | null> = {};
    for (const c of cols) out[c] = summarize(rows.map(r => get(r.id, c)).map(x => (hasValue(x) ? x.v : null)));
    return out;
  }, [rows, cols, get]);

  const all = cols.flatMap(c => [...rows.map(r => get(r.id, c)), national(c)].filter(hasValue).map(x => x.v));
  const ticks = niceTicks(0, Math.max(0, ...all), 4);
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const y = linear(0, ticks.at(-1)!, ih, 0);
  const band = iw / Math.max(1, cols.length);
  const cx = (i: number) => band * i + band / 2;
  const boxW = Math.min(34, band * 0.42);

  // Dots: spread horizontally when values are close, so none hides another.
  const targets: Record<string, number[]> = {};
  cols.forEach((c, ci) => {
    const pts = rows
      .map(r => ({ r, cell: get(r.id, c) }))
      .filter(p => hasValue(p.cell))
      .sort((a, b) => a.cell!.v! - b.cell!.v!);
    let lastY = Infinity;
    let k = 0;
    for (const p of pts) {
      const py = y(p.cell!.v!);
      k = Math.abs(py - lastY) < 7 ? k + 1 : 0;
      lastY = py;
      const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 7;
      targets[`${p.r.id}|${c}`] = [cx(ci) + Math.max(-band * 0.4, Math.min(band * 0.4, off)), py];
    }
  });
  const frame = useTween(targets, { enter: (_id, tg) => [tg[0]!, ih], animateOnMount: true });

  // Readout target: pointer (nearest dot) or keyboard cursor.
  const [hover, setHover] = useState<{ row: string; col: string } | null>(null);
  const focus = cursor ? sortedAt(cursor.c, cursor.r) : hover;
  function sortedAt(c: number, r: number) {
    const col = cols[c]!;
    const list = rows.filter(x => hasValue(get(x.id, col))).sort((a, b) => get(b.id, col)!.v! - get(a.id, col)!.v!);
    const row = list[Math.max(0, Math.min(list.length - 1, r))];
    return row ? { row: row.id, col } : null;
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * iw;
    const py = ((e.clientY - box.top) / box.height) * ih;
    let best: { id: string; d: number } | null = null;
    for (const [id, [x, yy]] of Object.entries(frame)) {
      const d = Math.hypot(x! - px, yy! - py);
      if (!best || d < best.d) best = { id, d };
    }
    if (best && best.d < 40) {
      const [row, col] = best.id.split('|') as [string, string];
      setHover({ row, col });
      onHoverRow(row);
    } else {
      setHover(null);
      onHoverRow(null);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = cursor ?? { c: Math.max(0, activeCol ? cols.indexOf(activeCol) : cols.length - 1), r: 0 };
    let next = cur;
    if (e.key === 'ArrowRight') next = { ...cur, c: Math.min(cols.length - 1, cur.c + 1) };
    else if (e.key === 'ArrowLeft') next = { ...cur, c: Math.max(0, cur.c - 1) };
    else if (e.key === 'ArrowDown') next = { ...cur, r: cur.r + 1 };
    else if (e.key === 'ArrowUp') next = { ...cur, r: Math.max(0, cur.r - 1) };
    else if (e.key === 'Escape') {
      setCursor(null);
      onHoverRow(null);
      return;
    } else return;
    e.preventDefault();
    const count = rows.filter(x => hasValue(get(x.id, cols[next.c]!))).length;
    next = { ...next, r: Math.min(Math.max(0, count - 1), next.r) };
    setCursor(next);
    const f = sortedAt(next.c, next.r);
    if (f) onHoverRow(f.row);
  };

  const emphasis = hoverRow ?? focus?.row ?? null;
  const selected = rows.filter(r => r.color);
  const traced = [...new Set([...selected.map(r => r.id), ...(emphasis ? [emphasis] : [])])];
  const focusCell = focus ? get(focus.row, focus.col) : undefined;
  const focusStats = focus ? stats[focus.col] : null;
  const focusRow = focus ? rows.find(r => r.id === focus.row) : undefined;
  const nat = (c: string) => national(c);

  return (
    <div
      ref={ref}
      className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
      tabIndex={0}
      role="group"
      aria-label={`${title}. ${t('viz.dist.keys')}`}
      onKeyDown={onKey}
      onBlur={() => {
        setCursor(null);
        onHoverRow(null);
      }}
    >
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" aria-hidden="true">
        <g transform={`translate(${M.left},${M.top})`}>
          {ticks.map(v => (
            <g key={v} transform={`translate(0,${y(v)})`}>
              <line x1={0} x2={iw} stroke={v === 0 ? AXIS : GRID} />
              <text x={-8} dy="0.32em" textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                {tick(v)}
              </text>
            </g>
          ))}
          {cols.map((c, ci) => {
            const s = stats[c];
            const x = cx(ci);
            return (
              <g key={c}>
                {c === activeCol && <rect x={x - band / 2 + 2} y={0} width={band - 4} height={ih} fill="#f4f7fc" />}
                <text x={x} y={ih + 18} textAnchor="middle" className={`font-sans-ed text-[11px] tabular-nums ${c === activeCol ? 'fill-ed-ink font-semibold' : 'fill-ed-ink-3'}`}>
                  {c}
                </text>
                {s && s.n >= 4 && (
                  <g>
                    <line x1={x} x2={x} y1={y(s.whiskerHigh)} y2={y(s.q3)} stroke={AXIS} strokeWidth={1.5} />
                    <line x1={x} x2={x} y1={y(s.q1)} y2={y(s.whiskerLow)} stroke={AXIS} strokeWidth={1.5} />
                    <rect x={x - boxW / 2} y={y(s.q3)} width={boxW} height={Math.max(1, y(s.q1) - y(s.q3))} rx={3} fill="#e8efff" stroke="#9fb2cc" />
                    <line x1={x - boxW / 2} x2={x + boxW / 2} y1={y(s.median)} y2={y(s.median)} stroke={INK} strokeWidth={2} />
                  </g>
                )}
              </g>
            );
          })}
          {/* A thin trace follows the highlighted and selected regions across periods. */}
          {traced.map(id => {
            const r = rows.find(x => x.id === id);
            if (!r) return null;
            let d = '';
            let pen = false;
            cols.forEach(c => {
              const p = frame[`${id}|${c}`];
              if (!p) {
                pen = false;
                return;
              }
              d += `${pen ? 'L' : 'M'}${p[0]!.toFixed(1)},${p[1]!.toFixed(1)}`;
              pen = true;
            });
            return <path key={id} d={d} fill="none" stroke={r.color ?? INK} strokeOpacity={r.color ? 0.7 : 0.45} strokeWidth={1.5} />;
          })}
          {Object.entries(frame).map(([id, [x, yy]]) => {
            const [rowId, col] = id.split('|') as [string, string];
            const r = rows.find(x => x.id === rowId)!;
            const isEm = emphasis === rowId;
            const s = stats[col];
            const cell = get(rowId, col);
            const out = s && hasValue(cell) && isOutlier(cell.v, s);
            const fill = r.color ?? (isEm ? INK : emphasis ? MUTED : '#5e8dea');
            return (
              <g key={id}>
                <circle cx={x} cy={yy} r={isEm || r.color ? 5 : 4} fill={fill} stroke={SURFACE} strokeWidth={2} />
                {(out || r.color || isEm) && (
                  <text x={x! + 8} y={yy} dy="0.32em" className="pointer-events-none fill-ed-ink font-sans-ed text-[10px] font-medium" paintOrder="stroke" stroke={SURFACE} strokeWidth={3}>
                    {r.short}
                  </text>
                )}
              </g>
            );
          })}
          {cols.map((c, ci) => {
            const n = nat(c);
            if (!hasValue(n)) return null;
            return <circle key={c} cx={cx(ci) - boxW / 2 - 9} cy={y(n.v)} r={4.5} fill={SURFACE} stroke={NATIONAL} strokeWidth={2} />;
          })}
          <rect width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => (setHover(null), onHoverRow(null))} style={{ touchAction: 'pan-y' }} />
        </g>
      </svg>
      {focus && focusRow && hasValue(focusCell) && frame[`${focus.row}|${focus.col}`] && (
        <Tooltip x={M.left + frame[`${focus.row}|${focus.col}`]![0]!} y={M.top + frame[`${focus.row}|${focus.col}`]![1]! + 10} width={width}>
          <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">
            {focusRow.label} · {focus.col}
          </div>
          <div className="text-[15px] font-semibold tabular-nums">{format(focusCell.v)}</div>
          {focusStats && (
            <>
              <TipRow label={t('viz.dist.median')} value={format(focusStats.median)} muted />
              <TipRow label={t('viz.dist.middleHalf')} value={`${format(focusStats.q1)}–${format(focusStats.q3)}`} muted />
              {hasValue(nat(focus.col)) && <TipRow label={t('geo.philippines')} value={format(nat(focus.col)!.v!)} muted />}
              {isOutlier(focusCell.v, focusStats) && <div className="mt-1 text-ed-ink-2">{t('viz.dist.outlier')}</div>}
            </>
          )}
        </Tooltip>
      )}
      <p className="visually-hidden" aria-live="polite">
        {focus && cursor ? describe(focus.row, focus.col) : ''}
      </p>
      <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-ed-ink-2" aria-label={t('chart.legend')}>
        <li className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="4" fill="#5e8dea" />
          </svg>
          {t('viz.dist.legendRegion')}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg width="18" height="12" aria-hidden="true">
            <rect x="1" y="1" width="16" height="10" rx="2" fill="#e8efff" stroke="#9fb2cc" />
            <line x1="1" x2="17" y1="6" y2="6" stroke={INK} strokeWidth="2" />
          </svg>
          {t('viz.dist.legendBox')}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="4" fill={SURFACE} stroke={NATIONAL} strokeWidth="2" />
          </svg>
          {t('geo.philippines')}
        </li>
        <li className="text-ed-ink-3" style={{ color: INK_3 }}>
          {t('viz.dist.legendOutlier')}
        </li>
      </ul>
    </div>
  );
}
