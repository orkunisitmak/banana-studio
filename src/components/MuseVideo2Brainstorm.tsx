import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lightbulb, Loader2, X } from 'lucide-react';
import { resolveTextModelPreferences, type TextModelPreferences } from '../lib/prompts/textModels';
import { MUSE_VIDEO_2_MODE_LABELS } from '../lib/video/museVideo2';
import { selectProvider } from '../services/providerRouting';
import { getTextModelLabel, type GenerationConfig } from '../types';
import { PROMPT_REVERT_CLASS } from './PromptComposerUI';

interface Props {
  config: GenerationConfig;
  promptLoadVersion: number;
  disabled: boolean;
  onSelect: (prompt: string) => void;
}

interface Panel {
  signal: AbortSignal;
  preferences?: TextModelPreferences;
  busy?: boolean;
  error?: string;
  ideas?: string[];
}

export function MuseVideo2Brainstorm({ config, promptLoadVersion, disabled, onSelect }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const task = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = panel !== null;

  const invalidate = () => {
    task.current?.abort();
    task.current = null;
  };
  const close = () => {
    invalidate();
    setPanel(null);
  };

  useLayoutEffect(() => {
    setPanel(null);
    return invalidate;
  }, [config, promptLoadVersion, disabled]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    element.showModal();
    return () => element.close();
  }, [open]);

  const run = async (preferences?: TextModelPreferences) => {
    // Claim the action synchronously, including clicks before React renders the busy state.
    if (disabled || panel?.busy || panel?.signal !== task.current?.signal) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setPanel({ signal, preferences, busy: true });
    try {
      if (!preferences) {
        // Preview and check the selected text route before asking for a paid request.
        const selected = await resolveTextModelPreferences('brainstorm');
        if (signal.aborted) return;
        await selectProvider(selected.model, signal);
        if (!signal.aborted) setPanel({ signal, preferences: selected });
        return;
      }
      // Existing Controls harnesses supply an Enhance-only module without this export.
      const { brainstormMuseVideo2 } = await import('../services/geminiService');
      if (signal.aborted) return;
      const { model, thinkingLevel, reasoningEffort } = preferences;
      const ideas = await brainstormMuseVideo2(config, { model, thinkingLevel, reasoningEffort, signal });
      if (!signal.aborted) setPanel({ signal, preferences, ideas });
    } catch (error) {
      if (!signal.aborted) setPanel({ signal, preferences, error: error instanceof Error ? error.message : 'Could not start Brainstorm.' });
    }
  };

  return <>
    <button type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} onClick={() => run()}
      className={`${PROMPT_REVERT_CLASS} disabled:cursor-not-allowed disabled:opacity-40`}>
      <Lightbulb aria-hidden="true" className="h-4 w-4 text-amber-300" /> Brainstorm
    </button>
    {panel && createPortal(
      <dialog ref={dialog} aria-labelledby="muse-brainstorm-title" aria-describedby="muse-brainstorm-description"
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => { if (event.target === event.currentTarget) close(); }}
        className="custom-scrollbar m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-[#161b22] p-0 text-gray-200 shadow-2xl backdrop:bg-black/75">
        <section className="space-y-4 p-4 sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div>
              <h2 id="muse-brainstorm-title" className="text-lg font-semibold text-white">Brainstorm for Muse Video 2</h2>
              <p className="mt-1 text-xs text-amber-300">{MUSE_VIDEO_2_MODE_LABELS[config.museVideo2Mode ?? 'text_to_video']} · {config.videoDuration}s · {config.videoAspectRatio === 'adaptive' ? 'Auto' : config.videoAspectRatio}</p>
            </div>
            <button type="button" aria-label="Close Brainstorm" onClick={close} className="rounded-lg p-2 text-gray-400 hover:bg-white/5 hover:text-white">
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </header>
          <p id="muse-brainstorm-description" className="text-sm leading-relaxed text-gray-300">
            Requesting ideas uses {panel.preferences ? getTextModelLabel(panel.preferences.model) : 'your Brainstorm text model'}. Text charges may apply. Choose an idea to replace your prompt and edit it. No video starts automatically.
          </p>
          {panel.busy && <p role="status" className="flex items-center gap-2 text-sm text-amber-300">
            <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
            {panel.preferences ? 'Writing prompt ideas…' : 'Checking text model…'}
          </p>}
          {panel.error && <p role="alert" className="break-words text-sm text-red-300">{panel.error}</p>}
          {panel.ideas && <div className="space-y-3">
            <p role="status" className="sr-only">Prompt ideas ready. Choose one to edit.</p>
            {panel.ideas.map((idea, index) => <button key={index} type="button"
              onClick={() => {
                if (panel.signal !== task.current?.signal) return;
                close();
                onSelect(idea);
              }}
              className="block w-full rounded-xl border border-white/10 bg-black/15 p-3 text-left hover:border-amber-400/40 hover:bg-amber-500/5 focus-visible:outline-amber-300">
              <span className="block text-xs font-semibold text-amber-300">Use idea {index + 1}</span>
              <span className="mt-1 block whitespace-pre-wrap break-words text-sm leading-relaxed">{idea}</span>
            </button>)}
          </div>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={close} className="rounded-lg px-4 py-2 text-sm text-gray-300 hover:bg-white/5">{panel.busy ? 'Cancel' : 'Close'}</button>
            {!panel.busy && !panel.ideas && <button type="button" onClick={() => run(panel.preferences)}
              className="rounded-lg bg-amber-300 px-4 py-2 text-sm font-semibold text-black hover:bg-amber-200">
              {panel.preferences ? 'Get 3 ideas' : 'Check settings again'}
            </button>}
          </div>
        </section>
      </dialog>, document.body)}
  </>;
}
