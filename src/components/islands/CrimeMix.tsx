/**
 * What peace-and-order crime is made of, and how the mix changed.
 *
 * - Treemap: every recorded incident of the chosen year, split into index and
 *   non-index crime and then by type; each tile's area is proportional to
 *   its count. Select a group to zoom into it. If the published types do not
 *   add up to the published total, the difference is shown as its own hatched
 *   tile ("not itemised"), never spread over the other types.
 * - Stacked area: index crime by type over time, as counts or as shares of
 *   the index total. Picking a year there shows it in the treemap.
 *
 * Both are server-rendered with the page and hydrate for interaction.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Status } from '../../lib/types';
import { CATEGORICAL, GRID, AXIS, INK, SURFACE, TILE } from '../../lib/viz';
import { linear, niceTicks, squarify, stack, type Rect } from '../../lib/stats';
import { formatValue, statusShort } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';
import { ChartFrame, Legend, Segmented, TipRow, Tooltip, type ChartMeta } from '../charts/Frame';
import { useTween, useWidth } from '../charts/hooks';
import ErrorBoundary from './ErrorBoundary';

type Group = 'index' | 'non-index';

export interface MixType {
  id: string;
  label: string;
  group: Group;
  values: Record<string, { v: number | null; s: Status }>;
}

export interface StackType {
  id: string;
  label: string;
  values: (number | null)[];
  /** Set when CrimeWatch combined published lines (stated in the chart notes). */
  combined?: boolean;
}

interface Props {
  years: string[];
  types: MixType[];
  totals: Record<Group | 'all', Record<string, number | null>>;
  groupLabels: Record<Group | 'all', string>;
  stackYears: string[];
  stackTypes: StackType[];
  /** Method changes, by year, with the type ids they affect ('*' = all). */
  breaks: { year: number; note: string; types: string[] }[];
  treemapMeta: ChartMeta;
  stackMeta: ChartMeta;
  lang?: Lang;
}

const nf1 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (a: number, b: number | null | undefined) => (b ? `${nf1.format((a / b) * 100)}%` : '—');

function CrimeMixView(props: Props) {
  const { years, types, totals, groupLabels, stackYears, stackTypes, breaks, treemapMeta, stackMeta, lang: langProp } = props;
  const { lang, t } = getI18n(langProp);
  const [year, setYear] = useState(years.at(-1)!);
  const [zoom, setZoom] = useState<Group | null>(null);
  const [share, setShare] = useState(false);

  return (
    <div className="grid gap-12">
      <Treemap {...{ years, types, totals, groupLabels, breaks, year, setYear, zoom, setZoom, meta: treemapMeta, lang }} />
      <StackedArea {...{ years: stackYears, types: stackTypes, breaks, year, setYear, share, setShare, meta: stackMeta, lang, t }} />
    </div>
  );
}

/* ----------------------------------------------------------------- Treemap */

function Treemap({
  years,
  types,
  totals,
  groupLabels,
  breaks,
  year,
  setYear,
  zoom,
  setZoom,
  meta,
  lang,
}: {
  years: string[];
  types: MixType[];
  totals: Props['totals'];
  groupLabels: Props['groupLabels'];
  breaks: Props['breaks'];
  year: string;
  setYear: (y: string) => void;
  zoom: Group | null;
  setZoom: (g: Group | null) => void;
  meta: ChartMeta;
  lang: Lang;
}) {
  const { t } = getI18n(lang);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 900);
  // Taller on phones, so the smaller group keeps room for its tiles.
  const height = Math.round(width < 480 ? width * 1.15 : Math.min(460, Math.max(300, width * 0.52)));
  const [cursor, setCursor] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const HEAD = 22;
  const GAP = 2;

  // Stable order: by size in the latest year, so tiles keep their place between years.
  const latest = years.at(-1)!;
  const ordered = useMemo(() => [...types].sort((a, b) => (b.values[latest]?.v ?? 0) - (a.values[latest]?.v ?? 0)), [types, latest]);
  const groups: Group[] = zoom ? [zoom] : ['non-index', 'index'];

  const tiles = useMemo(() => {
    const parts = groups.map(g => {
      const items = ordered.filter(x => x.group === g).map(x => ({ id: x.id, value: x.values[year]?.v ?? 0, group: g, label: x.label, missing: false }));
      const sum = items.reduce((a, b) => a + b.value, 0);
      const total = totals[g][year] ?? null;
      const rest = total !== null ? total - sum : 0;
      if (rest > 0) items.push({ id: `${g}-rest`, value: rest, group: g, label: t('viz.mix.notItemised'), missing: true });
      return { g, value: Math.max(total ?? 0, sum), items, total, sum, over: total !== null && sum > total ? sum - total : 0 };
    });
    const boxes = squarify(parts, { x: 0, y: 0, w: width, h: height });
    const out: { id: string; g: Group; label: string; value: number; missing: boolean; r: Rect }[] = [];
    const heads: { g: Group; r: Rect; total: number | null }[] = [];
    for (const b of boxes) {
      const inner = { x: b.x, y: b.y + HEAD, w: b.w, h: Math.max(0, b.h - HEAD) };
      heads.push({ g: b.g, r: { x: b.x, y: b.y, w: b.w, h: HEAD }, total: b.total });
      for (const tl of squarify(b.items, inner)) out.push({ id: tl.id, g: tl.group, label: tl.label, value: tl.value, missing: tl.missing, r: { x: tl.x, y: tl.y, w: tl.w, h: tl.h } });
    }
    return { tiles: out, heads, parts: boxes };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordered, year, zoom, width, height, totals]);

  const px = (v: number) => `${(v / width) * 100}%`;
  const py = (v: number) => `${(v / height) * 100}%`;
  const targets = Object.fromEntries(tiles.tiles.map(x => [x.id, [x.r.x, x.r.y, x.r.w, x.r.h]]));
  const frame = useTween(targets, { enter: (_id, tg) => [tg[0]! + tg[2]! / 2, tg[1]! + tg[3]! / 2, 0, 0] });
  const headFrame = useTween(Object.fromEntries(tiles.heads.map(h => [h.g, [h.r.x, h.r.y, h.r.w]])));

  const allTotal = totals.all[year] ?? null;
  const active = cursor !== null ? tiles.tiles[cursor] : tiles.tiles.find(x => x.id === hover);
  const prevYear = years[years.indexOf(year) - 1];
  // Changes in method that take effect in the year shown (all of them are listed under "About this chart").
  const yearBreaks = breaks.filter(b => String(b.year) === year);
  const breakFor = (id: string) => breaks.find(b => String(b.year) === year && (b.types.includes(id) || b.types.includes('*')));

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = tiles.tiles.length;
    if (!n) return;
    let c = cursor ?? -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') c = (c + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') c = (c - 1 + n) % n;
    else if (e.key === 'Enter' && c >= 0) {
      e.preventDefault();
      setZoom(zoom ? null : tiles.tiles[c]!.g);
      setCursor(null);
      return;
    } else if (e.key === 'Escape') {
      if (zoom) setZoom(null);
      setCursor(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(c);
  };

  const describe = (x: (typeof tiles.tiles)[number]) => {
    const groupTotal = totals[x.g][year] ?? null;
    return t('viz.mix.tileDescribe', {
      name: x.label,
      value: formatValue(x.value, 'count'),
      shareGroup: pct(x.value, groupTotal),
      group: groupLabels[x.g],
      shareAll: pct(x.value, allTotal),
    });
  };

  const prevOf = (id: string) => (prevYear ? types.find(x => x.id === id)?.values[prevYear] : undefined);

  return (
    <ChartFrame
      id="crime-mix-treemap"
      lang={lang}
      measure={t('viz.measure.recorded-incidents')}
      title={zoom ? t('viz.mix.titleZoom', { group: groupLabels[zoom], year }) : t('viz.mix.title', { year })}
      subtitle={t('viz.mix.subtitle', { total: formatValue(allTotal, 'count') })}
      controls={
        <>
          <Segmented name="mix-year" label={t('common.year')} value={year} options={years.map(y => ({ value: y, label: y }))} onChange={setYear} />
          {zoom && (
            <button type="button" onClick={() => setZoom(null)} className="inline-flex min-h-[36px] items-center gap-1 border border-ed-navy px-3 text-[13px] font-medium text-ed-navy hover:bg-ed-navy hover:text-white">
              ← {t('viz.mix.zoomOut', { group: groupLabels.all })}
            </button>
          )}
        </>
      }
      meta={meta}
      tableTitle={t('viz.mix.tableTitle', { year })}
      table={
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="visually-hidden">{t('viz.mix.tableTitle', { year })}</caption>
          <thead>
            <tr className="border-b border-ed-ink">
              {[t('viz.mix.colType'), t('viz.mix.colGroup'), year, t('viz.mix.colShareGroup'), t('viz.mix.colShareAll')].map((h, i) => (
                <th key={i} scope="col" className={`py-2 pr-4 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 ${i >= 2 ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(['index', 'non-index'] as Group[]).flatMap(g =>
              types
                .filter(x => x.group === g)
                .map(x => {
                  const c = x.values[year];
                  const has = c && (c.s === 'ok' || c.s === 'zero') && c.v !== null;
                  return (
                    <tr key={x.id} className="border-b border-ed-rule">
                      <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                        {x.label}
                      </th>
                      <td className="py-1.5 pr-4 text-ed-ink-2">{groupLabels[g]}</td>
                      <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">{has ? formatValue(c!.v, 'count') : c ? statusShort(c.s, lang) : '—'}</td>
                      <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink-2">{has ? pct(c!.v!, totals[g][year]) : '—'}</td>
                      <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink-2">{has ? pct(c!.v!, allTotal) : '—'}</td>
                    </tr>
                  );
                })
            )}
            {tiles.tiles
              .filter(x => x.missing)
              .map(x => (
                <tr key={x.id} className="border-b border-ed-rule">
                  <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                    {x.label}
                  </th>
                  <td className="py-1.5 pr-4 text-ed-ink-2">{groupLabels[x.g]}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">{formatValue(x.value, 'count')}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink-2">{pct(x.value, totals[x.g][year])}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink-2">{pct(x.value, allTotal)}</td>
                </tr>
              ))}
            <tr className="border-b border-ed-ink font-semibold">
              <th scope="row" className="py-1.5 pr-4 text-ed-ink">
                {groupLabels.all}
              </th>
              <td />
              <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">{formatValue(allTotal, 'count')}</td>
              <td />
              <td className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">100.0%</td>
            </tr>
          </tbody>
        </table>
      }
    >
      <div
        ref={ref}
        className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
        // Positions are percentages of the layout, so the server-rendered
        // treemap fits any screen before it is measured and redrawn.
        style={{ aspectRatio: `${width} / ${height}` }}
        tabIndex={0}
        role="group"
        aria-label={t('viz.mix.aria', { year })}
        onKeyDown={onKey}
        onBlur={() => setCursor(null)}
        onPointerLeave={() => setHover(null)}
      >
        <div className="absolute inset-0 overflow-hidden">
        {tiles.heads.map(h => {
          const f = headFrame[h.g] ?? [h.r.x, h.r.y, h.r.w];
          return (
            <button
              key={h.g}
              type="button"
              tabIndex={-1}
              onClick={() => setZoom(zoom ? null : h.g)}
              className="absolute flex items-center gap-2 whitespace-nowrap px-1.5 text-left font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2 hover:text-ed-navy"
              style={{ left: px(f[0]!), top: py(f[1]!), width: px(f[2]!), height: py(HEAD) }}
              aria-hidden="true"
            >
              {/* The legend below names both groups; a header too narrow for its name stays empty rather than cut off. */}
              {f[2]! >= `${groupLabels[h.g]} · ${formatValue(h.total, 'count')}`.length * 7.2 + 12
                ? `${groupLabels[h.g]} · ${formatValue(h.total, 'count')}`
                : f[2]! >= groupLabels[h.g].length * 7.2 + 12
                  ? groupLabels[h.g]
                  : ''}
              {!zoom && f[2]! >= (groupLabels[h.g].length + 10) * 7.2 + t('viz.mix.zoomHint').length * 6 + 24 && <span className="normal-case tracking-normal text-ed-ink-3">{t('viz.mix.zoomHint')}</span>}
            </button>
          );
        })}
        {tiles.tiles.map((x, i) => {
          const f = frame[x.id] ?? [x.r.x, x.r.y, x.r.w, x.r.h];
          const [fx, fy, fw, fh] = [f[0]! + GAP / 2, f[1]! + GAP / 2, Math.max(0, f[2]! - GAP), Math.max(0, f[3]! - GAP)];
          const tone = TILE[x.g];
          const isActive = active?.id === x.id;
          const name = x.label;
          // Show a label only where it fits (names may wrap onto two lines);
          // otherwise the tooltip and the table carry it. Nothing is cut off.
          const CH = 6.6;
          const longestWord = Math.max(...name.split(/\s+/).map(w => w.length));
          const lines = Math.ceil((name.length * CH) / Math.max(1, fw - 12));
          const fitsName = fw >= longestWord * CH + 12 && lines <= 2 && fh >= lines * 15 + 10;
          const valueText = `${formatValue(x.value, 'count')} · ${pct(x.value, zoom ? totals[x.g][year] : allTotal)}`;
          const fitsValue = fitsName && fw >= valueText.length * CH + 12 && fh >= lines * 15 + 26;
          return (
            <div
              key={x.id}
              data-tile={x.id}
              className={`absolute cursor-pointer motion-safe:transition-colors motion-safe:duration-150 ${x.missing ? 'no-data-swatch' : ''}`}
              style={{
                left: px(fx),
                top: py(fy),
                width: px(fw),
                height: py(fh),
                borderRadius: 3,
                background: x.missing ? undefined : isActive ? tone.hover : tone.fill,
                boxShadow: isActive ? `inset 0 0 0 2px ${INK}` : undefined,
              }}
              onPointerEnter={() => setHover(x.id)}
              onClick={() => {
                setCursor(i);
                setZoom(zoom ? null : x.g);
              }}
              aria-hidden="true"
            >
              {fitsName && (
                <div className="pointer-events-none p-1.5 text-[12px] leading-tight" style={{ color: tone.ink }}>
                  <div className="font-medium">{name}</div>
                  {fitsValue && <div className="mt-0.5 whitespace-nowrap tabular-nums text-ed-ink-2">{valueText}</div>}
                </div>
              )}
            </div>
          );
        })}
        </div>
        {active && frame[active.id] && (
          <Tooltip x={frame[active.id]![0]! + Math.min(frame[active.id]![2]!, 60)} y={frame[active.id]![1]! + Math.min(frame[active.id]![3]!, 40)} width={width}>
            <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">
              {groupLabels[active.g]} · {year}
            </div>
            <div className="font-medium text-ed-ink">{active.label}</div>
            <div className="text-[15px] font-semibold tabular-nums">{formatValue(active.value, 'count')}</div>
            <TipRow label={t('viz.mix.ofGroup', { group: groupLabels[active.g] })} value={pct(active.value, totals[active.g][year])} muted />
            <TipRow label={t('viz.mix.ofAll')} value={pct(active.value, allTotal)} muted />
            {(() => {
              const p = prevOf(active.id);
              const b = breakFor(active.id);
              if (b) return <div className="mt-1 text-ed-ink-2">{t('viz.mix.breakTip')}</div>;
              if (!p || p.v === null || !prevYear) return null;
              const ch = ((active.value - p.v) / p.v) * 100;
              return <TipRow label={t('viz.mix.vsPrev', { year: prevYear })} value={`${ch > 0 ? '+' : ch < 0 ? '−' : '±'}${nf1.format(Math.abs(ch))}%`} muted />;
            })()}
            {active.missing && <div className="mt-1 text-ed-ink-2">{t('viz.mix.notItemisedTip')}</div>}
          </Tooltip>
        )}
        <p className="visually-hidden" aria-live="polite">
          {cursor !== null && active ? describe(active) : ''}
        </p>
      </div>
      <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 text-[12px] text-ed-ink-2" aria-label={t('chart.legend')}>
        {(['non-index', 'index'] as Group[]).map(g => (
          <li key={g} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-4 rounded-[2px]" style={{ background: TILE[g].fill, boxShadow: 'inset 0 0 0 1px rgba(12,27,51,0.15)' }} aria-hidden="true" />
            {groupLabels[g]}: <span className="tabular-nums">{formatValue(totals[g][year], 'count')}</span>
          </li>
        ))}
        {tiles.tiles.some(x => x.missing) && (
          <li className="inline-flex items-center gap-1.5">
            <span className="no-data-swatch inline-block h-3 w-4 border border-ed-rule-strong" aria-hidden="true" />
            {t('viz.mix.notItemised')}
          </li>
        )}
      </ul>
      <p className="m-0 mt-2 text-[12px] text-ed-ink-3">{t('viz.mix.areaNote')}</p>
      {yearBreaks.length > 0 && (
        <ul className="m-0 mt-2 list-none space-y-1 p-0 text-[12px] text-ed-ink-2">
          {yearBreaks.map((b, i) => (
            <li key={i}>
              <span className="font-semibold">{b.year}:</span> {b.note}
            </li>
          ))}
        </ul>
      )}
    </ChartFrame>
  );
}

/* ------------------------------------------------------------ Stacked area */

/**
 * Index crimes by type over time. Also used on the homepage, linked to its
 * year filter; `copy` replaces the sentences that name the linked view.
 */
export function StackedArea({
  years,
  types,
  breaks,
  year,
  setYear,
  share,
  setShare,
  meta,
  lang,
  t,
  copy,
}: {
  years: string[];
  types: StackType[];
  breaks: Props['breaks'];
  year: string;
  setYear: (y: string) => void;
  share: boolean;
  setShare: (s: boolean) => void;
  meta: ChartMeta;
  lang: Lang;
  t: ReturnType<typeof getI18n>['t'];
  copy?: { subtitle: string; keys: string; pick: (year: string) => string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 900);
  const height = 300;
  const wideLabels = width >= 720;
  const M = { top: 12, right: wideLabels ? 150 : 16, bottom: 28, left: 56 };
  const iw = width - M.left - M.right;
  const ih = height - M.top - M.bottom;
  const [hoverI, setHoverI] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  const { bands, totals } = stack(types.map(x => ({ id: x.id, values: x.values })), share);
  const maxTotal = share ? 100 : Math.max(0, ...totals.filter((v): v is number => v !== null));
  const ticks = niceTicks(0, maxTotal, 4);
  const yMax = share ? 100 : ticks.at(-1)!;
  const x = linear(0, Math.max(1, years.length - 1), 0, iw);
  const y = linear(0, yMax, ih, 0);

  // Tween every band edge together (counts ↔ shares).
  const targets = Object.fromEntries(bands.map(b => [b.id, [...b.y0.map(v => (v === null ? 0 : y(v))), ...b.y1.map(v => (v === null ? 0 : y(v)))]]));
  const frame = useTween(targets);

  const areaPath = (id: string, b: (typeof bands)[number]) => {
    const f = frame[id]!;
    const n = years.length;
    let d = '';
    // Split at incomplete periods: an area is never drawn across a gap.
    let seg: number[] = [];
    const flush = () => {
      if (!seg.length) return;
      const top = seg.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${f[n + i]!.toFixed(1)}`).join('');
      const bottom = [...seg].reverse().map(i => `L${x(i).toFixed(1)},${f[i]!.toFixed(1)}`).join('');
      d += `${top}${bottom}Z`;
      seg = [];
    };
    for (let i = 0; i < n; i++) {
      if (b.y0[i] === null) flush();
      else seg.push(i);
    }
    flush();
    return d;
  };

  const idx = cursor ?? hoverI;
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * iw;
    setHoverI(Math.max(0, Math.min(years.length - 1, Math.round((px / iw) * (years.length - 1)))));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    let c = cursor ?? years.indexOf(year);
    if (e.key === 'ArrowRight') c = Math.min(years.length - 1, c + 1);
    else if (e.key === 'ArrowLeft') c = Math.max(0, c - 1);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (cursor !== null) setYear(years[cursor]!);
      return;
    } else if (e.key === 'Escape') {
      setCursor(null);
      return;
    } else return;
    e.preventDefault();
    setCursor(c);
  };

  // End labels at the last complete period, nudged apart only if they would overlap; otherwise the legend carries them.
  const lastI = years.length - 1;
  const ends = bands
    .map((b, i) => ({ id: b.id, label: types[i]!.label, mid: b.y0[lastI] !== null ? (y(b.y0[lastI]!) + y(b.y1[lastI]!)) / 2 : null, h: b.y0[lastI] !== null ? y(b.y0[lastI]!) - y(b.y1[lastI]!) : 0 }))
    .filter(l => l.mid !== null && l.h >= 11);
  const breakYears = breaks.filter(b => b.types.includes('*') || b.types.some(id => types.some(x => x.id === id)));

  return (
    <ChartFrame
      id="crime-mix-stack"
      lang={lang}
      measure={share ? t('viz.measure.share') : t('viz.measure.recorded-incidents')}
      title={share ? t('viz.stack.titleShare', { from: years[0]!, to: years.at(-1)! }) : t('viz.stack.title', { from: years[0]!, to: years.at(-1)! })}
      subtitle={copy?.subtitle ?? t('viz.stack.subtitle')}
      controls={
        <Segmented
          name="stack-mode"
          label={t('viz.stack.show')}
          value={share ? 'share' : 'count'}
          options={[
            { value: 'count', label: t('viz.stack.counts') },
            { value: 'share', label: t('viz.stack.shares') },
          ]}
          onChange={v => setShare(v === 'share')}
        />
      }
      legend={<Legend label={t('chart.legend')} items={types.map((x, i) => ({ id: x.id, label: x.label, color: CATEGORICAL[i]!, shape: 'square' }))} />}
      meta={meta}
      tableTitle={t('viz.stack.tableTitle')}
      table={
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="visually-hidden">{t('viz.stack.tableTitle')}</caption>
          <thead>
            <tr className="border-b border-ed-ink">
              <th scope="col" className="py-2 pr-4 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
                {t('viz.mix.colType')}
              </th>
              {years.map(yr => (
                <th key={yr} scope="col" className="py-2 pr-4 text-right font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">
                  {yr}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {types.map(x => (
              <tr key={x.id} className="border-b border-ed-rule">
                <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                  {x.label}
                  {x.combined ? ' *' : ''}
                </th>
                {x.values.map((v, i) => (
                  <td key={i} className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">
                    {v === null ? '—' : share && totals[i] ? pct(v, totals[i]) : formatValue(v, 'count')}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="font-semibold">
              <th scope="row" className="py-1.5 pr-4 text-ed-ink">
                {t('viz.stack.total')}
              </th>
              {totals.map((v, i) => (
                <td key={i} className="py-1.5 pr-4 text-right tabular-nums text-ed-ink">
                  {v === null ? '—' : share ? '100.0%' : formatValue(v, 'count')}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      }
    >
      <div
        ref={ref}
        className="relative w-full outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
        tabIndex={0}
        role="group"
        aria-label={`${t('viz.stack.aria')} ${copy?.keys ?? t('viz.stack.keys')}`}
        onKeyDown={onKey}
        onBlur={() => setCursor(null)}
      >
        <svg width="100%" viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" aria-hidden="true">
          <g transform={`translate(${M.left},${M.top})`}>
            {ticks
              .filter(v => v <= yMax)
              .map(v => (
                <g key={v} transform={`translate(0,${y(v)})`}>
                  <line x1={0} x2={iw} stroke={v === 0 ? AXIS : GRID} />
                  <text x={-8} dy="0.32em" textAnchor="end" className="fill-ed-ink-3 font-sans-ed text-[11px] tabular-nums">
                    {share ? `${v}%` : v >= 10_000 ? `${v / 1000}K` : v.toLocaleString('en-PH')}
                  </text>
                </g>
              ))}
            {bands.map((b, i) => (
              <path key={b.id} d={areaPath(b.id, b)} fill={CATEGORICAL[i]} fillOpacity={0.78} stroke={SURFACE} strokeWidth={1.5} strokeLinejoin="round" />
            ))}
            {years.map((yr, i) => (
              <text key={yr} x={x(i)} y={ih + 18} textAnchor="middle" className={`font-sans-ed text-[11px] tabular-nums ${yr === year ? 'fill-ed-ink font-semibold' : 'fill-ed-ink-3'}`}>
                {yr}
              </text>
            ))}
            {breakYears.map(b => {
              const i = years.indexOf(String(b.year));
              if (i <= 0) return null;
              const bx = (x(i) + x(i - 1)) / 2;
              return (
                <g key={b.year}>
                  <line x1={bx} x2={bx} y1={0} y2={ih} stroke={INK} strokeOpacity={0.4} />
                  <text x={bx + 4} y={10} className="fill-ed-ink-2 font-mono-ed text-[9px] uppercase tracking-[0.1em]" paintOrder="stroke" stroke={SURFACE} strokeWidth={3}>
                    {t('chart.methodChange')}
                  </text>
                </g>
              );
            })}
            <line x1={x(years.indexOf(year))} x2={x(years.indexOf(year))} y1={0} y2={ih} stroke={INK} strokeWidth={1.5} strokeOpacity={0.55} />
            {idx !== null && <line x1={x(idx)} x2={x(idx)} y1={0} y2={ih} stroke={INK} strokeOpacity={0.35} />}
            {wideLabels &&
              ends.map(l => (
                <text key={l.id} x={iw + 8} y={l.mid!} dy="0.32em" className="fill-ed-ink-2 font-sans-ed text-[11px]">
                  {l.label}
                </text>
              ))}
            <rect
              width={iw}
              height={ih}
              fill="transparent"
              className="cursor-pointer"
              onPointerMove={onMove}
              onPointerLeave={() => setHoverI(null)}
              onClick={() => idx !== null && setYear(years[idx]!)}
              style={{ touchAction: 'pan-y' }}
            />
          </g>
        </svg>
        {idx !== null && (
          <Tooltip x={M.left + x(idx)} y={M.top + 4} width={width}>
            <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{years[idx]}</div>
            {[...types].reverse().map(x => {
              const i = types.indexOf(x);
              const v = x.values[idx];
              return <TipRow key={x.id} color={CATEGORICAL[i]} label={x.label} value={v === null ? '—' : share && totals[idx] ? pct(v, totals[idx]) : formatValue(v, 'count')} />;
            })}
            <div className="mt-1 border-t border-ed-rule pt-1">
              <TipRow label={t('viz.stack.total')} value={totals[idx] === null ? '—' : formatValue(totals[idx], 'count')} />
            </div>
            <div className="mt-1 text-[11px] text-ed-ink-3">{copy ? copy.pick(years[idx]!) : t('viz.stack.pick', { year: years[idx]! })}</div>
          </Tooltip>
        )}
        <p className="visually-hidden" aria-live="polite">
          {cursor !== null
            ? `${years[cursor]}: ${types
                .map(x => `${x.label} ${x.values[cursor] === null ? '—' : share && totals[cursor] ? pct(x.values[cursor]!, totals[cursor]) : formatValue(x.values[cursor], 'count')}`)
                .join(', ')}`
            : ''}
        </p>
      </div>
      {types.some(x => x.combined) && <p className="m-0 mt-2 text-[12px] text-ed-ink-3">{t('viz.stack.combinedNote')}</p>}
    </ChartFrame>
  );
}

export default function CrimeMix(props: Props) {
  return (
    <ErrorBoundary lang={props.lang}>
      <CrimeMixView {...props} />
    </ErrorBoundary>
  );
}
