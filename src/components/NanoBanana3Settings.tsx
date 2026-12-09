import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, FileImage, Layers, Ratio, Scan, SlidersHorizontal, Upload, X } from 'lucide-react';
import {
  DEFAULT_NANO_BANANA_3_OPTIONS,
  NANO_BANANA_3_ASPECT_RATIOS,
  NANO_BANANA_3_BACKGROUNDS,
  NANO_BANANA_3_MAX_IMAGES,
  NANO_BANANA_3_MAX_LAYERS,
  NANO_BANANA_3_MAX_MEDIA_BYTES,
  NANO_BANANA_3_MAX_OBJECTS,
  NANO_BANANA_3_MIN_LAYERS,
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

const controlClass = 'flex h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.07] bg-[#171e28] px-2.5 text-xs text-gray-300';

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
  referenceCount,
  onChange,
}: {
  options: NanoBanana3Options;
  referenceCount: number;
  onChange: (patch: Partial<NanoBanana3Options>) => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'video' | 'pdf' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const advancedButtonRef = useRef<HTMLButtonElement>(null);
  const advancedPanelRef = useRef<HTMLDivElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [panelPos, setPanelPos] = useState({ bottom: 96, left: 16 });

  useEffect(() => {
    if (!advancedOpen || !advancedButtonRef.current) return;
    const updatePosition = () => {
      const rect = advancedButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(380, window.innerWidth - 32);
      setPanelPos({
        bottom: Math.max(12, window.innerHeight - rect.top + 8),
        left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)),
      });
    };
    updatePosition();
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (advancedPanelRef.current?.contains(target) || advancedButtonRef.current?.contains(target)) return;
      setAdvancedOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAdvancedOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [advancedOpen]);

  const handleUploadAsset = async (kind: 'video' | 'pdf', file?: File | null) => {
    if (!file) return;
    setUploadError(null);
    if (file.size > NANO_BANANA_3_MAX_MEDIA_BYTES) {
      setUploadError(`${kind === 'video' ? 'Video' : 'PDF'} must be at most 15 MB.`);
      return;
    }
    setUploadingMedia(kind);
    try {
      const mimeType = file.type || (kind === 'pdf' ? 'application/pdf' : 'video/mp4');
      const uploaded = await uploadBlobToPublicUrl(file, mimeType, kind === 'pdf' ? 'nb3_pdf' : 'nb3_video', kind === 'pdf' ? 'pdf' : 'mp4');
      if (!uploaded) throw new Error(`Could not upload ${kind}.`);
      if (kind === 'video') onChange({ videoUrl: uploaded });
      else onChange({ pdfUrl: uploaded });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : `Failed to upload ${kind}.`);
    } finally {
      setUploadingMedia(null);
    }
  };

  const supportsFormatAndNum = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'video-to-image';
  const supportsBackground = options.mode === 'generate' || options.mode === 'edit';
  const supportsSystemPrompt = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'svg-layering' || options.mode === 'video-to-image';
  const supportsWebSearch = options.mode === 'generate' || options.mode === 'edit' || options.mode === 'video-to-image';
  const supportsImageSearch = options.mode === 'generate' || options.mode === 'edit';
  const hasLayersList = options.layers.some(item => item.trim().length > 0);
  const customLayersValue = options.layers.join('\n');
  const objectsValue = options.objects.join(', ');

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
            <label className={controlClass}>
              <span>Target</span>
              <input
                type="text"
                aria-label="Perception target"
                placeholder="All objects (optional)"
                value={options.perceptionTarget}
                maxLength={5000}
                onChange={e => onChange({ perceptionTarget: e.target.value })}
                className="w-32 rounded bg-black/25 px-2 py-1 text-xs text-white placeholder:text-gray-500"
              />
            </label>
          )}
        </>
      )}

      {options.mode === 'video-to-image' && (
        <div className={controlClass}>
          <span>Video</span>
          <input
            type="url"
            aria-label="Video URL"
            placeholder="YouTube or MP4 URL (≤15MB)"
            value={options.videoUrl}
            onChange={e => onChange({ videoUrl: e.target.value })}
            className="w-40 rounded bg-black/25 px-2 py-1 text-xs text-white placeholder:text-gray-500"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm"
            className="hidden"
            onChange={e => handleUploadAsset('video', e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            disabled={uploadingMedia !== null}
            title="Upload video (≤15 MB)"
            aria-label="Upload video for Video to Image"
            className="rounded bg-white/[0.06] p-1 text-gray-300 hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <button
        ref={advancedButtonRef}
        type="button"
        onClick={() => setAdvancedOpen(open => !open)}
        aria-expanded={advancedOpen}
        aria-label="Nano Banana 3 parameters"
        title="Nano Banana 3 parameters (num_images, safety, search, seed, layers, segment, video/pdf)"
        className={`flex h-[42px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
          advancedOpen
            ? 'border-violet-500/60 bg-violet-500/15 text-violet-200'
            : 'border-white/[0.07] bg-[#171e28] text-gray-300 hover:border-white/20 hover:text-white'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>Params</span>
      </button>

      {advancedOpen && createPortal(
        <div
          ref={advancedPanelRef}
          role="dialog"
          aria-label="Nano Banana 3 Parameters"
          style={{ position: 'fixed', bottom: `${panelPos.bottom}px`, left: `${panelPos.left}px`, zIndex: 9999 }}
          className="w-[380px] max-w-[calc(100vw-32px)] max-h-[70dvh] overflow-y-auto rounded-2xl border border-gray-700 bg-[#0d1117] p-4 text-xs text-gray-300 shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between border-b border-gray-800 pb-2">
            <span className="text-sm font-semibold text-white">Nano Banana 3 · {options.mode}</span>
            <button type="button" onClick={() => setAdvancedOpen(false)} aria-label="Close Nano Banana 3 parameters" className="rounded p-1 text-gray-500 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>

          {uploadError && <p role="alert" className="text-xs text-red-400">{uploadError}</p>}

          {supportsFormatAndNum && (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-gray-400">Images per request (num_images: 1–{NANO_BANANA_3_MAX_IMAGES})</span>
              <select
                aria-label="Images per request"
                value={options.numImages}
                onChange={e => onChange({ numImages: Number(e.target.value) })}
                className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2.5 py-2 text-white"
              >
                {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} image{n > 1 ? 's' : ''} per request</option>)}
              </select>
            </label>
          )}

          {options.mode === 'segment' && (
            <>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-gray-400">Target objects (comma-separated, max {NANO_BANANA_3_MAX_OBJECTS})</span>
                <input
                  type="text"
                  aria-label="Segment objects"
                  placeholder="red sneaker, gold watch"
                  value={objectsValue}
                  onChange={e => onChange({ objects: e.target.value ? e.target.value.split(',').map(s => s.trimStart()).slice(0, NANO_BANANA_3_MAX_OBJECTS) : [] })}
                  className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2.5 py-2 text-white"
                />
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.useMarkedSecondImage}
                  disabled={referenceCount < 2}
                  onChange={e => onChange({ useMarkedSecondImage: e.target.checked })}
                  className="accent-violet-400"
                />
                <span className={referenceCount < 2 ? 'text-gray-500' : 'text-gray-200'}>
                  2nd reference image is visual markup (`marked_image_url`)
                </span>
              </label>
            </>
          )}

          {options.mode === 'layer-decomposition' && (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-gray-400">
                Explicit layer descriptions (optional, {NANO_BANANA_3_MIN_LAYERS}–{NANO_BANANA_3_MAX_LAYERS} lines, overrides Layers count)
              </span>
              <textarea
                rows={4}
                aria-label="Layer descriptions"
                placeholder={'Layer 0: studio backdrop without products\nLayer 1: main bottle on the left\nLayer 2: floating citrus slices'}
                value={customLayersValue}
                onChange={e => {
                  const lines = e.target.value.split('\n').slice(0, NANO_BANANA_3_MAX_LAYERS);
                  onChange({ layers: lines.some(line => line.trim()) ? lines : [] });
                }}
                className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2.5 py-2 text-white placeholder:text-gray-600"
              />
              {hasLayersList && (
                <button type="button" onClick={() => onChange({ layers: [] })} className="text-[11px] text-violet-300 hover:underline">
                  Clear custom layer list (use count={options.numLayers})
                </button>
              )}
            </label>
          )}

          {options.mode === 'edit' && (
            <div className="space-y-2 rounded-xl border border-gray-800 bg-gray-900/50 p-2.5">
              <span className="block text-[11px] font-medium text-gray-400">Optional Video / PDF Reference (≤15 MB or URL)</span>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  aria-label="Edit video URL"
                  placeholder="Optional video_url (YouTube or MP4)"
                  value={options.videoUrl}
                  onChange={e => onChange({ videoUrl: e.target.value })}
                  className="flex-1 rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-white"
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*,.mp4,.mov,.webm"
                  className="hidden"
                  onChange={e => handleUploadAsset('video', e.target.files?.[0])}
                />
                <button type="button" onClick={() => videoInputRef.current?.click()} disabled={uploadingMedia !== null} className="rounded-lg bg-gray-800 px-2 py-1.5 hover:bg-gray-700">
                  {uploadingMedia === 'video' ? '...' : 'Video'}
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  aria-label="Edit PDF URL"
                  placeholder="Optional pdf_url (HTTPS PDF)"
                  value={options.pdfUrl}
                  onChange={e => onChange({ pdfUrl: e.target.value })}
                  className="flex-1 rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-white"
                />
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={e => handleUploadAsset('pdf', e.target.files?.[0])}
                />
                <button type="button" onClick={() => pdfInputRef.current?.click()} disabled={uploadingMedia !== null} className="rounded-lg bg-gray-800 px-2 py-1.5 hover:bg-gray-700">
                  {uploadingMedia === 'pdf' ? '...' : 'PDF'}
                </button>
              </div>
            </div>
          )}

          {supportsSystemPrompt && (
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-gray-400">System prompt (optional)</span>
              <textarea
                rows={2}
                aria-label="System prompt"
                placeholder="Optional style or system constraints..."
                value={options.systemPrompt}
                onChange={e => onChange({ systemPrompt: e.target.value })}
                className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2.5 py-2 text-white placeholder:text-gray-600"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-gray-400">Safety tolerance</span>
              <select
                aria-label="Safety tolerance"
                value={options.safetyTolerance}
                onChange={e => onChange({ safetyTolerance: e.target.value as NanoBanana3Options['safetyTolerance'] })}
                className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-white"
              >
                {NANO_BANANA_3_SAFETY_TOLERANCES.map(val => <option key={val} value={val}>{SAFETY_LABELS[val]}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-gray-400">Seed (optional)</span>
              <input
                type="number"
                aria-label="Seed"
                placeholder="Random"
                value={options.seed ?? ''}
                onChange={e => {
                  const val = e.target.value.trim();
                  onChange({ seed: val === '' ? undefined : Number.isSafeInteger(Number(val)) ? Number(val) : options.seed });
                }}
                className="w-full rounded-lg border border-gray-700 bg-gray-900 px-2 py-1.5 text-white placeholder:text-gray-600"
              />
            </label>
          </div>

          <div className="space-y-1.5 pt-1">
            {supportsWebSearch && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={options.enableWebSearch} onChange={e => onChange({ enableWebSearch: e.target.checked })} className="accent-violet-400" />
                <span>Enable web search grounding</span>
              </label>
            )}
            {supportsImageSearch && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={options.enableImageSearch} onChange={e => onChange({ enableImageSearch: e.target.checked })} className="accent-violet-400" />
                <span>Enable image search grounding</span>
              </label>
            )}
            {supportsFormatAndNum && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={options.limitGenerations} onChange={e => onChange({ limitGenerations: e.target.checked })} className="accent-violet-400" />
                <span>Limit generations per prompt (`limit_generations`)</span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={options.syncMode} onChange={e => onChange({ syncMode: e.target.checked })} className="accent-violet-400" />
              <span>Sync mode (inline provider URI; omitted from fal history)</span>
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_NANO_BANANA_3_OPTIONS, mode: options.mode })}
              className="text-[11px] text-gray-400 hover:text-white"
            >
              Reset Nano Banana 3 parameters
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
