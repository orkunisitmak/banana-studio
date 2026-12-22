import React from 'react';
import { ArrowLeft, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import { TEXT_MODEL_OPTIONS, type GeneratedMedia } from '../types';
import { normalizePromptPreparation } from '../lib/prompts/promptPreparation';
import { getRecordedImageEditDetails } from './recordedGenerationDetails';

const ACTION_LABELS = { enhance: 'Enhance', brainstorm: 'Brainstorm', variation: 'Variation' };
const settingLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

export const PromptPreparationDetails: React.FC<{ media: GeneratedMedia }> = ({ media }) => {
  const preparation = normalizePromptPreparation(media.promptPreparation);
  if (!preparation && media.originalPrompt == null) return null;
  const modelLabel = preparation && TEXT_MODEL_OPTIONS.find(option => option.value === preparation.model)?.label;
  return (
    <section aria-label="Prompt preparation" data-prompt-preparation className="min-w-0 space-y-3 border-t border-[var(--pr-line)] pt-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-medium text-gray-50">
          <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-300" />Prompt preparation
        </h4>
        {preparation && <span className="pr-chip px-2.5 py-1 text-xs">{ACTION_LABELS[preparation.action]}</span>}
      </div>
      <dl>
        <dt className="pr-label">Text model:</dt>
        <dd className="mt-1 text-sm font-medium text-gray-50">
          {preparation ? modelLabel || preparation.model : 'Not recorded'}
          {preparation && modelLabel && <code className="mt-0.5 block font-mono text-xs font-normal leading-5 text-gray-300">{preparation.model}</code>}
        </dd>
      </dl>
      {preparation && (preparation.reasoningEffort || preparation.thinkingLevel) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-royal-200">
          {preparation.reasoningEffort && <span>Reasoning: {settingLabel(preparation.reasoningEffort)}</span>}
          {preparation.thinkingLevel && <span>Thinking: {settingLabel(preparation.thinkingLevel)}</span>}
        </div>
      )}
    </section>
  );
};

export const ImageEditDetails: React.FC<{
  media: GeneratedMedia;
  images: readonly GeneratedMedia[];
  onOpenSource?: (id: string) => void;
}> = ({ media, images, onOpenSource }) => {
  const details = getRecordedImageEditDetails(media, images);
  if (!details) return null;
  const masks = details.layers.filter(layer => layer.tool === 'mask').length;
  const rectangles = details.layers.length - masks;
  const tools = [masks ? `${masks} ${masks === 1 ? 'mask' : 'masks'}` : '', rectangles ? `${rectangles} ${rectangles === 1 ? 'rectangle' : 'rectangles'}` : ''].filter(Boolean).join(' · ');
  return (
    <section aria-label="Image edit details" data-image-edit-details className="min-w-0 space-y-3 border-t border-[var(--pr-line)] pt-4 [overflow-wrap:anywhere]">
      <h4 className="flex items-center gap-2 text-sm font-medium text-gray-50">
        <Layers aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-300" />Image edit
      </h4>
      <figure className="space-y-2">
        <figcaption className="flex flex-wrap items-center justify-between gap-2">
          <span className="pr-label">Edit source</span>
          {details.source && onOpenSource && (
            <button type="button" aria-label="View edit source image" onClick={() => onOpenSource(details.source!.id)}
              className="pr-secondary inline-flex min-h-9 items-center gap-1.5 px-3 py-1.5 text-xs font-medium">
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />View source image
            </button>
          )}
        </figcaption>
        {details.sourcePreviewUrl ? (
          <div className="flex justify-center overflow-hidden rounded-2xl border border-[var(--pr-line)] bg-gray-950/60">
            <div className="relative min-w-0 max-w-full">
              <img src={details.sourcePreviewUrl} alt="Original edit source" loading="lazy" decoding="async" className="block h-auto max-h-[min(40dvh,18rem)] w-auto max-w-full" />
              {details.layers.length > 0 && (
                <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" role="img" aria-label={`Saved edit selection (${details.layers.length} ${details.layers.length === 1 ? 'layer' : 'layers'})`}>
                  <title>Saved edit selection</title>
                  <g fill="#a3e635" fillOpacity="0.26" stroke="#a3e635" strokeWidth="1.5">
                    {details.layers.map(layer => layer.points ? (
                      <polygon key={layer.id} data-edit-layer-id={layer.id} vectorEffect="non-scaling-stroke" points={layer.points.map(point => `${Number((point.x * 1000).toFixed(3))},${Number((point.y * 1000).toFixed(3))}`).join(' ')} />
                    ) : (
                      <rect key={layer.id} data-edit-layer-id={layer.id} vectorEffect="non-scaling-stroke" x={layer.x * 1000} y={layer.y * 1000} width={layer.width * 1000} height={layer.height * 1000} />
                    ))}
                  </g>
                </svg>
              )}
            </div>
          </div>
        ) : <div className="rounded-2xl border border-[var(--pr-line)] bg-gray-900/60 p-3 text-[13px] text-gray-300">Source preview unavailable</div>}
        {!details.source && details.sourceId && <p className="text-xs leading-5 text-gray-300">Source image is unavailable in this gallery</p>}
      </figure>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-3 text-[13px] leading-5 text-gray-50 [&_dd]:mt-1">
        <div>
          <dt className="pr-label">Source canvas</dt>
          <dd className="tabular-nums">{details.sourceSize ? `${details.sourceSize.width} × ${details.sourceSize.height}` : 'Unavailable'}</dd>
        </div>
        <div>
          <dt className="pr-label">Selection</dt>
          <dd>{details.layers.length ? `${details.layers.length} ${details.layers.length === 1 ? 'layer' : 'layers'} · ${tools}` : details.sourceReference?.editScope === 'image' ? 'Whole image' : 'Not recorded'}</dd>
        </div>
        {media.imageEditMarkup === true && (
          <div>
            <dt className="pr-label">Provider guidance</dt>
            <dd>Marked edit boundary</dd>
          </div>
        )}
        <div>
          <dt className="pr-label">Outside selection</dt>
          <dd className={details.preservedOutsideRegion ? 'flex items-start gap-1.5 text-emerald-300' : undefined}>
            {details.preservedOutsideRegion && <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />}
            {details.preservedOutsideRegion ? 'Preserved from source' : details.sourceReference?.editScope === 'image' ? 'Not applicable' : 'Not confirmed'}
          </dd>
        </div>
      </dl>
      {details.layers.length > 0 && (
        <ol aria-label="Saved edit layers" className="flex flex-wrap gap-1.5">
          {details.layers.map((layer, index) => <li key={layer.id} className="pr-chip px-2.5 py-1 text-xs tabular-nums">{index + 1} · {layer.tool === 'mask' ? 'Mask' : 'Rectangle'}</li>)}
        </ol>
      )}
      {details.originalRequest && (
        <div className="space-y-2">
          <h4 className="pr-label">Original edit request</h4>
          <div tabIndex={0} role="region" aria-label="Original edit request" className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-[var(--pr-line)] bg-gray-900/60 p-3 text-sm leading-relaxed text-gray-100">{details.originalRequest}</div>
        </div>
      )}
    </section>
  );
};
