import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { TextModelSettings } from './TextModelSettings';
import { ProviderRoutingSettings } from './ProviderRoutingSettings';
import { SpendingLimitSettings } from './SpendingLimitSettings';

export { useSpendingStatus } from './SpendingLimitSettings';

/** Modal dialog hosting AI text model, spending limit, and provider routing settings. */
export function WorkspaceSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      aria-labelledby="local-ai-settings"
      className="pr-popover m-auto max-h-none w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden p-0 text-[var(--pr-text)] backdrop:bg-royal-950/75 backdrop:backdrop-blur-sm"
    >
      <section className="flex max-h-[min(90dvh,56rem)] min-w-0 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--pr-line)] bg-gradient-to-br from-royal-500/20 to-transparent px-4 py-3 sm:px-7 sm:py-5">
          <h2 id="local-ai-settings" className="pr-title text-2xl sm:text-3xl">AI settings</h2>
          <button autoFocus type="button" aria-label="Close AI settings" onClick={onClose} className="pr-icon grid size-11 shrink-0 place-items-center">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        {open && (
          <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-5 sm:px-7 sm:py-6">
            <TextModelSettings />
            <div className="border-t border-[var(--pr-line)] pt-6">
              <SpendingLimitSettings />
            </div>
            <ProviderRoutingSettings />
          </div>
        )}
      </section>
    </dialog>
  );
}
