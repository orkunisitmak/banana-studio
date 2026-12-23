import React, { useEffect, useState } from 'react';
import { ArrowUpRight, ImageOff, Loader2, X } from 'lucide-react';
import { getImageModelLabel, type GeneratedMedia } from '../types';
import { PROVIDER_LABELS } from '../lib/providers';
import type { BrainstormBatchState } from '../lib/brainstorm/brainstormGeneration';

interface Props {
  state: BrainstormBatchState;
  sample?: GeneratedMedia;
  onViewed: (viewed: boolean) => void;
  onApprove: () => void;
  onStop: () => void;
}

/** The real first output is the review surface; no additional preview is generated. */
export const BrainstormSampleReview: React.FC<Props> = ({ state, sample, onViewed, onApprove, onStop }) => {
  const [loadedSource, setLoadedSource] = useState('');
  const [imageError, setImageError] = useState(false);
  const source = sample && !sample.isLoading && sample.status !== 'failed' ? sample.url : '';
  const loaded = !!source && loadedSource === `${state.id}:${source}`;
  useEffect(() => { setImageError(false); }, [state.id, source]);
  const reviewing = state.phase === 'awaiting_approval';
  return <section aria-label="Approve the first Brainstorm image"
    className="pr-panel mx-auto mb-6 grid w-full max-w-6xl grid-cols-1 gap-4 p-3 sm:grid-cols-2 sm:gap-x-6 sm:p-4 lg:gap-x-8 lg:pr-7">
    <div className="flex min-w-0 items-start justify-between gap-3 sm:col-start-2 sm:row-start-1 sm:self-end">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="pr-label mb-1.5 flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-royal-300 ring-4 ring-royal-400/15" />
          {getImageModelLabel(state.imageModel)}{state.provider ? ` · ${PROVIDER_LABELS[state.provider]}` : ''}
        </p>
        <h2 className="pr-title text-lg leading-tight lg:text-2xl">{reviewing ? 'The first image is ready. Continue?' : 'One image first'}</h2>
      </div>
      <button type="button" onClick={onStop} aria-label="Stop and close Brainstorm" title="Close without starting the other images"
        className="pr-icon grid h-11 w-11 shrink-0 place-items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal-300">
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>

    <div className="grid min-h-36 min-w-0 grid-cols-1 place-items-center overflow-hidden rounded-2xl border border-[color:var(--pr-line)] bg-[var(--pr-bg)] sm:col-start-1 sm:row-span-2 sm:row-start-1">
      {source && <img key={`${state.id}:${source}`} src={source} alt="First image of the Brainstorm batch"
        className={`col-start-1 row-start-1 max-h-[clamp(10rem,36dvh,24rem)] w-full min-w-0 object-contain ${imageError ? 'hidden' : ''}`}
        onLoad={() => { setLoadedSource(`${state.id}:${source}`); setImageError(false); onViewed(true); }}
        onError={() => { setLoadedSource(''); setImageError(true); onViewed(false); }} />}
      {imageError ? <p role="alert" className="col-start-1 row-start-1 flex max-w-xs flex-col items-center gap-3 p-4 text-center text-sm leading-relaxed text-amber-200">
        <ImageOff aria-hidden="true" className="h-6 w-6" />
        The first image could not be opened. Check it in the gallery; the rest does not start until it is shown.
      </p> : !loaded && <div role="status" className="col-start-1 row-start-1 flex flex-col items-center gap-3 p-4 text-center text-sm text-[color:var(--pr-muted)]">
        <Loader2 aria-hidden="true" className="h-6 w-6 text-royal-300 motion-safe:animate-spin" />
        {reviewing ? 'Loading the image…' : state.phase === 'preparing' ? 'Preparing ideas…' : 'Generating the first image…'}
      </div>}
    </div>

    <div className="flex min-w-0 flex-col gap-3 sm:col-start-2 sm:row-start-2 sm:self-start">
      <div className="flex items-start gap-3 rounded-2xl border border-[color:var(--pr-line)] bg-[var(--pr-field)] p-3">
        <span aria-hidden="true" className="pr-chip shrink-0 px-2 py-1 text-xs font-medium tabular-nums">{state.completed} / {state.total}</span>
        <p role="status" className="min-w-0 text-sm leading-relaxed text-[color:var(--pr-text)]">{reviewing
          ? `1 of ${state.total} images is ready. The other ${state.remaining} ${state.remaining === 1 ? 'has' : 'have'} not started.`
          : `Only the first of ${state.total} images is generated now. The rest waits for your approval.`}</p>
      </div>
      <p className="text-[13px] leading-relaxed text-[color:var(--pr-muted)]">{reviewing
        ? 'Continue with the same ideas and settings, or stop here and edit your prompt. The first image stays in the gallery.'
        : 'The first image may still finish after you stop. Stopping keeps the rest from being sent.'}</p>
      <div className="flex flex-wrap gap-2 border-t border-[color:var(--pr-line)] pt-4">
        {reviewing && <button type="button" disabled={!loaded || !state.canApprove} onClick={() => { if (loaded && state.canApprove) onApprove(); }}
          className="pr-primary inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal-300 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:flex-auto">
          Generate the other {state.remaining} <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
        </button>}
        <button type="button" onClick={onStop}
          className="pr-secondary min-h-11 w-full px-5 py-2.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal-300 sm:w-auto">Stop here</button>
      </div>
    </div>
  </section>;
};
