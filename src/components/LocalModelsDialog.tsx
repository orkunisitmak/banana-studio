import React, { useEffect, useRef } from 'react';
import { ChevronRight, Wand2, X } from 'lucide-react';
import { LocalModelsSettings } from './LocalModelsSettings';

/** The entry in AI settings that opens the free local models window (desktop only). */
export function LocalModelsEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="mb-6 flex w-full items-center gap-3 rounded-2xl border border-violet-500/30 bg-violet-600/[0.08] p-4 text-left hover:bg-violet-600/[0.14]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-200"><Wand2 size={18} /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">Free AI on this computer</span>
        <span className="block text-xs text-gray-400">Install engines and models, and run text, images and video without costs.</span></span>
      <ChevronRight size={18} className="text-violet-300" />
    </button>
  );
}

/** Engines, downloads and model choice for running everything locally. */
export function LocalModelsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
    if (!open && element?.open) element.close();
  }, [open]);
  return (
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      aria-labelledby="local-ai-title" className="max-h-[90vh] w-[calc(100%-3rem)] max-w-4xl overflow-y-auto rounded-3xl border border-white/10 bg-[#161b22] p-0 text-white shadow-2xl backdrop:bg-black/75">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 z-10 rounded-lg p-1.5 text-gray-400 hover:bg-white/5 hover:text-white"><X size={20} /></button>
      {open && <LocalModelsSettings />}
    </dialog>
  );
}
