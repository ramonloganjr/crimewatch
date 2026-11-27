/**
 * Shared chart behaviour: measuring, motion and progressive rendering.
 *
 * Motion is only ever a transition between two correct states (or a mark
 * growing from its zero baseline when a chart first appears). It never runs
 * when the reader asks for reduced motion, and the final frame is always
 * the exact value.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>(ref: RefObject<T | null>, initial = 640, min = 260): number {
  const [width, setWidth] = useState(initial);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (w: number) => setWidth(Math.max(min, Math.round(w)));
    measure(el.getBoundingClientRect().width || initial);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => measure(entries[0]!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return width;
}

const prefersReduced = () =>
  typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The reader's reduced-motion preference (true on the server: no motion in static HTML). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReduced);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

/** Whether the element is (or has been) near the viewport. */
export function useInView<T extends Element>(ref: RefObject<T | null>, rootMargin = '200px'): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return seen;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Animate between keyed numeric targets: `{ id: [x, y, w, h] }`. Returns the
 * current frame; the last frame is always exactly the targets.
 *
 * - A key added after the first render starts from `enter(id, target)`
 *   (for example its zero baseline); removed keys disappear at once.
 * - `animateOnMount` also grows the first render from `enter`. Use it only
 *   for charts drawn in the browser (never server-rendered ones, which are
 *   already on screen when they hydrate).
 * - Under reduced motion every change is instant.
 */
export function useTween(
  targets: Record<string, number[]>,
  opts: { duration?: number; enter?: (id: string, target: number[]) => number[]; animateOnMount?: boolean } = {}
): Record<string, number[]> {
  const reduced = useReducedMotion();
  const { duration = 420, enter, animateOnMount = false } = opts;
  const startFrame = () => (animateOnMount && enter && !prefersReduced() ? Object.fromEntries(Object.entries(targets).map(([id, t]) => [id, enter(id, t)])) : targets);
  const [frame, setFrame] = useState<Record<string, number[]>>(startFrame);
  const current = useRef<Record<string, number[]>>(frame);
  const key = JSON.stringify(targets);

  useEffect(() => {
    if (reduced || typeof requestAnimationFrame === 'undefined') {
      current.current = targets;
      setFrame(targets);
      return;
    }
    const from: Record<string, number[]> = {};
    for (const [id, t] of Object.entries(targets)) {
      const prev = current.current[id];
      from[id] = prev && prev.length === t.length ? prev : enter ? enter(id, t) : t;
    }
    const moving = Object.entries(targets).some(([id, t]) => t.some((v, i) => Math.abs(v - from[id]![i]!) > 0.01));
    if (!moving) {
      current.current = targets;
      setFrame(targets);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const e = easeOutCubic(k);
      const next: Record<string, number[]> = {};
      for (const [id, t] of Object.entries(targets)) {
        const f = from[id]!;
        next[id] = k >= 1 ? t : t.map((v, i) => f[i]! + (v - f[i]!) * e);
      }
      current.current = next;
      setFrame(next);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);

  // Keys present in the target but not yet in the frame (first render).
  const out: Record<string, number[]> = {};
  for (const [id, t] of Object.entries(targets)) out[id] = frame[id] && frame[id]!.length === t.length ? frame[id]! : t;
  return out;
}

const consentGiven = () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-gate') === 'granted';

/**
 * Whether the visitor has acknowledged the data disclaimer on this page
 * (DisclaimerGate.astro sets <html data-gate="granted">). Islands that load
 * data wait for it, so nothing is fetched before consent.
 */
export function useConsent(): boolean {
  const [ok, setOk] = useState(consentGiven);
  useEffect(() => {
    setOk(consentGiven());
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(() => setOk(consentGiven()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-gate'] });
    return () => mo.disconnect();
  }, []);
  return ok;
}
