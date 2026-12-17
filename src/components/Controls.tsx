import { BrainstormTextToggle } from './BrainstormTextToggle';
import { brainstormSummary } from '../lib/brainstorm/brainstormLabels';
import { submitOnEnter } from './submitOnEnter';
import { getReferenceImageLimit, imageReferenceError, toggleWholeImageEditSource } from '../lib/images/imageReferences';
import { useProviderWorkspace } from './ProviderRoutingSettings';
import { resolveImageDraft } from '../lib/images/imageDraftValidation';
import { videoDraftError } from '../lib/video/videoDraftValidation';
import { resolveProvider, PROVIDER_LABELS } from '../lib/providers';
import { SavedReferenceImages } from './SavedReferenceImages';
import { getClipboardImages } from '../lib/references/clipboardImages';
import { claimSavedFileDrag, saveDroppedReferences } from '../lib/references/savedReferenceFiles';
import { displayReferencePrompt, storeReferencePrompt } from '../lib/references/dynamicReferences';
import { getStableImageTag } from '../lib/references/referenceTokens';
import { personColor } from './PersonAssignment';
import { SavedPeople } from './SavedPeople';
import { addSavedPersonToDraft, findPersonMentions, getPersonDefinitions, getPersonGroups, getPersonId, getPersonTag } from '../lib/references/personReferences';
import { getImageCostPreview, type ImageCostSample } from '../lib/images/imageCostPreview';
import { Dropdown } from './ControlDropdown';
import { ImageCountControl, PROMPT_PANEL_CLASS, PROMPT_INPUT_CLASS, PROMPT_TEXTAREA_CLASS, PROMPT_TOOLBAR_CLASS, PROMPT_SETTINGS_CLASS, PROMPT_ACTIONS_CLASS, PROMPT_REVERT_CLASS, promptResizeClass, promptEnhanceClass, promptGenerateClass } from './PromptComposerUI';
import { OpenAIImageSettings } from './OpenAIImageSettings';
import { H3MaxDuration, H3MaxSettings, getH3MaxImageLabel, getH3MaxUIState } from './H3MaxSettings';
import { estimateH3MaxCost } from '../lib/video/h3MaxPricing';
import { hydrateH3MaxReferenceDimensions, isH3ReferenceDimensionKnown } from '../lib/video/h3MaxReferenceMetadata';
import { H3_MAX_MODE_OPTIONS, type H3MaxSelection } from '../lib/video/h3Max';
import { normalizeH3MaxDraft, removeH3MaxReferenceImages, setH3MaxImageRole, type H3MaxImageRole } from '../lib/video/h3MaxConfig';
import { ImageReferenceSummary } from './ImageReferenceSummary';
import { ImageEditArea } from './ImageEditArea';
import { getOpenAIImageOptions, getOpenAIImageSize, getSunburstReferences, getImagePromptContextKey, isOpenAIImageModel, getOpenAIImageOutputError, validateOpenAIImageOptions, validateOpenAIImageSize } from '../lib/images/openaiImage';
import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Sparkles, Pencil, X, Wand2, Plus, Minus, Loader2, ImagePlus, ChevronDown, ChevronUp, Check, Ratio, Scan, LayoutTemplate, Save, Trash2, RefreshCw, Eraser, Lightbulb, User, Users, Zap, Image as ImageIcon, Play, FileImage, FolderOpen, GripVertical, Video, Clock, Volume2, Music, Film, DollarSign, SkipForward, Rewind, FastForward, RotateCcw, AlertTriangle } from 'lucide-react';
import { GenerationConfig, ReferenceImage, ReferenceVideo, ReferenceAudio, Template, BrainstormCategory, SavedReferenceImage, IMAGE_MODEL_OPTIONS, VIDEO_MODEL_OPTIONS, VIDEO_ASPECT_RATIO_OPTIONS, DEFAULT_VIDEO_MODEL, GenerationMode, VideoModelId, VideoOperation, VideoPromptIntent, VideoAspectRatio, VideoQuality, VideoDuration, estimateVideoCost, getVideoPromptIntent, getPromptEnhancementTarget, isEnhancedPromptStale } from '../types';
import { enhancePrompt, enhanceVideoPrompt } from '../services/geminiService';
import { compressImage, refreshMediaAccessUrl, estimateBase64Size, saveReferenceImage, getReferenceGallery, deleteReferenceImage, uploadVideoBlobToPublicUrl } from '../services/storageService';
import { YouTubeChannelRef } from './YouTubeChannelRef';
import { resolveTextModelPreferences } from '../lib/prompts/textModels';
import { getImageModelLabel, getTextModelLabel, getVideoModelLabel, TEXT_MODEL_OPTIONS } from '../types';
import { createPromptPreparation } from '../lib/prompts/promptPreparation';
import type { TextTaskStage } from '../services/geminiClient';
import { getBrainstormSampleError, type BrainstormGenerationRequest, type BrainstormGenerationMode } from '../lib/brainstorm/brainstormGeneration';
import { isBrainstormOwnerCurrent, updateBrainstormOwner } from '../lib/brainstorm/brainstormOwner';
import { getOriginalImagePrompt } from '../lib/prompts/promptHistory';
import { updateImageDraftPrompt, getSunburstEditIntent, supportsWholeImageEdit } from '../lib/images/imagePrompting';
import { isValidEditRegion } from '../lib/images/imageEditRegion';
import { handleCardActivationKey } from '../lib/gallery/cardKeyboard';
import { MAX_VIDEO_UPLOAD_BYTES, MAX_VIDEO_UPLOAD_MB } from '../lib/references/mediaUploadLimits';
import { useUnloadWarning } from '../lib/shared/unloadWarning';
import { assignSeedanceFrames } from '../lib/video/seedanceFrames';
import { getYouTubeDraftKey, prepareYouTubeBrainstormDraft, type YouTubeBrainstormPreparation } from '../lib/youtube/youtubeBrainstorm';

import { SeedreamSettings } from './SeedreamSettings';
import { DEFAULT_SEEDREAM_OPTIONS, getSeedreamDraftError, SEEDREAM_MODEL, type SeedreamOptions } from '../lib/images/seedream55';
import { NanoBanana3Settings } from './NanoBanana3Settings';
import {
  getNanoBanana3DraftError,
  getNanoBanana3OutputCountBounds,
  NANO_BANANA_3_MODE_LABELS,
  NANO_BANANA_3_MODES,
  NANO_BANANA_3_MODEL,
  normalizeNanoBanana3Options,
  type NanoBanana3Mode,
  type NanoBanana3Options,
} from '../lib/images/nanoBanana3';
import { EVO_H3_MODEL } from '../lib/video/evoH3Max';
import { EVO_H3_ACTIONS, EvoH3MaxSettings, getEvoH3Limits, selectEvoH3Max } from './EvoH3MaxSettings';
import { MAGI2_LIMITS, MAGI2_MODEL } from '../lib/video/magi2';
import { MAGI2_CLIP_MIME, getMagi2Images, getMagi2Limits } from '../lib/video/magi2Config';
import { MAGI2_ACTIONS, Magi2Settings, selectMagi2 } from './Magi2Settings';
import { estimateMuseVideo2Cost, getMuseVideo2Limits, MUSE_VIDEO_2_MODEL, MUSE_VIDEO_2_MODE_LABELS } from '../lib/video/museVideo2';
import { getMuseVideo2Hint, MuseVideo2Settings, selectMuseVideo2 } from './MuseVideo2Settings';
import { MuseVideo2Brainstorm } from './MuseVideo2Brainstorm';
import { estimateOmniCost, getOmniDurationOptions, getOmniFrames, getOmniMode, normalizeOmniDuration, OMNI_ASPECT_RATIOS, OMNI_LIMITS, OMNI_MODEL, OMNI_OPERATIONS, OMNI_QUALITIES, OMNI_UPSCALE_QUALITIES } from '../lib/video/omniFlash';
import { estimateHappyWanCost, getHappyWanLimits, getHappyWanMode, getHappyWanTier, HAPPY_WAN_ASPECT_RATIOS, HAPPY_WAN_CLIP_MIME, HAPPY_WAN_LIMITS, HAPPY_WAN_MODE_LABELS, HAPPY_WAN_MODEL, HAPPY_WAN_OPERATIONS, normalizeHappyWanDuration, type HappyWanAspectRatio } from '../lib/video/happyWan';
import { HappyWanSettings, selectHappyWan } from './HappyWanSettings';
import { clearImageEditSelection, getImageOperation, IMAGE_EDIT_SOURCE_REQUIRED, IMAGE_OPERATION_OPTIONS, resolveImageOperation, setImageOperation } from '../lib/images/imageOperation';
import { isSeedanceModel, isSeedanceQuality, SEEDANCE_LIMITS, SEEDANCE_QUALITIES, SEEDANCE_DURATION_OPTIONS, seedanceDraftDuration, seedanceMode } from '../lib/video/seedance';
import { FAL_SEEDANCE_MODEL, FAL_SEEDANCE_QUALITIES, estimateFalSeedance25RangeUsd, estimateFalSeedance25Usd, falSeedanceLimits, isFalSeedanceMime, isFalSeedanceModel } from '../lib/video/falSeedance25';
import type { FalSeedanceOptions } from '../types';
import { sanitizeFalSeedanceOptions } from '../lib/gallery/recreateDraft';
interface ControlsProps {
  config: GenerationConfig;
  imageCostHistory?: ImageCostSample[];
  onChange: React.Dispatch<React.SetStateAction<GenerationConfig>>;
  onClearDraft?: () => void;
  onGenerate: () => void;
  onBrainstormGenerate?: (request: BrainstormGenerationRequest) => void | string | Promise<void | string>;
  isBrainstormPreparing?: boolean;
  hasBrainstormSample?: boolean;
  onBrainstormContextChange?: () => void;
  isDraftLoading?: boolean;
  promptLoadVersion?: number;
  activeRequests: number;
  generationProgress?: { completed: number; total: number } | null;
  templates: Template[];
  onSaveTemplate: (name: string) => void;
  onUpdateTemplate: (template: Template) => void;
  onDeleteTemplate: (id: string) => void;
  onSelectTemplate: (template: Template) => void;
}

const falSeedanceQualities = FAL_SEEDANCE_QUALITIES.map(value => ({ label: value, value }));
const falDurations = (max: number) => [
  { label: `Auto (4–${max}s)`, value: '-1' },
  ...Array.from({ length: max - 3 }, (_, i) => ({ label: `${max - i}s`, value: String(max - i) })),
];
const falSeedanceDurations = falDurations(falSeedanceLimits(FAL_SEEDANCE_MODEL).outputSeconds);
const falSeedanceActions = [
  { label: 'Generate', value: 'generate' },
  { label: 'Edit source video', value: 'edit' }, { label: 'Extend source video', value: 'extend' },
];

const seedreamActions = [
  { label: 'Text to image', value: 'text-to-image' }, { label: 'Edit images', value: 'edit' }, { label: 'Layerize', value: 'layerize' },
];
const nanoBanana3Actions = NANO_BANANA_3_MODES.map(value => ({ label: NANO_BANANA_3_MODE_LABELS[value], value }));
const STANDARD_ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'] as const;
const STANDARD_RESOLUTIONS = ['1K', '2K', '4K'] as const;
const nativeVideoAccept = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm';
const nativeAudioAccept = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.aif,.aiff';

// fal's 12-file pool excludes keyframes and a target soundtrack. Pending reads
// and Undo must use the same capacity, including when one finishes after the other.
export const getH3ReferenceLimits = (draft: GenerationConfig, state = getH3MaxUIState(draft)) => {
  if (!state.available) return { images: 0, videos: 0, audios: 0 };
  const { imageLimit: images, capabilities, targetSoundtrack } = state;
  const videos = capabilities.videos.max, audios = capabilities.audios.max;
  if (state.mode !== 'reference_to_video') return { images, videos, audios };
  const keyframes = images - capabilities.images.max;
  const references = draft.referenceImages.length - keyframes;
  const clips = draft.referenceVideos?.length || 0;
  const recordings = targetSoundtrack ? 0 : draft.referenceAudios?.length || 0;
  return {
    images: Math.max(0, Math.min(images, keyframes + 12 - clips - recordings)),
    videos: Math.max(0, Math.min(videos, 12 - references - recordings)),
    audios: targetSoundtrack ? audios : Math.max(0, Math.min(audios, 12 - references - clips)),
  };
};

const isH3MetadataOnlyUpdate = (before: GenerationConfig, after: GenerationConfig): boolean => {
  const { referenceImages: beforeImages, referenceVideos: beforeVideos, ...beforeDraft } = before;
  const { referenceImages: afterImages, referenceVideos: afterVideos, ...afterDraft } = after;
  const oldValues = beforeDraft as unknown as Record<string, unknown>, newValues = afterDraft as unknown as Record<string, unknown>;
  if (Object.keys({ ...oldValues, ...newValues }).some(key => oldValues[key] !== newValues[key])) return false;
  const sameReferences = (oldReferences: (ReferenceImage | ReferenceVideo)[], newReferences: (ReferenceImage | ReferenceVideo)[]) => oldReferences.length === newReferences.length && oldReferences.every((reference, index) => {
    const oldReference = reference as unknown as Record<string, unknown>, newReference = newReferences[index] as unknown as Record<string, unknown>;
    return Object.keys({ ...oldReference, ...newReference }).filter(key => key !== 'width' && key !== 'height').every(key => oldReference[key] === newReference[key]);
  });
  return sameReferences(beforeImages, afterImages) && sameReferences(beforeVideos || [], afterVideos || []);
};

const getMimeType = (file: File | Blob, name?: string): string => {
  if (file.type) return file.type;
  if (name) {
    const ext = name.split('.').pop()?.toLowerCase();
    switch (ext) {
        case 'png': return 'image/png';
        case 'jpg': 
        case 'jpeg': return 'image/jpeg';
        case 'webp': return 'image/webp';
        case 'bmp': return 'image/bmp';
        case 'gif': return 'image/gif';
        case 'tif':
        case 'tiff': return 'image/tiff';
        case 'heic': return 'image/heic';
        case 'heif': return 'image/heif';
        case 'mp4': return 'video/mp4';
        case 'mov': return 'video/quicktime';
        case 'webm': return 'video/webm';
        case 'ogg':
        case 'oga': return 'audio/ogg';
        case 'aac': return 'audio/aac';
        case 'm4a': return 'audio/mp4';
        case 'mp3': return 'audio/mpeg';
        case 'wav': return 'audio/wav';
        case 'flac': return 'audio/flac';
        case 'aif':
        case 'aiff': return 'audio/aiff';
    }
  }
  return 'application/octet-stream';
};

const readFileAsBase64 = (file: File | Blob, mimeType?: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    // The data URL carries the Blob's type, and the upload later takes its content type from it.
    reader.readAsDataURL(mimeType && file.type !== mimeType ? new Blob([file], { type: mimeType }) : file);
  });
};

const readMediaDuration = (url: string, kind: 'video' | 'audio'): Promise<number | undefined> => {
  return new Promise(resolve => {
    const media = document.createElement(kind);
    let settled = false;
    let timeout = 0;
    const finish = (duration?: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      media.onloadedmetadata = null;
      media.onerror = null;
      media.removeAttribute('src');
      media.load();
      resolve(duration);
    };
    timeout = window.setTimeout(() => finish(), 5000);
    media.preload = 'metadata';
    media.onloadedmetadata = () => finish(
      Number.isFinite(media.duration) && media.duration > 0 ? media.duration : undefined
    );
    media.onerror = () => finish();
    media.src = url;
  });
};

const readVideoDuration = (url: string): Promise<number | undefined> => readMediaDuration(url, 'video');
// A saved Video Edit result has no length of its own (-1 = source length), so measure it like an uploaded file.
export const galleryVideoDuration = async (media: { url: string; videoOutputDuration?: number; videoDuration?: number }): Promise<number | undefined> => {
  const known = media.videoOutputDuration != null && media.videoOutputDuration > 0 ? media.videoOutputDuration : media.videoDuration;
  return known && known > 0 ? known : readVideoDuration(media.url);
};
const readAudioDuration = (url: string): Promise<number | undefined> => readMediaDuration(url, 'audio');

const uploadReferenceVideo = async (file: File, allowNativeWebm = false): Promise<ReferenceVideo> => {
  const mimeType = getMimeType(file, file.name);
  const normalizedMime = mimeType.toLowerCase();
  if (!normalizedMime.includes('mp4') && !normalizedMime.includes('quicktime') && !normalizedMime.includes('mov') && !(allowNativeWebm && normalizedMime === 'video/webm')) {
    throw new Error(`${file.name || 'Video'} must be an MP4, MOV${allowNativeWebm ? ', or WebM' : ''} file.`);
  }
  if (file.size === 0) {
    throw new Error(`${file.name || 'Video'} is empty or could not be read.`);
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error(`${file.name || 'Video'} is larger than the ${MAX_VIDEO_UPLOAD_MB} MB limit.`);
  }

  // iOS can invalidate a picker-backed File after an async boundary. Convert
  // it to a plain Blob and start the upload while the change event is active,
  // then keep only the durable HTTPS URL in React state.
  const uploadBlob = file.slice(0, file.size, mimeType);
  const previewUrl = URL.createObjectURL(uploadBlob);
  const uploadPromise = uploadVideoBlobToPublicUrl(
    uploadBlob,
    mimeType,
    'vref_video',
    normalizedMime === 'video/webm' ? 'webm' : normalizedMime.includes('quicktime') || normalizedMime.includes('mov') ? 'mov' : 'mp4',
  );
  const durationPromise = readVideoDuration(previewUrl);

  try {
    const [publicUrl, duration] = await Promise.all([uploadPromise, durationPromise]);
    if (!publicUrl) {
      throw new Error(`${file.name || 'Video'} could not be uploaded. Check your connection and try again.`);
    }
    return {
      id: Math.random().toString(36).substr(2, 9),
      url: publicUrl,
      mimeType,
      duration,
      size: file.size,
    };
  } finally {
    URL.revokeObjectURL(previewUrl);
  }
};

// --- Reference Tile Action Popover ---
interface RefActionItem {
  id: string;
  icon: React.ElementType;
  label: string;
  active?: boolean;
  tone?: 'amber' | 'cyan' | 'lime' | 'red' | 'gray';
  disabled?: boolean;
  onClick: () => void;
}

interface RefActionPopoverProps {
  anchorRect: DOMRect;
  items: RefActionItem[];
  children?: React.ReactNode;
  compactActions?: boolean;
  /** Opened from the keyboard: focus the first available action once the panel is shown. */
  focusOnOpen?: boolean;
  onClose: () => void;
}

const RefActionPopover: React.FC<RefActionPopoverProps> = ({ anchorRect, items, children, compactActions, focusOnOpen, onClose }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  // Compute an initial anchored position from the anchor rect so the element is rendered
  // at (approximately) the correct place on the very first paint. Using transform(-50%, ...)
  // avoids needing to know the panel's own width/height on first render. We also pick an
  // initial top/bottom guess based on where the anchor sits on screen, so the transition
  // doesn't visibly slide when the final placement matches our guess.
  const guessBelow = anchorRect.top < 200;
  const initialLeft = anchorRect.left + anchorRect.width / 2;
  const initialTop = guessBelow ? anchorRect.bottom + 8 : anchorRect.top - 8;
  const initialYTranslate = guessBelow ? '0' : '-100%';
  const initialOrigin = guessBelow ? 'center top' : 'center bottom';
  const [style, setStyle] = useState<React.CSSProperties>({
    position: 'fixed',
    top: `${initialTop}px`,
    left: `${initialLeft}px`,
    transform: `translate(-50%, ${initialYTranslate}) scale(0.95)`,
    transformOrigin: initialOrigin,
    opacity: 0,
    zIndex: 9999,
    pointerEvents: 'none',
  });
  const [placement, setPlacement] = useState<'top' | 'bottom'>('top');
  const [caretLeft, setCaretLeft] = useState<number>(0);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    if (!panelRef.current) return;
    // Layout dimensions ignore the opening scale animation.
    const panelWidth = panelRef.current.offsetWidth;
    const naturalHeight = panelRef.current.offsetHeight;
    const margin = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const anchorCenterX = anchorRect.left + anchorRect.width / 2;
    const spaceAbove = anchorRect.top;
    const spaceBelow = viewportH - anchorRect.bottom;
    const placeBottom = spaceAbove < naturalHeight + margin && spaceBelow > spaceAbove;
    const nextPlacement: 'top' | 'bottom' = placeBottom ? 'bottom' : 'top';
    const maxHeight = Math.max(48, (placeBottom ? spaceBelow : spaceAbove) - margin * 2);
    const panelHeight = Math.min(naturalHeight, maxHeight);

    // Clamp center x so the panel stays within viewport margins
    const halfW = panelWidth / 2;
    const minCenter = margin + halfW;
    const maxCenter = viewportW - halfW - margin;
    const centerX = Math.max(minCenter, Math.min(maxCenter, anchorCenterX));

    const desiredTop = placeBottom ? anchorRect.bottom + margin : anchorRect.top - margin - panelHeight;
    const top = Math.max(margin, Math.min(viewportH - panelHeight - margin, desiredTop));
    const origin = placeBottom ? 'center top' : 'center bottom';

    setStyle({
      position: 'fixed',
      top: `${top}px`,
      left: `${centerX}px`,
      transform: 'translateX(-50%) scale(1)',
      transformOrigin: origin,
      opacity: 1,
      zIndex: 9999,
      pointerEvents: 'auto',
      transition: 'transform 150ms ease-out, opacity 150ms ease-out',
      '--ref-popover-max-height': `${maxHeight}px`,
    } as React.CSSProperties);
    setPlacement(nextPlacement);
    // caret x is relative to the panel's left edge
    const panelLeftEdge = centerX - halfW;
    setCaretLeft(Math.max(10, Math.min(panelWidth - 10, anchorCenterX - panelLeftEdge)));
    setReady(true);
  }, [anchorRect, children, compactActions]);

  useEffect(() => {
    if (ready && focusOnOpen) panelRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [ready, focusOnOpen]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleViewportChange = (event: Event) => { if (!(event.target instanceof Node) || !panelRef.current?.contains(event.target)) onClose(); };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleViewportChange);
    // Capture scroll events from any scrollable ancestor, but NOT touchmove
    // so touch scrolling the page still closes cleanly on mobile
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [onClose]);

  const toneClasses = (tone: RefActionItem['tone'], active: boolean, disabled: boolean): string => {
    if (disabled) return 'bg-gray-900 text-gray-600 cursor-not-allowed border-gray-800';
    if (active) {
      switch (tone) {
        case 'amber': return 'bg-amber-500 text-black border-amber-500';
        case 'cyan': return 'bg-cyan-500 text-black border-cyan-500';
        case 'lime': return 'bg-lime-500 text-black border-lime-500';
        case 'red': return 'bg-red-500 text-white border-red-500';
        default: return 'bg-gray-700 text-white border-gray-600';
      }
    }
    switch (tone) {
      case 'amber': return 'bg-gray-800 text-gray-200 border-gray-700 hover:bg-amber-500 hover:text-black hover:border-amber-500 active:bg-amber-500 active:text-black';
      case 'cyan': return 'bg-gray-800 text-gray-200 border-gray-700 hover:bg-cyan-500 hover:text-black hover:border-cyan-500 active:bg-cyan-500 active:text-black';
      case 'lime': return 'bg-gray-800 text-gray-200 border-gray-700 hover:bg-lime-500 hover:text-black hover:border-lime-500 active:bg-lime-500 active:text-black';
      case 'red': return 'bg-gray-800 text-gray-200 border-gray-700 hover:bg-red-500 hover:text-white hover:border-red-500 active:bg-red-500 active:text-white';
      default: return 'bg-gray-800 text-gray-200 border-gray-700 hover:bg-gray-700 active:bg-gray-700';
    }
  };

  return createPortal(
    <div
      ref={panelRef}
      style={style}
      className={`w-[240px] max-w-[calc(100vw-16px)] rounded-xl border shadow-2xl ${compactActions ? 'border-gray-700 bg-[#0d1117] p-1.5' : 'border-gray-700 bg-[#1c2128] p-2'}`}
      onMouseDown={(e) => e.stopPropagation()}
      role="menu"
      aria-hidden={!ready}
    >
      <div className="overflow-y-auto" style={{ maxHeight: `calc(var(--ref-popover-max-height, 100dvh) - ${compactActions ? 14 : 18}px)` }}>
      {children}
      <div className={compactActions ? 'space-y-0.5' : 'grid grid-cols-2 items-stretch gap-1.5'}>
        {items.map((item, index) => {
          const Icon = item.icon;
          const centerLastItem = items.length % 2 === 1 && index === items.length - 1;
          return (
            <button
              key={item.id}
              onClick={item.disabled ? undefined : item.onClick}
              disabled={item.disabled}
              title={item.label}
              className={compactActions ? `flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/50 ${item.disabled ? 'cursor-not-allowed text-gray-600' : item.tone === 'red' ? 'text-gray-400 hover:bg-red-500/10 hover:text-red-300' : item.active ? 'bg-[#1b2330] text-white' : 'text-gray-400 hover:bg-gray-800/50 hover:text-gray-200'}` : `flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-[10px] font-semibold transition-colors ${
                centerLastItem ? 'col-span-2 w-[calc(50%-3px)] justify-self-center' : 'w-full'
              } ${toneClasses(item.tone, !!item.active, !!item.disabled)}`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className={`${compactActions ? 'min-w-0 truncate' : 'whitespace-nowrap'} leading-none`}>{item.label}</span>
            </button>
          );
        })}
      </div>
      </div>
      <div
        className={`absolute w-2 h-2 border-gray-700 rotate-45 ${compactActions ? 'bg-[#0d1117]' : 'bg-[#1c2128]'}`}
        style={{
          left: `${caretLeft - 4}px`,
          ...(placement === 'top'
            ? { bottom: '-5px', borderRight: '1px solid', borderBottom: '1px solid', borderColor: 'rgb(55 65 81)' }
            : { top: '-5px', borderLeft: '1px solid', borderTop: '1px solid', borderColor: 'rgb(55 65 81)' }),
        }}
      />
    </div>,
    document.body
  );
};

export const Controls: React.FC<ControlsProps> = ({
  config,
  imageCostHistory = [],
  onChange,
  onClearDraft,
  onGenerate,
  onBrainstormGenerate,
  isBrainstormPreparing = false,
  hasBrainstormSample = false,
  onBrainstormContextChange,
  isDraftLoading = false,
  promptLoadVersion = 0,
  activeRequests,
  generationProgress,
  templates,
  onSaveTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onSelectTemplate,
}) => {
  const refInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const generationBarRef = useRef<HTMLDivElement>(null);
  const promptResizeRef = useRef<{ pointerId: number; lastY: number } | null>(null);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [enhanceStage, setEnhanceStage] = useState<TextTaskStage>('preparing');
  const [enhanceModelLabel, setEnhanceModelLabel] = useState('');
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [referenceReads, setReferenceReads] = useState<{ draft: object; count: number } | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  useEffect(() => { setAttachmentError(null); }, [config.mode, config.imageModel, config.videoModel, config.videoOperation, config.h3MaxMode, config.museVideo2Mode]);
  const [sizeAdjustment, setSizeAdjustment] = useState<{ size: string; text: string } | null>(null);
  useEffect(() => {
    setGenerationError(null);
  }, [config.prompt, config.originalPrompt, config.referenceImages, config.imageModel, config.seedreamOptions, config.nanoBanana3Options, config.mode, config.videoModel, config.videoProvider, config.videoOperation, config.h3MaxMode, config.magi2Mode, config.museVideo2Mode, config.happyWanOptions]);
  const latestConfigRef = useRef(config);
  useLayoutEffect(() => { latestConfigRef.current = config; }, [config]);
  const selectedVideoModel = config.videoModel || DEFAULT_VIDEO_MODEL;
  const selectedModel = config.mode === 'video' ? selectedVideoModel : config.imageModel;
  const { settings, route: providerRoute } = useProviderWorkspace(selectedModel);
  const isActiveModel = (model: string) => IMAGE_MODEL_OPTIONS.some(option => option.value === model)
    || VIDEO_MODEL_OPTIONS.some(option => option.value === model)
    || TEXT_MODEL_OPTIONS.some(option => option.value === model);
  const enabled = (model: string) => !settings.loading && !settings.error && settings.preferences[model] !== 'off' && isActiveModel(model);
  const imageModelOptions = IMAGE_MODEL_OPTIONS.filter(option => enabled(option.value));
  const videoModelOptions = VIDEO_MODEL_OPTIONS.filter(option => enabled(option.value)).map(option => {
    if (option.value !== 'seedance-2.5') return option;
    let provider = option.value === selectedModel ? providerRoute.provider : undefined;
    if (!provider) {
      try { provider = resolveProvider(option.value, settings.preferences[option.value], providerRoute.available); } catch { /* No route is currently available. */ }
    }
    return provider === 'evolink' || provider === 'fal' ? { ...option, label: provider === 'fal' ? 'Seedance 2.5 US' : 'Seedance 2.5 Relaxed' } : option;
  });
  const modelOptions = config.mode === 'video' ? videoModelOptions : imageModelOptions;
  const modelAvailable = enabled(selectedModel) && !!providerRoute.provider && !providerRoute.error;
  const textAvailable = TEXT_MODEL_OPTIONS.some(option => enabled(option.value));
  const routeMessage = settings.error || (settings.loading ? 'Loading workspace model settings…' : !modelOptions.length
    ? `No ${config.mode} models enabled. Enable one in workspace settings.` : !enabled(selectedModel)
    ? 'The saved model is disabled. Choose an enabled model.' : providerRoute.error || (!providerRoute.provider ? 'Checking provider route…' : undefined));
  const latestSubmission = useRef({ preferences: settings.preferences, isDraftLoading });
  latestSubmission.current = { preferences: settings.preferences, isDraftLoading };
  const checkTextSubmission = (model: string, allowDimensionUpdates = false) => {
    if (latestSubmission.current.isDraftLoading || latestSubmission.current.preferences !== settings.preferences || !enabled(model))
      throw new Error('Workspace settings changed. Review enabled models before submitting.');
    if (latestConfigRef.current !== config && !(allowDimensionUpdates && isH3MetadataOnlyUpdate(config, latestConfigRef.current)))
      throw new Error('The draft changed. Review the current prompt and settings before submitting.');
  };
  const h3DimensionAttemptsRef = useRef(new Map<string, string>());
  const h3DimensionsMountedRef = useRef(true);
  useEffect(() => {
    h3DimensionsMountedRef.current = true;
    return () => { h3DimensionsMountedRef.current = false; };
  }, []);
  const preEnhancePrompt = (config.mode === 'image'
    ? getOriginalImagePrompt(config.prompt, config.originalPrompt)
    : config.originalPrompt) ?? null;
  const [isMinimized, setIsMinimized] = useState(false);
  const lastPromptLoadRef = useRef(0);
  useLayoutEffect(() => {
    if (lastPromptLoadRef.current === promptLoadVersion) return;
    if (isMinimized) { setIsMinimized(false); return; }
    const field = textareaRef.current;
    if (!field) return;
    lastPromptLoadRef.current = promptLoadVersion;
    field.setSelectionRange(0, 0);
    field.scrollTop = 0;
  }, [promptLoadVersion, isMinimized]);
  const [isDragging, setIsDragging] = useState(false);
  const insertSourceUploadRef = useRef<{ draft: object } | null>(null);
  const insertDraftKeyFor = (draftConfig: GenerationConfig) => JSON.stringify([promptLoadVersion, draftConfig.mode, draftConfig.videoModel, draftConfig.videoProvider, draftConfig.magi2Mode, draftConfig.museVideo2Mode, draftConfig.videoOperation, draftConfig.h3MaxMode]);
  const insertDraftKey = insertDraftKeyFor(config);
  const insertUploadDraftRef = useRef({ key: insertDraftKey, token: {} });
  const videoUploadDraft = insertUploadDraftRef.current.key === insertDraftKey ? insertUploadDraftRef.current.token : {};
  // Discarded renders must not invalidate work belonging to the committed draft.
  useLayoutEffect(() => { insertUploadDraftRef.current = { key: insertDraftKey, token: videoUploadDraft }; }, [insertDraftKey, videoUploadDraft]);
  const [videoUploads, setVideoUploads] = useState<{ draft: object; count: number } | null>(null);
  const uploadingReferenceVideos = videoUploads?.draft === videoUploadDraft ? videoUploads.count : 0;
  const setUploadingReferenceVideos = (update: (count: number) => number) => setVideoUploads(previous => {
    // Old completions must neither occupy nor release the current draft's slots.
    if (videoUploadDraft !== insertUploadDraftRef.current.token) return previous;
    return { draft: videoUploadDraft, count: update(previous?.draft === videoUploadDraft ? previous.count : 0) };
  });
  const galleryDropEpochRef = useRef(0);
  const galleryDropChainRef = useRef<Promise<void>>(Promise.resolve());
  useLayoutEffect(() => () => {
    // A template, Re-create, or unmount retires pending reads, unlike an ordinary edit.
    insertUploadDraftRef.current = { ...insertUploadDraftRef.current, token: {} };
    galleryDropEpochRef.current += 1;
    galleryDropChainRef.current = Promise.resolve();
  }, [promptLoadVersion]);
  useUnloadWarning(uploadingReferenceVideos > 0);

  useLayoutEffect(() => {
    const element = generationBarRef.current;
    if (!element) return;

    const updateGallerySafeArea = () => {
      const barHeight = element.getBoundingClientRect().height;
      const bottomInset = Number.parseFloat(window.getComputedStyle(element).bottom) || 0;
      document.documentElement.style.setProperty(
        '--generation-bar-safe-area',
        `${Math.ceil(barHeight + bottomInset + 12)}px`,
      );
    };

    updateGallerySafeArea();
    const resizeObserver = new ResizeObserver(updateGallerySafeArea);
    resizeObserver.observe(element);
    window.addEventListener('resize', updateGallerySafeArea);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateGallerySafeArea);
      document.documentElement.style.removeProperty('--generation-bar-safe-area');
    };
  }, [isMinimized]);

  // Mention Dropdown State
  const [mentionState, setMentionState] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
    position: { top: number; left: number } | null;
  }>({ active: false, query: '', startIndex: -1, position: null });
  const [mentionIndex, setMentionIndex] = useState(0);
  
  // Resizable Prompt State
  const MIN_PROMPT_HEIGHT = 96;
  const MAX_PROMPT_HEIGHT = 600;
  const [promptHeight, setPromptHeight] = useState(MIN_PROMPT_HEIGHT);
  const [isResizingPrompt, setIsResizingPrompt] = useState(false);

  // Template Manager State
  const [isTemplateMenuOpen, setIsTemplateMenuOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [isNamingTemplate, setIsNamingTemplate] = useState(false);
  const templateButtonRef = useRef<HTMLButtonElement>(null);
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const [templateMenuPos, setTemplateMenuPos] = useState({ bottom: 0, left: 0 });

  // Brainstorm config only; accepted batches belong to the gallery workflow.
  const [brainstormCategory, setBrainstormCategory] = useState<BrainstormCategory>('youtube_thumbnail');
  const [brainstormError, setBrainstormError] = useState<string | null>(null);
  const brainstormSubmitRef = useRef(false);
  const [isBrainstormPanelOpen, setIsBrainstormPanelOpen] = useState(false);
  const [brainstormIdeaCount, setBrainstormIdeaCount] = useState(5);
  const [brainstormGenerationMode, setBrainstormGenerationMode] = useState<BrainstormGenerationMode>('sample_first');
  const brainstormAutoMinimizedRef = useRef(false);
  useEffect(() => {
    if (brainstormAutoMinimizedRef.current && !hasBrainstormSample) {
      brainstormAutoMinimizedRef.current = false;
      setIsMinimized(false);
    }
  }, [hasBrainstormSample, isMinimized]);
  const brainstormButtonRef = useRef<HTMLButtonElement>(null);
  const brainstormPanelRef = useRef<HTMLDivElement>(null);
  const [brainstormPanelPos, setBrainstormPanelPos] = useState({ bottom: 0, left: 0 });
  const MIN_BRAINSTORM_IDEAS = 1;
  const MAX_BRAINSTORM_IDEAS = 20;

  // Reference Gallery State
  const [refGallery, setRefGallery] = useState<SavedReferenceImage[]>([]);
  const [refGalleryError, setRefGalleryError] = useState<string | null>(null);
  const [isRefGalleryOpen, setIsRefGalleryOpen] = useState(false);
  const [refGalleryTab, setRefGalleryTab] = useState<'images' | 'people'>('images');
  const [fileDropTab, setFileDropTab] = useState<'images' | 'people' | null>(null);
  const [fileDropError, setFileDropError] = useState<{ tab: 'images' | 'people'; message: string } | null>(null);
  const [savingDroppedImages, setSavingDroppedImages] = useState(false);
  const peopleFileDrop = useRef<((files: File[]) => Promise<void>) | null>(null);
  const libraryRefresh = useRef<Promise<SavedReferenceImage[]> | null>(null);
  const libraryImport = useRef<Promise<void> | null>(null);
  const libraryLifetime = useRef<AbortSignal>(undefined);
  const [draggedRefId, setDraggedRefId] = useState<string | null>(null);
  const [isDraggingToGallery, setIsDraggingToGallery] = useState(false);
  const [isDraggingSavedRef, setIsDraggingSavedRef] = useState(false); // New state for visual feedback
  const [draggedGalleryItem, setDraggedGalleryItem] = useState<SavedReferenceImage | null>(null); // Track gallery item being dragged
  const refGalleryRef = useRef<HTMLDivElement>(null);
  const galleryDropdownRef = useRef<HTMLDivElement>(null); // New ref for the portal content
  const [refGalleryPos, setRefGalleryPos] = useState({ bottom: 0, left: 0 });

  // Undo state for reference removal and clearing the composer.
  const [undoStack, setUndoStack] = useState<{ images: ReferenceImage[]; positions?: number[]; prompt?: string; imagePromptCategory?: GenerationConfig['imagePromptCategory']; promptPreparation?: GenerationConfig['promptPreparation']; youtubeSource?: GenerationConfig['youtubeSource']; personGroups?: GenerationConfig['personGroups']; h3MaxOptions?: GenerationConfig['h3MaxOptions']; clearedConfig?: GenerationConfig }[]>([]);

  // Reference tile action popover state
  type RefPopoverKind = 'image' | 'video' | 'audio';
  const [activeRefPopover, setActiveRefPopover] = useState<{ kind: RefPopoverKind; id: string; rect: DOMRect; fromKeyboard: boolean } | null>(null);
  const [editAreaSourceId, setEditAreaSourceId] = useState<string | null>(null);
  const refPopoverOpenerRef = useRef<HTMLElement | null>(null);
  const openRefPopover = (kind: RefPopoverKind, id: string, e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fromKeyboard = e.type === 'keydown';
    refPopoverOpenerRef.current = fromKeyboard ? e.currentTarget : null;
    setActiveRefPopover(prev => (prev && prev.kind === kind && prev.id === id ? null : { kind, id, rect, fromKeyboard }));
  };
  const closeRefPopover = () => setActiveRefPopover(null);
  // Enter or Space on a focused tile opens its actions. Ctrl, Cmd and Alt combinations stay with the composer
  // shortcuts, so Ctrl/Cmd+Enter still generates.
  const handleRefTileKeyDown = (kind: RefPopoverKind, id: string, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    handleCardActivationKey(e, () => openRefPopover(kind, id, e));
  };
  // A tile opened from the keyboard gets focus back when its actions close, unless focus moved elsewhere. As a layout
  // effect this runs before a dialog opened from the actions (Edit area) records where to return focus on close.
  useLayoutEffect(() => {
    if (activeRefPopover) return;
    const opener = refPopoverOpenerRef.current;
    refPopoverOpenerRef.current = null;
    if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
  }, [activeRefPopover]);

  useEffect(() => {
    const controller = new AbortController();
    libraryLifetime.current = controller.signal;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setFileDropTab(null);
    setFileDropError(null);
  }, [isRefGalleryOpen, refGalleryTab]);

  // Refresh shared access when the library opens; never keep revoked cards indefinitely.
  useEffect(() => {
    let cancelled = false;
    // A reopen during a multi-file import must not install a partial, older list.
    const refresh = libraryImport.current
      ? libraryImport.current.catch(() => {}).then(() => getReferenceGallery())
      : getReferenceGallery();
    libraryRefresh.current = refresh;
    const loadRefGallery = async () => {
      try {
        const images = await refresh;
        if (!cancelled) { setRefGallery(images); setRefGalleryError(null); }
      } catch (error) {
        // Keep the last loaded list: a failed refresh is not an empty library.
        if (!cancelled) setRefGalleryError(error instanceof Error ? error.message : 'Saved references could not be loaded.');
      } finally {
        if (libraryRefresh.current === refresh) libraryRefresh.current = null;
      }
    };
    void loadRefGallery();
    return () => { cancelled = true; };
  }, [isRefGalleryOpen]);

  // Update gallery dropdown position when opened
  useEffect(() => {
    if (isRefGalleryOpen && refGalleryRef.current) {
      const rect = refGalleryRef.current.getBoundingClientRect();
      setRefGalleryPos({
        bottom: Math.min(window.innerHeight - 80, window.innerHeight - rect.top + 8),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 344))
      });
    }
  }, [isRefGalleryOpen]);

  // --- Config Handlers ---
  const updateConfig = (key: keyof GenerationConfig, value: any) => {
    onChange(key === 'prompt' ? { ...updateImageDraftPrompt(config, value), promptPreparation: undefined } : { ...config, [key]: value });
  };

  const isH3VideoConfig = config.mode === 'video' && config.videoModel === 'minimax-h3' && providerRoute.provider === 'fal';
  const isEvoH3 = config.mode === 'video' && config.videoModel === EVO_H3_MODEL && providerRoute.provider === 'evolink';
  const isMagi2 = config.mode === 'video' && config.videoModel === MAGI2_MODEL;
  const magi2Mode = config.magi2Mode ?? 'text_only';
  const magi2Limits = isMagi2 ? getMagi2Limits(magi2Mode) : undefined;
  const isMuseVideo2 = config.mode === 'video' && config.videoModel === MUSE_VIDEO_2_MODEL;
  const museVideo2Mode = config.museVideo2Mode ?? 'text_to_video';
  const museLimits = isMuseVideo2 ? getMuseVideo2Limits(museVideo2Mode) : undefined;
  const museImageReferences = museVideo2Mode !== 'text_to_video' && museVideo2Mode !== 'image_to_video';
  const museVideoLabel = (index: number) => museVideo2Mode === 'continue_video' && index === 0 ? 'Previous video'
    : museLimits && index < museLimits.videos ? `@Video${index + 1}` : 'Extra video';
  const museAudioLabel = (index: number) => museLimits && index < museLimits.audios ? `@Audio${index + 1}` : 'Extra audio';
  const displayedImages = isMagi2 ? getMagi2Images(config) : config.referenceImages;
  const evoH3Mode = config.h3MaxMode === 'image_to_video' || config.h3MaxMode === 'reference_to_video' ? config.h3MaxMode : 'text_to_video';
  const evoLimits = isEvoH3 ? getEvoH3Limits(config) : undefined;
  const orderedMedia = isEvoH3 || isMagi2 || isMuseVideo2;
  const orderedFrames = isEvoH3 && evoH3Mode === 'image_to_video' || isMagi2 && magi2Mode === 'image_to_video';
  const orderedImageLabel = (index: number) => isMuseVideo2
    ? museImageReferences && museLimits && index < museLimits.images ? `@Image${index + 1}` : museVideo2Mode === 'image_to_video' && index === 0 ? 'First frame' : 'Extra image'
    : orderedFrames && index < 2
    ? index === 0 ? 'First frame' : 'Last frame' : `Image ${index + 1}`;
  const h3State = getH3MaxUIState(config);
  const h3Limits = isH3VideoConfig ? getH3ReferenceLimits(config, h3State) : undefined;
  const h3UsesImageFrames = isH3VideoConfig && h3State.mode === 'image_to_video';
  const h3PromptSupported = !isH3VideoConfig || (h3State.available && h3State.capabilities.prompt !== 'unsupported');
  const promptDisabledMessage = h3PromptSupported ? undefined : 'This action uses the attached media. Text prompts are not used.';
  useEffect(() => {
    if (!h3PromptSupported) setMentionState(current => current.active ? { ...current, active: false } : current);
  }, [h3PromptSupported]);
  useEffect(() => {
    const attempts = h3DimensionAttemptsRef.current;
    if (!isH3VideoConfig) { attempts.clear(); return; }
    const images = config.referenceImages || [], videos = config.referenceVideos || [];
    const currentKeys = new Set([...images.map(image => `image:${image.id}`), ...videos.map(video => `video:${video.id}`)]);
    for (const key of attempts.keys()) if (!currentKeys.has(key)) attempts.delete(key);
    const needsDimensions = (reference: { width?: number; height?: number }) => !isH3ReferenceDimensionKnown(reference.width) || !isH3ReferenceDimensionKnown(reference.height);
    const imageRequests = images.filter(image => needsDimensions(image) && attempts.get(`image:${image.id}`) !== image.data).map(image => ({ ...image }));
    const videoRequests = videos.filter(video => needsDimensions(video) && attempts.get(`video:${video.id}`) !== video.url).map(video => ({ ...video }));
    if (!imageRequests.length && !videoRequests.length) return;
    for (const image of imageRequests) attempts.set(`image:${image.id}`, image.data);
    for (const video of videoRequests) attempts.set(`video:${video.id}`, video.url);
    void hydrateH3MaxReferenceDimensions({ ...config, referenceImages: imageRequests, referenceVideos: videoRequests }).then(loaded => {
      if (!h3DimensionsMountedRef.current) return;
      const loadedImages = new Map(loaded.referenceImages.map(image => [image.id, image]));
      const loadedVideos = new Map(loaded.referenceVideos.map(video => [video.id, video]));
      onChange(current => {
        if (current.mode !== 'video' || current.videoModel !== 'minimax-h3') return current;
        let changed = false;
        const merge = <T extends { width?: number; height?: number }>(reference: T, dimensions: { width?: number; height?: number }): T => {
          const patch: { width?: number; height?: number } = {};
          if (!isH3ReferenceDimensionKnown(reference.width) && isH3ReferenceDimensionKnown(dimensions.width)) patch.width = dimensions.width;
          if (!isH3ReferenceDimensionKnown(reference.height) && isH3ReferenceDimensionKnown(dimensions.height)) patch.height = dimensions.height;
          if (patch.width === undefined && patch.height === undefined) return reference;
          changed = true;
          return { ...reference, ...patch };
        };
        const referenceImages = current.referenceImages.map(image => {
          const dimensions = loadedImages.get(image.id);
          return dimensions && dimensions.data === image.data ? merge(image, dimensions) : image;
        });
        const referenceVideos = (current.referenceVideos || []).map(video => {
          const dimensions = loadedVideos.get(video.id);
          return dimensions && dimensions.url === video.url ? merge(video, dimensions) : video;
        });
        return changed ? { ...current, referenceImages, referenceVideos } : current;
      });
    }).catch(() => { /* Keep the conservative unknown-shape estimate. */ });
  }, [isH3VideoConfig, config.referenceImages, config.referenceVideos, onChange]);
  // Older saved image templates can predate video/audio reference arrays.
  const currentReferenceVideos = config.referenceVideos || [];
  const currentReferenceAudios = config.referenceAudios || [];
  const isFalSeedance = config.mode === 'video' && providerRoute.provider === 'fal' && isFalSeedanceModel(config.videoModel);
  const supportsSeedanceFrames = config.videoModel === 'seedance-2.5';
  const falCaps = isFalSeedance && isFalSeedanceModel(config.videoModel) ? falSeedanceLimits(config.videoModel) : undefined;
  const falMode = isFalSeedance ? seedanceMode(config.referenceImages, currentReferenceVideos, currentReferenceAudios, config.videoOperation) : undefined;
  const falOptions = config.falSeedanceOptions || {};
  const updateFalOptions = (patch: FalSeedanceOptions) => onChange(current => ({
    ...current, falSeedanceOptions: { ...current.falSeedanceOptions, ...patch },
    ...(patch.draft ? { videoQuality: '480p' as const } : {}),
  }));
  const seedanceLimits = falCaps ?? (isSeedanceModel(config.videoModel) ? SEEDANCE_LIMITS[config.videoModel] : undefined);
  const isOmniVideoConfig = config.mode === 'video' && config.videoModel === OMNI_MODEL;
  const isHappyWan = config.mode === 'video' && config.videoModel === HAPPY_WAN_MODEL;
  const happyWanLimits = isHappyWan ? getHappyWanLimits(config.videoOperation) : undefined;
  const happyWanMode = isHappyWan ? getHappyWanMode(config) : undefined;
  const happyWanTier = isHappyWan ? getHappyWanTier(config.happyWanOptions) : undefined;
  const omniGenerates = isOmniVideoConfig && (config.videoOperation || 'generate') === 'generate';
  // Omni Generate takes up to 3 reference videos; Edit, Extend and Upscale take one source. No audio files.
  const openRouterVideo = config.mode === 'video' && isSeedanceModel(config.videoModel) && providerRoute.provider === 'openrouter';
  const maxReferenceVideos = openRouterVideo ? 0 : h3Limits ? h3Limits.videos
    : magi2Limits ? magi2Limits.videos
    : museLimits ? museLimits.videos
    : happyWanLimits ? happyWanLimits.videos
    : evoLimits ? evoLimits.videos
    : isOmniVideoConfig ? omniGenerates ? OMNI_LIMITS.referenceVideos : 1
    : falMode === 'image_to_video' ? 0
    : (config.videoOperation === 'edit' || config.videoOperation === 'extend') && !isFalSeedance ? 1 : seedanceLimits?.videos ?? 3;
  const maxReferenceAudios = openRouterVideo ? 0 : museLimits ? museLimits.audios : magi2Limits ? magi2Limits.audios : happyWanLimits ? happyWanLimits.audios : evoLimits ? evoLimits.audios : h3Limits ? h3Limits.audios : isOmniVideoConfig || falMode === 'image_to_video' ? 0 : seedanceLimits?.audios ?? 3;
  const isSeedream = config.mode === 'image' && config.imageModel === SEEDREAM_MODEL;
  const seedream = { ...DEFAULT_SEEDREAM_OPTIONS, ...config.seedreamOptions };
  const isLayerize = isSeedream && seedream.mode === 'layerize';
  const isNanoBanana3 = config.mode === 'image' && config.imageModel === NANO_BANANA_3_MODEL;
  const nb3 = normalizeNanoBanana3Options(config.nanoBanana3Options, config);
  const nb3PromptOptional = isNanoBanana3 && ['layer-decomposition', 'dense-perception', 'segment'].includes(nb3.mode);
  const maxReferenceImages = museLimits?.images ?? h3Limits?.images ?? evoLimits?.images ?? getReferenceImageLimit({ ...config, videoProvider: config.mode === 'video' ? providerRoute.provider : config.videoProvider });

  // Limits follow committed edits; Clear invalidates reads immediately, even before a render.
  const attachLimits = {
    images: maxReferenceImages, audios: maxReferenceAudios, videos: maxReferenceVideos,
    museVideo2Mode: isMuseVideo2 ? museVideo2Mode : undefined,
    get epoch() { return galleryDropEpochRef.current; },
  };
  const attachLimitsRef = useRef(attachLimits);
  useLayoutEffect(() => {
    // A different Muse action can give the same file a different meaning.
    if (attachLimitsRef.current.museVideo2Mode !== attachLimits.museVideo2Mode) {
      galleryDropEpochRef.current += 1;
      galleryDropChainRef.current = Promise.resolve();
    }
    attachLimitsRef.current = attachLimits;
  });
  const readingReferences = referenceReads?.draft === videoUploadDraft && referenceReads.count > 0;
  const hasStaleEnhancedPrompt = h3PromptSupported && isEnhancedPromptStale(config);

  const formatVideoModel = (model?: VideoModelId) => model ? getVideoModelLabel(model) : 'Video';
  const formatVideoOperation = (operation?: VideoPromptIntent) => operation === 'upscale' ? 'Upscale'
    : operation === 'edit'
      ? 'Edit'
      : operation === 'continue'
        ? 'Continue'
      : operation === 'extend'
        ? 'Extend'
        : 'Generate';
  const enhancedPromptTargetLabel = config.enhancedForMode === 'video'
    ? config.enhancedForVideoModel === 'minimax-h3' && config.enhancedForH3MaxMode ? H3_MAX_MODE_OPTIONS.find(option => option.value === config.enhancedForH3MaxMode)?.label || 'MiniMax H3 Max' : `${formatVideoModel(config.enhancedForVideoModel)} · ${formatVideoOperation(config.enhancedForVideoOperation)}`
    : config.enhancedForImageModel ? getImageModelLabel(config.enhancedForImageModel) : 'Image';
  const currentPromptTargetLabel = isMuseVideo2 ? `Muse Video 2 · ${MUSE_VIDEO_2_MODE_LABELS[museVideo2Mode]}`
    : config.mode === 'video'
    ? isMagi2 ? `MAGI-2 · ${MAGI2_ACTIONS.find(option => option.value === magi2Mode)?.label}` : isEvoH3 ? `EvoLink · ${EVO_H3_ACTIONS.find(option => option.value === evoH3Mode)?.label}` : isH3VideoConfig ? H3_MAX_MODE_OPTIONS.find(option => option.value === h3State.mode)?.label || 'MiniMax H3 Max' : `${formatVideoModel(config.videoModel)} · ${formatVideoOperation(getVideoPromptIntent(config))}`
    : getImageModelLabel(config.imageModel);
  const hasEnhanceInput = h3PromptSupported && (config.prompt.trim().length > 0
    || config.referenceImages.length > 0
    || (isNanoBanana3 && (nb3.videoUrl.trim().length > 0 || nb3.pdfUrl.trim().length > 0))
    || (config.mode === 'video' && ((config.referenceVideos?.length || 0) > 0 || (config.referenceAudios?.length || 0) > 0)));

  const updateVideoModel = (videoModel: VideoModelId) => {
    if (!enabled(videoModel)) return;
    let videoProvider;
    try { videoProvider = resolveProvider(videoModel, settings.preferences[videoModel], providerRoute.available); } catch { /* Keep enabled models selectable even before their key is added. */ }
    const config = { ...latestConfigRef.current, videoProvider, museVideo2Mode: undefined };
    if (videoProvider === 'openrouter' && isSeedanceModel(videoModel)) {
      onChange({ ...config, videoModel, videoOperation: 'generate', happyWanOptions: undefined, videoAspectRatio: config.videoAspectRatio === 'adaptive' ? '16:9' : config.videoAspectRatio,
        videoQuality: config.videoQuality === '480p' ? config.videoQuality : '720p',
        videoDuration: Math.max(4, Math.min(Math.round(config.videoDuration || 5), 30)) as VideoDuration });
      return;
    }
    if (videoModel === MAGI2_MODEL) {
      onChange(selectMagi2(config));
      return;
    }
    if (videoModel === HAPPY_WAN_MODEL) {
      const next = selectHappyWan(config);
      const trimmedBlobs = new Set<string>();
      for (const { data } of config.referenceImages) if (data?.startsWith('blob:')) trimmedBlobs.add(data);
      for (const { url } of config.referenceVideos || []) if (url?.startsWith('blob:')) trimmedBlobs.add(url);
      for (const { url } of config.referenceAudios || []) if (url?.startsWith('blob:')) trimmedBlobs.add(url);
      // A reattached file can share a URL with an earlier Clear or image removal.
      const retain = (images: ReferenceImage[], draft?: GenerationConfig) => {
        for (const { data } of images) trimmedBlobs.delete(data);
        for (const { url } of draft?.referenceVideos || []) trimmedBlobs.delete(url);
        for (const { url } of draft?.referenceAudios || []) trimmedBlobs.delete(url);
      };
      retain(next.referenceImages, next);
      for (const entry of undoStack) {
        if (!trimmedBlobs.size) break;
        retain(entry.images, entry.clearedConfig);
      }
      for (const url of trimmedBlobs) URL.revokeObjectURL(url);
      onChange(next);
      return;
    }
    if (videoModel === MUSE_VIDEO_2_MODEL) {
      if (config.videoModel !== videoModel) onChange(selectMuseVideo2(config));
      else if (videoProvider !== latestConfigRef.current.videoProvider) onChange({ ...latestConfigRef.current, videoProvider });
      return;
    }
    if (videoModel === EVO_H3_MODEL && videoProvider === 'evolink') {
      onChange(selectEvoH3Max(config));
      return;
    }
    if (videoModel === OMNI_MODEL) {
      // Omni keeps Edit/Extend/Upscale and maps Seedance Ref Edit to Edit;
      // Continue has no Omni equivalent and becomes Generate.
      const operation = config.videoOperation === 'reference_edit' ? 'edit' : config.videoOperation || 'generate';
      const videoOperation: VideoOperation = OMNI_OPERATIONS.some(option => option.value === operation) ? operation : 'generate';
      const qualities = videoOperation === 'upscale' ? OMNI_UPSCALE_QUALITIES : OMNI_QUALITIES;
      onChange({
        ...config,
        videoModel,
        ...(isEvoH3 ? { h3MaxMode: undefined, h3MaxOptions: undefined } : {}),
        happyWanOptions: undefined,
        videoOperation,
        referenceVideos: currentReferenceVideos.map(video => ({ ...video, isContinuation: false })),
        videoDuration: normalizeOmniDuration(getOmniMode({ ...config, videoOperation }), !!getOmniFrames(config.referenceImages).end, Number(config.videoDuration)) as VideoDuration,
        videoQuality: qualities.includes(config.videoQuality) ? config.videoQuality : qualities.includes('720p') ? '720p' : qualities[0],
        videoAspectRatio: videoOperation !== 'generate' ? 'adaptive'
          : OMNI_ASPECT_RATIOS.includes(config.videoAspectRatio as typeof OMNI_ASPECT_RATIOS[number]) ? config.videoAspectRatio : '16:9',
      });
      return;
    }
    if (videoProvider === 'fal' && isFalSeedanceModel(videoModel)) {
      const continuation = currentReferenceVideos.find(video => video.isContinuation);
      const operation = getVideoPromptIntent(config);
      const videoOperation = operation === 'continue' ? 'extend' : operation === 'upscale' || operation === 'reference_edit' ? 'generate' : operation;
      const videos = continuation
        ? [{ ...continuation, isContinuation: false }, ...currentReferenceVideos.filter(video => video !== continuation)]
        : currentReferenceVideos;
      const mode = seedanceMode(config.referenceImages, videos, currentReferenceAudios, videoOperation);
      const seconds = config.videoDuration;
      onChange({ ...config, videoModel, videoOperation, referenceVideos: videos, h3MaxMode: undefined, h3MaxOptions: undefined, happyWanOptions: undefined,
        falSeedanceOptions: sanitizeFalSeedanceOptions(config.falSeedanceOptions),
        audioEnabled: true,
        videoQuality: falOptions.draft ? '480p' : FAL_SEEDANCE_QUALITIES.some(value => value === config.videoQuality) ? config.videoQuality : '720p',
        videoDuration: mode === 'video_edit' || seconds === -1 || !Number.isFinite(seconds) ? -1 : Math.max(4, Math.min(falSeedanceLimits(videoModel).outputSeconds, Math.round(seconds))),
        videoAspectRatio: mode === 'image_to_video' || mode === 'video_edit' || mode === 'video_extend' ? 'adaptive' : config.videoAspectRatio,
      });
      return;
    }
    const isH3 = videoModel === 'minimax-h3';
    const isH3MaxQuality = config.videoQuality === '480p' || config.videoQuality === '768p';
    const targetH3Duration = h3State.capabilities.duration;
    const h3Duration = config.videoDuration === -1 || !Number.isFinite(config.videoDuration)
      ? targetH3Duration?.default || 5
      : Math.max(targetH3Duration?.min || .92, Math.min(targetH3Duration?.max || 15, config.videoDuration));
    const nextOperation: VideoOperation = videoModel === 'seedance-2.5'
      ? config.videoOperation === 'reference_edit'
        ? isFalSeedance ? 'generate' : 'edit'
        : config.videoOperation === 'upscale' ? 'generate' : (config.videoOperation || 'generate')
      : 'generate';
    const nextConfig: GenerationConfig = {
      ...config,
      videoModel,
      ...(isEvoH3 ? { h3MaxMode: undefined, h3MaxOptions: undefined } : {}),
      happyWanOptions: undefined,
      videoOperation: nextOperation,
      videoDuration: isSeedanceModel(videoModel) ? seedanceDraftDuration(videoModel, nextOperation, config.videoDuration) : h3Duration,
      videoQuality: isH3
        ? isH3MaxQuality ? config.videoQuality : '768p'
        : isSeedanceQuality(config.videoQuality) ? config.videoQuality : '720p',
      videoAspectRatio: isH3
        ? config.referenceImages.length > 0 ? 'adaptive' : config.videoAspectRatio === 'adaptive' ? '16:9' : config.videoAspectRatio
        : nextOperation === 'edit' || nextOperation === 'extend' ? 'adaptive' : config.videoAspectRatio,
      audioEnabled: isH3 ? true : config.audioEnabled,
      videoPromptExpansionMode: isH3 ? config.h3MaxOptions?.promptExpansionMode || 'balanced' : config.videoPromptExpansionMode,
    };
    onChange(isH3 ? normalizeH3MaxDraft(nextConfig) : nextConfig);
  };

  const updateH3Mode = (h3MaxMode: H3MaxSelection) => {
    if (!H3_MAX_MODE_OPTIONS.some(option => option.value === h3MaxMode)) return;
    setGenerationError(null);
    // Preserve media and the written brief. Unsupported references remain
    // visible with an actionable validation message instead of being deleted.
    onChange(current => normalizeH3MaxDraft({ ...current, h3MaxMode, videoOperation: 'generate' }));
  };

  const updateVideoOperation = (intent: VideoPromptIntent) => {
    const videoOperation: VideoOperation = intent === 'continue' ? 'generate' : intent;
    const continuationId = intent === 'continue'
      ? currentReferenceVideos.find(video => video.isContinuation)?.id || currentReferenceVideos[0]?.id
      : undefined;
    if (config.videoModel === OMNI_MODEL) {
      const qualities = videoOperation === 'upscale' ? OMNI_UPSCALE_QUALITIES : OMNI_QUALITIES;
      setGenerationError(null);
      onChange({
        ...config,
        videoOperation,
        videoAspectRatio: videoOperation === 'generate'
          ? OMNI_ASPECT_RATIOS.includes(config.videoAspectRatio as typeof OMNI_ASPECT_RATIOS[number]) ? config.videoAspectRatio : '16:9'
          : 'adaptive',
        videoDuration: normalizeOmniDuration(getOmniMode({ ...config, videoOperation }), !!getOmniFrames(config.referenceImages).end, Number(config.videoDuration)) as VideoDuration,
        videoQuality: qualities.includes(config.videoQuality) ? config.videoQuality : qualities.includes('720p') ? '720p' : qualities[0],
      });
      return;
    }
    if (config.videoModel === HAPPY_WAN_MODEL) {
      const nextImages = videoOperation === 'generate'
        ? config.referenceImages
        : config.referenceImages.map(image => image.isFirstFrame || image.isLastFrame ? { ...image, isFirstFrame: false, isLastFrame: false } : image);
      const nextMode = getHappyWanMode({ ...config, videoOperation, referenceImages: nextImages });
      setGenerationError(null);
      onChange({
        ...config,
        videoOperation,
        referenceImages: nextImages,
        referenceVideos: currentReferenceVideos.map(video => video.isContinuation ? { ...video, isContinuation: false } : video),
        videoAspectRatio: videoOperation === 'generate'
          ? HAPPY_WAN_ASPECT_RATIOS.includes(config.videoAspectRatio as HappyWanAspectRatio) ? config.videoAspectRatio : 'adaptive'
          : 'adaptive',
        videoDuration: normalizeHappyWanDuration(nextMode, Number(config.videoDuration)) as VideoDuration,
      });
      return;
    }
    onChange({
      ...config,
      videoOperation,
      ...(isFalSeedance && videoOperation !== 'generate' && config.referenceImages.some(image => image.isFirstFrame || image.isLastFrame)
        ? { referenceImages: config.referenceImages.map(image => ({ ...image, isFirstFrame: false, isLastFrame: false })) } : {}),
      referenceVideos: currentReferenceVideos.map(video => ({ ...video, isContinuation: video.id === continuationId })),
      videoAspectRatio: videoOperation === 'edit' || videoOperation === 'extend' ? 'adaptive' : config.videoAspectRatio,
      videoDuration: videoOperation === 'edit' ? -1 : config.videoDuration,
    });
  };

  const readAttachments = async (read: () => Promise<void>) => {
    if (!isMagi2 && !attachLimitsRef.current.museVideo2Mode) return read();
    const draft = videoUploadDraft;
    const updateReads = (delta: number) => setReferenceReads(previous => {
      if (draft !== insertUploadDraftRef.current.token) return previous;
      return { draft, count: (previous?.draft === draft ? previous.count : 0) + delta };
    });
    updateReads(1);
    try { await read(); }
    catch (error) {
      if (draft === insertUploadDraftRef.current.token) addAttachmentError(error instanceof Error ? error.message : 'Could not read the selected attachment.');
    }
    finally { updateReads(-1); }
  };

  const processImageFiles = (files: (File | Blob)[]) => readAttachments(async () => {
      const epoch = attachLimitsRef.current.epoch;
      setAttachmentError(null);
      const MAX_IMAGES = maxReferenceImages;
      const MAX_SIZE_BYTES = 1024 * 1024; // 1MB threshold for compression
      const currentImages = config.referenceImages || [];
      const remainingSlots = Math.max(0, MAX_IMAGES - currentImages.length);

      // Image providers only read these formats; the Gallery editor refuses the rest up front too.
      // Drop unsupported files before counting slots, so one of them cannot use up the slot a valid file needs.
      // A gallery download can come back with no content type or file name, so look at its first bytes.
      const sniffImageType = async (file: File | Blob) => {
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
        if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
        if (String.fromCharCode(...head.slice(0, 4)) === 'RIFF' && String.fromCharCode(...head.slice(8, 12)) === 'WEBP') return 'image/webp';
        return '';
      };
      // In image mode the first bytes decide the format, so a GIF named photo.jpg is refused too.
      // A file whose first bytes cannot be read counts as unrecognised, so it cannot reject the other files.
      const kinds = await Promise.all(files.map(async file => {
        const named = getMimeType(file, (file as File).name);
        if (config.mode === 'image') return await sniffImageType(file).catch(() => '');
        if (named === 'application/octet-stream') return await sniffImageType(file).catch(() => '') || named;
        return named;
      }));
      if (epoch !== attachLimitsRef.current.epoch) return;
      const supported = config.mode !== 'image' ? files : files.filter((_, index) => ['image/png', 'image/jpeg', 'image/webp'].includes(kinds[index]));
      const unsupportedFormat = supported.length < files.length;

      if (supported.length > remainingSlots) {
        addAttachmentError(`Limit reached: ${MAX_IMAGES} ${MAX_IMAGES === 1 ? 'image' : 'images'} max.`);
      }

      const filesToProcess = supported.slice(0, remainingSlots);
      const newImages: ReferenceImage[] = [];

      for (const file of filesToProcess) {
          const name = (file as File).name;
          let mimeType = kinds[files.indexOf(file)];
          if (isMagi2 && (!getMimeType(file, (file as File).name).startsWith('image/') || !file.size || file.size >= MAGI2_LIMITS.imageMaxMB * 1024 ** 2)) {
            addAttachmentError(`MAGI-2 needs a non-empty image under ${MAGI2_LIMITS.imageMaxMB} MB.`);
            continue;
          }
          if (falCaps && (!isFalSeedanceMime('images', getMimeType(file, (file as File).name)) || file.size > falCaps.imageMB * 1024 ** 2)) {
            addAttachmentError(`Choose a supported reference image up to ${falCaps.imageMB} MB.`);
            continue;
          }
          let data = await readFileAsBase64(file, mimeType);
          if (epoch !== attachLimitsRef.current.epoch) return;

          // Keep image-edit sources intact, including imports made before the
          // user switches from Nano Banana to Sunburst. Image generation sends
          // storage URLs; text Enhance/Brainstorm resize their own request copies.
          // Video references retain the existing import-size optimization.
          const estimatedSize = estimateBase64Size(data);
          if (config.mode !== 'image' && !isMagi2 && estimatedSize > MAX_SIZE_BYTES) {
            try {
              data = await compressImage(data, 1536, 0.85);
              mimeType = 'image/jpeg';
            } catch (e) {
              console.warn("Image compression failed, using original", e);
            }
            if (epoch !== attachLimitsRef.current.epoch) return;
          }

          newImages.push({
            id: Math.random().toString(36).substr(2, 9),
            data,
            mimeType
          });
      }

      if (unsupportedFormat) addAttachmentError('Choose a PNG, JPG or WebP reference image.');

      if (newImages.length > 0) {
        // Merge into the latest draft: reading/compressing the files awaited,
        // and edits, other attachments or a model change may have landed meanwhile.
        // flushSync applies the update now, so the warning reflects what it kept.
        let dropped = 0;
        flushSync(() => onChange(prev => {
          const refs = prev.referenceImages || [];
          const kept = newImages.slice(0, Math.max(0, attachLimitsRef.current.images - refs.length));
          dropped = newImages.length - kept.length;
          return { ...prev, referenceImages: [...refs, ...kept] };
        }));
        if (dropped) setAttachmentError(`Limit reached: ${attachLimitsRef.current.images} ${attachLimitsRef.current.images === 1 ? 'image' : 'images'} max.`);
      }
  });

  // --- Upload Handlers ---
  const handleRefImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from<File>(e.target.files);
      if (refInputRef.current) refInputRef.current.value = '';
      await processImageFiles(files);
    }
  };

  const processVideoFiles = async (files: File[], switchToVideo = false) => {
    if (files.length === 0 || videoUploadDraft !== insertUploadDraftRef.current.token) return;
    if (!isHappyWan || !switchToVideo) setAttachmentError(null);
    if (isMagi2 && files.some(file => !MAGI2_CLIP_MIME.video.test(getMimeType(file, file.name)) || file.size > MAGI2_LIMITS.videoMaxMB * 1024 ** 2)) {
      addAttachmentError(`Choose MP4 or MOV videos up to ${MAGI2_LIMITS.videoMaxMB} MB each.`);
      return;
    }
    if (isHappyWan && files.some(file => !HAPPY_WAN_CLIP_MIME.video.test(getMimeType(file, file.name)) || !file.size || file.size > HAPPY_WAN_LIMITS.videoMaxMB * 1024 ** 2)) {
      addAttachmentError(`Choose non-empty MP4 or MOV videos up to ${HAPPY_WAN_LIMITS.videoMaxMB} MB each.`);
      return;
    }
    if (seedanceLimits && files.some(file => file.size > seedanceLimits.videoMB * 1024 * 1024)) {
      setAttachmentError(`Seedance reference videos must be ${seedanceLimits.videoMB} MB or smaller.`);
      return;
    }
    if (isEvoH3 && files.some(file => file.size > 50 * 1024 * 1024)) {
      setAttachmentError('EvoLink H3 Max reference videos must be 50 MB or smaller.');
      return;
    }
    const isInsert = isH3VideoConfig && h3State.mode === 'insert_video';
    const draft = videoUploadDraft;
    const sourceId = isInsert ? currentReferenceVideos[0]?.id : undefined;
    const needsSource = isInsert && !sourceId;
    if (needsSource && insertSourceUploadRef.current?.draft === draft) {
      addAttachmentError('Wait for the Insert source video to finish uploading before adding more clips.');
      return;
    }
    if (isH3VideoConfig && h3State.mode === 'insert_video' && currentReferenceVideos.length === 0 && files[0].size > 50 * 1024 * 1024) {
      // Dropping the first file would turn a supplemental reference into the
      // source. Keep the entire selection untouched until its source is valid.
      setAttachmentError(`${files[0].name || 'Video'} exceeds the 50 MB H3 Max Insert source limit. Add a valid source first.`);
      return;
    }
    if (isH3VideoConfig && h3State.mode === 'extend_video') {
      const oversized = files.filter(file => file.size > 50 * 1024 * 1024);
      if (oversized.length) setAttachmentError(`${oversized.map(file => file.name || 'Video').join(', ')} exceeds the 50 MB H3 Max Extend source limit.`);
      files = files.filter(file => file.size <= 50 * 1024 * 1024);
      if (!files.length) return;
    }
    const sourceUpload = needsSource ? { draft: draft! } : null;
    if (sourceUpload) insertSourceUploadRef.current = sourceUpload;
    setUploadingReferenceVideos(count => count + files.length);
    try {
      const results: PromiseSettledResult<ReferenceVideo>[] = [];
      if (needsSource) {
        // Supplemental clips must never become the source after its upload fails.
        const source = await Promise.allSettled([uploadReferenceVideo(files[0], isH3VideoConfig)]);
        if (draft !== insertUploadDraftRef.current.token) return;
        if (source[0].status === 'rejected') {
          setAttachmentError(source[0].reason instanceof Error ? source[0].reason.message : 'Source video upload failed.');
          return;
        }
        results.push(...source);
      }
      const clips = needsSource ? files.slice(1) : files;
      const muse = attachLimitsRef.current.museVideo2Mode;
      const uploads = Promise.allSettled(clips.map(file => uploadReferenceVideo(file, isH3VideoConfig || !!muse)));
      if (muse) {
        // Keep @Video1 first even if a later selection or gallery drop finishes
        // sooner. Only draft commits wait their turn, not the uploads.
        const turn = galleryDropChainRef.current.then(() => uploads);
        galleryDropChainRef.current = turn.then(() => undefined);
        results.push(...await turn);
      } else results.push(...await uploads);
      if (draft !== insertUploadDraftRef.current.token) return;
      const newRefs = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      const failures = results.flatMap(result =>
        result.status === 'rejected'
          ? [result.reason instanceof Error ? result.reason.message : 'Video upload failed.']
          : []
      );

      let dropped = 0, sourceChanged = false;
      if (newRefs.length > 0) {
        // Never exceed the latest limit (the operation may have changed while uploading),
        // even if another selection finished first. flushSync applies the update now,
        // so the warning reflects what it kept.
        flushSync(() => onChange(previous => {
          if (draft !== insertUploadDraftRef.current.token || (isInsert && (sourceId ? previous.referenceVideos?.[0]?.id !== sourceId : previous.referenceVideos?.length))) {
            sourceChanged = true;
            return previous;
          }
          const kept = newRefs.slice(0, Math.max(0, attachLimitsRef.current.videos - (previous.referenceVideos?.length || 0)));
          dropped = newRefs.length - kept.length;
          const next = {
            ...previous,
            referenceVideos: [...(previous.referenceVideos || []), ...kept],
            ...(switchToVideo ? { mode: 'video' as const } : {}),
          };
          // This drop's own switch to video mode is not a replacement draft: keep its
          // token so the remaining phases of the same drop (audio, warnings) still run.
          if (switchToVideo) insertUploadDraftRef.current = { key: insertDraftKeyFor(next), token: draft };
          return next;
        }));
      }
      failures.forEach(addAttachmentError);
      if (sourceChanged) addAttachmentError('The Insert source video changed while uploading. Add the clips again for the current source.');
      if (dropped) addAttachmentError(`Limit reached: ${attachLimitsRef.current.videos} ${attachLimitsRef.current.videos === 1 ? 'video' : 'videos'} max.`);
    } finally {
      if (sourceUpload && insertSourceUploadRef.current === sourceUpload) insertSourceUploadRef.current = null;
      setUploadingReferenceVideos(count => Math.max(0, count - files.length));
    }
  };

  // Several attachment problems in one action are all shown.
  // A file name can hold a line break; keep each message on one line so the line checks stay exact.
  const addAttachmentError = (rawMessage: string) => { const message = rawMessage.replace(/[\r\n]+/g, ' '); setAttachmentError(previous => previous?.split('\n').includes(message) ? previous : previous ? `${previous}\n${message}` : message); };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    if (isH3VideoConfig && maxReferenceVideos === 0) {
      setAttachmentError('Choose an H3 Max action that accepts videos before adding a video.');
      if (videoInputRef.current) videoInputRef.current.value = '';
      return;
    }
    const MAX_VIDEOS = maxReferenceVideos;
    // Videos still uploading from an earlier selection already hold their slots.
    const current = (config.referenceVideos?.length || 0) + uploadingReferenceVideos;
    // A model switch can leave more inputs than the new limit; never slice with a negative end.
    const room = Math.max(0, MAX_VIDEOS - current);
    const picked = Array.from(e.target.files) as File[];
    // Clear now, so the same file can be picked again even if this selection becomes obsolete.
    if (videoInputRef.current) videoInputRef.current.value = '';
    await processVideoFiles(picked.slice(0, room));
    if (videoUploadDraft !== insertUploadDraftRef.current.token) return;
    // After processing (which clears earlier errors), keeping any upload error it reported.
    if (picked.length > room) addAttachmentError(`Limit reached: ${MAX_VIDEOS} ${MAX_VIDEOS === 1 ? 'video' : 'videos'} max.`);
  };

  const processAudioFiles = (files: File[], switchToVideo = false) => readAttachments(async () => {
    const epoch = attachLimitsRef.current.epoch;
    const MAX_AUDIOS = maxReferenceAudios;
    const room = Math.max(0, MAX_AUDIOS - (config.referenceAudios?.length || 0));
    if (files.length > room) addAttachmentError(`Limit reached: ${MAX_AUDIOS} ${MAX_AUDIOS === 1 ? 'audio clip' : 'audio clips'} max.`);
    const toAdd = files.slice(0, room);
    if (isMagi2 && toAdd.some(file => !MAGI2_CLIP_MIME.audio.test(getMimeType(file, file.name)) || !file.size || file.size > MAGI2_LIMITS.audioMaxMB * 1024 ** 2)) {
      addAttachmentError(`Choose non-empty MP3 or WAV clips up to ${MAGI2_LIMITS.audioMaxMB} MB each.`);
      return;
    }
    if (isHappyWan && toAdd.some(file => !HAPPY_WAN_CLIP_MIME.audio.test(getMimeType(file, file.name)) || !file.size || file.size > HAPPY_WAN_LIMITS.audioMaxMB * 1024 ** 2)) {
      addAttachmentError(`Choose non-empty MP3 or WAV clips up to ${HAPPY_WAN_LIMITS.audioMaxMB} MB each.`);
      return;
    }
    if (falCaps && toAdd.some(file => !isFalSeedanceMime('audios', getMimeType(file, file.name)) || file.size > falCaps.audioMB * 1024 ** 2)) {
      addAttachmentError(`Choose MP3 or WAV audio files up to ${falCaps.audioMB} MB.`);
      return;
    }
    if (toAdd.length === 0) return;
    const newRefs = await Promise.all(toAdd.map(async file => {
      const url = URL.createObjectURL(file);
      return {
        id: Math.random().toString(36).substr(2, 9),
        url,
        mimeType: getMimeType(file, file.name),
        name: file.name,
        size: file.size,
        duration: await readAudioDuration(url),
      };
    }));
    if (epoch !== attachLimitsRef.current.epoch) {
      newRefs.forEach(ref => URL.revokeObjectURL(ref.url));
      return;
    }
    // Reading durations can take seconds; merge into the latest draft and its latest limit.
    let cut: typeof newRefs = [];
    flushSync(() => onChange(previous => {
      const audios = previous.referenceAudios || [];
      const kept = newRefs.slice(0, Math.max(0, attachLimitsRef.current.audios - audios.length));
      cut = newRefs.slice(kept.length);
      return {
        ...previous,
        referenceAudios: [...audios, ...kept],
        ...(switchToVideo ? { mode: 'video' as const } : {}),
      };
    }));
    // Cut clips never reached the draft: release their object URLs and report them.
    cut.forEach(ref => URL.revokeObjectURL(ref.url));
    if (cut.length) addAttachmentError(`Limit reached: ${attachLimitsRef.current.audios} ${attachLimitsRef.current.audios === 1 ? 'audio clip' : 'audio clips'} max.`);
  });

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    setAttachmentError(null);
    if (isH3VideoConfig && maxReferenceAudios === 0) {
      setAttachmentError('Choose an H3 Max action that accepts audio before adding an audio clip.');
      if (audioInputRef.current) audioInputRef.current.value = '';
      return;
    }
    const files = Array.from<File>(e.target.files);
    if (audioInputRef.current) audioInputRef.current.value = '';
    await processAudioFiles(files);
  };

  const processMuseFiles = async (files: File[]) => {
    if (videoUploadDraft !== insertUploadDraftRef.current.token || !files.length) return;
    const images: File[] = [], videos: File[] = [], audios: File[] = [];
    for (const file of files) {
      const mime = getMimeType(file, file.name);
      if (!file.size) {
        setAttachmentError(`${file.name} is empty or could not be read.`);
        return;
      }
      if (mime.startsWith('image/')) images.push(file);
      else if (/^video\/(?:mp4|mov|quicktime|webm)$/i.test(mime)) videos.push(file);
      else if (mime.startsWith('audio/')) audios.push(file);
      else {
        setAttachmentError(`Unsupported Muse Video 2 attachment: ${file.name}. Choose an image, MP4, MOV, WebM or audio file.`);
        return;
      }
    }
    // Reject an overfull selection as a unit, before uploading anything or
    // changing the numbering used by the prompt.
    if (images.length + config.referenceImages.length > maxReferenceImages ||
        videos.length + currentReferenceVideos.length + uploadingReferenceVideos > maxReferenceVideos ||
        audios.length + currentReferenceAudios.length > maxReferenceAudios) {
      setAttachmentError(`${MUSE_VIDEO_2_MODE_LABELS[museVideo2Mode]} limits: ${maxReferenceImages} ${maxReferenceImages === 1 ? 'image' : 'images'}, ${maxReferenceVideos} ${maxReferenceVideos === 1 ? 'video' : 'videos'}, ${maxReferenceAudios} audio clips. Remove attachments or choose another action.`);
      return;
    }
    setAttachmentError(null);
    // Start video uploads in the picker event, without waiting for image reads.
    await Promise.all([
      images.length && processImageFiles(images),
      videos.length && processVideoFiles(videos),
      audios.length && processAudioFiles(audios),
    ]);
  };

  const handleMuseFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from<File>(event.target.files || []);
    event.target.value = '';
    await processMuseFiles(files);
  };

  const museTextBusy = isMuseVideo2 && (uploadingReferenceVideos > 0 || config.videoProvider !== providerRoute.provider);
  const canEnhance = modelAvailable && textAvailable && !isDraftLoading && !isEnhancing && !hasStaleEnhancedPrompt && hasEnhanceInput && !readingReferences && !museTextBusy;
  const handleEnhance = async () => {
    if (!canEnhance) return;
    const originalPrompt = preEnhancePrompt ?? config.prompt;
    const enhancementTarget = getPromptEnhancementTarget(config);
    setEnhanceError(null);
    setEnhanceStage('preparing');
    setIsEnhancing(true);
    try {
      if (config.mode === 'image') resolveImageDraft(config, true);
      const textOptions = { ...await resolveTextModelPreferences(config.mode === 'video' ? 'video_enhance' : 'enhance'), onStage: setEnhanceStage };
      checkTextSubmission(textOptions.model, isH3VideoConfig);
      setEnhanceModelLabel(getTextModelLabel(textOptions.model));
      let enhanced: string;
      if (config.mode === 'video') {
        const continuationVideo = config.videoOperation === 'extend'
          ? config.referenceVideos?.[0]
          : getVideoPromptIntent(config) === 'continue'
            ? (config.referenceVideos || []).find(v => v.isContinuation)
            : undefined;
        const prevPromptContext = continuationVideo?.previousPrompt || '';
        const promptToEnhance = prevPromptContext
          ? `[PREVIOUS SHOT CONTEXT: ${prevPromptContext}]\n\n[NEW SHOT IDEA: ${config.prompt}]`
          : config.prompt;
        enhanced = await enhanceVideoPrompt(
          promptToEnhance,
          config.referenceImages,
          (config.videoOperation || 'generate') === 'edit' ? -1 : config.videoDuration,
          config.videoModel || DEFAULT_VIDEO_MODEL,
          config.videoOperation || 'generate',
          config.referenceVideos || [],
          config.referenceAudios || [],
          textOptions,
          isEvoH3 ? { mode: evoH3Mode } : isH3VideoConfig ? { mode: h3State.mode, options: config.h3MaxOptions } : undefined,
          isMagi2 ? { mode: magi2Mode, audioEnabled: config.audioEnabled, aspectRatio: config.videoAspectRatio } : undefined,
          isHappyWan ? { audioEnabled: config.audioEnabled, aspectRatio: config.videoAspectRatio, quality: config.videoQuality } : undefined,
          isMuseVideo2 ? { mode: museVideo2Mode, aspectRatio: config.videoAspectRatio } : undefined,
        );
      } else {
        enhanced = await enhancePrompt(config.prompt, config.referenceImages, config, textOptions);
      }
      // A slow Enhance response must never undo a newer draft, action, or
      // reference-role choice. Dimension-only price updates are safe, and
      // their decoded metadata must survive the enhanced prompt update.
      const enhancementDraft = latestConfigRef.current;
      if (isMuseVideo2 && (videoUploadDraft !== insertUploadDraftRef.current.token || latestSubmission.current.isDraftLoading || latestSubmission.current.preferences !== settings.preferences)) return;
      if (enhancementDraft !== config && !(isH3VideoConfig && isH3MetadataOnlyUpdate(config, enhancementDraft))) {
        setEnhanceError('Enhance sırasında prompt veya ayarlar değişti. Güncel seçimler için yeniden Enhance yap.');
        return;
      }
      if (enhanced) {
        onChange({
          ...enhancementDraft,
          ...enhancementTarget,
          prompt: enhanced,
          originalPrompt,
          promptPreparation: createPromptPreparation('enhance', textOptions),
        });
      }
    } catch (e) {
      console.error("Failed to enhance", e);
      setEnhanceError(e instanceof Error ? e.message : 'Prompt Enhance başarısız oldu. Tekrar dene.');
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleRevertEnhancedPrompt = () => {
    if (!h3PromptSupported) return;
    const originalPrompt = config.originalPrompt ?? preEnhancePrompt;
    if (originalPrompt == null) return;
    onChange({
      ...config,
      prompt: originalPrompt,
      originalPrompt: undefined,
      promptPreparation: undefined,
      enhancedForMode: undefined,
      enhancedForImageModel: undefined,
      enhancedForImageContextKey: undefined,
      enhancedForVideoModel: undefined,
      enhancedForVideoOperation: undefined,
      enhancedForVideoReferenceKey: undefined,
      enhancedForH3MaxMode: undefined,
      enhancedForH3MaxOptionsKey: undefined,
    });
    setEnhanceError(null);
  };

  const handleClearAll = () => {
    onClearDraft?.();
    insertUploadDraftRef.current = { ...insertUploadDraftRef.current, token: {} };
    insertSourceUploadRef.current = null;
    galleryDropEpochRef.current += 1;
    galleryDropChainRef.current = Promise.resolve();
    if (attachLimitsRef.current.museVideo2Mode) {
      setReferenceReads(null);
      setVideoUploads(null);
      setAttachmentError(null);
      setMentionState(prev => prev.active ? { ...prev, active: false } : prev);
    }
    if (config.prompt || config.referenceImages.length > 0 || config.personGroups?.length || (config.referenceVideos?.length || 0) > 0 || (config.referenceAudios?.length || 0) > 0) {
        setUndoStack(prev => [...prev.slice(-9), { images: [...config.referenceImages], prompt: config.prompt, imagePromptCategory: config.imagePromptCategory, promptPreparation: config.promptPreparation, youtubeSource: config.youtubeSource, personGroups: getPersonDefinitions(config), h3MaxOptions: config.h3MaxOptions, clearedConfig: config }]);
        const h3MaxOptions = config.h3MaxOptions && { ...config.h3MaxOptions };
        if (h3MaxOptions) {
          for (const key of ['startImageId', 'middleImageId', 'endImageId', 'startImageUrl', 'middleImageUrl', 'endImageUrl', 'middleFrameTime'] as const) delete h3MaxOptions[key];
        }
        onChange({
          ...config,
          prompt: '',
          imagePromptCategory: undefined,
          youtubeSource: undefined,
          originalPrompt: undefined,
          promptPreparation: undefined,
          enhancedForMode: undefined,
          enhancedForImageModel: undefined,
          enhancedForImageContextKey: undefined,
          enhancedForVideoModel: undefined,
          enhancedForVideoOperation: undefined,
          enhancedForVideoReferenceKey: undefined,
          enhancedForH3MaxMode: undefined,
          enhancedForH3MaxOptionsKey: undefined,
          h3MaxOptions,
          referenceImages: [],
          personGroups: [],
          referenceVideos: [],
          referenceAudios: [],
        });
        setEnhanceError(null);
        if (refInputRef.current) refInputRef.current.value = '';
    }
  };

  const handleRemoveImage = (imageId: string) => {
    const removedImage = config.referenceImages.find(img => img.id === imageId);
    if (!removedImage) return;
    const personId = getPersonId(removedImage);
    const images = config.referenceImages.filter(image => personId != null ? getPersonId(image) === personId : image.id === imageId);
    const removedIds = new Set<string>(images.map(image => image.id));
    const definitions = getPersonDefinitions(config);
    setUndoStack(prev => [...prev.slice(-9), {
      images,
      positions: images.map(image => config.referenceImages.indexOf(image)),
      personGroups: personId != null ? definitions.filter(group => group.id === personId) : undefined,
      h3MaxOptions: config.h3MaxOptions,
    }]);
    // This edits only the current draft. Saved People and their photos remain intact.
    onChange(prev => ({ ...(isH3VideoConfig ? removeH3MaxReferenceImages(prev, removedIds) : prev),
      ...(!isH3VideoConfig ? { referenceImages: prev.referenceImages.filter(image => !removedIds.has(image.id)) } : {}),
      personGroups: personId != null ? getPersonDefinitions(prev).filter(group => group.id !== personId) : prev.personGroups,
    }));
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const lastEntry = undoStack[undoStack.length - 1];
    const updatedConfig = { ...config };
    if (lastEntry.clearedConfig) {
      const cleared = lastEntry.clearedConfig;
      const videos = [...(config.referenceVideos || [])];
      (cleared.referenceVideos || []).forEach((video, index) => {
        if (!videos.some(current => current.id === video.id)) videos.splice(index, 0, video);
      });
      const audios = [...(config.referenceAudios || [])];
      (cleared.referenceAudios || []).forEach((audio, index) => {
        if (!audios.some(current => current.id === audio.id)) audios.splice(index, 0, audio);
      });
      Object.assign(updatedConfig, {
        referenceVideos: videos,
        referenceAudios: audios,
        originalPrompt: cleared.originalPrompt,
        enhancedForMode: cleared.enhancedForMode,
        enhancedForImageModel: cleared.enhancedForImageModel,
        enhancedForImageContextKey: cleared.enhancedForImageContextKey,
        enhancedForVideoModel: cleared.enhancedForVideoModel,
        enhancedForVideoOperation: cleared.enhancedForVideoOperation,
        enhancedForVideoReferenceKey: cleared.enhancedForVideoReferenceKey,
        enhancedForH3MaxMode: cleared.enhancedForH3MaxMode,
        enhancedForH3MaxOptionsKey: cleared.enhancedForH3MaxOptionsKey,
      });
    }
    if (lastEntry.images.length > 0) {
      const restored = [...config.referenceImages];
      lastEntry.images.forEach((image, index) => {
        if (restored.some(current => current.id === image.id)) return;
        restored.splice(lastEntry.positions?.[index] ?? restored.length, 0, image);
      });
      updatedConfig.referenceImages = restored;
    }
    if (lastEntry.prompt !== undefined) {
      updatedConfig.prompt = lastEntry.prompt;
      updatedConfig.imagePromptCategory = lastEntry.imagePromptCategory;
      updatedConfig.promptPreparation = lastEntry.promptPreparation;
      updatedConfig.youtubeSource = lastEntry.youtubeSource;
    }
    const savedOptions = lastEntry.h3MaxOptions;
    const inactiveFalH3 = config.mode === 'image' && config.videoModel === 'minimax-h3' && config.videoProvider === 'fal';
    if ((isH3VideoConfig || inactiveFalH3) && savedOptions && lastEntry.images.length) {
      // Restore only roles lost with these images. A later assignment or setting wins.
      const options = { ...config.h3MaxOptions };
      for (const key of ['startImageId', 'middleImageId', 'endImageId'] as const) {
        const id = savedOptions[key];
        if (!id || options[key] || !lastEntry.images.some(image => image.id === id)
          || config.referenceImages.some(image => image.id === id)) continue;
        options[key] = id;
        if (key === 'middleImageId' && savedOptions.middleFrameTime !== undefined) options.middleFrameTime = savedOptions.middleFrameTime;
      }
      if (!lastEntry.clearedConfig && config.h3MaxMode === 'image_to_video' && !config.referenceImages.length && !options.imageFrame && savedOptions.imageFrame) {
        options.imageFrame = savedOptions.imageFrame;
      }
      updatedConfig.h3MaxOptions = options;
    }
    if (lastEntry.personGroups) {
      updatedConfig.personGroups = getPersonDefinitions({ referenceImages: updatedConfig.referenceImages, personGroups: [...(config.personGroups || []), ...lastEntry.personGroups] });
    }
    // Resolve Auto and shared capacity against the merged draft for both kinds of Undo.
    const restoredLimits = isH3VideoConfig ? getH3ReferenceLimits(updatedConfig)
      : isEvoH3 ? getEvoH3Limits(updatedConfig) : null;
    const imageLimit = restoredLimits?.images ?? getReferenceImageLimit(
      config.mode === 'video' && providerRoute.provider && providerRoute.provider !== config.videoProvider
        ? { ...updatedConfig, videoProvider: providerRoute.provider } : updatedConfig);
    if (lastEntry.clearedConfig) {
      const videoCount = updatedConfig.referenceVideos?.length || 0;
      const audioCount = updatedConfig.referenceAudios?.length || 0;
      const videoLimit = restoredLimits?.videos ?? maxReferenceVideos;
      const audioLimit = restoredLimits?.audios ?? maxReferenceAudios;
      if (updatedConfig.referenceImages.length > imageLimit || videoCount > videoLimit || audioCount > audioLimit) {
        setAttachmentError('Could not undo Clear: the current action has no room for the previous media references. Remove references or choose the previous action, then try Undo again.');
        return;
      }
      setAttachmentError(null);
    }
    const undoFullMessage = 'Could not undo: the composer has no room for the removed reference image. Undo after removing another image reference restores that image first.';
    if (!lastEntry.clearedConfig && updatedConfig.referenceImages.length > imageLimit) {
      // Keep an upload error that is already showing and add the Undo warning below it.
      setAttachmentError(previous => previous?.split('\n').includes(undoFullMessage) ? previous : previous ? `${previous}\n${undoFullMessage}` : undoFullMessage);
      return;
    }
    // Clear only this warning; an upload error from something else stays.
    setAttachmentError(previous => previous?.split('\n').filter(line => line !== undoFullMessage).join('\n') || null);
    setUndoStack(prev => prev.slice(0, -1));
    onChange(updatedConfig);
  };

  // --- Template Handlers ---
  const handleToggleTemplateMenu = () => {
      if (!isTemplateMenuOpen && templateButtonRef.current) {
          const rect = templateButtonRef.current.getBoundingClientRect();
          setTemplateMenuPos({
              bottom: window.innerHeight - rect.top + 8,
              left: rect.left
          });
      }
      setIsTemplateMenuOpen(!isTemplateMenuOpen);
      setIsNamingTemplate(false);
      setNewTemplateName('');
  };

  const handleSaveClick = () => {
      setIsNamingTemplate(true);
  };

  const handleConfirmSave = () => {
      if (newTemplateName.trim()) {
          onSaveTemplate(newTemplateName);
          setNewTemplateName('');
          setIsNamingTemplate(false);
          setIsTemplateMenuOpen(false);
      }
  };

  // Move focus into the portaled Templates menu so the next Tab reaches its controls
  useEffect(() => {
    if (isTemplateMenuOpen) templateMenuRef.current?.focus();
  }, [isTemplateMenuOpen]);

  // Click outside listener for template menu
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isTemplateMenuOpen &&
        templateButtonRef.current && !templateButtonRef.current.contains(target) &&
        templateMenuRef.current && !templateMenuRef.current.contains(target)
      ) {
        setIsTemplateMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (!isTemplateMenuOpen || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      setIsTemplateMenuOpen(false);
      templateButtonRef.current?.focus();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isTemplateMenuOpen]);

  // --- Brainstorm Handlers ---
  const handleToggleBrainstormPanel = () => {
    if (!isBrainstormPanelOpen && brainstormButtonRef.current) {
      const rect = brainstormButtonRef.current.getBoundingClientRect();
      setBrainstormPanelPos({
        bottom: window.innerHeight - rect.top + 8,
        left: Math.max(16, rect.left - 150) // Center the panel a bit
      });
    }
    setIsBrainstormPanelOpen(!isBrainstormPanelOpen);
  };

  const imageOperation = getImageOperation(config);
  const updateSeedream = (patch: Partial<SeedreamOptions>) => onChange(current => {
    const options = { ...DEFAULT_SEEDREAM_OPTIONS, ...current.seedreamOptions, ...patch };
    // A native edit uses every attached image in order, not a protected mask.
    // Only an explicit action change clears a previous model's edit selection.
    if (patch.mode && patch.mode !== 'layerize' && options.background === 'transparent') options.outputFormat = 'png';
    return resolveImageOperation({ ...current, seedreamOptions: options,
      referenceImages: patch.mode ? clearImageEditSelection(current.referenceImages) : current.referenceImages });
  });
  const updateNanoBanana3 = (patch: Partial<NanoBanana3Options>) => onChange(current => {
    const prev = normalizeNanoBanana3Options(current.nanoBanana3Options, current);
    const nextOptions = normalizeNanoBanana3Options({ ...prev, ...patch }, current);
    if (patch.background === 'transparent' || (patch.mode && (nextOptions.mode === 'generate' || nextOptions.mode === 'edit') && nextOptions.background === 'transparent')) {
      nextOptions.outputFormat = 'png';
    }
    const aspectRatio = (STANDARD_ASPECT_RATIOS as readonly string[]).includes(nextOptions.aspectRatio)
      ? (nextOptions.aspectRatio as GenerationConfig['aspectRatio'])
      : current.aspectRatio;
    const resolution = (STANDARD_RESOLUTIONS as readonly string[]).includes(nextOptions.resolution)
      ? (nextOptions.resolution as GenerationConfig['resolution'])
      : nextOptions.resolution === '8K'
        ? '4K'
        : current.resolution;
    const modeChanged = patch.mode != null && patch.mode !== prev.mode;
    const clearedRefs = modeChanged && nextOptions.mode !== 'edit'
      ? clearImageEditSelection(current.referenceImages)
      : current.referenceImages;
    return resolveImageOperation({
      ...current,
      aspectRatio,
      resolution,
      nanoBanana3Options: nextOptions,
      referenceImages: clearedRefs,
    });
  });
  const updateImageModel = (imageModel: GenerationConfig['imageModel']) => {
    if (!enabled(imageModel)) return;
    if (imageModel === NANO_BANANA_3_MODEL) {
      onChange(current => {
        const nextOptions = normalizeNanoBanana3Options({
          ...current.nanoBanana3Options,
          aspectRatio: current.nanoBanana3Options?.aspectRatio ?? current.aspectRatio,
          resolution: current.nanoBanana3Options?.resolution ?? current.resolution,
          mode: current.nanoBanana3Options?.mode ?? (getImageOperation(current) === 'edit' ? 'edit' : 'generate'),
        }, current);
        return resolveImageOperation({ ...current, imageModel, nanoBanana3Options: nextOptions });
      });
      return;
    }
    if (imageModel !== SEEDREAM_MODEL) { updateConfig('imageModel', imageModel); return; }
    onChange(current => {
      const options: SeedreamOptions = { ...DEFAULT_SEEDREAM_OPTIONS, ...current.seedreamOptions,
        mode: current.seedreamOptions?.mode ?? (getImageOperation(current) === 'edit' || current.referenceImages.length ? 'edit' : 'text-to-image') };
      return resolveImageOperation({ ...current, imageModel, seedreamOptions: options });
    });
  };
  const openaiImageOptions = getOpenAIImageOptions(config.openaiImageOptions, config.imageModel);
  const sunburstError = isOpenAIImageModel(config.imageModel) && config.mode === 'image' && (
    validateOpenAIImageOptions(openaiImageOptions, config.imageModel)
    || validateOpenAIImageSize(getOpenAIImageSize(config), openaiImageOptions.outputFormat)
    || (config.referenceImages.length > 16 ? 'GPT Image accepts up to 16 reference images.' : null)
    || getOpenAIImageOutputError(openaiImageOptions, imageOperation, getSunburstReferences(config.referenceImages).length)
  );
  // Edit is chosen only by the Action control (or by drawing an area); prompt words never select it.
  const imageEditError = isSeedream || isNanoBanana3 || config.mode !== 'image' || imageOperation !== 'edit' ? null : (() => {
    try {
      const resolved = resolveImageOperation(config);
      return resolved.referenceImages.some(ref => ref.editScope === 'image') && !supportsWholeImageEdit(config.imageModel)
        ? 'Draw an Edit area on the source image, or choose GPT Image 2.6, Nano Banana 2.1, or Nano Banana 3 to edit the whole image.' : null;
    } catch (error) {
      return error instanceof Error ? error.message : IMAGE_EDIT_SOURCE_REQUIRED;
    }
  })();
  const updateImageOperation = (next: GenerationConfig['imageOperation']) => {
    if (next !== 'generate' && next !== 'edit') return;
    setGenerationError(null);
    onChange(current => {
      const updated = setImageOperation(current, next);
      // Edits always save PNG; GIF and SVG are new-image outputs.
      return next === 'edit' && isOpenAIImageModel(updated.imageModel) && getOpenAIImageOptions(updated.openaiImageOptions, updated.imageModel).outputFormat !== 'png'
        ? { ...updated, openaiImageOptions: { ...getOpenAIImageOptions(updated.openaiImageOptions, updated.imageModel), outputFormat: 'png' } } : updated;
    });
  };
  const isBrainstormActive = config.mode === 'image' && isBrainstormPanelOpen && !isMinimized;
  // Brainstorm writes the actual per-idea prompts; an image-only concept is valid there.
  const referenceError = config.mode === 'image' ? imageReferenceError(config.imageModel, config.referenceImages) : null;
  const seedreamError = isSeedream ? getSeedreamDraftError(config.seedreamOptions, config.prompt, config.referenceImages, isBrainstormActive) : null;
  const nanoBanana3Error = isNanoBanana3 ? getNanoBanana3DraftError(nb3, config.prompt, config.referenceImages, isBrainstormActive) : null;
  const hasBrainstormInput = brainstormCategory === 'simple' || config.youtubeSource
    ? Boolean(config.prompt.trim() || config.referenceImages.length) : config.referenceImages.length > 0;
  const handleBrainstorm = async () => {
    if (!canBrainstormGenerate || brainstormSubmitRef.current || !onBrainstormGenerate) return;
    const staged = brainstormGenerationMode === 'sample_first';
    if (staged && getBrainstormSampleError(config)) { setBrainstormError(getBrainstormSampleError(config)); return; }
    if (staged && (hasBrainstormSample || isBrainstormPreparing)) return;
    if (staged && (!providerRoute.provider || providerRoute.error)) {
      setBrainstormError('Önce kullanılabilir bir görsel sağlayıcısı seç.');
      return;
    }
    const owner = brainstormOwnerRef.current;
    let starting = true;
    const isCurrent = () => isBrainstormOwnerCurrent(owner, brainstormOwnerRef.current, starting);
    brainstormSubmitRef.current = true;
    setBrainstormError(null);
    try {
      const pendingPreferences = resolveTextModelPreferences('brainstorm');
      const preferences = pendingPreferences instanceof Promise ? await pendingPreferences : pendingPreferences;
      checkTextSubmission(preferences.model);
      if (staged && !isCurrent()) throw new Error('Taslak veya seçimler değişti. Güncel seçimlerle yeniden başlat.');
      resolveImageDraft(config, true);
      const batchId = await onBrainstormGenerate({ settings: config, category: brainstormCategory, ideaCount: brainstormIdeaCount,
        textModel: preferences.model, reasoningEffort: preferences.reasoningEffort, thinkingLevel: preferences.thinkingLevel,
        generationMode: brainstormGenerationMode, imageProvider: staged ? providerRoute.provider : undefined, isCurrent });
      starting = false;
      if (staged && typeof batchId === 'string') {
        setIsBrainstormPanelOpen(false);
        if (brainstormIdeaCount * config.count > 1) {
          brainstormAutoMinimizedRef.current = true;
          setIsMinimized(true);
        }
      }
    } catch (error) {
      setBrainstormError(error instanceof Error ? error.message : 'Could not start Brainstorm.');
    } finally {
      starting = false;
      // Prevent two click callbacks in the same render from launching twice.
      queueMicrotask(() => { brainstormSubmitRef.current = false; });
    }
  };

  const handleYouTubeBrainstorm = (prepared: YouTubeBrainstormPreparation) => {
    const next = prepareYouTubeBrainstormDraft(latestConfigRef.current, prepared);
    onChange({ ...next, promptPreparation: undefined });
    setBrainstormCategory('youtube_thumbnail');
    setBrainstormError(null);
    setEnhanceError(null);
    setIsMinimized(false);
    if (brainstormButtonRef.current) {
      const rect = brainstormButtonRef.current.getBoundingClientRect();
      setBrainstormPanelPos({ bottom: window.innerHeight - rect.top + 8, left: Math.max(16, Math.min(rect.left - 150, window.innerWidth - 416)) });
    }
    setIsBrainstormPanelOpen(true);
  };

  const handleToggleFirstFrame = (imageId: string) => {
    onChange({
      ...config,
      referenceImages: config.referenceImages.map(img =>
        img.id === imageId
          ? { ...img, isFirstFrame: !img.isFirstFrame, isLastFrame: false, isSubjectImage: false, isSecondPerson: false, personId: undefined, personName: undefined }
          : { ...img, isFirstFrame: false }
      )
    });
  };

  const handleH3ImageRole = (imageId: string, role: H3MaxImageRole) => {
    setGenerationError(null);
    onChange(current => setH3MaxImageRole(current, imageId, role));
    closeRefPopover();
  };

  const handleToggleLastFrame = (imageId: string) => {
    onChange({
      ...config,
      referenceImages: config.referenceImages.map(img =>
        img.id === imageId
          ? { ...img, isLastFrame: !img.isLastFrame, isFirstFrame: false, isSubjectImage: false, isSecondPerson: false, personId: undefined, personName: undefined }
          : { ...img, isLastFrame: false }
      )
    });
  };

  // Reference Gallery Handlers
  const handleDragStart = (e: React.DragEvent, refImage: ReferenceImage, index: number) => {
    setDraggedRefId(refImage.id);
    e.dataTransfer.effectAllowed = 'copy';
    if (isMuseVideo2) {
      if (museImageReferences && index < maxReferenceImages) e.dataTransfer.setData('text/plain', orderedImageLabel(index));
    } else {
      e.dataTransfer.setData('text/plain', config.mode === 'image' ? displayPrompt(getPersonId(refImage) != null ? getPersonTag(getPersonId(refImage)!) : getStableImageTag(refImage.id)) : getPersonId(refImage) && config.videoModel !== 'minimax-h3' ? getPersonTag(getPersonId(refImage)!) : `@REF_IMAGE_${index + 1}`);
    }
    e.dataTransfer.setData('application/nanogen-ref-id', refImage.id);
  };

  const handleDragEnd = () => {
    setDraggedRefId(null);
    setIsDraggingToGallery(false);
  };

  const handleGalleryDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    // Accept drags from: ref bar images, main gallery images
    const isRefBarDrag = e.dataTransfer.types.includes('application/nanogen-ref-id') || e.dataTransfer.types.includes('text/plain');
    const isGalleryDrag = e.dataTransfer.types.includes('application/nanogen-media');
    if (isRefBarDrag || isGalleryDrag) {
      e.dataTransfer.dropEffect = 'copy';
      setIsDraggingToGallery(true);
    }
  };

  const handleGalleryDragLeave = () => {
    setIsDraggingToGallery(false);
  };

  const handleGalleryItemDragStart = (e: React.DragEvent, savedImage: SavedReferenceImage) => {
    // Set data for dragging from gallery to main bar
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/nanogen-saved-ref', JSON.stringify(savedImage));
    // Also store in state since dataTransfer from portals can be unreliable
    setDraggedGalleryItem(savedImage);
    setIsDraggingSavedRef(true);
  };

  const handleGalleryItemDragEnd = () => {
    setDraggedGalleryItem(null);
    setIsDraggingSavedRef(false);
  };

  const handleLibraryFileDrop = async (event: React.DragEvent) => {
    if (!claimSavedFileDrag(event)) return;
    const files = Array.from(event.dataTransfer.files) as File[];
    setFileDropTab(null);
    setFileDropError(null);
    setIsDragging(false);
    const signal = libraryLifetime.current!;
    try {
      if (!files.length) throw new Error('Drop image files, not folders.');
      if (refGalleryTab === 'people') {
        await peopleFileDrop.current!(files);
        return;
      }
      if (libraryImport.current) throw new Error('Wait for these references to finish saving, then drop more files.');
      const refresh = libraryRefresh.current;
      const save = async () => {
        const images = refresh ? await refresh : refGallery;
        await saveDroppedReferences(files, images, saved => {
          setRefGallery(current => current.some(image => image.id === saved.id) ? current : [saved, ...current]);
        }, signal);
      };
      const task = save();
      libraryImport.current = task;
      setSavingDroppedImages(true);
      try { await task; } finally {
        libraryImport.current = null;
        if (!signal.aborted) setSavingDroppedImages(false);
      }
    } catch (reason) {
      if (!signal.aborted) setFileDropError({ tab: refGalleryTab, message: reason instanceof Error ? reason.message : 'Could not import the dropped files.' });
    }
  };

  const handleGalleryDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingToGallery(false);
    
    // 1. Handle drop from reference bar (internal refs)
    const draggedId = e.dataTransfer.getData('application/nanogen-ref-id') || e.dataTransfer.getData('text/plain');
    const refImage = config.referenceImages.find(img => img.id === draggedId);
    
    if (refImage) {
      // Check if already in gallery
      const existsInGallery = refGallery.some(img => img.data === refImage.data);
      if (existsInGallery) {
        return; // Already saved
      }
      
      const savedImage: SavedReferenceImage = {
        id: `saved-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        data: refImage.data,
        mimeType: refImage.mimeType,
        createdAt: Date.now()
      };
      
      try {
        const saved = await saveReferenceImage(savedImage, refGallery);
        setRefGallery(prev => prev.some(image => image.id === saved.id) ? prev : [saved, ...prev]);
      } catch (error) { setGenerationError(error instanceof Error ? error.message : 'Could not save reference.'); }
      return;
    }
    
    // 2. Handle drop from main Gallery (generated images)
    const mediaData = e.dataTransfer.getData('application/nanogen-media');
    if (mediaData) {
      try {
        const media = JSON.parse(mediaData);
        // Fetch the image and convert to base64
        const response = await fetch(await refreshMediaAccessUrl(media.url, false).catch(() => media.url));
        if (!response.ok) throw new Error(`Gallery image download failed (${response.status})`);
        const blob = await response.blob();
        if (!blob.size || /^(?:text\/|application\/json)/i.test(blob.type)) throw new Error('Gallery image download did not return an image.');
        const reader = new FileReader();
        reader.onload = async () => {
          const base64 = reader.result as string;
          
          // Check if already in gallery
          const existsInGallery = refGallery.some(img => img.data === base64);
          if (existsInGallery) return;
          
          const savedImage: SavedReferenceImage = {
            id: `saved-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            data: base64,
            mimeType: blob.type || 'image/png',
            createdAt: Date.now()
          };
          
          try {
            const saved = await saveReferenceImage(savedImage);
            setRefGallery(prev => [saved, ...prev]);
          } catch (error) { setGenerationError(error instanceof Error ? error.message : 'Could not save reference.'); }
        };
        reader.readAsDataURL(blob);
      } catch (error) {
        console.error("Failed to save gallery image to references", error);
      }
    }
  };

  const handleAddFromGallery = (savedImage: SavedReferenceImage) => {
    const MAX_IMAGES = maxReferenceImages;
    if ((config.referenceImages?.length || 0) >= MAX_IMAGES) {
      setAttachmentError(`Limit reached: ${MAX_IMAGES} ${MAX_IMAGES === 1 ? 'image' : 'images'} max.`);
      return;
    }

    // Check if already added
    const existsInRefs = config.referenceImages.some(img => img.data === savedImage.data);
    if (existsInRefs) {
      // Optional: Visual feedback for duplicate

      return; // Already added
    }

    const newRef: ReferenceImage = {
      id: Math.random().toString(36).substr(2, 9),
      data: savedImage.data,
      mimeType: savedImage.mimeType
    };
    
    onChange({
      ...config,
      referenceImages: [...config.referenceImages, newRef]
    });
  };

  const handleDeleteFromGallery = async (id: string) => {
    await deleteReferenceImage(id);
    setRefGallery(prev => prev.filter(img => img.id !== id));
  };

  // Click outside listener for brainstorm panel
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isBrainstormPanelOpen &&
        brainstormButtonRef.current && !brainstormButtonRef.current.contains(target) &&
        brainstormPanelRef.current && !brainstormPanelRef.current.contains(target)
      ) {
        setIsBrainstormPanelOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isBrainstormPanelOpen]);

  // Click outside listener for reference gallery
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      // Check if click is outside BOTH the trigger button and the dropdown portal
      if (
        isRefGalleryOpen &&
        refGalleryRef.current && !refGalleryRef.current.contains(target) &&
        galleryDropdownRef.current && !galleryDropdownRef.current.contains(target)
      ) {
        setIsRefGalleryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isRefGalleryOpen]);

  const handlePaste = async (e: React.ClipboardEvent) => {
    if (isMuseVideo2 && e.clipboardData.files?.length) {
      e.preventDefault();
      const files = Array.from<File>(e.clipboardData.files);
      await readAttachments(() => processMuseFiles(files));
      return;
    }
    const imageFiles = getClipboardImages(e.clipboardData);
    
    if (imageFiles.length > 0) {
      e.preventDefault(); // Prevent default paste behavior for images
      await processImageFiles(imageFiles);
    }
  };

  // --- Drag and Drop Handlers ---
  const handleDragOver = (e: React.DragEvent) => {
    // If dragging an internal reference image over the textarea, let native behavior handle it (inserts text)
    if (draggedRefId && e.target instanceof HTMLTextAreaElement) {
        return;
    }
    
    e.preventDefault();
    // Only show overlay for external file drops
    if (draggedRefId) return; // Internal ref image drag
    
    // Check for saved ref drag (state-based detection is more reliable for portals)
    if (draggedGalleryItem || e.dataTransfer.types.includes('application/nanogen-saved-ref')) {
        e.dataTransfer.dropEffect = 'copy';
        setIsDraggingSavedRef(true);
        return;
    }
    
    // Check if it's external files (not internal drag)
    const hasFiles = e.dataTransfer.types.includes('Files');
    const hasGalleryMedia = e.dataTransfer.types.includes('application/nanogen-media');
    
    if (hasFiles || hasGalleryMedia) {
    setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
    setIsDraggingSavedRef(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    // If dropping an internal reference onto the textarea, let native text insertion happen
    if (draggedRefId && e.target instanceof HTMLTextAreaElement) {
        setIsDragging(false);
        setIsDraggingSavedRef(false);
        return; 
    }

    e.preventDefault();
    setIsDragging(false);
    setIsDraggingSavedRef(false);

    // Skip if this was an internal ref-to-gallery drag
    if (draggedRefId) return;

    // Handle Drop from Reference Gallery -> Main Bar (use state as primary, dataTransfer as fallback)
    if (draggedGalleryItem) {
        handleAddFromGallery(draggedGalleryItem);
        setDraggedGalleryItem(null);
        return;
    }
    
    // Fallback: try dataTransfer (might work in some browsers)
    const savedRefData = e.dataTransfer.getData('application/nanogen-saved-ref');
    if (savedRefData) {
        try {
            const savedImage = JSON.parse(savedRefData);
            handleAddFromGallery(savedImage);
        } catch (error) {
            console.error("Failed to process dropped saved ref", error);
        }
        return;
    }

    // 1. Handle Desktop Files
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const allFiles = Array.from(e.dataTransfer.files) as File[];
        if (attachLimitsRef.current.museVideo2Mode) {
            await processMuseFiles(allFiles);
            return;
        }
        const imageFiles = allFiles.filter(f => (isMagi2 || isHappyWan ? getMimeType(f, f.name) : f.type).startsWith('image/'));
        const videoFiles = allFiles.filter(f => f.type.startsWith('video/') || (!f.type && /\.(mp4|mov|webm)$/i.test(f.name)));
        const audioFiles = allFiles.filter(f => f.type.startsWith('audio/')
          || (!f.type.startsWith('video/') && /\.(mp3|wav|m4a|aac|ogg|oga|flac|aif|aiff)$/i.test(f.name)));
        if (isHappyWan) {
            setAttachmentError(null);
            const unsupported = allFiles.find(file => !imageFiles.includes(file) && !videoFiles.includes(file) && !audioFiles.includes(file));
            if (unsupported) { setAttachmentError(`Unsupported Happy Wan attachment: ${unsupported.name}`); return; }
            if (imageFiles.length + config.referenceImages.length > maxReferenceImages ||
                videoFiles.length + currentReferenceVideos.length + uploadingReferenceVideos > maxReferenceVideos ||
                audioFiles.length + currentReferenceAudios.length > maxReferenceAudios) {
                setAttachmentError(`This selection exceeds Happy Wan's limits (${maxReferenceImages} images, ${maxReferenceVideos} videos, ${maxReferenceAudios} audio clips). Remove attachments before adding more.`);
                return;
            }
        }

        if (imageFiles.length > 0) {
            await processImageFiles(imageFiles);
        }

        if (videoUploadDraft !== insertUploadDraftRef.current.token) return;
        if (videoFiles.length > 0) {
            if (isH3VideoConfig && maxReferenceVideos === 0) {
                setAttachmentError('Choose an H3 Max action that accepts videos before adding a video.');
            } else {
                const MAX_VIDEOS = maxReferenceVideos;
                const current = (config.referenceVideos?.length || 0) + uploadingReferenceVideos;
                const room = Math.max(0, MAX_VIDEOS - current);
                const toAdd = videoFiles.slice(0, room);
                if (toAdd.length > 0) {
                    await processVideoFiles(toAdd, true);
                }
                if (videoUploadDraft !== insertUploadDraftRef.current.token) return;
                if (videoFiles.length > room) addAttachmentError(`Limit reached: ${MAX_VIDEOS} ${MAX_VIDEOS === 1 ? 'video' : 'videos'} max.`);
            }
        }

        if (audioFiles.length > 0) {
            if (isH3VideoConfig && maxReferenceAudios === 0) {
                setAttachmentError('Choose an H3 Max action that accepts audio before adding an audio clip.');
            } else {
                await processAudioFiles(audioFiles, true);
            }
        }
        return;
    }

    // 2. Handle Gallery Drops
    const rawData = e.dataTransfer.getData('application/nanogen-media');
    if (rawData) {
        try {
            const media = JSON.parse(rawData);
            const epoch = galleryDropEpochRef.current;
            if (attachLimitsRef.current.museVideo2Mode) {
              const isVideo = media.mediaType === 'video';
              const full = isVideo ? currentReferenceVideos.length + uploadingReferenceVideos >= maxReferenceVideos
                : config.referenceImages.length >= maxReferenceImages;
              if (full) {
                setAttachmentError(`No room for another ${isVideo ? 'video' : 'image'} in this action. Remove media or choose another action.`);
                return;
              }
              setAttachmentError(null);
            }
            if (media.mediaType === 'video' && media.url) {
              if (isH3VideoConfig && maxReferenceVideos === 0) {
                setAttachmentError('Choose an H3 Max action that accepts videos before adding a video.');
                return;
              }
              // Reading the length can take seconds: hold Generate meanwhile, add drops in the order they were dropped,
              // and skip the add if Clear ran while waiting.
              const turn = galleryDropChainRef.current;
              let release: () => void = () => {};
              galleryDropChainRef.current = new Promise<void>(resolve => { release = resolve; });
              setUploadingReferenceVideos(count => count + 1);
              // Start reading now so slow drops overlap; the chain only orders the adds.
              const durationRead = galleryVideoDuration(media);
              try {
                await turn;
                const duration = await durationRead;
                if (epoch !== galleryDropEpochRef.current) return;
                // Merge into the latest draft and its latest limit.
                let full = false;
                flushSync(() => onChange(previous => {
                  if ((previous.referenceVideos?.length || 0) >= attachLimitsRef.current.videos) {
                    full = true;
                    return previous;
                  }
                  return {
                    ...previous,
                    referenceVideos: [
                      ...(previous.referenceVideos || []),
                      { id: Math.random().toString(36).substr(2, 9), url: media.url, mimeType: 'video/mp4', duration }
                    ],
                    mode: 'video',
                  };
                }));
                if (full) setAttachmentError(`Maximum of ${attachLimitsRef.current.videos} videos allowed for the selected action.`);
              } finally {
                release();
                setUploadingReferenceVideos(count => count - 1);
              }
              return;
            }
            const url = await refreshMediaAccessUrl(media.url, false).catch(() => media.url);
            if (epoch !== galleryDropEpochRef.current) return;
            const response = await fetch(url);
            if (epoch !== galleryDropEpochRef.current) return;
            if (!response.ok) throw new Error(`Gallery image download failed (${response.status})`);
            const blob = await response.blob();
            if (epoch !== galleryDropEpochRef.current) return;
            if (!blob.size || /^(?:text\/|application\/json)/i.test(blob.type)) throw new Error('Gallery image download did not return an image.');
            await processImageFiles([blob]);
        } catch (error) {
            if (attachLimitsRef.current.museVideo2Mode && videoUploadDraft === insertUploadDraftRef.current.token) {
              addAttachmentError(error instanceof Error ? error.message : 'Could not add this gallery item.');
              return;
            }
            console.error("Failed to process dropped gallery item", error);
        }
    }
  };

  // --- Prompt Resize Handlers ---
  const clampPromptHeight = (height: number): number => {
    const viewportLimit = typeof window === 'undefined'
      ? MAX_PROMPT_HEIGHT
      : Math.max(MIN_PROMPT_HEIGHT, window.innerHeight - 280);
    return Math.max(MIN_PROMPT_HEIGHT, Math.min(MAX_PROMPT_HEIGHT, viewportLimit, height));
  };

  const handlePromptResizeStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    promptResizeRef.current = { pointerId: e.pointerId, lastY: e.clientY };
    setIsResizingPrompt(true);
  };

  const handlePromptResizeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const resize = promptResizeRef.current;
    if (!resize || resize.pointerId !== e.pointerId) return;
    e.preventDefault();
    const delta = resize.lastY - e.clientY;
    resize.lastY = e.clientY;
    setPromptHeight(current => clampPromptHeight(current + delta));
  };

  const handlePromptResizeEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const resize = promptResizeRef.current;
    if (!resize || resize.pointerId !== e.pointerId) return;
    promptResizeRef.current = null;
    setIsResizingPrompt(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handlePromptResizeKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const delta = e.key === 'ArrowUp' ? 24 : -24;
    setPromptHeight(current => clampPromptHeight(current + delta));
  };

  useEffect(() => {
    if (!isResizingPrompt) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [isResizingPrompt]);

  const handleGenerate = () => {
    if (isDraftLoading) return;
    if (!canGenerate) return;
    setGenerationError(null);
    if (config.mode === 'image') {
      try {
        resolveImageDraft(config);
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : 'Check the attached references.');
        return;
      }
    }
    onGenerate();
  };

  // --- Keyboard Shortcuts ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || (e as any).isComposing) return;
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      const isMod = e.metaKey || e.ctrlKey;

      // The open Brainstorm panel owns submission, including the shortcut.
      if (isMod && e.key === 'Enter') {
        if (document.querySelector?.('[data-gallery-image-editor]')) return;
        e.preventDefault();
        if (isBrainstormActive) {
          handleBrainstorm();
          return;
        }
        if (canGenerate) {
          handleGenerate();
        }
        return;
      }

      if (e.key === 'Escape' && !e.defaultPrevented && isBrainstormPanelOpen) {
        e.preventDefault();
        setIsBrainstormPanelOpen(false);
        return;
      }

      // Ctrl/Cmd + Shift + S → Brainstorm Simple
      if (isMod && e.shiftKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        setBrainstormCategory('simple');
        if (brainstormButtonRef.current) {
          const rect = brainstormButtonRef.current.getBoundingClientRect();
          setBrainstormPanelPos({
            bottom: window.innerHeight - rect.top + 8,
            left: Math.max(16, rect.left - 150)
          });
        }
        setIsBrainstormPanelOpen(true);
        return;
      }

      // Ctrl/Cmd + Shift + Y → Brainstorm YouTube
      if (isMod && e.shiftKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        setBrainstormCategory('youtube_thumbnail');
        if (brainstormButtonRef.current) {
          const rect = brainstormButtonRef.current.getBoundingClientRect();
          setBrainstormPanelPos({
            bottom: window.innerHeight - rect.top + 8,
            left: Math.max(16, rect.left - 150)
          });
        }
        setIsBrainstormPanelOpen(true);
        return;
      }

      // Ctrl/Cmd + Shift + E → Enhance
      if (isMod && e.shiftKey && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        if (hasEnhanceInput && !isEnhancing) {
          handleEnhance();
        }
        return;
      }

      // Ctrl/Cmd + Z → Undo reference removal or Clear (outside text inputs)
      if (isMod && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        const activeEl = document.activeElement;
        const isInTextInput = activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement;
        if (!isInTextInput && undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  // --- Textarea Handlers ---
  const getCaretCoordinates = (element: HTMLTextAreaElement, position: number) => {
    const div = document.createElement('div');
    const computed = window.getComputedStyle(element);

    for (const prop of Array.from(computed)) {
      div.style[prop as any] = computed.getPropertyValue(prop);
    }

    div.style.position = 'absolute';
    div.style.visibility = 'hidden';
    div.style.whiteSpace = 'pre-wrap';
    div.style.wordWrap = 'break-word';

    div.textContent = element.value.substring(0, position);

    const span = document.createElement('span');
    span.textContent = element.value.substring(position) || '.';
    div.appendChild(span);

    document.body.appendChild(div);
    
    // Add scroll offset for accuracy
    const coordinates = {
      top: span.offsetTop - element.scrollTop,
      left: span.offsetLeft
    };

    document.body.removeChild(div);
    return coordinates;
  };

  const displayPrompt = (prompt: string) => config.mode === 'image' ? displayReferencePrompt(prompt, config.referenceImages, config.personGroups) : prompt;
  const storePrompt = (prompt: string) => config.mode === 'image' ? storeReferencePrompt(prompt, config.referenceImages, config.personGroups) : prompt;

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (!h3PromptSupported) return;
    const value = e.target.value;
    onChange({
      ...updateImageDraftPrompt(config, storePrompt(value)),
      promptPreparation: undefined,
    });
    
    if (isKeyframeMode) {
        setMentionState(prev => prev.active ? { ...prev, active: false } : prev);
        return;
    }

    const cursorPosition = e.target.selectionStart;
    const textBeforeCursor = value.slice(0, cursorPosition);
    
    const match = textBeforeCursor.match(/(?:^|\s)@([^@\s]*)$/);
    if (match) {
        const coords = getCaretCoordinates(e.target, cursorPosition);
        setMentionState({
            active: true,
            query: match[1],
            startIndex: cursorPosition - match[1].length - 1, // the position of '@'
            position: { top: coords.top, left: coords.left }
        });
        setMentionIndex(0);
    } else {
        setMentionState(prev => prev.active ? { ...prev, active: false } : prev);
    }
  };

  // The menu and its keyboard handler must filter and insert exactly the same
  // tokens. Muse numbers each media kind separately, in attachment order.
  const getMentionOptions = () => {
    const query = mentionState.query.toLowerCase();
    const groupItems = isMuseVideo2 ? [] : findPersonMentions(config.referenceImages, mentionState.query);
    const filteredRefs = config.referenceImages.map((img, index) => {
      const label = isMuseVideo2 ? orderedImageLabel(index) : `REF_IMAGE_${index + 1}`;
      const tag = isMuseVideo2 ? label : config.mode === 'video' ? `@${label}`
        : getPersonId(img) != null ? getPersonTag(getPersonId(img)!) : getStableImageTag(img.id);
      return { img, index, label, tag };
    }).filter(({ index, label }) => (!isMuseVideo2 || museImageReferences && index < maxReferenceImages) && label.toLowerCase().includes(query));
    const filteredVideos = currentReferenceVideos.map((vid, index) => {
      const label = isMuseVideo2 ? museVideo2Mode === 'continue_video' ? 'the previous video' : museVideoLabel(index) : `VIDEO_${index + 1}`;
      return { vid, index, label, tag: isMuseVideo2 ? label : `@${label}` };
    }).filter(({ index, label }) => (!isMuseVideo2 || index < maxReferenceVideos) && label.toLowerCase().includes(query));
    const filteredAudios = currentReferenceAudios.map((aud, index) => {
      const label = isMuseVideo2 ? museAudioLabel(index) : `AUDIO_${index + 1}`;
      return { aud, index, label, tag: isMuseVideo2 ? label : `@${label}` };
    }).filter(({ index, label }) => (!isMuseVideo2 || index < maxReferenceAudios) && label.toLowerCase().includes(query));
    return { groupItems, filteredRefs, filteredVideos, filteredAudios };
  };

  const insertMention = (tag: string) => {
    if (!h3PromptSupported) return;
    const mentionText = `${displayPrompt(tag)} `;
    const currentPrompt = displayPrompt(config.prompt);
    const newPrompt =
        currentPrompt.substring(0, mentionState.startIndex) +
        mentionText +
        currentPrompt.substring(textareaRef.current?.selectionStart || 0);

    updateConfig('prompt', storePrompt(newPrompt));
    setMentionState({ active: false, query: '', startIndex: -1, position: null });

    setTimeout(() => {
        if (textareaRef.current) {
            textareaRef.current.focus();
            const newPos = mentionState.startIndex + mentionText.length;
            textareaRef.current.setSelectionRange(newPos, newPos);
        }
    }, 0);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.defaultPrevented || e.repeat || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      if (canGenerate) {
        e.preventDefault();
        handleGenerate();
      }
      return;
    }
    if (!h3PromptSupported) return;
    if (mentionState.active && !isKeyframeMode && (config.referenceImages.length > 0 || currentReferenceVideos.length > 0 || currentReferenceAudios.length > 0)) {
        const { groupItems, filteredRefs, filteredVideos, filteredAudios } = getMentionOptions();
        const totalItems = groupItems.length + filteredRefs.length + filteredVideos.length + filteredAudios.length;
        if (totalItems > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setMentionIndex(prev => (prev + 1) % totalItems);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setMentionIndex(prev => (prev - 1 + totalItems) % totalItems);
                return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                let index = mentionIndex % totalItems;
                for (const items of [groupItems, filteredRefs, filteredVideos, filteredAudios]) {
                    if (index < items.length) {
                        insertMention(items[index].tag);
                        break;
                    }
                    index -= items.length;
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                setMentionState(prev => ({ ...prev, active: false }));
                return;
            }
        }
    }
  };

  // --- Render Helpers ---

  const brainstormContextKey = JSON.stringify([brainstormCategory, brainstormIdeaCount, brainstormGenerationMode, providerRoute.choice, providerRoute.provider, settings.loading, settings.error]);
  const brainstormOwnerRef = useRef(updateBrainstormOwner(undefined, config, brainstormContextKey, isBrainstormPanelOpen));
  useLayoutEffect(() => {
    brainstormOwnerRef.current = updateBrainstormOwner(brainstormOwnerRef.current, config, brainstormContextKey, isBrainstormPanelOpen);
    onBrainstormContextChange?.();
  }, [config, brainstormContextKey, isBrainstormPanelOpen, onBrainstormContextChange]);
  useLayoutEffect(() => () => {
    brainstormOwnerRef.current.mounted = false;
    onBrainstormContextChange?.();
  }, []);
  const selectedVideoOperation = config.videoOperation || 'generate';
  const selectedVideoIntent = getVideoPromptIntent(config);

  const isH3ImageToVideo = h3UsesImageFrames && config.referenceImages.length > 0;
  const sourceFrameRatio = supportsSeedanceFrames && providerRoute.provider !== 'openrouter'
    && selectedVideoOperation === 'generate'
    && config.referenceImages.length > 0
    && config.referenceImages.every(image => image.isFirstFrame || image.isLastFrame)
    && currentReferenceVideos.length === 0
    && (config.referenceAudios?.length || 0) === 0;
  const usesSourceFrameAspectRatio = isH3ImageToVideo || (isH3VideoConfig && h3State.mode === 'reference_to_video' && !!config.h3MaxOptions?.startImageId) || sourceFrameRatio;
  const hasSeedanceFrameRoles = config.referenceImages.some(image => image.isFirstFrame || image.isLastFrame);
  const canAssignSeedanceFrames = config.referenceImages.length > 0 && config.referenceImages.length <= 2
    && currentReferenceVideos.length === 0 && currentReferenceAudios.length === 0
    && !config.referenceImages.some(image => getPersonId(image) != null);
  const updateSeedanceInput = (input: string) => {
    setGenerationError(null);
    onChange(current => ({
      ...current,
      referenceImages: input === 'frames'
        ? assignSeedanceFrames(current.referenceImages)
        : current.referenceImages.map(image => ({ ...image, isFirstFrame: false, isLastFrame: false })),
      videoAspectRatio: input === 'frames' && providerRoute.provider !== 'openrouter' ? 'adaptive' : current.videoAspectRatio,
    }));
  };
  const omniMode = getOmniMode(config);
  const videoOperationOptions = selectedVideoModel === OMNI_MODEL ? OMNI_OPERATIONS
    : selectedVideoModel === HAPPY_WAN_MODEL ? HAPPY_WAN_OPERATIONS
    : isFalSeedance ? falSeedanceActions
    : [
        { label: 'Generate', value: 'generate' },
        { label: 'Edit', value: 'edit' },
        { label: 'Continue', value: 'continue', disabled: !currentReferenceVideos.length },
        { label: 'Extend', value: 'extend' },
      ].map(option => providerRoute.provider === 'openrouter' && option.value !== 'generate' ? { ...option, disabled: true } : option);
  const aspectRatioOptions = [ { label: '1:1', value: '1:1' }, { label: '3:4', value: '3:4' }, { label: '4:3', value: '4:3' }, { label: '9:16', value: '9:16' }, { label: '16:9', value: '16:9' } ];
  const resolutionOptions = [ { label: '1K', value: '1K' }, { label: '2K', value: '2K' }, { label: '4K', value: '4K' } ];
  const videoAspectRatioOptions = usesSourceFrameAspectRatio
    ? [{ label: 'Source frame', value: 'adaptive' }]
    : selectedVideoModel === OMNI_MODEL
      ? selectedVideoOperation === 'generate' ? OMNI_ASPECT_RATIOS.map(value => ({ label: value, value })) : [{ label: 'Source', value: 'adaptive' }]
    : selectedVideoModel === 'minimax-h3'
      ? h3State.capabilities.aspectRatios.map(value => ({ label: value === 'adaptive' || value === 'auto' ? 'Source / adaptive' : value, value: value === 'auto' ? 'adaptive' : value }))
      : selectedVideoOperation === 'generate'
        ? VIDEO_ASPECT_RATIO_OPTIONS.filter(o => providerRoute.provider !== 'openrouter' || o.value !== 'adaptive').map(o => ({ label: o.label, value: o.value }))
        : [{ label: 'Source', value: 'adaptive' }];
  const videoQualityOptions = selectedVideoModel === OMNI_MODEL
    ? (selectedVideoOperation === 'upscale' ? OMNI_UPSCALE_QUALITIES : OMNI_QUALITIES).map(value => ({ label: value, value }))
    : selectedVideoModel === 'minimax-h3'
    ? h3State.capabilities.resolutions.map(value => ({ label: value, value: value.toLowerCase() === '2k' ? '2K' : value.toLowerCase() }))
    : isFalSeedance ? falOptions.draft ? [{ label: '480p (draft)', value: '480p' }] : falSeedanceQualities
    : SEEDANCE_QUALITIES.filter(value => providerRoute.provider !== 'openrouter' || (value !== '4K' && value !== '1080p')).map(value => ({ label: value, value }));
  const videoDurationOptions = selectedVideoModel === OMNI_MODEL
    ? omniMode === 'edit' || omniMode === 'upscale'
      ? [{ label: 'Auto (source)', value: '-1' }]
      : getOmniDurationOptions(omniMode, !!getOmniFrames(config.referenceImages).end).map(value => ({ label: omniMode === 'extend' ? `+${value}s` : `${value}s`, value: String(value) }))
    : selectedVideoOperation === 'edit' ? [{ label: 'Auto (source)', value: '-1' }]
    : isFalSeedance ? falSeedanceDurations
    : isSeedanceModel(selectedVideoModel) ? SEEDANCE_DURATION_OPTIONS[selectedVideoModel].filter(o => providerRoute.provider !== 'openrouter' || o.value !== '-1') : [];
  const isVideoMode = config.mode === 'video';

  useEffect(() => {
    if (!isH3VideoConfig || config.videoProvider !== 'fal' || isDraftLoading) return;
    onChange(current => current.mode === 'video' && current.videoModel === 'minimax-h3'
      ? normalizeH3MaxDraft(current) : current);
  }, [config.mode, config.h3MaxMode, config.h3MaxOptions, config.referenceImages, config.referenceAudios?.length, config.videoAspectRatio, config.videoQuality, config.videoDuration, selectedVideoModel, isH3VideoConfig, config.videoProvider, isDraftLoading, onChange]);

  useEffect(() => {
    // Adding an end frame lowers Omni's limit to 10 s; keep the draft valid.
    if (!isOmniVideoConfig || isDraftLoading) return;
    const duration = normalizeOmniDuration(omniMode, !!getOmniFrames(config.referenceImages).end, Number(config.videoDuration));
    if (duration !== Number(config.videoDuration)) onChange(current => ({ ...current, videoDuration: duration as VideoDuration }));
  }, [isDraftLoading, isOmniVideoConfig, omniMode, config.referenceImages, config.videoDuration, onChange]);
  useEffect(() => {
    if (!isHappyWan || !happyWanMode || isDraftLoading) return;
    const duration = normalizeHappyWanDuration(happyWanMode, Number(config.videoDuration));
    if (duration !== Number(config.videoDuration)) onChange(current => ({ ...current, videoDuration: duration as VideoDuration }));
  }, [isDraftLoading, isHappyWan, happyWanMode, config.videoDuration, onChange]);

  useEffect(() => {
    // Restored drafts, as well as picker changes, must reflect the settings the endpoint actually honors.
    if (isDraftLoading || config.videoProvider !== providerRoute.provider) return;
    const evoSourceAction = providerRoute.provider === 'evolink' && config.videoModel === 'seedance-2.5' && (config.videoOperation === 'edit' || config.videoOperation === 'extend');
    const sourceRatio = config.mode === 'video' && (sourceFrameRatio || evoSourceAction || falMode === 'video_edit' || falMode === 'video_extend');
    const videoAspectRatio = sourceRatio ? 'adaptive' : config.videoAspectRatio;
    const videoDuration = falMode === 'video_edit' || (evoSourceAction && config.videoOperation === 'edit') ? -1 : config.videoDuration;
    const videoQuality = isFalSeedance && falOptions.draft ? '480p' : config.videoQuality;
    if (videoAspectRatio !== config.videoAspectRatio || videoDuration !== config.videoDuration || videoQuality !== config.videoQuality)
      onChange({ ...config, videoAspectRatio, videoDuration, videoQuality });
  }, [config, isDraftLoading, providerRoute.provider, sourceFrameRatio, falMode, isFalSeedance, falOptions.draft, onChange]);

  // Only reconcile the composer; a gallery job always retains its original route.
  useEffect(() => {
    if (isDraftLoading || settings.loading || settings.error) return;
    if (!enabled(selectedModel)) {
      if (isVideoMode && videoModelOptions.length) updateVideoModel(videoModelOptions[0].value);
      if (!isVideoMode && imageModelOptions.length) updateImageModel(imageModelOptions[0].value);
    } else if (isVideoMode && providerRoute.provider && !providerRoute.error && config.videoProvider !== providerRoute.provider) {
      // Binding a legacy or restored draft to its first route must not clear its mode, frames, or options.
      if (!config.videoProvider && (isMuseVideo2 || config.videoModel === MAGI2_MODEL || config.videoModel === OMNI_MODEL || config.videoModel === HAPPY_WAN_MODEL || !videoDraftError({ ...config, videoProvider: providerRoute.provider })))
        onChange(current => ({ ...current, videoProvider: providerRoute.provider }));
      else updateVideoModel(selectedVideoModel);
    }
  }, [config, selectedModel, settings.preferences, settings.loading, settings.error, providerRoute.provider, providerRoute.error, isDraftLoading]);

  const isSunburst = isOpenAIImageModel(config.imageModel);
  const routeInputError = routeMessage || (isVideoMode && config.videoProvider !== providerRoute.provider ? 'Updating video route…' : null);
  const videoInputError = isVideoMode ? videoDraftError({ ...config, videoProvider: providerRoute.provider }) : null;
  const canBrainstormGenerate = config.mode === 'image' && modelAvailable && textAvailable && !isDraftLoading && Boolean(onBrainstormGenerate && !referenceError && !seedreamError && !nanoBanana3Error && !sunburstError && !imageEditError && hasBrainstormInput);
  const canGenerate = !routeInputError && !isDraftLoading && !uploadingReferenceVideos && !hasStaleEnhancedPrompt && (isVideoMode
    ? !videoInputError && !readingReferences
    : !isBrainstormActive && !referenceError && !seedreamError && !nanoBanana3Error && !sunburstError && !imageEditError && (config.prompt.trim().length > 0 || nb3PromptOptional || (!isSunburst && !isNanoBanana3 && config.referenceImages.length > 0)));

  if (isMinimized) {
    return (
        <div ref={generationBarRef} className="fixed bottom-4 left-1/2 z-[120] w-[calc(100%-32px)] max-w-[480px] -translate-x-1/2 sm:bottom-5 sm:w-auto">
            <button onClick={() => setIsMinimized(false)} className="group flex h-16 w-full min-w-0 items-center justify-between gap-3 rounded-[1.4rem] border border-white/[0.1] bg-[#121821]/95 py-2 pl-2.5 pr-3.5 shadow-[0_18px_64px_rgba(0,0,0,0.58),0_0_0_1px_rgba(139,92,246,0.04)] backdrop-blur-2xl transition-all hover:-translate-y-0.5 hover:border-violet-400/25 hover:bg-[#171e29] animate-in slide-in-from-bottom-2 sm:min-w-[380px] sm:px-3">
                <div className="flex min-w-0 items-center gap-3">
                    <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl border ${activeRequests > 0 ? 'border-violet-400/25 bg-violet-500/15 text-violet-300' : 'border-lime-400/20 bg-lime-500/10 text-lime-300'}`}>
                      {activeRequests > 0 ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 text-left">
                      <span className="block truncate text-sm font-semibold text-white">{activeRequests > 0 ? `${activeRequests} generation${activeRequests === 1 ? '' : 's'} running` : 'Generation bar'}</span>
                      <span className="block text-xs text-gray-500">Tap to expand controls</span>
                    </div>
                </div>
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.04] text-gray-500 transition-colors group-hover:bg-white/[0.07] group-hover:text-white">
                  <ChevronUp className="h-4 w-4" />
                </div>
            </button>
        </div>
    );
  }

  const modelInputError = routeInputError || referenceError || videoInputError || imageEditError || sunburstError || seedreamError || nanoBanana3Error || (!isVideoMode && !isBrainstormActive && !nb3PromptOptional && !config.prompt.trim() && (isSunburst || isNanoBanana3 || !config.referenceImages.length) ? 'Enter a prompt to generate an image.' : null);
  const modelInputHint = isLayerize
    ? 'Layerize separates one image into a base and PNG layers. Leave the prompt empty for automatic separation, or target elements with normalized <bbox>left top right bottom</bbox> tags.'
    : isSeedream && seedream.mode === 'edit' ? 'All attached images are sent in order. Identify sources in your instructions (for example, “replace the object in Figure 1 with the one in Figure 2”).'
    : isNanoBanana3 ? ({
        generate: nb3.background === 'transparent'
          ? 'Transparent PNG alpha enabled. Describe only the isolated subject — never write "checkerboard" or "white/black background".'
          : undefined,
        edit: 'Attach up to 14 images (and optional Video/PDF in Params). Use Edit area on a source image to send a lossless binary mask.',
        'svg-layering': 'Generates a layered vector SVG (+ preview). Put exact typography in quotes and describe vector groups cleanly.',
        'layer-decomposition': 'Separates 1 source image into 3–6 aligned layers (Layer 0 background + transparent foregrounds). Prompt optional.',
        segment: 'Extracts transparent cutouts (<=10 targets). Attach 1 image (or 2nd marked overlay) and list Objects in Params or prompt.',
        'dense-perception': `Generates ${nb3.perceptionTask.replace('_', ' ')} map from 1 source image. Prompt optional steering instruction.`,
        'video-to-image': 'Synthesizes a still image from a video URL (YouTube or MP4 <=15 MB) plus optional reference images.',
      })[nb3.mode]
    : isMuseVideo2 ? getMuseVideo2Hint(museVideo2Mode)
    : isMagi2 ? magi2Mode === 'reference_to_video'
      ? 'Add up to 10 images, 5 MP4/MOV videos and 5 MP3/WAV clips. Any one type is enough. Each clip must be 2–30s; video and audio each have a 30s total.'
      : magi2Mode === 'image_to_video' ? 'Add a first frame and, optionally, a last frame. Auto matches the first frame; other ratios center-crop it.'
      : 'Describe the scene and motion in up to 15,000 characters. To attach media, choose Image to Video or Reference to Video.'
    : isEvoH3 ? evoH3Mode === 'reference_to_video'
      ? 'Refer to attachments as Image 1, Video 1 and Audio 1. Add an image or video; audio cannot be used alone. Up to 12 assets total.'
      : evoH3Mode === 'image_to_video' ? 'The first image sets the first frame and canvas. Add a second image for the last frame.' : undefined
    : isH3VideoConfig ? ({
    reference_to_video: 'Click an image to choose First, Middle or Last Frame. Other images, videos and audio stay as references.',
    insert_video: 'Click a video to choose the source. Set Start and Resume in the bar below.',
    image_to_video: 'Click an image to choose First or Last Frame.',
    relight: 'Relight uses the source video and lighting-sphere image. Text prompts are not used.',
    lip_sync: 'Lip Sync uses the target image and audio clip. Text prompts are not used.',
  } as Partial<Record<typeof h3State.mode, string>>)[h3State.mode]
    : falMode === 'video_extend' ? 'With one source video, Extend accepts up to 120s and uses its last 30.2s. The source sets the canvas.'
    : falMode === 'video_edit' ? 'Edit modifies the source video. The provider sets the output duration and canvas automatically.'
    : isVideoMode && supportsSeedanceFrames && selectedVideoOperation === 'generate' && config.referenceImages.length > 0
      ? hasSeedanceFrameRoles
        ? 'First / last frames use a start image and an optional end image. Use matching crops; different ratios crop the last frame to the first.'
        : 'References guide the content. For a start-to-end transition, choose First / last frames with one or two images.'
    : isHappyWan && happyWanMode
      ? `${happyWanTier === 'prime' ? 'Prime · ' : ''}${HAPPY_WAN_MODE_LABELS[happyWanMode]} · ${happyWanMode === 'image_to_video'
          ? 'Uses the marked first and/or last frame images.'
          : happyWanMode === 'reference_to_video'
            ? 'Refer to attachments as Image 1, Video 1, Audio 1 (up to 50 images, 10 videos, 10 audio).'
            : happyWanMode === 'edit'
              ? 'Video 1 is the source clip to edit (output length follows Video 1). Extra images, videos and audio act as references.'
              : happyWanMode === 'extend'
                ? 'Video 1 is the source clip to extend; duration sets the new segment only. Extra images, videos and audio act as references.'
                : 'Describe the scene, shots, camera and sound (up to 45s in one pass), or attach media.'}`
      : undefined;
  const customSizeHint = !isSeedream && !isVideoMode && imageOperation === 'edit' && !imageEditError && !config.referenceImages.some(ref => ref.editRegion)
    ? 'Whole-image edit. Use Edit area to preserve everything outside a selection.'
    : !isVideoMode && isSunburst && getOpenAIImageOptions(config.openaiImageOptions, config.imageModel).size === 'custom'
    ? sizeAdjustment?.size === getOpenAIImageSize(config) ? sizeAdjustment.text
      : config.referenceImages.some(ref => ref.isEditSource && ref.editRegion) ? 'Only the masked area changes.' : 'Sizes auto-adjust when you finish editing.'
    : undefined;
  const hasComposerMessages = true; // Provider selection remains visible even when there are no validation messages.
  const nb3Bounds = isNanoBanana3 ? getNanoBanana3OutputCountBounds(nb3) : undefined;
  const imageCostPreview = getImageCostPreview({ ...config, imageProvider: providerRoute.provider }, isSeedream ? 1 : config.count, imageCostHistory);
  const imageCostLabel = imageCostPreview.label;
  const imagesPerIdea = isSeedream ? isLayerize ? seedream.maxImages : seedream.numImages : isNanoBanana3 ? config.count * (nb3Bounds?.max ?? 1) : config.count;
  const brainstormImageCount = brainstormIdeaCount * imagesPerIdea;
  const brainstormCostPreview = getImageCostPreview(
    { ...config, imageProvider: providerRoute.provider },
    isSeedream ? brainstormIdeaCount : isNanoBanana3 ? brainstormIdeaCount * config.count : brainstormImageCount,
    imageCostHistory,
  );
  const brainstormCommitCostPreview = brainstormGenerationMode === 'sample_first'
    ? getImageCostPreview({ ...config, imageProvider: providerRoute.provider }, 1, imageCostHistory) : brainstormCostPreview;
  const brainstormSampleError = brainstormGenerationMode === 'sample_first' ? getBrainstormSampleError(config) : null;
  // While jobs run the button keeps its lime surface so another generation can be
  // queued, so busy-state labels must stay dark there and only turn light on the
  // disabled gray surface.
  const busyLabelClass = canGenerate ? 'text-black' : 'text-gray-200';
  const busySpinnerClass = canGenerate ? 'text-black/60' : 'text-violet-400';
  const busyProgressFillClass = canGenerate ? 'bg-black/10' : 'bg-violet-600/20';
  const hasContentToClear = config.prompt.trim() !== ''
    || (isMuseVideo2 && (readingReferences || uploadingReferenceVideos > 0))
    || config.referenceImages.length > 0
    || (config.referenceVideos?.length || 0) > 0
    || (config.referenceAudios?.length || 0) > 0;
  const personGroups = getPersonGroups(config.referenceImages, config.personGroups);
  const brainstormInputImages = isOpenAIImageModel(config.imageModel) ? getSunburstReferences(config.referenceImages) : config.referenceImages;
  const isKeyframeMode = isVideoMode && (
    isMuseVideo2 ? !museImageReferences
    : isH3VideoConfig ? h3UsesImageFrames && config.referenceImages.length > 0
    : config.referenceImages.some(img => img.isFirstFrame || img.isLastFrame)
  );

  const referenceVideoDuration = (config.referenceVideos || []).reduce(
    (total, video) => total + (video.duration != null && video.duration > 0 ? video.duration : 0),
    0
  );
  const primaryVideoDuration = config.referenceVideos?.[0]?.duration != null && config.referenceVideos[0].duration! > 0
    ? config.referenceVideos[0].duration!
    : 0;
  const videoCost = isMuseVideo2 ? estimateMuseVideo2Cost(config) : isVideoMode
    ? isOmniVideoConfig ? estimateOmniCost(config) : isHappyWan ? estimateHappyWanCost(config) : isH3VideoConfig ? estimateH3MaxCost(config) : (selectedVideoModel !== MAGI2_MODEL && !isSeedanceModel(selectedVideoModel)) || providerRoute.provider !== 'evolink' || isEvoH3 ? null : estimateVideoCost(
        selectedVideoModel,
        config.videoQuality,
        selectedVideoOperation === 'edit' ? -1 : config.videoDuration,
        (config.referenceVideos?.length || 0) > 0,
        referenceVideoDuration,
        selectedVideoOperation,
        primaryVideoDuration,
        0,
        undefined,
      )
    : null;
  const falSeedanceUsd = isFalSeedance ? estimateFalSeedance25Usd(config) : undefined;
  const falSeedanceRange = isFalSeedance && falSeedanceUsd == null ? estimateFalSeedance25RangeUsd(config) : undefined;
  const videoUsd = isFalSeedance ? falSeedanceUsd : videoCost?.usd;
  const videoCostLabel = videoUsd != null
    ? `$${videoUsd.toFixed(2)}${isOmniVideoConfig && selectedVideoOperation !== 'upscale' ? ' + tokens' : ''}`
    : falSeedanceRange
      ? `$${falSeedanceRange.min.toFixed(2)}–$${falSeedanceRange.max.toFixed(2)}`
      : null;
  // The video workflow submits one clip; config.count belongs to image batches.
  const videoPrice = videoCostLabel ? `${activeRequests > 0 ? '+' : '~'}${videoCostLabel}${isMuseVideo2 ? ' · 1 video' : ''}`
    : isHappyWan || isMuseVideo2 ? 'Price unavailable' : 'Provider usage-based';
  const videoActionLabel = isMuseVideo2 ? museVideo2Mode === 'continue_video' ? 'Continue' : 'Generate' : isH3VideoConfig
    ? h3State.mode === 'lip_sync' ? 'Lip Sync' : h3State.mode === 'recast' ? 'Recast' : h3State.mode === 'relight' ? 'Relight' : h3State.mode === 'extend_video' ? 'Extend' : h3State.mode === 'insert_video' ? 'Insert' : 'Generate'
    : selectedVideoOperation === 'edit'
    ? 'Edit'
    : selectedVideoOperation === 'extend'
        ? 'Extend'
        : selectedVideoOperation === 'upscale' ? 'Upscale' : getVideoPromptIntent(config) === 'continue' ? 'Continue' : 'Generate';

  return (
    <div 
        ref={generationBarRef}
        className="fixed bottom-0 left-1/2 z-[120] w-full max-w-[1400px] -translate-x-1/2 px-0 sm:bottom-4 sm:px-4"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={isMuseVideo2 ? event => readAttachments(() => handleDrop(event)) : handleDrop}
        onPaste={handlePaste}
    >
      {!isVideoMode && editAreaSourceId && config.referenceImages.find(ref => ref.id === editAreaSourceId) && <ImageEditArea
        source={config.referenceImages.find(ref => ref.id === editAreaSourceId)!}
        onClose={() => setEditAreaSourceId(null)}
        onSave={(region, canvas) => {
          const ratios = ['1:1', '3:4', '4:3', '9:16', '16:9'] as const;
          const aspectRatio = [...ratios].sort((a, b) => {
            const ratio = (value: string) => Number(value.split(':')[0]) / Number(value.split(':')[1]);
            return Math.abs(ratio(a) - canvas.width / canvas.height) - Math.abs(ratio(b) - canvas.width / canvas.height);
          })[0];
          const next: GenerationConfig = { ...config, imageOperation: 'edit', aspectRatio, referenceImages: config.referenceImages.map(ref => ({ ...ref,
            isEditSource: ref.id === editAreaSourceId, editScope: undefined, editRegion: ref.id === editAreaSourceId ? region : undefined })),
            ...(isNanoBanana3 ? { nanoBanana3Options: { ...nb3, mode: 'edit', outputFormat: 'png' } } : {}),
            openaiImageOptions: { ...getOpenAIImageOptions(config.openaiImageOptions, config.imageModel), outputFormat: 'png', size: 'custom' as const, width: canvas.width, height: canvas.height } };
          if (config.enhancedForImageContextKey && !isEnhancedPromptStale(config)) {
            try {
              const previousEdit = getSunburstEditIntent(config.prompt, config.referenceImages, config);
              if (previousEdit?.sourceIndex != null && config.referenceImages[previousEdit.sourceIndex].id === editAreaSourceId) {
                next.enhancedForImageContextKey = getImagePromptContextKey(next);
              }
            } catch { /* Preserve stale checks when a different source is chosen. */ }
          }
          onChange(next);
          setEditAreaSourceId(null);
          setGenerationError(null);
        }}
      />}
      <div className={`${PROMPT_PANEL_CLASS} rounded-t-[1.6rem] rounded-b-none border border-x-0 border-b-0 pb-[max(0.625rem,env(safe-area-inset-bottom))] animate-in slide-in-from-bottom duration-300 sm:rounded-[1.6rem] sm:border ${
          (isDragging || isDraggingSavedRef) ? 'border-violet-400/70 bg-violet-950/80' : 'border-white/[0.09]'
      }`}>
        
        {/* Overlay for Drop Indication */}
        {(isDragging || isDraggingSavedRef) && (
            <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-[1.6rem] border-2 border-dashed border-violet-400 bg-black/70 backdrop-blur-sm">
                <div className="flex flex-col items-center gap-3 text-white animate-bounce">
                    <ImagePlus className="w-10 h-10 text-violet-400" />
                    <span className="text-lg font-bold">
                        {isDraggingSavedRef ? 'Drop to Add Saved Reference' : isMuseVideo2 ? 'Drop to add media' : 'Drop Image to Add Reference'}
                    </span>
                </div>
            </div>
        )}

        {/* Minimize Tab */}
        <div className="absolute left-1/2 top-px flex -translate-x-1/2 -translate-y-full items-end gap-1">
            <button 
                onClick={() => setIsMinimized(true)}
                className="group flex h-7 items-center gap-1.5 rounded-t-xl border border-b-0 border-white/[0.09] bg-[#121821]/95 px-3 text-gray-500 shadow-[0_-8px_22px_rgba(0,0,0,0.2)] backdrop-blur-xl transition-colors hover:text-white"
                aria-label="Minimize generation bar"
            >
                <span className="text-[9px] font-bold uppercase tracking-[0.14em] transition-colors group-hover:text-violet-300">Hide</span>
                <ChevronDown className="h-3 w-3" />
            </button>
        </div>

        {/* CLEAR BUTTON */}
        {hasContentToClear && (
           <button 
                onClick={handleClearAll}
                className="absolute right-3 top-3 z-20 grid h-8 w-8 place-items-center rounded-lg border border-transparent text-gray-600 transition-all hover:border-red-400/15 hover:bg-red-500/[0.08] hover:text-red-300"
                title={isMuseVideo2 ? 'Clear prompt and media' : 'Clear Prompt & Images'}
            >
                <Eraser className="w-4 h-4" />
           </button>
       )}

        {/* INPUT AREA */}
        <div className="flex flex-col gap-3 relative">
            {/* UPLOAD ZONES */}
            <div className="flex min-h-[50px] items-start gap-2 overflow-x-auto pr-10 no-scrollbar sm:gap-2.5">
                {/* Reference Gallery Button */}
                <div className="relative shrink-0" ref={refGalleryRef}>
                    <button 
                        onClick={() => setIsRefGalleryOpen(!isRefGalleryOpen)}
                        onDragOver={handleGalleryDragOver}
                        onDragLeave={handleGalleryDragLeave}
                        onDrop={handleGalleryDrop}
                        className={`w-12 h-12 rounded-lg border transition-all flex flex-col items-center justify-center gap-0.5 shrink-0 ${
                            isDraggingToGallery 
                                ? 'border-green-500 bg-green-500/20 border-solid scale-105' 
                                : isRefGalleryOpen 
                                    ? 'border-violet-500 bg-violet-500/20' 
                                    : 'border-dashed border-gray-700 bg-gray-800/30 hover:bg-gray-800 hover:border-gray-500'
                        } text-gray-400 hover:text-white`}
                        title={isDraggingToGallery ? "Drop to save" : "Reference Gallery"}
                    >
                        <FolderOpen className={`w-4 h-4 ${isDraggingToGallery ? 'text-green-400' : ''}`} />
                        <span className={`text-[8px] font-bold uppercase ${isDraggingToGallery ? 'text-green-400' : ''}`}>
                            {refGallery.length > 0 ? refGallery.length : ''}
                        </span>
                    </button>

                    {/* Reference Gallery Dropdown - rendered via portal */}
                    {isRefGalleryOpen && createPortal(
                        <div 
                            ref={galleryDropdownRef}
                            onDragOver={event => {
                              if (!claimSavedFileDrag(event)) return;
                              event.dataTransfer.dropEffect = 'copy';
                              setIsDragging(false);
                              setFileDropTab(refGalleryTab);
                            }}
                            onDragLeave={event => {
                              if (!event.currentTarget.contains(event.relatedTarget as Node)) setFileDropTab(null);
                            }}
                            onDrop={handleLibraryFileDrop}
                            className={`fixed w-[336px] max-w-[calc(100vw-16px)] bg-[#1c2128] border rounded-xl shadow-2xl z-[200] overflow-y-auto animate-in fade-in slide-in-from-bottom-2 duration-200 ${fileDropTab ? 'border-violet-400 ring-2 ring-violet-400' : 'border-gray-700'}`}
                            style={{
                                bottom: `${refGalleryPos.bottom}px`,
                                left: `${refGalleryPos.left}px`,
                                maxHeight: `calc(100dvh - ${refGalleryPos.bottom + 8}px)`
                            }}
                        >
                            <div className="p-3 border-b border-gray-700 flex items-center justify-between">
                                <span className="text-sm font-semibold text-white">Saved References</span>
                                <button type="button" aria-label="Close saved references" onClick={() => setIsRefGalleryOpen(false)} className="rounded-md p-1 text-gray-500 hover:bg-white/5 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                            </div>
                            <div className="flex gap-1 border-b border-white/10 p-2" role="tablist" aria-label="Saved reference types">
                              <button type="button" role="tab" aria-selected={refGalleryTab === 'images'} onClick={() => setRefGalleryTab('images')} className={`flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs ${refGalleryTab === 'images' ? 'bg-violet-500/15 text-violet-300' : 'text-gray-400 hover:bg-white/5'}`}><ImageIcon className="h-3.5 w-3.5" />Images <span className="text-[10px] opacity-60">{refGallery.length}</span></button>
                              <button type="button" role="tab" aria-selected={refGalleryTab === 'people'} onClick={() => setRefGalleryTab('people')} className={`flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs ${refGalleryTab === 'people' ? 'bg-violet-500/15 text-violet-300' : 'text-gray-400 hover:bg-white/5'}`}><Users className="h-3.5 w-3.5" />People</button>
                            </div>
                            {refGalleryError && <p role="alert" className="px-3 pt-2 text-[11px] text-red-400">{refGalleryError}</p>}
                            {fileDropError?.tab === refGalleryTab && <p role="alert" className="whitespace-pre-line px-3 pt-2 text-[11px] text-red-300">{fileDropError.message}</p>}
                            {refGalleryTab === 'images' && savingDroppedImages && <p role="status" className="px-3 pt-2 text-[11px] text-violet-300">Saving dropped references…</p>}
                            {refGalleryTab === 'people' ? <SavedPeople references={config.referenceImages} gallery={refGallery} draft={config} fileDropRef={peopleFileDrop}
                              addDisabled={isH3VideoConfig && h3State.mode !== 'reference_to_video' ? 'Choose Reference to Video Max to add a saved person, or attach individual photos for this action.' : !isH3VideoConfig && config.referenceImages.some(image => image.isFirstFrame || image.isLastFrame) ? 'Remove frame roles before adding people.' : undefined}
                              onAdd={person => onChange(addSavedPersonToDraft(config, person, maxReferenceImages))}
                              onSaved={() => {}} /> : <SavedReferenceImages images={refGallery} onAdd={handleAddFromGallery}
                              onSaved={image => setRefGallery(current => current.map(item => item.id === image.id ? image : item))}
                              onRemove={handleDeleteFromGallery} onDragStart={handleGalleryItemDragStart} onDragEnd={handleGalleryItemDragEnd} />}

                        </div>,
                        document.body
                    )}
                </div>

                {isMuseVideo2 && museImageReferences && (
                  <label className="relative flex h-12 w-12 shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-violet-700 bg-violet-900/10 text-violet-300 hover:bg-violet-900/30 focus-within:ring-2 focus-within:ring-violet-400" title="Add multiple media types together">
                    <input type="file" className="sr-only" aria-label="Add mixed media" multiple
                      accept={`image/*,${nativeAudioAccept}${maxReferenceVideos ? `,${nativeVideoAccept}` : ''}`} onChange={handleMuseFileUpload} />
                    <Plus className="h-4 w-4" />
                    <span className="text-[9px] font-bold uppercase">Media</span>
                  </label>
                )}
                <input ref={refInputRef} type="file" className="hidden" accept={isFalSeedance ? '.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.heic,.heif' : isEvoH3 ? 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif' : 'image/*'} multiple={isMuseVideo2 ? maxReferenceImages > 1 : !isLayerize} onChange={isMuseVideo2 ? handleMuseFileUpload : handleRefImageUpload} />
                <button onClick={() => refInputRef.current?.click()} aria-label="Add reference images" disabled={maxReferenceImages === 0 || isMuseVideo2 && displayedImages.length >= maxReferenceImages} title={maxReferenceImages === 0 ? 'This action does not accept image inputs' : `Add images (max ${maxReferenceImages})`} className="w-12 h-12 rounded-lg border border-dashed border-gray-700 bg-gray-800/30 hover:bg-gray-800 hover:border-gray-500 text-gray-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-30 flex flex-col items-center justify-center gap-0.5 transition-all shrink-0">
                    <ImagePlus className="w-4 h-4" />
                    <span className="text-[8px] font-bold uppercase">{isMuseVideo2 ? `Ref ${displayedImages.length}/${maxReferenceImages}` : 'Ref'}</span>
                </button>

                {isVideoMode && maxReferenceVideos > 0 && (<>
                  <input ref={videoInputRef} type="file" className="hidden" accept={isMagi2 || isEvoH3 || isFalSeedance || isHappyWan ? 'video/mp4,video/quicktime,.mp4,.mov' : isH3VideoConfig || isMuseVideo2 ? nativeVideoAccept : 'video/*,.mp4,.mov'} multiple={!isMuseVideo2 || maxReferenceVideos > 1} onChange={isMuseVideo2 ? handleMuseFileUpload : handleVideoFileUpload} />
                  <button onClick={() => videoInputRef.current?.click()} aria-label="Add video input" disabled={isMuseVideo2 && currentReferenceVideos.length + uploadingReferenceVideos >= maxReferenceVideos} className="w-12 h-12 rounded-lg border border-dashed border-purple-700 bg-purple-900/10 hover:bg-purple-900/30 hover:border-purple-500 text-purple-400 hover:text-purple-200 disabled:cursor-not-allowed disabled:opacity-30 flex flex-col items-center justify-center gap-0.5 transition-all shrink-0" title={`Add video (max ${maxReferenceVideos}, ${isHappyWan ? HAPPY_WAN_LIMITS.videoMaxMB : isH3VideoConfig && h3State.mode === 'extend_video' ? 50 : MAX_VIDEO_UPLOAD_MB} MB each)`}>
                    <Film className="w-4 h-4" />
                    <span className="text-[8px] font-bold uppercase">{isMuseVideo2 ? `Vid ${currentReferenceVideos.length + uploadingReferenceVideos}/${maxReferenceVideos}` : 'Vid'}</span>
                  </button>
                </>)}
                {isVideoMode && maxReferenceAudios > 0 && (<>
                  <input ref={audioInputRef} type="file" className="hidden" accept={isMagi2 || isEvoH3 || isFalSeedance || isHappyWan ? 'audio/mpeg,audio/wav,.mp3,.wav' : nativeAudioAccept} multiple onChange={isMuseVideo2 ? handleMuseFileUpload : handleAudioFileUpload} />
                  <button onClick={() => audioInputRef.current?.click()} aria-label="Add audio input" disabled={isMuseVideo2 && currentReferenceAudios.length >= maxReferenceAudios} className="w-12 h-12 rounded-lg border border-dashed border-green-700 bg-green-900/10 hover:bg-green-900/30 hover:border-green-500 text-green-400 hover:text-green-200 disabled:cursor-not-allowed disabled:opacity-30 flex flex-col items-center justify-center gap-0.5 transition-all shrink-0" title={`Add audio (max ${maxReferenceAudios}${isHappyWan ? `, ${HAPPY_WAN_LIMITS.audioMaxMB} MB each` : ''})`}>
                    <Music className="w-4 h-4" />
                    <span className="text-[8px] font-bold uppercase">{isMuseVideo2 ? `Aud ${currentReferenceAudios.length}/${maxReferenceAudios}` : 'Aud'}</span>
                  </button>
                </>)}

                {/* YouTube Channel Ref - hidden in video mode */}
                {!isVideoMode && (
                <YouTubeChannelRef
                  analysisDisabledReason={isDraftLoading ? 'Wait for the saved draft to finish loading.' : !enabled('gemini-4-hydrogen') ? 'Enable Gemini 4 Hydrogen in workspace settings to analyze videos.' : null}
                  brainstormNoText={config.brainstormNoText} onBrainstormNoTextChange={value => onChange(current => ({ ...current, brainstormNoText: value }))}
                  onAddReferences={(images) => {
                    // Downloads may finish after the user changes resolution or model.
                    onChange(current => {
                      const limit = getReferenceImageLimit(current);
                      const refs = current.referenceImages || [];
                      return { ...current, referenceImages: [...refs, ...images.slice(0, Math.max(0, limit - refs.length))] };
                    });
                  }}
                  onPrepareBrainstorm={handleYouTubeBrainstorm}
                  referenceImages={config.referenceImages}
                  personGroups={config.personGroups}
                  draftKey={getYouTubeDraftKey(config)}
                  remainingSlots={maxReferenceImages - (config.referenceImages?.length || 0)}
                />
                )}

                {displayedImages.map((img, index) => (
                    <div
                        key={img.id}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'image' && activeRefPopover.id === img.id}
                        draggable
                        onDragStart={(e) => { handleDragStart(e, img, index); closeRefPopover(); }}
                        onDragEnd={handleDragEnd}
                        onClick={(e) => openRefPopover('image', img.id, e)}
                        onKeyDown={(e) => handleRefTileKeyDown('image', img.id, e)}
                        className={`relative w-12 h-12 rounded-lg bg-gray-800 overflow-hidden group shrink-0 shadow-lg border-2 transition-colors cursor-pointer active:cursor-grabbing ${
                            isVideoMode
                              ? (isH3VideoConfig
                                  ? getH3MaxImageLabel(config, img.id) === 'START' ? 'border-amber-500' : getH3MaxImageLabel(config, img.id) === 'END' ? 'border-cyan-500' : getH3MaxImageLabel(config, img.id) === 'MIDDLE' ? 'border-lime-500' : 'border-gray-700'
                                  : img.isFirstFrame ? 'border-amber-500' : img.isLastFrame ? 'border-cyan-500' : getPersonId(img) ? 'border-current' : 'border-gray-700')
                              : (getPersonId(img) ? 'border-current' : 'border-gray-700')
                        } ${draggedRefId === img.id ? 'opacity-50 scale-95' : ''} ${activeRefPopover?.kind === 'image' && activeRefPopover.id === img.id ? 'ring-2 ring-violet-500' : ''}`}
                        style={!isH3VideoConfig && getPersonId(img) ? { borderColor: personColor(getPersonId(img)!) } : undefined}
                        title={orderedMedia ? orderedImageLabel(index) : isH3VideoConfig
                          ? `${getH3MaxImageLabel(config, img.id)} — click for actions`
                          : `${img.isFirstFrame ? 'First frame' : img.isLastFrame ? 'Last frame' : 'Reference'} ${index + 1} — click for actions; drag to insert ${getPersonId(img) ? getPersonTag(getPersonId(img)!) : `@REF_IMAGE_${index + 1}`}`}
                    >
                        <img src={img.data} alt={orderedMedia ? orderedImageLabel(index) : `Reference ${index + 1}`} className="w-full h-full object-cover pointer-events-none" />

                        {/* Drag indicator */}
                        <div className="absolute bottom-0.5 right-0.5 opacity-0 group-hover:opacity-50 pointer-events-none">
                            <GripVertical className="w-2.5 h-2.5 text-white" />
                        </div>

                        {isVideoMode && !isMuseVideo2 && (isH3VideoConfig ? h3UsesImageFrames && getH3MaxImageLabel(config, img.id) === 'START' : img.isFirstFrame) && (
                          <div className="absolute top-0 left-0 bg-amber-500 text-black px-0.5 py-0.5 rounded-br pointer-events-none"><Rewind className="w-2 h-2" /></div>
                        )}
                        {isVideoMode && !isMuseVideo2 && (isH3VideoConfig ? h3UsesImageFrames && getH3MaxImageLabel(config, img.id) === 'END' : img.isLastFrame) && (
                          <div className="absolute top-0 left-0 bg-cyan-500 text-black px-0.5 py-0.5 rounded-br pointer-events-none"><FastForward className="w-2 h-2" /></div>
                        )}
                        {isVideoMode && !isH3VideoConfig && !isMuseVideo2 && (img.isFirstFrame || img.isLastFrame) && (
                          <span className={`pointer-events-none absolute bottom-0 left-0 rounded-tr px-1 text-[8px] font-bold text-black ${img.isFirstFrame ? 'bg-amber-500' : 'bg-cyan-500'}`}>{img.isFirstFrame ? 'FIRST' : 'LAST'}</span>
                        )}
                        {orderedMedia && <span className="absolute bottom-0 left-0 rounded-tr bg-violet-500 px-1 text-[8px] font-bold text-white">{orderedImageLabel(index)}</span>}
                        {isH3VideoConfig && <span className="pointer-events-none absolute bottom-0 left-0 rounded-tr bg-violet-500 px-1 text-[8px] font-bold text-white">{getH3MaxImageLabel(config, img.id)}</span>}
                        {!isH3VideoConfig && getPersonId(img) && (
                          <div className="absolute top-0 left-0 max-w-full truncate rounded-br px-1 py-0.5 text-[7px] font-bold text-black pointer-events-none" style={{ backgroundColor: personColor(getPersonId(img)!) }}>
                            {personGroups.find(group => group.id === getPersonId(img))?.label}
                          </div>
                        )}
                        {!isVideoMode && img.isVideoContext && !getPersonId(img) && <div className="pointer-events-none absolute left-0 top-0 rounded-br bg-red-600 px-1 py-0.5 text-[7px] font-bold text-white">YT</div>}
                        {!isVideoMode && img.editRegion && <div className="pointer-events-none absolute right-0 top-0 rounded-bl bg-emerald-500 px-1 py-0.5 text-[7px] font-bold text-black">MASK</div>}
                    </div>
                ))}

                {/* Video Reference Thumbnails */}
                {isVideoMode && config.referenceVideos && config.referenceVideos.map((vid, index) => {
                    const label = isMuseVideo2 ? museVideoLabel(index)
                      : isH3VideoConfig ? (h3State.mode !== 'reference_to_video' && index === 0 ? 'Source video' : `Video ${h3State.mode === 'insert_video' ? index : index + 1}`)
                      : isHappyWan ? ((happyWanMode === 'edit' || happyWanMode === 'extend') && index === 0 ? 'Source video (Video 1)' : `Video ${index + 1}`)
                      : vid.isContinuation ? 'Continue from this video' : 'Reference video';
                    return (
                    <div
                        key={vid.id}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'video' && activeRefPopover.id === vid.id}
                        aria-label={label}
                        onClick={(e) => openRefPopover('video', vid.id, e)}
                        onKeyDown={(e) => handleRefTileKeyDown('video', vid.id, e)}
                        className={`relative w-12 h-12 rounded-lg bg-gray-800 overflow-hidden group shrink-0 shadow-lg border-2 transition-colors cursor-pointer ${
                          vid.isContinuation ? 'border-lime-500' : 'border-purple-500'
                        } ${activeRefPopover?.kind === 'video' && activeRefPopover.id === vid.id ? 'ring-2 ring-violet-500' : ''}`}
                        title={`${label} — click for actions`}
                    >
                        <video src={vid.url} muted preload="metadata" className="w-full h-full object-cover pointer-events-none"
                          onLoadedData={(e) => { (e.target as HTMLVideoElement).currentTime = 0.1; }}
                        />
                        {isMuseVideo2 ? <span className="absolute top-0 left-0 rounded-br bg-purple-600 px-1 py-0.5 text-[8px] font-bold text-white">{museVideoLabel(index)}</span>
                          : isH3VideoConfig ? <div className="absolute top-0 left-0 rounded-br bg-purple-500 px-1 py-0.5 text-[7px] font-bold text-white">{h3State.mode !== 'reference_to_video' && index === 0 ? 'SOURCE' : `Video ${h3State.mode === 'insert_video' ? index : index + 1}`}</div> : vid.isContinuation ? (
                          <div className="absolute top-0 left-0 bg-lime-500 text-black px-0.5 py-0.5 rounded-br pointer-events-none"><SkipForward className="w-2 h-2" /></div>
                        ) : (
                          <div className="absolute top-0 left-0 bg-purple-500 text-white px-1 py-0.5 text-[6px] font-bold uppercase rounded-br pointer-events-none">{isMagi2 ? `Video ${index + 1}` : (falMode === 'video_edit' || falMode === 'video_extend' || (isHappyWan && (happyWanMode === 'edit' || happyWanMode === 'extend'))) && index === 0 ? 'Source' : isHappyWan ? `Video ${index + 1}` : 'Vid'}</div>
                        )}
                    </div>
                    );
                })}

                {/* Audio Reference Thumbnails */}
                {isVideoMode && config.referenceAudios && config.referenceAudios.map((aud, index) => {
                    const label = isMuseVideo2 ? museAudioLabel(index) : isH3VideoConfig && h3State.targetSoundtrack ? 'Target soundtrack' : aud.name || `Audio ${index + 1}`;
                    return (
                    <div
                        key={aud.id}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'audio' && activeRefPopover.id === aud.id}
                        aria-label={label}
                        onClick={(e) => openRefPopover('audio', aud.id, e)}
                        onKeyDown={(e) => handleRefTileKeyDown('audio', aud.id, e)}
                        className={`relative w-12 h-12 rounded-lg bg-green-900/20 overflow-hidden group shrink-0 shadow-lg border-2 border-green-500 flex items-center justify-center cursor-pointer ${activeRefPopover?.kind === 'audio' && activeRefPopover.id === aud.id ? 'ring-2 ring-violet-500' : ''}`}
                        title={`${label} — click for actions`}
                    >
                        <Music className="w-5 h-5 text-green-400" />
                        <div className={`absolute top-0 left-0 bg-green-500 text-black px-1 py-0.5 font-bold rounded-br pointer-events-none ${isMuseVideo2 ? 'text-[8px]' : 'text-[6px] uppercase'}`}>
                          {isMuseVideo2 ? museAudioLabel(index) : isMagi2 || isHappyWan ? `Audio ${index + 1}` : isH3VideoConfig ? h3State.targetSoundtrack ? 'TARGET' : `Audio ${index + 1}` : 'Aud'}
                        </div>
                    </div>
                    );
                })}
            </div>

            {/* Reference Tile Action Popover */}
            {activeRefPopover && (() => {
              if (activeRefPopover.kind === 'image') {
                const img = config.referenceImages.find(i => i.id === activeRefPopover.id);
                if (!img) return null;
                // Keep the shared reference menu; H3 roles preserve person identities.
                const anyPersonTag = config.referenceImages.some(r => getPersonId(r) != null);
                const person = personGroups.find(group => group.id === getPersonId(img));
                const items: RefActionItem[] = [];
                if (isSeedream) {
                  items.push({ id: 'seedream-edit', icon: Pencil, label: img.editRegion ? 'Edit images without a mask' : 'Edit attached images', tone: 'lime',
                    active: seedream.mode === 'edit' && !img.editRegion, onClick: () => { updateSeedream({ mode: 'edit' }); closeRefPopover(); } });
                } else if (!isVideoMode && !getPersonId(img) && !img.isVideoContext) {
                  if (supportsWholeImageEdit(config.imageModel)) items.push({ id: 'editImage', icon: Pencil, label: 'Edit whole image', tone: 'lime', active: img.editScope === 'image',
                    onClick: () => {
                      onChange(current => {
                        const toggled = toggleWholeImageEditSource(current, img.id);
                        return isNanoBanana3 ? { ...toggled, nanoBanana3Options: { ...nb3, mode: toggled.imageOperation === 'edit' ? 'edit' : 'generate' } } : toggled;
                      });
                      closeRefPopover();
                      setGenerationError(null);
                    } });
                  items.push({ id: 'editArea', icon: Scan, label: img.editRegion ? 'Change edit area' : 'Edit area', tone: 'lime', active: !!img.editRegion,
                    onClick: () => { setEditAreaSourceId(img.id); closeRefPopover(); } });
                }
                if (orderedFrames && displayedImages.length === 2) {
                  items.push({ id: 'swapFrames', icon: RefreshCw, label: 'Swap first and last frames', tone: 'cyan',
                    onClick: () => { const reversed = [displayedImages[1], displayedImages[0]];
                      onChange({ ...config, referenceImages: isMagi2 ? reversed.map(image => ({ ...image, isFirstFrame: false, isLastFrame: false })) : reversed }); closeRefPopover(); } });
                }
                if (isVideoMode && !isH3VideoConfig && !orderedMedia && selectedVideoOperation === 'generate') {
                  items.push({
                    id: 'firstFrame',
                    icon: Rewind,
                    label: 'First Frame',
                    tone: 'amber',
                    active: !!img.isFirstFrame,
                    disabled: anyPersonTag && !img.isFirstFrame,
                    onClick: () => handleToggleFirstFrame(img.id),
                  });
                  items.push({
                    id: 'lastFrame',
                    icon: FastForward,
                    label: 'Last Frame',
                    tone: 'cyan',
                    active: !!img.isLastFrame,
                    disabled: anyPersonTag && !img.isLastFrame,
                    onClick: () => handleToggleLastFrame(img.id),
                  });
                }
                if (isH3VideoConfig && (h3State.mode === 'image_to_video' || h3State.mode === 'reference_to_video')) {
                  const frameLabel = getH3MaxImageLabel(config, img.id);
                  const frameItem = (role: 'start' | 'middle' | 'end', label: string, icon: React.ElementType, tone: RefActionItem['tone']) => ({
                    id: `h3-${role}-frame`, icon, label, tone, active: frameLabel === role.toUpperCase(),
                    disabled: role === 'middle' && config.videoQuality === '1080p' && frameLabel !== 'MIDDLE',
                    onClick: () => handleH3ImageRole(img.id, h3State.mode === 'reference_to_video' && frameLabel === role.toUpperCase() ? 'reference' : role),
                  });
                  items.push(frameItem('start', 'First Frame', Rewind, 'amber'));
                  if (h3State.mode === 'reference_to_video') items.push(frameItem('middle', config.videoQuality === '1080p' ? 'Middle Frame · 480p / 768p' : 'Middle Frame', Clock, 'lime'));
                  items.push(frameItem('end', 'Last Frame', FastForward, 'cyan'));
                  if (h3State.mode === 'reference_to_video') items.push({ id: 'h3-reference', icon: ImageIcon, label: 'Use as reference', tone: 'gray', active: !['START', 'MIDDLE', 'END'].includes(frameLabel), onClick: () => handleH3ImageRole(img.id, 'reference') });
                }
                items.push({
                  id: 'remove',
                  icon: X,
                  label: person ? `Remove ${person.label} (${person.images.length} ${person.images.length === 1 ? 'photo' : 'photos'})` : 'Remove reference',
                  tone: 'red',
                  onClick: () => { handleRemoveImage(img.id); closeRefPopover(); },
                });
                return (
                  <RefActionPopover
                    key={`${activeRefPopover.kind}:${activeRefPopover.id}`}
                    anchorRect={activeRefPopover.rect}
                    focusOnOpen={activeRefPopover.fromKeyboard}
                    items={items}
                    compactActions
                    onClose={closeRefPopover}
                  />
                );
              }
              if (activeRefPopover.kind === 'video') {
                const vid = (config.referenceVideos || []).find(v => v.id === activeRefPopover.id);
                if (!vid) return null;
                const items: RefActionItem[] = [
                  ...(!isH3VideoConfig && !orderedMedia && !isOmniVideoConfig && !isFalSeedance && !isHappyWan ? [{
                    id: 'continue',
                    icon: SkipForward,
                    label: 'Continue',
                    tone: 'lime' as const,
                    active: !!vid.isContinuation,
                    onClick: () => {
                      const newVids = config.referenceVideos.map(v =>
                        ({ ...v, isContinuation: v.id === vid.id && !vid.isContinuation })
                      );
                      onChange({ ...config, videoOperation: 'generate', referenceVideos: newVids });
                      closeRefPopover();
                    },
                  }] : falMode === 'video_edit' || falMode === 'video_extend' || (isHappyWan && (happyWanMode === 'edit' || happyWanMode === 'extend')) || (isH3VideoConfig && ['insert_video', 'extend_video', 'recast', 'relight'].includes(h3State.mode)) ? [{
                    id: 'source', icon: Film, label: 'Use as source video', tone: 'cyan' as const,
                    active: config.referenceVideos[0]?.id === vid.id,
                    onClick: () => { onChange({ ...config, referenceVideos: [vid, ...config.referenceVideos.filter(video => video.id !== vid.id)] }); closeRefPopover(); },
                  }] : []),
                  {
                    id: 'remove',
                    icon: X,
                    label: 'Remove',
                    tone: 'red',
                    onClick: () => {
                      onChange({ ...config, referenceVideos: config.referenceVideos.filter(v => v.id !== vid.id) });
                      closeRefPopover();
                    },
                  },
                ];
                return (
                  <RefActionPopover
                    key={`${activeRefPopover.kind}:${activeRefPopover.id}`}
                    anchorRect={activeRefPopover.rect}
                    focusOnOpen={activeRefPopover.fromKeyboard}
                    items={items}
                    onClose={closeRefPopover}
                  />
                );
              }
              if (activeRefPopover.kind === 'audio') {
                const aud = (config.referenceAudios || []).find(a => a.id === activeRefPopover.id);
                if (!aud) return null;
                const items: RefActionItem[] = [
                  {
                    id: 'remove',
                    icon: X,
                    label: 'Remove',
                    tone: 'red',
                    onClick: () => {
                      onChange({ ...config, referenceAudios: config.referenceAudios.filter(a => a.id !== aud.id) });
                      closeRefPopover();
                    },
                  },
                ];
                return (
                  <RefActionPopover
                    key={`${activeRefPopover.kind}:${activeRefPopover.id}`}
                    anchorRect={activeRefPopover.rect}
                    focusOnOpen={activeRefPopover.fromKeyboard}
                    items={items}
                    onClose={closeRefPopover}
                  />
                );
              }
              return null;
            })()}

            {/* PROMPT INPUT */}
            <div className={PROMPT_INPUT_CLASS}>
                <button
                    type="button"
                    className={`${promptResizeClass(isResizingPrompt)} disabled:cursor-not-allowed disabled:opacity-40`}
                    disabled={!h3PromptSupported}
                    onPointerDown={handlePromptResizeStart}
                    onPointerMove={handlePromptResizeMove}
                    onPointerUp={handlePromptResizeEnd}
                    onPointerCancel={handlePromptResizeEnd}
                    onLostPointerCapture={handlePromptResizeEnd}
                    onKeyDown={handlePromptResizeKeyDown}
                    aria-label="Resize prompt field"
                    aria-valuemin={MIN_PROMPT_HEIGHT}
                    aria-valuemax={MAX_PROMPT_HEIGHT}
                    aria-valuenow={Math.round(promptHeight)}
                    title={promptDisabledMessage || 'Drag up or down to resize the prompt'}
                >
                    <span className="h-1 w-12 rounded-full bg-current shadow-sm transition-colors" />
                </button>
                <textarea
                    ref={textareaRef}
                    aria-label="Generation prompt"
                    disabled={!h3PromptSupported}
                    title={promptDisabledMessage}
                    value={displayPrompt(config.prompt)}
                    onChange={handleTextareaChange}
                    onKeyDown={handleTextareaKeyDown}
                    onBlur={() => {
                        // Delay to allow clicks on dropdown to process
                        setTimeout(() => setMentionState(prev => ({ ...prev, active: false })), 200);
                    }}
                    placeholder={!h3PromptSupported ? promptDisabledMessage : isMuseVideo2
                      ? museVideo2Mode === 'continue_video' ? 'Describe what happens after the previous video…'
                        : museVideo2Mode === 'image_to_video' ? 'Describe the motion and sound from the first frame…'
                        : museImageReferences ? 'Describe the shot and sound. Type @ to mention media…' : 'Describe the scene, camera movement and sound…'
                      : isVideoMode
                      ? selectedVideoOperation === 'edit'
                        ? "Describe what to remove, replace, or restyle in the source video..."
                        : selectedVideoOperation === 'extend'
                          ? "Describe how the source video should continue forward or backward..."
                          : isKeyframeMode
                            ? "Describe the video... Start/end frames active; mention them naturally"
                            : "Describe the video you want to generate... Use @ to reference an image"
                      : "Describe the image you want to generate... Use @ to reference an image"}
                    className={`${PROMPT_TEXTAREA_CLASS} disabled:cursor-not-allowed disabled:text-gray-500 disabled:opacity-60`}
                    style={{ height: `${promptHeight}px`, minHeight: `${MIN_PROMPT_HEIGHT}px`, maxHeight: 'min(600px, calc(100dvh - 17.5rem))', outline: 'none', boxShadow: 'none' }}
                    spellCheck={false}
                />
                
                {/* Mention Dropdown */}
                {h3PromptSupported && mentionState.active && !isKeyframeMode && (config.referenceImages.length > 0 || (isVideoMode && ((config.referenceVideos?.length || 0) > 0 || (config.referenceAudios?.length || 0) > 0))) && mentionState.position && (() => {
                    const { groupItems, filteredRefs, filteredVideos, filteredAudios } = getMentionOptions();
                    const totalItems = groupItems.length + filteredRefs.length + filteredVideos.length + filteredAudios.length;

                    return (
                    <div
                        className="absolute z-[200] bg-[#1c2128] border border-gray-700 rounded-xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200 w-72 max-h-64 overflow-y-auto custom-scrollbar"
                        style={{
                            bottom: `calc(100% - ${mentionState.position.top}px + 8px)`,
                            left: `${mentionState.position.left}px`
                        }}
                    >
                        {/* Group mentions */}
                        {groupItems.map((group, gi) => (
                            <button
                                key={group.tag}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    insertMention(group.tag);
                                }}
                                className={`w-full flex items-center gap-3 p-2 text-left transition-colors ${
                                    gi === mentionIndex ? 'bg-violet-600/20 text-white' : 'text-gray-300 hover:bg-gray-800'
                                }`}
                            >
                                <div className="flex -space-x-1.5 shrink-0">
                                    {group.images.slice(0, 3).map(img => (
                                        <img key={img.id} src={img.data} alt="" className="w-6 h-6 rounded-full object-cover border border-gray-800" />
                                    ))}
                                </div>
                                <span className={`text-sm font-semibold truncate ${'text-gray-100'}`}>
                                    {group.label} <span className="text-[10px] font-normal text-gray-400">{group.images.length} {group.images.length === 1 ? 'photo' : 'photos'} · {group.tag}</span>
                                </span>
                            </button>
                        ))}
                        {groupItems.length > 0 && (filteredRefs.length > 0 || filteredVideos.length > 0 || filteredAudios.length > 0) && (
                            <div className="border-t border-gray-800 my-0.5" />
                        )}
                        {/* Individual image refs */}
                        {filteredRefs.map(({ img, tag, label }, i) => (
                                <button
                                    key={img.id}
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        insertMention(tag);
                                    }}
                                    className={`w-full flex items-center gap-3 p-2 text-left transition-colors ${
                                        (i + groupItems.length) === mentionIndex ? 'bg-violet-600/20 text-white' : 'text-gray-300 hover:bg-gray-800'
                                    }`}
                                >
                                    <img src={img.data} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
                                    <span className="text-sm font-medium truncate">{label}</span>
                                </button>
                            ))
                        }
                        {/* Video refs */}
                        {filteredVideos.length > 0 && filteredRefs.length > 0 && (
                            <div className="border-t border-gray-800 my-0.5" />
                        )}
                        {filteredVideos.map(({ vid, tag, label }, i) => (
                            <button
                                key={vid.id}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    insertMention(tag);
                                }}
                                className={`w-full flex items-center gap-3 p-2 text-left transition-colors ${
                                    (i + groupItems.length + filteredRefs.length) === mentionIndex ? 'bg-violet-600/20 text-white' : 'text-gray-300 hover:bg-gray-800'
                                }`}
                            >
                                <div className="w-8 h-8 rounded bg-purple-900/40 flex items-center justify-center shrink-0">
                                    <Video className="w-4 h-4 text-purple-400" />
                                </div>
                                <span className="text-sm font-medium truncate text-purple-400">{label}</span>
                            </button>
                        ))}
                        {/* Audio refs */}
                        {filteredAudios.length > 0 && (filteredRefs.length > 0 || filteredVideos.length > 0) && (
                            <div className="border-t border-gray-800 my-0.5" />
                        )}
                        {filteredAudios.map(({ aud, tag, label }, i) => (
                            <button
                                key={aud.id}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    insertMention(tag);
                                }}
                                className={`w-full flex items-center gap-3 p-2 text-left transition-colors ${
                                    (i + groupItems.length + filteredRefs.length + filteredVideos.length) === mentionIndex ? 'bg-violet-600/20 text-white' : 'text-gray-300 hover:bg-gray-800'
                                }`}
                            >
                                <div className="w-8 h-8 rounded bg-green-900/40 flex items-center justify-center shrink-0">
                                    <Music className="w-4 h-4 text-green-400" />
                                </div>
                                <span className="text-sm font-medium truncate text-green-400">{label}{aud.name ? ` (${aud.name})` : ''}</span>
                            </button>
                        ))}
                        {totalItems === 0 && (
                            <div className="p-3 text-center text-xs text-gray-500">No matching references</div>
                        )}
                    </div>
                    );
                })()}
            </div>
        </div>

        {hasComposerMessages && <div role="region" aria-label="Generation messages" data-testid="generation-messages" className="space-y-2 px-1">
          {modelAvailable && providerRoute.provider && <span className="text-xs text-gray-400">Provider · {PROVIDER_LABELS[providerRoute.provider]}</span>}
          {isMuseVideo2 && readingReferences && !uploadingReferenceVideos && <p role="status" className="text-xs text-violet-300">Reading media…</p>}
          {!settings.loading && !settings.error && !textAvailable && <span role="status" className="text-xs text-amber-300">Enable a text model in workspace settings to use Enhance and Brainstorm.</span>}
          {modelInputError && <p role={sunburstError ? 'alert' : 'status'} className="px-1 text-xs leading-5 text-amber-300">{modelInputError}</p>}
          {generationError && generationError !== modelInputError && <p role="alert" className="px-1 text-xs leading-5 text-red-400">{generationError}</p>}
          {attachmentError && <div role="alert" className="flex items-start justify-between gap-3 px-1 text-xs leading-5 text-red-400"><span className="whitespace-pre-line">{attachmentError}</span><button type="button" aria-label="Dismiss attachment message" onClick={() => setAttachmentError(null)} className="shrink-0 rounded p-1 text-gray-400 hover:text-white"><X className="h-3.5 w-3.5" /></button></div>}
        {hasStaleEnhancedPrompt && (
          <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-100">Seçimler değişti — yeniden Enhance gerekli</p>
                <p className="mt-1 text-[11px] leading-5 text-amber-100/65">
                  {enhancedPromptTargetLabel !== currentPromptTargetLabel && <><span className="font-medium text-amber-200/80">{enhancedPromptTargetLabel}</span><span className="mx-1.5 text-amber-400/50">→</span></>}
                  <span className="font-medium text-white">{currentPromptTargetLabel}</span>
                  . Mevcut prompt önceki seçimler için hazırlandı. Revert ile kendi promptuna dön, ardından yeniden Enhance yap.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRevertEnhancedPrompt}
              className="flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 text-xs font-semibold text-amber-200 transition-colors hover:border-amber-300/50 hover:bg-amber-400/15 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Revert first
            </button>
          </div>
        )}

        {isEnhancing && (
          <div role="status" aria-live="polite" className="flex items-center gap-2 px-1 text-xs text-violet-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{enhanceModelLabel} · {({ preparing: 'Preparing references…', connecting: 'Connecting…', generating: 'Writing enhanced prompt…', finishing: 'Finishing…' })[enhanceStage]}</span>
          </div>
        )}
        {enhanceError && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-3 text-xs text-amber-100" role="alert">
            <span>{enhanceError}</span>
            <button type="button" onClick={() => setEnhanceError(null)} aria-label="Dismiss Enhance message" className="shrink-0 text-amber-200 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}


          {modelInputHint && <p role="status" className="px-1 text-[11px] leading-5 text-gray-400">{modelInputHint}</p>}
          {customSizeHint && <p role="status" className={`px-1 text-xs leading-5 ${sizeAdjustment?.size === getOpenAIImageSize(config) ? 'text-sky-300' : 'text-gray-500'}`}>{customSizeHint}</p>}
        </div>}

        {/* BOTTOM BAR */}
        <div className={PROMPT_TOOLBAR_CLASS}>
            
            {/* Left: Settings Group */}
            <div
                className={PROMPT_SETTINGS_CLASS}
                role="group"
                aria-label="Generation settings"
            >
                
                {/* Template Button - Icon only */}
                <button
                    ref={templateButtonRef}
                    onClick={handleToggleTemplateMenu}
                    title="Templates"
                    aria-haspopup="dialog"
                    aria-expanded={isTemplateMenuOpen}
                    className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border transition-all ${
                        isTemplateMenuOpen ? 'border-violet-400/35 bg-violet-500/15 text-violet-200' : 'border-white/[0.07] bg-[#171e28] text-gray-400 hover:border-white/15 hover:bg-[#1b2330] hover:text-white'
                    }`}
                >
                    <LayoutTemplate className="w-5 h-5" />
                </button>

                {/* Template Menu Dropdown */}
                {isTemplateMenuOpen && createPortal(
                    <div 
                        ref={templateMenuRef}
                        role="dialog"
                        aria-label="Templates"
                        tabIndex={-1}
                        style={{
                            position: 'fixed',
                            left: `${templateMenuPos.left}px`,
                            bottom: `${templateMenuPos.bottom}px`,
                            zIndex: 9999
                        }}
                        className="w-[300px] outline-none bg-[#161b22] border border-gray-700/50 rounded-2xl shadow-2xl overflow-hidden animate-in slide-in-from-bottom-2 fade-in duration-200"
                    >
                         {/* Header */}
                         <div className="px-4 py-3 bg-gray-900/50 border-b border-gray-800">
                           <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                             <LayoutTemplate className="w-4 h-4 text-violet-400" />
                             Templates
                           </h3>
                         </div>
                         
                         <div className="p-2">
                             {/* Save New */}
                             <div className="mb-2">
                                 {isNamingTemplate ? (
                                     <div className="flex gap-2 p-1">
                                         <input 
                                            type="text" 
                                            autoFocus
                                            value={newTemplateName} 
                                            onChange={(e) => setNewTemplateName(e.target.value)}
                                            placeholder="Template Name..."
                                            aria-label="Template name"
                                            className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/50"
                                            onKeyDown={submitOnEnter(handleConfirmSave)}
                                         />
                                         <button onClick={handleConfirmSave} className="px-3 py-2 bg-violet-600 hover:bg-violet-500 rounded-lg text-white font-medium text-sm transition-colors">Save</button>
                                     </div>
                                 ) : (
                                     <button 
                                        onClick={handleSaveClick}
                                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 rounded-xl text-sm font-medium text-violet-300 hover:text-violet-200 transition-all"
                                     >
                                         <Plus className="w-4 h-4" />
                                         Save Current Settings
                                     </button>
                                 )}
                             </div>

                             {/* Templates List */}
                             <div className="max-h-[240px] overflow-y-auto space-y-1 custom-scrollbar">
                                 {templates.length === 0 ? (
                                     <div className="text-center py-6 text-gray-500 text-xs">
                                       <LayoutTemplate className="w-8 h-8 mx-auto mb-2 opacity-30" />
                                       No templates yet
                                     </div>
                                 ) : (
                                     templates.map(t => (
                                         <div
                                           key={t.id}
                                           className="flex items-center group hover:bg-gray-800/50 rounded-xl transition-all border border-transparent hover:border-gray-700/50"
                                         >
                                             <button
                                                type="button"
                                                onClick={() => {
                                                    onSelectTemplate(t);
                                                    setIsTemplateMenuOpen(false);
                                                }}
                                                className="flex flex-1 min-w-0 items-center gap-3 p-3 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                                             >
                                             {/* Template Icon */}
                                             <span className="w-10 h-10 rounded-lg bg-gradient-to-br from-violet-600/20 to-indigo-600/20 border border-violet-500/20 flex items-center justify-center shrink-0">
                                               <LayoutTemplate className="w-5 h-5 text-violet-400" />
                                             </span>
                                             
                                             {/* Template Info */}
                                             <span className="flex-1 min-w-0">
                                                 <span className="text-sm font-medium text-gray-200 group-hover:text-white block truncate">{t.name}</span>
                                                 <span className="flex items-center gap-2 mt-0.5">
                                                   <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 rounded text-gray-400">{t.config.mode === 'video' ? t.config.videoQuality || '720p' : isOpenAIImageModel(t.config.imageModel) ? getOpenAIImageSize(t.config) : t.config.resolution}</span>
                                                   {(t.config.mode === 'video' || !isOpenAIImageModel(t.config.imageModel)) && <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 rounded text-gray-400">{t.config.mode === 'video' ? t.config.videoAspectRatio || t.config.aspectRatio || '—' : t.config.aspectRatio}</span>}
                                                 </span>
                                             </span>
                                             </button>
                                             
                                             {/* Actions */}
                                             <div className="flex items-center gap-1 pr-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onUpdateTemplate(t);
                                                        setIsTemplateMenuOpen(false);
                                                    }}
                                                    className="p-1.5 hover:bg-blue-500/20 rounded-lg text-gray-500 hover:text-blue-400 transition-all"
                                                    title="Update with current settings"
                                                >
                                                    <RefreshCw className="w-3.5 h-3.5" />
                                                </button>
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onDeleteTemplate(t.id);
                                                    }}
                                                    className="p-1.5 hover:bg-red-500/20 rounded-lg text-gray-500 hover:text-red-400 transition-all"
                                                    title="Delete"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                             </div>
                                         </div>
                                     ))
                                 )}
                             </div>
                         </div>
                    </div>,
                    document.body
                )}

                {isMuseVideo2 && <MuseVideo2Brainstorm promptLoadVersion={promptLoadVersion} config={config}
                  disabled={!modelAvailable || !textAvailable || isDraftLoading || isEnhancing || hasStaleEnhancedPrompt || readingReferences || museTextBusy}
                  onSelect={idea => {
                    if (config !== latestConfigRef.current || videoUploadDraft !== insertUploadDraftRef.current.token || latestSubmission.current.isDraftLoading) return;
                    setEnhanceError(null);
                    setMentionState(prev => prev.active ? { ...prev, active: false } : prev);
                    updateConfig('prompt', idea);
                    textareaRef.current?.focus();
                  }} />}
                {/* Brainstorm Button - Icon only with badge, hidden in video mode */}
                {!isVideoMode && (<>
                <button
                    ref={brainstormButtonRef}
                    onClick={handleToggleBrainstormPanel}
                    title="Brainstorm Ideas"
                    className={`relative flex items-center justify-center w-[42px] h-[42px] rounded-xl border transition-all shrink-0 ${
                        isBrainstormPreparing
                          ? 'bg-amber-900/30 border-amber-500/50 text-amber-300' 
                          : isBrainstormPanelOpen
                            ? 'bg-amber-900/20 text-amber-400 border-amber-600/50 hover:border-amber-500'
                            : 'border-white/[0.07] bg-[#171e28] text-gray-400 hover:border-amber-500/35 hover:bg-amber-500/[0.06] hover:text-amber-300'
                    }`}
                >
                    {isBrainstormPreparing ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Lightbulb className="w-5 h-5" />
                    )}
                </button>

                {/* Brainstorm Panel */}
                {isBrainstormPanelOpen && createPortal(
                    <div 
                        ref={brainstormPanelRef}
                        style={{
                            position: 'fixed',
                            left: `${brainstormPanelPos.left}px`,
                            bottom: `${brainstormPanelPos.bottom}px`,
                            maxHeight: `calc(100dvh - ${brainstormPanelPos.bottom + 16}px)`,
                            zIndex: 9999
                        }}
                        className="w-[400px] max-w-[calc(100vw-32px)] bg-[#0d1117] border border-gray-700 rounded-xl shadow-2xl animate-in slide-in-from-bottom-2 fade-in duration-200 overflow-y-auto custom-scrollbar"
                    >
                        {/* Header */}
                        <div className="p-3 border-b border-gray-800 bg-gradient-to-r from-amber-900/20 to-transparent">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Lightbulb className="w-4 h-4 text-amber-400" />
                              <span className="text-sm font-semibold text-white">Brainstorm Ideas</span>
                            </div>
                            <button 
                              onClick={() => {
                                setIsBrainstormPanelOpen(false);
                              }}
                              aria-label="Close Brainstorm"
                              className="p-1 text-gray-500 hover:text-white rounded transition-colors"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          
                          {/* Category Selector */}
                          <div className="flex gap-1.5 mt-3 overflow-x-auto no-scrollbar pb-1">
                            {[
                              { id: 'simple' as BrainstormCategory, label: 'Simple', icon: Sparkles },
                              { id: 'youtube_thumbnail' as BrainstormCategory, label: 'YouTube', icon: Zap },
                            ].map(cat => (
                              <button
                                key={cat.id}
                                onClick={() => setBrainstormCategory(cat.id)}
                                aria-pressed={brainstormCategory === cat.id}
                                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold uppercase tracking-wide transition-all shrink-0 ${
                                  brainstormCategory === cat.id
                                    ? 'bg-amber-500 text-black'
                                    : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white'
                                }`}
                              >
                                <cat.icon className="w-3 h-3" />
                                {cat.label}
                              </button>
                            ))}
                          </div>

                          {/* Idea Count Selector */}
                          <div className="mt-3 flex items-center justify-between bg-gray-900/60 border border-gray-800 rounded-lg px-2 py-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Idea Count</span>
                            <div className="flex items-center bg-gray-900 border border-gray-700 rounded-lg overflow-hidden">
                              <button
                                onClick={() => setBrainstormIdeaCount(prev => Math.max(MIN_BRAINSTORM_IDEAS, prev - 1))}
                                className="w-7 h-7 flex items-center justify-center text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                                disabled={brainstormIdeaCount <= MIN_BRAINSTORM_IDEAS}
                                title={`Minimum ${MIN_BRAINSTORM_IDEAS}`}
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <div className="w-10 text-center text-xs font-bold text-white select-none">{brainstormIdeaCount}</div>
                              <button
                                onClick={() => setBrainstormIdeaCount(prev => Math.min(MAX_BRAINSTORM_IDEAS, prev + 1))}
                                className="w-7 h-7 flex items-center justify-center text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                                disabled={brainstormIdeaCount >= MAX_BRAINSTORM_IDEAS}
                                title={`Maximum ${MAX_BRAINSTORM_IDEAS}`}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="p-4 space-y-3">
                          {(config.youtubeSource || config.referenceImages.find(ref => ref.youtubeSource)?.youtubeSource) && (() => {
                            const source = config.youtubeSource || config.referenceImages.find(ref => ref.youtubeSource)!.youtubeSource!;
                            return <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs">
                              <p className="line-clamp-2 text-gray-200">{source.title}</p>
                              <p className="mt-1 text-[10px] text-gray-500">{config.youtubeSource ? 'Short brief from video analysis · original cover not added automatically' : source.analysisSource === 'video' ? 'Brief from video content + original cover' : 'Limited brief from title, description + cover'}</p>
                              {source.warning && <p className="mt-1 text-[10px] text-amber-300">{source.warning}</p>}
                              <p className="mt-1 text-[10px] text-gray-500">Your brief is ready in the prompt field and can be edited.</p>
                              <details className="mt-2 text-[10px] text-gray-400">
                                <summary className="cursor-pointer hover:text-gray-200">Source details</summary>
                                <a href={`https://www.youtube.com/watch?v=${source.videoId}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-red-300 hover:text-red-200">Watch on YouTube</a>
                                {source.brief && <p className="mt-2 whitespace-pre-wrap leading-relaxed">{source.brief}</p>}
                                {!!source.evidence?.length && <ul className="mt-2 space-y-2">
                                  {source.evidence.map((item, index) => <li key={index} className="flex gap-2 leading-relaxed">
                                    <span className="shrink-0 font-mono text-gray-500">{item.timestamp}</span><span>{item.fact}</span>
                                  </li>)}
                                </ul>}
                              </details>
                            </div>;
                          })()}
                          <BrainstormTextToggle noText={config.brainstormNoText} onChange={value => onChange(current => ({ ...current, brainstormNoText: value }))} />

                          <ImageReferenceSummary references={brainstormInputImages} />
                          <p className="text-xs text-gray-400">{brainstormSummary(brainstormIdeaCount, imagesPerIdea, brainstormImageCount)}</p>
                          <fieldset className="rounded-xl border border-white/10 p-3">
                            <legend className="px-1 text-xs font-medium text-gray-300">Üretim şekli</legend>
                            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-200">
                              <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="brainstorm-generation-mode" checked={brainstormGenerationMode === 'sample_first'}
                                onChange={() => setBrainstormGenerationMode('sample_first')} className="accent-lime-400" />Önce 1 görsel</label>
                              <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="brainstorm-generation-mode" checked={brainstormGenerationMode === 'all'}
                                onChange={() => setBrainstormGenerationMode('all')} className="accent-lime-400" />Hepsini üret</label>
                            </div>
                            {brainstormGenerationMode === 'sample_first' && <p className="mt-2 text-xs leading-relaxed text-gray-400">İlk görsel ücretsiz önizleme değildir; seçili sağlayıcının ücretine veya plan kotasına tabidir. Toplam adede dahildir.{brainstormImageCount > 1 ? ' Kalanlar için galeride ayrıca onay verirsin.' : ''}</p>}
                          </fieldset>
                          <button onClick={handleBrainstorm} aria-label="Generate brainstorm images"
                            disabled={!canBrainstormGenerate || !!brainstormSampleError || brainstormGenerationMode === 'sample_first' && (hasBrainstormSample || isBrainstormPreparing || !providerRoute.provider || !!providerRoute.error)}
                            title={routeInputError || brainstormSampleError || (!textAvailable ? 'Enable a text model in workspace settings to brainstorm.' : brainstormCommitCostPreview.description)}
                            className="w-full rounded-xl bg-gradient-to-r from-lime-400 to-emerald-400 px-3 py-3 text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:from-gray-800 disabled:to-gray-800 disabled:text-gray-500">
                            <span className="flex items-center justify-center gap-2"><Play className="h-4 w-4 shrink-0" />{brainstormGenerationMode === 'sample_first' ? brainstormImageCount > 1 ? 'İlk görseli üret' : '1 görsel üret' : `Brainstorm & generate ${brainstormImageCount}`}</span>
                            <span className="mt-1 block text-xs font-medium">{brainstormCommitCostPreview.label}</span>
                          </button>
                          {brainstormSampleError && <p role="status" className="text-xs text-amber-200">{brainstormSampleError}</p>}
                          <p className="text-xs text-gray-400">Close Brainstorm to generate your prompt directly.</p>
                          {brainstormCostPreview.note && <p className="text-center text-[10px] text-gray-400">{brainstormCostPreview.note}</p>}
                          <p className="text-[10px] leading-relaxed text-gray-500">{brainstormCostPreview.basis === 'output' ? 'Output estimate. Prompt, references and Brainstorm text are billed separately.' : 'Image estimate. Brainstorm text usage is billed separately.'}</p>
                          {hasBrainstormSample && <p role="status" className="text-xs text-amber-200">İlk görsel akışı galeride. Yeni bir deneme için mevcut denemeyi tamamla veya durdur.</p>}
                          {isBrainstormPreparing && <p role="status" className="text-xs text-amber-300">Preparing in the gallery. Generate again to start another batch.</p>}
                          {!hasBrainstormInput && <p className="text-xs text-gray-500">{brainstormCategory === 'simple' ? 'Describe your concept or add reference images.' : 'Add reference images first.'}</p>}
                          {brainstormError && <p role="alert" className="text-xs text-amber-300">{brainstormError}</p>}
                        </div>
                    </div>,
                    document.body
                )}

                </>)}

                <div className="mx-1 h-7 w-px shrink-0 bg-white/[0.06]" />

                {/* Image/Video Mode Toggle */}
                <div className="flex h-[42px] shrink-0 items-center overflow-hidden rounded-xl border border-white/[0.07] bg-[#171e28] p-1">
                  <button
                    onClick={() => updateConfig('mode', 'image')}
                    className={`px-2.5 h-full flex items-center gap-1 text-xs font-semibold transition-colors ${
                      !isVideoMode ? 'rounded-lg bg-violet-600 text-white shadow-sm' : 'rounded-lg text-gray-400 hover:bg-white/[0.05] hover:text-white'
                    }`}
                    title="Image Generation"
                    aria-label="Image generation"
                    aria-pressed={!isVideoMode}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => updateConfig('mode', 'video')}
                    className={`px-2.5 h-full flex items-center gap-1 text-xs font-semibold transition-colors ${
                      isVideoMode ? 'rounded-lg bg-violet-600 text-white shadow-sm' : 'rounded-lg text-gray-400 hover:bg-white/[0.05] hover:text-white'
                    }`}
                    title={`Video Generation (${formatVideoModel(selectedVideoModel)})`}
                    aria-label="Video generation"
                    aria-pressed={isVideoMode}
                  >
                    <Video className="w-3.5 h-3.5" />
                  </button>
                </div>

                {!modelOptions.length ? <span role="status" className="text-xs text-gray-400">{routeMessage}</span> : isVideoMode ? (
                  <>
                    <Dropdown label="Model" value={selectedVideoModel} options={videoModelOptions} onSelect={(val: VideoModelId) => updateVideoModel(val)} icon={Video} compact />
                    {isH3VideoConfig && <Dropdown label="H3 Max action" value={h3State.available ? h3State.mode : 'Choose action'} options={H3_MAX_MODE_OPTIONS} onSelect={updateH3Mode} icon={Film} compact />}
                    {(supportsSeedanceFrames || selectedVideoModel === OMNI_MODEL || selectedVideoModel === HAPPY_WAN_MODEL) && (
                      <Dropdown label="Action" value={selectedVideoIntent} options={videoOperationOptions} onSelect={(val: VideoPromptIntent) => updateVideoOperation(val)} icon={Film} compact />
                    )}
                    {supportsSeedanceFrames && selectedVideoOperation === 'generate' && config.referenceImages.length > 0 && (
                      <Dropdown label="Video input" value={hasSeedanceFrameRoles ? 'frames' : 'references'} options={[
                        { label: 'References', value: 'references' },
                        { label: 'First / last frames', value: 'frames', disabled: !canAssignSeedanceFrames },
                      ]} onSelect={updateSeedanceInput} icon={ImageIcon} compact />
                    )}
                    {isMuseVideo2 ? <MuseVideo2Settings config={config} onChange={onChange} /> : isMagi2 ? <Magi2Settings config={config} onChange={onChange} /> : isEvoH3 ? <EvoH3MaxSettings config={config} onChange={onChange} /> : isHappyWan ? <HappyWanSettings config={config} onChange={onChange} /> : <>
                    {(!isH3VideoConfig || videoAspectRatioOptions.length > 0) && <Dropdown label="Ratio" value={usesSourceFrameAspectRatio ? 'adaptive' : config.videoAspectRatio} options={videoAspectRatioOptions} onSelect={(val: VideoAspectRatio) => updateConfig('videoAspectRatio', val)} icon={Ratio} compact />}
                    <Dropdown label="Quality" value={config.videoQuality} options={videoQualityOptions} onSelect={(val: VideoQuality) => updateConfig('videoQuality', val)} icon={Scan} compact />
                    {isH3VideoConfig ? <>
                      <H3MaxDuration config={config} onChange={onChange} />
                      <H3MaxSettings config={config} onChange={onChange} />
                    </> : <Dropdown label="Duration" value={String(config.videoDuration)} options={videoDurationOptions} onSelect={(val: string) => updateConfig('videoDuration', Number(val) as VideoDuration)} icon={Clock} compact />}
                    {falMode && <>
                      <Dropdown label="Draft preview" value={falOptions.draft ? 'draft' : 'full'} options={[{ label: 'Full render', value: 'full' }, { label: 'Draft (480p)', value: 'draft' }]} onSelect={value => updateFalOptions({ draft: value === 'draft' })} compact />
                      <Dropdown label="Output format" value={falOptions.outputFormat || 'mp4'} options={[{ label: 'MP4', value: 'mp4' }, { label: 'MOV', value: 'mov' }]} onSelect={outputFormat => updateFalOptions({ outputFormat })} compact />
                    </>}
                    </>}
                  </>
                ) : (
                  <>
                    <Dropdown label="Model" value={config.imageModel} options={imageModelOptions} onSelect={updateImageModel} icon={ImageIcon} compact />
                    {isSeedream ? <>
                      <Dropdown label="Action" value={seedream.mode} options={seedreamActions} onSelect={(mode: SeedreamOptions['mode']) => updateSeedream({ mode })} icon={Sparkles} compact />
                      <SeedreamSettings options={seedream} onChange={updateSeedream} />
                    </> : isNanoBanana3 ? <>
                      <Dropdown label="Action" value={nb3.mode} options={nanoBanana3Actions} onSelect={(mode: NanoBanana3Mode) => updateNanoBanana3({ mode })} icon={nb3.mode === 'edit' ? Pencil : Sparkles} compact />
                      <NanoBanana3Settings options={nb3} referenceCount={config.referenceImages.length} onChange={updateNanoBanana3} />
                      <ImageCountControl count={config.count} onChange={value => updateConfig('count', value)} />
                    </> : <>
                    <Dropdown label="Action" value={imageOperation} options={IMAGE_OPERATION_OPTIONS} onSelect={updateImageOperation} icon={imageOperation === 'edit' ? Pencil : Sparkles} compact />
                    {isSunburst ? <OpenAIImageSettings config={config} onChange={onChange} onSizeAdjustment={setSizeAdjustment} /> : <>
                      <Dropdown label="Aspect Ratio" value={config.aspectRatio} options={aspectRatioOptions} onSelect={(val) => updateConfig('aspectRatio', val)} icon={Ratio} compact />
                      <Dropdown label="Resolution" value={config.resolution} options={resolutionOptions} onSelect={(val) => updateConfig('resolution', val)} icon={Scan} compact />
                    </>}
                    <ImageCountControl count={config.count} onChange={value => updateConfig('count', value)} />
                    </>}
                  </>
                )}
            </div>

            {/* Right: Actions */}
            <div className={PROMPT_ACTIONS_CLASS}>
                {preEnhancePrompt !== null && (
                  <button
                    onClick={handleRevertEnhancedPrompt}
                    aria-label="Revert to original prompt"
                    disabled={!h3PromptSupported}
                    className={`${PROMPT_REVERT_CLASS} disabled:cursor-not-allowed disabled:opacity-40`}
                    title="Restore the brief before Enhance or Brainstorm"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Revert</span>
                  </button>
                )}
                <button
                    onClick={handleEnhance}
                    disabled={!canEnhance}
                    aria-label="Enhance prompt"
                    className={promptEnhanceClass(isEnhancing, hasStaleEnhancedPrompt)}
                    title={isEnhancing
                      ? 'Enhancing...'
                      : hasStaleEnhancedPrompt
                        ? 'Revert the old enhanced prompt before enhancing for the new model, action, or references'
                      : isH3VideoConfig
                        ? h3PromptSupported ? 'Improve the prompt for this action' : 'This action uses its attached media without a text prompt'
                        : 'Enhance prompt'}
                >
                    {isEnhancing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                </button>

                 <button
                    onClick={handleGenerate}
                    disabled={!canGenerate}
                    title={isDraftLoading ? 'Loading saved references...'
                      : isBrainstormActive
                      ? 'Use Brainstorm & generate in the open panel, or close Brainstorm to generate your prompt directly.'
                      : uploadingReferenceVideos > 0
                      ? `Uploading ${uploadingReferenceVideos} reference video${uploadingReferenceVideos === 1 ? '' : 's'}...`
                      : hasStaleEnhancedPrompt
                      ? 'Revert and enhance again for the selected model, action, or references'
                      : modelInputError
                        ? modelInputError
                      : isMuseVideo2 ? 'One video at $0.08 per output second, plus $0.08 per processed source second for Video to Video or Continue Video (last 30s only).'
                        : !isVideoMode ? imageCostPreview.description : isFalSeedance ? 'Estimated from fal US Seedance 2.5 token rates using nominal resolution and total video seconds.' : isHappyWan ? happyWanTier === 'prime' ? 'Happy Wan Prime bills output seconds (480p $0.068/s, 720p $0.14/s, 1080p $0.28/s) plus input reference/source video seconds at 60% ($0.0408/s, $0.084/s, $0.168/s).' : 'Happy Wan bills output seconds plus input reference/source video seconds at the selected resolution (480p $0.05/s, 720p $0.10/s, 1080p $0.20/s).' : isH3VideoConfig ? 'Published estimate including reference processing; final billing depends on the generated output and supplied media.' : undefined}
                    className={promptGenerateClass(canGenerate)}
                >
                    {/* Progress Bar Background */}
                    {activeRequests > 0 && generationProgress && (
                      <div
                        className={`absolute inset-y-0 left-0 transition-all duration-300 ${busyProgressFillClass}`}
                        style={{ width: `${Math.round((generationProgress.completed / generationProgress.total) * 100)}%` }}
                      />
                    )}

                    <div className="relative z-10 flex flex-col items-center gap-0.5 leading-tight">
                      {isDraftLoading ? <span className={`flex items-center gap-1.5 text-xs ${busyLabelClass}`}><Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${busySpinnerClass}`} />Loading references...</span> : uploadingReferenceVideos > 0 ? (
                          <span className={`flex items-center gap-1.5 text-xs ${busyLabelClass}`}>
                            <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${busySpinnerClass}`} />
                            Uploading video...
                          </span>
                      ) : activeRequests > 0 ? (
                          <>
                            <span className={`flex items-center gap-1.5 whitespace-nowrap text-xs ${busyLabelClass}`}>
                              <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${busySpinnerClass}`} />
                              {generationProgress
                                ? `${generationProgress.completed}/${generationProgress.total}`
                                : `Generating (${activeRequests})`
                              }
                            </span>
                            {/* Cost of the NEXT queued generation if the user clicks again */}
                            {canGenerate && (
                              <span className="whitespace-nowrap text-[10px] font-medium text-black/70">
                                {isVideoMode ? videoPrice : `+${imageCostLabel}`}
                              </span>
                            )}
                          </>
                      ) : (
                          <>
                              <span className="flex items-center gap-1.5 whitespace-nowrap text-xs">
                                {hasStaleEnhancedPrompt ? 'Re-enhance required' : isVideoMode ? videoActionLabel : 'Generate image'}
                                {hasStaleEnhancedPrompt
                                  ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  : <Sparkles className="h-3.5 w-3.5 shrink-0 fill-black" />}
                              </span>
                              {!hasStaleEnhancedPrompt && (
                                <span className="whitespace-nowrap text-[10px] font-medium opacity-80">
                                  {isVideoMode ? videoPrice : imageCostLabel}
                                </span>
                              )}
                          </>
                      )}
                    </div>
                </button>
            </div>
        </div>

      </div>
    </div>
  );
};
