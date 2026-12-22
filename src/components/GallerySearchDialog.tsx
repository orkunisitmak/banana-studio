import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Folder, Image, Film, UserRound, Cpu, Heart, Clock, SlidersHorizontal, ChevronDown, ArrowLeft, CornerDownLeft, Loader2, Check, AlertTriangle } from 'lucide-react';
import type { Folder as GalleryFolder, GeneratedMedia } from '../types';
import { getGallerySearchPeople } from '../services/gallerySearchService';
import { buildGallerySearchIndex, EMPTY_SEARCH_FILTERS, getSearchFacets, normalizeSearch, searchGallery, searchMatchScore, type GallerySearchEntry, type SearchFilters, type SearchPeople } from './gallerySearch';

type Picker = 'type' | 'person' | 'model' | 'folder' | 'days' | 'status';
type Option = { value: string; label: string };
interface Props {
  images: GeneratedMedia[];
  folders: GalleryFolder[];
  ownerId?: string | null;
  isLoading?: boolean;
  loadError?: string | null;
  onClose: () => void;
  onSelect: (entry: GallerySearchEntry) => void;
}
const PAGE_SIZE = 60;
const TYPE_OPTIONS: Option[] = [{ value: 'all', label: 'Everything' }, { value: 'folder', label: 'Folders' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' }];
const DATE_OPTIONS: Option[] = [{ value: '0', label: 'Any date' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }];
const STATUS_OPTIONS: Option[] = [{ value: 'all', label: 'Any status' }, { value: 'completed', label: 'Completed' }, { value: 'running', label: 'Generating' }, { value: 'failed', label: 'Failed' }];
const PICKER_LABELS: Record<Picker, string> = { type: 'Type', person: 'Person', model: 'Model', folder: 'Folder', days: 'Date', status: 'Status' };

const SearchPreview: React.FC<{ entry: GallerySearchEntry }> = ({ entry }) => {
  const [attempt, setAttempt] = useState(0);
  const poster = entry.media?.thumbnailUrl;
  const image = entry.type === 'image' ? entry.media?.url : undefined;
  const source = attempt === 0 ? poster || image : attempt === 1 && poster && image !== poster ? image : undefined;
  useEffect(() => setAttempt(0), [poster, image]);
  const Icon = entry.type === 'folder' ? Folder : entry.type === 'video' ? Film : Image;
  return <span aria-hidden="true" className={`gs-preview relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 text-royal-300 sm:size-16 ${entry.type === 'folder' ? 'gs-folder bg-gradient-to-br from-royal-400/30 to-royal-800/30' : 'bg-royal-950/70'}`}>
    <Icon size={22} />
    {source && <img className="absolute inset-0 size-full object-cover" src={source} alt="" loading="lazy" decoding="async" onError={() => setAttempt(value => value + 1)} />}
  </span>;
};

export const GallerySearchDialog: React.FC<Props> = ({ images, folders, ownerId, isLoading, loadError, onClose, onSelect }) => {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>({ ...EMPTY_SEARCH_FILTERS });
  const [picker, setPicker] = useState<Picker | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [people, setPeople] = useState<SearchPeople>({});
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const resultsList = useRef<HTMLDivElement>(null);
  const revealSelection = useRef(false);
  const index = useMemo(() => buildGallerySearchIndex(folders, images, people), [folders, images, people]);
  const facets = useMemo(() => getSearchFacets(index), [index]);
  const personFilterUnavailable = !!filters.person && (peopleLoading || !!peopleError);
  const results = useMemo(() => personFilterUnavailable ? [] : searchGallery(index, query, filters), [index, query, filters, personFilterUnavailable]);
  const choices: Record<Picker, Option[]> = useMemo(() => ({
    type: TYPE_OPTIONS, days: DATE_OPTIONS, status: STATUS_OPTIONS,
    person: [{ value: '', label: 'Anyone' }, ...facets.people, { value: '__unnamed__', label: 'No named person' }],
    model: [{ value: '', label: 'All models' }, ...facets.models],
    folder: [{ value: '', label: 'All folders' }, { value: '__root__', label: 'Unfiled media' }, ...facets.folders],
  }), [facets]);
  const options = useMemo(() => picker ? choices[picker].filter(option => searchMatchScore(normalizeSearch(option.label), pickerQuery) >= 0) : [], [picker, choices, pickerQuery]);
  const count = picker ? options.length : results.length;
  // New pages and person labels can insert rows ahead of the highlighted choice.
  const activeIndex = activeKey === null ? 0 : Math.max(0, picker
    ? options.findIndex(option => option.value === activeKey)
    : results.findIndex(entry => entry.key === activeKey));
  const visibleCount = Math.max(limit, activeIndex + 1);
  const activate = useCallback((index: number, reveal = true) => {
    revealSelection.current = reveal;
    setActiveKey(picker ? options[index]?.value ?? null : results[index]?.key ?? null);
    if (index >= limit) setLimit(index + PAGE_SIZE);
  }, [picker, options, results, limit]);
  const searching = !!isLoading || (peopleLoading && (picker === 'person' || (!picker && !!(query.trim() || filters.person))));
  const hasFilters = Object.keys(EMPTY_SEARCH_FILTERS).some(key => filters[key as keyof SearchFilters] !== EMPTY_SEARCH_FILTERS[key as keyof SearchFilters]);

  useEffect(() => {
    const controller = new AbortController();
    setPeople({}); setPeopleLoading(true); setPeopleError(null);
    getGallerySearchPeople(ownerId, controller.signal).then(names => {
      if (!controller.signal.aborted) setPeople(names);
    }).catch(error => {
      if (!controller.signal.aborted) setPeopleError(error.message || 'Person filters could not be loaded.');
    }).finally(() => { if (!controller.signal.aborted) setPeopleLoading(false); });
    return () => controller.abort();
  }, [ownerId, retry]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const siblings = Array.from(document.body.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== root.current);
    const inert = siblings.map(node => node.inert);
    siblings.forEach(node => { node.inert = true; });
    document.body.style.overflow = 'hidden';
    input.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      siblings.forEach((node, i) => { node.inert = inert[i]; });
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    const resize = () => {
      root.current?.style.setProperty('--gs-height', `${viewport?.height || window.innerHeight}px`);
      root.current?.style.setProperty('--gs-top', `${viewport?.offsetTop || 0}px`);
    };
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
    };
  }, []);

  const resetPosition = useCallback(() => {
    revealSelection.current = false;
    setActiveKey(null); setLimit(PAGE_SIZE);
    if (resultsList.current) resultsList.current.scrollTop = 0;
  }, []);
  useEffect(() => {
    // Filters and notices also scroll on short screens. Don't move them on pointer hover.
    if (revealSelection.current) {
      resultsList.current?.querySelector(`[data-search-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, activeKey]);

  const openPicker = useCallback((next: Picker | null) => {
    resetPosition();
    setPicker(current => current === next ? null : next);
    setPickerQuery('');
    input.current?.focus();
  }, [resetPosition]);
  const leavePicker = useCallback(() => openPicker(null), [openPicker]);
  const choose = useCallback((position: number) => {
    if (!picker) {
      if (results[position]) onSelect(results[position]);
      return;
    }
    const option = options[position];
    if (!option) return;
    setFilters(previous => {
      // Unfiled media and folders-only are mutually exclusive, in either order.
      if (picker === 'type' && option.value === 'folder') {
        return { ...EMPTY_SEARCH_FILTERS, type: 'folder', folder: previous.folder === '__root__' ? '' : previous.folder };
      }
      const next = { ...previous, [picker]: picker === 'days' ? Number(option.value) : option.value };
      const mediaOnly = picker === 'folder' ? option.value === '__root__' : option.value !== String(EMPTY_SEARCH_FILTERS[picker]);
      if (next.type === 'folder' && mediaOnly) next.type = 'all';
      return next;
    });
    leavePicker();
  }, [picker, results, options, onSelect, leavePicker]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) {
        event.preventDefault(); event.stopPropagation();
        if (picker && event.key === 'Escape') leavePicker(); else onClose();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = (Array.from(root.current?.querySelectorAll('button:not(:disabled), input, [tabindex="0"]') || []) as HTMLElement[]).filter(node => node.getClientRects().length);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !root.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        return;
      }
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (event.target !== input.current) return;
      if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        if (event.key === 'Enter') choose(activeIndex);
        else activate(Math.max(0, Math.min(count - 1, activeIndex + (event.key === 'ArrowDown' ? 1 : -1))));
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => document.removeEventListener('keydown', keydown, true);
  }, [picker, leavePicker, onClose, choose, activate, activeIndex, count]);

  const searchText = picker ? pickerQuery : query;
  const changeSearch = (value: string) => {
    resetPosition();
    if (picker) setPickerQuery(value); else setQuery(value);
  };
  const chip = (key: Picker, Icon: typeof Search) => {
    const value = String(filters[key]);
    const selected = value !== String(EMPTY_SEARCH_FILTERS[key]);
    const label = (selected && choices[key].find(option => option.value === value)?.label) || PICKER_LABELS[key];
    const unavailable = key === 'person' && (peopleLoading || !!peopleError);
    return <button type="button" disabled={unavailable} className={filterStyle(selected || picker === key)}
      aria-label={`Filter by ${PICKER_LABELS[key].toLowerCase()}: ${label}`} aria-expanded={picker === key}
      aria-controls="gallery-search-results" aria-haspopup="listbox" onClick={() => openPicker(key)}
      title={unavailable ? peopleError || 'Loading person filters…' : label}>
      <Icon aria-hidden="true" size={15} /><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span><ChevronDown aria-hidden="true" size={13} />
    </button>;
  };
  const optionProps = (i: number) => ({
    id: `gallery-search-option-${i}`,
    role: 'option',
    'aria-selected': i === activeIndex,
    'aria-posinset': i + 1,
    'aria-setsize': count,
    'data-search-index': i,
    className: `gs-option pr-choice flex cursor-pointer items-center gap-3 rounded-2xl border p-2.5 sm:gap-4 sm:p-3 ${picker ? 'gs-filter-option min-h-12 justify-between text-sm' : ''} ${i === activeIndex ? 'gs-active border-royal-300/40 bg-gradient-to-r from-royal-500/30 to-royal-600/15' : 'border-transparent hover:bg-white/5'}`,
    onMouseMove: () => { if (i !== activeIndex) activate(i, false); },
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => choose(i),
  });

  return createPortal(
    <div ref={root} className="gs-overlay fixed inset-x-0 top-[var(--gs-top,0px)] z-[180] flex h-[var(--gs-height,100dvh)] items-start justify-center bg-[#020716]/70 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))] text-[var(--pr-text)] backdrop-blur-sm sm:px-5 sm:pb-5 sm:pt-[clamp(1rem,8dvh,5rem)]"
      role="dialog" aria-modal="true" aria-labelledby="gallery-search-title"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="gs-dialog pr-popover flex max-h-[min(47rem,100%)] w-full max-w-[52rem] flex-col overflow-hidden text-sm">
        <h2 id="gallery-search-title" className="sr-only">Search gallery</h2>
        <div className="gs-input-row flex shrink-0 items-center gap-2 p-2.5 sm:gap-3 sm:p-4">
          <div className="pr-field flex min-w-0 flex-1 items-center gap-2 rounded-full px-1.5 focus-within:ring-2 focus-within:ring-[var(--pr-focus)] sm:gap-3">
            {picker ? (
              <button type="button" className="gs-icon-button pr-icon grid size-10 shrink-0 place-items-center" aria-label="Back to search results" onClick={leavePicker}><ArrowLeft size={18} /></button>
            ) : <Search aria-hidden="true" className="gs-search-icon ml-2 shrink-0 text-royal-300" size={20} />}
            <input ref={input} role="combobox" aria-label={picker ? `Find ${PICKER_LABELS[picker].toLowerCase()}` : 'Search all folders and generations'}
              aria-expanded="true" aria-controls="gallery-search-results" aria-autocomplete="list" aria-activedescendant={count ? `gallery-search-option-${activeIndex}` : undefined}
              className="h-12 min-w-0 flex-1 border-0 bg-transparent text-base text-white caret-royal-300 outline-none placeholder:text-[var(--pr-muted)] sm:h-14 sm:text-lg"
              autoComplete="off" spellCheck={false} enterKeyHint="go" value={searchText} onChange={event => changeSearch(event.target.value)}
              placeholder={picker ? `Find ${PICKER_LABELS[picker].toLowerCase()}…` : 'Search folders, prompts, people…'} />
            {searchText && <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full text-royal-200 hover:bg-white/10" aria-label={picker ? 'Clear filter search' : 'Clear search'}
              onClick={() => { changeSearch(''); input.current?.focus(); }}><X size={16} /></button>}
          </div>
          <button type="button" className="gs-icon-button pr-icon grid size-11 shrink-0 place-items-center" aria-label="Close search" title="Close search (Esc)" onClick={onClose}><X size={19} /></button>
        </div>

        <div ref={resultsList} className="min-h-0 overflow-y-auto overscroll-contain scroll-py-2 px-2 pb-2 sm:px-3 sm:pb-3">
          <div className={`gs-filters flex-wrap items-center gap-1.5 px-0.5 pb-3 sm:flex sm:px-1 ${picker ? 'hidden' : 'flex'}`} role="group" aria-label="Search filters">
            {chip('type', SlidersHorizontal)}{chip('person', UserRound)}{chip('model', Cpu)}{chip('folder', Folder)}
            <button type="button" className={filterStyle(filters.favorites)} aria-pressed={filters.favorites} onClick={() => {
              setFilters(previous => ({ ...previous, favorites: !previous.favorites, type: previous.type === 'folder' ? 'all' : previous.type }));
              leavePicker();
            }}><Heart aria-hidden="true" size={15} fill={filters.favorites ? 'currentColor' : 'none'} />Favorites</button>
            {chip('days', Clock)}{chip('status', SlidersHorizontal)}
            {hasFilters && <button type="button" className="gs-clear min-h-10 rounded-full px-2 text-xs font-medium text-royal-200 hover:bg-white/5" onClick={() => { setFilters({ ...EMPTY_SEARCH_FILTERS }); leavePicker(); }}>Clear filters</button>}
          </div>
          {loadError && <div className={noticeStyle} role="status"><AlertTriangle aria-hidden="true" size={16} className="shrink-0" /><span>{loadError}</span></div>}
          {peopleError && <div className={noticeStyle} role="status">
            <AlertTriangle aria-hidden="true" size={16} className="shrink-0" />
            <span className="min-w-0 flex-1">{peopleError} {!loadError && 'Other search results are still available.'}</span>
            <button type="button" className="pr-secondary min-h-10 shrink-0 px-3" onClick={() => { setRetry(value => value + 1); input.current?.focus(); }}>Retry</button>
          </div>}
          <div className="gs-section-label pr-label flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pr-line)] px-2 py-3 sm:px-3">
            <span>{picker ? `${PICKER_LABELS[picker]}${picker === 'folder' ? ' · includes subfolders' : picker === 'person' ? ' · saved reference labels' : ''}` : query || hasFilters ? 'Results across your gallery' : 'Folders & recent generations'}</span>
            {(isLoading || peopleLoading) && <span role="status" className="gs-loading flex items-center gap-1.5 text-royal-200"><Loader2 aria-hidden="true" className="motion-safe:animate-spin" size={14} />{isLoading ? 'Loading gallery…' : 'Loading people…'}</span>}
          </div>
          <div id="gallery-search-results" className="gs-results space-y-1 [overflow-wrap:anywhere]" role="listbox" aria-label={picker ? `${PICKER_LABELS[picker]} options` : 'Search results'} aria-busy={searching}>
            {picker ? options.slice(0, visibleCount).map((option, i) => (
              <div key={option.value} {...optionProps(i)}>
                <span className="min-w-0">{option.label}</span>
                {String(filters[picker]) === option.value && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-royal-600 text-white"><Check aria-hidden="true" size={16} /><span className="sr-only">Applied</span></span>}
              </div>
            )) : results.slice(0, visibleCount).map((entry, i) => (
              <div key={entry.key} {...optionProps(i)}>
                <SearchPreview entry={entry} />
                <div className="gs-result-copy min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <div className={`gs-result-title min-w-0 flex-1 text-sm font-medium leading-5 text-white sm:text-base ${entry.type !== 'folder' ? 'line-clamp-3 sm:line-clamp-2' : ''}`} title={entry.title}>{entry.title}</div>
                    {entry.favorite && <span className="shrink-0 text-royal-200"><Heart aria-hidden="true" size={15} fill="currentColor" className="gs-favorite mt-1" /><span className="sr-only">Favorite</span></span>}
                  </div>
                  <div className="gs-result-path mt-1 text-xs leading-5 text-[var(--pr-muted)]">{entry.type === 'folder' ? 'Folder · ' : ''}{entry.path}</div>
                  {entry.type !== 'folder' && <div className="gs-meta mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--pr-muted)]">
                    <span className="pr-chip">{entry.type === 'video' ? 'Video' : 'Image'}</span>
                    {entry.status !== 'completed' && <span className={entry.status === 'failed' ? 'gs-failed text-red-300' : 'text-royal-200'}>{entry.status === 'running' ? 'Generating' : 'Failed'}</span>}
                    {entry.modelLabel && <span className="text-royal-200">{entry.modelLabel}</span>}
                    {entry.createdAt > 0 && <span>{resultDate.format(entry.createdAt)}</span>}
                    {entry.people.length > 0 && <span className="inline-flex min-w-0 items-center gap-1"><UserRound aria-hidden="true" size={13} className="shrink-0" />{entry.people.join(', ')}</span>}
                  </div>}
                </div>
                <CornerDownLeft aria-hidden="true" size={16} className={`gs-enter mr-1 hidden shrink-0 text-royal-200 sm:block ${i === activeIndex ? '' : 'invisible'}`} />
              </div>
            ))}
          </div>
          {!count && <div role="status" className="gs-empty pr-empty flex min-h-44 flex-col items-center justify-center gap-2 px-4 py-6 text-center text-[var(--pr-muted)]">
            {searching ? <Loader2 aria-hidden="true" size={26} className="text-royal-300 motion-safe:animate-spin" /> : <Search aria-hidden="true" size={26} className="text-royal-300" />}
            <strong className="pr-title text-lg text-white">{personFilterUnavailable && peopleError ? 'Person filter unavailable' : searching ? 'Still loading…' : !picker && loadError ? 'Gallery unavailable' : 'No matches found'}</strong>
            {!searching && <span>{personFilterUnavailable && peopleError ? 'Retry loading people or clear this filter.' : picker ? 'Try another name.' : !loadError && 'Try fewer words or clear a filter.'}</span>}
          </div>}
          {count > visibleCount && <button type="button" className="gs-more pr-secondary mx-auto mt-3 block min-h-11 px-5 text-sm" onClick={() => { activate(visibleCount); input.current?.focus({ preventScroll: true }); }}>Show more ({count - visibleCount})</button>}
        </div>
        <footer className="gs-footer flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--pr-line)] bg-royal-950/30 px-3 py-2 text-[11px] text-[var(--pr-muted)] sm:px-5 sm:py-3 sm:text-xs">
          <span aria-live="polite" aria-atomic="true" className="tabular-nums">{count.toLocaleString()} {picker ? 'options' : 'results'}</span>
          <span className="gs-key-hints flex items-center gap-1 [&_kbd]:rounded-md [&_kbd]:border [&_kbd]:border-white/15 [&_kbd]:bg-white/5 [&_kbd]:px-1.5 [&_kbd]:py-0.5 [&_kbd]:text-white">
            <kbd>↑</kbd><kbd>↓</kbd><span className="sr-only sm:not-sr-only">navigate</span><kbd className="ml-1.5">↵</kbd> {picker ? 'apply' : 'open'} <kbd className="ml-1.5">esc</kbd> {picker ? 'back' : 'close'}
          </span>
        </footer>
      </section>
    </div>, document.body,
  );
};

const resultDate = new Intl.DateTimeFormat();
const noticeStyle = 'gs-notice mb-2 flex items-center gap-2 rounded-2xl border border-amber-300/20 bg-amber-400/10 p-3 text-xs leading-5 text-amber-200 [overflow-wrap:anywhere]';
const filterStyle = (active: boolean) => `gs-chip flex min-h-10 max-w-full items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:shrink-0 ${active ? 'gs-chip-on border-royal-300/50 bg-royal-600/40 text-white' : 'border-[var(--pr-line)] bg-white/5 text-royal-100 hover:bg-white/10'}`;
