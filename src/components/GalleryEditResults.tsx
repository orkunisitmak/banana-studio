import React from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { GeneratedMedia } from '../types';
import { getEditJobProgress } from '../lib/gallery/galleryEditJobs';

const TILE_CLASS = 'relative block h-20 w-[6.5rem] shrink-0 overflow-hidden rounded-2xl border-2 border-transparent bg-[var(--pr-field)] transition-colors enabled:hover:border-royal-400 aria-pressed:border-royal-200 aria-pressed:ring-1 aria-pressed:ring-royal-300';
const CAPTION_CLASS = 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-royal-950 via-royal-950/80 to-transparent px-2 pb-1.5 pt-4 text-left text-[11px] font-medium text-white';

export const GalleryEditResults: React.FC<{
  source: GeneratedMedia;
  jobs: GeneratedMedia[];
  selectedId?: string;
  onSelect: (id?: string) => void;
}> = ({ source, jobs, selectedId, onSelect }) => {
  if (!jobs.length) return null;
  let pending = 0;
  let ready = 0;
  let failed = 0;
  let firstError = '';
  let localOnly = false;
  const tiles = jobs.map((job, index) => {
    const progress = getEditJobProgress(job);
    const selectable = !progress.pending && !progress.failed && !!job.url;
    if (progress.pending) pending++;
    else if (progress.failed) {
      if (!failed) firstError = job.error || 'An edit failed. Your source and selections are unchanged.';
      failed++;
    } else if (selectable) ready++;
    if (job.syncStatus === 'local-only') localOnly = true;

    return <div key={job.id} className="relative shrink-0">
      <button type="button" onClick={() => selectable && onSelect(job.id)} disabled={!selectable} aria-label={`View edit result ${index + 1}`} aria-pressed={selectedId === job.id}
        title={progress.failed ? job.error || 'Image edit failed' : job.prompt} className={TILE_CLASS}>
        {selectable ? <>
          <img src={job.thumbnailUrl || job.url} alt={`Edit ${index + 1}`} loading="lazy" className="h-full w-full object-cover" />
          <span className={CAPTION_CLASS}>Edit {index + 1}</span>
        </> : <span className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-1 text-xs font-medium tabular-nums ${progress.failed ? 'bg-red-400/10 text-red-200' : 'text-royal-200'}`}>
          {progress.pending ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <AlertCircle className="h-4 w-4" />}
          {progress.failed ? 'Failed' : !progress.pending ? 'Unavailable' : progress.percent == null ? 'Generating…' : `${progress.estimated ? 'Est. ' : ''}${progress.percent}%`}
        </span>}
      </button>
      {progress.pending && <div role="progressbar" aria-label={`Edit ${index + 1} ${progress.estimated ? 'estimated ' : ''}progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} aria-valuetext={progress.percent == null ? 'Generating' : `${progress.estimated ? 'Estimated ' : ''}${progress.percent}%`} title={progress.estimated ? 'Estimated progress. The provider does not report a completion percentage.' : undefined} className="absolute inset-x-3 bottom-2 h-1 overflow-hidden rounded-full bg-royal-200/15">
        <div className={`h-full rounded-full bg-royal-400 motion-safe:transition-[width] ${progress.percent == null ? 'motion-safe:animate-pulse' : ''}`} style={{ width: `${progress.percent ?? 35}%` }} />
      </div>}
    </div>;
  });

  return <section aria-label="Edit results" className="pr-panel min-w-0 space-y-2 p-3 text-xs leading-relaxed [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="pr-title text-base">Edit results <span className="ml-1 text-xs font-normal tabular-nums tracking-normal text-[var(--pr-muted)]">{ready} ready{failed > 0 ? ` · ${failed} failed` : ''}</span></h4>
      {(pending > 0 || ready > 0) && <span role="status" className="flex items-center gap-1.5 text-royal-200">
        {pending ? <><Loader2 className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" />{pending} generating in background</> : <><Check className="h-3.5 w-3.5 shrink-0" />{localOnly ? 'Available in gallery' : 'Saved in gallery'}</>}
      </span>}
    </div>
    <div className="flex min-w-0 gap-2.5 overflow-x-auto overscroll-x-contain rounded-2xl p-1.5" role="group" aria-label="Source and edited images" tabIndex={0}>
      <button type="button" onClick={() => onSelect()} aria-label="View edit source" aria-pressed={!selectedId} className={TILE_CLASS}>
        <img src={source.thumbnailUrl || source.url} alt="Edit source" className="h-full w-full object-cover" />
        <span className={CAPTION_CLASS}>Source</span>
      </button>
      {tiles}
    </div>
    {failed > 0 && <p className="rounded-xl bg-red-400/10 px-3 py-2 text-red-200" role="alert">{firstError}</p>}
    {localOnly && <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-amber-200" role="status">An image is available locally; its cloud save needs to sync. Keep this browser’s data until it has synced.</p>}
    {pending > 0 && <p className="text-[var(--pr-muted)]">You can keep editing or close this window. Results also appear in the gallery.</p>}
  </section>;
};
