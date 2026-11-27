/**
 * The parts every chart is built from: a figure with its title and what it
 * measures, optional view controls and legend, the plot, a table twin, and
 * an "about this chart" block that names the source, period, unit,
 * coverage, update dates and method. Nothing here is decorative: every
 * chart says what it counts and where the numbers come from.
 */
import { useId, type ReactNode } from 'react';
import { getI18n, type Lang } from '../../i18n/client';

export interface ChartSource {
  label: string;
  href: string;
  /** e.g. "Philippine Statistical Yearbook Table 17.2". */
  table?: string;
}

export interface ChartMeta {
  sources: ChartSource[];
  period: string;
  unit: string;
  coverage?: string;
  /** Date the source last updated the table, already formatted. */
  updated?: string;
  /** Date CrimeWatch retrieved it, already formatted. */
  retrieved?: string;
  method?: string[];
  notes?: string[];
}

export function ChartFrame({
  title,
  subtitle,
  measure,
  controls,
  legend,
  children,
  table,
  tableTitle,
  meta,
  lang: langProp,
  id,
  className = '',
}: {
  title: string;
  subtitle?: string;
  /** What is counted: "Recorded incidents", "Rate per 100,000 people", "Survey estimate"… */
  measure?: string;
  controls?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
  table?: ReactNode;
  tableTitle?: string;
  meta?: ChartMeta;
  lang?: Lang;
  id?: string;
  className?: string;
}) {
  const { t } = getI18n(langProp);
  const uid = useId();
  const titleId = id ?? `${uid}-t`;
  return (
    <figure className={`m-0 font-sans-ed ${className}`} aria-labelledby={titleId} data-chart={id}>
      <figcaption className="mb-3">
        {measure && <span className="mb-1 block font-mono-ed text-[10px] font-medium uppercase tracking-[0.14em] text-ed-navy">{measure}</span>}
        <span id={titleId} className="block font-serif-ed text-[18px] font-semibold leading-snug text-ed-ink">
          {title}
        </span>
        {subtitle && <span className="mt-1 block max-w-measure text-[13px] leading-relaxed text-ed-ink-3">{subtitle}</span>}
      </figcaption>
      {controls && <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">{controls}</div>}
      {legend}
      {children}
      {table && (
        <details className="mt-3 text-[13px]">
          <summary className="cursor-pointer text-ed-navy underline underline-offset-2">{t('chart.showTable')}</summary>
          <div className="relative mt-2 overflow-x-auto" role="region" aria-label={t('chart.tableRegion', { title: tableTitle ?? title })} tabIndex={0}>
            {table}
          </div>
        </details>
      )}
      {meta && <MetaBlock meta={meta} lang={langProp} />}
    </figure>
  );
}

/** Source, period, unit, coverage, dates and method, in one compact block. */
export function MetaBlock({ meta, lang: langProp }: { meta: ChartMeta; lang?: Lang }) {
  const { t } = getI18n(langProp);
  const row = (label: string, value: ReactNode) => (
    <div className="flex gap-2 max-md:flex-col max-md:gap-0">
      <dt className="w-28 shrink-0 font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-3 max-md:w-auto">{label}</dt>
      <dd className="m-0 text-ed-ink-2">{value}</dd>
    </div>
  );
  return (
    <details className="mt-3 border-t border-ed-rule pt-2 text-[12px] leading-relaxed">
      <summary className="cursor-pointer font-mono-ed text-[10px] uppercase tracking-[0.12em] text-ed-ink-2 hover:text-ed-navy">{t('viz.about')}</summary>
      <dl className="m-0 mt-2 space-y-1">
        {row(
          t('common.source'),
          meta.sources.map((s, i) => (
            <span key={s.href + i} className="block">
              <span lang="en">{s.label}</span>
              {s.table ? <span lang="en">, {s.table}</span> : null}.{' '}
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-ed-ink-2 underline hover:text-ed-navy">
                {t('common.originalTable')}
                <span className="visually-hidden"> {t('common.newTab')}</span>
              </a>
            </span>
          ))
        )}
        {row(t('viz.meta.period'), meta.period)}
        {row(t('viz.meta.unit'), meta.unit)}
        {meta.coverage && row(t('viz.meta.coverage'), meta.coverage)}
        {(meta.updated || meta.retrieved) &&
          row(
            t('viz.meta.updated'),
            [meta.updated && t('viz.meta.updatedBySource', { date: meta.updated }), meta.retrieved && t('viz.meta.retrieved', { date: meta.retrieved })].filter(Boolean).join(' · ')
          )}
        {meta.method?.length ? row(t('viz.meta.method'), meta.method.map((m, i) => <span key={i} className="block">{m}</span>)) : null}
        {meta.notes?.length ? row(t('viz.meta.limits'), meta.notes.map((m, i) => <span key={i} className="block">{m}</span>)) : null}
      </dl>
    </details>
  );
}

/** A segmented control for chart views ("Heatmap | Ridgeline | Lines"). Native radios, so it works by keyboard. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  name,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <fieldset className="m-0 inline-flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
      <legend className="float-left mr-2 p-0 font-mono-ed text-[10px] font-medium uppercase tracking-[0.12em] text-ed-ink-2">{label}</legend>
      <span className="inline-flex flex-wrap border border-ed-rule-strong">
        {options.map(o => (
          <label
            key={o.value}
            className={`relative inline-flex min-h-[36px] cursor-pointer items-center px-3 text-[13px] transition-colors duration-150 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ed-navy ${
              value === o.value ? 'bg-ed-navy font-medium text-white' : 'bg-white text-ed-ink hover:bg-ed-navy-tint'
            }`}
          >
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="visually-hidden" />
            {o.label}
          </label>
        ))}
      </span>
    </fieldset>
  );
}

/** Legend entries. `shape` mirrors the mark: a line for lines, a square for areas and cells. */
export function Legend({ items, label }: { items: { id: string; label: string; color: string; shape?: 'line' | 'square' | 'dot' | 'hatch' }[]; label: string }) {
  return (
    <ul className="m-0 mb-3 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-[12px] text-ed-ink-2" aria-label={label}>
      {items.map(i => (
        <li key={i.id} className="inline-flex items-center gap-1.5">
          {i.shape === 'hatch' ? (
            <span className="no-data-swatch inline-block h-3 w-4 border border-ed-rule-strong" aria-hidden="true" />
          ) : (
            <svg width="16" height="10" aria-hidden="true">
              {i.shape === 'line' ? (
                <line x1="0" y1="5" x2="16" y2="5" stroke={i.color} strokeWidth="2.5" />
              ) : i.shape === 'dot' ? (
                <circle cx="8" cy="5" r="4" fill={i.color} />
              ) : (
                <rect x="2" y="0" width="12" height="10" rx="2" fill={i.color} />
              )}
            </svg>
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Floating readout for the hovered or focused mark. It only repeats what
 * the table view shows; values lead, labels follow.
 */
export function Tooltip({ x, y, width, children, align = 'auto' }: { x: number; y: number; width: number; children: ReactNode; align?: 'auto' | 'left' | 'right' }) {
  const W = 220;
  const right = align === 'right' || (align === 'auto' && x + W + 16 > width);
  const left = right ? Math.max(0, x - W - 12) : Math.min(Math.max(0, width - W), x + 12);
  return (
    <div
      className="pointer-events-none absolute z-20 w-[220px] border border-ed-rule-strong bg-white px-3 py-2 text-[12px] leading-snug text-ed-ink shadow-[0_8px_24px_rgba(8,40,110,0.14)] motion-safe:transition-[left,top] motion-safe:duration-100"
      style={{ left, top: Math.max(0, y) }}
      role="presentation"
    >
      {children}
    </div>
  );
}

/** One readout line: a short key stroke, the value (strong) and its label. */
export function TipRow({ color, value, label, muted }: { color?: string; value: string; label: string; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-ed-ink-2">
        {color && <span className="inline-block h-[3px] w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />}
        <span>{label}</span>
      </span>
      <span className={`shrink-0 tabular-nums ${muted ? 'text-ed-ink-3' : 'font-semibold'}`}>{value}</span>
    </div>
  );
}
