import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Users, X } from 'lucide-react';

export type SavedLibraryTab = 'images' | 'people';
const TABS: SavedLibraryTab[] = ['images', 'people'];

/** Saved References window: a bottom sheet on phones, a centered dialog elsewhere. */
export const SavedLibraryDialog: React.FC<{
  tab: SavedLibraryTab;
  imageCount: number;
  fileOver: boolean;
  /** A saved image is being dragged out; let it reach the composer behind the window. */
  dragging: boolean;
  onTabChange: (tab: SavedLibraryTab) => void;
  onClose: () => void;
  onDragOver: React.DragEventHandler<HTMLDivElement>;
  onDragLeave: React.DragEventHandler<HTMLDivElement>;
  onDrop: React.DragEventHandler<HTMLDivElement>;
  children: React.ReactNode;
}> = ({ tab, imageCount, fileOver, dragging, onTabChange, onClose, onDragOver, onDragLeave, onDrop, children }) => {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [tab]);

  // The software keyboard covers fixed elements without resizing them. Pinch zoom also
  // shrinks the visual viewport, but must not squeeze the window.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const element = panel.current;
    if (!viewport || !element) return;
    const fit = () => {
      if (viewport.scale > 1.01) {
        element.style.removeProperty('--view-top');
        element.style.removeProperty('--view-height');
        return;
      }
      element.style.setProperty('--view-top', `${viewport.offsetTop}px`);
      element.style.setProperty('--view-height', `${viewport.height}px`);
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, []);

  const keepFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const controls = Array.from(event.currentTarget.querySelectorAll('button:enabled, input:enabled, select:enabled') as NodeListOf<HTMLElement>)
      .filter(element => element.tabIndex >= 0 && element.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && (event.target === first || event.target === event.currentTarget)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  const moveTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - TABS.indexOf(tab);
    onTabChange(TABS[next]);
    (event.currentTarget.querySelectorAll('[role="tab"]') as NodeListOf<HTMLButtonElement>)[next].focus();
  };

  return createPortal(<>
    <div aria-hidden="true" className="pr-library-backdrop" data-dragging={dragging || undefined}
      onMouseDown={event => event.preventDefault()} onClick={onClose} />
    <div ref={panel} role="dialog" aria-modal="true" aria-label="Saved References" tabIndex={-1}
      className="pr-popover pr-library" data-dragging={dragging || undefined} data-file-over={fileOver || undefined}
      onKeyDown={keepFocus} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <header className="pr-library-head">
        <h2 className="pr-title">Saved References</h2>
        <div className="pr-library-tabs" role="tablist" aria-label="Saved reference types" onKeyDown={moveTab}>
          {TABS.map(value => <button key={value} type="button" role="tab" aria-selected={tab === value} tabIndex={tab === value ? 0 : -1}
            onClick={() => onTabChange(value)} className="pr-choice">
            {value === 'images'
              ? <><ImageIcon aria-hidden="true" className="h-4 w-4" />Images <span className="tabular-nums opacity-75">{imageCount}</span></>
              : <><Users aria-hidden="true" className="h-4 w-4" />People</>}
          </button>)}
        </div>
        <button type="button" aria-label="Close saved references" onClick={onClose} className="pr-icon grid h-11 w-11 shrink-0 place-items-center">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>
      <div ref={body} className="pr-library-body">{children}</div>
    </div>
  </>, document.body);
};
