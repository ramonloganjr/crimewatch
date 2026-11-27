/**
 * Search every region, province, city and municipality. The index
 * (/data/v1/places-index.json, ~1,700 entries) loads on first use.
 * Implements the ARIA 1.2 combobox pattern with a listbox popup.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { placeTypeLabel } from '../../lib/format';
import { getI18n, type Lang } from '../../i18n/client';
import ErrorBoundary from './ErrorBoundary';

interface Entry {
  s: string;
  n: string;
  t: string;
  r: string;
  pa?: string;
  pop: number | null;
}

interface Props {
  regions: { psgc: string; name: string; slug: string }[];
  /** Read ?q= from the address bar and show results immediately. */
  fromUrl?: boolean;
  big?: boolean;
  onDark?: boolean;
  label?: string;
  lang?: Lang;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^city of /, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function PlaceSearchView({ regions, fromUrl = false, big = false, onDark = false, label: labelProp, lang: langProp }: Props) {
  const { lang, t, path } = getI18n(langProp);
  const label = labelProp ?? t('search.label');
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const uid = useId();
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);

  const loading = useRef(false);
  const load = () => {
    if (entries || loading.current) return;
    loading.current = true;
    setFailed(false);
    fetch('/data/v1/places-index.json')
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: unknown) => {
        if (!Array.isArray(data)) throw new Error('Unexpected data format');
        setEntries(data as Entry[]);
      })
      .catch(err => {
        // Regions still match (they are passed in); places need the index.
        // Say search is down rather than showing a misleading "no match".
        console.error('Place search index failed to load', err);
        setFailed(true);
      })
      .finally(() => {
        loading.current = false;
      });
  };

  useEffect(() => {
    // Text typed before the component hydrated (slow connections) is in the
    // DOM but not in state; pick it up so the reader does not have to retype.
    const typed = inputRef.current?.value ?? '';
    const initial = fromUrl ? new URLSearchParams(window.location.search).get('q') : null;
    const start = typed.trim() ? typed : initial;
    if (start) {
      setQ(start);
      setOpen(!!initial || document.activeElement === inputRef.current);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const regionName = useMemo(() => new Map(regions.map(r => [r.psgc, r.name])), [regions]);

  const results = useMemo(() => {
    const needle = fold(q);
    if (!needle) return [];
    const regionHits = regions
      .filter(r => fold(r.name).includes(needle))
      .map(r => ({ href: path(`/regions/${r.slug}/`), name: r.name, meta: placeTypeLabel('region', lang), score: fold(r.name).startsWith(needle) ? 0 : 1 }));
    const placeHits = (entries ?? [])
      .filter(e => fold(e.n).includes(needle))
      .map(e => {
        const name = fold(e.n);
        const score = (name === needle ? 0 : name.startsWith(needle) ? 1 : 2) + (e.t === 'province' || e.t === 'huc' ? 0 : 0.5);
        return {
          href: path(`/places/${e.s}/`),
          name: e.n,
          meta: [placeTypeLabel(e.t, lang), e.pa, regionName.get(e.r)].filter(Boolean).join(' · '),
          score,
        };
      });
    return [...regionHits, ...placeHits].sort((a, b) => a.score - b.score || a.name.localeCompare(b.name)).slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, entries, regions, regionName, lang]);

  const go = (href: string) => {
    window.location.href = href;
  };

  return (
    <div className="relative font-sans-ed">
      {/* action/name let the form work before it hydrates or without JavaScript: /places/?q= reads the query. */}
      <form
        role="search"
        action={path('/places/')}
        method="get"
        onSubmit={e => {
          e.preventDefault();
          const pick = results[active >= 0 ? active : 0];
          if (pick) go(pick.href);
        }}
        className={`flex items-stretch border-[1.5px] bg-white max-md:flex-col ${onDark ? 'border-white' : 'border-ed-navy'}`}
      >
        <label htmlFor={`${uid}-input`} className="visually-hidden">
          {label}
        </label>
        <input
          ref={inputRef}
          id={`${uid}-input`}
          name="q"
          type="text"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${uid}-opt-${active}` : undefined}
          autoComplete="off"
          value={q}
          placeholder={t('search.tryPlaceholder')}
          onFocus={() => {
            load();
            setOpen(true);
          }}
          onChange={e => {
            setQ(e.target.value);
            setActive(-1);
            setOpen(true);
            load();
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive(a => Math.min(results.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive(a => Math.max(-1, a - 1));
            } else if (e.key === 'Escape') {
              setOpen(false);
              setActive(-1);
            }
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          className={`min-w-0 flex-1 border-0 bg-transparent font-serif-ed text-ed-ink outline-none placeholder:italic placeholder:text-ed-ink-4 focus-visible:outline-none ${
            big ? 'px-6 py-[20px] text-[26px] max-md:px-3.5 max-md:py-3 max-md:text-lg' : 'px-4 py-3 text-lg max-md:text-base'
          }`}
        />
        <button
          type="submit"
          className={`flex cursor-pointer items-center justify-center gap-2.5 border-0 px-8 text-sm font-medium tracking-[0.04em] text-white max-md:px-5 max-md:py-3 ${
            onDark ? 'bg-ed-navy-ink hover:bg-black' : 'bg-ed-navy hover:bg-ed-navy-ink'
          }`}
        >
          <SearchIcon size={16} aria-hidden="true" />
          <span>{t('search.button')}</span>
        </button>
      </form>
      <ul
        id={listId}
        role="listbox"
        aria-label={t('search.matching')}
        hidden={!(open && q.trim().length > 0)}
        className="absolute left-0 right-0 top-full z-40 m-0 max-h-[60vh] list-none overflow-y-auto border border-t-2 border-ed-navy bg-white p-0 py-1 shadow-[0_12px_32px_rgba(8,40,110,0.14)]"
      >
        {failed && results.length === 0 ? (
          <li className="px-5 py-3 text-[14px] text-ed-ink-2" role="option" aria-selected="false" aria-disabled="true">
            {t('search.unavailable')}
          </li>
        ) : entries === null && !failed && q.trim() && results.length === 0 ? (
          <li className="px-5 py-3 text-[14px] text-ed-ink-3" role="option" aria-selected="false" aria-disabled="true">
            {t('search.loading')}
          </li>
        ) : results.length === 0 ? (
          <li className="px-5 py-3 text-[14px] text-ed-ink-3" role="option" aria-selected="false" aria-disabled="true">
            {t('search.noMatch', { q })}
          </li>
        ) : (
          results.map((r, i) => (
            <li
              key={r.href}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={e => {
                e.preventDefault();
                go(r.href);
              }}
              className={`cursor-pointer px-5 py-2.5 ${i === active ? 'bg-ed-navy-tint' : 'hover:bg-ed-navy-tint'}`}
            >
              <span className="block font-serif-ed text-[16px] font-semibold text-ed-navy-ink">{r.name}</span>
              <span className="block text-[12px] text-ed-ink-3">{r.meta}</span>
            </li>
          ))
        )}
      </ul>
      {failed && (
        <p role="alert" className={`m-0 mt-2 text-[14px] ${onDark ? 'text-white' : 'text-ed-ink-2'}`}>
          {t('search.unavailable')}{' '}
          <a href={path('/places/#browse')} className={onDark ? 'text-white underline' : 'text-ed-navy underline'}>
            {t('search.browse')}
          </a>
        </p>
      )}
    </div>
  );
}

export default function PlaceSearch(props: Props) {
  return (
    <ErrorBoundary lang={props.lang}>
      <PlaceSearchView {...props} />
    </ErrorBoundary>
  );
}
