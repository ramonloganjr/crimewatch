/**
 * Change between two periods for each region, as bars that grow left
 * (lower) or right (higher) from zero. Percent change for counts and rates,
 * percentage points for percentages. Pairs separated by a documented change
 * in method are shown as "not comparable", never as a bar. The values are
 * printed beside every bar, so the list is its own table.
 */
import { useEffect, useState } from 'react';
import { DIVERGING } from '../../lib/viz';
import { niceTicks, type Change } from '../../lib/stats';
import { getI18n, type Lang } from '../../i18n/client';

export interface ChangeRow {
  id: string;
  label: string;
  short: string;
  color?: string;
  change: Change;
  /** Formatted values at the two ends, for the readout. */
  fromText: string;
  toText: string;
}

interface Props {
  rows: ChangeRow[];
  national?: ChangeRow;
  from: string;
  to: string;
  percent: boolean;
  hoverRow: string | null;
  onHoverRow: (id: string | null) => void;
  lang?: Lang;
}

const nf1 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export default function DivergingBars({ rows, national, from, to, percent, hoverRow, onHoverRow, lang: langProp }: Props) {
  const { t } = getI18n(langProp);
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const values = [...rows, ...(national ? [national] : [])].flatMap(r => (r.change.kind === 'pct' || r.change.kind === 'points' ? [Math.abs(r.change.value)] : []));
  const ticks = niceTicks(0, Math.max(1, ...values), 4);
  const max = ticks.at(-1)!;
  const fmt = (c: Change) => {
    if (c.kind !== 'pct' && c.kind !== 'points') return '';
    const sign = c.value > 0 ? '+' : c.value < 0 ? '−' : '±';
    const n = `${sign}${nf1.format(Math.abs(c.value))}`;
    return c.kind === 'pct' ? `${n}%` : t('change.points', { value: n });
  };

  const renderRow = (r: ChangeRow, isNat = false) => {
    const c = r.change;
    const isHover = hoverRow === r.id;
    const has = c.kind === 'pct' || c.kind === 'points';
    const v = has ? c.value : 0;
    const w = has ? (Math.abs(v) / max) * 50 : 0;
    const higher = v > 0;
    const describe = has
      ? t(higher ? 'viz.div.rowHigher' : v < 0 ? 'viz.div.rowLower' : 'viz.div.rowSame', { name: r.label, change: fmt(c), from, to, fromValue: r.fromText, toValue: r.toText })
      : c.kind === 'not-comparable'
        ? t('viz.div.rowBreak', { name: r.label, from, to })
        : t('viz.div.rowMissing', { name: r.label, from, to });
    return (
      <li
        key={r.id}
        className={`grid grid-cols-[minmax(120px,230px)_minmax(0,1fr)_minmax(76px,auto)] items-center gap-3 border-b border-ed-rule py-1.5 transition-colors duration-150 last:border-b-0 max-md:grid-cols-[minmax(72px,96px)_minmax(0,1fr)_auto] max-md:gap-2 ${isNat ? 'bg-ed-paper-2 font-semibold' : ''} ${isHover ? 'bg-ed-navy-tint' : ''}`}
        onPointerEnter={() => !isNat && onHoverRow(r.id)}
        onPointerLeave={() => onHoverRow(null)}
      >
        <span className="visually-hidden">{describe}</span>
        <span className="inline-flex min-w-0 items-center gap-1.5 pl-1 text-[13px] text-ed-ink" aria-hidden="true">
          {r.color && <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />}
          <span className="max-md:hidden">{r.label}</span>
          <span className="md:hidden">{r.short}</span>
        </span>
        <span className="relative block h-4" aria-hidden="true">
          <span className="absolute inset-y-[-6px] left-1/2 w-px bg-ed-rule-strong" />
          {has ? (
            <span
              className="absolute top-0 block h-4 motion-safe:transition-[left,width] motion-safe:duration-500 motion-safe:ease-out"
              style={{
                left: `${higher ? 50 : 50 - (grown ? w : 0)}%`,
                width: `${grown ? Math.max(w, v === 0 ? 0 : 0.4) : 0}%`,
                background: higher ? DIVERGING.higher : DIVERGING.lower,
                borderRadius: higher ? '0 4px 4px 0' : '4px 0 0 4px',
              }}
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[11px] font-normal text-ed-ink-3">
              {c.kind === 'not-comparable' ? t('viz.div.notComparable') : t('viz.div.noFigure')}
            </span>
          )}
        </span>
        <span className="whitespace-nowrap pr-1 text-right text-[13px] tabular-nums text-ed-ink" aria-hidden="true">
          {has ? (
            <>
              <span className="mr-1 text-[10px] text-ed-ink-3">{higher ? '▲' : v < 0 ? '▼' : '='}</span>
              {fmt(c)}
            </>
          ) : (
            <span className="text-ed-ink-3">—</span>
          )}
        </span>
      </li>
    );
  };

  return (
    <div>
      <div className="grid grid-cols-[minmax(120px,230px)_minmax(0,1fr)_minmax(76px,auto)] gap-3 pb-1 text-[11px] text-ed-ink-3 max-md:grid-cols-[minmax(72px,96px)_minmax(0,1fr)_auto] max-md:gap-2" aria-hidden="true">
        <span />
        <span className="relative flex justify-between">
          <span>
            ◀ {t('viz.div.lower', { year: from })}
          </span>
          <span>
            {t('viz.div.higher', { year: from })} ▶
          </span>
        </span>
        <span />
      </div>
      <ul className="m-0 list-none border-y border-ed-ink p-0" aria-label={t('viz.div.listLabel', { from, to })}>
        {national && renderRow(national, true)}
        {rows.map(r => renderRow(r))}
      </ul>
      <div className="grid grid-cols-[minmax(120px,230px)_minmax(0,1fr)_minmax(76px,auto)] gap-3 pt-1 text-[10px] tabular-nums text-ed-ink-3 max-md:grid-cols-[minmax(72px,96px)_minmax(0,1fr)_auto] max-md:gap-2" aria-hidden="true">
        <span />
        <span className="relative h-3">
          {[-max, -max / 2, 0, max / 2, max].map(v => (
            <span
              key={v}
              // The end ticks sit inside the track; the halfway ticks are left out on phones.
              className={`absolute ${v === -max ? '' : v === max ? '-translate-x-full' : '-translate-x-1/2'} ${Math.abs(v) === max / 2 ? 'max-md:hidden' : ''}`}
              style={{ left: `${50 + (v / max) * 50}%` }}
            >
              {v === 0 ? '0' : percent ? t('viz.div.tickPoints', { value: `${v > 0 ? '+' : '−'}${Math.abs(v)}` }) : `${v > 0 ? '+' : '−'}${Math.abs(v)}%`}
            </span>
          ))}
        </span>
        <span />
      </div>
    </div>
  );
}
