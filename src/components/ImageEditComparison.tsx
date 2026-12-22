import React, { useCallback, useEffect, useState } from 'react';
import { Columns2, Link2, Maximize, Minus, Plus } from 'lucide-react';
import type { GeneratedMedia } from '../types';
import { getGalleryAspectRatio } from './galleryPresentation';
import { FIT_VIEWPORT, zoomViewport, type CompareViewport } from './imageComparison';
import { CompareStage, type Dimensions, type RefreshComparisonSource } from './ImageComparisonStage';
import { imageComparisonStageStyles } from './imageCompareStyles';

interface ImageEditComparisonProps {
  source: GeneratedMedia;
  result: GeneratedMedia;
  refreshSource?: RefreshComparisonSource;
  expanded?: boolean;
  fill?: boolean;
  normalResult?: React.ReactNode;
}

const currentSource: RefreshComparisonSource = async media => media.url;
const zoomButton = 'pr-icon grid h-8 w-8 shrink-0 place-items-center focus-visible:ring-2 focus-visible:ring-[var(--pr-focus)] disabled:opacity-40 sm:h-9 sm:w-9';
const editLabels = ['Edited', 'Source'] as const;
const editRevealText = (value: number) => `${Math.round(value)}% source, ${100 - Math.round(value)}% edited image`;

// Keep labels clear of the divider's full-height touch target, even at 0% and 100%.
const comparisonLegend = <div className="grid shrink-0 grid-cols-2 items-center gap-x-3 gap-y-1.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
  <span className="pr-chip inline-flex items-center gap-2 justify-self-start px-3 py-1 text-xs font-medium">
    <span aria-hidden="true" className="h-2 w-2 rounded-full border border-current" />{editLabels[1]}
  </span>
  <span className="pr-chip inline-flex items-center gap-2 justify-self-end px-3 py-1 text-xs font-medium text-royal-200 sm:col-start-3">
    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-royal-400" />{editLabels[0]}
  </span>
  <p className="col-span-2 text-center text-xs leading-relaxed text-[color:var(--pr-muted)] sm:col-span-1 sm:col-start-2 sm:row-start-1">Drag the divider to compare. Scroll or pinch to zoom both images.</p>
</div>;

/** Use the gallery's slider stage with a fixed before/after pair, in place. */
export const ImageEditComparison: React.FC<ImageEditComparisonProps> = ({ source, result, refreshSource = currentSource, expanded = false, fill = false, normalResult }) => {
  const [comparing, setComparing] = useState(false);
  const [split, setSplit] = useState(50);
  const [viewport, setViewport] = useState<CompareViewport>(FIT_VIEWPORT);
  const [dimensions, setDimensions] = useState<Record<string, Dimensions>>({});
  useEffect(() => {
    setSplit(50); setViewport(FIT_VIEWPORT);
    setDimensions(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => id === source.id || id === result.id)));
  }, [source.id, result.id]);
  const onDimensions = useCallback((id: string, value: Dimensions) => {
    if (value.width <= 0 || value.height <= 0) return;
    setDimensions(previous => previous[id]?.width === value.width && previous[id]?.height === value.height && previous[id]?.source === value.source
      ? previous : { ...previous, [id]: value });
  }, []);
  const detected = dimensions[source.id];
  const ratio = getGalleryAspectRatio(source, detected ? detected.width / detected.height : undefined);
  const heightClass = expanded ? 'max-h-[calc(100dvh-130px)] md:max-h-[calc(100dvh-150px)]' : 'max-h-[65dvh] md:max-h-[calc(100dvh-170px)]';

  return <div className={`edit-image-comparison w-full min-w-0 ${fill ? 'flex min-h-0 flex-col gap-2.5 md:flex-1 md:self-stretch' : 'space-y-3'}`} data-image-edit-comparison onClick={event => event.stopPropagation()}
    onTouchStart={comparing ? event => event.stopPropagation() : undefined}
    onTouchMove={comparing ? event => event.stopPropagation() : undefined}
    onTouchEnd={comparing ? event => event.stopPropagation() : undefined}>
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-3">
      {comparing && <div role="group" aria-label="Edit comparison zoom" className="mr-auto flex items-center gap-0.5 rounded-full border border-[color:var(--pr-line)] bg-[var(--pr-field)] p-0.5 sm:gap-1">
        <button type="button" aria-label="Zoom edit comparison out" className={zoomButton} disabled={viewport.zoom <= 1} onClick={() => setViewport(value => zoomViewport(value, value.zoom / 1.25))}><Minus aria-hidden="true" className="h-4 w-4" /></button>
        <output aria-label="Zoom level" aria-live="off" className="flex min-w-10 items-center justify-center gap-1 text-xs font-medium tabular-nums text-[color:var(--pr-text)] sm:px-1">
          <Link2 aria-hidden="true" className="hidden h-3.5 w-3.5 text-royal-300 sm:block" />{Math.round(viewport.zoom * 100)}%
        </output>
        <button type="button" aria-label="Zoom edit comparison in" className={zoomButton} disabled={viewport.zoom >= 8} onClick={() => setViewport(value => zoomViewport(value, value.zoom * 1.25))}><Plus aria-hidden="true" className="h-4 w-4" /></button>
        <button type="button" aria-label="Fit edit comparison" title="Fit both images" className={zoomButton} onClick={() => setViewport(FIT_VIEWPORT)}><Maximize aria-hidden="true" className="h-4 w-4" /></button>
      </div>}
      <button type="button" role="switch" aria-label="Compare with source" aria-checked={comparing}
        onClick={() => { setComparing(value => !value); setSplit(50); setViewport(FIT_VIEWPORT); }}
        className="pr-secondary pr-choice group/comparison inline-flex min-h-10 items-center justify-center gap-1.5 px-2.5 text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--pr-focus)] sm:gap-2 sm:px-3.5">
        <Columns2 aria-hidden="true" className="hidden h-4 w-4 sm:block" />Comparison
        <span aria-hidden="true" className="flex h-[18px] w-8 shrink-0 rounded-full bg-gray-600 p-0.5 ring-1 ring-inset ring-white/20 group-aria-checked/comparison:bg-royal-600">
          <span className="h-3.5 w-3.5 rounded-full bg-white shadow-sm motion-safe:transition-transform group-aria-checked/comparison:translate-x-3.5" />
        </span>
      </button>
    </div>
    {comparing ? <>
      <style>{imageComparisonStageStyles}</style>
      <div className={`relative w-full shrink-0 rounded-[var(--pr-radius)] bg-[var(--pr-field)] ring-1 ring-inset ring-[var(--pr-line)] [&_.cmp-stage]:rounded-2xl ${heightClass} ${fill ? 'md:min-h-32 md:flex-1 md:shrink' : ''}`} style={{ aspectRatio: ratio }} data-edit-comparison-slider>
        <CompareStage media={[result, source]} ratio={ratio} viewport={viewport} setViewport={setViewport}
          view="slider" split={split} setSplit={setSplit} onDimensions={onDimensions} refreshSource={refreshSource}
          canvasLabel="Source and edited image comparison" revealLabel="Compare source and edited image"
          imageLabels={editLabels} revealValueText={editRevealText} />
      </div>
      {comparisonLegend}
    </> : <div className={fill ? 'flex min-h-0 w-full items-center justify-center md:flex-1' : undefined}>{normalResult || <div className="flex items-center justify-center"><img src={result.url} alt={result.prompt || 'Edited image'} className={`h-auto ${heightClass} max-w-full rounded-[var(--pr-radius)] object-contain`} /></div>}</div>}
  </div>;
};
