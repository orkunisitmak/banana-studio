import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { ReferenceImage } from '../types';
import { isValidEditRegion, type ImageEditRegion } from '../lib/images/imageEditRegion';
import { ImageEditCanvas } from './ImageEditCanvas';

export const ImageEditArea: React.FC<{ source: ReferenceImage; onSave: (region: ImageEditRegion, canvas: { width: number; height: number }) => void; onClose: () => void }> = ({ source, onSave, onClose }) => {
  const [region, setRegion] = useState<ImageEditRegion | undefined>(source.editRegion);
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    return () => previous?.focus();
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-[#040a19]/80 pb-[max(0.5rem,2vmin,env(safe-area-inset-bottom))] pl-[max(0.5rem,2vmin,env(safe-area-inset-left))] pr-[max(0.5rem,2vmin,env(safe-area-inset-right))] pt-[max(0.5rem,2vmin,env(safe-area-inset-top))] backdrop-blur-sm" onClick={event => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); return; }
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      if (event.key === 'Tab') {
        const controls = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="pr-panel flex max-h-full min-w-0 w-full max-w-4xl flex-col overflow-hidden text-[var(--pr-text)]">
        <div className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
            <div>
              <h2 id={titleId} className="pr-title text-xl sm:text-2xl">Edit area</h2>
              <p className="mt-0.5 text-xs text-[var(--pr-muted)] sm:text-sm">Select what you want to change.</p>
            </div>
            <button ref={close} type="button" aria-label="Close edit area" onClick={onClose} className="pr-icon grid h-10 w-10 shrink-0 place-items-center focus-visible:ring-2 focus-visible:ring-[var(--pr-focus)]">
              <X className="h-4 w-4" />
            </button>
          </div>
          <ImageEditCanvas source={source} region={region} onChange={setRegion} onCanvasLoad={setCanvas} maxHeight="min(58dvh, 620px)" />
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--pr-line)] bg-royal-950/30 px-3 py-2.5 sm:px-5 sm:py-3">
          <button type="button" className="pr-secondary min-h-11 flex-auto px-4 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-[var(--pr-focus)] sm:flex-none sm:px-5" onClick={onClose}>Cancel</button>
          <button type="button" disabled={!canvas.width || !isValidEditRegion(region)} className="pr-primary flex min-h-11 flex-auto items-center justify-center gap-2 px-4 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-[var(--pr-focus)] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none sm:px-5" onClick={() => { if (isValidEditRegion(region)) onSave(region, canvas); }}>
            <Check className="h-4 w-4 shrink-0" />Use selection
          </button>
        </div>
      </div>
    </div>, document.body,
  );
};
