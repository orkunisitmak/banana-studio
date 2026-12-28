import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';

// Main generation and gallery edits share the same composer surfaces/actions.
export const PROMPT_PANEL_CLASS = 'pr-prompt-panel pr-panel relative flex min-w-0 flex-col gap-[var(--pr-gap)] overflow-visible p-4 sm:p-6 lg:p-7';
export const PROMPT_INPUT_CLASS = 'pr-prompt-input pr-field relative min-w-0 rounded-2xl px-3 pb-3 pt-4 transition-colors focus-within:border-[color:var(--pr-focus)] focus-within:ring-2 focus-within:ring-royal-400/25 sm:px-4';
export const PROMPT_TEXTAREA_CLASS = 'block w-full resize-none border-none bg-transparent p-0 text-[clamp(1rem,1.3vw,1.1875rem)] font-normal leading-[1.5] tracking-[-0.015em] text-[color:var(--pr-text)] caret-[var(--pr-focus)] placeholder:text-[color:var(--pr-muted)] focus:outline-none focus:ring-0';
export const promptResizeClass = (resizing: boolean) => `group absolute -top-3.5 left-1/2 z-10 flex h-7 w-24 -translate-x-1/2 touch-none cursor-ns-resize items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-royal-300 disabled:cursor-not-allowed ${resizing ? 'bg-royal-600 text-white' : 'text-royal-300/70 hover:bg-royal-400/15 hover:text-royal-100'}`;

export const PROMPT_TOOLBAR_CLASS = 'pr-prompt-toolbar flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-[color:var(--pr-line)] pt-4';
export const PROMPT_SETTINGS_CLASS = 'pr-prompt-settings flex min-w-0 max-w-full flex-auto flex-wrap items-center gap-2';
export const PROMPT_ACTIONS_CLASS = 'pr-prompt-actions ml-auto flex w-full min-w-0 max-w-full flex-wrap items-center justify-end gap-2 sm:w-auto';
export const PROMPT_REVERT_CLASS = 'pr-secondary flex min-h-11 max-w-full items-center justify-center gap-1.5 px-3 py-2 text-[13px] font-medium';
export const promptEnhanceClass = (enhancing: boolean, stale: boolean) => `flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors ${
  enhancing ? 'border-royal-300/60 bg-royal-500/25 text-royal-100'
    : stale ? 'cursor-not-allowed border-amber-300/30 bg-amber-500/10 text-amber-200'
    : 'pr-icon disabled:cursor-not-allowed disabled:opacity-50'
}`;
export const promptGenerateClass = (enabled: boolean) => `relative flex min-h-12 min-w-[min(100%,9rem)] max-w-full flex-auto items-center justify-center overflow-hidden rounded-full px-4 py-2 text-sm font-semibold [&_span]:whitespace-normal ${
  enabled ? 'pr-primary text-white' : 'cursor-not-allowed border border-[color:var(--pr-line)] bg-royal-400/10 text-[color:var(--pr-muted)]'
}`;

const amount = (usd: number) => usd < .01 ? '<$0.01' : `$${usd.toFixed(2)}`;

/** The whole estimate in one short amount. An unknown price never reads as free, nor a tiny one as $0.00. */
export const compactPrice = (min?: number | null, max: number | null | undefined = min): string => {
  if (min == null || max == null || !Number.isFinite(min) || !Number.isFinite(max) || max <= 0) return 'Price unknown';
  const low = amount(min), high = amount(max);
  return `${low.startsWith('<') ? '' : '~'}${low}${low === high ? '' : `–${high}`}`;
};

const TIP_WIDTH = 320;

/** Shows only the amount; pointing at it, focusing or tapping it explains the estimate. */
export const PriceTag: React.FC<{ price: string; detail: string[] }> = ({ price, detail }) => {
  const [tip, setTip] = useState<{ left: number; bottom: number } | null>(null);
  const show = (event: React.SyntheticEvent<HTMLElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    setTip({ left: Math.max(8, Math.min(left, window.innerWidth - TIP_WIDTH - 8)), bottom: window.innerHeight - top + 6 });
  };
  const hide = () => setTip(null);
  return <>
    <button type="button" className="pr-cost" aria-label={`Cost estimate: ${price}. ${detail.join(' ')}`}
      onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={show}
      onKeyDown={event => { if (event.key === 'Escape') hide(); }}>{price}</button>
    {tip && createPortal(
      <div className="pr-popover pr-cost-tip" aria-hidden="true" style={{ ...tip, maxWidth: `min(${TIP_WIDTH}px, 100vw - 16px)` }}>
        {detail.map(line => <p key={line}>{line}</p>)}
      </div>,
      document.body,
    )}
  </>;
};

const COUNT_BUTTON_CLASS = 'flex h-full w-10 items-center justify-center rounded-full text-royal-200 transition-colors enabled:hover:bg-royal-400/20 enabled:hover:text-white enabled:active:bg-royal-500/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-royal-300 disabled:cursor-not-allowed disabled:opacity-40';

export const ImageCountControl: React.FC<{ count: number; onChange: (count: number) => void; disabled?: boolean }> = ({ count, onChange, disabled = false }) => (
  <div role="group" aria-label="Image count" className="flex h-11 shrink-0 items-center rounded-full border border-[color:var(--pr-line)] bg-[color:var(--pr-field)] p-0.5 shadow-inner">
    <button type="button" aria-label="Decrease image count" title="Fewer images" className={COUNT_BUTTON_CLASS}
      disabled={disabled || count <= 1} onClick={() => { if (!disabled && count > 1) onChange(count - 1); }}>
      <Minus aria-hidden="true" className="h-4 w-4" />
    </button>
    <span className="w-6 select-none text-center text-sm font-semibold tabular-nums text-white" aria-live="polite">{count}</span>
    <button type="button" aria-label="Increase image count" title="More images" className={COUNT_BUTTON_CLASS}
      disabled={disabled || count >= 10} onClick={() => { if (!disabled && count < 10) onChange(count + 1); }}>
      <Plus aria-hidden="true" className="h-4 w-4" />
    </button>
  </div>
);
