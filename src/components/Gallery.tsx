import { useProviderPreferences } from './ProviderRoutingSettings';
import { DEFAULT_SEEDREAM_OPTIONS } from '../lib/images/seedream55';
import { SeedreamResultDetails } from './SeedreamResultDetails';
import { NANO_BANANA_3_MODE_LABELS, NANO_BANANA_3_MODEL, normalizeNanoBanana3Options } from '../lib/images/nanoBanana3';
import { NanoBanana3ResultDetails } from './NanoBanana3ResultDetails';
import { isStoredFalSeedanceModel } from '../lib/video/falSeedance25';
import { submitOnEnter } from './submitOnEnter';
import { PROVIDER_LABELS } from '../lib/providers';
import { brokenVideoProviderName, brokenVideoProviderLabel, brokenVideoExpiryText } from '../lib/video/videoProviderName';
import { H3_MAX_CAPABILITIES } from '../lib/video/h3Max';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { buildFrameFilename, captureFrameFromUrl, captureVideoFrame, FrameCaptureError, getFrameCaptureErrorMessage, type CapturedFrame, type CapturedFrameSaveRequest } from '../lib/video/frameCapture';
import { getPersonGroups, getPersonId } from '../lib/references/personReferences';
import { personColor } from './PersonAssignment';
import { getImageOutputRatio, getImageResolutionLabel, hasImageSizeMismatch, RECOVERABLE_IMAGE_MODELS, isStoredOpenAIImageModel } from '../lib/images/openaiImage';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import JSZip from 'jszip';
import { isMobilePhotoDevice, preparePhotosForSharing, sharePreparedPhotos } from '../services/photoShareService';
import { Link as ShareLink, Camera, Download, X, ZoomIn, ImagePlus, Grid3X3, Sparkles, Info, Copy, Check, Trash2, Image as ImageIcon, ChevronLeft, ChevronRight, ChevronDown, RotateCcw, RefreshCw, FolderPlus, Folder as FolderIcon, FolderOpen, ArrowLeft, MoreVertical, MousePointer2, Scan, Ratio, Layers, Pencil, Heart, MoreHorizontal, AlertCircle, Shuffle, Bell, CheckCircle, AlertTriangle, Loader2, Play, Pause, Video, Film, Clock, Volume2, VolumeX, CircleQuestionMark, ShieldCheck, Maximize2, Rewind, FastForward, Minus, Plus, Search, PanelRightClose, PanelRightOpen, Settings, KeyRound, LogOut } from 'lucide-react';
import { SpendingMeter } from './SpendingLimitSettings';
import type { SpendingStatus } from '../services/spendingService';
import { postNativeAction } from '../../desktop/shared/nativeBridge';
import { AdminUserSummary, GeneratedMedia, Folder, ReferenceImage, UserProfile, DEFAULT_IMAGE_MODEL, getActiveImageModel, getVideoModelLabel, TEXT_MODEL_OPTIONS, getImageModelLabel, IMAGE_COST_PER_GEN, estimateImageCost, type GenerationConfig, type TextModelId } from '../types';
import { getHappyWanLabel, getHappyWanMode, HAPPY_WAN_MODE_LABELS, HAPPY_WAN_MODEL, parseHappyWanEndpoint, resolveHappyWanTier } from '../lib/video/happyWan';
import { estimateMuseVideo2Cost, getMuseVideo2AspectRatios, MUSE_VIDEO_2_ENDPOINTS, MUSE_VIDEO_2_MODE_LABELS, MUSE_VIDEO_2_MODEL, type MuseVideo2Mode } from '../lib/video/museVideo2';
import { getImageById, saveFolder, getFolders, renameFolder, refreshMediaAccessUrl, type DeleteFolderResult } from '../services/storageService';
import { GallerySearchDialog } from './GallerySearchDialog';
import { ImageEditComparison } from './ImageEditComparison';
import { useSavedImageEditSource } from './useSavedImageEditSource';
import { ImageEditDetails, PromptPreparationDetails } from './GenerationDetails';
import { getRecordedEditSourceReference, getRecordedGenerationTime } from './recordedGenerationDetails';
import { useGalleryMediaDetails } from './useGalleryMediaDetails';
import { useSteadyLink } from './useSteadyLink';
import { DetailImage } from './GalleryDetailImage';
import { DetailPrompt, MediaTones } from './GalleryDetailParts';
import { readReferencePrompt } from '../lib/references/dynamicReferences';
import { buildGalleryFolderStats } from './galleryFolderStats';
import type { GallerySearchEntry } from './gallerySearch';
import { getComparisonSelection, isComparableImage } from './imageComparison';
import { canGenerateVariation, getVideoReferenceImages } from '../lib/gallery/recreateDraft';
import { Toast } from './Toast';
import { HelpCenter } from './HelpCenter';
import { getCountLabel } from '../lib/gallery/countLabel';
import { formatUsd } from '../lib/shared/formatUsd';
import { getGenerationsInProgressLabel } from '../lib/gallery/generationLabel';
import { collectBatchDownload, describeBatchDownloadFailure } from '../lib/gallery/batchDownload';
import { buildBatchManifest, loadManifestMedia } from '../lib/gallery/batchManifest';
import { useMountedRef } from './useMountedRef';
import { FolderCard } from './FolderCard';
import { buildFolderPreviewIndex } from './folderPreviews';
import { describeBatchDelete } from '../lib/gallery/deleteConfirmation';
import { groupBrainstormImages } from './galleryOrdering';
import { LazyDialogErrorBoundary } from './LazyDialogErrorBoundary';
import { fetchMediaBlob, originalDownloadExtension, shouldOpenDownloadFallback } from '../lib/gallery/mediaDownload';
import { galleryCardLabel, handleCardActivationKey } from '../lib/gallery/cardKeyboard';
import { getGalleryAspectRatio, getGalleryCardStyle, getGallerySwipeDirection, isGalleryDismissSwipe, getNavigableGalleryMedia, readGalleryMosaic, saveGalleryMosaic, type GallerySwipeStart } from './galleryPresentation';
import { GALLERY_DRAG_TYPE, GALLERY_DRAG_ID, GALLERY_DRAG_MEDIA_IDS, getDraggedMediaIds, readGalleryDragPayload, getMediaIdsForMove, canMoveGalleryFolder, type GalleryDragPayload } from './galleryDragDrop';

const GalleryImageEditor = React.lazy(() => import('./GalleryImageEditor').then(module => ({ default: module.GalleryImageEditor })));
const ImageCompareDialog = React.lazy(() => import('./ImageCompareDialog').then(module => ({ default: module.ImageCompareDialog })));
const YouTubePreviewDialog = React.lazy(() => import('./YouTubePreviewDialog').then(module => ({ default: module.YouTubePreviewDialog })));
const FolderShareDialog = React.lazy(() => import('./FolderShareDialog').then(module => ({ default: module.FolderShareDialog })));
const dialogLoading = <div role="status" className="fixed inset-0 z-[350] grid place-items-center bg-black/70 text-sm text-gray-200 backdrop-blur-sm"><span className="flex items-center gap-2"><Loader2 className="h-4 w-4 motion-safe:animate-spin" />Loading dialog…</span></div>;

// --- Constants ---
const ITEMS_PER_PAGE = 48;
const LOAD_MORE_THRESHOLD = 800; // pixels from bottom to trigger load more

const museModes = Object.keys(MUSE_VIDEO_2_ENDPOINTS) as MuseVideo2Mode[];

function getGalleryMuseMode(media: GeneratedMedia | null): MuseVideo2Mode | undefined {
  if (media?.mediaType !== 'video' || media.videoModel !== MUSE_VIDEO_2_MODEL) return;
  const endpoint = media.falEndpoint || media.providerModel;
  return museModes.find(mode => MUSE_VIDEO_2_ENDPOINTS[mode] === endpoint) ?? media.museVideo2Mode ?? 'text_to_video';
}

function getGalleryMuseRatio(mode: MuseVideo2Mode, ratio: GeneratedMedia['videoAspectRatio']) {
  const choices = getMuseVideo2AspectRatios(mode);
  const selected = ratio && choices.includes(ratio) ? ratio : choices[0];
  if (selected !== 'adaptive') return selected;
  return mode === 'image_to_video' ? 'Auto (first frame)' : mode === 'video_to_video' ? 'Auto (first video)' : 'Auto (previous video)';
}

const getVideoPreviewSrc = (src: string): string => {
  if (!src || /#t=/i.test(src)) return src;
  const hashIndex = src.indexOf('#');
  const base = hashIndex >= 0 ? src.slice(0, hashIndex) : src;
  // iOS Safari often leaves a controls-free video black until playback. A
  // media fragment makes it decode and paint an actual frame while paused.
  return `${base}#t=0.1`;
};

const formatPlaybackTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = wholeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
};

interface GalleryProps {
  onOpenComposer?: () => void;
  onViewerOpenChange?: (open: boolean) => void;
  images: GeneratedMedia[];
  currentFolderId: string | null;
  onFolderSelect: (id: string | null) => void;
  selectedImageId: string | null;
  onImageSelect: (id: string | null) => void;
  onClear: () => void;
  onUseAsReference: (image: GeneratedMedia) => void;
  onRecreate: (image: GeneratedMedia) => void;
  onRecoverVideo?: (video: GeneratedMedia) => void;
  onRecoverImage?: (image: GeneratedMedia) => Promise<void>;
  onGenerateVariation?: (image: GeneratedMedia) => void;
  onEditGenerate?: (config: GenerationConfig) => Promise<string[]>;
  onSaveCapturedFrame?: (request: CapturedFrameSaveRequest) => Promise<string>;
  imageEditTextModel?: TextModelId;
  onCancelBrainstorm?: (batchId: string) => void;
  brainstormReview?: React.ReactNode;
  onToggleHistory: () => void;
  onDelete: (image: GeneratedMedia) => void;
  onDeleteMultiple?: (ids: string[]) => Promise<void>;
  onMove: (mediaIds: string[], folderId: string | null) => Promise<void> | void;
  onMoveFolder?: (folderId: string, targetParentId: string | null) => Promise<void> | void;
  onDeleteFolder: (folderId: string) => Promise<DeleteFolderResult>;
  onToggleFavorite?: (image: GeneratedMedia) => void;
  isHistoryOpen: boolean;
  // Toast/Notification props
  toasts?: Toast[];
  onDismissToast?: (id: string) => void;
  onDismissAllToasts?: () => void;
  // User props
  userProfile?: UserProfile | null;
  onSignOut?: () => void;
  onOpenAdmin?: (tab: 'usage' | 'settings') => void;
  onOpenAiSettings?: () => void;
  spendingStatus?: SpendingStatus | null;
  galleryOwner?: AdminUserSummary | null;
  isReadOnly?: boolean;
  isGalleryLoading?: boolean;
  isGalleryIndexLoading?: boolean;
  galleryLoadError?: string | null;
  onExitAdminGallery?: () => void;
}

// --- Lazy Image Component ---
interface LazyImageProps {
  src: string;
  thumbSrc?: string;
  alt: string;
  fit: 'cover' | 'contain';
  onError?: () => void;
  onLoadedDimensions?: (width: number, height: number) => void;
}

const LazyImage: React.FC<LazyImageProps> = ({ src, thumbSrc, alt, fit, onError, onLoadedDimensions }) => {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const link = useSteadyLink(thumbSrc && !thumbFailed ? thumbSrc : src, isVisible);
  // A new original URL must not hide a thumbnail the browser will not load again.
  const isLoaded = loadedSrc === link.url;
  const imgRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    if (!imgRef.current) return;

    observerRef.current = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          setIsVisible(entry.isIntersecting);
          // If it goes out of view, we don't necessarily need to reset isLoaded
          // because when it comes back into view, it will load instantly from cache
          // and we want it to show up without a fade delay if possible.
        });
      },
      { rootMargin: '600px' } // Keep images loaded within 600px of viewport
    );

    observerRef.current.observe(imgRef.current);

    return () => {
      observerRef.current?.disconnect();
    };
  }, []);

  const handleError = () => {
    if (link.replaceFailed()) return;
    // If thumbnail failed, try original
    if (thumbSrc && thumbSrc !== src && !thumbFailed) setThumbFailed(true);
    else onError?.();
  };

  return (
    <div ref={imgRef} className="absolute inset-0">
      {!isLoaded && isVisible && (
        <div className="absolute inset-0 bg-royal-500/10 motion-safe:animate-pulse" />
      )}
      {isVisible && (
        <img
          src={link.url}
          alt={alt}
          draggable={false}
          className={`h-full w-full motion-safe:transition-opacity ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
          onLoad={(event) => {
            setLoadedSrc(link.url);
            onLoadedDimensions?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight);
          }}
          onError={handleError}
          loading="lazy"
          decoding="async"
        />
      )}
    </div>
  );
};

const LazyVideoPreview: React.FC<{
  src: string;
  poster?: string;
  duration?: number;
  fit: 'cover' | 'contain';
  onLoadedMetadata?: (video: HTMLVideoElement) => void;
  onError?: () => void;
}> = ({ src, poster, duration, fit, onLoadedMetadata, onError }) => {
  const [measuredDuration, setMeasuredDuration] = useState<number>();
  const seconds = measuredDuration ?? duration;
  const objectFit = fit === 'cover' ? 'object-cover' : 'object-contain';
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const videoLink = useSteadyLink(src, shouldLoad);
  const posterLink = useSteadyLink(poster || '', shouldLoad);
  const [posterState, setPosterState] = useState<'missing' | 'loading' | 'ready' | 'failed'>(
    poster ? 'loading' : 'missing'
  );
  const [videoFrameReady, setVideoFrameReady] = useState(false);

  useEffect(() => { setPosterState(posterLink.url ? 'loading' : 'missing'); }, [posterLink.url]);
  useEffect(() => { setMeasuredDuration(undefined); }, [videoLink.url]);
  useEffect(() => { setVideoFrameReady(false); }, [videoLink.url, shouldLoad]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    // Release the file only well past the point where it loads, so a small scroll back does not download it again.
    // Margins apply to the scrolling element itself; the page around it never scrolls.
    const observer = new IntersectionObserver((entries) => {
      if (entries[entries.length - 1].isIntersecting !== shouldLoad) setShouldLoad(!shouldLoad);
    }, { root: element.closest('.pr-gallery-scroll'), rootMargin: shouldLoad ? '1400px' : '350px' });

    observer.observe(element);
    return () => observer.disconnect();
  }, [shouldLoad]);

  useEffect(() => {
    const video = videoRef.current;
    if (!shouldLoad || !video) return;

    let cancelled = false;
    let seekHandler: (() => void) | undefined;

    const revealCurrentFrame = () => {
      if (cancelled || !video.videoWidth || !video.videoHeight) return;
      setVideoFrameReady(true);
    };

    const prepareFirstFrame = () => {
      if (cancelled) return;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const targetTime = duration > 0.2
        ? Math.min(1, Math.max(0.1, duration * 0.1))
        : 0;

      if (targetTime > 0 && Math.abs(video.currentTime - targetTime) > 0.02) {
        seekHandler = revealCurrentFrame;
        video.addEventListener('seeked', seekHandler, { once: true });
        try {
          video.currentTime = targetTime;
        } catch {
          video.removeEventListener('seeked', seekHandler);
          seekHandler = undefined;
          revealCurrentFrame();
        }
      } else {
        revealCurrentFrame();
      }
    };

    video.muted = true;
    video.preload = 'auto';
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) prepareFirstFrame();
    else {
      video.addEventListener('loadeddata', prepareFirstFrame, { once: true });
      // Changing preload after a poster failure is not enough in every mobile
      // browser; explicitly restart loading so loadeddata/seeked can fire.
      video.load();
    }

    return () => {
      cancelled = true;
      video.removeEventListener('loadeddata', prepareFirstFrame);
      if (seekHandler) video.removeEventListener('seeked', seekHandler);
    };
  }, [shouldLoad, videoLink.url]);

  return (
    <div ref={containerRef} className="absolute inset-0">
      <span className="pr-tile-time">
        <Video aria-hidden="true" className="h-3.5 w-3.5" />
        {seconds != null && seconds > 0 && formatPlaybackTime(seconds)}
      </span>
      {shouldLoad ? (
        <>
          <video
            ref={videoRef}
            src={getVideoPreviewSrc(videoLink.url)}
            draggable={false}
            muted
            preload="auto"
            playsInline
            className={`h-full w-full ${objectFit}`}
            onLoadedMetadata={({ currentTarget: video }) => {
              if (Number.isFinite(video.duration) && video.duration > 0) setMeasuredDuration(video.duration);
              onLoadedMetadata?.(video);
            }}
            onError={() => { if (!videoLink.replaceFailed()) onError?.(); }}
          />
          {posterLink.url && posterState !== 'failed' && (
            <img
              src={posterLink.url}
              alt=""
              draggable={false}
              className={`absolute inset-0 h-full w-full ${objectFit} motion-safe:transition-opacity duration-200 ${
                posterState === 'ready' && !videoFrameReady ? 'opacity-100' : 'opacity-0'
              }`}
              loading="lazy"
              decoding="async"
              onLoad={() => setPosterState('ready')}
              onError={() => { if (!posterLink.replaceFailed()) setPosterState('failed'); }}
            />
          )}
          {!videoFrameReady && posterState !== 'ready' && (
            <div className="pointer-events-none absolute inset-0 bg-royal-500/10 motion-safe:animate-pulse" />
          )}
        </>
      ) : (
        <div className="h-full w-full bg-royal-500/10" />
      )}
    </div>
  );
};

const CustomVideoPlayer: React.FC<{
  src: string;
  sourceVideoId: string;
  folderId: string | null;
  onCaptureFrame?: (request: CapturedFrameSaveRequest) => Promise<string>;
  onError?: () => void;
}> = ({ src, sourceVideoId, folderId, onCaptureFrame, onError }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [useNativeControls, setUseNativeControls] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isCapturingFrame, setIsCapturingFrame] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const controlsHideTimerRef = useRef<number | null>(null);
  const captureOperationRef = useRef(0);
  const link = useSteadyLink(src);
  const resumeRef = useRef<{ time: number; playing: boolean } | null>(null);

  useEffect(() => {
    captureOperationRef.current += 1;
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setUseNativeControls(false);
    setControlsVisible(true);
    setIsCapturingFrame(false);
    setCaptureError(null);
    setCaptureNotice(null);
  }, [link.url]);

  const clearControlsHideTimer = () => {
    if (controlsHideTimerRef.current !== null) {
      window.clearTimeout(controlsHideTimerRef.current);
      controlsHideTimerRef.current = null;
    }
  };

  const revealControls = () => {
    clearControlsHideTimer();
    setControlsVisible(true);

    if (videoRef.current && !videoRef.current.paused) {
      controlsHideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        controlsHideTimerRef.current = null;
      }, 1200);
    }
  };

  useEffect(() => {
    clearControlsHideTimer();
    if (isPlaying) {
      controlsHideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        controlsHideTimerRef.current = null;
      }, 700);
    } else {
      setControlsVisible(true);
    }

    return clearControlsHideTimer;
  }, [isPlaying]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleNativeFullscreenStart = () => {
      video.controls = true;
      setUseNativeControls(true);
    };
    const handleNativeFullscreenEnd = () => {
      video.controls = false;
      setUseNativeControls(false);
    };
    const handleFullscreenChange = () => {
      if (document.fullscreenElement === video) {
        handleNativeFullscreenStart();
      } else if (!document.fullscreenElement) {
        handleNativeFullscreenEnd();
      }
    };

    video.addEventListener('webkitbeginfullscreen', handleNativeFullscreenStart);
    video.addEventListener('webkitendfullscreen', handleNativeFullscreenEnd);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      video.removeEventListener('webkitbeginfullscreen', handleNativeFullscreenStart);
      video.removeEventListener('webkitendfullscreen', handleNativeFullscreenEnd);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [src]);

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      try {
        await video.play();
      } catch {
        // Browsers can reject autoplay-style play attempts. The paused state
        // remains visible so the user can tap again.
      }
    } else {
      video.pause();
    }
  };

  const seekBy = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const end = Number.isFinite(video.duration) ? video.duration : duration;
    video.currentTime = Math.max(0, Math.min(end || 0, video.currentTime + seconds));
  };

  const handleSeek = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = value;
    setCurrentTime(value);
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !onCaptureFrame || isCapturingFrame) return;

    revealControls();
    const operation = ++captureOperationRef.current;
    setIsCapturingFrame(true);
    setCaptureError(null);
    setCaptureNotice(null);
    try {
      let frame: CapturedFrame;
      try {
        frame = captureVideoFrame(video);
      } catch (failure) {
        if (!(failure instanceof FrameCaptureError) || failure.code !== 'tainted-video') throw failure;
        // Cross-origin media taints the visible player's canvas even when the
        // server allows CORS. Retry on a separate CORS-annotated element so
        // the visible player keeps its non-CORS fetch mode. The player may
        // still use an older link, so this read takes the newest one.
        frame = await captureFrameFromUrl(src, video.currentTime);
      }
      const filename = buildFrameFilename(sourceVideoId, frame.timestamp);
      await onCaptureFrame({ ...frame, filename, sourceVideoId, folderId });
      if (captureOperationRef.current !== operation) return;
      clearControlsHideTimer();
      setControlsVisible(true);
      setCaptureNotice(`Frame at ${formatPlaybackTime(frame.timestamp)} saved to the gallery.`);
    } catch (failure) {
      if (captureOperationRef.current !== operation) return;
      setCaptureError(getFrameCaptureErrorMessage(failure));
      clearControlsHideTimer();
      setControlsVisible(true);
    } finally {
      if (captureOperationRef.current === operation) setIsCapturingFrame(false);
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted && video.volume === 0) video.volume = 0.5;
    video.muted = !video.muted;
    setIsMuted(video.muted || video.volume === 0);
  };

  const changeVolume = (amount: number) => {
    const video = videoRef.current;
    if (!video) return;
    const nextVolume = Math.max(0, Math.min(1, Number((video.volume + amount).toFixed(1))));
    video.volume = nextVolume;
    video.muted = nextVolume === 0;
    setIsMuted(video.muted);
  };

  const openNativeFullscreen = async () => {
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    }) | null;
    if (!video) return;

    setUseNativeControls(true);
    video.controls = true;
    try {
      if (typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
      } else if (typeof video.requestFullscreen === 'function') {
        await video.requestFullscreen();
      } else if (containerRef.current && typeof containerRef.current.requestFullscreen === 'function') {
        await containerRef.current.requestFullscreen();
      } else {
        throw new Error('Fullscreen is not supported');
      }
    } catch {
      video.controls = false;
      setUseNativeControls(false);
    }
  };

  useEffect(() => {
    const handlePlayerKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, button, [role="button"], [contenteditable="true"]')) return;
      if (target?.closest('[role="dialog"]') || containerRef.current?.closest('[inert]')) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const key = event.key.toLowerCase();
      const isShiftSeek = event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight');
      const isPlayerShortcut = isShiftSeek
        || !event.shiftKey && [' ', 'spacebar', 'arrowup', 'arrowdown', 'j', 'k', 'l', 'm', 'f'].includes(key);
      if (!isPlayerShortcut) return;

      event.preventDefault();
      if (event.repeat && [' ', 'spacebar', 'k', 'm', 'f'].includes(key)) return;

      revealControls();
      if (isShiftSeek) {
        seekBy(event.key === 'ArrowRight' ? 1 : -1);
        return;
      }

      switch (key) {
        case ' ':
        case 'spacebar':
        case 'k':
          void togglePlayback();
          break;
        case 'j':
          seekBy(-5);
          break;
        case 'l':
          seekBy(5);
          break;
        case 'm':
          toggleMute();
          break;
        case 'arrowup':
          changeVolume(0.1);
          break;
        case 'arrowdown':
          changeVolume(-0.1);
          break;
        case 'f':
          void openNativeFullscreen();
          break;
      }
    };

    window.addEventListener('keydown', handlePlayerKeyDown);
    return () => window.removeEventListener('keydown', handlePlayerKeyDown);
  }, [duration]);

  return (
    <div
      ref={containerRef}
      className="pr-detail-player"
      onClick={event => event.stopPropagation()}
      onFocus={revealControls}
      onPointerMove={revealControls}
      onPointerDown={revealControls}
    >
      <video
        ref={videoRef}
        src={getVideoPreviewSrc(link.url)}
        controls={useNativeControls}
        playsInline
        preload="auto"
        className="h-full w-full object-contain"
        onClick={() => {
          if (!useNativeControls) void togglePlayback();
        }}
        aria-label="Video"
        onLoadedMetadata={({ currentTarget: video }) => {
          const resume = resumeRef.current;
          resumeRef.current = null;
          if (resume) {
            video.currentTime = resume.time;
            if (resume.playing) void togglePlayback();
          }
          setDuration(Number.isFinite(video.duration) ? video.duration : 0);
          setCurrentTime(video.currentTime);
        }}
        onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onVolumeChange={(event) => setIsMuted(event.currentTarget.muted || event.currentTarget.volume === 0)}
        onError={({ currentTarget: video }) => {
          // Changing the source pauses and rewinds the player, so remember where it stopped first.
          const position = resumeRef.current ?? { time: video.currentTime, playing: !video.paused };
          if (link.replaceFailed()) resumeRef.current = position;
          else onError?.();
        }}
      />

      {!useNativeControls && (
        <div className="pr-video-hud" data-hidden={!controlsVisible && !isCapturingFrame} role="group" aria-label="Video controls">
          <div className="flex items-center justify-end gap-1.5 px-3 pt-3">
            {onCaptureFrame && (
              <button
                type="button"
                onClick={() => void handleCaptureFrame()}
                disabled={isCapturingFrame}
                aria-label={`Capture frame at ${formatPlaybackTime(currentTime)} and save it to the gallery`}
                title="Save the current video frame as a gallery image"
                className="mr-auto gap-2 px-3 text-xs font-medium disabled:opacity-60"
              >
                {isCapturingFrame ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Camera className="h-4 w-4" />}
                <span>{isCapturingFrame ? 'Capturing frame…' : 'Capture frame'}</span>
                <span className="hidden tabular-nums text-royal-100 lg:inline">{formatPlaybackTime(currentTime)}</span>
              </button>
            )}
            <button type="button" onClick={toggleMute} aria-label={isMuted ? 'Unmute video' : 'Mute video'}>
              {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
            <button type="button" onClick={() => void openNativeFullscreen()} aria-label="Open native fullscreen player">
              <Maximize2 className="h-5 w-5" />
            </button>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button type="button" onClick={() => seekBy(-10)} aria-label="Go back 10 seconds">
              <Rewind className="h-5 w-5" />
            </button>
            <button type="button" className="pr-video-play" onClick={() => void togglePlayback()} aria-label={isPlaying ? 'Pause video' : 'Play video'}>
              {isPlaying ? <Pause className="h-6 w-6 fill-current" /> : <Play className="ml-1 h-6 w-6 fill-current" />}
            </button>
            <button type="button" onClick={() => seekBy(10)} aria-label="Go forward 10 seconds">
              <FastForward className="h-5 w-5" />
            </button>
          </div>
          <div className="pr-video-track">
            {captureError && <p role="alert" className="rounded-xl bg-red-950/95 px-3 py-2 text-red-100">{captureError}</p>}
            {captureNotice && <p role="status" className="rounded-xl bg-emerald-950/95 px-3 py-2 text-emerald-100">{captureNotice}</p>}
            <span>{formatPlaybackTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.01}
              value={Math.min(currentTime, duration || 0)}
              onChange={event => handleSeek(Number(event.target.value))}
              className="h-10 w-full min-w-0 cursor-pointer accent-royal-300"
              aria-label="Video progress"
              aria-valuetext={`${formatPlaybackTime(currentTime)} / ${formatPlaybackTime(duration)}`}
            />
            <span>-{formatPlaybackTime(Math.max(0, duration - currentTime))}</span>
          </div>
        </div>
      )}
    </div>
  );
};


const VariationButton = ({ media, onGenerate }: { media: GeneratedMedia; onGenerate: (media: GeneratedMedia) => void }) => {
  const { preferences, loading, error } = useProviderPreferences();
  const reason = error || (loading ? 'Loading workspace model settings…' : preferences[getActiveImageModel(media.imageModel)] === 'off'
    ? 'Enable the original image model in workspace settings to generate a variation.' : !TEXT_MODEL_OPTIONS.some(option => preferences[option.value] !== 'off')
    ? 'Enable a text model in workspace settings to generate a variation.' : undefined);
  return <>
    <button type="button" disabled={!!reason} onClick={() => onGenerate(media)} title={reason || 'Generate a variation of this image with a slightly different prompt'}
      className="pr-secondary">
      <Shuffle className="h-4 w-4" /> Variation
    </button>
    {reason && <p role="status" className="col-span-full text-xs text-gray-300">{reason}</p>}
  </>;
};

const RecoverImageButton = ({ media, onRecover }: { media: GeneratedMedia; onRecover?: (image: GeneratedMedia) => Promise<void> }) => {
  const [checking, setChecking] = useState(false);
  if (!onRecover || media.imageNotSubmitted || !media.imageModel || !RECOVERABLE_IMAGE_MODELS.includes(media.imageModel)) return null;
  return <button disabled={checking} onClick={async event => {
    event.stopPropagation();
    if (checking) return;
    setChecking(true);
    try { await onRecover(media); } finally { setChecking(false); }
  }} className="pr-primary flex min-h-9 max-w-full flex-wrap items-center justify-center gap-1 px-2 py-1 text-center text-xs font-medium disabled:opacity-60"
    title="Check the saved file and restore it. Does not generate an image or charge for generation.">
    <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'motion-safe:animate-spin' : ''}`} />{checking ? 'Checking saved image…' : 'Recover saved image'}
  </button>;
};

function LastFramePreview({ source }: { source: string }) {
  const [preview, setPreview] = useState<{ source: string; url?: string }>();
  useEffect(() => {
    let active = true;
    refreshMediaAccessUrl(source, false).then(url => { if (active) setPreview({ source, url }); })
      .catch(() => { if (active) setPreview({ source }); });
    return () => { active = false; };
  }, [source]);
  return <figure><figcaption className="mb-1">Last frame</figcaption>
    {preview?.source === source && (preview.url
      ? <img src={preview.url} alt="Generated video’s last frame" className="max-h-64 rounded object-contain" />
      : <span className="text-xs text-gray-400">Last frame unavailable.</span>)}
  </figure>;
}

const FilmstripThumbnail: React.FC<{ src: string }> = ({ src }) => {
  const link = useSteadyLink(src);
  return <img key={link.url} src={link.url} alt="" loading="lazy" decoding="async"
    onError={event => { if (!link.replaceFailed()) event.currentTarget.hidden = true; }} />;
};

export const Gallery: React.FC<GalleryProps> = ({
  onOpenComposer,
  onViewerOpenChange,
  onToggleHistory,
  isHistoryOpen,
  images,
  currentFolderId,
  onFolderSelect,
  selectedImageId,
  onImageSelect,
  onClear,
  onUseAsReference,
  onRecreate,
  onRecoverVideo,
  onRecoverImage,
  onGenerateVariation,
  onEditGenerate,
  onSaveCapturedFrame,
  imageEditTextModel,
  onCancelBrainstorm,
  brainstormReview,
  onDelete,
  onDeleteMultiple,
  onMove,
  onMoveFolder,
  onDeleteFolder,
  onToggleFavorite,
  toasts = [],
  onDismissToast,
  onDismissAllToasts,
  userProfile,
  onSignOut,
  onOpenAdmin,
  onOpenAiSettings,
  spendingStatus = null,
  galleryOwner = null,
  isReadOnly = false,
  isGalleryLoading = false,
  isGalleryIndexLoading = isGalleryLoading,
  galleryLoadError = null,
  onExitAdminGallery,
}) => {
  const onOpenSpending = onOpenAdmin ? () => onOpenAdmin('settings') : onOpenAiSettings;
  // --- State ---
  const [folders, setFolders] = useState<Folder[]>([]);
  const [sharingFolder, setSharingFolder] = useState<Folder | null>(null);
  const [folderLoadError, setFolderLoadError] = useState<string | null>(null);
  const [isFoldersLoading, setIsFoldersLoading] = useState(true);
  const selectedMediaId = selectedImageId;
  const setSelectedMediaId = onImageSelect;
  const selectedMediaIdRef = useRef(selectedMediaId);
  selectedMediaIdRef.current = selectedMediaId;
  const [gridCols, setGridCols] = useState<number>(4);
  const [isMosaic, setIsMosaic] = useState(readGalleryMosaic);
  const chooseMosaic = (mosaic: boolean) => {
    setIsMosaic(mosaic);
    saveGalleryMosaic(mosaic);
  };
  const setGridDensity = (columns: number) => {
    chooseMosaic(false);
    setGridCols(columns);
  };
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isYouTubePreviewOpen, setIsYouTubePreviewOpen] = useState(false);
  const [isDetailsVisible, setIsDetailsVisible] = useState(true);
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  useEffect(() => { setEditingMediaId(null); }, [galleryOwner?.user_id, userProfile?.id]);
  useEffect(() => { setIsYouTubePreviewOpen(false); }, [galleryOwner?.user_id, userProfile?.id]);
  const [searchRevealId, setSearchRevealId] = useState<string | null>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);

  // Pagination State
  const [displayCount, setDisplayCount] = useState(ITEMS_PER_PAGE);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Selection Mode State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [comparisonIds, setComparisonIds] = useState<string[] | null>(null);
  const [comparisonNotice, setComparisonNotice] = useState<string | null>(null);
  const compareButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isSelectionMode || comparisonIds || isSearchOpen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.key.toLowerCase() !== 'c') return;
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return;
      const button = compareButtonRef.current;
      if (!button || button.disabled) return;
      event.preventDefault(); event.stopPropagation(); button.focus({ preventScroll: true }); button.click();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [isSelectionMode, comparisonIds, isSearchOpen]);
  const comparableSelection = useMemo(() => getComparisonSelection(selectedIds, images), [selectedIds, images]);
  const comparisonImages = useMemo(() => getComparisonSelection(comparisonIds || [], images), [comparisonIds, images]);
  const closeComparison = useCallback((message?: string) => {
    setComparisonIds(null);
    setComparisonNotice(message || null);
  }, []);
  const loadComparisonDetails = useCallback((id: string) => getImageById(id, galleryOwner?.user_id), [galleryOwner?.user_id]);
  const refreshComparisonSource = useCallback((media: GeneratedMedia) => refreshMediaAccessUrl(media.url, false), []);
  useEffect(() => {
    if (comparisonIds && comparisonImages.length < 2) closeComparison('Comparison ended: fewer than two available images remain.');
  }, [comparisonIds, comparisonImages.length, closeComparison]);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const [activeDrag, setActiveDrag] = useState<GalleryDragPayload | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const dragPreviewRef = useRef<HTMLElement | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const moveInFlightRef = useRef(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Folder Creation/Edit State
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isSavingFolder, setIsSavingFolder] = useState(false);
  const [folderCreateError, setFolderCreateError] = useState<string | null>(null);
  const [folderRenameError, setFolderRenameError] = useState<string | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const renamingFolderIdRef = useRef(renamingFolderId);
  renamingFolderIdRef.current = renamingFolderId;
  const [savingFolderNameId, setSavingFolderNameId] = useState<string | null>(null);
  const [deletingFolderId, setDeletingFolderId] = useState<string | null>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);
  const createFolderDialogRef = useRef<HTMLDivElement>(null);
  const createFolderOpenerRef = useRef<HTMLElement | null>(null);

  // Move Menu State
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [isDownloadingBatch, setIsDownloadingBatch] = useState(false);
  const [batchDownloadError, setBatchDownloadError] = useState<string | null>(null);
  const galleryAccountRef = useRef('');
  const galleryMountedRef = useMountedRef();
  galleryAccountRef.current = `${userProfile?.id ?? ''}|${galleryOwner?.user_id ?? ''}`;
  useEffect(() => {
    if (isSelectionMode) return;
    setBatchDownloadError(null);
    setLastSelectedId(null);
  }, [isSelectionMode]);
  const moveMenuRef = useRef<HTMLDivElement>(null);
  const moveButtonRef = useRef<HTMLButtonElement>(null);
  const isPhotoDevice = isMobilePhotoDevice();
  const [preparedPhotos, setPreparedPhotos] = useState<File[] | null>(null);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);
  const [isSharingPhotos, setIsSharingPhotos] = useState(false);
  const [photoProgress, setPhotoProgress] = useState({ completed: 0, total: 0 });
  const [photoShareMessage, setPhotoShareMessage] = useState<string | null>(null);
  const [photoShareError, setPhotoShareError] = useState<string | null>(null);
  const photoPreparationRef = useRef<AbortController | null>(null);
  const photoShareInFlightRef = useRef(false);
  const photoSelectionKey = JSON.stringify([galleryOwner?.user_id || 'self', [...selectedIds].sort()]);

  useEffect(() => {
    photoPreparationRef.current?.abort();
    photoPreparationRef.current = null;
    setPreparedPhotos(null);
    setIsPreparingPhotos(false);
    setPhotoShareMessage(null);
    setPhotoShareError(null);
  }, [photoSelectionKey]);

  useEffect(() => () => { photoPreparationRef.current?.abort(); }, []);

  // Media Type Filter
  const [mediaFilter, setMediaFilter] = useState<'all' | 'image' | 'video'>('all');

  // User Menu State
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isGridMenuOpen, setIsGridMenuOpen] = useState(false);
  const [isHelpCenterOpen, setIsHelpCenterOpen] = useState(false);
  const gridMenuRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Links that failed to load, with the media they belong to. A renewed link is a new chance.
  const [brokenLinks, setBrokenLinks] = useState<ReadonlyMap<string, string>>(new Map());
  const [detectedVideoAspectRatios, setDetectedVideoAspectRatios] = useState<Record<string, number>>({});
  const [detectedImageAspectRatios, setDetectedImageAspectRatios] = useState<Record<string, number>>({});
  const viewerSwipeRef = useRef<GallerySwipeStart | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const suppressViewerClickUntilRef = useRef(0);
  const [promptCopied, setPromptCopied] = useState(false);
  const [providerPromptCopied, setProviderPromptCopied] = useState(false);

  // Clear "Copied" badge when the user navigates to a different detail item.
  useEffect(() => {
    setPromptCopied(false);
    setProviderPromptCopied(false);
  }, [selectedImageId]);

  const handleCopyPrompt = useCallback(async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 1500);
    } catch (e) {
      console.warn('Copy to clipboard failed', e);
    }
  }, []);

  const handleCopyProviderPrompt = useCallback(async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setProviderPromptCopied(true);
      setTimeout(() => setProviderPromptCopied(false), 1500);
    } catch (e) {
      console.warn('Copy to clipboard failed', e);
    }
  }, []);

  // Popup Preview State
  const [previewRefImage, setPreviewRefImage] = useState<ReferenceImage | null>(null);
  const previewOpenerRef = useRef<HTMLElement | null>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const openRefPreview = (ref: ReferenceImage, opener: HTMLElement) => { previewOpenerRef.current = opener; setPreviewRefImage(ref); };

  // Notification Panel State
  const [isNotificationPanelOpen, setIsNotificationPanelOpen] = useState(false);
  const isOverlayOpenRef = useRef(false);
  const notificationButtonRef = useRef<HTMLButtonElement>(null);
  const notificationPanelRef = useRef<HTMLDivElement>(null);

  const closeToolbarMenus = useCallback(() => {
    setIsNotificationPanelOpen(false);
    setIsGridMenuOpen(false);
    setIsUserMenuOpen(false);
    setMoveMenuOpen(false);
  }, []);
  const showGallery = () => {
    closeToolbarMenus();
    if (selectedImageId) onImageSelect(null);
  };
  const openUserAction = (action: () => void) => {
    userMenuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    closeToolbarMenus();
    action();
  };
  const openSearch = useCallback(() => {
    closeToolbarMenus();
    setIsSearchOpen(true);
  }, [closeToolbarMenus]);
  const closeSearch = useCallback(() => setIsSearchOpen(false), []);
  const selectSearchResult = useCallback((entry: GallerySearchEntry) => {
    setIsSearchOpen(false);
    setShowFavoritesOnly(false);
    setMediaFilter('all');
    setIsSelectionMode(false);
    setSelectedIds(previous => previous.size ? new Set() : previous);
    setLastSelectedId(null);
    setEditingMediaId(current => current === entry.id ? current : null);
    if (entry.type === 'folder') {
      setSearchRevealId(null);
      onImageSelect(null);
      onFolderSelect(entry.id);
    } else {
      onFolderSelect(entry.media?.folderId || null);
      // Running/failed generations open their gallery card instead of a blank viewer.
      onImageSelect(entry.status === 'completed' && entry.media?.url ? entry.id : null);
      setSearchRevealId(entry.id);
    }
  }, [onFolderSelect, onImageSelect]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
      const commandK = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k';
      const slash = event.key === '/' && !event.metaKey && !event.ctrlKey
        && !(event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      if ((!commandK && !slash) || isSearchOpen || comparisonIds || isYouTubePreviewOpen || isCreatingFolder || isHelpCenterOpen || previewRefImage) return;
      if ((event.target as HTMLElement)?.closest('[role="dialog"]')) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [openSearch, isSearchOpen, comparisonIds, isYouTubePreviewOpen, isCreatingFolder, isHelpCenterOpen, previewRefImage]);

  // Close header menus when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isNotificationPanelOpen &&
        notificationButtonRef.current && !notificationButtonRef.current.contains(target) &&
        notificationPanelRef.current && !notificationPanelRef.current.contains(target)
      ) {
        setIsNotificationPanelOpen(false);
      }
      if (isGridMenuOpen && gridMenuRef.current && !gridMenuRef.current.contains(target)) {
        setIsGridMenuOpen(false);
      }
      if (isUserMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setIsUserMenuOpen(false);
      }
      if (moveMenuOpen && moveMenuRef.current && !moveMenuRef.current.contains(target)) {
        setMoveMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (!moveMenuOpen || isCreatingFolder || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      setMoveMenuOpen(false);
      moveButtonRef.current?.focus();
    };
    // The Move menu and its New Folder dialog sit on top of the header popups, so they get Escape first.
    // So do the viewer and the other overlays: one Escape closes one layer, the topmost first.
    const handlePopupEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !moveMenuOpen && !isCreatingFolder) {
        if (isOverlayOpenRef.current) return;
        if (!isNotificationPanelOpen && !isGridMenuOpen && !isUserMenuOpen) return;
        event.preventDefault();
        if (isNotificationPanelOpen) { setIsNotificationPanelOpen(false); notificationButtonRef.current?.focus(); }
        else if (isGridMenuOpen) { setIsGridMenuOpen(false); gridMenuRef.current?.querySelector('button')?.focus(); }
        else if (isUserMenuOpen) { setIsUserMenuOpen(false); userMenuRef.current?.querySelector('button')?.focus(); }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    document.addEventListener('keydown', handlePopupEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      document.removeEventListener('keydown', handlePopupEscape);
    };
  }, [isGridMenuOpen, isNotificationPanelOpen, isUserMenuOpen, moveMenuOpen, isCreatingFolder]);

  // --- Derived State ---
  const currentFolder = folders.find(f => f.id === currentFolderId);

  // One index serves every folder badge and descendant cost total.
  const folderStats = useMemo(() => {
    const costPerMedia = (m: GeneratedMedia): number => {
      if (m.generationCost && typeof m.generationCost.usd === 'number') return m.generationCost.usd;
      if (m.mediaType === 'video') return 0; // unknown video cost, don't guess
      const model = m.imageModel || DEFAULT_IMAGE_MODEL;
      return estimateImageCost(model, m.resolution, 1, m.aspectRatio, (m.referenceImages?.length || 0) > 0) ?? 0;
    };

    return buildGalleryFolderStats(folders, images, costPerMedia);
  }, [folders, images]);

  // Filter folders
  const visibleFolders = useMemo(() => folders.filter(f => {
    if (showFavoritesOnly) return false; // Don't show folders in Favorites view
    if (currentFolderId === null) return !f.parentId;
    return f.parentId === currentFolderId;
  }), [folders, showFavoritesOnly, currentFolderId]);

  const folderPreviews = useMemo(() => buildFolderPreviewIndex(folders, images), [folders, images]);


  const allVisibleImages = useMemo(() => groupBrainstormImages(images.filter(img => {
    if (mediaFilter !== 'all') {
      const type = img.mediaType || 'image';
      if (type !== mediaFilter) return false;
    }

    if (showFavoritesOnly) {
      if (currentFolderId === null) {
        return img.isFavorite;
      } else {
        return img.isFavorite && img.folderId === currentFolderId;
      }
    }

    const imgFolderId = img.folderId || null;
    return imgFolderId === currentFolderId;
  })), [images, showFavoritesOnly, currentFolderId, mediaFilter]);

  // Paginated images for display
  const visibleImages = useMemo(() =>
    allVisibleImages.slice(0, displayCount),
    [allVisibleImages, displayCount]
  );

  const hasMoreImages = displayCount < allVisibleImages.length;

  const { selectedMedia, loadingDetails, detailsUnavailable, retryDetails } = useGalleryMediaDetails(images, selectedMediaId, galleryOwner?.user_id, userProfile?.id);
  const isViewerOpen = Boolean(selectedMedia && !selectedMedia.isLoading && !isSelectionMode);
  React.useLayoutEffect(() => {
    onViewerOpenChange?.(isViewerOpen);
    return () => onViewerOpenChange?.(false);
  }, [isViewerOpen, onViewerOpenChange]);
  isOverlayOpenRef.current = Boolean(isViewerOpen || comparisonIds || isSearchOpen || isYouTubePreviewOpen || isHelpCenterOpen || previewRefImage || sharingFolder);
  const museMode = getGalleryMuseMode(selectedMedia);
  const selectedProvider = selectedMedia?.generationProvider ?? (museMode ? 'fal' : undefined);
  const selectedVideoCost = selectedMedia?.generationCost ?? (museMode && selectedMedia && selectedMedia.status !== 'failed'
    ? estimateMuseVideo2Cost({ museVideo2Mode: museMode, videoDuration: selectedMedia.videoDuration ?? 5, referenceVideos: selectedMedia.referenceVideos || [] })
    : null);
  const imageGenerationPrompt = selectedMedia?.mediaType !== 'video' ? selectedMedia?.imageGenerationPrompt : undefined;
  const selectedPrompt = imageGenerationPrompt || readReferencePrompt(selectedMedia?.prompt || '', selectedMedia?.referenceImages);
  const selectedEditSourceReference = selectedMedia && !museMode ? getRecordedEditSourceReference(selectedMedia) : undefined;
  // Muse prompt numbers refer to submitted slots, including any missing previews.
  const selectedReferenceImages = museMode && selectedMedia ? getVideoReferenceImages(selectedMedia)
    : (selectedMedia?.referenceImages || []).filter(reference =>
      reference.data && (selectedMedia?.mediaType !== 'image' || reference !== selectedEditSourceReference)
    );
  const selectedGenerationTime = selectedMedia ? getRecordedGenerationTime(selectedMedia) : undefined;
  // An open editor reports and retries its own source; a card that fails behind it must not close it.
  const canEditSelectedMedia = Boolean(onEditGenerate && !isReadOnly && selectedMedia && isComparableImage(selectedMedia) && (editingMediaId === selectedMediaId || !brokenLinks.has(selectedMedia.url)));
  const isEditingSelectedMedia = canEditSelectedMedia && editingMediaId === selectedMediaId;
  const savedEditSource = useSavedImageEditSource(!isEditingSelectedMedia ? selectedMedia : null, images, galleryOwner?.user_id, userProfile?.id);
  // A stacked mobile details pane must scroll below the complete image instead
  // of shrinking its zoom stage and clipping a square or portrait to a strip.
  const detailViewerLayout = isEditingSelectedMedia
    ? 'flex-none md:flex-1 overflow-visible md:overflow-y-auto min-h-0'
    : `${savedEditSource.source || (isDetailsVisible && selectedMedia?.mediaType === 'image') ? 'flex-none md:flex-1' : 'flex-1'} justify-center overflow-hidden ${selectedMedia?.mediaType === 'video' ? 'min-h-[40vh]' : 'min-h-0'}`;
  const normalDetailImage = selectedMedia?.mediaType === 'image' && !isEditingSelectedMedia ? (
    <DetailImage key={selectedMedia.id} src={selectedMedia.url} fallbackSrc={selectedMedia.thumbnailUrl} alt={readReferencePrompt(selectedMedia.prompt || '', selectedMedia.referenceImages)}
      className={`pr-detail-original h-auto w-auto shrink-0 max-w-full object-contain md:max-h-full ${isDetailsVisible ? 'max-h-[52dvh]' : 'max-h-full'}`}
      onClick={event => event.stopPropagation()} />
  ) : null;
  useEffect(() => {
    if (!selectedMedia || !isComparableImage(selectedMedia)) setIsYouTubePreviewOpen(false);
  }, [selectedMedia]);
  const lastPositionRef = useRef<{ id: string; index: number } | null>(null);
  const navigableImages = useMemo(() => {
    const items = getNavigableGalleryMedia(allVisibleImages);
    const last = lastPositionRef.current;
    if (!last || last.id !== selectedMediaId || items.some(item => item.id === last.id)) return items;
    // Un-favoriting the open item takes it out of Favorites, not out of the row being browsed.
    return [...items.slice(0, last.index), ...getNavigableGalleryMedia(images.filter(item => item.id === last.id)), ...items.slice(last.index)];
  }, [allVisibleImages, images, selectedMediaId]);
  const previewImages = useMemo(() => navigableImages.filter(isComparableImage), [navigableImages]);
  const previewIndex = previewImages.findIndex(img => img.id === selectedMediaId);
  const selectedIndex = navigableImages.findIndex(img => img.id === selectedMediaId);
  if (selectedMediaId && selectedIndex >= 0) lastPositionRef.current = { id: selectedMediaId, index: selectedIndex };
  const selectedPersonGroups = useMemo(() => museMode ? [] : getPersonGroups(selectedMedia?.referenceImages || []), [museMode, selectedMedia?.referenceImages]);
  const selectedReferenceVideos = useMemo(() => {
    const videos = selectedMedia?.referenceVideos || [];
    return museMode ? videos : videos.filter(ref => ref.url);
  }, [museMode, selectedMedia?.referenceVideos]);
  const selectedReferenceAudios = useMemo(() => {
    const audios = selectedMedia?.referenceAudios || [];
    return museMode ? audios : audios.filter(ref => ref.url);
  }, [museMode, selectedMedia?.referenceAudios]);

  // --- Effects ---
  const folderRequestRef = useRef(0);
  const refreshFolders = useCallback(() => {
    const request = ++folderRequestRef.current;
    setFolderLoadError(null);
    setIsFoldersLoading(true);
    getFolders(galleryOwner?.user_id)
      .then(items => { if (folderRequestRef.current === request) setFolders(items); })
      .catch((error: any) => {
        if (folderRequestRef.current !== request) return;
        console.error('Failed to load gallery folders:', error);
        setFolders([]);
        setFolderLoadError(error?.message || 'Folders could not be loaded.');
      })
      .finally(() => { if (folderRequestRef.current === request) setIsFoldersLoading(false); });
  }, [galleryOwner?.user_id]);

  useEffect(() => {
    refreshFolders();
    return () => { folderRequestRef.current++; };
  }, [refreshFolders]);

  // Reset pagination when folder changes
  useEffect(() => {
    setDisplayCount(ITEMS_PER_PAGE);
  }, [currentFolderId, showFavoritesOnly]);

  useEffect(() => {
    if (!searchRevealId) return;
    const index = allVisibleImages.findIndex(item => item.id === searchRevealId);
    if (index < 0) { setSearchRevealId(null); return; }
    setDisplayCount(count => Math.max(count, index + 1));
    const frame = requestAnimationFrame(() => {
      const card = scrollContainerRef.current?.querySelector(`[data-gallery-media-id="${CSS.escape(searchRevealId)}"]`);
      if (card) { card.scrollIntoView({ block: 'center' }); setSearchRevealId(null); }
    });
    return () => cancelAnimationFrame(frame);
  }, [searchRevealId, allVisibleImages, displayCount]);

  // Infinite scroll handler
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;

      if (distanceFromBottom < LOAD_MORE_THRESHOLD && hasMoreImages) {
        setDisplayCount(prev => Math.min(prev + ITEMS_PER_PAGE, allVisibleImages.length));
      }
    };

    container.addEventListener('scroll', handleScroll);
    // A page that does not fill the view cannot scroll, so also check after
    // each render of more items, a column change and a window resize.
    handleScroll();
    window.addEventListener('resize', handleScroll);
    // Content that grows or shrinks later (another folder, loaded cards) changes whether it fills the view.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(handleScroll);
    for (const child of Array.from(container.children) as Element[]) resize?.observe(child);
    return () => {
      container.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      resize?.disconnect();
    };
  }, [hasMoreImages, allVisibleImages, displayCount, gridCols]);

  useEffect(() => {
    setComparisonIds(null);
    setComparisonNotice(null);
    setBatchDownloadError(null);
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    setIsSearchOpen(false);
    setSearchRevealId(null);
  }, [galleryOwner?.user_id, userProfile?.id]);

  useEffect(() => {
    if (!isReadOnly) return;
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    setIsCreatingFolder(false);
    setFolderCreateError(null);
    setRenamingFolderId(null);
    setMoveMenuOpen(false);
  }, [isReadOnly, galleryOwner?.user_id]);

  useEffect(() => {
    if (!isCreatingFolder) return;

    const focusFrame = window.requestAnimationFrame(() => newFolderInputRef.current?.focus());
    const handleModalKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingFolder) {
        setIsCreatingFolder(false);
        createFolderOpenerRef.current?.focus({ preventScroll: true });
        setNewFolderName("");
        setFolderCreateError(null);
        return;
      }

      if (event.key === 'Tab' && createFolderDialogRef.current) {
        const focusableElements = Array.from(
          createFolderDialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')
        ) as HTMLElement[];
        if (focusableElements.length === 0) return;
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        if (event.shiftKey && document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        } else if (!event.shiftKey && document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    };

    window.addEventListener('keydown', handleModalKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', handleModalKeyDown);
    };
  }, [isCreatingFolder, isSavingFolder]);

  useEffect(() => {
    if (selectedIds.size === 0) return;

    const validImageIds = new Set(images.map(image => image.id));
    const nextSelectedIds = new Set(Array.from(selectedIds).filter(id => validImageIds.has(id)));

    if (nextSelectedIds.size === selectedIds.size) return;

    setSelectedIds(nextSelectedIds);

    if (lastSelectedId && !validImageIds.has(lastSelectedId)) {
      setLastSelectedId(null);
    }

    if (nextSelectedIds.size === 0) {
      setIsSelectionMode(false);
    }
  }, [images, lastSelectedId, selectedIds]);

  // Track broken links and clean up stale entries
  const handleMediaBroken = useCallback((media: GeneratedMedia) => {
    setBrokenLinks(prev => prev.has(media.url) ? prev : new Map(prev).set(media.url, media.id));
  }, []);

  const handleRecoverBrokenVideo = useCallback((media: GeneratedMedia) => {
    setBrokenLinks(prev => new Map([...prev].filter(([, id]) => id !== media.id)));
    onRecoverVideo?.(media);
  }, [onRecoverVideo]);

  // Broken only means that this link failed; the file itself can be fine.
  const handleRemoveBroken = (media: GeneratedMedia): boolean => {
    if (!confirm(describeBatchDelete([media.id], images))) return false;
    onDelete(media);
    return true;
  };

  useEffect(() => {
    if (brokenLinks.size === 0) return;
    const currentIds = new Set(images.map(img => img.id));
    const nextBroken = new Map([...brokenLinks].filter(([, id]) => currentIds.has(id)));
    if (nextBroken.size !== brokenLinks.size) {
      setBrokenLinks(nextBroken);
    }
  }, [images, brokenLinks]);

  // --- Navigation Logic ---
  const handleNavigate = useCallback((direction: number, stillsOnly = false) => {
    if (!selectedMediaId) return;
    const candidates = stillsOnly ? previewImages : navigableImages;
    const currentIndex = candidates.findIndex(img => img.id === selectedMediaId);
    if (currentIndex === -1) return;
    const next = candidates[currentIndex + direction];
    if (!next) return;
    // Viewer navigation is not limited to the grid's current 48-item page.
    const gridIndex = allVisibleImages.findIndex(img => img.id === next.id);
    setDisplayCount(count => Math.max(count, Math.ceil((gridIndex + 1) / ITEMS_PER_PAGE) * ITEMS_PER_PAGE));
    setSelectedMediaId(next.id);
  }, [selectedMediaId, navigableImages, previewImages, allVisibleImages, setSelectedMediaId]);

  const resetViewerPull = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.style.transition = 'transform 160ms ease-out, opacity 160ms ease-out';
    viewer.style.removeProperty('--gallery-pull-y');
    viewer.style.removeProperty('--gallery-pull-opacity');
  };

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || isEditingSelectedMedia || selectedMedia?.mediaType === 'video') return;
    // React's touchmove listener is passive. Veto only a downward image pull
    // before Safari takes it over as scrolling; upward scrolling and pinch
    // zoom retain their normal browser behavior. No listener on Details.
    const preventPullScroll = (event: TouchEvent) => {
      const start = viewerSwipeRef.current;
      const touch = event.touches[0];
      if (!start?.canDismiss || start.cancelled || start.axis === 'horizontal' || !touch || event.touches.length !== 1 || (window.visualViewport?.scale || 1) > 1.01) return;
      const dy = touch.clientY - start.y, dx = touch.clientX - start.x;
      if (dy > 0 && dy > Math.abs(dx) * 1.5 && event.cancelable) event.preventDefault();
    };
    viewer.addEventListener('touchmove', preventPullScroll, { passive: false });
    return () => { viewer.removeEventListener('touchmove', preventPullScroll); viewerSwipeRef.current = null; };
  }, [selectedMedia?.id, selectedMedia?.isLoading, selectedMedia?.mediaType, isEditingSelectedMedia, comparisonIds, isSelectionMode]);

  // Search covers the viewer without closing it, so an edit, a zoom and a playback position are still there afterwards.
  useEffect(() => {
    const viewer = viewerRef.current?.closest<HTMLElement>('.pr-detail');
    if (!viewer) return;
    if (isSearchOpen) viewer.querySelectorAll<HTMLMediaElement>('video, audio').forEach(media => media.pause());
    // Choosing a result can remove the control that had focus before Search opened.
    else if (document.activeElement === document.body) viewer.focus({ preventScroll: true });
  }, [isSearchOpen]);

  const handleViewerTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    resetViewerPull();
    const target = event.target as HTMLElement;
    const width = window.innerWidth;
    const touch = event.touches[0];
    if (isEditingSelectedMedia || selectedMedia?.mediaType === 'video' || event.touches.length !== 1 ||
      (window.visualViewport?.scale || 1) > 1.01 ||
      target.closest('button, a, input, textarea, select, video, [role="button"], [role="slider"], [data-image-edit-comparison] .cmp-stage') ||
      !touch || touch.clientX < 24 || touch.clientX > width - 24) {
      viewerSwipeRef.current = null;
      return;
    }
    const imageStage = target.closest<HTMLElement>('[data-gallery-image-zoom]');
    if (imageStage && Number(imageStage.getAttribute('data-gallery-image-zoom')) > 1.01) { viewerSwipeRef.current = null; return; }
    viewerSwipeRef.current = { x: touch.clientX, y: touch.clientY, startedAt: Date.now(), viewportWidth: width, cancelled: false, canDismiss: Boolean(imageStage) };
  };

  const handleViewerTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = viewerSwipeRef.current;
    if (!start) return;
    if (event.touches.length !== 1 || (window.visualViewport?.scale || 1) > 1.01) {
      start.cancelled = true;
      resetViewerPull();
      return;
    }
    const touch = event.touches[0];
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 12) start.axis = Math.abs(dy) > Math.abs(dx) ? 'vertical' : 'horizontal';
    if (start.axis === 'vertical' && start.canDismiss && dy > 0 && dy > Math.abs(dx) * 1.5) {
      const viewer = viewerRef.current;
      if (viewer) {
        // Transient movement stays in DOM/ref state, so a drag does not rerender
        // the gallery grid on every touch event.
        viewer.style.transition = 'none';
        viewer.style.setProperty('--gallery-pull-y', `${Math.min(dy * .85, 280)}px`);
        viewer.style.setProperty('--gallery-pull-opacity', String(Math.max(.45, 1 - dy / 600)));
      }
    } else if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
      start.cancelled = true;
      resetViewerPull();
    }
  };

  const handleViewerTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = viewerSwipeRef.current;
    viewerSwipeRef.current = null;
    resetViewerPull();
    const touch = event.changedTouches[0];
    if (!touch || event.touches.length > 0) return;
    const endpoint = {
      x: touch.clientX, y: touch.clientY, endedAt: Date.now(), scale: window.visualViewport?.scale,
    };
    if (isGalleryDismissSwipe(start, endpoint)) {
      event.preventDefault(); event.stopPropagation();
      suppressViewerClickUntilRef.current = Date.now() + 500;
      setSelectedMediaId(null);
      return;
    }
    const direction = getGallerySwipeDirection(start, endpoint);
    if (!direction) return;
    // iOS may synthesize a click after a swipe; it must not close the viewer.
    suppressViewerClickUntilRef.current = Date.now() + 500;
    handleNavigate(direction);
  };

  useEffect(() => {
    if (!selectedMedia || selectedMedia.isLoading || isSelectionMode || comparisonIds || isSearchOpen || isYouTubePreviewOpen || isHelpCenterOpen || previewRefImage || (!isReadOnly && (isCreatingFolder || sharingFolder))) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.isComposing || target?.closest('dialog, [role="dialog"], [role="listbox"], [role="menu"]')) return;
      const isTextTarget = target?.closest('input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])');
      if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'b') {
        if (isTextTarget || e.repeat) return;
        e.preventDefault();
        setIsDetailsVisible(visible => !visible);
        return;
      }
      const isInteractiveTarget = isTextTarget || target?.closest('[data-gallery-image-editor], [role="slider"], [data-image-edit-comparison] .cmp-stage')
        || (target?.closest('button') && !target.closest('[data-gallery-viewer-toolbar], [data-image-edit-comparison] [role="switch"]'));
      if (isInteractiveTarget && e.key !== 'Escape') return;
      if (isEditingSelectedMedia) {
        // Leaving this image would discard the edit; Escape only leaves the editor, as it does inside it.
        if (e.key === 'Escape') setEditingMediaId(null);
      } else if (e.key === 'ArrowLeft' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        handleNavigate(-1);
      } else if (e.key === 'ArrowRight' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        handleNavigate(1);
      } else if (e.key === 'Escape') {
        setSelectedMediaId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedMedia?.id, selectedMedia?.isLoading, isEditingSelectedMedia, handleNavigate, isSelectionMode, comparisonIds, isSearchOpen, isYouTubePreviewOpen, isCreatingFolder, isHelpCenterOpen, previewRefImage, sharingFolder, isReadOnly]);

  useEffect(() => {
    if (!previewRefImage) return;
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setPreviewRefImage(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      const opener = previewOpenerRef.current;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [previewRefImage]);

  const lastViewedMediaId = useRef<string | null>(null);
  useEffect(() => {
    if (selectedMediaId) {
      lastViewedMediaId.current = selectedMediaId;
      return;
    }
    const id = lastViewedMediaId.current;
    lastViewedMediaId.current = null;
    // Closing the viewer removes the focused element; anything focused since then keeps focus.
    if (!id || document.activeElement !== document.body) return;
    scrollContainerRef.current?.querySelector<HTMLElement>(`[data-gallery-media-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }, [selectedMediaId]);

  // --- Actions ---

  const openCreateFolderModal = (event: React.MouseEvent<HTMLElement>) => {
    if (isReadOnly) return;
    setNewFolderName("");
    setFolderCreateError(null);
    setRenamingFolderId(null);
    setIsNotificationPanelOpen(false);
    setIsGridMenuOpen(false);
    setIsUserMenuOpen(false);
    // The button itself: Safari does not focus a clicked button, so document.activeElement could be elsewhere.
    createFolderOpenerRef.current = event.currentTarget;
    setIsCreatingFolder(true);
  };

  const closeCreateFolderModal = () => {
    if (isSavingFolder) return;
    setIsCreatingFolder(false);
    createFolderOpenerRef.current?.focus({ preventScroll: true });
    setNewFolderName("");
    setFolderCreateError(null);
  };

  const handleCreateFolder = async () => {
    if (isReadOnly || isSavingFolder) return;
    const folderName = newFolderName.trim();
    if (!folderName) return;
    const newFolder: Folder = {
      id: `folder-${Date.now()}`,
      name: folderName,
      createdAt: Date.now(),
      parentId: currentFolderId
    };
    setIsSavingFolder(true);
    setFolderCreateError(null);
    try {
      await saveFolder(newFolder);
      setFolders(prev => [newFolder, ...prev]);
      setNewFolderName("");
      setIsCreatingFolder(false);
      createFolderOpenerRef.current?.focus({ preventScroll: true });
    } catch (error: any) {
      setFolderCreateError(error?.message || 'The folder could not be created. Please try again.');
    } finally {
      setIsSavingFolder(false);
    }
  };

  const closeRenameFolder = () => {
    setRenamingFolderId(null);
    setFolderRenameError(null);
  };

  const handleRenameFolder = async () => {
    const id = renamingFolderId, name = newFolderName.trim();
    if (isReadOnly || !id || !name || savingFolderNameId === id) return;
    setSavingFolderNameId(id);
    setFolderRenameError(null);
    // The form may already show another folder when this one is saved.
    try {
      await renameFolder(id, name);
      setFolders(prev => prev.map(f => f.id === id ? { ...f, name } : f));
      if (renamingFolderIdRef.current === id) closeRenameFolder();
    } catch (error) {
      // Keep the form open with the typed name; the old name is still saved.
      if (renamingFolderIdRef.current === id) setFolderRenameError(error instanceof Error && error.message || 'The folder could not be renamed. Please try again.');
    } finally {
      setSavingFolderNameId(current => current === id ? null : current);
    }
  };

  // Until everything is loaded, a folder can hold more than its count shows.
  const areFolderCountsKnown = !isGalleryIndexLoading && !galleryLoadError && !folderLoadError;

  const handleDeleteFolder = async (folder: Folder) => {
    if (isReadOnly || deletingFolderId) return;

    const subtreeIds = new Set<string>([folder.id]);
    let foundDescendant = true;
    while (foundDescendant) {
      foundDescendant = false;
      folders.forEach(candidate => {
        if (candidate.parentId && subtreeIds.has(candidate.parentId) && !subtreeIds.has(candidate.id)) {
          subtreeIds.add(candidate.id);
          foundDescendant = true;
        }
      });
    }

    const mediaCount = images.filter(media => media.folderId && subtreeIds.has(media.folderId)).length;
    const childFolderCount = Math.max(0, subtreeIds.size - 1);
    const details = !areFolderCountsKnown || isFoldersLoading ? 'everything inside it' : [
      mediaCount > 0 ? `${mediaCount} item${mediaCount === 1 ? '' : 's'}` : null,
      childFolderCount > 0 ? `${childFolderCount} subfolder${childFolderCount === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(' and ');
    const message = `Delete “${folder.name}” permanently?${details ? ` This also deletes ${details}.` : ''} This cannot be undone.`;
    if (!confirm(message)) return;

    setDeletingFolderId(folder.id);
    try {
      const result = await onDeleteFolder(folder.id);
      const deletedFolderIds = new Set(result.folderIds);
      setFolders(prev => prev.filter(item => !deletedFolderIds.has(item.id)));
      if (currentFolderId && deletedFolderIds.has(currentFolderId)) {
        onFolderSelect(currentFolder?.parentId || null);
      }
    } finally {
      setDeletingFolderId(null);
    }
  };

  // --- Drag & Drop Logic ---

  const clearDragState = () => {
    setActiveDrag(null);
    setDragOverTarget(null);
    dragPreviewRef.current?.remove();
    dragPreviewRef.current = null;
  };

  useEffect(() => () => dragPreviewRef.current?.remove(), []);

  const handleDragStart = (e: React.DragEvent, type: 'image' | 'folder', id: string, mediaObj?: GeneratedMedia) => {
    if (isReadOnly || moveInFlightRef.current) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    const ids = type === 'image' ? getDraggedMediaIds(id, isSelectionMode, selectedIds, images) : [];
    if (type === 'image' && ids.length === 0) {
      e.preventDefault();
      return;
    }
    setMoveError(null);
    setActiveDrag(type === 'image' ? { type, ids } : { type, id });
    e.dataTransfer.setData(GALLERY_DRAG_TYPE, type);
    e.dataTransfer.setData(GALLERY_DRAG_ID, id);
    if (type === 'image') {
      e.dataTransfer.setData(GALLERY_DRAG_MEDIA_IDS, JSON.stringify(ids));
      e.dataTransfer.setData('application/nanogen-image-id', id);
      // A batch is a folder move, not a single reference. Preserve the existing
      // reference-drag contract only for an actual single-media drag.
      if (mediaObj && ids.length === 1) {
        e.dataTransfer.setData('application/nanogen-media', JSON.stringify(mediaObj));
      }
    } else {
      e.dataTransfer.setData('application/nanogen-folder-id', id);
    }
    e.dataTransfer.effectAllowed = 'move';
    const target = e.currentTarget as HTMLElement;
    if (ids.length > 1) {
      const preview = document.createElement('div');
      preview.textContent = `${ids.length} selected items`;
      Object.assign(preview.style, {
        position: 'fixed', top: '-1000px', left: '-1000px', padding: '14px 20px',
        borderRadius: '12px', background: '#2455e6', color: '#fff',
        font: '600 14px system-ui', boxShadow: '0 8px 28px #0006',
      });
      dragPreviewRef.current?.remove();
      dragPreviewRef.current = preview;
      document.body.appendChild(preview);
      e.dataTransfer.setDragImage(preview, 30, 24);
    } else {
      e.dataTransfer.setDragImage(target, target.offsetWidth / 2, target.offsetHeight / 2);
    }
  };

  const canDropIntoFolder = (payload: GalleryDragPayload, targetFolderId: string | null) => {
    if (targetFolderId && !folders.some(folder => folder.id === targetFolderId)) return false;
    return payload.type === 'image'
      ? getMediaIdsForMove(payload.ids, targetFolderId, images).length > 0
      : !!onMoveFolder && canMoveGalleryFolder(payload.id, targetFolderId, folders);
  };

  const handleFolderDragOver = (e: React.DragEvent, targetFolderId: string | null, targetKey: string) => {
    if (!e.dataTransfer.types.includes(GALLERY_DRAG_TYPE)) return;
    e.stopPropagation();
    if (isReadOnly || moveInFlightRef.current || (activeDrag && !canDropIntoFolder(activeDrag, targetFolderId))) {
      e.dataTransfer.dropEffect = 'none';
      setDragOverTarget(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverTarget(targetKey);
  };

  const handleFolderDragLeave = (e: React.DragEvent) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setDragOverTarget(null);
  };

  /** Deselect only what an action finished with; the selection may have changed while it ran. */
  const finishSelection = (ids: string[]) => {
    const remaining = new Set<string>(selectedIdsRef.current);
    ids.forEach(id => remaining.delete(id));
    if (remaining.size === selectedIdsRef.current.size) return;
    setSelectedIds(remaining);
    if (remaining.size === 0) setIsSelectionMode(false);
    setLastSelectedId(previous => previous && ids.includes(previous) ? null : previous);
  };

  const moveMedia = async (requestedIds: string[], targetFolderId: string | null) => {
    if (isReadOnly || moveInFlightRef.current) return;
    if (targetFolderId && !folders.some(folder => folder.id === targetFolderId)) return;
    const ids = getMediaIdsForMove(requestedIds, targetFolderId, images);
    if (ids.length === 0) return;

    moveInFlightRef.current = true;
    setIsMoving(true);
    setMoveError(null);
    try {
      await onMove(ids, targetFolderId);
      // Only clear the media that actually moved, after persistence succeeds.
      // Cancelled/no-op/failed drags leave the current selection untouched.
      finishSelection(ids);
      setMoveMenuOpen(false);
    } catch (error) {
      console.error('Gallery move failed:', error);
      setMoveError('Could not move the media. Your selection has been kept; please try again.');
    } finally {
      moveInFlightRef.current = false;
      setIsMoving(false);
    }
  };

  const handleFolderDrop = async (e: React.DragEvent, targetFolderId: string | null) => {
    if (!e.dataTransfer.types.includes(GALLERY_DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    const payload = readGalleryDragPayload(e.dataTransfer);
    clearDragState();
    if (isReadOnly || moveInFlightRef.current || !payload || !canDropIntoFolder(payload, targetFolderId)) return;

    if (payload.type === 'image') {
      await moveMedia(payload.ids, targetFolderId);
    } else if (onMoveFolder) {
      const folder = folders.find(item => item.id === payload.id)!;
      moveInFlightRef.current = true;
      setIsMoving(true);
      setMoveError(null);
      setFolders(prev => prev.map(item => item.id === payload.id ? { ...item, parentId: targetFolderId } : item));
      try {
        await onMoveFolder(payload.id, targetFolderId);
      } catch (error) {
        console.error('Gallery folder move failed:', error);
        setFolders(prev => prev.map(item => item.id === payload.id && item.parentId === targetFolderId
          ? { ...item, parentId: folder.parentId }
          : item));
        setMoveError('Could not move the folder. Please try again.');
      } finally {
        moveInFlightRef.current = false;
        setIsMoving(false);
      }
    }
  };

  const toggleSelection = (id: string, multiSelect: boolean) => {
    const newSet = new Set(selectedIds);

    if (multiSelect && lastSelectedId) {
      // Shift+click: select all images between lastSelectedId and current id.
      // A running generation cannot be selected, or deselected, by hand.
      const allIds = visibleImages.filter(img => !img.isLoading).map(img => img.id);
      const lastIndex = allIds.indexOf(lastSelectedId);
      const currentIndex = allIds.indexOf(id);

      if (lastIndex !== -1 && currentIndex !== -1) {
        const startIndex = Math.min(lastIndex, currentIndex);
        const endIndex = Math.max(lastIndex, currentIndex);

        // Add all images between start and end (inclusive)
        for (let i = startIndex; i <= endIndex; i++) {
          newSet.add(allIds[i]);
        }
      } else {
        newSet.add(id);
      }
    } else {
      // Normal click: toggle single selection
      if (newSet.has(id)) newSet.delete(id);
      else newSet.add(id);
    }

    setSelectedIds(newSet);
    setLastSelectedId(id);
  };

  const handlePreparePhotos = async () => {
    if (!selectedIds.size || photoPreparationRef.current || photoShareInFlightRef.current) return;
    const controller = new AbortController();
    photoPreparationRef.current = controller;
    setIsPreparingPhotos(true);
    setPhotoShareError(null);
    setPhotoShareMessage(null);
    setPreparedPhotos(null);
    const selection = Array.from(selectedIds).map(id => images.find(media => media.id === id));
    try {
      if (selection.some(media => !media)) throw new Error('Some selected photos are no longer available. Select them again.');
      const files = await preparePhotosForSharing(selection as GeneratedMedia[], {
        signal: controller.signal,
        onProgress: (completed, total) => {
          if (!controller.signal.aborted) setPhotoProgress({ completed, total });
        },
      });
      if (!controller.signal.aborted) setPreparedPhotos(files);
    } catch (error) {
      if (!controller.signal.aborted) setPhotoShareError(error instanceof Error ? error.message : 'Photos could not be prepared. Please try again.');
    } finally {
      if (photoPreparationRef.current === controller) {
        photoPreparationRef.current = null;
        setIsPreparingPhotos(false);
      }
    }
  };

  const handleSharePhotos = () => {
    if (!preparedPhotos?.length || photoShareInFlightRef.current) return;
    photoShareInFlightRef.current = true;
    setIsSharingPhotos(true);
    setPhotoShareError(null);
    setPhotoShareMessage(null);
    // The native call happens in this tap, with no asynchronous preparation first.
    sharePreparedPhotos(preparedPhotos)
      .then(result => setPhotoShareMessage(result === 'cancelled'
        ? 'Sharing cancelled. Your photos are still selected.'
        : 'Share sheet closed. Your photos remain selected.'))
      .catch(error => setPhotoShareError(error instanceof Error ? error.message : 'The share sheet could not be opened. Try again.'))
      .finally(() => { photoShareInFlightRef.current = false; setIsSharingPhotos(false); });
  };

  const handleBatchDownload = async () => {
    if (selectedIds.size === 0) return;
    setIsDownloadingBatch(true);
    setBatchDownloadError(null);
    try {
      const ids: string[] = Array.from(selectedIds);
      // The manifest carries prompts and references, so a ZIP built for one
      // account or gallery must never be saved after a switch to another. The
      // key is pinned at the click, synchronously, from the state the gallery
      // itself resets on a switch; no network lookup can race or fail here.
      const startedFor = galleryAccountRef.current;
      // Grid records omit reference_images; the manifest needs the full row.
      // requireRemote: a record missing remotely must not be read from this browser's
      // own cache, which may hold another account's row; the index record is the fallback.
      const manifestMedia = await loadManifestMedia(ids, images, id => getImageById(id, galleryOwner?.user_id, { requireRemote: true }));
      const { files, failed } = await collectBatchDownload(ids, manifestMedia.map(entry => entry.media), undefined, url => refreshMediaAccessUrl(url, false));
      if (failed) setBatchDownloadError(describeBatchDownloadFailure(failed, selectedIds.size));
      if (!files.length) return;
      const zip = new JSZip();
      for (const file of files) zip.file(file.name, file.blob);
      zip.file('manifest.json', buildBatchManifest(ids, manifestMedia, files));
      const content = await zip.generateAsync({ type: "blob" });
      // The account switch already reset the gallery and its selection bar, so
      // there is nowhere to report this; the new account's gallery is the feedback.
      // An account switch remounts the whole workspace, so this handler may belong to
      // an unmounted Gallery whose account ref is never updated again.
      if (!galleryMountedRef.current || galleryAccountRef.current !== startedFor) return;
      const url = window.URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      link.download = `banana-batch-${Date.now()}.zip`;
      link.click();
      window.URL.revokeObjectURL(url);
      if (failed) return;
      finishSelection(ids);
    } catch (e) {
      console.error("Batch download failed", e);
      setBatchDownloadError('The ZIP could not be created. Try again.');
    } finally {
      setIsDownloadingBatch(false);
    }
  };

  const handleBatchMove = async (targetFolderId: string | null) => {
    await moveMedia(Array.from(selectedIds), targetFolderId);
  };

  const handleBatchDelete = async () => {
    if (isReadOnly) return;
    if (selectedIds.size === 0) return;
    if (!confirm(describeBatchDelete(selectedIds, images))) return;

    const ids = Array.from<string>(selectedIds);
    if (onDeleteMultiple) {
      await onDeleteMultiple(ids);
    } else {
      // Fallback if not provided (should be provided)
      const toDelete = images.filter(i => selectedIds.has(i.id));
      for (const img of toDelete) {
        onDelete(img);
      }
    }
    finishSelection(ids);
  };

  // Download menu state - tracks which image has download options open
  const [downloadMenuId, setDownloadMenuId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<{ id: string; message: string } | null>(null);
  const failDownload = (media: GeneratedMedia, error: unknown) => {
    if (shouldOpenDownloadFallback(error)) window.open(media.url, '_blank');
    else setDownloadError({ id: media.id, message: (error as Error).message });
  };

  const handleDownloadPNG = async (media: GeneratedMedia) => {
    setDownloadError(null);
    try {
      const downloadUrl = await refreshMediaAccessUrl(media.url, false).catch(() => media.url);
      const blob = await fetchMediaBlob(downloadUrl);
      const blobUrl = URL.createObjectURL(blob);

      const ext = originalDownloadExtension(media, blob.type);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `banana-${media.id}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => URL.revokeObjectURL(blobUrl), 100);
      setDownloadMenuId(null);
    } catch (error) {
      console.error('Download PNG failed:', error);
      failDownload(media, error);
    }
  };

  const handleDownloadJPEG = async (media: GeneratedMedia) => {
    setDownloadError(null);
    let sourceUrl: string | undefined;
    try {
      const downloadUrl = media.mediaType === 'video' ? media.url : await refreshMediaAccessUrl(media.url, false).catch(() => media.url);
      const blob = await fetchMediaBlob(downloadUrl);
      sourceUrl = URL.createObjectURL(blob);

      // Convert to JPEG using canvas
      const img = new Image();
      img.crossOrigin = 'anonymous';

      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = sourceUrl!;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context failed');

      // Fill with white background (JPEG doesn't support transparency)
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      // Convert to JPEG at full quality
      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('JPEG conversion failed')), 'image/jpeg', 1.0);
      }); // Quality 1.0 = 100%

      const blobUrl = URL.createObjectURL(jpegBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `banana-${media.id}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => URL.revokeObjectURL(blobUrl), 100);
      setDownloadMenuId(null);
    } catch (error) {
      console.error('Download JPEG failed:', error);
      failDownload(media, error);
    } finally {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    }
  };

  const handleDownloadClick = (e: React.MouseEvent, mediaId: string) => {
    e.stopPropagation();
    setDownloadMenuId(downloadMenuId === mediaId ? null : mediaId);
  };

  // Reset download menu when selected media changes
  useEffect(() => {
    setDownloadMenuId(null);
  }, [selectedMediaId]);

  const navigateUp = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (currentFolder) {
      onFolderSelect(currentFolder.parentId || null);
    } else {
      onFolderSelect(null);
    }
  };

  // --- Render ---

  const isEmpty = visibleImages.length === 0 && visibleFolders.length === 0;
  const galleryTitle = showFavoritesOnly ? 'Favorites' : currentFolderId ? currentFolder?.name || 'Folder' : 'Gallery';
  const galleryOwnerName = galleryOwner?.display_name || galleryOwner?.email || 'User';
  const adminGalleryBanner = galleryOwner ? (
    <div className="pr-panel mb-4 bg-royal-500/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 text-left">
          {galleryOwner.avatar_url ? (
            <img src={galleryOwner.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
          ) : (
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-royal-600 text-sm font-semibold text-white">
              {galleryOwnerName[0]?.toUpperCase() || '?'}
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold text-white">Viewing {galleryOwnerName}'s gallery</p>
              <span className="pr-chip px-2 py-1 text-xs text-royal-200">Read only</span>
            </div>
            <p className="truncate text-xs text-gray-400">{galleryOwner.email}</p>
            {isGalleryLoading && <p className="mt-1 text-xs text-royal-300">Loading generations...</p>}
            {galleryLoadError && <p className="mt-1 text-xs text-red-300">Generations unavailable: {galleryLoadError}</p>}
            {folderLoadError && <p className="mt-1 text-xs text-amber-300">Folders unavailable: {folderLoadError}</p>}
          </div>
        </div>
        {onExitAdminGallery && (
          <button
            onClick={onExitAdminGallery}
            className="pr-secondary inline-flex min-h-10 items-center gap-2 px-4 text-sm"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to my gallery
          </button>
        )}
      </div>
    </div>
  ) : null;

  const searchDialog = isSearchOpen && <GallerySearchDialog key="gallery-search" images={images} folders={folders} ownerId={galleryOwner?.user_id} isLoading={isGalleryIndexLoading || isFoldersLoading} loadError={galleryLoadError || folderLoadError} onClose={closeSearch} onSelect={selectSearchResult} />;
  // Keep workspace settings reachable before the first generation.
  const emptyRoot = isEmpty && !currentFolderId && !showFavoritesOnly && mediaFilter === 'all';

  const getMediaDisplayAspectRatio = (media: GeneratedMedia): number => getGalleryAspectRatio(
    media, media.mediaType === 'video' ? detectedVideoAspectRatios[media.id] : detectedImageAspectRatios[media.id],
  );

  const handleImageDimensions = (mediaId: string, width: number, height: number) => {
    if (!width || !height) return;
    const ratio = width / height;
    setDetectedImageAspectRatios(prev => Math.abs((prev[mediaId] || 0) - ratio) < 0.001
      ? prev : { ...prev, [mediaId]: ratio });
  };

  const handleVideoMetadata = (mediaId: string, video: HTMLVideoElement) => {
    if (!video.videoWidth || !video.videoHeight) return;
    const ratio = video.videoWidth / video.videoHeight;
    setDetectedVideoAspectRatios(prev => {
      if (Math.abs((prev[mediaId] || 0) - ratio) < 0.001) return prev;
      return { ...prev, [mediaId]: ratio };
    });
  };

  // Target row height based on grid columns setting
  const targetRowHeight = {
    2: 280,
    3: 220,
    4: 180,
    5: 150,
    6: 130,
    7: 110,
    8: 100,
  }[gridCols] || 180;

  return (
    <div
      ref={scrollContainerRef}
      data-covered={isViewerOpen}
      className={`pr-gallery-scroll flex-1 overflow-y-auto overflow-x-clip relative min-h-0 custom-scrollbar ${emptyRoot ? 'flex flex-col' : ''} ${isReadOnly ? 'pb-8' : ''} ${dragOverTarget === 'current-folder' ? 'ring-2 ring-inset ring-royal-400/60' : ''}`}
      style={isReadOnly ? undefined : { paddingBottom: 'var(--generation-bar-safe-area, 16rem)' }}
      onDragOver={isReadOnly ? undefined : (e) => handleFolderDragOver(e, currentFolderId, 'current-folder')}
      onDragLeave={handleFolderDragLeave}
      onDrop={isReadOnly ? undefined : (e) => handleFolderDrop(e, currentFolderId)}
      onDragEnd={clearDragState}
    >

      <HelpCenter open={isHelpCenterOpen} onClose={() => setIsHelpCenterOpen(false)} />
      {sharingFolder && !isReadOnly && <LazyDialogErrorBoundary><React.Suspense fallback={dialogLoading}><FolderShareDialog key={sharingFolder.id} folder={sharingFolder} onClose={() => setSharingFolder(null)} /></React.Suspense></LazyDialogErrorBoundary>}

      {isCreatingFolder && !isReadOnly && (
        <div
          className="fixed inset-0 z-[310] flex items-center justify-center bg-royal-950/75 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return;
            // Without this the browser moves focus to the body after the handler, undoing the focus return.
            event.preventDefault();
            closeCreateFolderModal();
          }}
        >
          <div
            ref={createFolderDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-folder-title"
            aria-describedby="create-folder-description"
            className="pr-popover max-h-full w-full max-w-md overflow-y-auto overscroll-contain"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-5 sm:px-6">
              <div className="flex min-w-0 items-start gap-3">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-royal-300/25 bg-royal-500/20 text-royal-200">
                  <FolderPlus className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="create-folder-title" className="pr-title text-xl">Create a new folder</h2>
                  <p id="create-folder-description" className="mt-1 truncate text-sm text-gray-300">
                    {currentFolder ? `Inside ${currentFolder.name}` : 'Inside Gallery'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCreateFolderModal}
                disabled={isSavingFolder}
                aria-label="Close create folder dialog"
                className="pr-icon grid h-10 w-10 shrink-0 place-items-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              className="space-y-5 px-5 py-5 sm:px-6 sm:py-6"
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreateFolder();
              }}
            >
              <div>
                <label htmlFor="new-folder-name" className="pr-label mb-2 block">Folder name</label>
                <input
                  ref={newFolderInputRef}
                  id="new-folder-name"
                  className="pr-field h-12 w-full px-4 text-base"
                  placeholder="e.g. Campaign concepts"
                  value={newFolderName}
                  maxLength={80}
                  onChange={(event) => {
                    setNewFolderName(event.target.value);
                    if (folderCreateError) setFolderCreateError(null);
                  }}
                  aria-invalid={!!folderCreateError}
                  aria-describedby={folderCreateError ? 'create-folder-error' : undefined}
                  disabled={isSavingFolder}
                />
                <div className="mt-2 flex items-start justify-between gap-3 text-xs">
                  <div className="min-h-4 flex-1">
                    {folderCreateError && <p role="alert" id="create-folder-error" className="break-words text-red-300">{folderCreateError}</p>}
                  </div>
                  <span className="shrink-0 text-gray-300">{newFolderName.length}/80</span>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeCreateFolderModal}
                  disabled={isSavingFolder}
                  className="pr-secondary h-11 px-5 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newFolderName.trim() || isSavingFolder}
                  className="pr-primary flex h-11 items-center justify-center gap-2 px-5 text-sm"
                >
                  {isSavingFolder ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <FolderPlus className="h-4 w-4" />}
                  {isSavingFolder ? 'Creating...' : 'Create folder'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <header className="pr-studio-header" onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (!isNotificationPanelOpen && !isUserMenuOpen) return;
        event.preventDefault();
        if (isNotificationPanelOpen) notificationButtonRef.current?.focus();
        else userMenuRef.current?.querySelector('button')?.focus();
        closeToolbarMenus();
      }}>
        <div className="pr-head">
          <button type="button" className="pr-brand" aria-label="Banana Studio" onClick={showGallery}>
            <svg width="30" height="30" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" focusable="false">
              <path fillRule="evenodd" d="M23.9 1.35a1.35 1.35 0 0 1 1.86.43l1.65 2.69c.45.74.56 1.8.68 2.82 1.14 9.92-5.71 20.46-16.41 21.46-3.26.31-6.7-.5-8.63-2.41l-1.4-1.53c-.54-.59-.41-1.71.46-1.95l2.49-.64c9.02-2.11 14.63-7.29 16.86-15.6.23-.85.42-1.48.98-2.03l-.55-1.1c-.28-.54-.08-1.14.47-1.41l1.54-.73Zm.18 7.57c-1.92 7.65-7.3 13.36-16.3 15.93 8.88.13 16.24-6.98 16.3-15.93Z" />
            </svg>
            <span>Banana</span>
          </button>
          <div className="pr-head-tools">
            <button ref={searchButtonRef} onClick={openSearch} aria-label="Search gallery" aria-haspopup="dialog" aria-expanded={isSearchOpen}
              aria-keyshortcuts="Meta+K Control+K /" title="Search gallery (⌘K / Ctrl+K or /)" className="pr-nav-button pr-nav-search">
              <Search size={18} /><span>Search gallery</span>
            </button>
            {spendingStatus?.limitUsd != null && onOpenSpending && (
              <button type="button" onClick={onOpenSpending} title="Monthly spending" className="hidden max-w-44 text-left 2xl:block">
                <SpendingMeter status={spendingStatus} compact />
              </button>
            )}
            {isLocalWorkspace() && (
              <button type="button" className="pr-nav-button pr-nav-extra" onClick={() => postNativeAction('keys')} aria-label="Provider keys" title="Provider keys">
                <KeyRound size={17} />
              </button>
            )}
            {onOpenAiSettings && (
              <button type="button" className="pr-nav-button pr-nav-extra" onClick={onOpenAiSettings} aria-label="AI settings" title="AI settings">
                <Settings size={17} />
              </button>
            )}
            <button type="button" className="pr-nav-button pr-nav-extra" aria-label="Open Help Center" aria-haspopup="dialog" title="Help Center"
              aria-expanded={isHelpCenterOpen} onClick={() => { closeToolbarMenus(); setIsHelpCenterOpen(true); }}>
              <CircleQuestionMark size={18} />
            </button>

            <div className="relative" onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsNotificationPanelOpen(false);
            }}>
              <button
                ref={notificationButtonRef}
                onClick={() => { setIsNotificationPanelOpen(!isNotificationPanelOpen); setIsGridMenuOpen(false); setIsUserMenuOpen(false); }}
                aria-label="Notifications"
                aria-describedby={toasts.length > 0 ? 'notification-count' : undefined}
                aria-expanded={isNotificationPanelOpen}
                className="pr-nav-button relative"
                title="Notifications"
              >
                <Bell size={17} />
                {toasts.length > 0 && (
                  <>
                    <span aria-hidden="true" className="pr-notice-count">{toasts.length > 9 ? '9+' : toasts.length}</span>
                    <span id="notification-count" className="sr-only">{toasts.length} {toasts.length === 1 ? 'update' : 'updates'}</span>
                  </>
                )}
              </button>
              <div data-notification-announcer role="status" aria-live="polite" aria-atomic="false" aria-relevant="additions" className="sr-only">
                {toasts.filter(toast => toast.type !== 'loading').map(toast => <p key={toast.id}>{toast.title}{toast.message ? `. ${toast.message}` : ''}</p>)}
              </div>
              {isNotificationPanelOpen && (
                <div ref={notificationPanelRef} className="pr-popover pr-nav-popup w-[380px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Bell className="h-4 w-4 text-royal-300" />
                      <span className="text-sm font-semibold">Notifications</span>
                      <span className="text-xs text-gray-300">({toasts.length})</span>
                    </div>
                    {toasts.some(toast => toast.type !== 'loading') && onDismissAllToasts && (
                      <button onClick={onDismissAllToasts} className="min-h-9 rounded-full px-2 text-xs text-gray-200 hover:bg-red-500/10 hover:text-red-300">Clear All</button>
                    )}
                  </div>
                  {toasts.length === 0 ? (
                    <div className="p-8 text-center">
                      <Bell className="mx-auto mb-3 h-8 w-8 text-royal-300" />
                      <p className="text-sm">No notifications</p>
                      <p className="mt-1 text-xs text-gray-300">Generation updates will appear here</p>
                    </div>
                  ) : (
                    <div className="space-y-2 p-2">
                      {toasts.map(toast => (
                        <div key={toast.id} className="group flex items-start gap-2 rounded-2xl border border-royal-300/15 bg-royal-950/40 p-3">
                          <div className="mt-0.5 shrink-0">
                            {toast.type === 'success' && <CheckCircle size={16} className="text-green-400" />}
                            {toast.type === 'error' && <AlertCircle size={16} className="text-red-400" />}
                            {toast.type === 'warning' && <AlertTriangle size={16} className="text-yellow-400" />}
                            {toast.type === 'info' && <Info size={16} className="text-royal-300" />}
                            {toast.type === 'loading' && <Loader2 size={16} className="text-royal-300 motion-safe:animate-spin" />}
                          </div>
                          <div className="min-w-0 flex-1 break-words">
                            <h4 className="text-sm font-medium">{toast.title}</h4>
                            {toast.message && <p className="mt-1 text-xs text-gray-300">{toast.message}</p>}
                            {toast.type === 'loading' && typeof toast.progress === 'number' && (
                              <div className="mt-2">
                                <div className="h-1 overflow-hidden rounded-full bg-white/10">
                                  <div className="h-full rounded-full bg-gradient-to-r from-royal-600 to-royal-300" style={{ width: `${toast.progress}%` }} />
                                </div>
                                <span className="mt-1 text-xs text-gray-300">{Math.round(toast.progress)}%</span>
                              </div>
                            )}
                          </div>
                          {toast.type !== 'loading' && onDismissToast && (
                            <button onClick={() => onDismissToast(toast.id)} aria-label={`Dismiss notification: ${toast.title}`}
                              className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-gray-300 hover:bg-white/10 hover:text-white [@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                              <X size={15} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {toasts.some(toast => toast.type === 'loading') && (
                    <div className="flex items-center gap-2 border-t border-white/10 px-4 py-3 text-xs text-royal-200">
                      <Loader2 className="h-3 w-3 motion-safe:animate-spin" />
                      <span>{getGenerationsInProgressLabel(toasts.filter(t => t.type === 'loading').length)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div ref={userMenuRef} className="relative" onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsUserMenuOpen(false);
            }}>
              <button
                onClick={() => { setIsUserMenuOpen(!isUserMenuOpen); setIsNotificationPanelOpen(false); setIsGridMenuOpen(false); }}
                aria-label="Open user menu" title="Open user menu" aria-expanded={isUserMenuOpen}
                className="pr-nav-button"
              >
                {userProfile?.avatar_url ? (
                  <img src={userProfile.avatar_url} alt="" className="h-7 w-7 rounded-full object-cover" />
                ) : userProfile ? (
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-royal-600 text-xs font-semibold text-white">
                    {(userProfile.display_name || userProfile.email || '?')[0].toUpperCase()}
                  </span>
                ) : <MoreHorizontal size={19} />}
              </button>
              {isUserMenuOpen && (
                <div className="pr-popover pr-nav-popup w-72">
                  <div className="border-b border-white/10 px-4 py-3">
                    {isLocalWorkspace() ? (
                      <>
                        <p className="text-sm font-medium">Banana Studio</p>
                        <p className="text-xs text-gray-300">Local workspace · This computer</p>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <p className="min-w-0 truncate text-sm font-medium">{userProfile?.display_name || 'Your workspace'}</p>
                          {userProfile?.role === 'admin' && <span className="pr-chip shrink-0 px-2 py-0.5">Admin</span>}
                        </div>
                        {userProfile?.email && <p className="mt-0.5 truncate text-xs text-gray-300">{userProfile.email}</p>}
                      </>
                    )}
                  </div>
                  {spendingStatus?.limitUsd != null && onOpenSpending && (
                    <button type="button" title="Monthly spending" onClick={() => openUserAction(onOpenSpending)}
                      className="w-full border-b border-white/10 px-4 py-3 text-left hover:bg-white/5">
                      <SpendingMeter status={spendingStatus} />
                    </button>
                  )}
                  <div className="p-1.5">
                    {!isReadOnly && onToggleHistory && (
                      <button type="button" className="pr-menu-line" aria-haspopup="dialog" aria-expanded={isHistoryOpen} onClick={() => openUserAction(onToggleHistory)}>
                        <Clock size={17} /> History
                      </button>
                    )}
                    {onOpenAiSettings && (
                      <button type="button" className="pr-menu-line" onClick={() => openUserAction(onOpenAiSettings)}>
                        <Settings size={17} /> AI settings
                      </button>
                    )}
                    {isLocalWorkspace() && (
                      <button type="button" className="pr-menu-line" onClick={() => openUserAction(() => postNativeAction('keys'))}>
                        <KeyRound size={17} /> Provider keys
                      </button>
                    )}
                    {onOpenAdmin && (
                      <button type="button" className="pr-menu-line" onClick={() => openUserAction(() => onOpenAdmin('usage'))}>
                        <ShieldCheck size={17} /> Workspace admin
                      </button>
                    )}
                    <button type="button" className="pr-menu-line" aria-haspopup="dialog" aria-expanded={isHelpCenterOpen} onClick={() => openUserAction(() => setIsHelpCenterOpen(true))}>
                      <CircleQuestionMark size={17} /> Help Center
                    </button>
                  </div>
                  {onSignOut && (
                    <div className="border-t border-white/10 p-1.5">
                      <button type="button" className="pr-menu-line text-red-300 hover:bg-red-500/10" onClick={() => openUserAction(onSignOut)}>
                        <LogOut size={17} /> {isLocalWorkspace() ? 'Close workspace' : 'Sign out'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="pr-gallery-band" inert={isViewerOpen}>
        {adminGalleryBanner}
        <div className="pr-gallery-top">
          <div className="pr-gallery-heading">
            {showFavoritesOnly ? (
              <button type="button" onClick={() => setShowFavoritesOnly(false)} className="pr-icon grid h-10 w-10 shrink-0 place-items-center"
                title="Back to Gallery" aria-label="Back to Gallery">
                <ArrowLeft size={18} />
              </button>
            ) : currentFolderId && (
              <button type="button" onClick={navigateUp} title="Back to parent folder" aria-label="Back to parent folder"
                className={`pr-icon grid h-10 w-10 shrink-0 place-items-center ${dragOverTarget === 'parent-folder' ? 'ring-2 ring-royal-300' : ''}`}
                onDragOver={isReadOnly ? undefined : e => handleFolderDragOver(e, currentFolder?.parentId || null, 'parent-folder')}
                onDragLeave={handleFolderDragLeave}
                onDrop={isReadOnly ? undefined : e => handleFolderDrop(e, currentFolder?.parentId || null)}>
                <ArrowLeft size={18} />
              </button>
            )}
            <h1>
              <span className="truncate" title={galleryTitle}>{galleryTitle}</span>
              <sup aria-hidden="true">{allVisibleImages.length}</sup>
              <span className="sr-only">{getCountLabel(allVisibleImages.length, 'item', 'items')}</span>
            </h1>
            {isLocalWorkspace() && !showFavoritesOnly && !currentFolderId && <span className="pr-chip hidden px-2 py-1 lg:inline-flex">Local</span>}
          </div>
          <div className="pr-filters" role="group" aria-label="Gallery view controls">
            <button type="button" onClick={() => { setShowFavoritesOnly(false); setMediaFilter('all'); }}
              aria-label="Show all media" aria-pressed={mediaFilter === 'all' && !showFavoritesOnly} title="All">All</button>
            <button type="button" onClick={() => setMediaFilter('image')} aria-label="Show images" aria-pressed={mediaFilter === 'image'} title="Images">Images</button>
            <button type="button" onClick={() => setMediaFilter('video')} aria-label="Show videos" aria-pressed={mediaFilter === 'video'} title="Videos">Videos</button>
            <button type="button" onClick={() => setShowFavoritesOnly(!showFavoritesOnly)} aria-label="Toggle favorites" aria-pressed={showFavoritesOnly} title="Favorites">
              <Heart size={16} className={showFavoritesOnly ? 'fill-current' : ''} /> Favorites
            </button>
          </div>
          <div className="pr-gallery-actions" role="group" aria-label="Gallery actions">
            <div ref={gridMenuRef} className="relative" onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsGridMenuOpen(false);
            }}>
              <button type="button" className="pr-nav-button" aria-label="Grid density" title="Grid density" aria-expanded={isGridMenuOpen}
                onClick={() => { setIsGridMenuOpen(!isGridMenuOpen); setIsNotificationPanelOpen(false); setIsUserMenuOpen(false); }}>
                <Grid3X3 size={17} />
              </button>
              {isGridMenuOpen && (
                <div className="pr-popover pr-nav-popup pr-grid-options w-72 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-semibold">Grid density</p>
                    <button className="pr-icon grid h-9 w-9 place-items-center" aria-label="Close grid density"
                      onClick={() => { setIsGridMenuOpen(false); gridMenuRef.current?.querySelector('button')?.focus(); }}><X size={15} /></button>
                  </div>
                  <div className="flex gap-2" role="group" aria-label="Gallery layout">
                    <button type="button" aria-pressed={!isMosaic} className="pr-layout-option" onClick={() => chooseMosaic(false)}>Original ratios</button>
                    <button type="button" aria-pressed={isMosaic} className="pr-layout-option" onClick={() => chooseMosaic(true)}>Mosaic</button>
                  </div>
                  <div className="mb-1 mt-4 text-xs text-gray-300">{gridCols} columns</div>
                  <div className="flex items-center gap-2">
                    <button type="button" className="pr-nav-button" onClick={() => setGridDensity(gridCols - 1)} disabled={gridCols <= 2}
                      aria-label="Decrease grid density and enlarge items" title="Larger items"><Minus size={16} /></button>
                    <input aria-label="Grid columns" type="range" min="2" max="8" value={gridCols}
                      onChange={event => setGridDensity(Number(event.target.value))} className="h-8 min-w-0 flex-1 cursor-pointer accent-royal-500" />
                    <button type="button" className="pr-nav-button" onClick={() => setGridDensity(gridCols + 1)} disabled={gridCols >= 8}
                      aria-label="Increase grid density and shrink items" title="Smaller items"><Plus size={16} /></button>
                  </div>
                  <div className="mt-1 flex justify-between text-xs text-gray-300"><span>Large</span><span>Compact</span></div>
                </div>
              )}
            </div>
            {!isLocalWorkspace() && !isReadOnly && currentFolder && !showFavoritesOnly && (
              <button type="button" className="pr-nav-button" onClick={() => setSharingFolder(currentFolder)} title="Share folder with URL" aria-label="Share folder with URL">
                <ShareLink size={17} /><span className="pr-action-label">Share</span>
              </button>
            )}
            {!emptyRoot && (
              <button type="button" className="pr-nav-button" onClick={() => { setIsSelectionMode(!isSelectionMode); setSelectedIds(new Set()); }}
                aria-label={isSelectionMode ? `Exit selection mode, ${selectedIds.size} selected` : 'Select gallery items'}
                aria-pressed={isSelectionMode} title="Select items">
                <MousePointer2 size={17} /><span className="pr-action-label">{isSelectionMode ? `Selected (${selectedIds.size})` : 'Select'}</span>
              </button>
            )}
            {!isReadOnly && (
              <button type="button" onClick={openCreateFolderModal} aria-label="New Folder" className="pr-nav-button" title="New Folder">
                <FolderPlus size={17} /><span className="pr-action-label">New Folder</span>
              </button>
            )}
          </div>
        </div>

        {downloadError && !selectedMedia && (
          <div role="alert" className="mt-3 flex items-center gap-2 rounded-2xl border border-red-400/20 bg-red-950/60 px-4 py-2 text-sm text-red-200">
            <span>{downloadError.message}</span>
            <button type="button" onClick={() => setDownloadError(null)} aria-label="Dismiss download error" className="ml-auto p-1"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {!isReadOnly && (activeDrag || isMoving || moveError) && (
          <div
            role={moveError ? 'alert' : 'status'}
            className={`mt-3 flex items-center gap-2 rounded-2xl border px-4 py-2 text-sm ${moveError ? 'border-red-400/20 bg-red-950/60 text-red-200' : 'border-royal-300/20 bg-royal-500/15 text-royal-100'}`}
          >
            {isMoving ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5 shrink-0" />}
            <span>{moveError || (isMoving ? 'Moving to folder...' : activeDrag?.type === 'image'
              ? `Dragging ${activeDrag.ids.length} item${activeDrag.ids.length === 1 ? '' : 's'}. Drop on a folder${currentFolderId ? ' or the back arrow' : ''}${activeDrag.ids.length === 1 ? ', or on the prompt box to use it as a reference' : ''}.`
              : 'Drop the folder on another folder or the back arrow.')}</span>
            {moveError && <button type="button" onClick={() => setMoveError(null)} aria-label="Dismiss move error" className="ml-auto p-1"><X className="h-3.5 w-3.5" /></button>}
          </div>
        )}

        {comparisonNotice && <p role="status" className="mt-3 text-sm text-amber-200">{comparisonNotice}</p>}
      </div>

      <div className="pr-selection-wrap" inert={isViewerOpen}>
        {isSelectionMode && selectedIds.size > 0 && (
          <div className="pr-selection-bar">
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <div className="hidden h-9 w-9 shrink-0 place-items-center rounded-full bg-royal-500/20 text-royal-200 sm:grid">
                  <Check className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{selectedIds.size} selected</p>
                  <p className="hidden text-xs text-gray-300 lg:block">{isReadOnly ? 'Choose images to compare' : 'Compare images, or choose an action'}</p>
                </div>
              </div>

              <div className="order-3 flex w-full flex-wrap items-center gap-1.5 sm:order-none sm:ml-auto sm:w-auto sm:gap-2">
              <button ref={compareButtonRef} type="button" aria-label="Compare selected images" aria-keyshortcuts="C" disabled={isViewerOpen || comparableSelection.length < 2 || isMoving}
                onClick={() => { setComparisonNotice(null); setComparisonIds(comparableSelection.map(media => media.id)); setMoveMenuOpen(false); }}
                className="pr-primary flex min-h-10 flex-1 items-center justify-center gap-2 px-3 text-xs sm:flex-none"
                title={comparableSelection.length < 2 ? 'Select at least two available images' : 'Compare selected images (C)'}>
                <Layers className="h-4 w-4" /> Compare <kbd className="hidden rounded border border-white/25 px-1 text-[10px] sm:inline">C</kbd>
              </button>
              {!isReadOnly && <>
              {isPhotoDevice && (
                <button type="button" onClick={preparedPhotos ? handleSharePhotos : handlePreparePhotos}
                  aria-label={preparedPhotos ? 'Save selected images to Photos' : 'Prepare selected images for Photos'}
                  disabled={isMoving || isDownloadingBatch || isPreparingPhotos || isSharingPhotos}
                  className="pr-secondary inline-flex min-h-10 flex-1 items-center justify-center gap-2 px-3 text-xs sm:flex-none">
                  {isPreparingPhotos || isSharingPhotos ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                  {isPreparingPhotos ? 'Preparing…' : preparedPhotos ? 'Save to Photos' : 'Prepare photos'}
                </button>
              )}
              {!isPhotoDevice && (
                <button
                  onClick={handleBatchDownload}
                  disabled={isDownloadingBatch || isMoving}
                  aria-label="Download selected media as ZIP, including a manifest with prompts and references"
                  title="Includes manifest.json with prompts, settings and reference names"
                  className="pr-secondary flex h-10 items-center gap-2 px-3 text-xs disabled:cursor-wait"
                >
                  {isDownloadingBatch ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  <span className="hidden md:inline">Download ZIP</span>
                </button>
              )}
              </>}
              </div>

              <div className="order-2 ml-auto flex items-center gap-1.5 sm:order-none sm:ml-0 sm:gap-2">
              {!isReadOnly && <>
              <div ref={moveMenuRef} className="relative" onBlur={event => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMoveMenuOpen(false);
              }}>
                <button
                  ref={moveButtonRef}
                  onClick={() => setMoveMenuOpen(!moveMenuOpen)}
                  disabled={isMoving}
                  onDragOver={(e) => {
                    if (isMoving || !e.dataTransfer.types.includes(GALLERY_DRAG_TYPE)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverTarget(null);
                    setMoveMenuOpen(true);
                  }}
                  aria-label="Move"
                  aria-haspopup="menu"
                  aria-expanded={moveMenuOpen}
                  className="pr-secondary flex h-10 items-center gap-1.5 px-3 text-xs"
                >
                  <FolderOpen className="h-4 w-4" />
                  <span className="hidden sm:inline">Move</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${moveMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {moveMenuOpen && (
                  <div role="menu" aria-label="Move to folder" className="pr-popover pr-nav-popup pr-move-popup w-80 p-2">
                    <div className="flex items-center justify-between pl-3 text-xs text-gray-300">
                      Move to folder
                      <button type="button" role="menuitem" aria-label="Close move menu" className="pr-icon grid h-9 w-9 place-items-center"
                        onClick={() => { setMoveMenuOpen(false); moveButtonRef.current?.focus(); }}><X size={15} /></button>
                    </div>
                    <button role="menuitem" onClick={() => handleBatchMove(null)} disabled={isMoving}
                      onDragOver={e => handleFolderDragOver(e, null, 'move-menu-root')}
                      onDragLeave={handleFolderDragLeave} onDrop={e => handleFolderDrop(e, null)}
                      className={`pr-menu-line ${dragOverTarget === 'move-menu-root' ? 'ring-2 ring-inset ring-royal-300' : ''}`}>
                      <FolderIcon size={18} className="shrink-0 text-royal-300" /> Root Directory
                    </button>
                    {folders.map(folder => folder.id !== currentFolderId && (
                      <button key={folder.id} role="menuitem" onClick={() => handleBatchMove(folder.id)} disabled={isMoving}
                        onDragOver={e => handleFolderDragOver(e, folder.id, `move-menu-${folder.id}`)}
                        onDragLeave={handleFolderDragLeave} onDrop={e => handleFolderDrop(e, folder.id)}
                        className={`pr-menu-line ${dragOverTarget === `move-menu-${folder.id}` ? 'ring-2 ring-inset ring-royal-300' : ''}`}>
                        <FolderIcon size={18} className="shrink-0 text-royal-300" /><span className="min-w-0 truncate">{folder.name}</span>
                      </button>
                    ))}
                    {!folders.some(folder => folder.id !== currentFolderId) && (
                      <div className="py-3 text-center text-xs text-gray-300">No other folders</div>
                    )}
                  </div>
                )}
              </div>

              <button
                onClick={handleBatchDelete}
                disabled={isMoving}
                aria-label="Delete selected media"
                className="flex h-10 items-center gap-2 rounded-full border border-red-400/20 bg-red-500/10 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Delete</span>
              </button>
              </>}

              <button
                onClick={() => {
                  setMoveMenuOpen(false);
                  setSelectedIds(new Set());
                  setIsSelectionMode(false);
                }}
                aria-label="Exit selection mode"
                className="pr-icon grid h-10 w-10 place-items-center"
                title="Exit selection"
              >
                <X className="h-4 w-4" />
              </button>
              </div>
            </div>
            {selectedIds.size > comparableSelection.length && <p role="status" className="mt-2 text-[11px] text-gray-400">{getCountLabel(selectedIds.size - comparableSelection.length, 'unavailable or non-image item', 'unavailable or non-image items')} excluded from comparison</p>}
            {batchDownloadError && <p role="alert" className="mt-2 text-xs text-amber-200">{batchDownloadError}</p>}
            {!isReadOnly && isPhotoDevice && (
              <div className="mt-2 border-t border-white/[0.06] pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-xs text-gray-400">
                    {isPreparingPhotos ? `Preparing photos ${photoProgress.completed}/${photoProgress.total || selectedIds.size}…`
                      : preparedPhotos ? `${getCountLabel(preparedPhotos.length, 'photo', 'photos')} ready. Choose “Save ${preparedPhotos.length === 1 ? 'Image' : 'Images'}” in the share sheet.`
                      : 'Save originals to Photos using your phone’s share sheet.'}
                  </p>
                  {isPreparingPhotos && (
                    <button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300" onClick={() => {
                      photoPreparationRef.current?.abort(); photoPreparationRef.current = null; setIsPreparingPhotos(false);
                    }}>Cancel</button>
                  )}
                </div>
                {(photoShareError || photoShareMessage) && <p role={photoShareError ? 'alert' : 'status'} className={`mt-2 text-xs ${photoShareError ? 'text-red-300' : 'text-gray-400'}`}>{photoShareError || photoShareMessage}</p>}
                <button type="button" onClick={handleBatchDownload} disabled={isDownloadingBatch || isPreparingPhotos || isSharingPhotos || isMoving}
                  className="mt-1 min-h-9 text-xs text-royal-200 underline underline-offset-2" title="Includes manifest.json with prompts, settings and reference names">Download ZIP to Files instead</button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="pr-gallery-body" inert={isViewerOpen}>
        {brainstormReview}
        {!isEmpty && !galleryOwner && !isGalleryLoading && !isFoldersLoading && (galleryLoadError || folderLoadError) && (
          <div role="alert" className="pr-panel mb-4 flex flex-wrap items-center gap-3 p-4 text-sm text-red-300">
            <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
            <p className="min-w-0 flex-1 break-words">{galleryLoadError ? 'Generations unavailable' : 'Folders unavailable'}: {galleryLoadError || folderLoadError}</p>
            {folderLoadError && <button type="button" onClick={refreshFolders} className="pr-secondary min-h-11 px-5">Retry loading folders</button>}
          </div>
        )}
        {isEmpty && (
          <div role="status" className="pr-empty grid min-h-[44dvh] content-center justify-items-center gap-4 p-6 text-center text-sm text-[var(--pr-muted)]">
            {isGalleryLoading || isFoldersLoading ? (
              <>
                <Loader2 className="h-9 w-9 text-royal-300 motion-safe:animate-spin" />
                <h3 className="pr-title text-xl text-white">Loading gallery...</h3>
                <p>Fetching this user's generations and folders.</p>
              </>
            ) : galleryLoadError || folderLoadError ? (
              <>
                <AlertCircle className="h-9 w-9 text-red-300" />
                <h3 className="pr-title text-xl text-white">Gallery could not be loaded</h3>
                <p className="max-w-lg break-words text-red-300">{galleryLoadError || folderLoadError}</p>
                {folderLoadError && <button onClick={refreshFolders} className="pr-secondary min-h-11 px-5">Retry loading folders</button>}
              </>
            ) : emptyRoot ? (
              <>
                <div className="pr-empty-art" aria-hidden="true"><ImageIcon /></div>
                <h3 className="pr-title text-2xl text-white">No Generations Yet</h3>
                <p>{galleryOwner ? 'This user has no saved image or video generations.' : 'Create your first masterpiece.'}</p>
                {!isReadOnly && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {onOpenComposer && <button onClick={onOpenComposer} className="pr-primary inline-flex min-h-11 items-center gap-2 px-5">
                      <Sparkles className="h-4 w-4" /> Create image or video
                    </button>}
                    <button onClick={openCreateFolderModal} className="pr-secondary inline-flex min-h-11 items-center gap-2 px-5">
                      <FolderPlus className="h-4 w-4" /> Create Folder
                    </button>
                  </div>
                )}
              </>
            ) : showFavoritesOnly || mediaFilter !== 'all' ? (
              <>
                {showFavoritesOnly ? <Heart className="h-8 w-8 text-royal-300" /> : <Search className="h-8 w-8 text-royal-300" />}
                <h3 className="pr-title text-xl text-white">No items match these filters.</h3>
                <button onClick={() => { setShowFavoritesOnly(false); setMediaFilter('all'); }} className="pr-secondary min-h-11 px-5">Clear filters</button>
              </>
            ) : (
              <>
                <FolderOpen className="h-9 w-9 text-royal-300" />
                <h3 className="pr-title text-xl text-white">This folder is empty.</h3>
              </>
            )}
          </div>
        )}

        <div className="pr-gallery-folders">

          {/* Folders */}
          {visibleFolders.map(folder => {
            const isRenaming = renamingFolderId === folder.id;
            const isDropTarget = dragOverTarget === `folder-${folder.id}`;
            const dropItemCount = isDropTarget && activeDrag?.type === 'image'
              ? getMediaIdsForMove(activeDrag.ids, folder.id, images).length
              : 0;
            const stats = folderStats.get(folder.id);
            return (
              <div
                key={folder.id}
                data-gallery-folder-id={folder.id}
                draggable={!isReadOnly && !isMoving && !isRenaming}
                onDragStart={(e) => handleDragStart(e, 'folder', folder.id)}
                onDragOver={isReadOnly ? undefined : (e) => handleFolderDragOver(e, folder.id, `folder-${folder.id}`)}
                onDragLeave={handleFolderDragLeave}
                onDrop={isReadOnly ? undefined : (e) => handleFolderDrop(e, folder.id)}
                onClick={() => !isRenaming && onFolderSelect(folder.id)}
                role={isRenaming ? undefined : 'button'}
                tabIndex={isRenaming ? undefined : 0}
                aria-label={isRenaming ? undefined : `Open folder ${folder.name}`}
                onKeyDown={isRenaming ? undefined : e => handleCardActivationKey(e, () => onFolderSelect(folder.id))}
                data-drop={isDropTarget || undefined}
                className="pr-panel pr-gallery-folder"
              >
                {isRenaming ? (
                  <div className="flex h-full flex-col justify-center gap-2 p-4" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center gap-2 text-sm font-medium text-royal-200"><Pencil className="h-4 w-4" />Rename folder</div>
                    <input
                      autoFocus
                      aria-label="Folder name"
                      className="pr-field h-11 w-full px-3 text-base"
                      value={newFolderName}
                      readOnly={savingFolderNameId === folder.id}
                      onChange={e => setNewFolderName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key !== 'Escape' || e.nativeEvent.isComposing) { submitOnEnter(handleRenameFolder)(e); return; }
                        e.preventDefault();
                        closeRenameFolder();
                      }}
                      aria-invalid={!!folderRenameError}
                      aria-describedby={folderRenameError ? 'rename-folder-error' : undefined}
                    />
                    {folderRenameError && <p id="rename-folder-error" role="alert" className="break-words text-xs text-red-300">{folderRenameError}</p>}
                    <div className="flex gap-2 text-sm">
                      <button onClick={closeRenameFolder} className="pr-secondary min-h-10 flex-1">Cancel</button>
                      <button onClick={handleRenameFolder} disabled={!newFolderName.trim() || savingFolderNameId === folder.id} className="pr-primary min-h-10 flex-1 disabled:opacity-40">Save</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <FolderCard
                      key={`${galleryOwner?.user_id || 'self'}:${folder.id}`}
                      name={folder.name}
                      media={folderPreviews.get(folder.id) || []}
                      mediaCount={stats?.directMediaCount || 0}
                      childFolderCount={stats?.directChildFolderCount || 0}
                      isIncomplete={!areFolderCountsKnown}
                      cost={stats?.totalCost || 0}
                      dropLabel={!isDropTarget ? undefined
                        : activeDrag?.type === 'image' ? `Move ${getCountLabel(dropItemCount, 'item', 'items')} here` : 'Move here'}
                    />

                    {!isReadOnly && <button type="button" className="pr-tile-button pr-folder-more" aria-label={`Show actions for ${folder.name}`}
                      onClick={event => { event.stopPropagation(); event.currentTarget.focus({ preventScroll: true }); }}>
                      <MoreHorizontal className="h-5 w-5" />
                    </button>}
                    {!isReadOnly && <div className="pr-folder-actions">
                      {!isLocalWorkspace() && <button onClick={event => { event.stopPropagation(); setSharingFolder(folder); }} title="Share folder with URL" aria-label={`Share ${folder.name} with URL`}
                        className="pr-tile-button"><ShareLink className="h-4 w-4" /></button>}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingFolderId(folder.id);
                          setNewFolderName(folder.name);
                          setFolderRenameError(null);
                        }}
                        className="pr-tile-button"
                        title="Rename"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteFolder(folder);
                        }}
                        disabled={deletingFolderId === folder.id}
                        className="pr-tile-button pr-tile-delete disabled:cursor-wait disabled:opacity-60"
                        title="Delete folder and contents"
                      >
                        {deletingFolderId === folder.id
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>}
                  </>
                )}
              </div>
            );
          })}

        </div>

        {isGalleryLoading && !isEmpty && !visibleImages.length && (
          <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--pr-muted)]">
            <Loader2 aria-hidden="true" className="h-5 w-5 text-royal-300 motion-safe:animate-spin" />Loading generations...
          </p>
        )}
        {/* Grid placement never changes batch order or the selection range. */}
        <div className={isMosaic ? 'pr-mosaic' : 'pr-natural'}>
          {visibleImages.map((media, mediaIndex) => {
            const isSelected = selectedIds.has(media.id);
            const cardStyle = isMosaic ? undefined : getGalleryCardStyle(getMediaDisplayAspectRatio(media), targetRowHeight);

            if (media.isLoading) {
              const isVideoLoading = media.mediaType === 'video';
              const isPreparingImage = !isVideoLoading && (media.imageStage === 'sending' || media.imageStage === 'preparing');
              const isQueuedImage = !isVideoLoading && media.imageStage === 'queued';
              const isSavingVideo = isVideoLoading && media.videoStage === 'saving' && !!media.url;
              const rawProgress = isPreparingImage || isQueuedImage ? undefined : isVideoLoading ? media.videoProgress : media.imageProgress;
              const estimatedProgress = !isVideoLoading && !isPreparingImage && !isQueuedImage && isStoredOpenAIImageModel(media.imageModel) && (!media.generationProvider || media.generationProvider === 'openai');
              const pct = rawProgress != null ? Math.max(0, Math.min(100, Math.round(rawProgress * 100))) : estimatedProgress ? 0 : null;
              if (isSavingVideo) {
                return (
                  <div
                    key={media.id}
                    data-gallery-media-id={media.id}
                    style={cardStyle}
                    className="pr-tile"
                  >
                    <video
                      src={media.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-contain"
                      onClick={(e) => e.stopPropagation()}
                      onLoadedMetadata={(e) => handleVideoMetadata(media.id, e.currentTarget)}
                      onError={() => handleMediaBroken(media)}
                    />
                    <div className="pr-tile-time">
                      <Loader2 className="h-3 w-3 shrink-0 motion-safe:animate-spin" />
                      Saving to Gallery...
                    </div>
                  </div>
                );
              }
              const loadingTitle = isVideoLoading
                ? (media.videoStage === 'sending' ? 'Submitting video' : pct != null && pct > 0 ? 'Generating video' : 'Starting video')
                : media.imageStage === 'sending' ? 'Submitting image' : isPreparingImage ? 'Preparing image' : isQueuedImage ? media.imageQueueWaitReason ? 'Waiting for provider capacity' : 'Queued' : 'Generating image';
              const showLoadingProgress = pct != null && (pct > 0 || estimatedProgress);
              return (
                <div
                  key={media.id}
                  data-gallery-media-id={media.id}
                  style={cardStyle}
                  className="pr-tile pr-tile-pending"
                  role="status"
                  aria-live="polite"
                  aria-label={`${loadingTitle}${showLoadingProgress ? ` ${estimatedProgress ? 'estimated ' : ''}${pct}%` : ''}`}
                  title={estimatedProgress ? 'Estimated progress. OpenAI does not report a completion percentage.' : undefined}
                >
                  {isVideoLoading && !isReadOnly && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onDelete(media); }}
                      className="pr-tile-button pr-tile-corner pr-tile-delete"
                      title="Cancel generation and remove"
                      aria-label="Cancel generation"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {isPreparingImage && media.brainstormBatchId && onCancelBrainstorm && !isReadOnly && (
                    <button onClick={() => onCancelBrainstorm(media.brainstormBatchId!)} aria-label="Cancel brainstorm batch"
                      title="Cancel all images in this brainstorm batch before generation starts"
                      className="pr-tile-button pr-tile-corner pr-tile-delete">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <div className="pr-tile-state">
                    <Loader2 className="h-7 w-7 text-royal-300 motion-safe:animate-spin" />
                    <div className="flex flex-col items-center gap-1">
                      <span className="font-medium text-white">{loadingTitle}</span>
                      {isQueuedImage && <span className="text-[var(--pr-muted)]">{media.imageQueueWaitReason === 'quota'
                        ? 'OpenAI balance or spend limit needs attention. Job saved; checks again automatically.'
                        : media.imageQueueWaitReason === 'rate' ? 'Waiting for OpenAI rate limit. Starts automatically.' : 'Starts automatically when a slot is available'}</span>}
                      {showLoadingProgress && (
                        <span className="text-sm font-medium tabular-nums text-royal-300">
                          {estimatedProgress ? 'Est. ' : ''}{pct}%
                        </span>
                      )}
                    </div>
                  </div>
                  {pct != null && (
                    <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-black/30">
                      <div
                        className="h-full bg-gradient-to-r from-royal-600 to-royal-300 duration-500 ease-out motion-safe:transition-[width]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            }

            const video = media.mediaType === 'video';
            const failed = media.status === 'failed';
            const broken = brokenLinks.has(media.url);
            const prompt = readReferencePrompt(media.prompt || '', media.referenceImages);
            const hero = isMosaic && mediaIndex % 10 === 0;
            const mismatch = !video && hasImageSizeMismatch(media);
            const choosing = downloadMenuId === media.id;
            const model = !hero ? undefined : !video ? media.imageModel && getImageModelLabel(media.imageModel)
              : media.videoModel === HAPPY_WAN_MODEL ? getHappyWanLabel(resolveHappyWanTier(media.happyWanOptions, media.falEndpoint))
              : media.videoModel === 'seedance-2.5' && media.generationProvider === 'evolink' ? 'Seedance 2.5 Relaxed'
              : media.videoModel && getVideoModelLabel(media.videoModel);
            const ratio = !hero ? undefined : !video ? getImageOutputRatio(media.imageOutputSize) || media.aspectRatio
              : media.videoOperation === 'edit' || media.videoOperation === 'extend' || media.videoOperation === 'upscale'
                ? 'Source' : media.videoAspectRatio || media.aspectRatio;
            const activateCard = (shiftKey: boolean) => {
              if (shiftKey && !isSelectionMode) {
                setIsSelectionMode(true);
                setSelectedIds(new Set([media.id]));
                setLastSelectedId(media.id);
                setSelectedMediaId(null);
              } else if (isSelectionMode) {
                toggleSelection(media.id, shiftKey);
              } else {
                setSelectedMediaId(media.id);
              }
            };

            return (
              <div
                key={media.id}
                data-gallery-media-id={media.id}
                draggable={!isReadOnly && !isMoving}
                onDragStart={(e) => handleDragStart(e, 'image', media.id, media)}
                role="button"
                tabIndex={0}
                aria-label={galleryCardLabel(media.mediaType, prompt, isSelectionMode, isSelected, mediaIndex + 1, visibleImages.length)}
                aria-pressed={isSelectionMode ? isSelected : undefined}
                onClick={(e) => activateCard(e.shiftKey)}
                onKeyDown={(e) => handleCardActivationKey(e, activateCard)}
                style={cardStyle}
                className="group pr-tile"
                data-hero={hero || undefined}
              >
                {isSelectionMode && (
                  <div className="pr-tile-corner pr-tile-check" aria-hidden="true">
                    {isSelected && <Check className="h-4 w-4" />}
                  </div>
                )}

                {!!media.seedreamResult?.images.length && <span className="pr-tile-time">{media.seedreamResult.images.length} {media.seedreamResult.layers ? 'layers' : 'images'}</span>}
                {media.nanoBanana3Result && (media.nanoBanana3Result.images.length > 1 || media.nanoBanana3Result.svg) && (
                  <span className="pr-tile-time">
                    {media.nanoBanana3Result.isLayers
                      ? `${media.nanoBanana3Result.images.length} layers`
                      : media.nanoBanana3Result.mode === 'segment'
                        ? `${media.nanoBanana3Result.images.length} cutouts`
                        : media.nanoBanana3Result.svg
                          ? 'SVG'
                          : `${media.nanoBanana3Result.images.length} images`}
                  </span>
                )}

                {/* Favorite Button Overlay */}
                {!isReadOnly && !isSelectionMode && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onToggleFavorite) onToggleFavorite(media);
                    }}
                    aria-label="Favorite"
                    aria-pressed={Boolean(media.isFavorite)}
                    className="pr-tile-button pr-tile-corner pr-tile-heart"
                  >
                    <Heart className="h-[18px] w-[18px]" />
                  </button>
                )}

                {failed ? (
                  <div className="pr-tile-state">
                    <AlertCircle className="h-7 w-7 text-red-300" />
                    <span title={media.error} className="line-clamp-3 text-red-200">{media.error || 'Generation failed'}</span>
                    {!isReadOnly && (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {!video && media.imageStage !== 'preparing' && <RecoverImageButton media={media} onRecover={onRecoverImage} />}
                        <button onClick={(e) => { e.stopPropagation(); onDelete(media); }} className="pr-tile-remove">Remove</button>
                      </div>
                    )}
                  </div>
                ) : broken ? (
                  <div className="pr-tile-state">
                    <AlertCircle className="h-7 w-7 text-red-300" />
                    <span className="font-medium text-white">{video ? 'Video unavailable' : 'Broken image'}</span>
                    <span title={media.error} className="line-clamp-3">{media.error || 'Source URL may have expired'}</span>
                    {brokenVideoProviderLabel(media) && <span>{brokenVideoProviderLabel(media)}</span>}
                    {!isReadOnly && !isSelectionMode && <div className="flex flex-wrap justify-center gap-2">
                      {video && media.taskId && onRecoverVideo && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleRecoverBrokenVideo(media); }}
                          className="pr-primary flex min-h-9 items-center gap-1.5 px-3 text-xs"
                          title={`Retry recovery from ${brokenVideoProviderName(media) ?? 'EvoLink'}`}
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Retry
                        </button>
                      )}
                      <button
                        onClick={(e) => { e.stopPropagation(); handleRemoveBroken(media); }}
                        className="pr-tile-remove"
                        title="Delete broken media"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>}
                  </div>
                ) : video ? (
                  media.url ? (
                    <LazyVideoPreview
                      src={media.url}
                      poster={media.thumbnailUrl}
                      duration={media.videoOutputDuration || media.videoDuration}
                      fit={isMosaic ? 'cover' : 'contain'}
                      onLoadedMetadata={isMosaic ? undefined : element => handleVideoMetadata(media.id, element)}
                      onError={() => handleMediaBroken(media)}
                    />
                  ) : <Loader2 className="m-auto h-6 w-6 text-royal-300 motion-safe:animate-spin" />
                ) : (
                  <LazyImage
                    src={media.url}
                    thumbSrc={media.thumbnailUrl}
                    alt={prompt}
                    fit={isMosaic ? 'cover' : 'contain'}
                    onLoadedDimensions={isMosaic ? undefined : (width, height) => handleImageDimensions(media.id, width, height)}
                    onError={() => handleMediaBroken(media)}
                  />
                )}

                {!failed && !broken && (
                  <div className="pr-tile-caption">
                    <strong dir="auto">{prompt}</strong>
                    {hero && (model || ratio) && <span className="pr-tile-meta">
                      {model && <span className="truncate">{model}</span>}
                      {model && ratio && <i />}
                      {ratio && <span className="shrink-0">{ratio}</span>}
                    </span>}
                    {hero && !isSelectionMode && <span className="pr-tile-inspect" aria-hidden="true">
                      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 18 18 6M6 6h12v12" /></svg>
                    </span>}
                    {mismatch && <span className="pr-tile-warning">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {media.imageOutputSize} · requested {media.imageRequestedSize}
                    </span>}
                  </div>
                )}
                {!isSelectionMode && !failed && !broken && (
                  <>
                    <button type="button" className="pr-tile-button pr-tile-more" aria-label="Show actions"
                      onClick={e => { e.stopPropagation(); e.currentTarget.focus({ preventScroll: true }); }}>
                      <MoreHorizontal className="h-5 w-5" />
                    </button>
                    <div className="pr-tile-tray opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" data-choosing={choosing || undefined}>
                      <div className="pr-tile-facts">
                        <span title={mismatch ? `Output size differs. Requested: ${media.imageRequestedSize}` : undefined} className={mismatch ? 'text-amber-200' : ''}>
                          {video ? media.videoQuality || '720p' : getImageResolutionLabel(media)}
                        </span>
                        {video && media.generationCost && <span className="text-emerald-300">{formatUsd(media.generationCost.usd)}</span>}
                      </div>
                      <div className="pr-tile-actions">
                        {!isReadOnly && !choosing && (
                          <>
                            {onEditGenerate && isComparableImage(media) && <button type="button" onClick={(e) => { e.stopPropagation(); setEditingMediaId(media.id); setSelectedMediaId(media.id); }} aria-label={`Edit image ${media.id}`} title="Edit image"><Pencil /></button>}
                            <button onClick={(e) => { e.stopPropagation(); onRecreate(media); }} title="Re-create"><RotateCcw /></button>
                            <button onClick={(e) => { e.stopPropagation(); onUseAsReference(media); }} title="Use as Reference"><ImagePlus /></button>
                          </>
                        )}
                        {video ? (
                          <button onClick={(e) => { e.stopPropagation(); handleDownloadPNG(media); }} title="Download Video"><Download /></button>
                        ) : choosing ? (
                          <>
                            <button autoFocus onClick={(e) => { e.stopPropagation(); handleDownloadPNG(media); }} title="Download original">{(media.nanoBanana3Result?.svg && !media.nanoBanana3Result?.images?.length ? 'svg' : media.nanoBanana3Options?.outputFormat || media.seedreamOptions?.outputFormat || media.openaiImageOptions?.outputFormat || 'png').toUpperCase()}</button>
                            <button onClick={(e) => { e.stopPropagation(); handleDownloadJPEG(media); }} title="Download JPEG">JPG</button>
                            <button onClick={e => handleDownloadClick(e, media.id)} title="Cancel download"><X /></button>
                          </>
                        ) : (
                          <button onClick={(e) => handleDownloadClick(e, media.id)} title="Download"><Download /></button>
                        )}
                        {!isReadOnly && !choosing && <button onClick={(e) => { e.stopPropagation(); onDelete(media); }} className="pr-tile-delete" title="Delete"><Trash2 /></button>}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {hasMoreImages && (
          <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--pr-muted)]">
            <Loader2 className="h-4 w-4 text-royal-300 motion-safe:animate-spin" />
            <span>Loading more images...</span>
          </div>
        )}
      </div>

      {/* Reference Image Preview Popup */}
      {previewRefImage && (
        <div role="dialog" aria-modal="true" aria-label="Reference photo preview" tabIndex={-1} className="pr-ref-preview fixed inset-0 z-[200] flex items-center justify-center" onClick={() => setPreviewRefImage(null)} onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); previewCloseRef.current?.focus(); } }}>
          <button type="button" ref={previewCloseRef} autoFocus aria-label="Close reference preview" title="Close reference preview" className="pr-icon absolute top-4 right-4 grid h-11 w-11 place-items-center"><X className="h-5 w-5" /></button>
          <img src={previewRefImage.data} alt="Reference" className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" onClick={e => e.stopPropagation()} />
        </div>
      )}

      {comparisonIds && <LazyDialogErrorBoundary><React.Suspense fallback={dialogLoading}><ImageCompareDialog images={comparisonImages} onClose={closeComparison}
        onToggleFavorite={onToggleFavorite} isReadOnly={isReadOnly} loadDetails={loadComparisonDetails} refreshSource={refreshComparisonSource} /></React.Suspense></LazyDialogErrorBoundary>}

      {isYouTubePreviewOpen && selectedMedia && isComparableImage(selectedMedia) && <LazyDialogErrorBoundary><React.Suspense fallback={dialogLoading}><YouTubePreviewDialog
        media={selectedMedia}
        currentIndex={previewIndex} totalImages={previewImages.length} favoritesOnly={showFavoritesOnly}
        onNavigate={direction => handleNavigate(direction, true)}
        initialTitle={folders.find(folder => folder.id === selectedMedia.folderId)?.name || selectedMedia.referenceImages?.find(ref => ref.youtubeSource?.title)?.youtubeSource?.title || 'Your next video'}
        channelName={galleryOwner?.display_name || userProfile?.display_name}
        onClose={() => setIsYouTubePreviewOpen(false)} refreshSource={refreshComparisonSource} /></React.Suspense></LazyDialogErrorBoundary>}

      {/* Detail Modal */}
      {searchDialog}

      {selectedMedia && !comparisonIds && !isSelectionMode && !selectedMedia.isLoading && (
        <section aria-label="Media details" tabIndex={-1} inert={isSearchOpen} className={`pr-detail ${isDetailsVisible ? '' : 'pr-detail-full'} ${isEditingSelectedMedia ? 'pr-detail-edit' : ''} ${isSearchOpen ? 'invisible' : ''}`}
          ref={section => {
            // Focus the workspace once, not a button that consumes playback or navigation keys.
            if (!section || section.dataset.entered) return;
            section.dataset.entered = 'true';
            if (!isYouTubePreviewOpen && !isHelpCenterOpen && !previewRefImage && !section.contains(document.activeElement)) {
              section.focus({ preventScroll: true });
            }
          }}>
          <div className="pr-detail-inner">
            <div className="pr-detail-route">
              <div data-gallery-viewer-toolbar className={`pr-detail-toolbar ${isEditingSelectedMedia ? 'relative' : 'absolute'}`}>
                <button type="button" className="pr-detail-back" aria-label="Close image viewer" title="Close viewer (Esc)" onClick={event => { event.stopPropagation(); setSelectedMediaId(null); }}>
                  <ArrowLeft className="h-5 w-5" />
                  <span className="truncate">{currentFolder?.name || (showFavoritesOnly ? 'Favorites' : 'Gallery')}</span>
                </button>
                <div className="pr-detail-tools">
                  <button ref={detailsToggleRef} type="button" data-gallery-details-toggle aria-label={isDetailsVisible ? 'Hide details' : 'Show details'} aria-expanded={isDetailsVisible} aria-controls="gallery-details-pane" aria-keyshortcuts="Shift+B" title={`${isDetailsVisible ? 'Hide' : 'Show'} details (Shift+B)`}
                    onClick={event => { event.stopPropagation(); setIsDetailsVisible(visible => !visible); }}>
                    {isDetailsVisible ? <PanelRightClose className="h-[18px] w-[18px]" /> : <PanelRightOpen className="h-[18px] w-[18px]" />}
                    <span className="hidden md:inline">Details</span>
                  </button>
                  {selectedMedia.mediaType === 'video' ? (
                    <button type="button" aria-label="Download Video" title="Download Video" onClick={() => handleDownloadPNG(selectedMedia)}>
                      <Download className="h-[18px] w-[18px]" /><span className="hidden md:inline">Download Video</span>
                    </button>
                  ) : (
                    <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDownloadMenuId(null); }}
                      onKeyDown={event => {
                        if (event.key !== 'Escape' || downloadMenuId !== selectedMedia.id) return;
                        event.preventDefault();
                        event.currentTarget.querySelector('button')?.focus();
                        setDownloadMenuId(null);
                      }}>
                      <button type="button" aria-label="Download" title="Download" aria-expanded={downloadMenuId === selectedMedia.id} onClick={event => handleDownloadClick(event, selectedMedia.id)}>
                        <Download className="h-[18px] w-[18px]" /><span className="hidden md:inline">Download</span>
                      </button>
                      {downloadMenuId === selectedMedia.id && (
                        <div role="group" aria-label="Download format" className="pr-popover pr-detail-download">
                          <button type="button" title="Download original" onClick={() => handleDownloadPNG(selectedMedia)}>
                            <Download className="h-4 w-4" />{(selectedMedia.nanoBanana3Result?.svg && !selectedMedia.nanoBanana3Result?.images?.length ? 'svg' : selectedMedia.nanoBanana3Options?.outputFormat || selectedMedia.seedreamOptions?.outputFormat || selectedMedia.openaiImageOptions?.outputFormat || 'png').toUpperCase()}
                          </button>
                          <button type="button" title="Download JPEG" onClick={() => handleDownloadJPEG(selectedMedia)}><Download className="h-4 w-4" />JPG</button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {!isEditingSelectedMedia && selectedIndex >= 0 && navigableImages.length > 1 && <>
                  <div className="pr-detail-count" aria-live="polite" aria-atomic="true">
                    {selectedIndex + 1} / {navigableImages.length}
                    {selectedMedia.mediaType !== 'video' && <span className="sr-only"> · Swipe to browse · Swipe down to close</span>}
                  </div>
                  <button type="button" className="pr-icon disabled:opacity-40" aria-label="Previous gallery item" title="Previous gallery item" disabled={selectedIndex === 0}
                    onClick={event => { event.stopPropagation(); handleNavigate(-1); }}><ChevronLeft className="h-5 w-5" /></button>
                  <button type="button" className="pr-icon disabled:opacity-40" aria-label="Next gallery item" title="Next gallery item" disabled={selectedIndex === navigableImages.length - 1}
                    onClick={event => { event.stopPropagation(); handleNavigate(1); }}><ChevronRight className="h-5 w-5" /></button>
                </>}
              </div>
            </div>
            {downloadError?.id === selectedMedia.id && <p role="alert" className="flex items-center gap-3 rounded-2xl bg-red-950/80 px-4 py-2 text-sm text-red-200 [overflow-wrap:anywhere]">
              {downloadError.message}
              <button type="button" className="ml-auto p-2" aria-label="Dismiss download error" onClick={() => setDownloadError(null)}><X className="h-4 w-4" /></button>
            </p>}
            <div className="pr-detail-work" key={selectedMedia.id}
              ref={work => {
                // On phones the whole page scrolls; each item starts at its top.
                if (!work || work.dataset.entered) return;
                work.dataset.entered = 'true';
                work.closest('.pr-detail')?.scrollTo?.(0, 0);
              }}>
              <div
                ref={viewerRef}
                className={`pr-detail-view flex flex-col items-center ${detailViewerLayout}`}
                data-gallery-viewer="true"
                data-media={selectedMedia.mediaType}
                style={isEditingSelectedMedia || selectedMedia.mediaType === 'video' ? undefined : {
                  touchAction: 'pan-y pinch-zoom', transform: 'translateY(var(--gallery-pull-y, 0px))', opacity: 'var(--gallery-pull-opacity, 1)',
                }}
                onTouchStart={handleViewerTouchStart}
                onTouchMove={handleViewerTouchMove}
                onTouchEnd={handleViewerTouchEnd}
                onTouchCancel={() => { viewerSwipeRef.current = null; resetViewerPull(); }}
                onClickCapture={event => {
                  if (Date.now() < suppressViewerClickUntilRef.current) { event.preventDefault(); event.stopPropagation(); }
                }}
                onClick={() => { if (!isEditingSelectedMedia) setSelectedMediaId(null); }}
              >
                {selectedMedia.mediaType === 'video' ? (
                  brokenLinks.has(selectedMedia.url) ? (
                    <div className="flex max-h-full max-w-md flex-col items-center gap-3 overflow-y-auto p-4 text-center text-sm text-gray-300 [overflow-wrap:anywhere]" onClick={event => event.stopPropagation()}>
                      <AlertCircle className="h-9 w-9 shrink-0 text-red-400" />
                      <span className="font-semibold text-white">Video unavailable</span>
                      <span>{selectedMedia.error || brokenVideoExpiryText(selectedMedia)}</span>
                      {!isReadOnly && <div className="flex flex-wrap items-center justify-center gap-2">
                        {selectedMedia.taskId && onRecoverVideo && (
                          <button onClick={event => { event.stopPropagation(); handleRecoverBrokenVideo(selectedMedia); setSelectedMediaId(null); }}
                            className="pr-primary flex min-h-11 items-center gap-1.5 px-4 text-sm font-medium">
                            <RefreshCw className="h-3.5 w-3.5" /> Retry recovery
                          </button>
                        )}
                        <button onClick={event => { event.stopPropagation(); if (handleRemoveBroken(selectedMedia)) setSelectedMediaId(null); }}
                          className="flex min-h-11 items-center gap-1.5 rounded-full border border-red-400/40 bg-red-950/60 px-4 text-sm font-medium text-red-100 hover:bg-red-900">
                          <Trash2 className="h-3.5 w-3.5" /> Remove from gallery
                        </button>
                      </div>}
                    </div>
                  ) : (
                    <CustomVideoPlayer
                      key={selectedMedia.id}
                      src={selectedMedia.url}
                      sourceVideoId={selectedMedia.id}
                      folderId={selectedMedia.folderId === undefined ? currentFolderId ?? null : selectedMedia.folderId}
                      onCaptureFrame={!isReadOnly && onSaveCapturedFrame ? async request => {
                        const sourceId = selectedMedia.id;
                        const savedId = await onSaveCapturedFrame(request);
                        if (selectedMediaIdRef.current === sourceId) setSelectedMediaId(savedId);
                        return savedId;
                      } : undefined}
                      onError={() => handleMediaBroken(selectedMedia)}
                    />
                  )
                ) : !isEditingSelectedMedia ? savedEditSource.source ? (
                  <ImageEditComparison key={`${selectedMedia.id}:${savedEditSource.source.id}`} source={savedEditSource.source} result={selectedMedia} refreshSource={refreshComparisonSource} expanded={!isDetailsVisible} fill normalResult={normalDetailImage} />
                ) : <>
                  {normalDetailImage}
                  {savedEditSource.isEditedImage && <div className="flex shrink-0 items-center gap-2 p-2 text-xs text-gray-300" role="status" onClick={event => event.stopPropagation()}>
                    {savedEditSource.loadingSource ? 'Loading source for comparison…' : 'Source image unavailable for comparison.'}
                    {savedEditSource.canRetrySource && <button type="button" onClick={savedEditSource.retrySource} className="pr-secondary min-h-10 px-3">Retry</button>}
                  </div>}
                </> : null}
                {canEditSelectedMedia && (isEditingSelectedMedia || isDetailsVisible) && <div className={`flex w-full shrink-0 flex-col items-center ${isEditingSelectedMedia ? 'md:my-auto' : 'pr-detail-edit-start py-2'}`} onClick={event => event.stopPropagation()}>
                  <LazyDialogErrorBoundary inline>
                    <React.Suspense fallback={<div role="status" className="flex items-center gap-2 py-4 text-sm text-gray-300"><Loader2 className="h-4 w-4 motion-safe:animate-spin" />Loading edit controls…</div>}>
                      <GalleryImageEditor key={selectedMedia.id} image={selectedMedia} images={images} isEditing={isEditingSelectedMedia} onStart={() => setEditingMediaId(selectedMedia.id)} onGenerate={onEditGenerate!} onClose={() => { if (!isDetailsVisible) detailsToggleRef.current?.focus({ preventScroll: true }); setEditingMediaId(null); }} onEditResult={result => { setSelectedMediaId(result.id); setEditingMediaId(result.id); }} initialTextModel={imageEditTextModel} refreshSource={refreshComparisonSource} />
                    </React.Suspense>
                  </LazyDialogErrorBoundary>
                </div>}
              </div>

              <aside id="gallery-details-pane" data-gallery-details-pane hidden={!isDetailsVisible} aria-label={isEditingSelectedMedia ? 'Source details' : 'Details'}
                className={`pr-panel pr-detail-info shrink-0 ${isDetailsVisible ? 'block' : 'hidden'} space-y-4`}>
                <div>
                  <div className="pr-detail-heading">
                    <div className="min-w-0 flex-1">
                      <p className="pr-label">{isEditingSelectedMedia ? 'Source details' : selectedMedia.mediaType === 'video' ? 'Video' : 'Image'} · {new Date(selectedMedia.createdAt).toLocaleString()}</p>
                      <h2 className="pr-title" dir="auto">{readReferencePrompt(selectedMedia.originalPrompt || selectedMedia.prompt || 'Details', selectedMedia.referenceImages)}</h2>
                    </div>
                    {!isReadOnly && <button type="button" title="Favorite" aria-pressed={Boolean(selectedMedia.isFavorite)} className="pr-icon" onClick={() => onToggleFavorite?.(selectedMedia)}>
                      <Heart className={`h-5 w-5 ${selectedMedia.isFavorite ? 'fill-current' : ''}`} />
                    </button>}
                  </div>
                  <MediaTones src={selectedMedia.thumbnailUrl || (selectedMedia.mediaType === 'video' ? undefined : selectedMedia.url)} />
                  <div className="pr-detail-quick">
                    {!isReadOnly && <>
                      <button type="button" onClick={() => { onRecreate(selectedMedia); setSelectedMediaId(null); }}
                        className="pr-primary"><Sparkles className="h-5 w-5" /> Re-create</button>
                      <button type="button" onClick={() => { onUseAsReference(selectedMedia); setSelectedMediaId(null); }}
                        className="pr-secondary"><ImagePlus className="h-4 w-4" /> Reference</button>
                      {onGenerateVariation && canGenerateVariation(selectedMedia) && <VariationButton media={selectedMedia} onGenerate={onGenerateVariation} />}
                    </>}
                    {isComparableImage(selectedMedia) && <button type="button" aria-label="Preview thumbnail on YouTube" title="YouTube Preview" onClick={() => setIsYouTubePreviewOpen(true)}
                      className="pr-secondary"><Play className="h-4 w-4 text-red-400" /> YouTube</button>}
                  </div>
                </div>
                {detailsUnavailable && <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-amber-200">Full details unavailable. Showing available information.</span>
                  <button type="button" onClick={retryDetails} disabled={loadingDetails} className="pr-secondary min-h-10 px-3 disabled:opacity-40">Retry</button>
                </div>}
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 className="pr-label">{imageGenerationPrompt ? 'Generation prompt' : 'Prompt'}</h3>
                    <button type="button" onClick={() => handleCopyPrompt(selectedPrompt)}
                      disabled={!selectedPrompt} className="pr-detail-copy" title={promptCopied ? 'Copied' : 'Copy prompt'}>
                      {promptCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{promptCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <DetailPrompt text={selectedPrompt} />
                </div>
                <PromptPreparationDetails media={selectedMedia} />
                {!museMode && selectedMedia.providerExpandedPrompt && (
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div>
                        <h3 className="pr-label">Provider Expanded Prompt</h3>
                        <p className="mt-1 text-xs text-gray-400">Final prompt returned by the generation provider</p>
                      </div>
                      <button type="button" onClick={() => handleCopyProviderPrompt(selectedMedia.providerExpandedPrompt || '')}
                        className="pr-detail-copy" title={providerPromptCopied ? 'Copied' : 'Copy provider-expanded prompt'}>
                        {providerPromptCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{providerPromptCopied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="pr-detail-prompt pr-field p-3" dir="auto">{selectedMedia.providerExpandedPrompt}</p>
                  </div>
                )}
                {selectedProvider && <div className="pr-field p-3">
                  <p className="pr-label">Provider</p>
                  <p className="mt-1 text-sm text-white">{PROVIDER_LABELS[selectedProvider]}</p>
                  {selectedMedia.providerModel && <p className="mt-1 break-all text-xs text-gray-300">{selectedMedia.providerModel}</p>}
                </div>}
              {selectedMedia.mediaType === 'video' ? (
                <div className="pr-detail-specs">
                  <div>
                    <div className="pr-detail-spec-label"><Ratio className="h-3.5 w-3.5" /><span>Ratio</span></div>
                    <span className="text-sm font-semibold text-white">
                      {museMode ? getGalleryMuseRatio(museMode, selectedMedia.videoAspectRatio)
                        : selectedMedia.videoOperation === 'edit' || selectedMedia.videoOperation === 'extend' || selectedMedia.videoOperation === 'upscale'
                        ? 'Source'
                        : selectedMedia.videoAspectRatio || selectedMedia.aspectRatio || '—'}
                    </span>
                  </div>
                  <div>
                    <div className="pr-detail-spec-label"><Scan className="h-3.5 w-3.5" /><span>Quality</span></div>
                    <span className="text-sm font-semibold text-white">{selectedMedia.videoQuality || '—'}</span>
                  </div>
                  <div>
                    <div className="pr-detail-spec-label"><Clock className="h-3.5 w-3.5" /><span>Duration</span></div>
                    <span className="text-sm font-semibold text-white">
                      {museMode ? `${selectedMedia.videoDuration ?? 5}s`
                        : selectedMedia.h3MaxMode && H3_MAX_CAPABILITIES[selectedMedia.h3MaxMode]?.duration === null
                        ? selectedMedia.videoOutputDuration ? `${Number(selectedMedia.videoOutputDuration.toFixed(1))}s` : '—'
                        : selectedMedia.videoDuration === -1 ? 'Auto' : selectedMedia.videoDuration ? `${selectedMedia.videoDuration}s` : '—'}
                    </span>
                  </div>
                  <div>
                    <div className="pr-detail-spec-label"><Video className="h-3.5 w-3.5" /><span>Model</span></div>
                    <span className="text-sm font-semibold text-white">
                      {selectedMedia.videoModel === 'seedance-2.5' && selectedMedia.generationProvider === 'evolink'
                        ? 'Seedance 2.5 Relaxed'
                        : selectedMedia.videoModel === HAPPY_WAN_MODEL
                          ? getHappyWanLabel(resolveHappyWanTier(selectedMedia.happyWanOptions, selectedMedia.falEndpoint))
                          : selectedMedia.videoModel ? getVideoModelLabel(selectedMedia.videoModel) : '—'}
                    </span>
                  </div>
                  <div>
                    <div className="pr-detail-spec-label"><Film className="h-3.5 w-3.5" /><span>Action</span></div>
                    <span className="text-sm font-semibold text-white">
                      {museMode ? MUSE_VIDEO_2_MODE_LABELS[museMode]
                        : selectedMedia.generationProvider === 'evolink' && selectedMedia.videoModel === 'minimax-h3'
                        ? selectedMedia.h3MaxMode === 'reference_to_video' ? 'Reference to Video' : selectedMedia.h3MaxMode === 'image_to_video' ? 'Image to Video' : 'Text to Video'
                        : selectedMedia.videoModel === 'magi-2'
                          ? selectedMedia.magi2Mode === 'image_to_video' ? 'First / last frames' : selectedMedia.magi2Mode === 'reference_to_video' ? 'Reference to Video' : 'Text to Video'
                        : selectedMedia.videoModel === HAPPY_WAN_MODEL
                          ? HAPPY_WAN_MODE_LABELS[
                              parseHappyWanEndpoint(selectedMedia.falEndpoint)?.mode
                              ?? getHappyWanMode({
                                videoOperation: selectedMedia.videoOperation || 'generate',
                                referenceImages: selectedMedia.referenceImages || [],
                                referenceVideos: selectedMedia.referenceVideos || [],
                                referenceAudios: selectedMedia.referenceAudios || [],
                              })
                            ]
                        : selectedMedia.generationProvider === 'fal' && isStoredFalSeedanceModel(selectedMedia.videoModel) && selectedMedia.videoOperation !== 'edit' && selectedMedia.videoOperation !== 'extend'
                          ? selectedMedia.falEndpoint?.endsWith('/image-to-video') ? 'First / last frames'
                            : selectedMedia.videoOperation === 'reference_edit' || selectedMedia.falEndpoint?.endsWith('/reference-to-video') ? 'Reference to video'
                            : selectedMedia.falEndpoint?.endsWith('/text-to-video') ? 'Text to video' : 'Generate'
                        : selectedMedia.videoOperation === 'reference_edit'
                        ? 'Ref Edit'
                        : selectedMedia.videoOperation === 'edit'
                          ? 'Edit'
                          : selectedMedia.videoOperation === 'extend'
                            ? 'Extend'
                            : selectedMedia.videoOperation === 'upscale' ? 'Upscale' : selectedMedia.h3MaxMode === 'lip_sync' ? 'Lip Sync'
                              : selectedMedia.h3MaxMode === 'recast' ? 'Recast'
                                : selectedMedia.h3MaxMode === 'relight' ? 'Relight'
                                  : selectedMedia.h3MaxMode === 'extend_video' ? 'Extend'
                                    : selectedMedia.h3MaxMode === 'insert_video' ? 'Insert'
                                      : 'Generate'}
                    </span>
                  </div>
                  {(museMode || selectedMedia.videoModel === 'magi-2' || selectedMedia.videoModel === HAPPY_WAN_MODEL) && (
                    <div>
                      <div className="pr-detail-spec-label">Generated audio</div>
                      <span className="text-sm font-semibold text-white">{museMode ? 'On (synchronized)' : selectedMedia.audioEnabled === false ? 'Off' : 'On'}</span>
                    </div>
                  )}
                  {selectedMedia.generationProvider === 'fal' && isStoredFalSeedanceModel(selectedMedia.videoModel) && selectedMedia.falSeedanceOptions && (
                    <div className="pr-field col-span-2 p-3 text-sm text-gray-200">
                      <span className="font-semibold">Requested output: </span>
                      {(selectedMedia.falSeedanceOptions.outputFormat || 'mp4').toUpperCase()} · {selectedMedia.falSeedanceOptions.codec || (selectedMedia.videoModel === 'seedance-2.5' ? 'H264' : 'auto')} codec · {selectedMedia.falSeedanceOptions.bitrateMode || (selectedMedia.videoModel === 'seedance-2.5' ? 'high' : 'standard')} bitrate
                      {selectedMedia.falSeedanceOptions.draft && ' · Draft preview'}{selectedMedia.falSeedanceOptions.returnLastFrame && ' · Last frame requested'}
                    </div>
                  )}
                  {selectedMedia.generationProvider === 'fal' && isStoredFalSeedanceModel(selectedMedia.videoModel) && selectedMedia.falSeedanceResult && (
                    <div className="pr-field col-span-2 space-y-2 p-3 text-sm text-gray-200">
                      {selectedMedia.falSeedanceResult.seed != null && <p>Generation seed: {selectedMedia.falSeedanceResult.seed}</p>}
                      {selectedMedia.videoModel === 'seedance-2.5' && selectedMedia.falSeedanceResult.draftId && <p className="break-all">Draft ID (valid for 14 days): <code>{selectedMedia.falSeedanceResult.draftId}</code></p>}
                      {selectedMedia.falSeedanceResult.lastFrameUrl && <LastFramePreview source={selectedMedia.falSeedanceResult.lastFrameUrl} />}
                    </div>
                  )}
                  {(selectedVideoCost || museMode) && (
                    <div>
                      <div className="pr-detail-spec-label">{selectedVideoCost?.source === 'provider_actual' ? 'Actual Cost' : 'Est. Cost'}</div>
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-green-400">
                          {selectedVideoCost ? `$${selectedVideoCost.usd.toFixed(
                            selectedVideoCost.source === 'provider_actual' || selectedMedia.videoModel === 'minimax-h3' || museMode ? 4 : 3
                          )}` : 'Unavailable'}
                        </span>
                        {selectedVideoCost?.credits != null && (
                          <span className="text-xs text-gray-300">{selectedVideoCost.credits.toFixed(1)} credits</span>
                        )}
                      </div>
                    </div>
                  )}
                  {selectedMedia.generationTime != null && (
                    <div>
                      <div className="pr-detail-spec-label"><Clock className="h-3.5 w-3.5" /><span>Gen Time</span></div>
                      <span className="text-sm font-semibold text-white">
                        {selectedMedia.generationStartedAt == null
                          && selectedMedia.generationCompletedAt == null
                          && selectedMedia.generationTime < 10
                          ? 'Unavailable'
                          : selectedMedia.generationTime >= 60
                            ? `${Math.floor(selectedMedia.generationTime / 60)}m ${selectedMedia.generationTime % 60}s`
                            : `${selectedMedia.generationTime}s`}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
              <div className="pr-detail-specs">
                <div>
                  <div className="pr-detail-spec-label"><Scan className="h-3.5 w-3.5" /><span>Resolution</span></div>
                  <span className="text-sm font-semibold text-white">{selectedMedia.imageOutputSize || (isStoredOpenAIImageModel(selectedMedia.imageModel) ? 'Unavailable' : selectedMedia.resolution)}</span>
                  {selectedMedia.imageRequestedSize && (
                    <span className={`mt-1 block text-xs ${hasImageSizeMismatch(selectedMedia) ? 'text-amber-300' : 'text-gray-300'}`}>
                      Requested: {selectedMedia.imageRequestedSize}
                      {hasImageSizeMismatch(selectedMedia) && <span className="block">Output size differs</span>}
                    </span>
                  )}
                </div>
                <div>
                  <div className="pr-detail-spec-label"><Ratio className="h-3.5 w-3.5" /><span>Aspect Ratio</span></div>
                  <span className="text-sm font-semibold text-white">{getImageOutputRatio(selectedMedia.imageOutputSize) || selectedMedia.aspectRatio}</span>
                </div>
                <div className="col-span-2">
                  <div className="pr-detail-spec-label"><ImageIcon className="h-3.5 w-3.5" /><span>Model</span></div>
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold text-white">{getImageModelLabel(selectedMedia.imageModel)}</span>
                    <span className="font-mono text-xs text-gray-300">{selectedMedia.imageModel || DEFAULT_IMAGE_MODEL}</span>
                    {selectedMedia.openaiImageOptions && <span className="mt-1 text-xs text-gray-400">{selectedMedia.openaiImageOptions.quality} · {selectedMedia.openaiImageOptions.outputFormat.toUpperCase()}</span>}
                  </div>
                </div>
                <div>
                  <div className="pr-detail-spec-label">{selectedMedia.generationCost?.source === 'provider_actual' ? 'Actual Cost' : selectedMedia.generationCost?.source === 'provider_usage' ? 'Usage Cost' : 'Est. Cost'}</div>
                  <span className="text-sm font-semibold text-green-400">
                    {selectedMedia.generationCost ? `$${selectedMedia.generationCost.usd.toFixed(4)}` : (isStoredOpenAIImageModel(selectedMedia.imageModel) || selectedMedia.imageModel === 'seedream-5.5' || selectedMedia.imageModel === 'gemini-nano-banana-2.1' || selectedMedia.imageModel === NANO_BANANA_3_MODEL) || selectedMedia.generationProvider ? 'Unavailable' : `~$${estimateImageCost(
                      (selectedMedia.imageModel as keyof typeof IMAGE_COST_PER_GEN) || DEFAULT_IMAGE_MODEL,
                      selectedMedia.resolution,
                      1,
                      selectedMedia.aspectRatio,
                      (selectedMedia.referenceImages?.length || 0) > 0,
                    )?.toFixed(3)}`}
                  </span>
                </div>
                {selectedGenerationTime && <div>
                  <div className="pr-detail-spec-label"><Clock className="h-3.5 w-3.5" /><span>Gen Time</span></div>
                  <span className="text-sm font-semibold text-white">{selectedGenerationTime}</span>
                </div>}
              </div>
              )}

              {selectedMedia.mediaType === 'image' && (selectedMedia.imageOperation || selectedMedia.seedreamOptions || selectedMedia.nanoBanana3Options) && <div className="pr-field space-y-1 p-3 text-sm text-gray-300">
                <div className="font-semibold text-gray-200">Image action: {selectedMedia.imageModel === NANO_BANANA_3_MODEL && selectedMedia.nanoBanana3Options
                  ? NANO_BANANA_3_MODE_LABELS[normalizeNanoBanana3Options(selectedMedia.nanoBanana3Options).mode]
                  : selectedMedia.imageModel === 'seedream-5.5' && selectedMedia.seedreamOptions?.mode === 'layerize' ? 'Layerize' : selectedMedia.imageOperation === 'edit' || selectedMedia.imageModel === 'seedream-5.5' && selectedMedia.seedreamOptions?.mode === 'edit' ? 'Edit' : 'Generate'}</div>
                {selectedMedia.imageModel === 'seedream-5.5' && selectedMedia.seedreamOptions && <>
                  {selectedMedia.seedreamOptions.mode === 'layerize' ? <p>Requested up to {selectedMedia.seedreamOptions.maxImages ?? DEFAULT_SEEDREAM_OPTIONS.maxImages} layers · OCR {selectedMedia.seedreamOptions.enableTextRecognition ? 'on' : 'off'}</p>
                    : <p>Requested images: {selectedMedia.seedreamOptions.numImages ?? DEFAULT_SEEDREAM_OPTIONS.numImages} · Background: {selectedMedia.seedreamOptions.background || DEFAULT_SEEDREAM_OPTIONS.background}</p>}
                  <p>Output: {(selectedMedia.seedreamOptions.outputFormat || DEFAULT_SEEDREAM_OPTIONS.outputFormat).toUpperCase()}</p>
                </>}
                {selectedMedia.imageModel === NANO_BANANA_3_MODEL && selectedMedia.nanoBanana3Options && (() => {
                  const nb3Opts = normalizeNanoBanana3Options(selectedMedia.nanoBanana3Options);
                  return <>
                    <p>Thinking: {nb3Opts.thinkingLevel} · Ratio: {nb3Opts.aspectRatio} · Resolution: {nb3Opts.resolution}</p>
                    {(nb3Opts.mode === 'generate' || nb3Opts.mode === 'edit' || nb3Opts.mode === 'video-to-image') && (
                      <p>Output: {nb3Opts.outputFormat.toUpperCase()} · Requested images: {nb3Opts.numImages}{nb3Opts.mode !== 'video-to-image' ? ` · Background: ${nb3Opts.background}` : ''}</p>
                    )}
                    {nb3Opts.mode === 'layer-decomposition' && <p>Requested layers: {nb3Opts.layers.filter(s => s.trim()).length || nb3Opts.numLayers}</p>}
                    {nb3Opts.mode === 'segment' && <p>Placement: {nb3Opts.placement}{nb3Opts.objects.filter(s => s.trim()).length ? ` · Targets: ${nb3Opts.objects.filter(s => s.trim()).join(', ')}` : ''}</p>}
                    {nb3Opts.mode === 'dense-perception' && <p>Task: {nb3Opts.perceptionTask}{nb3Opts.perceptionTarget.trim() ? ` · Target: ${nb3Opts.perceptionTarget}` : ''}</p>}
                  </>;
                })()}
              </div>}

              {!!selectedMedia.seedreamResult?.images.length && <div key={selectedMedia.id}>
                <SeedreamResultDetails result={selectedMedia.seedreamResult}
                  onUseAsReference={isReadOnly ? undefined : url => onUseAsReference({ ...selectedMedia, url })} />
              </div>}

              {selectedMedia.nanoBanana3Result && (selectedMedia.nanoBanana3Result.images.length > 0 || selectedMedia.nanoBanana3Result.svg || selectedMedia.nanoBanana3Result.description) && (
                <div key={`nb3-${selectedMedia.id}`}>
                  <NanoBanana3ResultDetails result={selectedMedia.nanoBanana3Result}
                    onUseAsReference={isReadOnly ? undefined : url => onUseAsReference({ ...selectedMedia, url })} />
                </div>
              )}

              <ImageEditDetails media={selectedMedia} images={images} onOpenSource={id => { setEditingMediaId(null); setSelectedMediaId(id); }} />

              {/* Reference Images Details */}
              {selectedReferenceImages.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Layers className="h-4 w-4 text-royal-300" />
                    <span className="pr-label">References ({selectedReferenceImages.length})</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {selectedReferenceImages.map((ref, idx) => {
                      const museLabel = museMode === 'image_to_video' ? 'First frame' : museMode ? `@Image${idx + 1}` : undefined;
                      if (!ref.data) return (
                        <div key={idx} className="grid aspect-square place-content-center rounded-lg border border-gray-700 bg-black/50 text-center text-xs text-gray-400">
                          {museLabel}<br />Unavailable
                        </div>
                      );
                      const markerBadges: { label: string; className: string }[] = [];
                      const person = selectedPersonGroups.find(group => group.id === getPersonId(ref));
                      const isEditSource = ref === selectedEditSourceReference;
                      markerBadges.push({ label: museLabel || (isEditSource ? 'Edit source' : person?.label || 'Ref'), className: isEditSource ? 'bg-royal-300 text-royal-950' : person ? 'text-black' : 'bg-royal-950/90 text-white' });

                      if (!museMode && ref.isDraftImage) {
                        markerBadges.push({
                          label: 'Draft',
                          className: 'bg-royal-600 text-white'
                        });
                      }

                      return (
                        <div
                          key={idx}
                          role="button"
                          tabIndex={0}
                          aria-label={museLabel ? `Preview ${museLabel}` : isEditSource ? 'Preview edit source reference' : `Preview reference photo ${idx + 1}`}
                          className="pr-field group relative isolate aspect-square cursor-pointer overflow-hidden"
                          onClick={e => openRefPreview(ref, e.currentTarget)}
                          onKeyDown={e => {
                            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                            e.preventDefault();
                            openRefPreview(ref, e.currentTarget);
                          }}
                        >
                          <img src={ref.data} alt={museLabel || (isEditSource ? 'Edit source reference' : 'Reference image')} className="w-full h-full object-cover" />

                          <div className="absolute top-1 left-1 right-1 flex flex-col items-start gap-1 z-20 pointer-events-none">
                            {markerBadges.map((badge, badgeIndex) => (
                              <span
                                key={`${idx}-${badge.label}-${badgeIndex}`}
                                className={`max-w-full truncate rounded-full px-1.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                                style={badgeIndex === 0 && person && !isEditSource ? { backgroundColor: personColor(person.id) } : undefined}
                              >
                                {badge.label}
                              </span>
                            ))}
                          </div>

                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <ZoomIn className="w-5 h-5 text-white" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedMedia.mediaType === 'video' && selectedReferenceVideos.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Video className="h-4 w-4 text-royal-300" />
                    <span className="pr-label">Video References ({selectedReferenceVideos.length})</span>
                  </div>
                  {museMode === 'continue_video' && <p className="mb-3 text-xs text-gray-400">Only the new clip is returned. The cost includes up to the last 30s of the previous video.</p>}
                  {museMode === 'video_to_video' && <p className="mb-3 text-xs text-gray-400">The cost includes all source videos and the generated clip.</p>}
                  <div className="space-y-3">
                    {selectedReferenceVideos.map((ref, idx) => {
                      const label = museMode === 'continue_video' ? 'Previous video' : museMode === 'video_to_video' ? `@Video${idx + 1}`
                        : ref.isContinuation ? 'Continuation' : 'Reference';
                      return (
                        <div key={`${ref.id}-${idx}`} className="pr-field overflow-hidden">
                          {ref.url ? (
                            <div className="aspect-video bg-black">
                              <video src={ref.url} aria-label={label} controls muted preload="metadata" className="w-full h-full object-contain" />
                            </div>
                          ) : <p className="p-3 text-xs text-gray-400">Preview unavailable</p>}
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                            <span className="font-medium text-gray-200">{label}</span>
                            <span className="text-gray-300">
                              {museMode && ref.duration != null && ref.duration > 0 && `${Number(ref.duration.toFixed(2))}s · `}{ref.mimeType || 'video/mp4'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedMedia.mediaType === 'video' && selectedReferenceAudios.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Volume2 className="h-4 w-4 text-royal-300" />
                    <span className="pr-label">Audio References ({selectedReferenceAudios.length})</span>
                  </div>
                  {museMode && <p className="mb-3 text-xs text-gray-400">Only the first 30s of each audio reference are used.</p>}
                  <div className="space-y-2">
                    {selectedReferenceAudios.map((ref, idx) => {
                      const label = museMode ? `@Audio${idx + 1}${ref.name ? ` · ${ref.name}` : ''}` : ref.name || `Audio ${idx + 1}`;
                      return (
                        <div key={`${ref.id}-${idx}`} className="pr-field p-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-300">
                            <span className="font-semibold">{label}</span>
                            <span>{ref.mimeType || 'audio'}</span>
                          </div>
                          {ref.url ? <audio src={ref.url} aria-label={label} controls className="w-full h-8" />
                            : <p className="text-xs text-gray-400">Preview unavailable</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

                <div className="pr-detail-actions">
                  <button type="button" onClick={() => setSelectedMediaId(null)} aria-label="Close details" title="Close details"
                    className="flex min-h-11 items-center gap-2 text-sm text-gray-300 hover:text-white"><X className="h-4 w-4" /> Close details</button>
                  {!isReadOnly && <button type="button" onClick={() => { onDelete(selectedMedia); setSelectedMediaId(null); }}
                    className="flex min-h-11 items-center gap-2 text-sm text-red-200 hover:text-red-100" title="Delete"><Trash2 className="h-4 w-4" /> Delete</button>}
                </div>
              </aside>
            </div>
            {isDetailsVisible && !isEditingSelectedMedia && selectedIndex >= 0 && navigableImages.length > 1 && (() => {
              const start = Math.max(0, Math.min(selectedIndex - 5, navigableImages.length - 11));
              return <nav aria-label="Gallery filmstrip" className="pr-detail-film"
                ref={strip => {
                  if (!strip || strip.dataset.current === selectedMedia.id) return;
                  const active = strip.querySelector('[aria-current]') as HTMLButtonElement | null;
                  if (!active) return;
                  strip.dataset.current = selectedMedia.id;
                  strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
                  if (strip.contains(document.activeElement)) active.focus({ preventScroll: true });
                }}
                onKeyDown={event => {
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                  event.preventDefault();
                  handleNavigate(event.key === 'ArrowLeft' ? -1 : 1);
                }}>
                {navigableImages.slice(start, start + 11).map((item, offset) => {
                  const position = start + offset;
                  const active = position === selectedIndex;
                  const video = item.mediaType === 'video';
                  return <button type="button" key={item.id} aria-current={active || undefined} tabIndex={active ? 0 : -1}
                    aria-label={`${video ? 'Video' : 'Image'} ${position + 1}: ${readReferencePrompt(item.prompt || '', item.referenceImages).slice(0, 80) || new Date(item.createdAt).toLocaleString()}`}
                    title={readReferencePrompt(item.prompt || '', item.referenceImages).slice(0, 120)} onClick={() => { if (!active) handleNavigate(position - selectedIndex); }}>
                    <span className="pr-detail-film-tile" aria-hidden="true">
                      <span className="flex items-center gap-1 text-xs">{video ? <Film className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}{position + 1}</span>
                      {item.thumbnailUrl && item.thumbnailUrl !== item.url && <FilmstripThumbnail src={item.thumbnailUrl} />}
                      {video && <Play className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-black/70 p-0.5 text-white" />}
                    </span>
                  </button>;
                })}
              </nav>;
            })()}
          </div>
        </section>
      )}
    </div>
  );
};
