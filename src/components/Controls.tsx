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
import { getStableImageTag, mapUnquotedPrompt } from '../lib/references/referenceTokens';
import { personColor } from './PersonAssignment';
import { SavedLibraryDialog } from './SavedLibraryDialog';
import { SavedPeople } from './SavedPeople';
import { addSavedPersonToDraft, findPersonMentions, getPersonDefinitions, getPersonGroups, getPersonId, getPersonTag } from '../lib/references/personReferences';
import { getImageCostPreview, type ImageCostSample } from '../lib/images/imageCostPreview';
import { Dropdown } from './ControlDropdown';
import { useComposerDock, useGalleryAttachments } from './useComposerDock';
import { beforeActionSwitch, beforeModelSwitch, recordVideoSwitch, type VideoSwitches } from './videoSwitchSettings';
import { compactPrice, ImageCountControl, PriceTag, PROMPT_PANEL_CLASS, PROMPT_INPUT_CLASS, PROMPT_TEXTAREA_CLASS, PROMPT_TOOLBAR_CLASS, PROMPT_SETTINGS_CLASS, PROMPT_REVERT_CLASS, promptResizeClass, promptEnhanceClass, promptGenerateClass } from './PromptComposerUI';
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
import { Sparkles, Pencil, X, Wand2, Plus, Minus, Loader2, ImagePlus, ChevronDown, ChevronUp, Check, Ratio, Scan, LayoutTemplate, Trash2, RefreshCw, Eraser, Lightbulb, Users, Zap, Image as ImageIcon, Play, FolderOpen, GripVertical, Video, Clock, Music, Film, SkipForward, Rewind, FastForward, RotateCcw, AlertTriangle } from 'lucide-react';
import { GenerationConfig, ReferenceImage, ReferenceVideo, ReferenceAudio, Template, BrainstormCategory, SavedReferenceImage, IMAGE_MODEL_OPTIONS, VIDEO_MODEL_OPTIONS, VIDEO_ASPECT_RATIO_OPTIONS, DEFAULT_VIDEO_MODEL, VideoModelId, VideoOperation, VideoPromptIntent, VideoAspectRatio, VideoQuality, VideoDuration, estimateVideoCost, getVideoPromptIntent, getPromptEnhancementTarget, isEnhancedPromptStale } from '../types';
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
import { clearImageEditSelection, getImageOperation, hasImageEditSelection, IMAGE_EDIT_SOURCE_REQUIRED, IMAGE_OPERATION_OPTIONS, resolveImageOperation, setImageOperation } from '../lib/images/imageOperation';
import { isSeedanceModel, isSeedanceQuality, SEEDANCE_LIMITS, SEEDANCE_QUALITIES, SEEDANCE_DURATION_OPTIONS, seedanceDraftDuration, seedanceMode } from '../lib/video/seedance';
import { FAL_SEEDANCE_MODEL, FAL_SEEDANCE_QUALITIES, estimateFalSeedance25RangeUsd, estimateFalSeedance25Usd, falSeedanceLimits, isFalSeedanceMime, isFalSeedanceModel } from '../lib/video/falSeedance25';
import type { FalSeedanceOptions } from '../types';
import { sanitizeFalSeedanceOptions } from '../lib/gallery/recreateDraft';
interface ControlsProps {
  config: GenerationConfig;
  /** An open gallery item covers the box; its panels keep running. */
  hidden?: boolean;
  /** False folds the box to one line: its prompt, the price and Generate. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Each new number moves the focus to the box. */
  focusRequest?: number;
  imageCostHistory?: ImageCostSample[];
  onChange: React.Dispatch<React.SetStateAction<GenerationConfig>>;
  onClearDraft?: () => void;
  onGenerate: () => void;
  onBrainstormGenerate?: (request: BrainstormGenerationRequest) => void | string | Promise<void | string>;
  isBrainstormPreparing?: boolean;
  hasBrainstormSample?: boolean;
  onBrainstormContextChange?: () => void;
  isDraftLoading?: boolean;
  /** A gallery item chosen with "Use as reference" is still on its way into the draft. */
  isReferenceLoading?: boolean;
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

// The empty field already says this; it stays on the disabled Generate button.
const EMPTY_PROMPT_MESSAGE = 'Enter a prompt to generate an image.';

const ModelOrb = () => <span aria-hidden="true" className="pr-model-orb" />;

// Portals are outside the scroller. Track their actual anchors and the visible
// viewport (including the software keyboard), not the old bottom-bar offset.
function useComposerPopover(
  open: boolean,
  trigger: React.RefObject<HTMLElement | null>,
  panel: React.RefObject<HTMLDivElement | null>,
  close?: () => void,
  caret?: { top: number; left: number } | null,
) {
  useLayoutEffect(() => {
    const anchor = trigger.current;
    const menu = panel.current;
    if (!open || !anchor || !menu) return;
    const viewport = window.visualViewport;
    const position = () => {
      const gap = 8;
      const left = (viewport?.offsetLeft ?? 0) + gap;
      const viewportTop = viewport?.offsetTop ?? 0;
      const top = viewportTop + gap;
      const width = (viewport?.width ?? window.innerWidth) - 2 * gap;
      const height = viewportTop + (viewport?.height ?? window.innerHeight) - gap - top;
      const rect = anchor.getBoundingClientRect();
      // Folding the box on a small screen hides the trigger; its panel goes with it.
      if (close && !rect.width) { close(); return; }
      const x = rect.left + (caret ? caret.left : rect.width / 2);
      const y = rect.top + (caret ? caret.top - anchor.scrollTop : 0);
      const bottom = caret ? y + parseFloat(getComputedStyle(anchor).lineHeight) : rect.bottom;
      const above = y - top - gap;
      const below = top + height - bottom - gap;
      const belowAnchor = below >= above;
      const available = Math.max(above, below);
      // Long forms open beside their trigger at full height instead of being
      // squeezed above or below it. Without side room they overlap the trigger.
      const beside = !caret && (available < 180 || (menu.getAttribute('role') === 'dialog' && menu.scrollHeight > available));
      const maxHeight = Math.min(caret ? 256 : 680, height, beside ? height : available);
      menu.style.maxWidth = `${width}px`;
      menu.style.maxHeight = `${maxHeight}px`;
      const menuWidth = menu.offsetWidth;
      const menuHeight = menu.offsetHeight;
      const desiredTop = beside ? (rect.top + rect.bottom - menuHeight) / 2 : belowAnchor ? bottom + gap : y - menuHeight - gap;
      const desiredLeft = !beside ? x - menuWidth / 2
        : rect.left - gap - menuWidth >= left ? rect.left - gap - menuWidth
        : rect.right + gap + menuWidth <= left + width ? rect.right + gap
        : x - menuWidth / 2;
      menu.style.left = `${Math.max(left, Math.min(desiredLeft, left + width - menuWidth))}px`;
      menu.style.top = `${Math.max(top, Math.min(desiredTop, top + height - menuHeight))}px`;
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) position();
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    observer.observe(anchor);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', onScroll, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', onScroll, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open, trigger, panel, caret]);
}

const keepComposerMenuFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const panel = event.currentTarget;
  const controls = Array.from(panel.querySelectorAll(
    'button:enabled, input:enabled, textarea:enabled, select:enabled, a[href], summary, [tabindex="0"]'
  ) as NodeListOf<HTMLElement>).filter(element => element.tabIndex >= 0 && element.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && (event.target === first || event.target === panel)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && event.target === last) {
    event.preventDefault();
    first?.focus();
  }
};

const openTileOnKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
  // Ctrl/Cmd+Enter generates, also while a tile has the focus.
  if (event.key !== 'Enter' && event.key !== ' ' || event.altKey || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  if (!event.repeat) event.currentTarget.click();
};

// --- Reference Tile Action Popover ---
interface RefActionItem {
  id: string;
  icon: React.ElementType;
  label: string;
  active?: boolean;
  tone?: 'amber' | 'cyan' | 'middle' | 'red';
  disabled?: boolean;
  onClick: () => void;
}

interface RefActionPopoverProps {
  anchor: React.RefObject<HTMLElement | null>;
  items: RefActionItem[];
  compactActions?: boolean;
  onClose: () => void;
}

const RefActionPopover: React.FC<RefActionPopoverProps> = ({ anchor, items, compactActions, onClose }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useComposerPopover(true, anchor, panelRef, onClose);
  useLayoutEffect(() => {
    panelRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    const tile = anchor.current;
    return () => tile?.focus({ preventScroll: true });
  }, [anchor]);

  return createPortal(
    <div
      ref={panelRef}
      className={`pr-popover pr-composer-popover w-[260px] p-2 ${compactActions ? 'space-y-1' : 'grid grid-cols-2 gap-2'}`}
      role="menu"
      aria-label="Reference actions"
      onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault();
          onClose();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const buttons = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)') as NodeListOf<HTMLButtonElement>);
        const current = buttons.findIndex(button => button === document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
    >
      {items.map(item => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role={item.active == null ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.active}
            tabIndex={-1}
            onClick={item.onClick}
            disabled={item.disabled}
            title={item.label}
            className={`pr-choice flex w-full min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              compactActions ? 'min-h-10 text-left' : `min-h-16 flex-col justify-center ${items.length === 1 ? 'col-span-2' : ''}`
            } ${item.tone === 'red' ? 'text-red-300 hover:bg-red-500/15' : 'text-gray-200 hover:bg-royal-400/15'}`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${item.tone === 'amber' ? 'text-amber-300' : item.tone === 'cyan' ? 'text-cyan-300' : item.tone === 'middle' ? 'text-lime-300' : ''}`} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
            {item.active && <Check className="ml-auto h-4 w-4 shrink-0 text-royal-200" />}
          </button>
        );
      })}
    </div>,
    document.body
  );
};

export const Controls: React.FC<ControlsProps> = ({
  config,
  hidden = false,
  expanded = true,
  onExpandedChange,
  focusRequest = 0,
  imageCostHistory = [],
  onChange,
  onClearDraft,
  onGenerate,
  onBrainstormGenerate,
  isBrainstormPreparing = false,
  hasBrainstormSample = false,
  onBrainstormContextChange,
  isDraftLoading = false,
  isReferenceLoading = false,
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
  const [referenceReads, setReferenceReads] = useState(0);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  useEffect(() => { setAttachmentError(null); }, [config.mode, config.imageModel, config.videoModel, config.videoOperation, config.h3MaxMode, config.museVideo2Mode]);
  const [sizeAdjustment, setSizeAdjustment] = useState<{ size: string; text: string } | null>(null);
  useEffect(() => {
    // A no-op reset on every keystroke would queue updates faster than React clears them.
    if (generationError) setGenerationError(null);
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
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  useComposerDock(generationBarRef, { hidden, expanded, focusRequest, onExpandedChange });
  // A YouTube brief finished behind an open gallery item opens Brainstorm once it closes.
  const brainstormOnReturnRef = useRef(false);
  const lastPromptLoadRef = useRef(0);
  // Undo state for reference removal and clearing the composer.
  const [undoStack, setUndoStack] = useState<{ images: ReferenceImage[]; positions?: number[]; prompt?: string; imagePromptCategory?: GenerationConfig['imagePromptCategory']; promptPreparation?: GenerationConfig['promptPreparation']; youtubeSource?: GenerationConfig['youtubeSource']; personGroups?: GenerationConfig['personGroups']; h3MaxOptions?: GenerationConfig['h3MaxOptions']; clearedConfig?: GenerationConfig }[]>([]);
  // The settings a model or action switch replaced, so the next switch can bring them back.
  const videoSwitchesRef = useRef<VideoSwitches>({});
  const countBeforeSeedreamRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (lastPromptLoadRef.current === promptLoadVersion) return;
    lastPromptLoadRef.current = promptLoadVersion;
    brainstormOnReturnRef.current = false;
    // All of this belongs to the replaced draft.
    videoSwitchesRef.current = {};
    countBeforeSeedreamRef.current = null;
    setUndoStack([]);
    const field = textareaRef.current;
    if (!field) return;
    field.setSelectionRange(0, 0);
    field.scrollTop = 0;
  }, [promptLoadVersion]);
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
    setReferenceReads(0);
  }, [promptLoadVersion]);
  useUnloadWarning(uploadingReferenceVideos > 0);

  // Mention Dropdown State
  const [mentionState, setMentionState] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
    position: { top: number; left: number } | null;
  }>({ active: false, query: '', startIndex: -1, position: null });
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionMenuRef = useRef<HTMLDivElement>(null);
  
  // Resizable Prompt State
  const MIN_PROMPT_HEIGHT = 56;
  const MAX_PROMPT_HEIGHT = 600;
  // Until it is dragged, the field follows its text (composer.css).
  const [promptHeight, setPromptHeight] = useState<number | null>(null);
  const [isResizingPrompt, setIsResizingPrompt] = useState(false);

  // Template Manager State
  const [isTemplateMenuOpen, setIsTemplateMenuOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [isNamingTemplate, setIsNamingTemplate] = useState(false);
  const templateButtonRef = useRef<HTMLButtonElement>(null);
  const templateMenuRef = useRef<HTMLDivElement>(null);

  // Brainstorm config only; accepted batches belong to the gallery workflow.
  const [brainstormCategory, setBrainstormCategory] = useState<BrainstormCategory>('youtube_thumbnail');
  const [brainstormError, setBrainstormError] = useState<string | null>(null);
  const brainstormSubmitRef = useRef(false);
  const [isBrainstormPanelOpen, setIsBrainstormPanelOpen] = useState(false);
  const [brainstormIdeaCount, setBrainstormIdeaCount] = useState(5);
  const [brainstormGenerationMode, setBrainstormGenerationMode] = useState<BrainstormGenerationMode>('sample_first');
  const brainstormButtonRef = useRef<HTMLButtonElement>(null);
  const brainstormPanelRef = useRef<HTMLDivElement>(null);
  const MIN_BRAINSTORM_IDEAS = 1;
  const MAX_BRAINSTORM_IDEAS = 20;

  // Reference Gallery State
  const [refGallery, installRefGallery] = useState<SavedReferenceImage[]>([]);
  // A library read that started before a local save, rename or removal is out of date.
  const libraryChanges = useRef(0);
  const setRefGallery = (update: (images: SavedReferenceImage[]) => SavedReferenceImage[]) => {
    libraryChanges.current += 1;
    installRefGallery(update);
  };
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
  const refGalleryRef = useRef<HTMLButtonElement>(null);

  // Reference tile action popover state
  type RefPopoverKind = 'image' | 'video' | 'audio';
  const [activeRefPopover, setActiveRefPopover] = useState<{ kind: RefPopoverKind; id: string } | null>(null);
  const refTileRef = useRef<HTMLElement | null>(null);
  // Photo sizes for "Edit whole image". Kept out of the draft: a late thumbnail must not count as an edit
  // and stop a paid Brainstorm or Enhance.
  const imageSizes = useRef(new Map<string, { width: number; height: number }>());
  const [editAreaSourceId, setEditAreaSourceId] = useState<string | null>(null);
  const openRefPopover = (kind: RefPopoverKind, id: string, e: React.MouseEvent<HTMLElement>) => {
    refTileRef.current = e.currentTarget;
    setActiveRefPopover({ kind, id });
  };
  const closeRefPopover = () => setActiveRefPopover(null);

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
    const read = async () => {
      const changes = libraryChanges.current;
      const images = await getReferenceGallery();
      return changes === libraryChanges.current ? images : getReferenceGallery();
    };
    // A reopen during a multi-file import must not install a partial, older list.
    const refresh = libraryImport.current ? libraryImport.current.catch(() => {}).then(read) : read();
    libraryRefresh.current = refresh;
    const loadRefGallery = async () => {
      try {
        const images = await refresh;
        if (!cancelled) { installRefGallery(images); setRefGalleryError(null); }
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

  useComposerPopover(isTemplateMenuOpen, templateButtonRef, templateMenuRef, () => setIsTemplateMenuOpen(false));
  useComposerPopover(isBrainstormPanelOpen, brainstormButtonRef, brainstormPanelRef, () => setIsBrainstormPanelOpen(false));
  // The folded box has no Brainstorm button for the panel to stand beside.
  const openBrainstormPanel = () => {
    onExpandedChange?.(true);
    setIsBrainstormPanelOpen(true);
  };
  useLayoutEffect(() => {
    if (!hidden) {
      if (brainstormOnReturnRef.current) openBrainstormPanel();
      brainstormOnReturnRef.current = false;
      return;
    }
    setIsTemplateMenuOpen(false);
    setIsBrainstormPanelOpen(false);
    setIsRefGalleryOpen(false);
    setActiveRefPopover(null);
    setEditAreaSourceId(null);
    setMentionState(previous => previous.active ? { ...previous, active: false } : previous);
    setIsDragging(false);
    setIsDraggingSavedRef(false);
    setIsDraggingToGallery(false);
    setDraggedGalleryItem(null);
    setDraggedRefId(null);
    promptResizeRef.current = null;
    setIsResizingPrompt(false);
  }, [hidden]);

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
      setReferenceReads(0);
    }
    attachLimitsRef.current = attachLimits;
  });
  const readingReferences = isReferenceLoading || referenceReads > 0;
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

  const switchVideoModel = (own: GenerationConfig, next: GenerationConfig) => {
    videoSwitchesRef.current = { model: recordVideoSwitch(own, next) };
    onChange(next);
  };
  const switchVideoAction = (own: GenerationConfig, next: GenerationConfig) => {
    videoSwitchesRef.current = { ...videoSwitchesRef.current, action: recordVideoSwitch(own, next) };
    onChange(next);
  };

  const updateVideoModel = (videoModel: VideoModelId) => {
    if (!enabled(videoModel)) return;
    let videoProvider;
    try { videoProvider = resolveProvider(videoModel, settings.preferences[videoModel], providerRoute.available); } catch { /* Keep enabled models selectable even before their key is added. */ }
    const current = latestConfigRef.current;
    // Choosing the model already in use keeps its settings; only a new provider rebuilds them.
    if (videoModel === current.videoModel && (!videoProvider || videoProvider === current.videoProvider)) return;
    const config = { ...beforeModelSwitch(current, videoSwitchesRef.current), videoProvider, museVideo2Mode: undefined };
    if (videoProvider === 'openrouter' && isSeedanceModel(videoModel)) {
      switchVideoModel(config, { ...config, videoModel, videoOperation: 'generate', happyWanOptions: undefined, audioEnabled: true, videoAspectRatio: config.videoAspectRatio === 'adaptive' ? '16:9' : config.videoAspectRatio,
        videoQuality: config.videoQuality === '480p' ? config.videoQuality : '720p',
        videoDuration: Math.max(4, Math.min(Math.round(config.videoDuration || 5), 30)) as VideoDuration });
      return;
    }
    if (videoModel === MAGI2_MODEL) {
      switchVideoModel(config, selectMagi2(config));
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
      switchVideoModel(config, next);
      return;
    }
    if (videoModel === MUSE_VIDEO_2_MODEL) {
      if (current.videoModel !== videoModel) switchVideoModel(config, selectMuseVideo2(config));
      else onChange({ ...current, videoProvider });
      return;
    }
    if (videoModel === EVO_H3_MODEL && videoProvider === 'evolink') {
      switchVideoModel(config, selectEvoH3Max(config));
      return;
    }
    if (videoModel === OMNI_MODEL) {
      // Omni keeps Edit/Extend/Upscale and maps Seedance Ref Edit to Edit;
      // Continue has no Omni equivalent and becomes Generate.
      const operation = config.videoOperation === 'reference_edit' ? 'edit' : config.videoOperation || 'generate';
      const videoOperation: VideoOperation = OMNI_OPERATIONS.some(option => option.value === operation) ? operation : 'generate';
      const qualities = videoOperation === 'upscale' ? OMNI_UPSCALE_QUALITIES : OMNI_QUALITIES;
      switchVideoModel(config, {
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
      switchVideoModel(config, { ...config, videoModel, videoOperation, referenceVideos: videos, h3MaxMode: undefined, h3MaxOptions: undefined, happyWanOptions: undefined,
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
      // Neither H3 Max nor Seedance has a sound switch, so a silent choice from another model must not stay on unseen.
      audioEnabled: true,
      videoPromptExpansionMode: isH3 ? config.h3MaxOptions?.promptExpansionMode || 'balanced' : config.videoPromptExpansionMode,
    };
    switchVideoModel(config, isH3 ? normalizeH3MaxDraft(nextConfig) : nextConfig);
  };

  const updateH3Mode = (h3MaxMode: H3MaxSelection) => {
    if (!H3_MAX_MODE_OPTIONS.some(option => option.value === h3MaxMode)) return;
    setGenerationError(null);
    // Preserve media and the written brief. Unsupported references remain
    // visible with an actionable validation message instead of being deleted.
    onChange(current => normalizeH3MaxDraft({ ...current, h3MaxMode, videoOperation: 'generate' }));
  };

  const updateVideoOperation = (intent: VideoPromptIntent, clipId = (currentReferenceVideos.find(video => video.isContinuation) ?? currentReferenceVideos[0])?.id) => {
    const config = beforeActionSwitch(latestConfigRef.current, videoSwitchesRef.current);
    const videoOperation: VideoOperation = intent === 'continue' ? 'generate' : intent;
    const continuationId = intent === 'continue' ? clipId : undefined;
    if (config.videoModel === OMNI_MODEL) {
      const qualities = videoOperation === 'upscale' ? OMNI_UPSCALE_QUALITIES : OMNI_QUALITIES;
      setGenerationError(null);
      switchVideoAction(config, {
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
      switchVideoAction(config, {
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
    switchVideoAction(config, {
      ...config,
      videoOperation,
      ...(isFalSeedance && videoOperation !== 'generate' && config.referenceImages.some(image => image.isFirstFrame || image.isLastFrame)
        ? { referenceImages: config.referenceImages.map(image => ({ ...image, isFirstFrame: false, isLastFrame: false })) } : {}),
      referenceVideos: currentReferenceVideos.map(video => ({ ...video, isContinuation: video.id === continuationId })),
      videoAspectRatio: videoOperation === 'edit' || videoOperation === 'extend' ? 'adaptive' : config.videoAspectRatio,
      videoDuration: seedanceDraftDuration('seedance-2.5', videoOperation, config.videoDuration),
    });
  };

  // Media still on its way into the draft holds Generate; Clear or another draft stops waiting for it.
  const readAttachments = async (read: () => Promise<void>) => {
    const epoch = galleryDropEpochRef.current;
    const updateReads = (delta: number) => setReferenceReads(count => epoch === galleryDropEpochRef.current ? count + delta : count);
    updateReads(1);
    try { await read(); }
    catch (error) {
      if (epoch === galleryDropEpochRef.current) addAttachmentError(error instanceof Error ? error.message : 'Could not read the selected attachment.');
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
              // A photo with transparency comes back as WebP, not JPEG.
              mimeType = /^data:([^;,]+)/.exec(data)?.[1] ?? 'image/jpeg';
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
        setEnhanceError('The prompt or settings changed during Enhance. Enhance again for the current choices.');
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
      setEnhanceError(e instanceof Error ? e.message : 'Prompt Enhance failed. Try again.');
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
    setReferenceReads(0);
    if (attachLimitsRef.current.museVideo2Mode) {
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

  const closeComposerMenu = () => {
    if (isTemplateMenuOpen) {
      setIsTemplateMenuOpen(false);
      templateButtonRef.current?.focus();
    } else if (isBrainstormPanelOpen) {
      setIsBrainstormPanelOpen(false);
      brainstormButtonRef.current?.focus();
    } else closeRefPopover();
  };

  useEffect(() => {
    if (isTemplateMenuOpen) templateMenuRef.current?.focus();
    if (isBrainstormPanelOpen) brainstormPanelRef.current?.focus({ preventScroll: true });
  }, [isTemplateMenuOpen, isBrainstormPanelOpen]);

  useEffect(() => {
    if (!isTemplateMenuOpen && !isBrainstormPanelOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector?.('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault?.();
      closeComposerMenu();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isTemplateMenuOpen, isBrainstormPanelOpen]);

  // --- Brainstorm Handlers ---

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
    const { imageModel: previous, count: shownCount } = latestConfigRef.current;
    if (!enabled(imageModel) || imageModel === previous) return;
    // Seedream always sets one request; the count chosen before it comes back with the next model.
    const count = previous === SEEDREAM_MODEL ? countBeforeSeedreamRef.current ?? shownCount : shownCount;
    countBeforeSeedreamRef.current = imageModel === SEEDREAM_MODEL ? shownCount : null;
    if (imageModel === NANO_BANANA_3_MODEL) {
      onChange(current => {
        const stored = current.nanoBanana3Options;
        const editing = getImageOperation(current) === 'edit';
        // A drawn area or chosen source is the edit in progress; an earlier visit's mode must not drop it.
        const hasSelection = editing && current.referenceImages.some(hasImageEditSelection);
        const nextOptions = normalizeNanoBanana3Options({
          ...stored,
          aspectRatio: hasSelection ? 'auto' : stored?.aspectRatio ?? current.aspectRatio,
          resolution: stored?.resolution ?? current.resolution,
          mode: hasSelection || editing && (stored?.mode ?? 'generate') === 'generate' ? 'edit' : stored?.mode ?? 'generate',
        }, current);
        return resolveImageOperation({ ...current, count, imageModel, nanoBanana3Options: nextOptions });
      });
      return;
    }
    if (imageModel !== SEEDREAM_MODEL) { onChange({ ...config, count, imageModel }); return; }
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
  const isBrainstormActive = config.mode === 'image' && isBrainstormPanelOpen && !hidden;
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
      setBrainstormError('Choose an available image provider first.');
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
      if (staged && !isCurrent()) throw new Error('The draft or settings changed. Start again with the current choices.');
      resolveImageDraft(config, true);
      const batchId = await onBrainstormGenerate({ settings: config, category: brainstormCategory, ideaCount: brainstormIdeaCount,
        textModel: preferences.model, reasoningEffort: preferences.reasoningEffort, thinkingLevel: preferences.thinkingLevel,
        generationMode: brainstormGenerationMode, imageProvider: staged ? providerRoute.provider : undefined, isCurrent });
      starting = false;
      // An open panel holds Generate and covers the gallery the batch appears in.
      if (typeof batchId === 'string') setIsBrainstormPanelOpen(false);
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
    if (hiddenRef.current) brainstormOnReturnRef.current = true;
    else if (brainstormButtonRef.current) openBrainstormPanel();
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

  const handleLibraryFileDrop = async (event: React.DragEvent | File[]) => {
    if (!Array.isArray(event) && !claimSavedFileDrag(event)) return;
    const files = Array.isArray(event) ? event : Array.from(event.dataTransfer.files);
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
        const data = await readFileAsBase64(blob);
        if (refGallery.some(img => img.data === data)) return; // Already saved

        const saved = await saveReferenceImage({
          id: `saved-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          data,
          mimeType: blob.type || 'image/png',
          createdAt: Date.now()
        });
        setRefGallery(prev => [saved, ...prev]);
      } catch (error) { setGenerationError(error instanceof Error ? error.message : 'Could not save the gallery image. Try again.'); }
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

  const handlePaste = async (e: React.ClipboardEvent) => {
    if (e.target instanceof Node && !e.currentTarget.contains(e.target)) return;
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
        } catch {
            addAttachmentError('Could not add this saved reference.');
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
        const epoch = galleryDropEpochRef.current;
        try {
            const media = JSON.parse(rawData);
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
                      { id: Math.random().toString(36).substr(2, 9), url: media.url, mimeType: media.falSeedanceOptions?.outputFormat === 'mov' ? 'video/quicktime' : 'video/mp4', duration }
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
            await readAttachments(async () => {
              const url = await refreshMediaAccessUrl(media.url, false).catch(() => media.url);
              if (epoch !== galleryDropEpochRef.current) return;
              const response = await fetch(url);
              if (epoch !== galleryDropEpochRef.current) return;
              if (!response.ok) throw new Error(`Gallery image download failed (${response.status})`);
              const blob = await response.blob();
              if (epoch !== galleryDropEpochRef.current) return;
              if (!blob.size || /^(?:text\/|application\/json)/i.test(blob.type)) throw new Error('Gallery image download did not return an image.');
              await processImageFiles([blob]);
            });
        } catch (error) {
            if (epoch === galleryDropEpochRef.current) addAttachmentError(error instanceof Error ? error.message : 'Could not add this gallery item.');
        }
    }
  };

  // --- Prompt Resize Handlers ---
  const clampPromptHeight = (height: number): number => {
    const viewportLimit = typeof window === 'undefined'
      ? MAX_PROMPT_HEIGHT
      : Math.max(MIN_PROMPT_HEIGHT, window.innerHeight - 380);
    return Math.max(MIN_PROMPT_HEIGHT, Math.min(MAX_PROMPT_HEIGHT, viewportLimit, height));
  };
  const resizePrompt = (delta: number) => {
    const shown = textareaRef.current?.offsetHeight ?? MIN_PROMPT_HEIGHT;
    setPromptHeight(current => clampPromptHeight((current ?? shown) + delta));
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
    resizePrompt(delta);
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
    resizePrompt(e.key === 'ArrowUp' ? 24 : -24);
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
        onExpandedChange?.(true);
        return;
      }
    }
    onGenerate();
  };

  // --- Keyboard Shortcuts ---
  useEffect(() => {
    if (hidden || isTemplateMenuOpen || isRefGalleryOpen || activeRefPopover) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229) return;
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
        if (!brainstormButtonRef.current) return;
        setBrainstormCategory('simple');
        openBrainstormPanel();
        return;
      }

      // Ctrl/Cmd + Shift + Y → Brainstorm YouTube
      if (isMod && e.shiftKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        if (!brainstormButtonRef.current) return;
        setBrainstormCategory('youtube_thumbnail');
        openBrainstormPanel();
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

    const onComposerKeyDown = (event: KeyboardEvent) => {
      const composer = generationBarRef.current;
      if (!composer) return;
      const target = event.target;
      if (target instanceof Node && target !== document && target !== document.body
        && !composer.contains(target) && !brainstormPanelRef.current?.contains(target)) return;
      if (document.querySelector('[role="menu"], [role="dialog"]:not([data-brainstorm-panel])')) return;
      handleKeyDown(event);
    };
    document.addEventListener('keydown', onComposerKeyDown);
    return () => document.removeEventListener('keydown', onComposerKeyDown);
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
    
    const coordinates = { top: span.offsetTop, left: span.offsetLeft };

    document.body.removeChild(div);
    return coordinates;
  };

  // Video prompts number their own media, so only the internal tags Image mode left behind get a readable name.
  const nameStableTags = (prompt: string, stored = false) => mapUnquotedPrompt(prompt, text => config.referenceImages.reduce((result, ref, index) => {
    const tag = getStableImageTag(ref.id), name = `@[${ref.isVideoContext ? 'Cover' : 'Reference'} ${index + 1}]`;
    return stored ? result.replaceAll(name, tag) : result.replaceAll(tag, name);
  }, text));
  const displayPrompt = (prompt: string) => config.mode === 'image' ? displayReferencePrompt(prompt, config.referenceImages, config.personGroups) : nameStableTags(prompt);
  const storePrompt = (prompt: string) => config.mode === 'image' ? storeReferencePrompt(prompt, config.referenceImages, config.personGroups) : nameStableTags(prompt, true);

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
      if (document.querySelector('#pr-mentions, [role="menu"], [role="dialog"]:not([data-brainstorm-panel])')) {
        e.preventDefault();
        return;
      }
      if (canGenerate) {
        e.preventDefault();
        handleGenerate();
      }
      return;
    }
    if (!h3PromptSupported) return;
    if (mentionOptions) {
        if (e.key === 'Escape') {
            e.preventDefault();
            setMentionState(prev => ({ ...prev, active: false }));
            return;
        }
        const { groupItems, filteredRefs, filteredVideos, filteredAudios } = mentionOptions;
        const totalItems = mentionCount;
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
        }
    }
  };

  // --- Render Helpers ---

  // Settings are read again on every window focus. A running or failed read says nothing new about the
  // route, so it must not stop a sample that waits for approval; another choice or provider still does.
  const brainstormRoute = useRef([providerRoute.choice, providerRoute.provider]);
  if (!settings.loading && !settings.error && Object.keys(providerRoute.available).length) brainstormRoute.current = [providerRoute.choice, providerRoute.provider];
  const brainstormContextKey = JSON.stringify([brainstormCategory, brainstormIdeaCount, brainstormGenerationMode, ...brainstormRoute.current]);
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
  const canBrainstormGenerate = config.mode === 'image' && modelAvailable && textAvailable && !isDraftLoading && !readingReferences && Boolean(onBrainstormGenerate && !referenceError && !seedreamError && !nanoBanana3Error && !sunburstError && !imageEditError && hasBrainstormInput);
  const canGenerate = !routeInputError && !isDraftLoading && !uploadingReferenceVideos && !readingReferences && !hasStaleEnhancedPrompt && (isVideoMode
    ? !videoInputError
    : !isBrainstormActive && !referenceError && !seedreamError && !nanoBanana3Error && !sunburstError && !imageEditError && (config.prompt.trim().length > 0 || nb3PromptOptional || (!isSunburst && !isNanoBanana3 && config.referenceImages.length > 0)));

  const isKeyframeMode = isVideoMode && (
    isMuseVideo2 ? !museImageReferences
    : isH3VideoConfig ? h3UsesImageFrames && config.referenceImages.length > 0
    : config.referenceImages.some(img => img.isFirstFrame || img.isLastFrame)
  );
  const showMentions = !hidden && h3PromptSupported && mentionState.active && !isKeyframeMode
    && (config.referenceImages.length > 0 || isVideoMode && (currentReferenceVideos.length > 0 || currentReferenceAudios.length > 0));
  const mentionOptions = showMentions ? getMentionOptions() : null;
  const mentionCount = mentionOptions ? mentionOptions.groupItems.length + mentionOptions.filteredRefs.length
    + mentionOptions.filteredVideos.length + mentionOptions.filteredAudios.length : 0;
  const selectedMention = mentionCount ? mentionIndex % mentionCount : 0;
  useComposerPopover(showMentions, textareaRef, mentionMenuRef, undefined, mentionState.position);
  useLayoutEffect(() => {
    if (!showMentions) return;
    mentionMenuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [showMentions, selectedMention, mentionState.query]);

  useGalleryAttachments(!hidden, {
    onDragOver: event => handleDragOver(event as unknown as React.DragEvent),
    onDragEnd: () => setIsDragging(false),
    onDrop: event => { void handleDrop(event as unknown as React.DragEvent); },
    onPaste: event => { void handlePaste(event as unknown as React.ClipboardEvent); },
  });

  const modelInputError = routeInputError || referenceError || videoInputError || imageEditError || sunburstError || seedreamError || nanoBanana3Error || (!isVideoMode && !isBrainstormActive && !nb3PromptOptional && !config.prompt.trim() && (isSunburst || isNanoBanana3 || !config.referenceImages.length) ? EMPTY_PROMPT_MESSAGE : null);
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
  const nb3Bounds = isNanoBanana3 ? getNanoBanana3OutputCountBounds(nb3) : undefined;
  const imageCostConfig = { ...config, imageProvider: providerRoute.provider };
  const imageRequestCount = isSeedream ? 1 : config.count;
  const imageCostPreview = getImageCostPreview(imageCostConfig, imageRequestCount, imageCostHistory);
  const imagesPerIdea = isSeedream ? isLayerize ? seedream.maxImages : seedream.numImages : isNanoBanana3 ? config.count * (nb3Bounds?.max ?? 1) : config.count;
  const brainstormImageCount = brainstormIdeaCount * imagesPerIdea;
  const brainstormCostPreview = isBrainstormActive && brainstormIdeaCount > 1
    ? getImageCostPreview(imageCostConfig, brainstormIdeaCount * imageRequestCount, imageCostHistory)
    : imageCostPreview;
  const brainstormCommitCostPreview = brainstormGenerationMode === 'sample_first'
    ? isBrainstormActive && imageRequestCount !== 1 ? getImageCostPreview(imageCostConfig, 1, imageCostHistory) : imageCostPreview
    : brainstormCostPreview;
  const brainstormSampleError = brainstormGenerationMode === 'sample_first' ? getBrainstormSampleError(config) : null;
  const busyLabelClass = canGenerate ? 'text-white' : 'text-gray-200';
  const busySpinnerClass = canGenerate ? 'text-white/80' : 'text-royal-300';
  const busyProgressFillClass = canGenerate ? 'bg-white/15' : 'bg-royal-500/20';
  const hasContentToClear = config.prompt.trim() !== ''
    || readingReferences || isMuseVideo2 && uploadingReferenceVideos > 0
    || config.referenceImages.length > 0
    || (config.referenceVideos?.length || 0) > 0
    || (config.referenceAudios?.length || 0) > 0;
  const personGroups = getPersonGroups(config.referenceImages, config.personGroups);
  const brainstormInputImages = isOpenAIImageModel(config.imageModel) ? getSunburstReferences(config.referenceImages) : config.referenceImages;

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
  const videoPrice = videoCostLabel ? `~${videoCostLabel}${isMuseVideo2 ? ' · 1 video' : ''}`
    : isHappyWan || isMuseVideo2 ? 'Price unavailable.' : 'Provider usage-based. The actual cost is shown when the provider returns it.';
  const videoActionLabel = isMuseVideo2 ? museVideo2Mode === 'continue_video' ? 'Continue' : 'Generate' : isH3VideoConfig
    ? h3State.mode === 'lip_sync' ? 'Lip Sync' : h3State.mode === 'recast' ? 'Recast' : h3State.mode === 'relight' ? 'Relight' : h3State.mode === 'extend_video' ? 'Extend' : h3State.mode === 'insert_video' ? 'Insert' : 'Generate'
    : selectedVideoOperation === 'edit'
    ? 'Edit'
    : selectedVideoOperation === 'extend'
        ? 'Extend'
        : selectedVideoOperation === 'upscale' ? 'Upscale' : getVideoPromptIntent(config) === 'continue' ? 'Continue' : 'Generate';

  const costBasis = isMuseVideo2 ? 'One video at $0.08 per output second, plus $0.08 per processed source second for Video to Video or Continue Video (last 30s only).'
    : !isVideoMode ? imageCostPreview.description
    : isFalSeedance ? 'Estimated from fal US Seedance 2.5 token rates using nominal resolution and total video seconds.'
    : isHappyWan ? happyWanTier === 'prime' ? 'Happy Wan Prime bills output seconds (480p $0.068/s, 720p $0.14/s, 1080p $0.28/s) plus input reference/source video seconds at 60% ($0.0408/s, $0.084/s, $0.168/s).' : 'Happy Wan bills output seconds plus input reference/source video seconds at the selected resolution (480p $0.05/s, 720p $0.10/s, 1080p $0.20/s).'
    : isH3VideoConfig ? 'Published estimate including reference processing; final billing depends on the generated output and supplied media.' : undefined;
  const price = !isVideoMode ? compactPrice(imageCostPreview.min, imageCostPreview.max)
    : videoUsd != null ? compactPrice(videoUsd) : compactPrice(falSeedanceRange?.min, falSeedanceRange?.max);
  const priceDetail = [
    activeRequests > 0 && 'For the next generation, on top of those already running.',
    ...(isVideoMode ? [videoPrice] : [imageCostPreview.label, imageCostPreview.note]),
    costBasis,
  ].filter((line): line is string => !!line);
  const showPrice = !hasStaleEnhancedPrompt && (!activeRequests || canGenerate);
  const menuOpen = isTemplateMenuOpen || isBrainstormActive || !!activeRefPopover;
  const attachmentCount = config.referenceImages.length + (config.referenceVideos?.length || 0) + (config.referenceAudios?.length || 0);
  const openFolded = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as Element;
    // Portals bubble here too, and the buttons of the folded box keep their own action.
    if (!event.currentTarget.contains(target) || target.closest('button')) return;
    onExpandedChange?.(true);
    // On touch screens this would open the keyboard over the box.
    if (!window.matchMedia?.('(pointer: coarse)')?.matches) textareaRef.current?.focus({ preventScroll: true });
  };
  const references = (
    <>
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
            // Nano Banana 3 reads its own ratio; Auto keeps the source canvas.
            ...(isNanoBanana3 ? { nanoBanana3Options: { ...nb3, mode: 'edit', outputFormat: 'png', aspectRatio: 'auto' } } : {}),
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
      <section aria-label="References" className="min-w-0 flex-1">
        <div className="pr-refs">
                {displayedImages.map((img, index) => (
                    <div
                        key={img.id}
                        draggable
                        onDragStart={(e) => { handleDragStart(e, img, index); closeRefPopover(); }}
                        onDragEnd={handleDragEnd}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'image' && activeRefPopover.id === img.id}
                        onKeyDown={openTileOnKeyDown}
                        onClick={(e) => openRefPopover('image', img.id, e)}
                        className={`pr-ref group border-2 active:cursor-grabbing ${
                            isVideoMode
                              ? (isH3VideoConfig
                                  ? getH3MaxImageLabel(config, img.id) === 'START' ? 'border-amber-500' : getH3MaxImageLabel(config, img.id) === 'END' ? 'border-cyan-500' : getH3MaxImageLabel(config, img.id) === 'MIDDLE' ? 'border-lime-500' : 'border-gray-700'
                                  : img.isFirstFrame ? 'border-amber-500' : img.isLastFrame ? 'border-cyan-500' : getPersonId(img) ? 'border-current' : 'border-gray-700')
                              : (getPersonId(img) ? 'border-current' : 'border-gray-700')
                        } ${draggedRefId === img.id ? 'opacity-50' : ''}`}
                        style={!isH3VideoConfig && getPersonId(img) ? { borderColor: personColor(getPersonId(img)!) } : undefined}
                        title={orderedMedia ? orderedImageLabel(index) : isH3VideoConfig
                          ? `${getH3MaxImageLabel(config, img.id)} — click for actions`
                          : `${img.isFirstFrame ? 'First frame' : img.isLastFrame ? 'Last frame' : 'Reference'} ${index + 1} — click for actions; drag to insert ${getPersonId(img) ? getPersonTag(getPersonId(img)!) : `@REF_IMAGE_${index + 1}`}`}
                    >
                        <img src={img.data} alt={orderedMedia ? orderedImageLabel(index) : `Reference ${index + 1}`} className="w-full h-full object-cover pointer-events-none"
                          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => { if (width && height) imageSizes.current.set(img.id, { width, height }); }} />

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
                        {orderedMedia && <span className="pr-ref-badge">{orderedImageLabel(index)}</span>}
                        {isH3VideoConfig && <span className="pr-ref-badge">{getH3MaxImageLabel(config, img.id)}</span>}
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
                {isVideoMode && config.referenceVideos && config.referenceVideos.map((vid, index) => (
                    <div
                        key={vid.id}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'video' && activeRefPopover.id === vid.id}
                        onKeyDown={openTileOnKeyDown}
                        onClick={(e) => openRefPopover('video', vid.id, e)}
                        className={`pr-ref group border-2 ${vid.isContinuation ? 'border-emerald-400' : 'border-royal-400'}`}
                        title={isMuseVideo2 ? `${museVideoLabel(index)} — click for actions` : isH3VideoConfig ? `${h3State.mode !== 'reference_to_video' && index === 0 ? 'Source video' : `Video ${h3State.mode === 'insert_video' ? index : index + 1}`} — click for actions` : isHappyWan ? `${(happyWanMode === 'edit' || happyWanMode === 'extend') && index === 0 ? 'Source video (Video 1)' : `Video ${index + 1}`} — click for actions` : vid.isContinuation ? 'Continue from this video — click for actions' : 'Reference video — click for actions'}
                    >
                        <video src={vid.url} muted preload="metadata" className="w-full h-full object-cover pointer-events-none"
                          onLoadedData={(e) => { (e.target as HTMLVideoElement).currentTime = 0.1; }}
                        />
                        {isMuseVideo2 ? <span className="pr-ref-badge">{museVideoLabel(index)}</span>
                          : isH3VideoConfig ? <div className="pr-ref-badge">{h3State.mode !== 'reference_to_video' && index === 0 ? 'SOURCE' : `Video ${h3State.mode === 'insert_video' ? index : index + 1}`}</div> : vid.isContinuation ? (
                          <div className="pointer-events-none absolute left-0 top-0 rounded-br bg-emerald-400 p-1 text-black"><SkipForward className="h-3 w-3" /></div>
                        ) : (
                          <div className="pr-ref-badge">{isMagi2 ? `Video ${index + 1}` : (falMode === 'video_edit' || falMode === 'video_extend' || (isHappyWan && (happyWanMode === 'edit' || happyWanMode === 'extend'))) && index === 0 ? 'Source' : isHappyWan ? `Video ${index + 1}` : 'Vid'}</div>
                        )}
                    </div>
                ))}

                {/* Audio Reference Thumbnails */}
                {isVideoMode && config.referenceAudios && config.referenceAudios.map((aud, index) => (
                    <div
                        key={aud.id}
                        role="button"
                        tabIndex={0}
                        aria-haspopup="menu"
                        aria-expanded={activeRefPopover?.kind === 'audio' && activeRefPopover.id === aud.id}
                        onKeyDown={openTileOnKeyDown}
                        onClick={(e) => openRefPopover('audio', aud.id, e)}
                        className="pr-ref group flex items-center justify-center border-2 border-sky-400/60"
                        title={`${isMuseVideo2 ? museAudioLabel(index) : isH3VideoConfig && h3State.targetSoundtrack ? 'Target soundtrack' : aud.name || `Audio ${index + 1}`} — click for actions`}
                    >
                        <Music className="h-5 w-5 text-sky-300" />
                        <div className="pr-ref-badge">
                          {isMuseVideo2 ? museAudioLabel(index) : isMagi2 || isHappyWan ? `Audio ${index + 1}` : isH3VideoConfig ? h3State.targetSoundtrack ? 'TARGET' : `Audio ${index + 1}` : 'Aud'}
                        </div>
                    </div>
                ))}

                {/* Reference Gallery Button */}
                <div className="relative shrink-0">
                    <button
                        ref={refGalleryRef}
                        type="button"
                        aria-label="Reference Gallery"
                        aria-haspopup="dialog"
                        aria-expanded={isRefGalleryOpen}
                        onClick={() => setIsRefGalleryOpen(!isRefGalleryOpen)}
                        onDragOver={handleGalleryDragOver}
                        onDragLeave={handleGalleryDragLeave}
                        onDrop={event => {
                          if (event.dataTransfer.types?.includes('application/nanogen-media')) event.stopPropagation();
                          return handleGalleryDrop(event);
                        }}
                        className={`pr-add ${isDraggingToGallery ? 'ring-2 ring-emerald-400' : ''}`}
                        title={isDraggingToGallery ? "Drop to save" : "Reference Gallery"}
                    >
                        <FolderOpen className={`w-4 h-4 ${isDraggingToGallery ? 'text-green-400' : ''}`} />
                        <span>Saved{refGallery.length > 0 ? ` ${refGallery.length}` : ''}</span>
                    </button>

                    {isRefGalleryOpen && (
                        <SavedLibraryDialog tab={refGalleryTab} onTabChange={setRefGalleryTab} imageCount={refGallery.length}
                            fileOver={!!fileDropTab} dragging={!!draggedGalleryItem}
                            onClose={() => { setIsRefGalleryOpen(false); refGalleryRef.current?.focus(); }}
                            onDragOver={event => {
                              if (!claimSavedFileDrag(event)) return;
                              event.dataTransfer.dropEffect = 'copy';
                              setIsDragging(false);
                              setFileDropTab(refGalleryTab);
                            }}
                            onDragLeave={event => {
                              if (!event.currentTarget.contains(event.relatedTarget as Node)) setFileDropTab(null);
                            }}
                            onDrop={handleLibraryFileDrop}>
                            {refGalleryError && <p role="alert" className="pr-library-alert">{refGalleryError}</p>}
                            {fileDropError?.tab === refGalleryTab && <p role="alert" className="pr-library-alert">{fileDropError.message}</p>}
                            {refGalleryTab === 'images' && savingDroppedImages && <p role="status" className="sr-only">Saving dropped references…</p>}
                            {refGalleryTab === 'people' ? <SavedPeople references={config.referenceImages} gallery={refGallery} draft={config} fileDropRef={peopleFileDrop}
                              addDisabled={isH3VideoConfig && h3State.mode !== 'reference_to_video' ? 'Choose Reference to Video Max to add a saved person, or attach individual photos for this action.' : !isH3VideoConfig && config.referenceImages.some(image => image.isFirstFrame || image.isLastFrame) ? 'Remove frame roles before adding people.' : undefined}
                              onAdd={person => onChange(addSavedPersonToDraft(config, person, maxReferenceImages))}
                              onSaved={() => {}} /> : <SavedReferenceImages images={refGallery} onAdd={handleAddFromGallery}
                              onUpload={handleLibraryFileDrop} references={config.referenceImages} limit={config.referenceImages.length < maxReferenceImages ? undefined
                                : maxReferenceImages ? `Limit reached: ${maxReferenceImages} ${maxReferenceImages === 1 ? 'image' : 'images'} max.` : 'This action does not accept image inputs.'}
                              loadError={refGalleryError} importing={savingDroppedImages}
                              onSaved={image => setRefGallery(current => current.map(item => item.id === image.id ? image : item))}
                              onRemove={handleDeleteFromGallery} onDragStart={handleGalleryItemDragStart} onDragEnd={handleGalleryItemDragEnd} />}
                        </SavedLibraryDialog>
                    )}
                </div>

                {isMuseVideo2 && museImageReferences && (
                  <label className="pr-add relative cursor-pointer focus-within:ring-2 focus-within:ring-royal-300" title="Add multiple media types together">
                    <input type="file" className="sr-only" aria-label="Add mixed media" multiple
                      accept={`image/*,${nativeAudioAccept}${maxReferenceVideos ? `,${nativeVideoAccept}` : ''}`} onChange={handleMuseFileUpload} />
                    <Plus className="h-4 w-4" />
                    <span>Media</span>
                  </label>
                )}
                <input ref={refInputRef} type="file" className="hidden" accept={isFalSeedance ? '.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.gif,.heic,.heif' : isEvoH3 ? 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif' : 'image/*'} multiple={isMuseVideo2 ? maxReferenceImages > 1 : !isLayerize} onChange={isMuseVideo2 ? handleMuseFileUpload : handleRefImageUpload} />
                <button onClick={() => refInputRef.current?.click()} aria-label="Add reference images" disabled={maxReferenceImages === 0 || isMuseVideo2 && displayedImages.length >= maxReferenceImages} title={maxReferenceImages === 0 ? 'This action does not accept image inputs' : `Add images (max ${maxReferenceImages})`} className="pr-add">
                    <ImagePlus className="h-4 w-4" />
                    <span>Image{isMuseVideo2 ? ` ${displayedImages.length}/${maxReferenceImages}` : ''}</span>
                </button>

                {isVideoMode && maxReferenceVideos > 0 && (<>
                  <input ref={videoInputRef} type="file" className="hidden" accept={isMagi2 || isEvoH3 || isFalSeedance || isHappyWan ? 'video/mp4,video/quicktime,.mp4,.mov' : isH3VideoConfig || isMuseVideo2 ? nativeVideoAccept : 'video/*,.mp4,.mov'} multiple={!isMuseVideo2 || maxReferenceVideos > 1} onChange={isMuseVideo2 ? handleMuseFileUpload : handleVideoFileUpload} />
                  <button onClick={() => videoInputRef.current?.click()} aria-label="Add video input" disabled={isMuseVideo2 && currentReferenceVideos.length + uploadingReferenceVideos >= maxReferenceVideos} className="pr-add" title={`Add video (max ${maxReferenceVideos}, ${isHappyWan ? HAPPY_WAN_LIMITS.videoMaxMB : isH3VideoConfig && h3State.mode === 'extend_video' ? 50 : MAX_VIDEO_UPLOAD_MB} MB each)`}>
                    <Film className="h-4 w-4" />
                    <span>Video{isMuseVideo2 ? ` ${currentReferenceVideos.length + uploadingReferenceVideos}/${maxReferenceVideos}` : ''}</span>
                  </button>
                </>)}
                {isVideoMode && maxReferenceAudios > 0 && (<>
                  <input ref={audioInputRef} type="file" className="hidden" accept={isMagi2 || isEvoH3 || isFalSeedance || isHappyWan ? 'audio/mpeg,audio/wav,.mp3,.wav' : nativeAudioAccept} multiple onChange={isMuseVideo2 ? handleMuseFileUpload : handleAudioFileUpload} />
                  <button onClick={() => audioInputRef.current?.click()} aria-label="Add audio input" disabled={isMuseVideo2 && currentReferenceAudios.length >= maxReferenceAudios} className="pr-add" title={`Add audio (max ${maxReferenceAudios}${isHappyWan ? `, ${HAPPY_WAN_LIMITS.audioMaxMB} MB each` : ''})`}>
                    <Music className="h-4 w-4" />
                    <span>Audio{isMuseVideo2 ? ` ${currentReferenceAudios.length}/${maxReferenceAudios}` : ''}</span>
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
                  hidden={hidden}
                />
                )}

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
                  items.push({ id: 'seedream-edit', icon: Pencil, label: img.editRegion ? 'Edit images without a mask' : 'Edit attached images',
                    active: seedream.mode === 'edit' && !img.editRegion, onClick: () => { updateSeedream({ mode: 'edit' }); closeRefPopover(); } });
                } else if (!isVideoMode && !getPersonId(img) && !img.isVideoContext) {
                  if (supportsWholeImageEdit(config.imageModel)) items.push({ id: 'editImage', icon: Pencil, label: 'Edit whole image', active: img.editScope === 'image',
                    onClick: () => {
                      const size = imageSizes.current.get(img.id);
                      onChange(current => {
                        const toggled = toggleWholeImageEditSource(size ? { ...current, referenceImages: current.referenceImages.map(ref => ref.id === img.id ? { ...ref, ...size } : ref) } : current, img.id);
                        return isNanoBanana3 ? { ...toggled, nanoBanana3Options: { ...nb3, ...(toggled.imageOperation === 'edit' ? { mode: 'edit', aspectRatio: 'auto' } : { mode: 'generate' }) } } : toggled;
                      });
                      closeRefPopover();
                      setGenerationError(null);
                    } });
                  items.push({ id: 'editArea', icon: Scan, label: img.editRegion ? 'Change edit area' : 'Edit area', active: !!img.editRegion,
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
                  if (h3State.mode === 'reference_to_video') items.push(frameItem('middle', config.videoQuality === '1080p' ? 'Middle Frame · 480p / 768p' : 'Middle Frame', Clock, 'middle'));
                  items.push(frameItem('end', 'Last Frame', FastForward, 'cyan'));
                  if (h3State.mode === 'reference_to_video') items.push({ id: 'h3-reference', icon: ImageIcon, label: 'Use as reference', active: !['START', 'MIDDLE', 'END'].includes(frameLabel), onClick: () => handleH3ImageRole(img.id, 'reference') });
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
                    anchor={refTileRef}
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
                    active: !!vid.isContinuation,
                    onClick: () => {
                      updateVideoOperation(vid.isContinuation ? 'generate' : 'continue', vid.id);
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
                    anchor={refTileRef}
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
                    anchor={refTileRef}
                    items={items}
                    onClose={closeRefPopover}
                  />
                );
              }
              return null;
            })()}

      </section>
    </>
  );

  const promptTools = (<>
                {/* Template Button - Icon only */}
                <button
                    ref={templateButtonRef}
                    onClick={handleToggleTemplateMenu}
                    title="Templates"
                    aria-haspopup="dialog"
                    aria-expanded={isTemplateMenuOpen}
                    aria-label="Templates"
                    className="pr-icon grid place-items-center aria-expanded:bg-royal-500/30"
                >
                    <LayoutTemplate className="h-4 w-4" />
                </button>

                {/* Template Menu Dropdown */}
                {isTemplateMenuOpen && createPortal(
                    <div 
                        ref={templateMenuRef}
                        role="dialog"
                        aria-label="Templates"
                        tabIndex={-1}
                        onKeyDown={keepComposerMenuFocus}
                        className="pr-popover pr-composer-popover w-[300px]"
                    >
                         <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                           <h3 className="pr-title flex items-center gap-2 text-base">
                             <LayoutTemplate className="h-4 w-4 text-royal-300" />
                             Templates
                           </h3>
                           <button type="button" aria-label="Close Templates" onClick={closeComposerMenu} className="pr-icon grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button>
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
                                            className="pr-field min-w-0 flex-1 px-3 py-2 text-base"
                                            onKeyDown={submitOnEnter(handleConfirmSave)}
                                         />
                                         <button onClick={handleConfirmSave} className="pr-primary px-4 py-2 text-sm">Save</button>
                                     </div>
                                 ) : (
                                     <button 
                                        onClick={handleSaveClick}
                                        className="pr-secondary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm"
                                     >
                                         <Plus className="w-4 h-4" />
                                         Save Current Settings
                                     </button>
                                 )}
                             </div>

                             {/* Templates List */}
                             <div className="space-y-1">
                                 {templates.length === 0 ? (
                                     <div className="pr-empty py-6 text-center text-sm">
                                       <LayoutTemplate className="w-8 h-8 mx-auto mb-2 opacity-30" />
                                       No templates yet
                                     </div>
                                 ) : (
                                     templates.map(t => (
                                         <div
                                           key={t.id}
                                           className="group flex items-center rounded-2xl border border-transparent transition-colors hover:border-royal-300/20 hover:bg-royal-400/10"
                                         >
                                             <button
                                                type="button"
                                                onClick={() => {
                                                    onSelectTemplate(t);
                                                    setIsTemplateMenuOpen(false);
                                                }}
                                                className="flex min-w-0 flex-1 items-center gap-2 rounded-xl p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-300"
                                             >
                                             {/* Template Icon */}
                                             <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-royal-300/20 bg-royal-400/10">
                                               <LayoutTemplate className="h-4 w-4 text-royal-300" />
                                             </span>
                                             
                                             {/* Template Info */}
                                             <span className="flex-1 min-w-0">
                                                 <span className="text-sm font-medium text-gray-200 group-hover:text-white block truncate">{t.name}</span>
                                                 <span className="mt-1 flex flex-wrap items-center gap-1">
                                                   <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 rounded text-gray-400">{t.config.mode === 'video' ? t.config.videoQuality || '720p' : isOpenAIImageModel(t.config.imageModel) ? getOpenAIImageSize(t.config) : t.config.resolution}</span>
                                                   {(t.config.mode === 'video' || !isOpenAIImageModel(t.config.imageModel)) && <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 rounded text-gray-400">{t.config.mode === 'video' ? t.config.videoAspectRatio || t.config.aspectRatio || '—' : t.config.aspectRatio}</span>}
                                                 </span>
                                             </span>
                                             </button>
                                             
                                             {/* Actions */}
                                             <div className="flex items-center pr-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onUpdateTemplate(t);
                                                        setIsTemplateMenuOpen(false);
                                                    }}
                                                    className="rounded-full p-2.5 text-gray-300 transition-colors hover:bg-royal-500/20 hover:text-royal-200"
                                                    title="Update with current settings"
                                                >
                                                    <RefreshCw className="w-3.5 h-3.5" />
                                                </button>
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onDeleteTemplate(t.id);
                                                    }}
                                                    className="rounded-full p-2.5 text-gray-300 transition-colors hover:bg-red-500/20 hover:text-red-300"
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

                {isMuseVideo2 && <MuseVideo2Brainstorm promptLoadVersion={promptLoadVersion} config={config} hidden={hidden}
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
                    onClick={() => setIsBrainstormPanelOpen(open => !open)}
                    title="Brainstorm Ideas"
                    aria-label="Brainstorm Ideas"
                    aria-haspopup="dialog"
                    aria-expanded={isBrainstormPanelOpen}
                    className="pr-icon grid place-items-center aria-expanded:bg-royal-500/30"
                >
                    {isBrainstormPreparing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Lightbulb className="h-4 w-4" />
                    )}
                </button>

                {/* Brainstorm Panel */}
                {isBrainstormPanelOpen && createPortal(
                    <div 
                        ref={brainstormPanelRef}
                        role="dialog"
                        data-brainstorm-panel
                        aria-label="Brainstorm Ideas"
                        tabIndex={-1}
                        onKeyDown={keepComposerMenuFocus}
                        className="pr-popover pr-composer-popover w-[416px]"
                    >
                        <div className="border-b border-white/10 bg-gradient-to-br from-royal-500/15 to-transparent p-4">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Lightbulb className="h-5 w-5 text-royal-300" />
                              <span className="pr-title text-base">Brainstorm Ideas</span>
                            </div>
                            <button 
                              onClick={closeComposerMenu}
                              aria-label="Close Brainstorm"
                              className="pr-icon grid h-9 w-9 place-items-center"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                          
                          {/* Category Selector */}
                          <div className="mt-3 flex flex-wrap gap-2">
                            {[
                              { id: 'simple' as BrainstormCategory, label: 'Simple', icon: Sparkles },
                              { id: 'youtube_thumbnail' as BrainstormCategory, label: 'YouTube', icon: Zap },
                            ].map(cat => (
                              <button
                                key={cat.id}
                                onClick={() => setBrainstormCategory(cat.id)}
                                aria-pressed={brainstormCategory === cat.id}
                                className="pr-choice flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-medium uppercase tracking-wide"
                              >
                                <cat.icon className="w-3 h-3" />
                                {cat.label}
                              </button>
                            ))}
                          </div>

                          {/* Idea Count Selector */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="pr-label">Idea Count</span>
                            <div className="pr-field flex items-center overflow-hidden">
                              <button
                                onClick={() => setBrainstormIdeaCount(prev => Math.max(MIN_BRAINSTORM_IDEAS, prev - 1))}
                                className="grid h-10 w-10 place-items-center text-gray-200 transition-colors hover:bg-royal-400/20 hover:text-white disabled:opacity-40"
                                disabled={brainstormIdeaCount <= MIN_BRAINSTORM_IDEAS}
                                title={`Minimum ${MIN_BRAINSTORM_IDEAS}`}
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <div className="w-10 text-center text-xs font-bold text-white select-none">{brainstormIdeaCount}</div>
                              <button
                                onClick={() => setBrainstormIdeaCount(prev => Math.min(MAX_BRAINSTORM_IDEAS, prev + 1))}
                                className="grid h-10 w-10 place-items-center text-gray-200 transition-colors hover:bg-royal-400/20 hover:text-white disabled:opacity-40"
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
                          <fieldset className="min-w-0 rounded-2xl border border-royal-300/20 bg-royal-950/25 p-3">
                            <legend className="px-1 text-xs font-medium text-gray-300">How to generate</legend>
                            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-200">
                              <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="brainstorm-generation-mode" checked={brainstormGenerationMode === 'sample_first'}
                                onChange={() => setBrainstormGenerationMode('sample_first')} className="h-4 w-4 accent-royal-500" />1 image first</label>
                              <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="brainstorm-generation-mode" checked={brainstormGenerationMode === 'all'}
                                onChange={() => setBrainstormGenerationMode('all')} className="h-4 w-4 accent-royal-500" />Generate all</label>
                            </div>
                            {brainstormGenerationMode === 'sample_first' && <p className="mt-2 text-xs leading-relaxed text-gray-400">The first image is not a free preview: it uses the selected provider’s price or plan quota and counts toward the total.{brainstormImageCount > 1 ? ' You approve the rest in the gallery.' : ''}</p>}
                          </fieldset>
                          <button onClick={handleBrainstorm} aria-label="Generate brainstorm images"
                            disabled={!canBrainstormGenerate || !!brainstormSampleError || brainstormGenerationMode === 'sample_first' && (hasBrainstormSample || isBrainstormPreparing || !providerRoute.provider || !!providerRoute.error)}
                            title={routeInputError || (readingReferences ? 'Reading media…' : null) || brainstormSampleError || (!textAvailable ? 'Enable a text model in workspace settings to brainstorm.' : brainstormCommitCostPreview.description)}
                            className="pr-primary w-full px-3 py-3 text-sm disabled:cursor-not-allowed">
                            <span className="flex items-center justify-center gap-2"><Play className="h-4 w-4 shrink-0" />{brainstormGenerationMode === 'sample_first' ? brainstormImageCount > 1 ? 'Generate the first image' : 'Generate 1 image' : `Brainstorm & generate ${brainstormImageCount}`}</span>
                            <span className="mt-1 block text-xs font-medium">{brainstormCommitCostPreview.label}</span>
                          </button>
                          {brainstormSampleError && <p role="status" className="text-xs text-amber-200">{brainstormSampleError}</p>}
                          <p className="text-xs text-gray-400">Close Brainstorm to generate your prompt directly.</p>
                          {brainstormCostPreview.note && <p className="text-center text-[10px] text-gray-400">{brainstormCostPreview.note}</p>}
                          <p className="text-xs leading-relaxed text-gray-300">{brainstormCostPreview.basis === 'output' ? 'Output estimate. Prompt, references and Brainstorm text are billed separately.' : 'Image estimate. Brainstorm text usage is billed separately.'}</p>
                          {hasBrainstormSample && <p role="status" className="text-xs text-amber-200">The first image is waiting in the gallery. Finish or stop it to start a new one.</p>}
                          {isBrainstormPreparing && <p role="status" className="text-xs text-amber-300">Preparing in the gallery. Generate again to start another batch.</p>}
                          {!hasBrainstormInput && <p className="text-xs text-gray-500">{brainstormCategory === 'simple' ? 'Describe your concept or add reference images.' : 'Add reference images first.'}</p>}
                          {brainstormError && <p role="alert" className="text-xs text-amber-300">{brainstormError}</p>}
                        </div>
                    </div>,
                    document.body
                )}

                </>)}

  </>);

  const promptAssist = (<div className="pr-prompt-assist">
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
                    className={`${promptEnhanceClass(isEnhancing, hasStaleEnhancedPrompt)} pr-enhance`}
                    title={isEnhancing
                      ? 'Enhancing...'
                      : hasStaleEnhancedPrompt
                        ? 'Revert the old enhanced prompt before enhancing for the new model, action, or references'
                      : isH3VideoConfig
                        ? h3PromptSupported ? 'Improve the prompt for this action' : 'This action uses its attached media without a text prompt'
                        : 'Enhance prompt'}
                >
                    {isEnhancing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    <span aria-hidden="true">Enhance</span>
                </button>
  </div>);

  return (
    <div
        ref={generationBarRef}
        className="pr-create"
        role="region"
        aria-label="Create"
        hidden={hidden}
        tabIndex={-1}
        data-expanded={expanded}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
    >
      {menuOpen && createPortal(
        <div aria-hidden="true" className="fixed inset-0 z-[219]" onMouseDown={event => event.preventDefault()} onClick={closeComposerMenu} />,
        document.body
      )}
      {(isDragging || isDraggingSavedRef) && (
        <div className="pr-drop-indicator">
          <ImagePlus className="h-8 w-8 text-royal-300" />
          {isDraggingSavedRef ? 'Drop to Add Saved Reference' : isMuseVideo2 ? 'Drop to add media' : 'Drop Image to Add Reference'}
        </div>
      )}
      <article className={`${PROMPT_PANEL_CLASS} pr-composer`} onClick={expanded ? undefined : openFolded}>
        <div className="pr-compose-top">
          <div className="pr-compose-heading">
            <button
              type="button"
              onClick={() => onExpandedChange?.(false)}
              className="pr-icon pr-compose-fold"
              aria-label="Fold prompt box"
              aria-expanded={expanded}
              title="Fold"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
            <h1 className="pr-title">New creation</h1>
          </div>
          <div role="group" aria-label="Generation mode" className="pr-compose-mode">
            <button
              type="button"
              onClick={() => updateConfig('mode', 'image')}
              className="pr-choice"
              title="Image Generation"
              aria-label="Image generation"
              aria-pressed={!isVideoMode}
            >
              <ImageIcon className="h-4 w-4" />
              Image
            </button>
            <button
              type="button"
              onClick={() => updateConfig('mode', 'video')}
              className="pr-choice"
              title={`Video Generation (${formatVideoModel(selectedVideoModel)})`}
              aria-label="Video generation"
              aria-pressed={isVideoMode}
            >
              <Video className="h-4 w-4" />
              Video
            </button>
          </div>
          {modelOptions.length > 0 && (
            <div className="pr-compose-model">
              {isVideoMode
                ? <Dropdown label="Model" value={selectedVideoModel} options={videoModelOptions} onSelect={(val: VideoModelId) => updateVideoModel(val)} icon={ModelOrb} compact />
                : <Dropdown label="Model" value={config.imageModel} options={imageModelOptions} onSelect={updateImageModel} icon={ModelOrb} compact />}
            </div>
          )}
          {modelAvailable && providerRoute.provider && <span className="pr-compose-provider">Provider · {PROVIDER_LABELS[providerRoute.provider]}</span>}
        </div>

        <div className="pr-compose-prompt">
          <div className="pr-prompt-line">
            <label htmlFor="pr-prompt" className="pr-label mr-auto">Prompt</label>
            {undoStack.length > 0 && (
              <button type="button" onClick={handleUndo} title="Undo" className="pr-prompt-text-button">
                <RotateCcw className="h-4 w-4" /> <span className="max-[660px]:sr-only">Undo</span>
              </button>
            )}
            {hasContentToClear && (
              <button
                type="button"
                onClick={handleClearAll}
                className="pr-prompt-text-button hover:text-red-300"
                title={isMuseVideo2 ? 'Clear prompt and media' : 'Clear Prompt & Images'}
              >
                <Eraser className="h-4 w-4" /> <span className="max-[660px]:sr-only">Clear</span>
              </button>
            )}
            {promptTools}
          </div>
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
                    role="slider"
                    aria-orientation="vertical"
                    aria-valuemin={MIN_PROMPT_HEIGHT}
                    aria-valuemax={MAX_PROMPT_HEIGHT}
                    aria-valuenow={Math.round(promptHeight ?? MIN_PROMPT_HEIGHT)}
                    title={promptDisabledMessage || 'Drag up or down to resize the prompt'}
                >
                    <span className="h-1 w-12 rounded-full bg-current shadow-sm transition-colors" />
                </button>
                <textarea
                    ref={textareaRef}
                    aria-label="Generation prompt"
                    id="pr-prompt"
                    aria-autocomplete="list"
                    aria-controls={showMentions ? 'pr-mentions' : undefined}
                    aria-activedescendant={mentionCount ? `pr-mention-${selectedMention}` : undefined}
                    disabled={!h3PromptSupported}
                    title={promptDisabledMessage}
                    value={displayPrompt(config.prompt)}
                    onChange={handleTextareaChange}
                    tabIndex={expanded ? undefined : -1}
                    onFocus={() => onExpandedChange?.(true)}
                    onKeyDown={handleTextareaKeyDown}
                    onBlur={() => setMentionState(previous => previous.active ? { ...previous, active: false } : previous)}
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
                    style={promptHeight == null ? undefined : { height: promptHeight, maxHeight: MAX_PROMPT_HEIGHT }}
                    spellCheck={false}
                />
                
                {/* Mention Dropdown */}
                {mentionOptions && (() => {
                    const { groupItems, filteredRefs, filteredVideos, filteredAudios } = mentionOptions;
                    const optionProps = (index: number, tag: string) => ({
                      role: 'option',
                      tabIndex: -1,
                      id: `pr-mention-${index}`,
                      'aria-selected': index === selectedMention,
                      className: 'pr-choice flex w-full items-center gap-3 rounded-xl p-2 text-left text-gray-200 hover:bg-royal-400/15',
                      onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => {
                        if (event.button > 0) return;
                        event.preventDefault();
                        insertMention(tag);
                      },
                      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
                        if (event.detail === 0) insertMention(tag);
                      },
                    });

                    return createPortal(
                    <div
                        ref={mentionMenuRef}
                        id="pr-mentions"
                        role="listbox"
                        aria-label="Reference mentions"
                        className="pr-popover pr-composer-popover w-72 p-1.5"
                        onMouseDown={event => event.preventDefault()}
                    >
                        {/* Group mentions */}
                        {groupItems.map((group, gi) => (
                            <button key={group.tag} {...optionProps(gi, group.tag)}>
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
                                <button key={img.id} {...optionProps(i + groupItems.length, tag)}>
                                    <img src={img.data} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                                    <span className="text-sm font-medium truncate">{label}</span>
                                </button>
                            ))
                        }
                        {/* Video refs */}
                        {filteredVideos.length > 0 && filteredRefs.length > 0 && (
                            <div className="border-t border-gray-800 my-0.5" />
                        )}
                        {filteredVideos.map(({ vid, tag, label }, i) => (
                            <button key={vid.id} {...optionProps(i + groupItems.length + filteredRefs.length, tag)}>
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-royal-500/20">
                                    <Video className="h-4 w-4 text-royal-300" />
                                </div>
                                <span className="truncate text-sm font-medium">{label}</span>
                            </button>
                        ))}
                        {/* Audio refs */}
                        {filteredAudios.length > 0 && (filteredRefs.length > 0 || filteredVideos.length > 0) && (
                            <div className="border-t border-gray-800 my-0.5" />
                        )}
                        {filteredAudios.map(({ aud, tag, label }, i) => (
                            <button key={aud.id} {...optionProps(i + groupItems.length + filteredRefs.length + filteredVideos.length, tag)}>
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-royal-500/20">
                                    <Music className="h-4 w-4 text-royal-300" />
                                </div>
                                <span className="truncate text-sm font-medium">{label}{aud.name ? ` (${aud.name})` : ''}</span>
                            </button>
                        ))}
                        {mentionCount === 0 && (
                            <div className="p-3 text-center text-xs text-gray-300">No matching references</div>
                        )}
                    </div>,
                    document.body
                    );
                })()}
                <div className="pr-prompt-foot">
                  {references}
                  {promptAssist}
                </div>
            </div>
        </div>

        <div role="region" aria-label="Generation messages" data-testid="generation-messages" className="pr-create-messages">
          {readingReferences && !uploadingReferenceVideos && <p role="status" className="text-xs text-royal-300">Reading media…</p>}
          {!settings.loading && !settings.error && !textAvailable && <span role="status" className="text-xs text-amber-300">Enable a text model in workspace settings to use Enhance and Brainstorm.</span>}
          {modelInputError && modelInputError !== EMPTY_PROMPT_MESSAGE && <p role={sunburstError ? 'alert' : 'status'} className={`text-xs leading-5 ${config.prompt.trim() ? 'text-amber-200' : 'text-[var(--pr-light)]'}`}>{modelInputError}</p>}
          {generationError && generationError !== modelInputError && <p role="alert" className="pr-create-error">{generationError}</p>}
          {attachmentError && <div role="alert" className="pr-create-error flex items-start justify-between gap-3"><span className="whitespace-pre-line">{attachmentError}</span><button type="button" aria-label="Dismiss attachment message" onClick={() => setAttachmentError(null)} className="-my-2.5 -mr-3 grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-200 hover:text-white"><X className="h-4 w-4" /></button></div>}
        {hasStaleEnhancedPrompt && (
          <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-100">Settings changed — Enhance again</p>
                <p className="mt-1 text-[11px] leading-5 text-amber-100/65">
                  {enhancedPromptTargetLabel !== currentPromptTargetLabel && <><span className="font-medium text-amber-200/80">{enhancedPromptTargetLabel}</span><span className="mx-1.5 text-amber-400/50">→</span></>}
                  <span className="font-medium text-white">{currentPromptTargetLabel}</span>
                  . This prompt was written for the earlier settings. Revert to your own prompt, then Enhance again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRevertEnhancedPrompt}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 text-[13px] font-semibold text-amber-200 transition-colors hover:border-amber-300/50 hover:bg-amber-400/15 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
              Revert first
            </button>
          </div>
        )}

        {isEnhancing && (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-royal-200">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{enhanceModelLabel} · {({ preparing: 'Preparing references…', connecting: 'Connecting…', generating: 'Writing enhanced prompt…', finishing: 'Finishing…' })[enhanceStage]}</span>
          </div>
        )}
        {enhanceError && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-3 text-xs text-amber-100" role="alert">
            <span>{enhanceError}</span>
            <button type="button" onClick={() => setEnhanceError(null)} aria-label="Dismiss Enhance message" className="-my-3 -mr-3.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-amber-200 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}


          {modelInputHint && <p role="status" className="text-xs leading-5 text-gray-300">{modelInputHint}</p>}
          {customSizeHint && <p role="status" className={`text-xs leading-5 ${sizeAdjustment?.size === getOpenAIImageSize(config) ? 'text-sky-300' : 'text-gray-300'}`}>{customSizeHint}</p>}
        </div>
        <div className={PROMPT_TOOLBAR_CLASS}>
            
            <div
                className={PROMPT_SETTINGS_CLASS}
                role="group"
                aria-label="Generation settings"
            >
                
                {!modelOptions.length ? null : isVideoMode ? (
                  <>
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
                    {isSeedream ? <>
                      <Dropdown label="Action" value={seedream.mode} options={seedreamActions} onSelect={(mode: SeedreamOptions['mode']) => updateSeedream({ mode })} icon={Sparkles} compact />
                      <SeedreamSettings options={seedream} onChange={updateSeedream} costPreview={imageCostPreview} error={seedreamError} />
                    </> : isNanoBanana3 ? <>
                      <Dropdown label="Action" value={nb3.mode} options={nanoBanana3Actions} onSelect={(mode: NanoBanana3Mode) => updateNanoBanana3({ mode })} icon={nb3.mode === 'edit' ? Pencil : Sparkles} compact />
                      <NanoBanana3Settings options={nb3} draft={videoUploadDraft} referenceCount={config.referenceImages.length} onChange={updateNanoBanana3} />
                      <ImageCountControl count={config.count} onChange={value => updateConfig('count', value)} />
                    </> : <>
                    <Dropdown label="Action" value={imageOperation} options={IMAGE_OPERATION_OPTIONS} onSelect={updateImageOperation} icon={imageOperation === 'edit' ? Pencil : Sparkles} compact />
                    {isSunburst ? <OpenAIImageSettings config={config} onChange={onChange} onSizeAdjustment={setSizeAdjustment} costPreview={imageCostPreview} error={sunburstError || imageEditError || null} /> : <>
                      <Dropdown label="Aspect Ratio" value={config.aspectRatio} options={aspectRatioOptions} onSelect={(val) => updateConfig('aspectRatio', val)} icon={Ratio} compact />
                      <Dropdown label="Resolution" value={config.resolution} options={resolutionOptions} onSelect={(val) => updateConfig('resolution', val)} icon={Scan} compact />
                    </>}
                    <ImageCountControl count={config.count} onChange={value => updateConfig('count', value)} />
                    </>}
                  </>
                )}
            </div>
        </div>
        <div className="pr-compose-dock">
                <button type="button" onClick={() => onExpandedChange?.(true)} aria-label="Open prompt box" aria-expanded={expanded} title="Open"
                  className="pr-icon pr-compose-unfold">
                  <ChevronUp className="h-5 w-5" />
                </button>
                {attachmentCount > 0 && (
                  <span role="img" className="pr-compose-refs" aria-label={`${attachmentCount} reference${attachmentCount === 1 ? '' : 's'}`} title="References">
                    <ImageIcon className="h-4 w-4" />{attachmentCount}
                  </span>
                )}
                {showPrice && <PriceTag price={price} detail={priceDetail} />}
                <button
                    onClick={handleGenerate}
                    disabled={!canGenerate}
                    title={isDraftLoading ? 'Loading saved references...'
                      : isBrainstormActive
                      ? 'Use Brainstorm & generate in the open panel, or close Brainstorm to generate your prompt directly.'
                      : uploadingReferenceVideos > 0
                      ? `Uploading ${uploadingReferenceVideos} reference video${uploadingReferenceVideos === 1 ? '' : 's'}...`
                      : readingReferences ? 'Reading media…'
                      : hasStaleEnhancedPrompt
                      ? 'Revert and enhance again for the selected model, action, or references'
                      : modelInputError
                        ? modelInputError
                        : costBasis}
                    className={`${promptGenerateClass(canGenerate)} pr-compose-generate`}
                >
                    {/* Progress Bar Background */}
                    {activeRequests > 0 && generationProgress && (
                      <div
                        className={`absolute inset-y-0 left-0 transition-all duration-300 ${busyProgressFillClass}`}
                        style={{ width: `${Math.round((generationProgress.completed / generationProgress.total) * 100)}%` }}
                      />
                    )}

                    <div className="relative z-10 flex flex-col items-center gap-0.5 leading-tight">
                      {isDraftLoading ? <span className={`flex items-center gap-2 ${busyLabelClass}`}><Loader2 className={`h-4 w-4 shrink-0 animate-spin ${busySpinnerClass}`} />Loading references...</span> : uploadingReferenceVideos > 0 ? (
                          <span className={`flex items-center gap-2 ${busyLabelClass}`}>
                            <Loader2 className={`h-4 w-4 shrink-0 animate-spin ${busySpinnerClass}`} />
                            Uploading video...
                          </span>
                      ) : activeRequests > 0 ? (
                          <>
                            <span className={`flex items-center gap-2 whitespace-nowrap ${busyLabelClass}`}>
                              <Loader2 className={`h-4 w-4 shrink-0 animate-spin ${busySpinnerClass}`} />
                              {generationProgress
                                ? `${generationProgress.completed}/${generationProgress.total}`
                                : `Generating (${activeRequests})`
                              }
                            </span>
                          </>
                      ) : (
                          <span className="flex items-center gap-2">
                            {hasStaleEnhancedPrompt ? 'Re-enhance required' : isVideoMode ? videoActionLabel : 'Generate image'}
                            {hasStaleEnhancedPrompt
                              ? <AlertTriangle className="h-4 w-4 shrink-0" />
                              : <Sparkles className="h-4 w-4 shrink-0" />}
                          </span>
                      )}
                      {showPrice && <span className="sr-only">Cost estimate: {price}</span>}
                    </div>
                </button>
        </div>
      </article>
    </div>
  );
};
