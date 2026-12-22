import React, { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { ImageCostPreview } from '../lib/images/imageCostPreview';
import { getImageOutputRatio } from '../lib/images/openaiImage';

export interface ImageSettingsFeedback {
  costPreview?: ImageCostPreview;
  error?: string | null;
}

interface PopoverProps extends ImageSettingsFeedback {
  label: string;
  summary: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  children: React.ReactNode;
}

export function ImageSettingsPopover({ label, summary, open, setOpen, children, costPreview, error }: PopoverProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => {
    // Move focus before unmounting so a partially entered size is committed on blur.
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  };

  useLayoutEffect(() => {
    const button = trigger.current;
    const dialog = panel.current;
    if (!open || !button || !dialog) return;
    const composer = button.closest('.pr-panel');
    const studio = button.closest('.pr-create');
    const viewport = window.visualViewport;
    const position = () => {
      const rect = button.getBoundingClientRect();
      if (!rect.width) { setOpen(false); return; }
      const bounds = composer?.getBoundingClientRect();
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const left = Math.max(x + 8, bounds?.left ?? 0);
      const right = Math.min(x + (viewport?.width ?? window.innerWidth) - 8, bounds?.right ?? Infinity);
      const width = Math.min(420, right - left);
      const bottom = y + (viewport?.height ?? window.innerHeight) - 8;
      const header = studio?.getBoundingClientRect().top ?? 0;
      const top = Math.max(y, Math.min(header, bottom - 200)) + 8;
      const above = Math.min(bottom, rect.top - 8) - top;
      const below = bottom - Math.max(top, rect.bottom + 8);
      // On short screens or with a software keyboard, use the full visible strip.
      const overlap = Math.max(above, below) < 240;
      const up = !overlap && above >= below;
      Object.assign(dialog.style, {
        width: width + 'px',
        left: Math.max(left, Math.min(rect.left + (rect.width - width) / 2, right - width)) + 'px',
        maxHeight: (overlap ? bottom - top : Math.max(above, below)) + 'px',
        top: up ? 'auto' : (overlap ? top : bottom - below) + 'px',
        bottom: up ? (window.innerHeight - top - above) + 'px' : 'auto',
      });
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && dialog.contains(active)) active.scrollIntoView({ block: 'nearest' });
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node && dialog.contains(event.target))) position();
    };
    position();
    dialog.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(button);
    if (composer) observer.observe(composer);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', onScroll, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', onScroll, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open, setOpen]);

  const handleKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled, summary');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey ? event.target === first || event.target === event.currentTarget : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  return <>
    <button type="button" ref={trigger} aria-label={label} aria-description={summary} title={label + ': ' + summary}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(true)} className="pr-secondary inline-flex min-h-11 min-w-0 max-w-full items-center gap-2 px-3 text-sm">
      <SlidersHorizontal aria-hidden className="h-4 w-4 shrink-0 text-royal-300" />
      <span className="truncate tabular-nums">{summary}</span>
      <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0" />
    </button>
    {open && createPortal(<>
      <div aria-hidden className="fixed inset-0 z-[180] bg-black/25" onMouseDown={event => event.preventDefault()} onClick={close} />
      <div ref={panel} id={id} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onKeyDown={handleKey}
        className="pr-popover fixed z-[181] space-y-3 overflow-y-auto overscroll-contain p-4 text-sm text-[var(--pr-text)] [overflow-wrap:anywhere]">
        <div className="flex items-center justify-between gap-3">
          <h3 className="pr-title text-lg">{label}</h3>
          <button type="button" aria-label={'Close ' + label} onClick={close} className="pr-icon grid h-11 w-11 shrink-0 place-items-center">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        {children}
        {error && <p role="status" className="rounded-xl bg-amber-300/10 px-3 py-2 text-xs leading-5 text-amber-200">{error}</p>}
        {costPreview && <details className="group border-t border-[var(--pr-line)] pt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
            <span className="pr-label">Cost</span>
            <span aria-live="polite" className="ml-auto text-right text-sm font-medium tabular-nums">
              {costPreview.label}
              {costPreview.note && <span className="pr-label block">{costPreview.note}</span>}
            </span>
            <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-royal-300 group-open:rotate-180" />
          </summary>
          <p className="pt-2 text-xs leading-5 text-[var(--pr-muted)]">{costPreview.description}</p>
        </details>}
      </div>
    </>, document.body)}
  </>;
}

export function CustomImageDimensions({ children, size, onSwap, onReset, onBlur }: {
  children: React.ReactNode;
  size: string;
  onSwap: () => void;
  onReset: () => void;
  onBlur?: () => void;
}) {
  const ratio = getImageOutputRatio(size);
  return <div role="group" aria-label="Custom image dimensions" className="border-b border-[var(--pr-line)] pb-2">
    <div className="grid grid-cols-2 gap-2" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
    }}>{children}</div>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {ratio && <span className="pr-chip mr-auto px-2.5 py-1 text-xs tabular-nums" aria-label={'Custom aspect ratio ' + ratio}>{ratio}</span>}
      <button type="button" aria-label="Swap width and height" title="Swap width and height" onClick={onSwap}
        className="pr-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs">
        <ArrowLeftRight aria-hidden className="h-4 w-4" />Swap
      </button>
      <button type="button" aria-label="Reset dimensions" title="Reset dimensions" onClick={onReset}
        className="pr-icon grid h-11 w-11 place-items-center">
        <RotateCcw aria-hidden className="h-4 w-4" />
      </button>
    </div>
  </div>;
}
