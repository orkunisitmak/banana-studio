import React from 'react';
import { Clock, RotateCcw, X, Image as ImageIcon, Layers, AlertCircle, Film } from 'lucide-react';
import { GeneratedImage, getImageModelLabel, getVideoModelLabel } from '../types';
import { PROVIDER_LABELS } from '../lib/providers';
import { calculateOpenAIImageCost, getImageOutputRatio, getImageResolutionLabel, isStoredOpenAIImageModel } from '../lib/images/openaiImage';
import { getHappyWanLabel, getHappyWanMode, HAPPY_WAN_MODE_LABELS, HAPPY_WAN_MODEL, parseHappyWanEndpoint, resolveHappyWanTier } from '../lib/video/happyWan';
import { readReferencePrompt } from '../lib/references/dynamicReferences';

const historyTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const PAGE_SIZE = 48;
const LOAD_MORE_THRESHOLD = 800; // pixels from bottom to show more, as in the gallery grid

const openHistory = (dialog: HTMLDialogElement | null) => {
  if (!dialog) return;
  dialog.showModal();
  return () => dialog.close();
};

const HistoryPreview: React.FC<{ img: GeneratedImage }> = ({ img }) => {
  const [failedPoster, setFailedPoster] = React.useState<string>();
  const [failedSource, setFailedSource] = React.useState<string>();
  if (img.status === 'failed') return (
    <span className="flex flex-col items-center gap-1 text-xs text-red-300">
      <AlertCircle aria-hidden="true" size={20} /><span title={img.error || 'Generation failed'}>Failed</span>
    </span>
  );
  if (!img.thumbnailUrl && !img.url) return (
    <span title="Still being generated" className="flex flex-col items-center gap-1 text-[11px] text-royal-200">
      <Clock aria-hidden="true" size={20} />Processing
    </span>
  );
  const poster = img.thumbnailUrl !== failedPoster ? img.thumbnailUrl : undefined;
  if (poster) return <img src={poster} loading="lazy" decoding="async" alt="Thumbnail" className="size-full object-cover" onError={() => setFailedPoster(poster)} />;
  if (!img.url || failedPoster === img.url || failedSource === img.url) return <AlertCircle size={20} aria-label="Thumbnail unavailable" />;
  if (img.mediaType === 'video') return (
    <video src={`${img.url}#t=0.1`} preload="metadata" muted playsInline aria-label="Video thumbnail" className="size-full object-cover" onError={() => setFailedSource(img.url)} />
  );
  return <img src={img.url} loading="lazy" decoding="async" alt="Thumbnail" className="size-full object-cover" onError={() => setFailedSource(img.url)} />;
};

const HistoryPrompt: React.FC<{ text: string }> = ({ text }) => {
  const [expanded, setExpanded] = React.useState(false);
  const long = text.length > 90 || text.includes('\n');
  return <div className="min-w-0 flex-1">
    <p className={`whitespace-pre-wrap text-sm leading-5 text-white [overflow-wrap:anywhere] ${long && !expanded ? 'line-clamp-3' : ''}`}>{text}</p>
    {long && <button type="button" aria-expanded={expanded} className="min-h-9 rounded-lg text-xs font-medium text-royal-200 hover:underline" onClick={() => setExpanded(current => !current)}>
      {expanded ? 'Show less' : 'Full prompt'}
    </button>}
  </div>;
};

const historyCost = (img: GeneratedImage): { label: string; value: string } | undefined => {
  const cost = img.generationCost;
  if (img.mediaType !== 'video' && isStoredOpenAIImageModel(img.imageModel) && (!img.generationProvider || img.generationProvider === 'openai')
    && cost?.source !== 'provider_actual' && cost?.source !== 'provider_usage') {
    const usage = calculateOpenAIImageCost(img.openaiUsage);
    if (usage != null) return { label: 'Usage cost', value: `$${usage.toFixed(4)}` };
  }
  if (!cost || !Number.isFinite(cost.usd) || cost.usd < 0) return;
  const label = cost.source === 'provider_actual' ? 'Actual cost' : cost.source === 'provider_usage' ? 'Usage cost'
    : cost.source === 'provider_reserved' ? 'Reserved' : 'Est. cost';
  return { label, value: `$${cost.usd.toFixed(4)}` };
};

const modelLabel = (img: GeneratedImage) => {
  if (img.mediaType !== 'video') return img.imageModel && getImageModelLabel(img.imageModel);
  if (img.videoModel === 'seedance-2.5' && img.generationProvider === 'evolink') return 'Seedance 2.5 Relaxed';
  if (img.videoModel === HAPPY_WAN_MODEL) return getHappyWanLabel(resolveHappyWanTier(img.happyWanOptions, img.falEndpoint));
  return img.videoModel && getVideoModelLabel(img.videoModel);
};

interface HistoryPanelProps {
  images: GeneratedImage[];
  onSelect: (image: GeneratedImage) => void;
  isOpen: boolean;
  onClose: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  images,
  onSelect,
  isOpen,
  onClose,
}) => {
  const [shownCount, setShownCount] = React.useState(PAGE_SIZE);
  React.useEffect(() => { if (!isOpen) setShownCount(PAGE_SIZE); }, [isOpen]);
  const showMore = () => setShownCount(count => count + PAGE_SIZE);
  // "Show more" is the way on for a screen reader, which reads without scrolling. Continue from
  // the first added item: the button itself can be gone, or far below it.
  const list = React.useRef<HTMLOListElement>(null);
  const firstAdded = React.useRef<number | null>(null);
  React.useEffect(() => {
    const item = firstAdded.current !== null && list.current?.children[firstAdded.current];
    firstAdded.current = null;
    if (!(item instanceof HTMLElement)) return;
    item.tabIndex = -1;
    item.focus();
  }, [shownCount]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.key !== 'Escape') return;
      if (document.querySelector('[aria-modal="true"]:not(#history-panel), dialog[open]:not(#history-panel)')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <dialog id="history-panel" ref={openHistory} role="dialog" aria-modal="true" aria-labelledby="history-title"
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))] text-[var(--pr-text)] backdrop:bg-[#020716]/65 backdrop:backdrop-blur-sm sm:p-5"
      onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="pr-popover ml-auto flex h-full w-full max-w-[27rem] flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--pr-line)] px-4 py-3 sm:p-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Clock aria-hidden="true" size={21} className="text-royal-300" />
            <h2 id="history-title" className="pr-title text-2xl sm:text-3xl">History</h2>
            <span className="self-start text-xs tabular-nums text-royal-200">{images.length.toLocaleString()}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close history" title="Close history" className="pr-icon grid size-11 shrink-0 place-items-center"><X size={19} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-py-3 p-2.5 sm:p-4" onScroll={({ currentTarget: view }) => {
          if (shownCount < images.length && view.scrollHeight - view.scrollTop - view.clientHeight < LOAD_MORE_THRESHOLD) showMore();
        }}>
          {images.length === 0 ? (
            <div className="pr-empty flex min-h-52 flex-col items-center justify-center gap-2 px-4 py-8 text-center text-sm text-[var(--pr-muted)]">
              <Layers aria-hidden="true" size={28} className="mb-1 text-royal-300" />
              <p className="pr-title text-lg text-white">No history yet.</p>
              <p>Generated images and videos will appear here.</p>
            </div>
          ) : <>
            <ol ref={list} className="space-y-3">
              {images.slice(0, shownCount).map((img, index) => {
                const video = img.mediaType === 'video';
                const duration = img.videoOutputDuration ?? img.videoDuration;
                const model = modelLabel(img);
                const cost = historyCost(img);
                const references = img.referenceImages?.length || (video ? img.videoReferenceImageIds : img.imageGenerationReferenceIds)?.length || 0;
                const sourceRatio = img.videoOperation === 'edit' || img.videoOperation === 'extend';
                return (
                  <li key={img.id} aria-setsize={images.length} aria-posinset={index + 1} className="rounded-[20px] border border-[var(--pr-line)] bg-gradient-to-br from-white/[0.07] to-royal-950/25 p-3 focus-within:border-royal-300/60 sm:p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5 text-xs text-[var(--pr-muted)]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-royal-100">
                        {video ? <Film size={14} aria-hidden="true" /> : <ImageIcon size={14} aria-hidden="true" />}
                        {video ? 'Video' : 'Image'}{video && duration != null && duration > 0 && ` · ${duration}s`}
                      </span>
                      {img.createdAt > 0 && <time dateTime={new Date(img.createdAt).toISOString()}>{historyTime.format(img.createdAt)}</time>}
                    </div>
                    <div className="flex items-start gap-3">
                      <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-[var(--pr-field)] text-royal-200 sm:size-24">
                        <HistoryPreview img={img} />
                      </div>
                      <HistoryPrompt text={readReferencePrompt(img.prompt || img.originalPrompt || '', img.referenceImages) || (video ? 'Untitled video' : 'Untitled image')} />
                    </div>
                    {img.status === 'failed' && img.error && <p className="mt-2 text-xs leading-5 text-red-300 [overflow-wrap:anywhere]">{img.error}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-[var(--pr-muted)] [overflow-wrap:anywhere]">
                      {model && <span className="max-w-full rounded-full border border-royal-300/25 bg-royal-500/15 px-2.5 py-1 font-medium text-royal-100">{model}</span>}
                      {img.generationProvider && <span className="pr-chip">{PROVIDER_LABELS[img.generationProvider]}</span>}
                      {video && img.videoModel === HAPPY_WAN_MODEL && (
                        <span className="pr-chip">{HAPPY_WAN_MODE_LABELS[
                          parseHappyWanEndpoint(img.falEndpoint)?.mode ?? getHappyWanMode({
                            videoOperation: img.videoOperation || 'generate',
                            referenceImages: img.referenceImages || [],
                            referenceVideos: img.referenceVideos || [],
                            referenceAudios: img.referenceAudios || [],
                          })
                        ]}</span>
                      )}
                      <span className="pr-chip font-mono">{video ? img.videoQuality || img.resolution : getImageResolutionLabel(img)}</span>
                      <span className="pr-chip font-mono">{video ? (sourceRatio ? 'Source' : img.videoAspectRatio || img.aspectRatio) : getImageOutputRatio(img.imageOutputSize || img.imageRequestedSize) || img.aspectRatio}</span>
                      {!!img.seedreamResult?.images.length && <span className="pr-chip">{img.seedreamResult.images.length} {img.seedreamResult.layers ? 'layers' : 'images'}</span>}
                      {img.nanoBanana3Result && (img.nanoBanana3Result.images.length > 1 || img.nanoBanana3Result.svg) && (
                        <span className="pr-chip">
                          {img.nanoBanana3Result.isLayers
                            ? `${img.nanoBanana3Result.images.length} layers`
                            : img.nanoBanana3Result.mode === 'segment'
                              ? `${img.nanoBanana3Result.images.length} cutouts`
                              : img.nanoBanana3Result.svg
                                ? 'SVG'
                                : `${img.nanoBanana3Result.images.length} images`}
                        </span>
                      )}
                      {references > 0 && <span className="pr-chip inline-flex items-center gap-1">
                        {references > 1 ? <Layers size={13} aria-hidden="true" /> : <ImageIcon size={13} aria-hidden="true" />}
                        {references}<span className="sr-only"> reference images</span>
                      </span>}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--pr-line)] pt-3">
                      {cost && <div className="flex flex-col gap-0.5 text-xs text-[var(--pr-muted)]">
                        <span>{cost.label}</span>
                        <span className="text-sm font-medium tabular-nums text-white">{cost.value}</span>
                        {img.generationCost?.credits != null && <span>{img.generationCost.credits.toFixed(1)} credits</span>}
                      </div>}
                      <button type="button" onClick={() => onSelect(img)} className="pr-primary flex min-h-11 min-w-[8.5rem] flex-1 items-center justify-center gap-2 px-3 py-2 text-sm font-medium">
                        <RotateCcw aria-hidden="true" size={15} /> Use Settings
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {shownCount < images.length && <button type="button" onClick={() => { firstAdded.current = shownCount; showMore(); }}
              className="pr-secondary mx-auto mt-3 block min-h-11 px-5 text-sm">Show more ({(images.length - shownCount).toLocaleString()})</button>}
          </>}
        </div>
      </section>
    </dialog>
  );
};
