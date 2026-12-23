import React, { useEffect, useLayoutEffect, useRef } from 'react';

// Same limit as the folded layout in composer.css.
const isCompact = () => !!window.matchMedia?.('(max-width: 660px), (max-height: 620px)')?.matches;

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
    if (!expanded) {
      if (isCompact() && element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      return;
    }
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
