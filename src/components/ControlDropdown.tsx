import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

// Shared toolbar dropdown: image, video and Sunburst use the same control.
interface DropdownProps {
  label: string;
  value: string;
  options: { label: string; value: string; disabled?: boolean }[];
  onSelect: (value: any) => void;
  icon?: React.ElementType;
  compact?: boolean;
  disabled?: boolean;
}

/** Undefined once the trigger is hidden: folding the prompt box takes its open menu along. */
function menuPosition(trigger: HTMLButtonElement): React.CSSProperties | undefined {
  const rect = trigger.getBoundingClientRect();
  if (!rect.width) return undefined;
  const viewport = window.visualViewport;
  const gap = 8;
  const left = (viewport?.offsetLeft ?? 0) + gap;
  const top = (viewport?.offsetTop ?? 0) + gap;
  const right = left + (viewport?.width ?? window.innerWidth) - 2 * gap;
  const bottom = top + (viewport?.height ?? window.innerHeight) - 2 * gap;
  const width = Math.min(Math.max(rect.width, 208), right - left);
  const above = Math.min(rect.top - gap, bottom) - top;
  const below = bottom - Math.max(rect.bottom + gap, top);
  const limit = 300;
  const openBelow = above < limit && below > above;
  return {
    position: 'fixed',
    left: `${Math.max(left, Math.min(rect.left, right - width))}px`,
    width: `${width}px`,
    ...(openBelow ? { top: `${bottom - below}px` } : { bottom: `${window.innerHeight - (top + above)}px` }),
    maxHeight: `${Math.max(0, Math.min(limit, openBelow ? below : above))}px`,
    zIndex: 9999,
  };
}

export const Dropdown: React.FC<DropdownProps> = ({ label, value, options, onSelect, icon: Icon, compact, disabled = false }) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = useRef(-1);
  const menuId = useId();
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>();
  const isOpen = menuStyle !== undefined;

  const closeMenu = (restoreFocus = false) => {
    setMenuStyle(undefined);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  const nextEnabled = (start: number, step: 1 | -1) => {
    let index = start;
    for (let i = 0; i < options.length; i++) {
      index = (index + step + options.length) % options.length;
      if (!options[index].disabled) return index;
    }
    return -1;
  };
  const focusOption = (index: number) => {
    activeIndex.current = index;
    const option = optionRefs.current[index];
    // Native focus scrolls the active item into the menu's single scrollport.
    (option && !option.disabled ? option : menuRef.current)?.focus();
  };
  const openMenu = (last = false) => {
    if (disabled || !triggerRef.current) return;
    const selected = options.findIndex(option => option.value === value && !option.disabled);
    activeIndex.current = last ? nextEnabled(0, -1) : selected >= 0 ? selected : nextEnabled(-1, 1);
    setMenuStyle(menuPosition(triggerRef.current));
  };

  useEffect(() => {
    if (!isOpen) return;
    const reposition = (event?: Event) => {
      if (event && event.target === menuRef.current || !triggerRef.current) return;
      setMenuStyle(menuPosition(triggerRef.current));
    };
    const observer = new ResizeObserver(() => reposition());
    if (triggerRef.current) observer.observe(triggerRef.current);
    const frame = requestAnimationFrame(() => focusOption(activeIndex.current));
    const viewport = window.visualViewport;
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    viewport?.addEventListener('resize', reposition);
    viewport?.addEventListener('scroll', reposition);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      viewport?.removeEventListener('resize', reposition);
      viewport?.removeEventListener('scroll', reposition);
    };
  }, [isOpen, options.length]);

  useEffect(() => {
    if (disabled) setMenuStyle(undefined);
  }, [disabled]);

  const selectedLabel = options.find(o => o.value === value)?.label || value;

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        title={label}
        aria-label={label}
        aria-description={selectedLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        disabled={disabled}
        onClick={event => { event.stopPropagation(); if (isOpen) closeMenu(); else openMenu(); }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); openMenu(event.key === 'ArrowUp'); }
          if (event.key === 'Escape' && isOpen) { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
        }}
        className={`pr-secondary flex max-w-full items-center justify-between gap-2 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-royal-300 disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? 'h-11 min-w-0 px-3' : 'min-h-[52px] min-w-[min(100%,8.75rem)] px-4 py-2'
        } ${isOpen ? 'ring-2 ring-royal-300/70' : ''}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-300" />}
          <span className="flex min-w-0 flex-col items-start">
            {!compact && <span className="pr-label max-w-full truncate text-[11px]">{label}</span>}
            <span className="max-w-full truncate" title={selectedLabel}>{selectedLabel}</span>
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 text-royal-300 motion-safe:transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && createPortal(
        <>
        <div className="fixed inset-0 z-[9998]" aria-hidden="true" data-control-dropdown-dismiss onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); closeMenu(true); }} />
        <div
            id={menuId}
            role="menu"
            aria-label={label}
            ref={menuRef}
            style={menuStyle}
            tabIndex={-1}
            className="pr-popover overflow-y-auto overscroll-contain scroll-py-1.5 p-1.5"
            onClick={event => event.stopPropagation()}
            onMouseDown={event => event.stopPropagation()}
            onKeyDown={event => {
              event.stopPropagation();
              if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); return; }
              if (event.key === 'Tab') { closeMenu(true); return; }
              if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
                const start = event.key === 'Home' ? -1 : event.key === 'End' ? 0 : activeIndex.current;
                focusOption(nextEnabled(start, event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1));
              }
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') event.preventDefault();
            }}
        >
          {options.map((opt, index) => (
            <button
              type="button"
              key={opt.value}
              ref={element => { optionRefs.current[index] = element; }}
              role="menuitemradio"
              aria-checked={opt.value === value}
              tabIndex={-1}
              onFocus={() => { activeIndex.current = index; }}
              onClick={() => {
                if (!opt.disabled && !disabled) {
                  onSelect(opt.value);
                  closeMenu(true);
                }
              }}
              disabled={opt.disabled}
              className="pr-choice flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-royal-100 transition-colors enabled:hover:bg-royal-400/15 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-royal-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{opt.label}</span>
              {opt.value === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-200" />}
            </button>
          ))}
        </div>
        </>,
        document.body
      )}
    </>
  );
};
