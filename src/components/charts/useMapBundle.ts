/**
 * Loads the published data bundle and the regional map geometry once, for
 * every island that draws the map (homepage and dashboard), so both always
 * show the same figures. Nothing is requested until the visitor has
 * acknowledged the data disclaimer. A stalled request ends in a clear error
 * after LOAD_TIMEOUT_MS; a failed load is not cached, so "Try again" works.
 */
import { useEffect, useState } from 'react';
import type { Topology } from 'topojson-specification';
import { isBundle, type MapBundle } from '../../lib/map-data';
import { useConsent } from './hooks';

export const BUNDLE_URL = '/data/v1/dashboard.json';
export const TOPOLOGY_URL = '/geo/regions.topo.json';
const LOAD_TIMEOUT_MS = 20_000;

interface Loaded {
  bundle: MapBundle;
  topo: Topology;
}
let pending: Promise<Loaded> | null = null;

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

function load(): Promise<Loaded> {
  if (pending) return pending;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), LOAD_TIMEOUT_MS);
  pending = Promise.all([getJson<unknown>(BUNDLE_URL, ctrl.signal), getJson<Topology>(TOPOLOGY_URL, ctrl.signal)])
    .then(([bundle, topo]) => {
      if (!isBundle(bundle) || !topo?.objects?.['regions']) throw new Error('Unexpected data format');
      return { bundle, topo };
    })
    .catch(err => {
      pending = null;
      throw ctrl.signal.aborted ? new DOMException('timeout', 'TimeoutError') : err;
    })
    .finally(() => clearTimeout(timer));
  return pending;
}

export type LoadError = 'timeout' | 'error';

export function useMapBundle(): { bundle: MapBundle | null; topo: Topology | null; error: LoadError | null; retry: () => void } {
  const consented = useConsent();
  const [state, setState] = useState<{ data: Loaded | null; error: LoadError | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!consented) return;
    let live = true;
    setState(s => ({ data: s.data, error: null }));
    load().then(
      data => live && setState({ data, error: null }),
      err => {
        if (!live) return;
        console.error('Map data failed to load', err);
        setState({ data: null, error: err instanceof DOMException && err.name === 'TimeoutError' ? 'timeout' : 'error' });
      }
    );
    return () => {
      live = false;
    };
  }, [consented, attempt]);

  return { bundle: state.data?.bundle ?? null, topo: state.data?.topo ?? null, error: state.error, retry: () => setAttempt(a => a + 1) };
}
