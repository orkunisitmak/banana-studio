import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, FileImage, Layers, Ratio, RotateCcw, Scan, SlidersHorizontal, Upload, X } from 'lucide-react';
import {
  DEFAULT_NANO_BANANA_3_OPTIONS,
  NANO_BANANA_3_ASPECT_RATIOS,
  NANO_BANANA_3_BACKGROUNDS,
  NANO_BANANA_3_MAX_IMAGES,
  NANO_BANANA_3_MAX_LAYERS,
  NANO_BANANA_3_MAX_MEDIA_BYTES,
  NANO_BANANA_3_MAX_OBJECTS,
  NANO_BANANA_3_MIN_LAYERS,
  NANO_BANANA_3_MODE_LABELS,
  NANO_BANANA_3_OUTPUT_FORMATS,
  NANO_BANANA_3_PERCEPTION_TASKS,
  NANO_BANANA_3_PLACEMENTS,
  NANO_BANANA_3_RESOLUTIONS,
  NANO_BANANA_3_SAFETY_TOLERANCES,
  NANO_BANANA_3_THINKING_LEVELS,
  type NanoBanana3Options,
  type NanoBanana3PerceptionTask,
} from '../lib/images/nanoBanana3';
import { uploadBlobToPublicUrl } from '../services/storageService';
import { Dropdown } from './ControlDropdown';

const controlClass = 'pr-field flex min-h-[42px] max-w-full min-w-0 shrink-0 items-center gap-2 pl-3 pr-1 text-xs';
const inlineInputClass = 'min-w-0 flex-1 bg-transparent py-2 text-base text-white placeholder:text-gray-400 sm:text-sm';
const fieldClass = 'pr-field block min-h-11 w-full min-w-0 max-w-full px-3 py-2 text-base sm:text-sm';
const uploadClass = 'pr-secondary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 text-xs font-medium disabled:opacity-50';
const checkRowClass = 'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-sm leading-5 hover:bg-royal-300/10';
const checkboxClass = 'h-4 w-4 shrink-0 accent-royal-600';

const ASPECT_RATIO_LABELS: Record<string, string> = {
  auto: 'Auto',
  '21:9': '21:9 Cinema',
  '16:9': '16:9 Wide',
  '3:2': '3:2 Photo',
  '4:3': '4:3 Classic',
  '5:4': '5:4 Print',
  '1:1': '1:1 Square',
  '4:5': '4:5 Portrait',
  '3:4': '3:4 Vertical',
  '2:3': '2:3 Tall',
  '9:16': '9:16 Reels',
  '4:1': '4:1 Banner',
  '1:4': '1:4 Strip',
  '8:1': '8:1 Panorama',
  '1:8': '1:8 Skyscraper',
};

const THINKING_LABELS: Record<string, string> = {
  minimal: 'Minimal',
  medium: 'Medium',
  high: 'High',
};

const PERCEPTION_LABELS: Record<NanoBanana3PerceptionTask, string> = {
  instance_segmentation: 'Instance Seg',
  metric_depth: 'Metric Depth',
  surface_normals: 'Surface Normals',
};

const SAFETY_LABELS: Record<string, string> = {
  '1': '1 (Strictest)',
  '2': '2 (Strict)',
  '3': '3 (Moderate)',
  '4': '4 (Default)',
  '5': '5 (Relaxed)',
  '6': '6 (Most Permissive)',
};

export function NanoBanana3Settings({
  options,
  draft,
  referenceCount,
  onChange,
}: {
  options: NanoBanana3Options;
  /** Identity of the draft that owns an upload. */
  draft?: object;
  referenceCount: number;
  onChange: (patch: Partial<NanoBanana3Options>) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'video' | 'pdf' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadRef = useRef<object | null>(null);
  // A file still uploading for a cleared or replaced draft, or another model, no longer belongs here.
  useLayoutEffect(() => () => {
    uploadRef.current = null;
    setUploadingMedia(null);
    setUploadError(null);
  }, [draft]);
  const advancedButtonRef = useRef<HTMLButtonElement>(null);
  const advancedPanelRef = useRef<HTMLDivElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const [panelPos, setPanelPos] = useState<React.CSSProperties>({});

  const closeParameters = () => {
    setAdvancedOpen(false);
    advancedButtonRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const button = advancedButtonRef.current;
    const panel = advancedPanelRef.current;
    if (!advancedOpen || !button || !panel) return;

    const viewport = window.visualViewport;
    const updatePosition = (event?: Event) => {
      if (event?.target instanceof Node && panel.contains(event.target)) return;
      const rect = button.getBoundingClientRect();
      // Folding the prompt box hides the button; its panel goes with it.
      if (!rect.width) { setAdvancedOpen(false); return; }
      const margin = 12;
      const left = (viewport?.offsetLeft ?? 0) + margin;
      const top = (viewport?.offsetTop ?? 0) + margin;
      const availableWidth = (viewport?.width ?? window.innerWidth) - margin * 2;
      const availableHeight = (viewport?.height ?? window.innerHeight) - margin * 2;
      const width = Math.min(448, availableWidth);
      const above = rect.top - top - 8;
      const below = top + availableHeight - rect.bottom - 8;
      // Use the full visible area on phones and when the keyboard crowds the anchor.
      const anchored = availableWidth >= 600 && Math.max(above, below) >= 400 &&
        rect.bottom >= top && rect.top <= top + availableHeight;
      const alignAbove = above >= below;
      setPanelPos({
        width,
        left: anchored
          ? Math.max(left, Math.min(rect.left + (rect.width - width) / 2, left + availableWidth - width))
          : left + (availableWidth - width) / 2,
        top: anchored && !alignAbove ? rect.bottom + 8 : top,
        height: anchored ? Math.max(above, below) : availableHeight,
        justifyContent: !anchored ? 'center' : alignAbove ? 'flex-end' : 'flex-start',
      });
    };
    const handleOutside = (event: Event) => {
      const target = event.target as Node;
      if (!panel.contains(target) && !button.contains(target)) setAdvancedOpen(false);
    };
    updatePosition();
    panel.focus({ preventScroll: true });
    const observer = new ResizeObserver(() => updatePosition());
    observer.observe(button);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    viewport?.addEventListener('resize', updatePosition);
    viewport?.addEventListener('scroll', updatePosition);
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('focusin', handleOutside);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      viewport?.removeEventListener('resize', updatePosition);
      viewport?.removeEventListener('scroll', updatePosition);
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('focusin', handleOutside);
    };
  }, [advancedOpen]);

  const handleUploadAsset = async (kind: 'video' | 'pdf', input: HTMLInputElement) => {
    const file = input.files?.[0];
    // Clear now, so the same file can be picked again.
    input.value = '';
    if (!file) return;
    setUploadError(null);
    if (file.size > NANO_BANANA_3_MAX_MEDIA_BYTES) {
      setUploadError(`${kind === 'video' ? 'Video' : 'PDF'} must be at most 15 MB.`);
      return;
    }
    const upload = {};
    uploadRef.current = upload;
    setUploadingMedia(kind);
    try {
      const extension = kind === 'pdf' ? 'pdf' : /quicktime/i.test(file.type) || !file.type && /\.mov$/i.test(file.name) ? 'mov'
        : /webm/i.test(file.type) || !file.type && /\.webm$/i.test(file.name) ? 'webm' : 'mp4';
      const mimeType = file.type || { pdf: 'application/pdf', mov: 'video/quicktime', webm: 'video/webm', mp4: 'video/mp4' }[extension];
      const uploaded = await uploadBlobToPublicUrl(file, mimeType, kind === 'pdf' ? 'nb3_pdf' : 'nb3_video', extension);
      if (uploadRef.current !== upload) return;
      if (!uploaded) throw new Error(`Could not upload ${kind}.`);
      if (kind === 'video') onChange({ videoUrl: uploaded });
      else onChange({ pdfUrl: uploaded });
    } catch (error) {
      if (uploadRef.current === upload) setUploadError(error instanceof Error ? error.message : `Failed to upload ${kind}.`);
    } finally {
      if (uploadRef.current === upload) setUploadingMedia(null);
    }
  };

  const supportsFormatAndNum = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'video-to-image';
  const supportsBackground = options.mode === 'generate' || options.mode === 'edit';
  const supportsSystemPrompt = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'svg-layering' || options.mode === 'video-to-image';
  const supportsWebSearch = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'video-to-image';
  const supportsImageSearch = options.mode === 'generate' || options.mode === 'edit';

  return (
    <>
      <Dropdown
        label="Aspect Ratio"
        value={options.aspectRatio}
        options={NANO_BANANA_3_ASPECT_RATIOS.map(value => ({ value, label: ASPECT_RATIO_LABELS[value] || value }))}
        onSelect={aspectRatio => onChange({ aspectRatio })}
        icon={Ratio}
        compact
      />
      <Dropdown
        label="Resolution"
        value={options.resolution}
        options={NANO_BANANA_3_RESOLUTIONS.map(value => ({ value, label: value }))}
        onSelect={resolution => onChange({ resolution })}
        icon={Scan}
        compact
      />
      <Dropdown
        label="Thinking"
        value={options.thinkingLevel}
        options={NANO_BANANA_3_THINKING_LEVELS.map(value => ({ value, label: THINKING_LABELS[value] || value }))}
        onSelect={thinkingLevel => onChange({ thinkingLevel })}
        icon={Brain}
        compact
      />

      {supportsFormatAndNum && (
        <Dropdown
          label="Format"
          value={options.outputFormat}
          options={NANO_BANANA_3_OUTPUT_FORMATS.map(value => ({
            value,
            label: value.toUpperCase(),
            disabled: supportsBackground && options.background === 'transparent' && value !== 'png',
          }))}
          onSelect={outputFormat => onChange({ outputFormat })}
          icon={FileImage}
          compact
        />
      )}

      {supportsBackground && (
        <Dropdown
          label="Background"
          value={options.background}
          options={NANO_BANANA_3_BACKGROUNDS.map(value => ({
            value,
            label: value === 'auto' ? 'Auto bg' : value === 'opaque' ? 'Opaque' : 'Transparent (PNG)',
            disabled: value === 'transparent' && options.outputFormat !== 'png',
          }))}
          onSelect={background => onChange({ background })}
          compact
        />
      )}

      {options.mode === 'layer-decomposition' && (
        <Dropdown
          label="Layers"
          value={String(options.numLayers)}
          options={Array.from({ length: NANO_BANANA_3_MAX_LAYERS - NANO_BANANA_3_MIN_LAYERS + 1 }, (_, idx) => {
            const count = NANO_BANANA_3_MIN_LAYERS + idx;
            return { value: String(count), label: `${count} layers` };
          })}
          onSelect={val => onChange({ numLayers: Number(val) })}
          icon={Layers}
          compact
        />
      )}

      {options.mode === 'segment' && (
        <Dropdown
          label="Placement"
          value={options.placement}
          options={NANO_BANANA_3_PLACEMENTS.map(value => ({
            value,
            label: value === 'original' ? 'Original pos' : 'Centered',
          }))}
          onSelect={placement => onChange({ placement })}
          compact
        />
      )}

      {options.mode === 'dense-perception' && (
        <>
          <Dropdown
            label="Task"
            value={options.perceptionTask}
            options={NANO_BANANA_3_PERCEPTION_TASKS.map(value => ({
              value,
              label: PERCEPTION_LABELS[value],
            }))}
            onSelect={perceptionTask => onChange({ perceptionTask })}
            compact
          />
          {options.perceptionTask === 'instance_segmentation' && (
            <label className={`${controlClass} w-64`}>
              <span className="pr-label">Target</span>
              <input
                type="text"
                aria-label="Perception target"
                placeholder="All objects (optional)"
                value={options.perceptionTarget}
                maxLength={5000}
                onChange={e => onChange({ perceptionTarget: e.target.value })}
                className={inlineInputClass}
              />
            </label>
          )}
        </>
      )}

      {options.mode === 'video-to-image' && (
        <div className="w-80 min-w-0 max-w-full shrink-0 space-y-1.5">
          <div className={controlClass}>
            <span className="pr-label">Video</span>
            <input
              type="url"
              aria-label="Video URL"
              placeholder="YouTube or MP4 URL (≤15MB)"
              value={options.videoUrl}
              onChange={e => onChange({ videoUrl: e.target.value })}
              className={inlineInputClass}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*,.mp4,.mov,.webm"
              className="hidden"
              onChange={e => handleUploadAsset('video', e.target)}
            />
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              disabled={uploadingMedia !== null}
              aria-busy={uploadingMedia === 'video'}
              title="Upload video (≤15 MB)"
              aria-label="Upload video for Video to Image"
              className="pr-icon inline-flex h-9 w-9 shrink-0 items-center justify-center disabled:opacity-50"
            >
              <Upload aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          {uploadError && <p role="alert" className="text-xs text-red-300 [overflow-wrap:anywhere]">{uploadError}</p>}
        </div>
      )}

      <button
        ref={advancedButtonRef}
        type="button"
        onClick={() => setAdvancedOpen(open => !open)}
        aria-expanded={advancedOpen}
        aria-controls={advancedOpen ? panelId : undefined}
        aria-haspopup="dialog"
        aria-label="Nano Banana 3 parameters"
        title="Nano Banana 3 parameters (num_images, safety, search, seed, layers, segment, video/pdf)"
        className={`pr-secondary inline-flex min-h-[42px] shrink-0 items-center gap-2 px-3 text-xs font-medium ${advancedOpen ? 'ring-2 ring-royal-300' : ''}`}
      >
        <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-royal-300" />
        <span>Params</span>
      </button>

      {advancedOpen && createPortal(
        <div style={panelPos} className="pointer-events-none fixed z-[9999] flex flex-col">
          <div
            id={panelId}
            ref={advancedPanelRef}
            role="dialog"
            tabIndex={-1}
            aria-label="Nano Banana 3 Parameters"
            className="pr-popover pointer-events-auto flex max-h-full min-h-0 w-full flex-col text-sm [overflow-wrap:anywhere]"
            onKeyDown={event => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              closeParameters();
            }}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--pr-line)] px-4 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="pr-title text-base">Nano Banana 3</span>
                <span className="pr-chip px-2 py-1 text-xs">{NANO_BANANA_3_MODE_LABELS[options.mode]}</span>
              </div>
              <button type="button" onClick={closeParameters} aria-label="Close Nano Banana 3 parameters" className="pr-icon inline-flex h-10 w-10 shrink-0 items-center justify-center">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {supportsFormatAndNum && (
                <label className="block space-y-1.5">
                  <span className="pr-label">Images per request (num_images: 1–{NANO_BANANA_3_MAX_IMAGES})</span>
                  <select
                    aria-label="Images per request"
                    value={options.numImages}
                    onChange={e => onChange({ numImages: Number(e.target.value) })}
                    className={fieldClass}
                  >
                    {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} image{n > 1 ? 's' : ''} per request</option>)}
                  </select>
                </label>
              )}

              {options.mode === 'segment' && (
                <div className="space-y-2">
                  <label className="block space-y-1.5">
                    <span className="pr-label">Target objects (comma-separated, max {NANO_BANANA_3_MAX_OBJECTS})</span>
                    <input
                      type="text"
                      aria-label="Segment objects"
                      placeholder="red sneaker, gold watch"
                      value={options.objects.join(', ')}
                      onChange={e => onChange({ objects: e.target.value ? e.target.value.split(',').map(s => s.trimStart()).slice(0, NANO_BANANA_3_MAX_OBJECTS) : [] })}
                      className={fieldClass}
                    />
                  </label>
                  <label className={checkRowClass}>
                    <input
                      type="checkbox"
                      checked={options.useMarkedSecondImage}
                      disabled={referenceCount < 2 && !options.useMarkedSecondImage}
                      onChange={e => onChange({ useMarkedSecondImage: e.target.checked })}
                      className={checkboxClass}
                    />
                    <span className={referenceCount < 2 && !options.useMarkedSecondImage ? 'text-gray-400' : undefined}>
                      2nd reference image is visual markup (`marked_image_url`)
                    </span>
                  </label>
                </div>
              )}

              {options.mode === 'layer-decomposition' && (
                <div>
                  <label className="block space-y-1.5">
                    <span className="pr-label">
                      Explicit layer descriptions (optional, {NANO_BANANA_3_MIN_LAYERS}–{NANO_BANANA_3_MAX_LAYERS} lines, overrides Layers count)
                    </span>
                    <textarea
                      rows={4}
                      aria-label="Layer descriptions"
                      placeholder={'Layer 0: studio backdrop without products\nLayer 1: main bottle on the left\nLayer 2: floating citrus slices'}
                      value={options.layers.join('\n')}
                      onChange={e => {
                        const lines = e.target.value.split('\n').slice(0, NANO_BANANA_3_MAX_LAYERS);
                        onChange({ layers: lines.some(line => line.trim()) ? lines : [] });
                      }}
                      className={`${fieldClass} resize-y`}
                    />
                  </label>
                  {options.layers.some(item => item.trim()) && (
                    <button type="button" onClick={() => onChange({ layers: [] })} className="min-h-10 text-left text-xs text-royal-300 hover:underline">
                      Clear custom layer list (use count={options.numLayers})
                    </button>
                  )}
                </div>
              )}

              {options.mode === 'edit' && (
                <fieldset className="min-w-0 space-y-2">
                  <legend className="pr-label mb-1.5">Optional Video / PDF Reference (≤15 MB or URL)</legend>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      aria-label="Edit video URL"
                      placeholder="Optional video_url (YouTube or MP4)"
                      value={options.videoUrl}
                      onChange={e => onChange({ videoUrl: e.target.value })}
                      className={`${fieldClass} flex-1`}
                    />
                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/*,.mp4,.mov,.webm"
                      className="hidden"
                      onChange={e => handleUploadAsset('video', e.target)}
                    />
                    <button type="button" onClick={() => videoInputRef.current?.click()} disabled={uploadingMedia !== null} className={uploadClass}>
                      <Upload aria-hidden="true" className="h-4 w-4" />
                      {uploadingMedia === 'video' ? '...' : 'Video'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      aria-label="Edit PDF URL"
                      placeholder="Optional pdf_url (HTTPS PDF)"
                      value={options.pdfUrl}
                      onChange={e => onChange({ pdfUrl: e.target.value })}
                      className={`${fieldClass} flex-1`}
                    />
                    <input
                      ref={pdfInputRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={e => handleUploadAsset('pdf', e.target)}
                    />
                    <button type="button" onClick={() => pdfInputRef.current?.click()} disabled={uploadingMedia !== null} className={uploadClass}>
                      <Upload aria-hidden="true" className="h-4 w-4" />
                      {uploadingMedia === 'pdf' ? '...' : 'PDF'}
                    </button>
                  </div>
                  {uploadError && <p role="alert" className="text-xs text-red-300">{uploadError}</p>}
                </fieldset>
              )}

              {supportsSystemPrompt && (
                <label className="block space-y-1.5">
                  <span className="pr-label">System prompt (optional)</span>
                  <textarea
                    rows={2}
                    aria-label="System prompt"
                    placeholder="Optional style or system constraints..."
                    value={options.systemPrompt}
                    onChange={e => onChange({ systemPrompt: e.target.value })}
                    className={`${fieldClass} resize-y`}
                  />
                </label>
              )}

              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3">
                <label className="min-w-0 space-y-1.5">
                  <span className="pr-label">Safety tolerance</span>
                  <select
                    aria-label="Safety tolerance"
                    value={options.safetyTolerance}
                    onChange={e => onChange({ safetyTolerance: e.target.value as NanoBanana3Options['safetyTolerance'] })}
                    className={fieldClass}
                  >
                    {NANO_BANANA_3_SAFETY_TOLERANCES.map(val => <option key={val} value={val}>{SAFETY_LABELS[val]}</option>)}
                  </select>
                </label>
                <label className="min-w-0 space-y-1.5">
                  <span className="pr-label">Seed (optional)</span>
                  <input
                    type="number"
                    aria-label="Seed"
                    placeholder="Random"
                    value={options.seed ?? ''}
                    onChange={e => {
                      const val = e.target.value.trim();
                      onChange({ seed: val === '' ? undefined : Number.isSafeInteger(Number(val)) ? Number(val) : options.seed });
                    }}
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="divide-y divide-[var(--pr-line)] border-y border-[var(--pr-line)] py-1">
                {supportsWebSearch && (
                  <label className={checkRowClass}>
                    <input type="checkbox" checked={options.enableWebSearch} onChange={e => onChange({ enableWebSearch: e.target.checked })} className={checkboxClass} />
                    <span>Enable web search grounding</span>
                  </label>
                )}
                {supportsImageSearch && (
                  <label className={checkRowClass}>
                    <input type="checkbox" checked={options.enableImageSearch} onChange={e => onChange({ enableImageSearch: e.target.checked })} className={checkboxClass} />
                    <span>Enable image search grounding</span>
                  </label>
                )}
                {supportsFormatAndNum && (
                  <label className={checkRowClass}>
                    <input type="checkbox" checked={options.limitGenerations} onChange={e => onChange({ limitGenerations: e.target.checked })} className={checkboxClass} />
                    <span>Limit generations per prompt (`limit_generations`)</span>
                  </label>
                )}
                <label className={checkRowClass}>
                  <input type="checkbox" checked={options.syncMode} onChange={e => onChange({ syncMode: e.target.checked })} className={checkboxClass} />
                  <span>Sync mode (inline provider URI; omitted from fal history)</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_NANO_BANANA_3_OPTIONS, mode: options.mode })}
                className="pr-secondary inline-flex min-h-11 w-full items-center justify-center gap-2 px-3 py-2 text-xs font-medium"
              >
                <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
                Reset Nano Banana 3 parameters
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
