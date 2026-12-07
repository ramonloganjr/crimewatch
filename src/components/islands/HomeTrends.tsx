/**
 * National trends on the homepage: one line chart (TrendChart, the same
 * component as the national and region pages) and a choice of published
 * measures. Each measure keeps its own unit and axis (never two scales on
 * one chart), its own changes in method and its own sources. The figures
 * arrive with the page (built from the published data), so the chart is
 * complete HTML before any script runs; switching measures moves the lines
 * from one correct state to the next, and not at all under reduced motion.
 */
import { useState } from 'react';
import type { Unit } from '../../lib/types';
import { getI18n, type Lang } from '../../i18n/client';
import { Segmented, type ChartMeta } from '../charts/Frame';
import TrendChart, { type TrendSeries } from './TrendChart';
import ErrorBoundary from './ErrorBoundary';

export interface TrendView {
  id: string;
  label: string;
  title: string;
  description: string;
  unit: Unit;
  measure: string;
  series: TrendSeries[];
  breaks: { year: number; note: string }[];
  meta: ChartMeta;
}

function HomeTrendsView({ views, lang: langProp }: { views: TrendView[]; lang?: Lang }) {
  const { lang, t } = getI18n(langProp);
  const [id, setId] = useState(views[0]?.id ?? '');
  const view = views.find(v => v.id === id) ?? views[0];
  if (!view) return null;
  return (
    <div className="font-sans-ed" data-home-trends>
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-ed-rule py-3">
        <Segmented name="home-trend" label={t('viz.home.measure')} value={view.id} onChange={setId} options={views.map(v => ({ value: v.id, label: v.label }))} />
      </div>
      <TrendChart
        key="home-trend"
        title={view.title}
        description={view.description}
        series={view.series}
        unit={view.unit}
        breaks={view.breaks}
        measure={view.measure}
        meta={view.meta}
        height={300}
        lang={lang}
      />
    </div>
  );
}

export default function HomeTrends(props: { views: TrendView[]; lang?: Lang }) {
  return (
    <ErrorBoundary lang={props.lang}>
      <HomeTrendsView {...props} />
    </ErrorBoundary>
  );
}
