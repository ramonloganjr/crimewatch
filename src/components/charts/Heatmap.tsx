/**
 * Region × year heatmap, built as a real table so it is also the table
 * view: screen readers read it row by row, and the arrow keys move between
 * cells (one tab stop). Colour classes are shared with the map, so a colour
 * means the same value in both. Missing values are hatched and say why;
 * they are never coloured as "low". On a narrow screen the years scroll
 * sideways under the region names, which stay in place.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SEQUENTIAL, inkOn } from '../../lib/viz';
import { classOf } from '../../lib/stats';
import { statusLabel } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';
import { hasValue, type Cell, type RegionPeriodData } from './types';
import { Tooltip, TipRow } from './Frame';

/**
 * The widest the table grows, in px: room for the region names, then this
 * much per year. It fills narrower screens, but with few years the cells
 * stop at about square tiles instead of stretching into long bars.
 */
const LABEL_ROOM = 140;
const YEAR_ROOM = 88;

interface Props extends RegionPeriodData {
  breaks: number[];
  activeCol?: string;
  hoverRow: string | null;
  onHoverRow: (id: string | null) => void;
  /** Called when the reader picks a cell (click, Enter or Space). */
  onPick?: (row: string, col: string) => void;
  /** Whether a pick in this column can show its year (default: every column). Picking still selects the region elsewhere, but the readout does not offer the year. */
  canPick?: (col: string) => boolean;
  showValues: boolean;
  caption: string;
  lang?: Lang;
}

export default function Heatmap({ rows, cols, get, national, describe, format, breaks, activeCol, hoverRow, onHoverRow, onPick, canPick, showValues, caption, lang: langProp }: Props) {
  const { lang, t } = getI18n(langProp);
  const frame = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const tipCellEl = useRef<HTMLElement | null>(null);
  const [rawCursor, setCursor] = useState<{ r: number; c: number }>({ r: 0, c: Math.max(0, cols.length - 1) });
  const [tip, setTip] = useState<{ row: string; col: string; x: number; y: number } | null>(null);
  const allRows = [{ id: 'PH', label: t('geo.philippines'), short: t('geo.philippines') }, ...rows];
  // Kept inside the grid when another indicator brings fewer years or
  // regions, so there is always one cell to tab to.
  const cursor = { r: Math.min(rawCursor.r, allRows.length - 1), c: Math.min(rawCursor.c, Math.max(0, cols.length - 1)) };
  const cellOf = (row: string, col: string): Cell | undefined => (row === 'PH' ? national(col) : get(row, col));

  const fillOf = (c?: Cell) => (hasValue(c) ? SEQUENTIAL[Math.min(SEQUENTIAL.length - 1, classOf(c.v, breaks))]! : null);

  // The readout sits outside the scrolling table, placed within the part
  // that is in view, so the table's edge never cuts it off; it follows its
  // cell when the table scrolls.
  const show = (row: string, col: string, el: HTMLElement) => {
    const box = frame.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!box) return;
    tipCellEl.current = el;
    setTip({ row, col, x: r.left - box.left + r.width / 2, y: r.bottom - box.top + 6 });
  };

  // A cell scrolled in from the left can sit under the sticky region names,
  // which scrolling "into view" does not know about: move it clear of them.
  const clearOfLabels = (cell: HTMLElement) => {
    const box = wrap.current;
    const label = cell.parentElement?.querySelector('th');
    if (!box || !label) return;
    const hidden = label.getBoundingClientRect().right + 2 - cell.getBoundingClientRect().left;
    if (hidden > 0) box.scrollLeft -= hidden;
  };

  const focusCell = (r: number, c: number) => {
    const el = wrap.current?.querySelector<HTMLElement>(`[data-cell="${r}-${c}"]`);
    if (el) {
      el.focus();
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      clearOfLabels(el);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTableElement>) => {
    const { r, c } = cursor;
    let next = { r, c };
    if (e.key === 'ArrowRight') next = { r, c: Math.min(cols.length - 1, c + 1) };
    else if (e.key === 'ArrowLeft') next = { r, c: Math.max(0, c - 1) };
    else if (e.key === 'ArrowDown') next = { r: Math.min(allRows.length - 1, r + 1), c };
    else if (e.key === 'ArrowUp') next = { r: Math.max(0, r - 1), c };
    else if (e.key === 'Home') next = { r, c: 0 };
    else if (e.key === 'End') next = { r, c: cols.length - 1 };
    else if ((e.key === 'Enter' || e.key === ' ') && onPick) {
      e.preventDefault();
      onPick(allRows[r]!.id, cols[c]!);
      return;
    } else if (e.key === 'Escape') {
      setTip(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(next);
    focusCell(next.r, next.c);
  };

  // On a narrow screen the table scrolls sideways: start at the latest years.
  useEffect(() => {
    const el = wrap.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = el.scrollWidth;
  }, [cols.length]);

  const tipCell = tip ? cellOf(tip.row, tip.col) : undefined;
  const tipNat = tip && tip.row !== 'PH' ? national(tip.col) : undefined;
  const width = frame.current?.clientWidth ?? 640;
  const th = 'px-1 pb-1.5 text-center font-mono-ed text-[10px] font-medium tracking-[0.06em] text-ed-ink-2';
  // The region names stay put while the years scroll under them; the shadow
  // fills the 2px cell spacing so no sliver of a cell shows beside a name.
  const sticky = 'sticky left-0 z-[1] bg-ed-paper shadow-[2px_0_0_var(--color-ed-paper)]';

  return (
    <div ref={frame} className="relative" onPointerLeave={() => setTip(null)}>
      {/* Relative, so the cells' visually hidden text is clipped here rather than widening the page. */}
      <div ref={wrap} className="relative overflow-x-auto" onScroll={() => tip && tipCellEl.current && show(tip.row, tip.col, tipCellEl.current)}>
        <table
          role="grid"
          aria-label={caption}
          className="w-full border-separate text-[11px]"
          style={{ borderSpacing: 2, maxWidth: LABEL_ROOM + cols.length * YEAR_ROOM }}
          onKeyDown={onKey}
        >
          <caption className="visually-hidden">
            {caption}. {t('viz.heatmap.keys')}
          </caption>
          <thead>
            <tr>
              <th scope="col" className={`${th} ${sticky} text-left`}>
                <span className="visually-hidden">{t('common.region')}</span>
              </th>
              {cols.map(c => (
                <th key={c} scope="col" className={th} aria-current={c === activeCol ? 'true' : undefined}>
                  <span className={`inline-block min-w-[2.6em] px-1 py-0.5 tabular-nums ${c === activeCol ? 'bg-ed-ink text-white' : ''}`}>{c}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {allRows.map((row, ri) => {
              const isNat = row.id === 'PH';
              const isHover = hoverRow === row.id;
              const color = 'color' in row ? (row as { color?: string }).color : undefined;
              return (
                <tr key={row.id} onPointerEnter={() => !isNat && onHoverRow(row.id)} onPointerLeave={() => onHoverRow(null)}>
                  <th
                    scope="row"
                    className={`${sticky} whitespace-nowrap py-0 pr-2 text-left font-sans-ed text-[12px] font-normal ${isNat ? 'pb-1 font-semibold text-ed-ink' : 'text-ed-ink-2'} ${isHover ? 'font-semibold text-ed-ink' : ''}`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {color && <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />}
                      <span title={row.label}>{row.short}</span>
                    </span>
                  </th>
                  {cols.map((col, ci) => {
                    const cell = cellOf(row.id, col);
                    const fill = fillOf(cell);
                    const focused = cursor.r === ri && cursor.c === ci;
                    return (
                      <td
                        key={col}
                        role="gridcell"
                        data-cell={`${ri}-${ci}`}
                        tabIndex={focused ? 0 : -1}
                        aria-selected={col === activeCol ? true : undefined}
                        className={`h-7 min-w-[30px] cursor-pointer p-0 text-center align-middle tabular-nums outline-none transition-[background-color,box-shadow] duration-300 focus-visible:shadow-[inset_0_0_0_2px_#0c1b33,0_0_0_2px_#fff] ${fill ? '' : 'no-data-swatch'} ${isHover ? 'shadow-[inset_0_0_0_1.5px_#0c1b33]' : ''}`}
                        style={fill ? { backgroundColor: fill, color: inkOn(fill), borderRadius: 2 } : { borderRadius: 2 }}
                        onPointerEnter={e => show(row.id, col, e.currentTarget)}
                        onFocus={e => {
                          setCursor({ r: ri, c: ci });
                          clearOfLabels(e.currentTarget);
                          show(row.id, col, e.currentTarget);
                        }}
                        onBlur={() => setTip(null)}
                        onClick={() => {
                          setCursor({ r: ri, c: ci });
                          onPick?.(row.id, col);
                        }}
                      >
                        <span className={showValues && hasValue(cell) ? 'px-0.5 text-[10px] font-medium' : 'visually-hidden'}>
                          {showValues && hasValue(cell) ? format(cell.v) : describe(row.id, col)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tip && (
        <Tooltip x={tip.x} y={tip.y} width={width}>
          <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">
            {(allRows.find(r => r.id === tip.row) ?? { label: tip.row }).label} · {tip.col}
          </div>
          {hasValue(tipCell) ? (
            <div className="text-[15px] font-semibold tabular-nums">{format(tipCell.v)}</div>
          ) : (
            <div className="text-ed-ink-2">{tipCell ? statusLabel(tipCell.s, lang) : t('map.noDataPublished')}</div>
          )}
          {tip.row !== 'PH' && hasValue(tipNat) && <TipRow label={t('geo.philippines')} value={format(tipNat.v)} muted />}
          {tipCell?.flags?.includes('preliminary') && <div className="mt-1 text-ed-ink-3">{t('flag.preliminary')}</div>}
          {onPick && (canPick?.(tip.col) ?? true) && <div className="mt-1 text-[11px] text-ed-ink-3">{t('viz.heatmap.pick', { year: tip.col })}</div>}
        </Tooltip>
      )}
    </div>
  );
}
