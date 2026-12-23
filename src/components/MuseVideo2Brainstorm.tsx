import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Lightbulb, Loader2, RotateCcw, X } from 'lucide-react';
import { resolveTextModelPreferences, type TextModelPreferences } from '../lib/prompts/textModels';
import { readReferencePrompt } from '../lib/references/dynamicReferences';
import { MUSE_VIDEO_2_MODE_LABELS } from '../lib/video/museVideo2';
import { selectProvider } from '../services/providerRouting';
import { getTextModelLabel, type GenerationConfig } from '../types';
import { PROMPT_REVERT_CLASS } from './PromptComposerUI';

interface Props {
  config: GenerationConfig;
  promptLoadVersion: number;
  disabled: boolean;
  /** Hides the dialog while Create is hidden; a running request continues. */
  hidden?: boolean;
  onSelect: (prompt: string) => void;
}

interface Panel {
  signal: AbortSignal;
  preferences?: TextModelPreferences;
  busy?: boolean;
  error?: string;
  ideas?: string[];
}

export function MuseVideo2Brainstorm({ config, promptLoadVersion, disabled, hidden = false, onSelect }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const task = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = panel !== null && !hidden;

  const invalidate = () => {
    task.current?.abort();
    task.current = null;
  };
  const close = () => {
    invalidate();
    // Release the modal before onSelect moves focus to the prompt.
    dialog.current?.close();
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
      <Lightbulb aria-hidden="true" className="h-4 w-4 text-royal-300" /> Brainstorm
    </button>
    {open && panel && createPortal(
      <dialog ref={dialog} aria-modal="true" aria-labelledby="muse-brainstorm-title" aria-describedby="muse-brainstorm-description"
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => { if (event.target === event.currentTarget) close(); }}
        onKeyDown={event => {
          event.stopPropagation();
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') event.preventDefault();
        }}
        className="pr-popover custom-scrollbar fixed inset-x-0 bottom-[env(safe-area-inset-bottom)] top-[env(safe-area-inset-top)] m-auto max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[calc(100%-1.5rem)] max-w-xl scroll-pt-24 overflow-y-auto overscroll-contain p-0 text-[var(--pr-text)] backdrop:bg-[#030919]/80 backdrop:backdrop-blur-sm">
        <header className="top-0 z-10 flex items-center gap-3 border-b border-[var(--pr-line)] bg-[var(--pr-panel)] bg-gradient-to-r from-royal-500/15 to-transparent px-4 py-3 sm:px-6 sm:py-4 [@media(min-height:24rem)]:sticky">
          <Lightbulb aria-hidden="true" className="hidden h-6 w-6 shrink-0 text-royal-300 sm:block" />
          <div className="min-w-0 flex-1">
            <h2 id="muse-brainstorm-title" className="pr-title text-base leading-tight sm:text-xl">Brainstorm for Muse Video 2</h2>
            <p className="mt-1 text-xs text-royal-300">{MUSE_VIDEO_2_MODE_LABELS[config.museVideo2Mode ?? 'text_to_video']} · {config.videoDuration}s · {config.videoAspectRatio === 'adaptive' ? 'Auto' : config.videoAspectRatio}</p>
          </div>
          <button type="button" aria-label="Close Brainstorm" onClick={close} className="pr-icon flex h-10 w-10 shrink-0 items-center justify-center">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </header>
        <section className="space-y-4 p-4 text-sm sm:p-6">
          <p id="muse-brainstorm-description" className="leading-relaxed text-[var(--pr-muted)]">
            Requesting ideas uses <strong className="font-medium text-[var(--pr-text)]">{panel.preferences ? getTextModelLabel(panel.preferences.model) : 'your Brainstorm text model'}</strong>. Text charges may apply. Choose an idea to replace your prompt and edit it. No video starts automatically.
          </p>
          {config.prompt && <details className="rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)]">
            <summary className="cursor-pointer rounded-2xl px-4 py-3 font-medium text-royal-200">Prompt</summary>
            <p dir="auto" className="whitespace-pre-wrap px-4 pb-4 leading-relaxed [overflow-wrap:anywhere]">{readReferencePrompt(config.prompt, config.referenceImages)}</p>
          </details>}
          {panel.busy && <p role="status" className="flex items-center gap-2 rounded-2xl bg-royal-500/10 p-3 text-royal-200">
            <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
            {panel.preferences ? 'Writing prompt ideas…' : 'Checking text model…'}
          </p>}
          {panel.error && <p role="alert" className="rounded-2xl border border-red-400/20 bg-red-500/10 p-3 text-red-200 [overflow-wrap:anywhere]">{panel.error}</p>}
          {panel.ideas && <>
            <p role="status" className="sr-only">Prompt ideas ready. Choose one to edit.</p>
            <ol className="space-y-3">
              {panel.ideas.map((idea, index) => <li key={index}>
                <button type="button" aria-labelledby={`muse-use-${index}`} aria-describedby={`muse-idea-${index}`}
                  onClick={() => {
                    if (panel.signal !== task.current?.signal) return;
                    close();
                    onSelect(idea);
                  }}
                  className="block w-full rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)] p-4 text-left hover:border-royal-300/60 hover:bg-royal-500/10 focus-visible:outline-royal-300">
                  <span id={`muse-use-${index}`} className="flex items-center justify-between gap-2 font-medium text-royal-200">
                    Use idea {index + 1} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <span id={`muse-idea-${index}`} dir="auto" className="mt-2 block whitespace-pre-wrap text-start leading-relaxed [overflow-wrap:anywhere]">{idea}</span>
                </button>
              </li>)}
            </ol>
          </>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--pr-line)] pt-4">
            <button type="button" onClick={close} className="pr-secondary min-h-11 px-4 py-2 font-medium">{panel.busy ? 'Cancel' : 'Close'}</button>
            {!panel.busy && !panel.ideas && <button type="button" onClick={() => run(panel.preferences)}
              className="pr-primary inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 font-semibold">
              {panel.error && <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />}
              {panel.preferences ? 'Get 3 ideas' : 'Check settings again'}
            </button>}
          </div>
        </section>
      </dialog>, document.body)}
  </>;
}
