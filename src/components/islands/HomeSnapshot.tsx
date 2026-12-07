/**
 * The national snapshot on the homepage. One year filter scopes every view:
 *
 * - what the recorded total is made of (a segmented bar: parts are drawn
 *   only when they add up exactly to the published total);
 * - index crimes by type (ranked bars on one baseline, one hue);
 * - published ratios as meters from zero to the whole (no targets are
 *   published, so none is drawn), with the previous comparable figure;
 * - index crimes by type over every year (the national page's stacked
 *   area), where picking a year sets the filter.
 *
 * Figures arrive with the page, built from the published data, so the
 * views are complete HTML before any script runs. Changing the year moves
 * bars and meters from one correct state to the next; the global
 * reduced-motion rule makes that instant. Missing figures stay missing:
 * hatched, and named, never drawn as zero.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from 'lucide-react';
import type { Status } from '../../lib/types';
import { formatValue, noData, statusLabel } from '../../lib/format';
import { cellHasValue, meterFill, meterMax, partsOfWhole, previousFigure, rankParts, type Cell, type Part } from '../../lib/home';
import { crossesBreak, pctChange } from '../../lib/stats';
import { CATEGORICAL, INK, SURFACE } from '../../lib/viz';
import { getI18n, type Lang } from '../../i18n/client';
import { ChartFrame, Legend, Segmented, TipRow, Tooltip, type ChartMeta } from '../charts/Frame';
import { StackedArea, type StackType } from './CrimeMix';
import ErrorBoundary from './ErrorBoundary';

interface Whole {
  total?: Cell;
  parts: Part[];
}

export interface SnapshotProps {
  years: string[];
  /** `fallback` (the peace-and-order split) is given only for years before public safety incidents joined the total. */
  composition: Record<string, Whole & { fallback?: Whole }>;
  partLabels: Record<string, string>;
  types: { id: string; label: string; combined?: boolean; values: Record<string, Cell | undefined> }[];
  indexTotal: Record<string, Cell | undefined>;
  meters: { id: string; label: string; short: string; measure: string; values: Record<string, Cell | undefined>; breakYears: number[]; source: string; caveat?: string }[];
  stack: { years: string[]; types: StackType[]; breaks: { year: number; note: string; types: string[] }[]; meta: ChartMeta };
  metas: { composition: ChartMeta; types: ChartMeta; meters: ChartMeta };
  lang?: Lang;
}

const nf1 = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (v: number) => `${nf1.format(v)}%`;
/** A change as shown (one decimal): its sign and its arrow follow the rounded figure, so "+0.0" never appears. */
const round1 = (v: number) => Math.round(v * 10) / 10;
const signed = (v: number) => {
  const r = round1(v);
  return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${nf1.format(Math.abs(r))}`;
};
/** Colour of each part of the total: categorical slots in fixed order (a part keeps its colour in every year). */
const PART_COLOR: Record<string, string> = { index: CATEGORICAL[0], 'non-index': CATEGORICAL[1], 'public-safety': CATEGORICAL[2] };
/** Labels inside a segment: white on the blue slot, ink on orange and green (both ≥ 4.5:1). */
const PART_INK: Record<string, string> = { index: '#ffffff', 'non-index': INK, 'public-safety': INK };
const th = 'py-2 pr-4 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2';

function missingText(c: Cell | undefined, lang: Lang, t: ReturnType<typeof getI18n>['t']) {
  return c ? statusLabel(c.s as Status, lang) : t('stat.noFigure');
}

/* ------------------------------------------------- what the total is made of */

function Composition({ year, whole, labels, meta, lang, t }: { year: string; whole: Whole & { fallback?: Whole }; labels: Record<string, string>; meta: ChartMeta; lang: Lang; t: ReturnType<typeof getI18n>['t'] }) {
  const all = partsOfWhole(whole.parts, whole.total, 'all');
  // Before 2020 the total did not include public safety incidents: show the peace-and-order split.
  const fallback = all.kind !== 'complete' ? whole.fallback : undefined;
  const usingFallback = !!fallback;
  const w = fallback ? partsOfWhole(fallback.parts, fallback.total, 'total') : all;
  const [active, setActive] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const parts = w.kind === 'complete' ? w.parts : [];
  const describe = (p: (typeof parts)[number]) => t('viz.home.part', { label: labels[p.id] ?? p.id, value: formatValue(p.value, 'count'), share: pct(p.share) });
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!parts.length) return;
    const n = parts.length;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setActive(a => (a === null ? 0 : (a + 1) % n));
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setActive(a => (a === null ? n - 1 : (a - 1 + n) % n));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };
  const title = usingFallback ? t('viz.home.compTitlePoi', { year }) : t('viz.home.compTitle', { year });
  return (
    <ChartFrame
      id="home-composition"
      lang={lang}
      measure={t('viz.measure.recorded-incidents')}
      title={title}
      subtitle={w.kind === 'complete' ? t('viz.home.compSubtitle', { total: formatValue(w.total, 'count') }) : undefined}
      legend={parts.length ? <Legend label={t('chart.legend')} items={parts.map(p => ({ id: p.id, label: labels[p.id] ?? p.id, color: PART_COLOR[p.id] ?? INK, shape: 'square' as const }))} /> : undefined}
      meta={meta}
      table={
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="visually-hidden">{title}</caption>
          <thead>
            <tr className="border-b border-ed-ink">
              <th scope="col" className={th}>
                {t('viz.home.colPart')}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {t('viz.home.colCount')}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {t('viz.home.colShare')}
              </th>
            </tr>
          </thead>
          <tbody>
            {(fallback ? fallback.parts : whole.parts).map(p => (
              <tr key={p.id} className="border-b border-ed-rule">
                <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                  {labels[p.id] ?? p.id}
                </th>
                <td className="py-1.5 pr-4 text-right tabular-nums">{cellHasValue(p.cell) ? formatValue(p.cell.v, 'count') : missingText(p.cell, lang, t)}</td>
                <td className="py-1.5 pr-4 text-right tabular-nums">{w.kind === 'complete' ? pct(w.parts.find(x => x.id === p.id)!.share) : '—'}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <th scope="row" className="py-1.5 pr-4 text-ed-ink">
                {t('viz.home.colTotal')}
              </th>
              <td className="py-1.5 pr-4 text-right tabular-nums">{w.kind === 'complete' ? formatValue(w.total, 'count') : '—'}</td>
              <td className="py-1.5 pr-4 text-right tabular-nums">{w.kind === 'complete' ? '100.0%' : '—'}</td>
            </tr>
          </tbody>
        </table>
      }
    >
      {w.kind === 'complete' ? (
        <div
          className="relative outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
          tabIndex={0}
          role="group"
          aria-label={`${title}. ${t('viz.home.compKeys')}`}
          onKeyDown={onKey}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActive(null);
          }}
          data-composition
        >
          <div className="flex h-14 w-full gap-[2px]" aria-hidden="true">
            {parts.map((p, i) => (
              <div
                key={p.id}
                className={`relative flex min-w-[3px] items-center overflow-hidden rounded-[2px] px-2 motion-safe:transition-[flex-grow,opacity] motion-safe:duration-500 motion-safe:ease-out ${active !== null && active !== i ? 'opacity-45' : ''}`}
                style={{ flexGrow: p.value, flexBasis: 0, background: PART_COLOR[p.id] ?? INK }}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
              >
                {p.share >= 12 && (
                  <span className="truncate text-[13px] font-semibold tabular-nums" style={{ color: PART_INK[p.id] ?? '#fff' }}>
                    {pct(p.share)}
                  </span>
                )}
              </div>
            ))}
          </div>
          <p className="m-0 mt-2 min-h-[20px] text-[13px] text-ed-ink-2" aria-live={focused ? 'polite' : 'off'}>
            {active !== null && parts[active] ? describe(parts[active]!) : t('viz.home.compHint')}
          </p>
        </div>
      ) : (
        <p className="m-0 border-l-4 border-ed-navy bg-ed-paper-2 p-4 text-[14px] text-ed-ink-2">
          {w.kind === 'mismatch' ? t('viz.home.compMismatch', { year }) : t('viz.home.compMissing', { year })}
        </p>
      )}
      {usingFallback && w.kind === 'complete' && <p className="m-0 mt-2 max-w-measure text-[13px] leading-relaxed text-ed-ink-2">{t('viz.home.compBefore2020')}</p>}
    </ChartFrame>
  );
}

/* -------------------------------------------------------- index crime types */

const ROW = 40;

function TypeBars({ year, prevYear, types, total, breaks, meta, lang, t }: { year: string; prevYear: string | null; types: SnapshotProps['types']; total?: Cell; breaks: SnapshotProps['stack']['breaks']; meta: ChartMeta; lang: Lang; t: ReturnType<typeof getI18n>['t'] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const ranked = rankParts(types.map(x => ({ ...x, cell: x.values[year] })));
  const max = Math.max(1, ...ranked.map(r => (cellHasValue(r.cell) ? r.cell.v : 0)));
  const totalV = cellHasValue(total) ? total.v : null;
  const breakYears = (id: string) => breaks.filter(b => b.types.includes('*') || b.types.includes(id) || (id === 'carnapping' && b.types.some(x => x.startsWith('carnapping')))).map(b => b.year);
  const changeOf = (x: (typeof ranked)[number]) => {
    if (!prevYear) return null;
    if (crossesBreak(breakYears(x.id), prevYear, year)) return 'break';
    const a = x.values[prevYear];
    const b = x.values[year];
    return cellHasValue(a) && cellHasValue(b) ? pctChange(a.v, b.v) : null;
  };
  const changeText = (c: ReturnType<typeof changeOf>) => (c === 'break' ? t('chart.methodChange') : c === null ? '—' : `${signed(c)}%`);
  const describe = (x: (typeof ranked)[number]) =>
    cellHasValue(x.cell)
      ? t('viz.home.typeRow', { label: x.label, value: formatValue(x.cell.v, 'count'), share: totalV ? pct((x.cell.v / totalV) * 100) : '—' })
      : `${x.label}: ${missingText(x.cell, lang, t)}`;
  const focus = cursor !== null ? ranked[cursor]?.id ?? null : hover;
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = ranked.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') setCursor(c => (c === null ? 0 : Math.min(n - 1, c + 1)));
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') setCursor(c => (c === null ? 0 : Math.max(0, c - 1)));
    else if (e.key === 'Home') setCursor(0);
    else if (e.key === 'End') setCursor(n - 1);
    else if (e.key === 'Escape') setCursor(null);
    else return;
    e.preventDefault();
  };
  const title = t('viz.home.typesTitle', { year });
  const tip = focus ? ranked.find(r => r.id === focus) : undefined;
  const tipIndex = tip ? ranked.indexOf(tip) : -1;
  return (
    <ChartFrame
      id="home-types"
      lang={lang}
      measure={t('viz.measure.recorded-incidents')}
      title={title}
      subtitle={totalV !== null ? t('viz.home.typesSubtitle', { total: formatValue(totalV, 'count') }) : undefined}
      meta={meta}
      table={
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="visually-hidden">{title}</caption>
          <thead>
            <tr className="border-b border-ed-ink">
              <th scope="col" className={th}>
                {t('viz.mix.colType')}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {year}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {t('viz.home.colShareIndex')}
              </th>
              {prevYear && (
                <th scope="col" className={`${th} text-right`}>
                  {t('viz.mix.vsPrev', { year: prevYear })}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {ranked.map(x => (
              <tr key={x.id} className="border-b border-ed-rule">
                <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                  {x.label}
                </th>
                <td className="py-1.5 pr-4 text-right tabular-nums">{cellHasValue(x.cell) ? formatValue(x.cell.v, 'count') : missingText(x.cell, lang, t)}</td>
                <td className="py-1.5 pr-4 text-right tabular-nums">{cellHasValue(x.cell) && totalV ? pct((x.cell.v / totalV) * 100) : '—'}</td>
                {prevYear && <td className="py-1.5 pr-4 text-right tabular-nums">{changeText(changeOf(x))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div
        ref={wrap}
        className="relative outline-none focus-visible:ring-2 focus-visible:ring-ed-navy focus-visible:ring-offset-2"
        tabIndex={0}
        role="group"
        aria-label={`${title}. ${t('viz.home.typesKeys')}`}
        onKeyDown={onKey}
        onBlur={() => setCursor(null)}
        data-type-bars
      >
        {/* Rows keep their identity and slide to their new rank when the year
            changes, so their DOM order is not the rank order: screen readers
            get the list below instead, in rank order. */}
        <div className="relative" style={{ height: ranked.length * ROW }} aria-hidden="true" data-type-rows>
          {types.map(x => {
            const r = ranked.findIndex(y => y.id === x.id);
            const row = ranked[r]!;
            const has = cellHasValue(row.cell);
            const w = has ? (row.cell!.v! / max) * 100 : 0;
            const dim = focus !== null && focus !== x.id;
            return (
              <div
                key={x.id}
                data-type={x.id}
                data-rank={r}
                className={`absolute inset-x-0 grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-3 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out max-sm:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] max-sm:gap-2 ${dim ? 'opacity-55' : ''}`}
                style={{ height: ROW, transform: `translateY(${r * ROW}px)` }}
                onPointerEnter={() => setHover(x.id)}
                onPointerLeave={() => setHover(null)}
              >
                <span className="truncate text-[13px] text-ed-ink">{x.label}</span>
                <span className="relative block h-3.5">
                  {has ? (
                    <span
                      className="absolute inset-y-0 left-0 block rounded-r-[4px] motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out"
                      style={{ width: `${Math.max(0.6, w)}%`, background: CATEGORICAL[0] }}
                    />
                  ) : (
                    <span className="no-data-swatch absolute inset-y-0 left-0 block w-16 border border-ed-rule-strong" />
                  )}
                </span>
                <span className="min-w-[4.5rem] text-right text-[13px] tabular-nums text-ed-ink">{has ? formatValue(row.cell!.v, 'count') : noData(lang)}</span>
              </div>
            );
          })}
        </div>
        <ol className="visually-hidden" aria-label={title}>
          {ranked.map(row => (
            <li key={row.id}>{describe(row)}</li>
          ))}
        </ol>
        {tip && (
          <Tooltip x={(wrap.current?.clientWidth ?? 600) * 0.55} y={tipIndex * ROW + ROW} width={wrap.current?.clientWidth ?? 600}>
            <div className="mb-1 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{tip.label}</div>
            <TipRow label={year} value={cellHasValue(tip.cell) ? formatValue(tip.cell.v, 'count') : missingText(tip.cell, lang, t)} />
            <TipRow label={t('viz.home.colShareIndex')} value={cellHasValue(tip.cell) && totalV ? pct((tip.cell.v / totalV) * 100) : '—'} muted />
            {prevYear && <TipRow label={t('viz.mix.vsPrev', { year: prevYear })} value={changeText(changeOf(tip))} muted />}
          </Tooltip>
        )}
        <p className="visually-hidden" aria-live="polite">
          {cursor !== null && ranked[cursor] ? `${describe(ranked[cursor]!)}${prevYear ? ` (${t('viz.mix.vsPrev', { year: prevYear })}: ${changeText(changeOf(ranked[cursor]!))})` : ''}` : ''}
        </p>
      </div>
      {types.some(x => x.combined) && <p className="m-0 mt-2 text-[12px] text-ed-ink-3">{t('viz.stack.combinedNote')}</p>}
    </ChartFrame>
  );
}

/* -------------------------------------------------------------------- meters */

function Meters({ year, meters, meta, lang, t }: { year: string; meters: SnapshotProps['meters']; meta: ChartMeta; lang: Lang; t: ReturnType<typeof getI18n>['t'] }) {
  const title = t('viz.home.metersTitle', { year });
  return (
    <ChartFrame
      id="home-meters"
      lang={lang}
      measure={t('viz.home.metersMeasure')}
      title={title}
      subtitle={t('viz.home.metersSubtitle')}
      meta={meta}
      table={
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="visually-hidden">{title}</caption>
          <thead>
            <tr className="border-b border-ed-ink">
              <th scope="col" className={th}>
                {t('viz.home.colMeasure')}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {year}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {t('viz.home.colPrevious')}
              </th>
              <th scope="col" className={`${th} text-right`}>
                {t('viz.home.colChange')}
              </th>
            </tr>
          </thead>
          <tbody>
            {meters.map(m => {
              const c = m.values[year];
              const ref = previousFigure(m.values, year, { breakYears: m.breakYears, percent: true });
              return (
                <tr key={m.id} className="border-b border-ed-rule">
                  <th scope="row" className="py-1.5 pr-4 font-normal text-ed-ink">
                    {m.label}
                  </th>
                  <td className="py-1.5 pr-4 text-right tabular-nums">{cellHasValue(c) ? pct(c.v) : missingText(c, lang, t)}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums">{ref.kind === 'previous' ? `${pct(ref.v)} (${ref.p})` : '—'}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums">
                    {ref.kind === 'previous' ? t('change.points', { value: signed(ref.change) }) : ref.kind === 'not-comparable' ? t('chart.methodChange') : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      }
    >
      <ul className="m-0 list-none space-y-5 p-0" data-meters>
        {meters.map(m => {
          const c = m.values[year];
          const has = cellHasValue(c);
          const max = meterMax(Object.values(m.values).map(x => (cellHasValue(x) ? x.v : null)));
          const ref = previousFigure(m.values, year, { breakYears: m.breakYears, percent: true });
          const shown = ref.kind === 'previous' ? round1(ref.change) : 0;
          const Icon = ref.kind === 'previous' ? (shown > 0 ? ArrowUpRightIcon : shown < 0 ? ArrowDownRightIcon : MinusIcon) : null;
          return (
            <li key={m.id} className="relative m-0">
              <span className="visually-hidden">
                {has ? t('viz.home.meterAria', { label: m.label, value: pct(c.v), year }) : `${m.label}: ${missingText(c, lang, t)} (${year})`}
                {ref.kind === 'previous' ? `. ${t('viz.home.meterPrev', { change: t('change.points', { value: signed(ref.change) }), year: ref.p, value: pct(ref.v) })}` : ''}
              </span>
              <div className="flex items-baseline justify-between gap-3" aria-hidden="true">
                <span className="min-w-0">
                  <span className="block font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3">{m.measure}</span>
                  <span className="block text-[14px] leading-snug text-ed-ink">{m.short}</span>
                </span>
                <span className={`shrink-0 text-[22px] font-semibold leading-none ${has ? 'text-ed-ink' : 'text-[14px] font-normal text-ed-ink-3'}`}>{has ? pct(c.v) : missingText(c, lang, t)}</span>
              </div>
              <div className="relative mt-2 h-2.5 rounded-full bg-[#e6ecf5]" aria-hidden="true">
                {has ? (
                  <span
                    className="absolute inset-y-0 left-0 block rounded-full motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out"
                    style={{ width: `${meterFill(c.v, max) * 100}%`, background: '#0a44bd' }}
                  />
                ) : (
                  <span className="no-data-swatch absolute inset-0 block rounded-full border border-ed-rule-strong" />
                )}
                {ref.kind === 'previous' && (
                  <span
                    className="absolute -top-1 block h-[18px] w-[2px] -translate-x-1/2 motion-safe:transition-[left] motion-safe:duration-500"
                    style={{ left: `${meterFill(ref.v, max) * 100}%`, background: INK, boxShadow: `0 0 0 1px ${SURFACE}` }}
                  />
                )}
              </div>
              <p className="m-0 mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-ed-ink-2" aria-hidden="true">
                {Icon && <Icon size={13} aria-hidden="true" />}
                {ref.kind === 'previous'
                  ? t('viz.home.meterPrev', { change: t('change.points', { value: signed(ref.change) }), year: ref.p, value: pct(ref.v) })
                  : ref.kind === 'not-comparable'
                    ? t('stat.noComparisonBreak')
                    : t('viz.home.meterNoPrev')}
              </p>
              <p className="m-0 mt-0.5 text-[12px] text-ed-ink-3">
                {t('stat.source')} {m.source}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="m-0 mt-4 text-[12px] leading-relaxed text-ed-ink-3">{t('viz.home.meterLegend')}</p>
    </ChartFrame>
  );
}

/* --------------------------------------------------------------------- view */

function HomeSnapshotView(props: SnapshotProps) {
  const { lang, t } = getI18n(props.lang);
  const { years } = props;
  const [year, setYear] = useState(years.at(-1)!);
  const [share, setShare] = useState(false);
  const prevYear = years[years.indexOf(year) - 1] ?? null;
  return (
    <div className="font-sans-ed" data-home-snapshot>
      <div className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-ed-rule py-3">
        <Segmented name="home-snapshot-year" label={t('common.year')} value={year} onChange={setYear} options={years.map(y => ({ value: y, label: y }))} />
        <p className="m-0 text-[13px] text-ed-ink-3">{t('viz.home.yearScope')}</p>
      </div>
      <div className="grid gap-12 lg:grid-cols-2">
        <div className="grid content-start gap-12">
          <Composition year={year} whole={props.composition[year]!} labels={props.partLabels} meta={props.metas.composition} lang={lang} t={t} />
          <TypeBars year={year} prevYear={prevYear} types={props.types} total={props.indexTotal[year]} breaks={props.stack.breaks} meta={props.metas.types} lang={lang} t={t} />
        </div>
        <Meters year={year} meters={props.meters} meta={props.metas.meters} lang={lang} t={t} />
      </div>
      <div className="mt-12">
        <StackedArea
          years={props.stack.years}
          types={props.stack.types}
          breaks={props.stack.breaks}
          year={year}
          setYear={y => years.includes(y) && setYear(y)}
          share={share}
          setShare={setShare}
          meta={props.stack.meta}
          lang={lang}
          t={t}
          copy={{ subtitle: t('viz.home.stackSubtitle'), keys: t('viz.home.stackKeys'), pick: y => t('viz.home.stackPick', { year: y }) }}
        />
      </div>
    </div>
  );
}

export default function HomeSnapshot(props: SnapshotProps) {
  return (
    <ErrorBoundary lang={props.lang}>
      <HomeSnapshotView {...props} />
    </ErrorBoundary>
  );
}
