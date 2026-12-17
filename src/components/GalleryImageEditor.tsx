import { useProviderWorkspace } from './ProviderRoutingSettings';
import { PROVIDER_LABELS } from '../lib/providers';
import { SEEDREAM_MODEL } from '../lib/images/seedream55';
import {
  NANO_BANANA_3_MODEL,
  NANO_BANANA_3_RESOLUTIONS,
  NANO_BANANA_3_THINKING_LEVELS,
  type NanoBanana3Resolution,
  type NanoBanana3ThinkingLevel,
} from '../lib/images/nanoBanana3';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getClipboardImages } from '../lib/references/clipboardImages';
import { AlertTriangle, ArrowRight, Check, Expand, Image as ImageIcon, ImagePlus, Loader2, Pencil, RotateCcw, Sparkles, SquareDashedMousePointer, Wand2, X } from 'lucide-react';
import { displayReferencePrompt, storeReferencePrompt } from '../lib/references/dynamicReferences';
import { getStableImageTag } from '../lib/references/referenceTokens';
import { validateImageGenerationReferences, supportsWholeImageEdit } from '../lib/images/imagePrompting';
import { getImageCostPreview } from '../lib/images/imageCostPreview';
import { getOpenAIImageOptions, isOpenAIImageModel, SUNBURST_QUALITY_OPTIONS, validateOpenAIImageSize } from '../lib/images/openaiImage';
import { isValidEditRegion, type ImageEditRegion } from '../lib/images/imageEditRegion';
import { enhancePrompt } from '../services/geminiService';
import { resolveTextModelPreferences } from '../lib/prompts/textModels';
import { createPromptPreparation } from '../lib/prompts/promptPreparation';
import { getPromptEnhancementTarget, DEFAULT_IMAGE_MODEL, IMAGE_MODEL_OPTIONS, TEXT_MODEL_OPTIONS, isEnhancedPromptStale, type AspectRatio, type GeneratedMedia, type GenerationConfig, type ImageModelId, type OpenAIImageOptions, type ReferenceImage, type TextModelId } from '../types';
import { getGalleryEditJobs, getEditJobProgress } from '../lib/gallery/galleryEditJobs';
import { GalleryEditResults } from './GalleryEditResults';
import { ImageEditCanvas } from './ImageEditCanvas';
import { ImageEditComparison } from './ImageEditComparison';
import { Dropdown } from './ControlDropdown';
import { ImageCountControl, PROMPT_PANEL_CLASS, PROMPT_INPUT_CLASS, PROMPT_TEXTAREA_CLASS, PROMPT_TOOLBAR_CLASS, PROMPT_SETTINGS_CLASS, PROMPT_ACTIONS_CLASS, PROMPT_REVERT_CLASS, promptResizeClass, promptEnhanceClass, promptGenerateClass } from './PromptComposerUI';
import { buildGalleryImageEditConfig, canUseNanoEditCanvas, getEditSource, getGalleryEditReferenceLimit, readGalleryEditReference } from './galleryImageEdit';
import { computeOutpaintLayout, isOutpaintRatioDifferent, OUTPAINT_RATIOS, type OutpaintAnchor, type OutpaintLayout } from '../lib/images/outpaint';
import { renderOutpaintSource } from './outpaintSource';
import { getRecordedImageEditDetails, isCanvasExpansionEdit } from './recordedGenerationDetails';

// An expansion needs no instructions; the model continues the scene.
const DEFAULT_EXPAND_PROMPT = 'Extend the scene naturally beyond the original borders.';
const ANCHOR_LABELS: Record<'wide' | 'tall', Record<OutpaintAnchor, string>> = {
  wide: { start: 'Keep left', center: 'Keep centered', end: 'Keep right' },
  tall: { start: 'Keep top', center: 'Keep centered', end: 'Keep bottom' },
};

interface GalleryImageEditorProps {
  image: GeneratedMedia;
  images?: GeneratedMedia[];
  isEditing: boolean;
  onStart: () => void;
  onGenerate: (config: GenerationConfig) => Promise<string[]>;
  onEditResult?: (image: GeneratedMedia) => void;
  onClose: () => void;
  initialTextModel?: TextModelId;
  refreshSource?: (media: GeneratedMedia) => Promise<string>;
}

export const GalleryImageEditor: React.FC<GalleryImageEditorProps> = ({ image, images = [], isEditing, onStart, onGenerate, onClose, onEditResult, initialTextModel, refreshSource }) => {
  const file = image.storagePath || image.url;
  const [selection, setRegion] = useState<ImageEditRegion>();
  const [selectionFile, setSelectionFile] = useState(file);
  const region = selectionFile === file ? selection : undefined;
  const [size, setCanvas] = useState<{ width: number; height: number }>();
  const [load, setLoad] = useState<{ original: string; url: string; attempt: number; status: 'loading' | 'ready' | 'failed' | 'retrying' }>();
  // A renewed link to the same file keeps the selection, but must load its
  // own full-resolution canvas before an edit can be submitted.
  const current = load?.original === image.url ? load : undefined;
  const sourceImage = current && current.url !== image.url ? { ...image, url: current.url } : image;
  const canvas = isEditing && current?.status === 'ready' ? size : undefined;
  const sourceFailed = current?.status === 'failed' || current?.status === 'retrying';
  const reportSource = (status: 'ready' | 'failed') => setLoad({ original: image.url, url: sourceImage.url, attempt: current?.attempt ?? 0, status });
  const retrySource = async () => {
    if (current?.status !== 'failed') return;
    const pending = { ...current, status: 'retrying' as const };
    setLoad(pending);
    try {
      const url = refreshSource ? await refreshSource(image) : image.url;
      setLoad(value => value === pending ? { original: image.url, url, attempt: pending.attempt + 1, status: 'loading' } : value);
    } catch {
      setLoad(value => value === pending ? current : value);
    }
  };
  const [mode, setMode] = useState<'select' | 'whole' | 'expand'>('select');
  const [expandRatio, setExpandRatio] = useState<AspectRatio>();
  const [expandAnchor, setExpandAnchor] = useState<OutpaintAnchor>('center');
  const [expanded, setExpanded] = useState<{ layout: OutpaintLayout; url: string } | { layout: OutpaintLayout; error: string }>();
  const [prompt, setPrompt] = useState('');
  const [references, setReferences] = useState<ReferenceImage[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [mention, setMention] = useState<{ start: number; end: number; query: string }>();
  const [mentionIndex, setMentionIndex] = useState(0);
  const [selectedModel, setImageModel] = useState<ImageModelId>(DEFAULT_IMAGE_MODEL);
  const { settings, route: providerRoute } = useProviderWorkspace(selectedModel);
  const editModels = IMAGE_MODEL_OPTIONS.filter(option => !settings.loading && !settings.error && option.value !== SEEDREAM_MODEL && settings.preferences[option.value] !== 'off');
  const imageModel = editModels.find(option => option.value === selectedModel)?.value;
  useEffect(() => {
    if (!settings.loading && !settings.error && !imageModel && editModels.length) setImageModel(editModels[0].value);
  }, [settings.loading, settings.error, imageModel, editModels]);
  useEffect(() => {
    if (mode === 'whole' && imageModel && !supportsWholeImageEdit(imageModel)) setMode('select');
  }, [mode, imageModel]);
  const textAvailable = !settings.error && !settings.loading && TEXT_MODEL_OPTIONS.some(option => settings.preferences[option.value] !== 'off');
  const modelError = settings.error || (settings.loading ? 'Loading workspace model settings…' : !imageModel ? 'Enable a masked edit model in workspace settings.' : providerRoute.error || (!providerRoute.provider ? 'Checking provider route…' : undefined));
  const [count, setCount] = useState(1);
  const [quality, setQuality] = useState<OpenAIImageOptions['quality']>(() => getOpenAIImageOptions(image.openaiImageOptions, imageModel).quality);
  const [nb3Resolution, setNb3Resolution] = useState<NanoBanana3Resolution>(() => image.nanoBanana3Options?.resolution || image.resolution || '2K');
  const [nb3Thinking, setNb3Thinking] = useState<NanoBanana3ThinkingLevel>(() => image.nanoBanana3Options?.thinkingLevel || 'medium');
  const [previewId, setPreviewId] = useState<string>();
  const [lastQueuedIds, setLastQueuedIds] = useState<string[]>([]);
  const [enhancement, setEnhancement] = useState<Partial<GenerationConfig>>({});
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStarted, setGenerationStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promptHeight, setPromptHeight] = useState(96);
  const [isResizingPrompt, setIsResizingPrompt] = useState(false);
  const promptResizeRef = useRef<{ pointerId: number; lastY: number } | null>(null);
  const busyRef = useRef(false);
  const enhancementAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditingRef = useRef(isEditing);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const pendingCaretRef = useRef<number | undefined>(undefined);
  const resultsRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const source = useMemo(() => getEditSource(sourceImage, region), [image.id, sourceImage.url, image.openaiImageOptions?.outputFormat, region]);
  const expandRatios = canvas ? OUTPAINT_RATIOS.filter(ratio => isOutpaintRatioDifferent(canvas.width, canvas.height, ratio)) : [];
  const ratio = expandRatio && expandRatios.includes(expandRatio) ? expandRatio : expandRatios[0];
  const layout = useMemo(() => mode === 'expand' && canvas && ratio ? computeOutpaintLayout(canvas.width, canvas.height, ratio, expandAnchor) : null,
    [mode, canvas, ratio, expandAnchor]);
  const prepared = expanded?.layout === layout ? expanded : undefined;
  const expansion = prepared && 'url' in prepared ? prepared : undefined;
  const expandError = prepared && 'error' in prepared ? prepared.error : undefined;
  const isExpanding = mode === 'expand';
  const isWholeImage = mode === 'whole';
  // The expanded canvas is the edit source: the original plus placeholder fill.
  const editImage: GeneratedMedia = expansion ? { ...image, url: expansion.url, openaiImageOptions: { ...getOpenAIImageOptions(image.openaiImageOptions, imageModel), outputFormat: 'png' } } : sourceImage;
  const editCanvas = expansion ? { width: expansion.layout.width, height: expansion.layout.height } : isExpanding ? undefined : canvas;
  const editRegion = expansion ? expansion.layout.region : isExpanding || isWholeImage ? undefined : region;
  const editPrompt = expansion && !prompt.trim() ? DEFAULT_EXPAND_PROMPT : prompt;
  const hasArea = isValidEditRegion(editRegion);
  const readyToPrompt = isWholeImage ? Boolean(editCanvas) : hasArea;
  const baseConfig = readyToPrompt && editCanvas && imageModel
    ? buildGalleryImageEditConfig(editImage, editPrompt, imageModel, count, editCanvas, isWholeImage ? undefined : editRegion, references, isWholeImage ? 'image' : undefined)
    : undefined;
  const config = baseConfig ? {
    ...baseConfig,
    openaiImageOptions: { ...baseConfig.openaiImageOptions!, quality },
    ...(imageModel === NANO_BANANA_3_MODEL ? {
      resolution: (nb3Resolution === '8K' ? '4K' : nb3Resolution) as GenerationConfig['resolution'],
      nanoBanana3Options: { ...baseConfig.nanoBanana3Options, resolution: nb3Resolution, thinkingLevel: nb3Thinking },
    } : {}),
    ...enhancement,
  } : undefined;
  const editReferences = baseConfig?.referenceImages || [source, ...references];
  const displayPrompt = displayReferencePrompt(prompt, editReferences);
  const referenceLimit = imageModel ? getGalleryEditReferenceLimit(imageModel) : 0;
  let referenceError: string | null = references.length > referenceLimit ? `This model supports ${referenceLimit} added references. Remove a reference or choose a GPT Image model.` : null;
  if (config && !referenceError) {
    try { validateImageGenerationReferences(config); }
    catch (failure) { referenceError = failure instanceof Error ? failure.message : 'Check the references in your prompt.'; }
  }
  const mentionOptions = editReferences.map((reference, index) => ({
    reference, label: index === 0 ? 'Edit source · Reference 1' : `Reference ${index + 1}`,
    text: displayReferencePrompt(getStableImageTag(reference.id), editReferences),
    aliases: `REF_IMAGE_${index + 1} ref_${index + 1} ref${index + 1}`,
  })).filter(option => !mention || `${option.label} ${option.text} ${option.aliases}`.toLocaleLowerCase().includes(mention.query.toLocaleLowerCase()));
  const mentionListId = `edit-reference-mentions-${image.id}`;
  const jobs = useMemo(() => getGalleryEditJobs(image.id, images), [image.id, images]);
  const preview = jobs.find(job => job.id === previewId && !getEditJobProgress(job).pending && !getEditJobProgress(job).failed && job.url);
  const isStale = config ? isEnhancedPromptStale(config) : false;
  const busy = isEnhancing || isGenerating || isUploading;
  const nanoCanvasSupported = editCanvas ? canUseNanoEditCanvas(editCanvas) : true;
  const canvasError = editCanvas ? isOpenAIImageModel(imageModel) ? validateOpenAIImageSize(`${editCanvas.width}x${editCanvas.height}`)
    : imageModel === NANO_BANANA_3_MODEL || nanoCanvasSupported ? null : 'Choose GPT Image to keep this canvas.' : null;
  const canGenerate = !modelError && !busy && !preview && !!editPrompt.trim() && !!config && !isStale && !canvasError && !referenceError;
  const previewExpands = preview && isCanvasExpansionEdit(getRecordedImageEditDetails(preview));
  const imageCostPreview = config ? getImageCostPreview({ ...config, imageProvider: providerRoute.provider }) : undefined;

  useEffect(() => {
    if (!layout || prepared) return;
    let active = true;
    const render = async () => {
      const url = refreshSource ? await refreshSource(sourceImage) : sourceImage.url;
      if (!active) return;
      const result = await renderOutpaintSource(url, layout);
      if (active) setExpanded({ layout, url: result });
    };
    render().catch(failure => {
      if (active) setExpanded({ layout, error: failure instanceof Error ? failure.message : 'The image could not be expanded.' });
    });
    return () => { active = false; };
    // Gallery polls replace the media object, not the measured canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, prepared, sourceImage.url, refreshSource]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; enhancementAbortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    if (hasArea && isEditing) promptRef.current?.focus({ preventScroll: true });
  }, [hasArea, isEditing]);
  useEffect(() => {
    // Closing swaps the editor for a new Edit button, so focus would otherwise fall to the page.
    if (wasEditingRef.current && !isEditing) {
      setLoad(undefined);
      setExpanded(undefined);
      startButtonRef.current?.focus({ preventScroll: true });
    }
    wasEditingRef.current = isEditing;
  }, [isEditing]);
  useEffect(() => {
    // Keep the mobile composer in view for repeated submissions. On desktop,
    // reveal the result strip within the independently scrolling image pane.
    if (lastQueuedIds.length && window.innerWidth >= 768) resultsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [lastQueuedIds]);
  useEffect(() => {
    if (previewId) previewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [previewId]);
  useEffect(() => {
    // A chip can replace an existing mention with the same stored token, so
    // caret restoration must also run when only the selection state changes.
    if (pendingCaretRef.current == null) return;
    promptRef.current?.focus({ preventScroll: true });
    promptRef.current?.setSelectionRange(pendingCaretRef.current, pendingCaretRef.current);
    pendingCaretRef.current = undefined;
  });

  const changePrompt = (value: string) => {
    setPrompt(value); setEnhancement({}); setError(null); setGenerationStarted(false);
  };

  const handlePromptChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value;
    changePrompt(storeReferencePrompt(value, editReferences));
    const cursor = event.target.selectionStart ?? value.length;
    const match = value.slice(0, cursor).match(/(?:^|\s)@([^@\s]*)$/);
    setMention(match ? { start: cursor - match[1].length - 1, end: cursor, query: match[1] } : undefined);
    setMentionIndex(0);
  };

  const insertMention = (text: string) => {
    const start = mention?.start ?? promptRef.current?.selectionStart ?? displayPrompt.length;
    const end = mention?.end ?? promptRef.current?.selectionEnd ?? start;
    const value = `${displayPrompt.slice(0, start)}${text} ${displayPrompt.slice(end)}`;
    pendingCaretRef.current = start + text.length + 1;
    changePrompt(storeReferencePrompt(value, editReferences));
    setMention(undefined);
  };

  const addReferences = async (files: File[]) => {
    if (!files.length || busyRef.current || preview) return;
    if (files.length > referenceLimit - references.length) { setError(`You can add ${Math.max(0, referenceLimit - references.length)} more reference images with this model.`); return; }
    busyRef.current = true; setIsUploading(true); setError(null); setMention(undefined);
    try {
      const added = await Promise.all(files.map(readGalleryEditReference));
      if (mountedRef.current) { setReferences(current => [...current, ...added]); setGenerationStarted(false); }
    } catch (failure) {
      if (mountedRef.current) setError(failure instanceof Error ? failure.message : 'Could not upload references.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setIsUploading(false);
    }
  };

  const clampPromptHeight = (height: number) => Math.max(96, Math.min(600, typeof window === 'undefined' ? 600 : Math.max(96, window.innerHeight - 280), height));
  const finishPromptResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (promptResizeRef.current?.pointerId !== event.pointerId) return;
    promptResizeRef.current = null; setIsResizingPrompt(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleEnhance = async () => {
    if (!config || modelError || !textAvailable || referenceError || !prompt.trim() || busyRef.current) return;
    busyRef.current = true; setIsEnhancing(true); setError(null);
    const controller = new AbortController(); enhancementAbortRef.current = controller;
    const brief = config.originalPrompt ?? prompt;
    try {
      const preferences = await resolveTextModelPreferences('enhance');
      if (controller.signal.aborted) return;
      const textOptions = {
        model: initialTextModel && settings.preferences[initialTextModel] !== 'off' ? initialTextModel : preferences.model, thinkingLevel: preferences.thinkingLevel,
        reasoningEffort: preferences.reasoningEffort, signal: controller.signal,
      };
      const result = await enhancePrompt(brief, config.referenceImages, config, textOptions);
      if (!result || controller.signal.aborted || !mountedRef.current) return;
      setPrompt(result);
      setEnhancement({ originalPrompt: brief, ...getPromptEnhancementTarget(config), promptPreparation: createPromptPreparation('enhance', textOptions) });
    } catch (failure) {
      if (!controller.signal.aborted && mountedRef.current) setError(failure instanceof Error ? failure.message : 'Could not enhance the edit prompt.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setIsEnhancing(false);
      if (enhancementAbortRef.current === controller) enhancementAbortRef.current = null;
    }
  };

  const handleGenerate = async () => {
    if (!config || modelError || !editPrompt.trim() || busyRef.current) return;
    if (referenceError) { setError(referenceError); return; }
    if (canvasError) { setError(canvasError); return; }
    if (isStale) { setError('References or model changed. Enhance again or revert to your original prompt.'); return; }
    busyRef.current = true; setIsGenerating(true); setError(null); setGenerationStarted(false);
    try {
      const ids = await onGenerate(config);
      if (mountedRef.current) { setLastQueuedIds(ids); setGenerationStarted(true); }
    } catch (failure) {
      if (mountedRef.current) setError(failure instanceof Error ? failure.message : 'Could not generate the edit.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setIsGenerating(false);
    }
  };

  if (!isEditing) return <div className="mt-4 flex w-full max-w-5xl items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#161b22] px-4 py-3" data-gallery-edit-controller>
    <div className="flex min-w-0 items-center gap-2.5 text-sm text-gray-300"><Pencil className="h-4 w-4 shrink-0 text-lime-400" /><span className="truncate">Change part of this image</span></div>
    <button ref={startButtonRef} type="button" onClick={onStart} aria-label="Edit this image" className="flex shrink-0 items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400">Edit image <ArrowRight className="h-3.5 w-3.5" /></button>
  </div>;

  return <section className="w-full min-w-0 shrink-0 space-y-3" aria-label="Edit image" aria-busy={busy} data-gallery-image-editor onClick={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()} onTouchMove={event => event.stopPropagation()} onTouchEnd={event => event.stopPropagation()} onKeyDown={event => {
    if (event.nativeEvent?.isComposing || event.keyCode === 229) { event.stopPropagation(); return; }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (canGenerate) void handleGenerate(); }
  }}>
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-100"><Pencil className="h-4 w-4 text-lime-400" /> Edit image <span className="hidden text-xs font-normal text-gray-500 sm:inline">{isExpanding ? 'The original stays as it is' : isWholeImage ? 'Text-based edit without mask' : 'Only the masked area changes'}</span></div>
      <button type="button" onClick={onClose} disabled={busy} aria-label="Close image edit" className="grid h-8 w-8 place-items-center rounded-lg text-gray-400 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"><X className="h-4 w-4" /></button>
    </div>
    {preview && <div ref={previewRef} className="space-y-3" data-edit-result-preview>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400"><span>Edited result</span><div className="flex gap-2">
        <button type="button" onClick={() => setPreviewId(undefined)} className="rounded-xl bg-white/[0.06] px-3 py-2 font-medium text-white hover:bg-white/10">Back to editing source</button>
        {onEditResult && <button type="button" onClick={() => onEditResult(preview)} className="flex items-center gap-1.5 rounded-xl bg-lime-400/10 px-3 py-2 font-medium text-lime-300 hover:bg-lime-400/20"><Pencil className="h-3.5 w-3.5" />Edit this result</button>}
      </div></div>
      {previewExpands
        // The original has a different canvas, so a slider would misalign.
        ? <div className="flex items-center justify-center"><img src={preview.url} alt={preview.prompt} className="h-auto max-h-[65dvh] max-w-full rounded-2xl object-contain md:max-h-[calc(100dvh-170px)]" /></div>
        : <ImageEditComparison source={image} result={preview} refreshSource={refreshSource}
          normalResult={<div className="flex items-center justify-center"><img src={preview.url} alt={preview.prompt} className="h-auto max-h-[65dvh] max-w-full rounded-2xl object-contain md:max-h-[calc(100dvh-170px)]" /></div>} />}
      <p className="px-1 text-xs text-gray-500">Your source, selections and prompt are kept. Choose “Edit this result” to start a new edit from this image.</p>
    </div>}
    {!preview && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Edit mode">
      {([
        ['select', 'Select area', SquareDashedMousePointer, false],
        ['whole', 'Whole image', Pencil, !imageModel || !supportsWholeImageEdit(imageModel)],
        ['expand', 'Expand canvas', Expand, !expandRatios.length],
      ] as const).map(([value, label, Icon, modeDisabled]) => <button key={value} type="button" aria-pressed={mode === value} disabled={busy || modeDisabled}
        onClick={() => { setMode(value); setError(null); setGenerationStarted(false); setEnhancement({}); }}
        className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors disabled:opacity-40 ${mode === value ? 'bg-lime-400/15 text-lime-300' : 'bg-white/[0.04] text-gray-300 hover:bg-white/[0.08]'}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
      {isExpanding && canvas && <>
        <span className="mx-1 h-5 w-px bg-white/10" aria-hidden="true" />
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="New aspect ratio">
          {expandRatios.map(option => <button key={option} type="button" role="radio" aria-checked={ratio === option} disabled={busy} onClick={() => { setExpandRatio(option); setEnhancement({}); setGenerationStarted(false); }}
            className={`rounded-lg px-2.5 py-1.5 text-xs tabular-nums ${ratio === option ? 'bg-violet-600/30 text-white' : 'bg-white/[0.04] text-gray-400 hover:bg-white/[0.08]'}`}>{option}</button>)}
        </div>
        {layout && <select value={expandAnchor} disabled={busy} aria-label="Position of the original" onChange={event => { setExpandAnchor(event.target.value as OutpaintAnchor); setEnhancement({}); setGenerationStarted(false); }}
          className="rounded-lg border border-white/10 bg-[#0d1117] px-2 py-1.5 text-xs text-gray-200">
          {(['start', 'center', 'end'] as const).map(anchor => <option key={anchor} value={anchor}>{ANCHOR_LABELS[layout.image.width < layout.width ? 'wide' : 'tall'][anchor]}</option>)}
        </select>}
      </>}
    </div>}
    <div inert={busy || undefined} className={preview || isExpanding || isWholeImage ? 'hidden' : busy ? 'pointer-events-none opacity-70' : undefined}>
      <ImageEditCanvas key={current?.attempt ?? 0} source={source} region={region}
        onChange={next => { if (busyRef.current) return; setSelectionFile(file); setRegion(next); setError(null); setGenerationStarted(false); }}
        onCanvasLoad={next => {
          if (next.width > 0 && next.height > 0) { setCanvas(next); reportSource('ready'); }
          else setCanvas(undefined);
        }}
        onCanvasError={() => reportSource('failed')} maxHeight={null} imageClassName="max-h-[65dvh] md:max-h-[calc(100dvh-170px)]" />
    </div>
    {sourceFailed && !preview && <div role="alert" className="flex items-center gap-3 text-xs text-red-300">
      This image could not be loaded.
      <button type="button" disabled={current.status === 'retrying'} onClick={retrySource} className="rounded-lg bg-violet-600 px-3 py-2 text-white disabled:opacity-40">Retry loading image</button>
    </div>}
    {isWholeImage && !preview && canvas && <div className={`flex items-center justify-center ${busy ? 'opacity-70' : ''}`} data-whole-edit-preview>
      <img src={sourceImage.url} alt={image.prompt} onError={() => reportSource('failed')} className="block h-auto max-h-[65dvh] max-w-full rounded-2xl object-contain md:max-h-[calc(100dvh-170px)]" />
    </div>}
    {isExpanding && !preview && !sourceFailed && <div className={`flex items-center justify-center ${busy ? 'opacity-70' : ''}`} data-outpaint-preview>
      {expansion ? <figure className="max-w-full">
        <div className="relative mx-auto w-fit max-w-full">
          <img src={expansion.url} alt="Expanded canvas preview" className="block h-auto max-h-[65dvh] max-w-full rounded-2xl object-contain md:max-h-[calc(100dvh-170px)]" />
          <span aria-hidden="true" className="pointer-events-none absolute rounded-sm border-2 border-dashed border-lime-300/80" style={{
            left: `${expansion.layout.image.left / expansion.layout.width * 100}%`, top: `${expansion.layout.image.top / expansion.layout.height * 100}%`,
            width: `${expansion.layout.image.width / expansion.layout.width * 100}%`, height: `${expansion.layout.image.height / expansion.layout.height * 100}%` }} />
        </div>
        <figcaption className="mt-2 text-center text-[11px] text-gray-500">{expansion.layout.width}×{expansion.layout.height}. The dashed frame is the original; the blurred areas will be painted.</figcaption>
      </figure> : expandError ? null : <p role="status" className="flex items-center gap-2 py-10 text-xs text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Preparing the expanded canvas…</p>}
    </div>}
    {readyToPrompt ? <div className={`${PROMPT_PANEL_CLASS} rounded-[1.6rem] border border-white/[0.09] ${preview ? 'hidden' : ''}`} data-gallery-edit-prompt>
      <div className="flex items-center gap-2 overflow-x-auto border-b border-white/[0.06] px-3 py-3 sm:px-4" data-edit-reference-tray>
        <input ref={referenceInputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden" aria-label="Upload edit reference files" disabled={busy} onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
          const files = Array.from<File>(event.currentTarget.files || []);
          event.currentTarget.value = '';
          void addReferences(files);
        }} />
        <button type="button" onClick={() => referenceInputRef.current?.click()} disabled={busy || references.length >= referenceLimit} aria-label="Upload edit references" title="Add reference images for this edit" className="flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-gray-700 text-gray-400 transition-colors hover:border-violet-400 hover:bg-violet-500/10 hover:text-violet-300 disabled:cursor-not-allowed disabled:opacity-40">
          {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}<span className="text-[9px] font-bold uppercase tracking-wider">Ref</span>
        </button>
        {references.map((reference, index) => <div key={reference.id} className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-gray-700" data-edit-reference={reference.id}>
          <button type="button" disabled={busy} aria-label={`Insert Reference ${index + 2}`} title={`Insert ${displayReferencePrompt(getStableImageTag(reference.id), editReferences)}`} onMouseDown={event => event.preventDefault()} onClick={() => insertMention(displayReferencePrompt(getStableImageTag(reference.id), editReferences))} className="h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-400">
            <img src={reference.data} alt={`Reference ${index + 2}`} className="h-full w-full object-cover" />
            <span className="absolute bottom-0 inset-x-0 bg-black/70 px-1 py-0.5 text-center text-[9px] font-semibold text-white">Ref {index + 2}</span>
          </button>
          <button type="button" disabled={busy} aria-label={`Remove Reference ${index + 2}`} onClick={() => { setReferences(current => current.filter(ref => ref.id !== reference.id)); setMention(undefined); setError(null); setGenerationStarted(false); }} className="absolute right-0 top-0 grid h-6 w-6 place-items-center rounded-full bg-black/75 text-gray-200 hover:bg-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-40"><X className="h-3 w-3" /></button>
        </div>)}
        {!references.length && <p className="px-1 text-xs text-gray-500">Add reference images for {isExpanding ? 'the new areas' : isWholeImage ? 'the whole image' : 'the selected area'}.</p>}
      </div>
      <div className={PROMPT_INPUT_CLASS}>
        <button type="button" role="separator" aria-label="Resize edit prompt field" title="Drag up or down to resize the prompt" disabled={busy} className={promptResizeClass(isResizingPrompt)} aria-valuemin={96} aria-valuemax={600} aria-valuenow={Math.round(promptHeight)}
          onPointerDown={event => {
            if (busyRef.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
            event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
            promptResizeRef.current = { pointerId: event.pointerId, lastY: event.clientY }; setIsResizingPrompt(true);
          }}
          onPointerMove={event => {
            const resize = promptResizeRef.current;
            if (!resize || resize.pointerId !== event.pointerId) return;
            event.preventDefault(); const delta = resize.lastY - event.clientY; resize.lastY = event.clientY;
            setPromptHeight(current => clampPromptHeight(current + delta));
          }} onPointerUp={finishPromptResize} onPointerCancel={finishPromptResize} onLostPointerCapture={finishPromptResize}
          onKeyDown={event => { if (!busy && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) { event.preventDefault(); event.stopPropagation(); setPromptHeight(current => clampPromptHeight(current + (event.key === 'ArrowUp' ? 24 : -24))); } }}>
          <span className="h-1 w-12 rounded-full bg-current shadow-sm transition-colors" />
        </button>
        <textarea ref={promptRef} value={displayPrompt} onChange={handlePromptChange} disabled={busy} aria-label="Edit prompt" aria-autocomplete="list" aria-controls={mention ? mentionListId : undefined} aria-activedescendant={mention && mentionOptions.length ? `${mentionListId}-${mentionOptions[mentionIndex % mentionOptions.length].reference.id}` : undefined} placeholder={isExpanding ? 'Optional: describe what should appear in the new areas. Type @ to use a reference.' : isWholeImage ? 'Describe what to change across the image (no mask needed). Type @ to use a reference.' : 'What would you like to change? Type @ to use a reference.'} spellCheck={false} className={PROMPT_TEXTAREA_CLASS} style={{ height: `${promptHeight}px`, minHeight: '96px', maxHeight: 'min(600px, calc(100dvh - 17.5rem))', outline: 'none', boxShadow: 'none' }}
          onPaste={(event: React.ClipboardEvent<HTMLTextAreaElement>) => {
            const files = getClipboardImages(event.clipboardData);
            if (files.length) { event.preventDefault(); void addReferences(files); }
          }}
          onKeyDown={event => {
            if (!mention || event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey) return;
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMention(undefined); return; }
            if (!mentionOptions.length) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault(); event.stopPropagation();
              setMentionIndex(current => (current + (event.key === 'ArrowDown' ? 1 : mentionOptions.length - 1)) % mentionOptions.length);
            } else if (event.key === 'Enter' || event.key === 'Tab') {
              event.preventDefault(); event.stopPropagation(); insertMention(mentionOptions[mentionIndex % mentionOptions.length].text);
            }
          }} />
        {mention && <div id={mentionListId} role="listbox" aria-label="Edit image references" className="absolute inset-x-3 bottom-full z-50 mb-2 max-h-60 overflow-y-auto rounded-xl border border-gray-700 bg-[#1c2128] shadow-2xl sm:left-4 sm:right-auto sm:w-72">
          {mentionOptions.length ? mentionOptions.map((option, index) => <button key={option.reference.id} id={`${mentionListId}-${option.reference.id}`} type="button" role="option" aria-selected={index === mentionIndex % mentionOptions.length} onMouseDown={event => event.preventDefault()} onClick={() => insertMention(option.text)} className={`flex w-full items-center gap-3 p-2 text-left text-sm transition-colors ${index === mentionIndex % mentionOptions.length ? 'bg-violet-600/20 text-white' : 'text-gray-300 hover:bg-gray-800'}`}>
            <img src={option.reference.data} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" /><span className="min-w-0 truncate">{option.label}<span className="ml-2 text-[10px] text-gray-400">{option.text}</span></span>
          </button>) : <p className="p-3 text-xs text-gray-400">No matching reference.</p>}
        </div>}
      </div>
      <div role="status" className="px-4 py-2 text-xs text-gray-400">{modelError || (providerRoute.provider && `Provider · ${PROVIDER_LABELS[providerRoute.provider]}`)}</div>
      <div className={PROMPT_TOOLBAR_CLASS}>
        <div className={PROMPT_SETTINGS_CLASS} role="group" aria-label="Edit settings">
          <Dropdown label="Edit model" value={imageModel ?? 'No edit model'} options={editModels.map(model => ({ ...model, disabled: !isOpenAIImageModel(model.value) && model.value !== NANO_BANANA_3_MODEL && (!nanoCanvasSupported || references.length > getGalleryEditReferenceLimit(model.value)) }))} onSelect={value => { if (busyRef.current) return; setImageModel(value as ImageModelId); setError(null); setGenerationStarted(false); }} icon={ImageIcon} compact disabled={busy || !editModels.length || settings.loading || !!settings.error} />
          {isOpenAIImageModel(imageModel) && <Dropdown label="Quality" value={quality} options={SUNBURST_QUALITY_OPTIONS} onSelect={(value: OpenAIImageOptions['quality']) => { if (!busyRef.current) setQuality(value); }} icon={Sparkles} compact disabled={busy} />}
          {imageModel === NANO_BANANA_3_MODEL && <>
            <Dropdown label="Resolution" value={nb3Resolution} options={NANO_BANANA_3_RESOLUTIONS.map(val => ({ value: val, label: val }))} onSelect={(value: NanoBanana3Resolution) => { if (!busyRef.current) { setNb3Resolution(value); setGenerationStarted(false); } }} compact disabled={busy} />
            <Dropdown label="Thinking" value={nb3Thinking} options={NANO_BANANA_3_THINKING_LEVELS.map(val => ({ value: val, label: val[0].toUpperCase() + val.slice(1) }))} onSelect={(value: NanoBanana3ThinkingLevel) => { if (!busyRef.current) { setNb3Thinking(value); setGenerationStarted(false); } }} compact disabled={busy} />
          </>}
          <ImageCountControl count={count} onChange={value => { if (!busyRef.current) { setCount(value); setGenerationStarted(false); } }} disabled={busy} />
        </div>
        <div className={PROMPT_ACTIONS_CLASS}>
          {enhancement.originalPrompt != null && <button type="button" disabled={busy} onClick={() => { setPrompt(enhancement.originalPrompt!); setEnhancement({}); setError(null); }} className={PROMPT_REVERT_CLASS} aria-label="Revert edit prompt" title="Restore the brief before Enhance"><RotateCcw className="w-4 h-4" /><span>Revert</span></button>}
          <button type="button" onClick={() => { setMention(undefined); void handleEnhance(); }} disabled={busy || !!modelError || !textAvailable || !prompt.trim() || !canvas || !!referenceError} className={promptEnhanceClass(isEnhancing, false)} aria-label="Enhance edit prompt" title={isEnhancing ? 'Enhancing...' : 'Enhance prompt'}>{isEnhancing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}</button>
          <button type="button" onClick={() => void handleGenerate()} disabled={!canGenerate} className={promptGenerateClass(canGenerate)} aria-label="Generate image edit" title={isStale ? 'Enhance again or revert to your original prompt for the selected model.' : imageCostPreview?.description}>
            <div className="relative z-10 flex flex-col items-center gap-0.5 leading-tight">
              {isGenerating ? <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-gray-200"><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-400" />Adding to queue…</span> : <>
                <span className="flex items-center gap-1.5 whitespace-nowrap text-xs">{isStale ? 'Re-enhance required' : 'Generate image'}{isStale ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <Sparkles className="h-3.5 w-3.5 shrink-0 fill-black" />}</span>
                {!isStale && imageCostPreview && <span className="whitespace-nowrap text-[10px] font-medium opacity-80">{imageCostPreview.label}</span>}
              </>}
            </div>
          </button>
        </div>
      </div>
    </div> : !preview && !sourceFailed && mode === 'select' && <p className="px-1 text-xs text-gray-500">Draw around the part you want to edit. Then describe your change below.</p>}
    {expandError && !preview && <p role="alert" className="px-1 text-xs text-red-400">{expandError} <button type="button" className="rounded-lg bg-violet-600 px-3 py-2 text-white" onClick={() => setExpanded(undefined)}>Retry expansion</button></p>}
    {isStale && <p role="status" className="px-1 text-xs text-amber-300">References or model changed. Enhance again or revert before generating.</p>}
    {referenceError && <p role="status" className="px-1 text-xs text-amber-300">{referenceError}</p>}
    {canvasError && <p role="status" className="px-1 text-xs text-amber-300">{canvasError}</p>}
    {editCanvas && !nanoCanvasSupported && !canvasError && imageModel !== NANO_BANANA_3_MODEL && <p className="px-1 text-[11px] text-gray-500">GPT Image keeps this canvas. Nano Banana needs a standard image ratio.</p>}
    {error && <p role="alert" className="px-1 text-xs text-red-400">{error}</p>}
    {generationStarted && <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-lime-300"><Check className="h-3.5 w-3.5" /> {lastQueuedIds.length} image{lastQueuedIds.length === 1 ? '' : 's'} added to the queue.</p>}
    <div ref={resultsRef}><GalleryEditResults source={image} jobs={jobs} selectedId={preview?.id} onSelect={id => setPreviewId(id)} /></div>
  </section>;
};
