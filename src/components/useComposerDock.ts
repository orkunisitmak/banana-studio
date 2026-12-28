import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Same limit as the small-screen layout in composer.css.
const COMPACT = '(max-width: 660px), (max-height: 620px)';
const isCompact = () => !!window.matchMedia?.(COMPACT)?.matches;

const FOLD_KEY = 'banana:prompt-box:v1';
const wasFolded = () => {
  try { return localStorage.getItem(FOLD_KEY) === 'folded'; } catch { return false; }
};

/** Small screens start folded and fold again by themselves; larger ones keep what the user chose, also after a reload. */
export function useComposerFold() {
  const [composer, setComposer] = useState(() => ({ expanded: !isCompact() && !wasFolded(), focusRequest: 0 }));
  const { expanded } = composer;
  const setExpanded = useCallback((next: boolean) => {
    if (next === expanded) return;
    setComposer(current => ({ ...current, expanded: next }));
    if (isCompact()) return;
    try { localStorage.setItem(FOLD_KEY, next ? 'open' : 'folded'); } catch { /* The box still folds. */ }
  }, [expanded]);
  const openComposer = useCallback(() => {
    setComposer(current => ({ expanded: true, focusRequest: current.focusRequest + 1 }));
  }, []);
  /** Pass the state an action started from, so a slow one cannot fold a box opened again since. */
  const foldOnSmallScreen = useCallback((since?: typeof composer) => {
    if (isCompact()) setComposer(current => (since && current !== since) || !current.expanded ? current : { ...current, expanded: false });
  }, []);
  useEffect(() => {
    const media = window.matchMedia?.(COMPACT);
    if (!media?.addEventListener) return;
    const restore = () => { if (!media.matches) setComposer(current => ({ ...current, expanded: !wasFolded() })); };
    media.addEventListener('change', restore);
    return () => media.removeEventListener('change', restore);
  }, []);
  return { composer, setExpanded, openComposer, foldOnSmallScreen };
}

/** Keeps the prompt box docked over the gallery: the gallery reserves its height, and it stays above the on-screen keyboard. */
export function useComposerDock(bar: React.RefObject<HTMLElement | null>, { hidden, expanded, focusRequest, onExpandedChange }: {
  hidden: boolean;
  expanded: boolean;
  focusRequest: number;
  onExpandedChange?: (expanded: boolean) => void;
}) {
  useLayoutEffect(() => {
    const element = bar.current;
    if (hidden || !element || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const reserve = () => {
      if (element.offsetHeight) root.style.setProperty('--generation-bar-safe-area', `calc(${element.offsetHeight}px + var(--pr-bar-inset) + 16px)`);
    };
    const viewport = window.visualViewport;
    const fit = () => {
      const covered = viewport && viewport.scale < 1.05 ? root.clientHeight - viewport.height - viewport.offsetTop : 0;
      // Smaller differences are browser toolbars, not a keyboard.
      element.style.setProperty('--pr-keyboard', `${covered > 80 ? Math.round(covered) : 0}px`);
    };
    reserve();
    fit();
    const observer = new ResizeObserver(reserve);
    observer.observe(element);
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
    };
  }, [bar, hidden]);
  // Only an unmount releases the space; the open viewer must not move the gallery behind it.
  useLayoutEffect(() => () => { document.documentElement?.style.removeProperty('--generation-bar-safe-area'); }, []);

  // The closing viewer uncovers the box one commit after the request.
  const focusedRequest = useRef(0);
  useLayoutEffect(() => {
    const element = bar.current;
    if (hidden || !element || focusedRequest.current === focusRequest) return;
    focusedRequest.current = focusRequest;
    // On touch screens focusing the field would open the keyboard over the box.
    const field = window.matchMedia?.('(pointer: coarse)')?.matches ? null : element.querySelector<HTMLElement>('textarea:enabled');
    (field ?? element).focus({ preventScroll: true });
  }, [bar, hidden, focusRequest]);

  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const active = document.activeElement as HTMLElement | null;
    if (!expanded) {
      // The one visible line is the first one.
      const field = element.querySelector('textarea');
      if (field) field.scrollTop = 0;
      if (active && element.contains(active)) {
        if (isCompact()) active.blur();
        else if (!active.closest('.pr-compose-dock')) element.querySelector<HTMLElement>('.pr-compose-unfold')?.focus({ preventScroll: true });
      }
      return;
    }
    // Each toggle hides itself; keyboard focus moves to the other one.
    if (active?.matches?.('.pr-compose-unfold')) element.querySelector<HTMLElement>('.pr-compose-fold')?.focus({ preventScroll: true });
    // Capture: the tap that opens the box must not reach this and fold it again.
    const fold = (event: MouseEvent) => {
      if (isCompact() && (event.target as Element | null)?.closest?.('.pr-gallery-scroll')) onExpandedChange?.(false);
    };
    document.addEventListener('click', fold, true);
    return () => document.removeEventListener('click', fold, true);
  }, [bar, hidden, expanded, onExpandedChange]);
}

/** Files dropped or images pasted anywhere on the gallery belong to the prompt box, not to the browser. */
export function useGalleryAttachments(enabled: boolean, handlers: {
  onDragOver: (event: DragEvent) => void;
  onDragEnd: () => void;
  onDrop: (event: DragEvent) => void;
  onPaste: (event: ClipboardEvent) => void;
}) {
  const latest = useRef(handlers);
  useLayoutEffect(() => { latest.current = handlers; });
  useEffect(() => {
    if (!enabled) return;
    const isFree = (event: Event) => !event.defaultPrevented
      && !(event.target as Element | null)?.closest?.('.pr-create, dialog, [role="dialog"]')
      && !document.querySelector('[aria-modal="true"], dialog[open]');
    const hasFiles = (event: DragEvent) => {
      const types = Array.from(event.dataTransfer?.types ?? []);
      // Browsers also list a dragged gallery card as a file.
      return types.includes('Files') && !types.some(type => type.startsWith('application/nanogen-'));
    };
    const over = (event: DragEvent) => { if (hasFiles(event) && isFree(event)) latest.current.onDragOver(event); };
    const drop = (event: DragEvent) => { if (hasFiles(event) && isFree(event)) latest.current.onDrop(event); };
    const leave = (event: DragEvent) => { if (!event.relatedTarget) latest.current.onDragEnd(); };
    const paste = (event: ClipboardEvent) => { if (event.target === document.body && isFree(event)) latest.current.onPaste(event); };
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    document.addEventListener('dragleave', leave);
    document.addEventListener('paste', paste);
    return () => {
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('paste', paste);
    };
  }, [enabled]);
}
