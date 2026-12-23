import { isLocalWorkspace } from './lib/config/runtimeConfig';
import { WorkspaceSettingsDialog, useSpendingStatus } from './components/WorkspaceBar';
import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import { Controls, galleryVideoDuration, getH3ReferenceLimits } from './components/Controls';
import { getReferenceImageLimit } from './lib/images/imageReferences';
import { Gallery } from './components/Gallery';
import { HistoryPanel } from './components/HistoryPanel';
import { AuthBoundary } from './components/AuthBoundary';
import { startTextPreferencesSync } from './services/textPreferencesService';
import { AdminPanel, type AdminTab } from './components/AdminPanel';
import { ToastContainer, useToast } from './components/Toast';
import { AdminUserSummary, GenerationConfig, GeneratedMedia, Template, UserProfile, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, getActiveImageModel, getActiveVideoModel, isEnhancedPromptStale } from './types';
import { generateMedia, brainstormIdeas, generatePromptVariation } from './services/geminiService';
import * as workspaceStorage from './services/storageService';
import { resumeOpenAIImage, recoverOpenAIImage } from './services/openaiImageService';
import { getOpenAIImageOptions, getOpenAIImageSize, isOpenAIImageModel, isStoredOpenAIImageModel } from './lib/images/openaiImage';
import { brainstormImageCount } from './lib/brainstorm/brainstormLabels';
import { createBrainstormBatch, type BrainstormGenerationRequest, type BrainstormBatchState } from './lib/brainstorm/brainstormGeneration';
import { BrainstormSampleReview } from './components/BrainstormSampleReview';
import { getImageCostHistory } from './services/imageCostHistory';
import type { ImageCostSample } from './lib/images/imageCostPreview';
import { FalImageTaskFailedError, pollImageTask, resumeGptImage2Task } from './services/falImageService';
import { createVideoTask, pollVideoTask, logVideoUsage, RecoverableVideoTaskError, isRecoverableVideoTaskError } from './services/runwayService';
import { videoDraftError } from './lib/video/videoDraftValidation';
import { isFalSeedanceModel, falSeedanceLimits } from './lib/video/falSeedance25';
import { getMagi2Limits } from './lib/video/magi2Config';
import { estimateMuseVideo2Cost, getMuseVideo2DurationError, getMuseVideo2Limits, MUSE_VIDEO_2_MODEL } from './lib/video/museVideo2';
import { OMNI_MODEL, OMNI_LIMITS } from './lib/video/omniFlash';
import { DEFAULT_HAPPY_WAN_OPTIONS, getHappyWanLimits, getHappyWanTier, HAPPY_WAN_MODEL } from './lib/video/happyWan';
import { EVO_H3_CAPABILITIES } from './lib/video/evoH3Max';
import { getEvoH3DraftMode } from './lib/video/evoH3MaxConfig';
import { isSeedreamEndpoint, SEEDREAM_MODEL } from './lib/images/seedream55';
import { getImageOperation } from './lib/images/imageOperation';
import { selectProvider } from './services/providerRouting';
import { getSession, supabase } from './services/authService';
import { H3_MAX_CAPABILITIES } from './lib/video/h3Max';
import { getH3MaxMode } from './lib/video/h3MaxConfig';
import { parseErrorMessage } from './services/generationErrors';
import { mergePersonReferenceInputs } from './lib/references/personReferences';
import { createRecreateConfig, mergeRecreateHydration, mergeRecreateMedia, restoreRecreateReferences, sanitizeFalSeedanceOptions } from './lib/gallery/recreateDraft';
import { resolveImageDraft } from './lib/images/imageDraftValidation';
import { prepareProtectedImageSource, finishProtectedImageEdit } from './services/imageEditService';
import { getGalleryEditSourceId } from './lib/gallery/galleryEditJobs';
import { isStuckPendingMedia, VIDEO_SUBMISSION_HEARTBEAT_INTERVAL_MS } from './lib/gallery/stuckPending';
import { refreshPendingVideoSubmission, saveVideoTaskId, failStalePendingVideo, scheduleStaleVideoCheck, allowPeriodicStaleCheck } from './lib/gallery/videoSubmissionLease';
import { formatFrameTimestamp, inferAspectRatio, inferResolutionLabel, type CapturedFrameSaveRequest } from './lib/video/frameCapture';
import { mergeLoadedGalleryHistory, planGalleryResume, renewGalleryLinks, type GalleryResumePlan } from './lib/gallery/galleryHistoryMerge';
import { hasUnresumableVideoSubmission, useUnloadWarning } from './lib/shared/unloadWarning';
import { mergeReconciledGalleryCosts } from './lib/gallery/galleryBillingRefresh';
import { describeMediaCount } from './lib/gallery/deleteConfirmation';
import { createPromptPreparation } from './lib/prompts/promptPreparation';
import { resolveTextModelPreferences } from './lib/prompts/textModels';


class DeletedVideoError extends Error { constructor() { super('The video was deleted.'); } }

const resolveImageModel = (value: unknown): GenerationConfig['imageModel'] => getActiveImageModel(value);


const mergeSavedMedia = (
  media: GeneratedMedia,
  savedResult?: { publicUrl: string; thumbnailUrl?: string; storagePath: string; thumbnailPath: string }
): GeneratedMedia => {
  if (!savedResult) return media;

  return {
    ...media,
    url: savedResult.publicUrl,
    thumbnailUrl: savedResult.thumbnailUrl || media.thumbnailUrl,
    storagePath: savedResult.storagePath,
    thumbnailPath: savedResult.thumbnailPath,
  };
};

const normalizeStoredMedia = (media: GeneratedMedia): GeneratedMedia => {
  let referenceImages = media.referenceImages || [];
  const legacyImage = (media as any).referenceImage;
  const legacyMimeType = (media as any).referenceImageMimeType;

  if (legacyImage && referenceImages.length === 0) {
    referenceImages = [{
      id: 'legacy-restored',
      data: legacyImage,
      mimeType: legacyMimeType || 'image/png',
    }];
  }

  return {
    ...media,
    referenceImages,
    referenceVideos: media.referenceVideos || [],
    referenceAudios: media.referenceAudios || [],
    mediaType: media.mediaType || 'image',
    videoOperation: media.mediaType === 'video' ? (media.videoOperation || 'generate') : undefined,
    videoPromptExpansionMode: media.mediaType === 'video' && media.videoModel !== HAPPY_WAN_MODEL && media.videoModel !== MUSE_VIDEO_2_MODEL
      ? (media.videoPromptExpansionMode || 'balanced') : undefined,
  };
};

const canResumeGalleryJob = (media: GeneratedMedia) => {
  if (media.status === 'pending' || media.status === 'processing') return true;
  return media.mediaType === 'video' && media.status === 'failed' && !!media.taskId
    && /insufficient credits|status.*unavailable|status check failed|failed to fetch|network/i.test(media.error || '');
};

/** The workspace session check failed. `completed` is set when it failed after the wrapped call had already finished, with that call's value in `result`. */
class SessionChangedError extends Error {
  completed?: { result: unknown };
  constructor(message: string, completed?: { result: unknown }) {
    super(message);
    this.completed = completed;
  }
}

export default function App() {
  return <AuthBoundary>{({ userId, profile }, onSignOut) => (
    <AuthorizedWorkspace key={userId} userId={userId} userProfile={profile} onSignOut={onSignOut} />
  )}</AuthBoundary>;
}

const AuthorizedWorkspace: React.FC<{
  userId: string;
  userProfile: UserProfile | null;
  onSignOut: () => Promise<void>;
}> = ({ userId, userProfile, onSignOut }) => {
  useEffect(() => startTextPreferencesSync(userId), [userId]);
  const isAuthenticated = true;
  const workspaceActive = useRef(true);
  const recreateLoadIdRef = useRef(0);
  useLayoutEffect(() => {
    workspaceActive.current = true;
    return () => {
      workspaceActive.current = false;
      recreateLoadIdRef.current += 1;
    };
  }, []);
  const assertWorkspaceSession = async (completed?: { result: unknown }) => {
    const changed = () => new SessionChangedError('Session changed. Sign in again to continue.', completed);
    let session: Awaited<ReturnType<typeof getSession>>;
    try {
      session = await getSession();
    } catch {
      throw changed();
    }
    if (!workspaceActive.current || session?.user.id !== userId) throw changed();
  };
  const withWorkspaceSession = <Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      await assertWorkspaceSession();
      const result = await operation(...args);
      await assertWorkspaceSession({ result });
      return result;
    };
  const saveImage = withWorkspaceSession((media: GeneratedMedia) => workspaceStorage.saveImage(media, userId));
  const saveVideo = withWorkspaceSession((media: GeneratedMedia) => workspaceStorage.saveVideo(media, userId));
  const getImages = withWorkspaceSession(workspaceStorage.getImages);
  const getImagesForUser = withWorkspaceSession(workspaceStorage.getImagesForUser);
  const clearImages = withWorkspaceSession(workspaceStorage.clearImages);
  const deleteImage = withWorkspaceSession((media: GeneratedMedia) => workspaceStorage.deleteImage(media, userId));
  const deleteFolder = withWorkspaceSession(workspaceStorage.deleteFolder);
  const saveTemplate = withWorkspaceSession(workspaceStorage.saveTemplate);
  const getTemplates = withWorkspaceSession(workspaceStorage.getTemplates);
  const deleteTemplate = withWorkspaceSession(workspaceStorage.deleteTemplate);
  const moveImagesToFolder = withWorkspaceSession(workspaceStorage.moveImagesToFolder);
  const moveFolderToFolder = withWorkspaceSession(workspaceStorage.moveFolderToFolder);
  const toggleFavorite = withWorkspaceSession(workspaceStorage.toggleFavorite);
  const deleteImages = withWorkspaceSession((media: GeneratedMedia[]) => workspaceStorage.deleteImages(media, userId));
  const syncLocalImages = withWorkspaceSession(workspaceStorage.syncLocalImages);
  const createPendingVideo = withWorkspaceSession(workspaceStorage.createPendingVideo);
  const savePreparedVideoReferences = withWorkspaceSession(workspaceStorage.savePreparedVideoReferences);
  const updateVideoStatus = withWorkspaceSession(workspaceStorage.updateVideoStatus);
  const getImageById = withWorkspaceSession(workspaceStorage.getImageById);
  const getSavedPerson = withWorkspaceSession(workspaceStorage.getSavedPerson);
  const refreshVideoSubmission = withWorkspaceSession((id: string) => refreshPendingVideoSubmission(supabase, userId, id));
  const failStaleVideoSubmission = withWorkspaceSession((id: string, message: string, now: number) =>
    failStalePendingVideo(supabase, userId, id, message, now));
  const updateImageStatus = withWorkspaceSession(workspaceStorage.updateImageStatus);
  const canOpenAdmin = !isLocalWorkspace() && userProfile?.role === 'admin';
  const [adminTab, setAdminTab] = useState<AdminTab | null>(null);
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState(false);
  const spendingStatus = useSpendingStatus(isLocalWorkspace() || !!userProfile);
  const [adminGalleryUser, setAdminGalleryUser] = useState<AdminUserSummary | null>(null);
  const [adminGalleryMedia, setAdminGalleryMedia] = useState<GeneratedMedia[]>([]);
  const [isAdminGalleryLoading, setIsAdminGalleryLoading] = useState(false);
  const [adminGalleryError, setAdminGalleryError] = useState<string | null>(null);
  const adminGalleryLoadIdRef = useRef(0);
  const galleryBillingLoadIdRef = useRef(0);


  // Track how many requests are currently active
  const [activeRequests, setActiveRequests] = useState<number>(0);
  const [isBrainstormPreparing, setIsBrainstormPreparing] = useState(false);
  const [brainstormReview, setBrainstormReview] = useState<BrainstormBatchState | null>(null);
  const [promptLoadVersion, setPromptLoadVersion] = useState(0);
  const recreateLoadingRef = useRef<number | null>(null);
  const [isRecreateLoading, setIsRecreateLoading] = useState(false);
  // "Use as reference" items still downloading into the current draft.
  const [referenceReads, setReferenceReads] = useState(0);
  const brainstormBatchesRef = useRef(new Map<string, ReturnType<typeof createBrainstormBatch>>());
  useEffect(() => {
    if (!isAuthenticated) brainstormBatchesRef.current.forEach(batch => batch.cancel());
  }, [isAuthenticated]);
  useEffect(() => {
    const check = () => brainstormBatchesRef.current.forEach(batch => batch.check());
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    const changedProvider = () => brainstormBatchesRef.current.forEach(batch => {
      if (batch.generationMode === 'sample_first') batch.cancel();
    });
    window.addEventListener('banana-provider-routes-changed', changedProvider);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('banana-provider-routes-changed', changedProvider);
      brainstormBatchesRef.current.forEach(batch => batch.cancel());
    };
  }, []);

  const [generatedMedia, setGeneratedMedia] = useState<GeneratedMedia[]>([]);
  const [bootResume, setBootResume] = useState<GalleryResumePlan | null>(null);
  const generatedMediaRef = useRef<GeneratedMedia[]>([]);
  const lastStaleVideoCheckRef = useRef(new Map<string, number>());
  const checkingStaleVideosRef = useRef(new Set<string>());
  useLayoutEffect(() => { generatedMediaRef.current = generatedMedia; }, [generatedMedia]);
  const [imageCostHistory, setImageCostHistory] = useState<{ userId: string; samples: ImageCostSample[] } | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [isInitialGalleryLoading, setIsInitialGalleryLoading] = useState(false);
  const [isGalleryIndexLoading, setIsGalleryIndexLoading] = useState(false);
  const [galleryHistoryError, setGalleryHistoryError] = useState<string | null>(null);
  useUnloadWarning(React.useMemo(() => hasUnresumableVideoSubmission(generatedMedia), [generatedMedia]));

  // Generation progress tracking
  const [generationProgress, setGenerationProgress] = useState<{ completed: number; total: number } | null>(null);
  const ownImageJobsRef = useRef(new Set<string>());
  // Both cover the checks before a card exists, when a second click would start a second paid job.
  const generateStartingRef = useRef(false);
  const variationsStartingRef = useRef(new Set<string>());
  const favoriteTogglesRef = useRef(new Set<string>());
  // Cancelling a running video deletes its card and row; a poll that finishes
  // later must not save the video again.
  const deletedMediaIdsRef = useRef(new Set<string>());

  // The prompt box is always on the gallery; `expanded` only matters on small screens, where it folds.
  // Each change is distinct: a slow submission must not fold a box opened again since.
  const [composer, setComposer] = useState({ expanded: false, focusRequest: 0 });
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const openComposer = useCallback(() => {
    if (adminGalleryUser) return;
    setComposer(current => ({ expanded: true, focusRequest: current.focusRequest + 1 }));
    setSelectedImageId(null);
    setIsHistoryOpen(false);
  }, [adminGalleryUser]);
  const setComposerExpanded = useCallback((expanded: boolean) => {
    setComposer(current => current.expanded === expanded ? current : { ...current, expanded });
  }, []);
  const showAcceptedGeneration = () => {
    setComposer(current => current === composer ? { ...current, expanded: false } : current);
  };

  // A shared link may be unstamped. Never restore a previous account's gallery entry.
  const isInitialMount = useRef(true);
  useEffect(() => {
    const parseHash = () => {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const account = window.history.state?.bananaAccount;
      const foreign = account && account !== userId;
      if (account !== userId && (params.has('folder') || params.has('image'))) {
        const url = foreign ? window.location.pathname + window.location.search : window.location.href;
        window.history.replaceState({ ...window.history.state, bananaAccount: userId }, '', url);
      }
      setComposerExpanded(false);
      setIsHistoryOpen(false);
      setCurrentFolderId(foreign ? null : params.get('folder') || null);
      setSelectedImageId(foreign ? null : params.get('image') || null);
    };
    isInitialMount.current = true;
    parseHash();
    window.addEventListener('popstate', parseHash);
    window.addEventListener('hashchange', parseHash);
    return () => {
      window.removeEventListener('popstate', parseHash);
      window.removeEventListener('hashchange', parseHash);
    };
  }, [userId]);

  // Push hash when navigation state changes (skip the initial mount)
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    const params = new URLSearchParams();
    if (currentFolderId) params.set('folder', currentFolderId);
    if (selectedImageId) params.set('image', selectedImageId);
    const hash = params.toString();
    const newHash = hash ? `#${hash}` : window.location.pathname + window.location.search;
    if (window.location.hash.slice(1) !== hash) {
      window.history.pushState({ bananaAccount: userId }, '', newHash);
    }
  }, [currentFolderId, selectedImageId, userId]);

  // Toast notifications
  const toast = useToast();

  const [config, setConfig] = useState<GenerationConfig>({
    prompt: '',
    count: 1,
    aspectRatio: '1:1',
    resolution: '1K',
    imageModel: DEFAULT_IMAGE_MODEL,
    referenceImages: [],
    referenceVideos: [],
    referenceAudios: [],
    mode: 'image',
    videoModel: DEFAULT_VIDEO_MODEL,
    videoOperation: 'generate',
    videoAspectRatio: '16:9',
    videoQuality: '720p',
    videoDuration: 5,
    audioEnabled: true,
    videoPromptExpansionMode: 'balanced',
  });
  // Let ordinary edits and other attachments proceed, but retire in-flight
  // gallery reads on every action change, even if the user switches back.
  const galleryAttachment = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    galleryAttachment.current = controller;
    return () => { controller.abort(); setReferenceReads(0); };
  }, [promptLoadVersion, config.mode, config.imageModel, config.imageOperation, config.videoModel,
    config.videoProvider, config.videoOperation, config.magi2Mode, config.h3MaxMode, config.museVideo2Mode]);

  const brainstormDraftRef = useRef(config);
  useLayoutEffect(() => {
    brainstormDraftRef.current = config;
    brainstormBatchesRef.current.forEach(batch => batch.check());
  }, [config]);


  // Keep reference metadata out of the main gallery query; read a bounded,
  // user-scoped set separately for total-cost estimates after reload.
  useEffect(() => {
    let cancelled = false;
    const userId = userProfile?.id;
    setImageCostHistory(null);
    if (isAuthenticated && userId) {
      getImageCostHistory().then(samples => {
        if (!cancelled) setImageCostHistory({ userId, samples });
      }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [isAuthenticated, userProfile?.id]);

  // Load history & templates after authentication
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    const historyLoadStartedAt = Date.now();
    // IDs from earlier pages, passed as an immutable snapshot to each merge.
    let deliveredHistoryIds: ReadonlySet<string> = new Set();
    const mergeHistoryPage = (page: GeneratedMedia[]) => {
      const delivered = deliveredHistoryIds;
      deliveredHistoryIds = new Set([...delivered, ...page.map(item => item.id)]);
      setGeneratedMedia(current => mergeLoadedGalleryHistory(current, page, historyLoadStartedAt, delivered));
    };
    setIsInitialGalleryLoading(true);
    setIsGalleryIndexLoading(true);
    setGalleryHistoryError(null);

    const loadData = async () => {
      try {
        const [history, savedTemplates] = await Promise.all([
          getImages((partialHistory) => {
            if (cancelled) return;
            // First callback contains exactly the newest 48 rows. Render it
            // immediately while storageService continues hydrating older pages.
            mergeHistoryPage(partialHistory.map(normalizeStoredMedia));
            setIsInitialGalleryLoading(false);
          }, (error) => {
            if (!cancelled) setGalleryHistoryError(error.message);
          }).finally(() => { if (!cancelled) setIsGalleryIndexLoading(false); }),
          // Templates load separately: their failure must not block the gallery.
          getTemplates().catch(error => {
            console.error('Failed to load templates', error);
            if (!cancelled) toast.error('Templates Unavailable', 'Saved templates could not be loaded. Reload to try again.');
            return null;
          }),
        ]);
        if (cancelled) return;

        const normalizedTemplates = (savedTemplates || []).map(template => {
          const imageModel = resolveImageModel(template.config?.imageModel);
          const videoModel = template.config?.videoModel ? getActiveVideoModel(template.config.videoModel) : template.config?.videoModel;
          const videoOperation = template.config?.videoOperation === 'reference_edit'
            ? ((template.config.referenceVideos?.length || 0) > 0 ? 'edit' : 'generate')
            : (template.config?.videoOperation || 'generate');
          return {
            ...template,
            config: {
              ...template.config,
              imageModel,
              imageProvider: imageModel === template.config?.imageModel ? template.config?.imageProvider : undefined,
              videoModel,
              videoProvider: videoModel === template.config?.videoModel ? template.config?.videoProvider : undefined,
              videoOperation,
              videoPromptExpansionMode: template.config?.videoPromptExpansionMode || 'balanced',
            },
          };
        });

        // Migrate legacy data
        const migratedHistory = history.map(normalizeStoredMedia);

        mergeHistoryPage(migratedHistory);
        if (savedTemplates) setTemplates(normalizedTemplates);
        
        setBootResume(planGalleryResume(migratedHistory, historyLoadStartedAt, canResumeGalleryJob));

        void syncLocalImages().catch(error => {
          if (!(error instanceof SessionChangedError)) console.error('Failed to sync local images', error);
        });
      } catch (e) {
        if (cancelled) return;
        console.error("Failed to load data", e);
        toast.error('Data Load Error', 'Could not load your saved images and templates.');
      } finally {
        if (!cancelled) setIsInitialGalleryLoading(false);
      }
    };
    loadData();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Select once from the committed merge, not from the stale pagination snapshot.
  useEffect(() => {
    if (!bootResume) return;
    setBootResume(null);
    const reportRecoveryError = (error: unknown) => {
      if (!(error instanceof SessionChangedError)) console.error('Failed to resume saved generation', error);
    };
    for (const pending of bootResume.select(generatedMedia, ownImageJobsRef.current)) {
      if (deletedMediaIdsRef.current.has(pending.id)) continue;
      if (pending.mediaType === 'image') {
        void resumePendingImage(pending).catch(reportRecoveryError);
      } else if (pending.taskId) {
        void resumeVideoPolling(pending.id, pending.taskId, pending).catch(reportRecoveryError);
      } else if (isStuckPendingMedia(pending, Date.now())) {
        // Another tab may still own submission. Only the database can expire its lease.
        const message = 'Generation interrupted before task was created';
        scheduleStaleVideoCheck(
          () => failStaleVideoSubmission(pending.id, message, Date.now()),
          () => !workspaceActive.current || deletedMediaIdsRef.current.has(pending.id),
          () => setGeneratedMedia(prev => prev.map(item =>
            item.id === pending.id && item.status === 'pending' && !item.taskId
              ? { ...item, isLoading: false, status: 'failed', error: message } : item
          )),
        );
      }
    }
  }, [bootResume]);

  // A different tab/device may still be submitting the video and renewing its
  // shared lease. Never fail a video based on this tab's stale React snapshot.
  useEffect(() => {
    if (!isAuthenticated) return;
    const interval = setInterval(() => {
      const now = Date.now();
      const errMsg = 'Generation request did not start (timed out before a task ID was returned). You can remove this entry.';
      for (const item of generatedMediaRef.current) {
        if (item.mediaType !== 'video' || !isStuckPendingMedia(item, now)
          || checkingStaleVideosRef.current.has(item.id)
          || !allowPeriodicStaleCheck(lastStaleVideoCheckRef.current, item.id, now)) continue;
        checkingStaleVideosRef.current.add(item.id);
        failStaleVideoSubmission(item.id, errMsg, now)
          .then(failed => {
            if (!failed) return;
            setGeneratedMedia(prev => prev.map(media =>
              media.id === item.id && media.status === 'pending' && !media.taskId
                ? { ...media, isLoading: false, status: 'failed' as const, error: errMsg }
                : media
            ));
          })
          .catch(() => {})
          .finally(() => { checkingStaleVideosRef.current.delete(item.id); });
      }

      setGeneratedMedia(prev => {
        let changed = false;
        const next = prev.map(item => {
          if (item.mediaType !== 'image' || !isStuckPendingMedia(item, now)) return item;
          changed = true;
          updateImageStatus(item.id, 'failed', { metadata: { error: errMsg } }).catch(() => {});
          return { ...item, isLoading: false, status: 'failed' as const, error: errMsg };
        });
        return changed ? next : prev;
      });
    }, 15_000);
    return () => clearInterval(interval);
  }, [isAuthenticated]);

  const resetGalleryNavigation = useCallback(() => {
    setComposerExpanded(false);
    setCurrentFolderId(null);
    setSelectedImageId(null);
    setIsHistoryOpen(false);
  }, [setComposerExpanded]);

  const handleExitAdminGallery = useCallback(() => {
    adminGalleryLoadIdRef.current += 1;
    setAdminGalleryUser(null);
    setAdminGalleryMedia([]);
    setAdminGalleryError(null);
    setIsAdminGalleryLoading(false);
    resetGalleryNavigation();
  }, [resetGalleryNavigation]);

  const handleViewUserGallery = useCallback(async (user: AdminUserSummary) => {
    if (userProfile?.role !== 'admin') return;
    setAdminTab(null);
    resetGalleryNavigation();

    // Clicking the signed-in admin opens their normal gallery, including any
    // local-only items that have not synced yet.
    if (user.user_id === userProfile?.id) {
      handleExitAdminGallery();
      return;
    }

    const loadId = adminGalleryLoadIdRef.current + 1;
    adminGalleryLoadIdRef.current = loadId;
    setAdminGalleryUser(user);
    setAdminGalleryMedia([]);
    setAdminGalleryError(null);
    setIsAdminGalleryLoading(true);

    try {
      const media = await getImagesForUser(user.user_id);
      if (adminGalleryLoadIdRef.current !== loadId) return;
      setAdminGalleryMedia(media.map(normalizeStoredMedia));
    } catch (error: any) {
      if (adminGalleryLoadIdRef.current !== loadId) return;
      console.error(`Failed to load admin gallery for ${user.user_id}:`, error);
      setAdminGalleryError(error?.message || 'The user gallery could not be loaded.');
    } finally {
      if (adminGalleryLoadIdRef.current === loadId) {
        setIsAdminGalleryLoading(false);
      }
    }
  }, [handleExitAdminGallery, resetGalleryNavigation, userProfile?.id, userProfile?.role]);

  const refreshReconciledGalleryBilling = useCallback(async () => {
    const requestId = ++galleryBillingLoadIdRef.current;
    const galleryId = adminGalleryLoadIdRef.current;
    const ownerId = adminGalleryUser?.user_id;
    try {
      const refreshed = ownerId ? await getImagesForUser(ownerId) : await getImages();
      if (!workspaceActive.current || requestId !== galleryBillingLoadIdRef.current || galleryId !== adminGalleryLoadIdRef.current) return;
      const merge = (current: GeneratedMedia[]) => mergeReconciledGalleryCosts(current, refreshed);
      if (ownerId) setAdminGalleryMedia(merge);
      else setGeneratedMedia(merge);
    } catch { /* Keep current cards when a read or session refresh is unavailable. */ }
  }, [userId, adminGalleryUser?.user_id]);

  useEffect(() => {
    if (!canOpenAdmin && (adminTab || adminGalleryUser)) {
      setAdminTab(null);
      handleExitAdminGallery();
    }
  }, [canOpenAdmin, adminTab, adminGalleryUser, handleExitAdminGallery]);

  // Renew private media URLs while this verified workspace remains mounted.
  useEffect(() => {
    let cancelled = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || document.visibilityState === 'hidden') return;
      refreshing = true;
      const adminLoadId = adminGalleryLoadIdRef.current;
      try {
        await assertWorkspaceSession();
        const media = adminGalleryUser
          ? await getImagesForUser(adminGalleryUser.user_id)
          : await getImages();
        if (cancelled || adminLoadId !== adminGalleryLoadIdRef.current) return;
        const update = adminGalleryUser ? setAdminGalleryMedia : setGeneratedMedia;
        update(current => renewGalleryLinks(current, media));
      } catch { /* The authorization boundary independently closes revoked sessions. */ }
      finally { refreshing = false; }
    };
    const interval = window.setInterval(() => void refresh(), 10 * 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [userId, adminGalleryUser?.user_id]);

  const handleSignOut = onSignOut;

  // The persisted queue/receipt decides how to resume. A logical model name
  // alone cannot distinguish a fal task from one accepted by the native worker.
  const resumePendingImage = async (pending: GeneratedMedia) => {
    const rawFal = Boolean(pending.falRequestId && pending.falEndpoint);
    if (pending.imageQueue?.version === 1 || (!rawFal && (pending.openaiStartedAt || isStoredOpenAIImageModel(pending.imageModel)))) {
      setActiveRequests(prev => prev + 1);
      try {
        await assertWorkspaceSession();
        const media = await resumeOpenAIImage(pending, progress => {
          setGeneratedMedia(prev => prev.map(item => item.id === pending.id ? { ...item, imageProgress: progress, isLoading: true } : item));
        }, (imageStage,imageQueueWaitReason) => {
          setGeneratedMedia(previous => previous.map(item => item.id === pending.id
            ? { ...item, imageStage, imageQueueWaitReason, isLoading: true, imageProgress: undefined, status: imageStage === 'generating' ? 'processing' : 'pending' } : item));
        });
        await assertWorkspaceSession();
        setGeneratedMedia(prev => prev.map(item => item.id === pending.id ? media : item));
      } catch (error: any) {
        setGeneratedMedia(prev => prev.map(item => item.id === pending.id ? { ...item, isLoading: false, status: 'failed', error: error.message } : item));
      } finally { setActiveRequests(prev => Math.max(0, prev - 1)); }
      return;
    }
    if (!pending.falRequestId || !pending.falEndpoint) {
      // No fal handle in metadata -> the submit call never returned. Fail it
      // so the user can see what happened and remove it.
      const errMsg = 'Generation interrupted before the task was created';
      setGeneratedMedia(prev => prev.map(item =>
        item.id === pending.id ? { ...item, isLoading: false, status: 'failed', error: errMsg } : item
      ));
      await updateImageStatus(pending.id, 'failed', { metadata: { error: errMsg } }).catch(() => {});
      return;
    }

    setActiveRequests(prev => prev + 1);
    setGeneratedMedia(prev => prev.map(item =>
      item.id === pending.id ? { ...item, isLoading: true, status: 'processing', imageProgress: 0, error: undefined } : item
    ));

    const serverArchived = isSeedreamEndpoint(pending.falEndpoint);
    const progress = (imageProgress: number) => {
      setGeneratedMedia(prev => prev.map(item =>
        item.id === pending.id ? { ...item, imageProgress, isLoading: true } : item
      ));
    };
    try {
      await assertWorkspaceSession();
      if (serverArchived) {
        // The authenticated status endpoint archives every output. Re-read
        // that row instead of downloading its first layer and overwriting it.
        await pollImageTask(pending.falRequestId, pending.falEndpoint, progress);
        const saved = await getImageById(pending.id, undefined, { requireRemote: true });
        if (!saved?.url || saved.status !== 'completed') throw new Error('The archived image is not available yet.');
        setGeneratedMedia(prev => prev.map(item => item.id === pending.id ? { ...saved, isLoading: false } : item));
        return;
      }
      const dataUrl = await resumeGptImage2Task(pending.falRequestId, pending.falEndpoint, progress);

      // Save the data URL to Supabase storage so the row gets a durable URL
      // (fal.ai result URLs expire after a short window).
      // Gallery index rows omit references. Restore the selected source before
      // accepting a recovered provider canvas; never save an unprotected edit.
      let restored = pending;
      if (!pending.referenceImages?.length) {
        const full = await getImageById(pending.id);
        if (!full) throw new Error('The queued image references could not be restored.');
        restored = { ...pending, referenceImages: full.referenceImages || [] };
      }
      const source = await prepareProtectedImageSource({ imageModel: restored.imageModel || DEFAULT_IMAGE_MODEL, referenceImages: restored.referenceImages || [], aspectRatio: restored.aspectRatio });
      const completedMedia: GeneratedMedia = await finishProtectedImageEdit({
        ...restored,
        url: dataUrl,
        isLoading: false,
        status: 'completed',
        imageProgress: undefined,
      }, source);
      await assertWorkspaceSession();
      const savedResult = await saveImage(completedMedia);
      const remoteMedia = mergeSavedMedia(completedMedia, savedResult);
      setGeneratedMedia(prev => prev.map(item =>
        item.id === pending.id ? remoteMedia : item
      ));
      await updateImageStatus(pending.id, 'completed', {
        url: remoteMedia.url,
        storagePath: remoteMedia.storagePath,
      });
      toast.success('Image Ready', 'A queued image generation completed.');
    } catch (e: any) {
      const message = e?.message || 'Image generation failed';
      if (serverArchived && !(e instanceof FalImageTaskFailedError)) {
        // A read/archive error does not establish that a paid generation failed.
        // Keep the saved task resumable, including if another tab has completed it.
        toast.warning('Image status unavailable', message);
        return;
      }
      setGeneratedMedia(prev => prev.map(item =>
        item.id === pending.id
          ? { ...item, isLoading: false, status: 'failed', error: message, imageProgress: undefined }
          : item
      ));
      await updateImageStatus(pending.id, 'failed', { metadata: { error: message } }).catch(() => {});
    } finally {
      setActiveRequests(prev => Math.max(0, prev - 1));
    }
  };

  const persistCompletedVideo = async (media: GeneratedMedia) => {
    const MAX_SAVE_ATTEMPTS = 6;
    for (let attempt = 1; attempt <= MAX_SAVE_ATTEMPTS; attempt++) {
      if (deletedMediaIdsRef.current.has(media.id)) throw new DeletedVideoError();
      await assertWorkspaceSession();
      const savedResult = await saveVideo(media);
      if (savedResult && deletedMediaIdsRef.current.has(media.id)) {
        // Deleted while saving: remove the copy this save just wrote.
        await deleteImage({ ...media, storagePath: savedResult.storagePath, thumbnailPath: savedResult.thumbnailPath }).catch(() => {});
        throw new DeletedVideoError();
      }
      if (savedResult) return savedResult;
      if (attempt < MAX_SAVE_ATTEMPTS) {
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }
    throw new RecoverableVideoTaskError(
      'The video provider completed the task, but the result could not yet be copied to permanent storage. The task ID was saved and the app will retry after refresh.'
    );
  };

  const resumeVideoPolling = async (videoId: string, taskId: string, baseMedia?: GeneratedMedia) => {
    setActiveRequests(prev => prev + 1);
    setGeneratedMedia(prev => prev.map(item =>
      item.id === videoId ? {
        ...item,
        referenceVideos: baseMedia?.referenceVideos || item.referenceVideos || [],
        referenceAudios: baseMedia?.referenceAudios || item.referenceAudios || [],
        isLoading: true,
        error: undefined,
        status: 'processing',
        videoProgress: 0,
        videoStage: 'generating',
      } : item
    ));
    // A resumed poll may complete almost immediately even though the provider
    // has already been working for minutes. Retain the original request time.
    const generationStartedAt = baseMedia?.generationStartedAt || baseMedia?.createdAt || Date.now();

    // Backfill referenceImages from the DB if our in-memory copy lacks them
    // (the gallery's main SELECT omits the heavy reference_images column).
    // This is what lets saveVideo persist refs correctly later.
    if (baseMedia && (!baseMedia.referenceImages || baseMedia.referenceImages.length === 0)) {
      try {
        const full = await getImageById(videoId);
        if (full && full.referenceImages && full.referenceImages.length > 0) {
          baseMedia = { ...baseMedia, referenceImages: full.referenceImages };
        }
      } catch (e) {
        console.warn('resumeVideoPolling: failed to backfill referenceImages', e);
      }
    }

    try {
      const videoResult = await pollVideoTask(taskId, (progress) => {
        setGeneratedMedia(prev => prev.map(item =>
          item.id === videoId ? { ...item, videoProgress: progress, isLoading: true } : item
        ));
      }, baseMedia?.videoModel || DEFAULT_VIDEO_MODEL, baseMedia?.falEndpoint, baseMedia?.falQueueEndpoint, baseMedia?.generationProvider, userId);

      if (videoResult.urls.length > 0) {
        const videoUrl = videoResult.urls[0];
        const providerExpandedPrompt = baseMedia?.museVideo2Mode ? undefined : videoResult.expandedPrompt;
        const finalCost = videoResult.actualCostUsd != null
          ? { usd: videoResult.actualCostUsd, source: 'provider_actual' as const }
          : baseMedia?.generationCost?.source === 'provider_actual' ? baseMedia.generationCost
          : videoResult.reservedCost || baseMedia?.generationCost;
        const generationCompletedAt = Date.now();
        const generationTime = Math.max(1, Math.round((generationCompletedAt - generationStartedAt) / 1000));

        // The provider result is playable immediately. Keep the card live while
        // the expiring provider URL is copied to permanent Supabase storage.
        setGeneratedMedia(prev => prev.map(item =>
          item.id === videoId ? {
            ...item,
            url: videoUrl,
            providerExpandedPrompt,
            generationTime,
            generationStartedAt,
            generationCompletedAt,
            generationCost: finalCost,
            isLoading: true,
            status: 'processing',
            videoProgress: 1,
            videoStage: 'saving',
          } : item
        ));

        // Keep the expiring provider URL out of the database's canonical URL
        // while it is copied to durable storage.
        const savedResult = await persistCompletedVideo({
          ...(baseMedia || {} as GeneratedMedia),
          id: videoId,
          url: videoUrl,
          mediaType: 'video',
          generationTime,
          generationStartedAt,
          generationCompletedAt,
          generationCost: finalCost,
          providerExpandedPrompt,
          videoOutputDuration:videoResult.duration, falSeedanceResult: videoResult.falSeedanceResult,
          status: 'completed',
        } as GeneratedMedia);
        const finalUrl = savedResult.publicUrl;

        await updateVideoStatus(videoId, 'completed', {
          url: finalUrl,
          metadata: { generationTime, generationStartedAt, generationCompletedAt, generationCost: finalCost, providerExpandedPrompt, videoOutputDuration:videoResult.duration, falSeedanceResult: savedResult.falSeedanceResult, storagePath: savedResult.storagePath },
        });

        setGeneratedMedia(prev => prev.map(item =>
          item.id === videoId ? {
            ...item,
            url: finalUrl,
            falSeedanceResult: savedResult.falSeedanceResult,
            thumbnailUrl: savedResult.thumbnailUrl || item.thumbnailUrl,
            storagePath: savedResult.storagePath,
            thumbnailPath: savedResult.thumbnailPath,
            isLoading: false,
            status: 'completed',
            generationTime,
            generationStartedAt,
            generationCompletedAt,
            generationCost: finalCost,
            providerExpandedPrompt,
            referenceVideos: baseMedia?.referenceVideos || item.referenceVideos || [],
            videoOutputDuration: videoResult.duration || item.videoOutputDuration,
            referenceAudios: baseMedia?.referenceAudios || item.referenceAudios || [],
            videoProgress: undefined,
            videoStage: undefined,
          } : item
        ));

        toast.success('Video Ready', 'A queued video generation completed.');
      }
    } catch (error: any) {
      if (deletedMediaIdsRef.current.has(videoId)) return;
      const message = error?.message || 'Video generation failed';
      const recoverable = isRecoverableVideoTaskError(error);
      // The card first: the status write fails for the same reasons (offline, signed out) and must not leave it loading.
      setGeneratedMedia(prev => prev.map(item =>
        item.id === videoId
          ? { ...item, isLoading: false, status: recoverable ? 'processing' : 'failed', error: message, videoProgress: undefined, videoStage: undefined }
          : item
      ));
      if (recoverable) toast.warning('Video Task Saved', message);
      await updateVideoStatus(videoId, recoverable ? 'processing' : 'failed', { metadata: recoverable ? { pollingWarning: message } : { error: message } }).catch(() => {});
    } finally {
      setActiveRequests(prev => Math.max(0, prev - 1));
    }
  };

  const handleRecoverVideo = (media: GeneratedMedia) => {
    if (!media.taskId) {
      toast.error('Recovery Unavailable', 'This video does not have a saved provider task ID.');
      return;
    }
    resumeVideoPolling(media.id, media.taskId, media);
  };

  const handleRecoverImage = async (media: GeneratedMedia) => {
    try {
      const recovered = await recoverOpenAIImage(media);
      setGeneratedMedia(previous => previous.map(item => item.id === media.id ? recovered : item));
      toast.success('Image recovered', 'The saved image is back in the gallery. No new image was generated.');
    } catch (error) {
      toast.error('Recovery unavailable', error instanceof Error ? error.message : 'Could not check the saved image.');
    }
  };

  /** Run one gallery card; durable providers own the accepted task and its stored result. */
  const runImageGeneration = async (
    placeholder: GeneratedMedia,
    batchConfig: GenerationConfig,
    folderId: string | null,
  ): Promise<{ ok: boolean; error?: string }> => {
    ownImageJobsRef.current.add(placeholder.id);
    try {
      await assertWorkspaceSession();
      const editSource = batchConfig.imageModel === SEEDREAM_MODEL ? null : await prepareProtectedImageSource(batchConfig);
      // Decoding a private source may outlive the account that chose it.
      if (editSource) await assertWorkspaceSession();
      const generated = await generateMedia(
        batchConfig,
        (progress) => {
          setGeneratedMedia(prev => prev.map(item =>
            item.id === placeholder.id ? { ...item, imageProgress: progress } : item
          ));
        },
        undefined,
        { id: placeholder.id, folderId, onStage: (imageStage,imageQueueWaitReason) => {
          setGeneratedMedia(previous => previous.map(item => item.id === placeholder.id
            ? { ...item, imageStage, imageQueueWaitReason, imageProgress: undefined, status: imageStage === 'generating' ? 'processing' : 'pending' } : item));
        } },
      );
      const media = editSource ? await finishProtectedImageEdit(generated, editSource) : generated;
      media.folderId = folderId;
      media.id = placeholder.id; // Keep the same id so the upsert hits the pending row
      media.originalPrompt = batchConfig.originalPrompt;
      media.promptPreparation = batchConfig.promptPreparation;
      media.youtubeSource = batchConfig.youtubeSource;
      media.imageEditSourceId = placeholder.imageEditSourceId;
      if (media.imageQueue || media.openaiStartedAt) {
        // The server already committed the original, settings and billing.
        // Optional browser persistence/auth must not turn that success into
        // an error card or overwrite the worker's authoritative metadata.
        setGeneratedMedia(prev => prev.map(item => item.id === placeholder.id ? media : item));
        return { ok: true };
      }
      await assertWorkspaceSession();
      const savedResult = await saveImage(media);
      const remoteMedia = savedResult ? mergeSavedMedia(media, savedResult) : { ...media, syncStatus: 'local-only' as const };
      setGeneratedMedia(prev => prev.map(item =>
        item.id === placeholder.id ? remoteMedia : item
      ));
      if (savedResult) await updateImageStatus(placeholder.id, 'completed', {
        url: remoteMedia.url,
        storagePath: remoteMedia.storagePath,
        metadata: { imagePromptCategory: batchConfig.imagePromptCategory, ...(batchConfig.originalPrompt != null ? { originalPrompt: batchConfig.originalPrompt } : {}) },
      });
      return { ok: true };
    } catch (error: any) {
      const message = (error as any)?.message || 'Generation failed';
      setGeneratedMedia(prev => prev.map(item =>
        item.id === placeholder.id
          // Clear the submission stage too: Gallery hides Recover while it reads 'preparing'.
          ? { ...item, isLoading: false, url: '', status: 'failed', error: message, imageProgress: undefined, imageStage: undefined, imageQueueWaitReason: undefined }
          : item
      ));
      return { ok: false, error: message };
    }
  };

  const handleGenerate = async (requestConfig: GenerationConfig = config, fromEditor = false, onAccepted?: () => void) => {
    if (!fromEditor && recreateLoadingRef.current !== null) {
      toast.info('Loading saved references', 'Wait for the saved references to finish loading before generating.');
      return;
    }
    if (!fromEditor) {
      if (generateStartingRef.current) return;
      generateStartingRef.current = true;
    }
    // Each request owns a snapshot. Gallery edits must not mutate the main
    // composer or depend on a setState update arriving before Generate.
    let config: GenerationConfig;
    try {
      const model = requestConfig.mode === 'image' ? getActiveImageModel(requestConfig.imageModel) : requestConfig.videoModel || DEFAULT_VIDEO_MODEL;
      const provider = await selectProvider(model);
      await assertWorkspaceSession();
      if (requestConfig.mode === 'video' && requestConfig.videoProvider && provider !== requestConfig.videoProvider)
        throw new Error('The video provider changed. Review the action and settings before submitting.');
      config = requestConfig.mode === 'image' ? resolveImageDraft({ ...requestConfig, imageModel: getActiveImageModel(model), imageProvider: provider }) : { ...requestConfig, videoProvider: provider };
    } catch (error) {
      if (fromEditor) throw error;
      toast.error('Generation blocked', error instanceof Error ? error.message : 'Check the model settings.');
      return;
    } finally {
      // Everything from here to the new card is synchronous.
      if (!fromEditor) generateStartingRef.current = false;
    }
    const ignoresText = config.mode === 'video' && config.videoModel === 'minimax-h3' && config.videoProvider === 'fal' && H3_MAX_CAPABILITIES[getH3MaxMode(config)].prompt === 'unsupported';
    if (!ignoresText && isEnhancedPromptStale(config)) {
      if (fromEditor) throw new Error('Enhance again or revert before generating with this model.');
      toast.warning('Re-enhance Required', 'The model, action, or references changed after Enhance. Revert to the original prompt, then Enhance again.');
      return;
    }

    // Video generation flow -- persists to DB immediately
    if (config.mode === 'video') {
      const inputError = videoDraftError(config);
      if (inputError) { toast.warning('Video inputs', inputError); return; }
      const isH3 = config.videoModel === 'minimax-h3';
      const isEvoH3 = isH3 && config.videoProvider === 'evolink';
      const isFalSeedance = config.videoProvider === 'fal' && isFalSeedanceModel(config.videoModel);
      const isHappyWan = config.videoModel === HAPPY_WAN_MODEL;
      const magi2Mode = config.videoModel === 'magi-2' ? config.magi2Mode || 'text_only' : undefined;
      const museVideo2Mode = config.videoModel === 'muse-video-2' ? config.museVideo2Mode ?? 'text_to_video' : undefined;
      if (museVideo2Mode) {
        config.museVideo2Mode = museVideo2Mode;
        config.audioEnabled = true;
        config.videoPromptExpansionMode = 'disabled';
      }
      const h3MaxMode = isEvoH3 ? getEvoH3DraftMode(config) : isH3 ? getH3MaxMode(config) : undefined;
      const h3MaxOptions = isH3 && !isEvoH3 ? config.h3MaxOptions : undefined;
      const falSeedanceOptions = isFalSeedance ? sanitizeFalSeedanceOptions(config.falSeedanceOptions) : undefined;
      const happyWanOptions = isHappyWan ? { ...DEFAULT_HAPPY_WAN_OPTIONS, ...config.happyWanOptions, enableSafetyChecker: false, tier: getHappyWanTier(config.happyWanOptions) } : undefined;
      const requestedVideoDuration = !isH3 && (config.videoOperation === 'edit' || config.videoOperation === 'upscale') ? -1 : config.videoDuration;
      const effectiveVideoPromptExpansionMode = isH3 && !isEvoH3 ? h3MaxOptions?.promptExpansionMode || config.videoPromptExpansionMode || 'balanced' : isEvoH3 || isFalSeedance || magi2Mode || museVideo2Mode || isHappyWan ? undefined : config.videoPromptExpansionMode;
      const requestedVideoAspectRatio = isEvoH3 ? h3MaxMode === 'image_to_video' ? 'adaptive' : config.videoAspectRatio : h3MaxMode
        ? H3_MAX_CAPABILITIES[h3MaxMode].aspectRatios.length ? config.videoAspectRatio : 'adaptive'
        : config.videoOperation === 'edit' || config.videoOperation === 'extend' || config.videoOperation === 'upscale' ? 'adaptive' : config.videoAspectRatio;

      const videoId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const genStart = Date.now();

      const placeholder: GeneratedMedia = {
        id: videoId,
        url: '',
        prompt: config.prompt,
        originalPrompt: config.originalPrompt,
        promptPreparation: config.promptPreparation,
        aspectRatio: '16:9',
        resolution: '1K',
        createdAt: genStart,
        referenceImages: config.referenceImages,
        referenceVideos: config.referenceVideos,
        referenceAudios: config.referenceAudios,
        folderId: currentFolderId,
        isLoading: true,
        isFavorite: false,
        mediaType: 'video',
        videoModel: config.videoModel || DEFAULT_VIDEO_MODEL,
        videoOperation: config.videoOperation || 'generate',
        videoAspectRatio: requestedVideoAspectRatio,
        videoQuality: config.videoQuality,
        videoDuration: requestedVideoDuration,
        audioEnabled: isFalSeedance || museVideo2Mode ? true : isHappyWan ? config.audioEnabled !== false : config.audioEnabled,
        videoPromptExpansionMode: effectiveVideoPromptExpansionMode,
        h3MaxMode, h3MaxOptions, magi2Mode, museVideo2Mode, falSeedanceOptions, happyWanOptions, generationProvider: config.videoProvider,
        generationCost: museVideo2Mode ? estimateMuseVideo2Cost(config) ?? undefined : undefined,
        generationStartedAt: genStart,
        videoProgress: 0,
        videoStage: 'sending',
        status: 'pending',
      };

      setGeneratedMedia(prev => [placeholder, ...prev]);
      setActiveRequests(prev => prev + 1);

      const progressToastId = toast.loading(
        'Generating video...',
        config.videoModel === 'minimax-h3'
          ? 'H3 Max usually renders a 5-second clip in a few seconds; queue time can vary.'
          : isHappyWan ? 'Happy Wan is rendering on fal; queue time can vary.'
          : 'Video generation may take 1-3 minutes.'
      );
      let submissionHeartbeat: ReturnType<typeof setInterval> | undefined;

      try {
        // Save to DB immediately so it survives refresh even before we get a task ID
        if (!await createPendingVideo(videoId, '', config.prompt, placeholder)) {
          const message = 'Could not save this video job. No generation request was sent. Try again shortly.';
          setGeneratedMedia(items => items.map(item => item.id === videoId ? { ...item, isLoading: false, status: 'failed', error: message } : item));
          toast.error('Video not submitted', message);
          return;
        }

        if (deletedMediaIdsRef.current.has(videoId)) {
          // Deleted while its row was being created: remove that row and submit nothing.
          await deleteImage(placeholder).catch(() => {});
          return;
        }

        // Keep the shared pending row alive while uploads, preprocessing and
        // the provider's initial task creation are in flight.
        submissionHeartbeat = setInterval(() => {
          refreshVideoSubmission(videoId).catch(() => {});
        }, VIDEO_SUBMISSION_HEARTBEAT_INTERVAL_MS);
        const assertActive = () => {
          if (deletedMediaIdsRef.current.has(videoId)) throw new DeletedVideoError();
        };
        const { taskId, provider, endpoint, queueEndpoint, cost = placeholder.generationCost, mode, referenceImages, referenceVideos, referenceAudios, usageRecorded } = await createVideoTask(config, {
          id: videoId, userId, assertActive,
          savePreparedReferences: async refs => {
            assertActive();
            await savePreparedVideoReferences(videoId, refs, userId);
            return true;
          },
        });

        onAccepted?.();
        // Update DB row with the real task_id now that we have it
        await updateVideoStatus(videoId, 'processing', {
          referenceImages,
          metadata: {
            generationCost: cost, providerModel: endpoint, generationProvider: provider,
            referenceVideos,
            referenceAudios,
            falEndpoint: endpoint,
            falQueueEndpoint: queueEndpoint,
            videoOperation: config.videoOperation || 'generate',
            videoPromptExpansionMode: effectiveVideoPromptExpansionMode,
            h3MaxMode, h3MaxOptions, magi2Mode, museVideo2Mode, falSeedanceOptions, happyWanOptions,
          },
        });
        // Also store task_id. Until the row holds it, a reload cannot resume
        // this video, so the close warning stays on.
        const taskIdSaved = !supabase || await saveVideoTaskId(supabase, userId, videoId, taskId);
        clearInterval(submissionHeartbeat);

        // Record acceptance, not just successful renders. The fal H3 and Seedance
        // handlers, and any route that reports it, already record this server-side;
        // do not count them twice.
        await assertWorkspaceSession();
        if (!usageRecorded && !(provider === 'fal' && (isH3 || isFalSeedance))) {
          logVideoUsage(config.prompt, 1, museVideo2Mode ? { ...config, referenceVideos } : config, mode, cost);
        }

        setGeneratedMedia(prev => prev.map(item =>
          item.id === videoId ? { ...item, status: 'processing', videoStage: 'generating', taskId, taskIdUnsaved: !taskIdSaved || undefined, generationProvider: provider, providerModel: endpoint, falEndpoint: endpoint, falQueueEndpoint: queueEndpoint, generationCost: cost, referenceImages: referenceImages || item.referenceImages, referenceVideos, referenceAudios } : item
        ));

        const videoResult = await pollVideoTask(taskId, (progress) => {
          setGeneratedMedia(prev => prev.map(item =>
            item.id === videoId ? { ...item, videoProgress: progress } : item
          ));
          toast.updateToast(progressToastId, { progress: Math.round(progress * 100) });
        }, config.videoModel || DEFAULT_VIDEO_MODEL, endpoint, queueEndpoint, provider, userId);

        if (videoResult.urls.length > 0) {
          const videoUrl = videoResult.urls[0];
          const providerExpandedPrompt = museVideo2Mode ? undefined : videoResult.expandedPrompt;
          const finalCost = videoResult.actualCostUsd != null
            ? { usd: videoResult.actualCostUsd, source: 'provider_actual' as const }
            : videoResult.reservedCost || cost;
          const generationCompletedAt = Date.now();
          const generationTime = Math.max(1, Math.round((generationCompletedAt - genStart) / 1000));

          // Make the completed fal/EvoLink output playable now. Saving the
          // durable copy continues without holding the card at a misleading
          // "Generating 100%" state.
          setGeneratedMedia(prev => prev.map(item =>
            item.id === videoId ? {
              ...item,
              url: videoUrl,
              providerExpandedPrompt,
              generationTime,
              generationStartedAt: genStart,
              generationCompletedAt,
              generationCost: finalCost,
              referenceImages:referenceImages||item.referenceImages,
              referenceVideos,
              referenceAudios,
              videoOutputDuration:videoResult.duration, falSeedanceResult: videoResult.falSeedanceResult,
              isLoading: true,
              status: 'processing',
              videoProgress: 1,
              videoStage: 'saving',
            } : item
          ));
          toast.updateToast(progressToastId, {
            title: 'Saving video to Gallery...',
            message: 'The video is ready to play while a permanent copy is saved.',
            progress: 100,
          });

          // Keep the expiring provider URL out of the database's canonical URL
          // while it is copied to durable storage.
          const savedResult = await persistCompletedVideo({
            ...placeholder, taskId, generationProvider: provider, providerModel: endpoint,
            url: videoUrl,
            generationTime,
            generationStartedAt: genStart,
            generationCompletedAt,
            generationCost: finalCost,
            providerExpandedPrompt,
            videoOutputDuration:videoResult.duration, falSeedanceResult: videoResult.falSeedanceResult,
            referenceImages:referenceImages||placeholder.referenceImages,
            referenceVideos,
            referenceAudios,
            falEndpoint: endpoint,
            falQueueEndpoint: queueEndpoint,
            status: 'completed',
          });

          const finalUrl = savedResult.publicUrl;

          // Now persist the durable URL to the DB.
          await updateVideoStatus(videoId, 'completed', {
            url: finalUrl,
            metadata: { generationTime, generationStartedAt: genStart, generationCompletedAt, generationCost: finalCost, providerExpandedPrompt, videoOutputDuration:videoResult.duration, falSeedanceResult: savedResult.falSeedanceResult, storagePath: savedResult.storagePath },
          });

          setGeneratedMedia(prev => prev.map(item =>
            item.id === videoId ? {
              ...item,
              url: finalUrl,
              falSeedanceResult: savedResult.falSeedanceResult,
              thumbnailUrl: savedResult.thumbnailUrl || item.thumbnailUrl,
              storagePath: savedResult.storagePath,
              thumbnailPath: savedResult.thumbnailPath,
              isLoading: false,
              status: 'completed',
              generationTime,
              generationStartedAt: genStart,
              generationCompletedAt,
              generationCost: finalCost,
              providerExpandedPrompt,
              referenceVideos,
              referenceAudios,
              videoProgress: undefined,
              videoStage: undefined,
            } : item
          ));

          toast.success('Generation Complete', 'Video created successfully.');
        }
      } catch (error: any) {
        if (deletedMediaIdsRef.current.has(videoId)) return;
        console.error("Video generation failed", error);
        const { title, message } = parseErrorMessage(error);
        const recoverable = isRecoverableVideoTaskError(error);
        // The card first: the status write fails for the same reasons (offline, signed out) and must not leave it loading.
        setGeneratedMedia(prev => prev.map(item =>
          item.id === videoId ? {
            ...item,
            isLoading: false,
            status: recoverable ? 'processing' : 'failed',
            error: message,
            videoProgress: undefined,
            videoStage: undefined,
          } : item
        ));
        if (recoverable) toast.warning('Video Task Saved', message);
        else toast.error(title, message);
        await updateVideoStatus(videoId, recoverable ? 'processing' : 'failed', { metadata: recoverable ? { pollingWarning: message } : { error: message } }).catch(() => {});
      } finally {
        clearInterval(submissionHeartbeat);
        toast.dismissToast(progressToastId);
        setActiveRequests(prev => Math.max(0, prev - 1));
      }
      return;
    }

    const count = config.count;
    const batchConfig = structuredClone(config);
    const timestamp = Date.now();

    // Create temporary placeholders
    const placeholders = Array.from({ length: count }).map(() => ({
      id: crypto.randomUUID(),
      url: '', // Empty for loading
      prompt: batchConfig.prompt, imageStage: 'sending',
      originalPrompt: batchConfig.originalPrompt,
      promptPreparation: batchConfig.promptPreparation,
      youtubeSource: batchConfig.youtubeSource,
      aspectRatio: batchConfig.aspectRatio,
      resolution: batchConfig.resolution,
      imageOperation: getImageOperation(batchConfig), seedreamOptions: batchConfig.seedreamOptions, nanoBanana3Options: batchConfig.nanoBanana3Options, generationProvider: batchConfig.imageProvider,
      imageModel: batchConfig.imageModel,
      openaiImageOptions: isOpenAIImageModel(batchConfig.imageModel) ? getOpenAIImageOptions(batchConfig.openaiImageOptions, batchConfig.imageModel) : undefined,
      imageRequestedSize: isOpenAIImageModel(batchConfig.imageModel) ? getOpenAIImageSize(batchConfig) : undefined,
      imagePromptCategory: batchConfig.imagePromptCategory,
      imageEditSourceId: getGalleryEditSourceId(batchConfig.referenceImages),
      createdAt: timestamp,
      referenceImages: batchConfig.referenceImages,
      folderId: currentFolderId, // Generate IN the current folder
      isLoading: true,
      isFavorite: false,
      mediaType: 'image',
    } as GeneratedMedia));

    // Add placeholders to state immediately
    setGeneratedMedia(prev => [...placeholders, ...prev]);
    setActiveRequests(prev => prev + count);
    onAccepted?.();

    // Initialize progress tracking
    setGenerationProgress(previous => previous ? { ...previous, total: previous.total + count } : { completed: 0, total: count });

    // Show progress toast
    const progressToastId = toast.loading(
      `Generating ${count} image${count > 1 ? 's' : ''}...`,
      'Please wait while your images are being created.'
    );

    let completedCount = 0;
    let failedCount = 0;

    // Launch requests via the helper, which persists pending rows for fal jobs.
    const promises = placeholders.map(async (placeholder) => {
      const result = await runImageGeneration(placeholder, batchConfig, currentFolderId).catch(error => ({ ok: false, error: error instanceof Error ? error.message : 'Generation failed' }));
      if (result.ok) completedCount++; else {
        failedCount++;
        setGeneratedMedia(previous => previous.map(item => item.id === placeholder.id ? { ...item, isLoading: false, status: 'failed', error: result.error, imageProgress: undefined } : item));
        toast.error('Generation failed', result.error || 'Unknown error');
      }
      setActiveRequests(prev => Math.max(0, prev - 1));
      toast.updateToast(progressToastId, { progress: Math.round((completedCount + failedCount) / count * 100) });
      setGenerationProgress(prev => {
        if (!prev) return null;
        return { ...prev, completed: prev.completed + 1 };
      });
    });

    const finishBatch = Promise.all(promises).then(() => {
      toast.dismissToast(progressToastId);
      setGenerationProgress(previous => previous && previous.completed >= previous.total ? null : previous);
      if (failedCount === 0 && completedCount > 0) {
        toast.success('Generation Complete', `Successfully created ${completedCount} image${completedCount > 1 ? 's' : ''}.`);
      } else if (failedCount > 0 && completedCount > 0) {
        toast.warning('Partial Success', `${completedCount} image${completedCount > 1 ? 's' : ''} created, ${failedCount} failed. Failed items remain in the gallery so you can review and remove them.`);
      }
    });
    // Acceptance unlocks the editor; provider work continues in the same gallery
    // queue and durable recovery flow as regular generations.
    if (fromEditor) { void finishBatch; return placeholders.map(item => item.id); }
    await finishBatch;
  };

  const handleBrainstormGenerate = async (request: BrainstormGenerationRequest, onAccepted?: () => void) => {
    const sourceDraft = request.settings;
    const isCurrent = () => workspaceActive.current && brainstormDraftRef.current === sourceDraft && request.isCurrent?.() !== false;
    try {
      const settings = resolveImageDraft(request.settings, true);
      const imageProvider = await selectProvider(settings.imageModel);
      await assertWorkspaceSession();
      if (request.generationMode === 'sample_first') {
        if (!isCurrent()) throw new Error('The draft or settings changed. Start again with the current choices.');
        if (request.imageProvider && request.imageProvider !== imageProvider) throw new Error('The image provider changed. Check the current route and start again.');
      }
      request = { ...request, settings: { ...settings, imageProvider }, imageProvider };
    } catch (error) {
      toast.error('Brainstorm blocked', error instanceof Error ? error.message : 'Check the image model settings.');
      return;
    }
    const folderId = currentFolderId;
    brainstormBatchesRef.current.forEach(batch => batch.check());
    if (request.generationMode === 'sample_first' && [...brainstormBatchesRef.current.values()].some(batch =>
      batch.generationMode === 'sample_first' && ['preparing', 'sampling', 'awaiting_approval'].includes(batch.snapshot.phase))) {
      throw new Error('Finish or stop the first image waiting in the gallery before starting another.');
    }
    // Only one unapproved sample owns the review surface. Starting a new
    // Brainstorm never approves the remainder of an older sample.
    brainstormBatchesRef.current.forEach(batch => {
      if (batch.generationMode === 'sample_first') batch.cancel();
    });
    let settled = 0;
    const refreshPreparing = () => {
      setIsBrainstormPreparing([...brainstormBatchesRef.current.values()].some(item => item.snapshot.phase === 'preparing'));
    };
    const batch = createBrainstormBatch({ ...request,
      isCurrent,
    }, folderId, {
      prepare: async (settings, count, options) => {
        await assertWorkspaceSession();
        return brainstormIdeas(settings.referenceImages, request.category, settings.prompt, undefined, count, settings, options);
      },
      generate: runImageGeneration,
      patch: (ids, patch) => {
        const idSet = new Set(ids);
        setGeneratedMedia(previous => previous.map(media => idSet.has(media.id) ? { ...media, ...patch } : media));
      },
      onPrepared: () => {
        refreshPreparing();
        toast.updateToast(toastId, { title: request.generationMode === 'sample_first' ? 'Generating the first image…' : `Generating ${brainstormImageCount(batch.placeholders.length)}…`, message: 'Your ideas are ready. Creating images.' });
      },
      onRemainingStart: cards => {
        setGeneratedMedia(previous => [...cards, ...previous]);
        setActiveRequests(previous => previous + cards.length);
        toast.updateToast(toastId, { title: `Generating the other ${brainstormImageCount(cards.length)}…`, message: 'The first image is not generated again.' });
      },
      onStateChange: state => {
        if (request.generationMode === 'sample_first' && state.total > 1 && ['preparing', 'sampling', 'awaiting_approval'].includes(state.phase)) {
          setBrainstormReview(state);
          if (state.phase === 'awaiting_approval') toast.updateToast(toastId, { title: 'First image ready. Approve it to continue.', message: `${brainstormImageCount(state.remaining)} not started yet.` });
        } else {
          setBrainstormReview(previous => previous?.id === batch.id ? null : previous);
        }
      },
      onSettled: (completed, failed) => {
        const nextSettled = completed + failed;
        const delta = nextSettled - settled;
        settled = nextSettled;
        setActiveRequests(previous => Math.max(0, previous - delta));
        toast.updateToast(toastId, { progress: Math.round(nextSettled / batch.placeholders.length * 100) });
      },
    });
    brainstormBatchesRef.current.set(batch.id, batch);
    setIsBrainstormPreparing(true);
    setGeneratedMedia(previous => [...batch.initialPlaceholders, ...previous]);
    setActiveRequests(previous => previous + batch.initialPlaceholders.length);
    const toastId = toast.loading(request.generationMode === 'sample_first' ? 'Preparing ideas and the first image…' : `Preparing ${brainstormImageCount(batch.placeholders.length)}…`, 'You can follow your batch in the gallery.');
    void batch.run().then(({ completed, failed, skipped, stopped }) => {
      toast.dismissToast(toastId);
      if (stopped) toast.info('Brainstorm stopped', `${brainstormImageCount(completed)} completed. Nothing else will start.`);
      else if (skipped) toast.warning('First image not completed', `${brainstormImageCount(skipped)} not started. Check the first image in the gallery.`);
      else if (!failed) toast.success('Brainstorm complete', `${brainstormImageCount(completed)} created.`);
      else if (completed) toast.warning('Batch partial', `${completed} created, ${failed} failed. Review the failed cards in the gallery.`);
      else toast.error('Brainstorm stopped', 'No images completed. Review the message on the gallery cards.');
    }).finally(() => {
      brainstormBatchesRef.current.delete(batch.id);
      setBrainstormReview(previous => previous?.id === batch.id ? null : previous);
      refreshPreparing();
    });
    onAccepted?.();
    return batch.id;
  };

  const handleCancelBrainstorm = (id: string) => brainstormBatchesRef.current.get(id)?.cancel();
  const handleCheckBrainstorm = () => brainstormBatchesRef.current.forEach(batch => batch.check());
  const handleBrainstormSampleViewed = (id: string, viewed: boolean) => brainstormBatchesRef.current.get(id)?.markSampleViewed(viewed);
  const handleApproveBrainstorm = (id: string) => {
    const batch = brainstormBatchesRef.current.get(id);
    const sample = generatedMediaRef.current.find(media => media.id === batch?.snapshot.sampleId);
    if (!sample?.url || sample.isLoading || sample.status === 'failed') { batch?.cancel(); return; }
    batch?.approve();
  };

  const handleClearHistory = async () => {
    try {
      await clearImages();
      setGeneratedMedia(prev => prev.filter(img => img.isLoading));
      toast.success('History Cleared', 'All saved images have been removed.');
    } catch (e) {
      console.error("Failed to clear history", e);
      toast.error('Clear Failed', 'Could not clear image history.');
    }
  };

  // Put items whose delete never ran back where they were in the list (new items made meanwhile sort first).
  const restoreDeletedMedia = (items: GeneratedMedia[]) => {
    items.forEach(item => deletedMediaIdsRef.current.delete(item.id));
    const position = new Map<string, number>(generatedMedia.map((m, index) => [m.id, index]));
    setGeneratedMedia(prev => {
      const present = new Set(prev.map(m => m.id));
      const missing = items.filter(item => !present.has(item.id));
      if (!missing.length) return prev;
      // A page arriving during deletion can add older rows as well as new jobs.
      return [...prev, ...missing].sort((a, b) => {
        const left = position.get(a.id), right = position.get(b.id);
        return left !== undefined && right !== undefined ? left - right : b.createdAt - a.createdAt;
      });
    });
  };

  const handleDelete = async (media: GeneratedMedia) => {
    if (deletedMediaIdsRef.current.has(media.id)) return;
    deletedMediaIdsRef.current.add(media.id);
    setGeneratedMedia(prev => prev.filter(m => m.id !== media.id));
    try {
      await deleteImage(media);
    } catch (e) {
      console.error("Delete failed", e);
      // The delete finished and only the session check after it failed: it is gone, so keep it gone.
      if (e instanceof SessionChangedError && e.completed) return;
      if (e instanceof workspaceStorage.DeleteNotQueuedError || e instanceof SessionChangedError) {
        restoreDeletedMedia([media]);
        toast.error('Delete Failed', 'The image could not be deleted and is back in your library. Try again.');
      } else {
        toast.error('Delete Failed', 'Could not fully delete the image. It will be retried automatically.');
      }
    }
  };

  const handleDeleteMultiple = async (mediaIds: string[]) => {
    const selected = new Set(mediaIds);
    const toDelete = generatedMedia.filter(m => selected.delete(m.id) && !deletedMediaIdsRef.current.has(m.id));
    if (!toDelete.length) return;
    const deleting = new Set<string>(toDelete.map(item => item.id));
    deleting.forEach(id => deletedMediaIdsRef.current.add(id));
    setGeneratedMedia(prev => prev.filter(m => !deleting.has(m.id)));
    let notQueued: GeneratedMedia[] = [], queued: GeneratedMedia[] = [];
    try {
      ({ notQueued, queued } = await deleteImages(toDelete));
    } catch (e) {
      console.error("Batch delete failed", e);
      // A session check after the deletes keeps their results; one before them means nothing ran.
      if (e instanceof SessionChangedError && e.completed) ({ notQueued, queued } = e.completed.result as Awaited<ReturnType<typeof workspaceStorage.deleteImages>>);
      else notQueued = toDelete;
    }
    if (notQueued.length === 0 && queued.length === 0) {
      toast.success('Deleted', `${describeMediaCount(deleting, toDelete)} removed.`);
      return;
    }
    if (notQueued.length > 0) restoreDeletedMedia(notQueued);
    const messages = [
      notQueued.length > 0 && `${describeMediaCount(notQueued.map(m => m.id), notQueued)} could not be deleted and ${notQueued.length === 1 ? 'is' : 'are'} back in your library. Try again.`,
      queued.length > 0 && `${describeMediaCount(queued.map(m => m.id), queued)} could not be fully deleted. ${queued.length === 1 ? 'It' : 'They'} will be retried automatically.`,
    ].filter(Boolean);
    toast.error('Delete Failed', messages.join(' '));
  };

  const handleToggleFavorite = async (media: GeneratedMedia) => {
    // A second optimistic toggle must not race the first request's rollback.
    if (favoriteTogglesRef.current.has(media.id)) return;
    favoriteTogglesRef.current.add(media.id);
    const newVal = !media.isFavorite;
    setGeneratedMedia(prev => prev.map(m => m.id === media.id ? { ...m, isFavorite: newVal } : m));
    try {
      await toggleFavorite(media.id, newVal);
    } catch (e) {
      console.error("Toggle favorite failed", e);
      // Revert on failure
      setGeneratedMedia(prev => prev.map(m => m.id === media.id ? { ...m, isFavorite: !newVal } : m));
      toast.error('Favorite Not Saved', `The item could not be ${newVal ? 'added to' : 'removed from'} your favorites. Try again.`);
    } finally {
      favoriteTogglesRef.current.delete(media.id);
    }
  };

  const handleMoveImages = async (mediaIds: string[], folderId: string | null) => {
    // Store original states for rollback
    const mediaIdSet = new Set(mediaIds);
    const originalFolders = new Map(generatedMedia.filter(img => mediaIdSet.has(img.id)).map(img => [img.id, img.folderId]));

    // Optimistic Update
    setGeneratedMedia(prev => prev.map(img =>
      mediaIdSet.has(img.id) ? { ...img, folderId } : img
    ));

    try {
      await moveImagesToFolder(mediaIds, folderId);
    } catch (e) {
      console.error("Move failed", e);
      toast.error('Move Failed', 'Could not move the selected items to the folder.');
      // Roll back only the items the server did not move.
      const moved = e instanceof workspaceStorage.MoveImagesError ? new Set(e.movedIds) : null;
      setGeneratedMedia(prev => prev.map(img => {
        return originalFolders.has(img.id) && img.folderId === folderId && !moved?.has(img.id)
          ? { ...img, folderId: originalFolders.get(img.id) }
          : img;
      }));
      throw e;
    }
  };

  const handleMoveFolder = async (folderId: string, targetParentId: string | null) => {
    try {
      await moveFolderToFolder(folderId, targetParentId);
    } catch (e) {
      console.error("Move folder failed", e);
      toast.error('Move Failed', 'Could not move folder.');
      throw e;
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    // Cards in the folder tree are marked too: a video whose row is still being
    // created is not visible to the delete yet. A failed delete unmarks what it kept.
    const marked = new Set<string>();
    let inMemory: GeneratedMedia[] = [];
    const markDeleted = (ids: string[], folderIds: string[] = []) => {
      inMemory = [...inMemory, ...generatedMedia.filter(media => media.folderId && folderIds.includes(media.folderId) && !ids.includes(media.id))];
      [...ids, ...inMemory.map(media => media.id)].forEach(id => {
        if (!deletedMediaIdsRef.current.has(id)) { marked.add(id); deletedMediaIdsRef.current.add(id); }
      });
    };
    try {
      const result = await deleteFolder(folderId, markDeleted);
      markDeleted(result.mediaIds);
      // Their rows may have been created after the delete read the folder.
      await Promise.all(inMemory.map(media => deleteImage(media).catch(() => {})));
      const deletedMediaIds = new Set([...result.mediaIds, ...inMemory.map(media => media.id)]);
      setGeneratedMedia(prev => prev.filter(media => !deletedMediaIds.has(media.id)));
      toast.success(
        'Folder Deleted',
        `${result.folderIds.length} folder${result.folderIds.length === 1 ? '' : 's'} and ${result.mediaIds.length} item${result.mediaIds.length === 1 ? '' : 's'} permanently deleted.`
      );
      return result;
    } catch (error) {
      const kept = new Set([...(error instanceof workspaceStorage.FolderDeleteError ? error.keptMediaIds : []), ...inMemory.map(media => media.id)]);
      kept.forEach(id => { if (marked.has(id)) deletedMediaIdsRef.current.delete(id); });
      // The rest is already gone from the server; its cards would only open broken items.
      setGeneratedMedia(prev => prev.filter(media => !marked.has(media.id) || kept.has(media.id)));
      console.error('Folder delete failed', error);
      toast.error('Delete Failed', 'The folder and its contents could not be fully deleted.');
      throw error;
    }
  };

  const cancelDraftReads = () => {
    recreateLoadIdRef.current += 1;
    recreateLoadingRef.current = null;
    setIsRecreateLoading(false);
    setReferenceReads(0);
  };

  const handleRecreate = async (media: GeneratedMedia) => {
    cancelDraftReads();
    const loadId = recreateLoadIdRef.current;
    const initialDraft = createRecreateConfig(media, media.imageModel ?? config.imageModel);
    // The saved prompt is already available on the card. Show it immediately;
    // private reference signing or a slow detail fetch must not gate the editor.
    setConfig(initialDraft);
    setPromptLoadVersion(version => version + 1);
    // The gallery's main SELECT omits the heavy reference_images JSONB column,
    // so grid items always arrive here with referenceImages: []. The detail
    // view lazily backfills it via getImageById, but the hover-overlay
    // Re-create button skips that step. Re-fetch on demand so both buttons
    // load the prompt AND the original reference media consistently.
    let resolved = media;
    let detailReadFailed = false;
    const refsMissing = !media.referenceImages || media.referenceImages.length === 0;
    const refsUnresolved = initialDraft.referenceImages.some(ref => typeof ref.data !== 'string' || !ref.data.trim());
    const savedReferenceIds = media.mediaType === 'video' ? media.videoReferenceImageIds : media.imageGenerationReferenceIds;
    const hasUnresolvedClips = (row: GeneratedMedia) => row.mediaType === 'video'
      && (row.referenceVideos?.some(ref => !ref.url?.trim()) || row.referenceAudios?.some(ref => !ref.url?.trim()));
    const clipsMissing = media.mediaType === 'video' && (!media.referenceVideos?.length || !media.referenceAudios?.length || hasUnresolvedClips(media));
    const generationPromptMissing = media.mediaType !== 'video' && !media.imageGenerationPrompt?.trim();
    // Sunburst persists the placeholder ID itself. A completed temp-* row is
    // durable too; its prefix cannot tell us whether references are saved.
    if ((refsMissing || refsUnresolved || clipsMissing || generationPromptMissing) && !media.isLoading) {
      recreateLoadingRef.current = loadId;
      setIsRecreateLoading(true);
      try {
        const full = await getImageById(media.id);
        if (loadId !== recreateLoadIdRef.current) return;
        if (full) {
          resolved = mergeRecreateMedia(media, full);
        } else {
          detailReadFailed = true;
        }
      } catch (e) {
        detailReadFailed = true;
        console.warn('Recreate: failed to fetch full media row', e);
      }
    }

    // A later Re-create/History choice owns the editor even if this older
    // private-media lookup finishes last.
    if (loadId !== recreateLoadIdRef.current) return;

    // Gallery cards intentionally omit the heavy reference_images column. Do
    // not silently turn a saved identity/reference prompt into a new prompt
    // with missing inputs when the detail fetch failed or a stored object can
    // no longer be signed. The provider would either reject it or blend the
    // wrong identity, so make the recovery action explicit instead.
    const recreatedMode = resolved.mediaType === 'video' ? 'video' : 'image';
    let recreatedConfig = createRecreateConfig(resolved, resolved.imageModel ?? initialDraft.imageModel);
    if (recreatedConfig.referenceImages.some(ref => (typeof ref.data !== 'string' || !ref.data.trim()) && ref.id.startsWith('saved-person:'))) {
      recreateLoadingRef.current = loadId;
      setIsRecreateLoading(true);
      const restored = await restoreRecreateReferences(recreatedConfig.referenceImages, getSavedPerson);
      if (loadId !== recreateLoadIdRef.current) return;
      resolved = { ...resolved, referenceImages: restored };
      recreatedConfig = createRecreateConfig(resolved, recreatedConfig.imageModel);
    }
    if (recreateLoadingRef.current === loadId) {
      recreateLoadingRef.current = null;
      setIsRecreateLoading(false);
    }
    const resolvedImageRefs = resolved.referenceImages || [];
    // createRecreateConfig adds an empty slot for every saved reference id the
    // detail row did not return, so a partly restored set shows up here too.
    const missingReferenceSlots = recreatedConfig.referenceImages.some(ref => typeof ref.data !== 'string' || !ref.data.trim());
    const referencesUnavailable = detailReadFailed
      || missingReferenceSlots || hasUnresolvedClips(resolved)
      || ((savedReferenceIds?.length || refsUnresolved)
        && resolvedImageRefs.length === 0);
    setConfig(current => mergeRecreateHydration(current, initialDraft, recreatedConfig));
    if (referencesUnavailable) {
      toast.error('References unavailable', recreatedMode === 'video'
        ? 'The saved prompt and settings are loaded. Some saved references could not be restored; attach them again before generating.'
        : 'The saved prompt and settings are loaded. Saved reference images could not be restored; attach them again before generating.');
      return;
    }
    toast.info(
      'Settings Loaded',
      recreatedMode === 'image'
        ? 'Prompt and references loaded. Edit them and Generate directly; Enhance is optional.'
        : recreatedConfig.originalPrompt != null
        ? 'Prepared prompt loaded. Revert restores the original brief.'
        : `Ready to recreate this ${resolved.mediaType === 'video' ? 'video' : 'image'}.`
    );
  };

  // History rows are gallery-list rows without reference photos, so they load like Re-create.
  const handleHistorySelect = handleRecreate;

  const handleGenerateVariation = async (media: GeneratedMedia) => {
    if (media.mediaType === 'video' || variationsStartingRef.current.has(media.id)) return;
    variationsStartingRef.current.add(media.id);
    const imageModel = resolveImageModel(media.imageModel ?? config.imageModel);

    const toastId = toast.loading('Creating variation...', 'Generating a new prompt variation');

    try {
      // Variation is also an image-generation entry point. Gallery index rows
      // omit reference_images, so hydrate the complete row before asking the
      // text model for a variation or sending a paid image request.
      let resolved = media;
      const hasMissingRefs = ({ referenceImages: refs, imageGenerationReferenceIds: ids }: GeneratedMedia) =>
        refs?.some(ref => !ref?.data?.trim()) || (Array.isArray(ids) && ids.some(id => id && !refs?.some(ref => ref.id === id)));
      if (hasMissingRefs(media) && !media.isLoading) {
        const full = await getImageById(media.id);
        if (full) resolved = mergeRecreateMedia(media, full);
      }
      const variationReferences = resolved.referenceImages || [];
      if (hasMissingRefs(resolved)) {
        throw new Error('Saved reference images could not be restored. Reopen the source image or attach the references again before creating a variation.');
      }

      // Generate a variation of the prompt
      const imageProvider = await selectProvider(imageModel);
      resolveImageDraft({ ...config, count: 1, imageModel, mode: 'image', prompt: resolved.prompt, aspectRatio: resolved.aspectRatio, resolution: resolved.resolution,
        openaiImageOptions: resolved.openaiImageOptions, seedreamOptions: resolved.seedreamOptions, nanoBanana3Options: resolved.nanoBanana3Options, imageOperation: resolved.imageOperation,
        originalPrompt: resolved.originalPrompt, referenceImages: variationReferences, imageProvider }, true);
      await assertWorkspaceSession();
      const textOptions = await resolveTextModelPreferences('variation');
      await assertWorkspaceSession();
      const variedPrompt = await generatePromptVariation(
        resolved.prompt,
        variationReferences,
        { imageModel, aspectRatio: resolved.aspectRatio, resolution: resolved.resolution, openaiImageOptions: resolved.openaiImageOptions, nanoBanana3Options: resolved.nanoBanana3Options, imagePromptCategory: resolved.imagePromptCategory },
        textOptions,
      );

      toast.updateToast(toastId, {
        title: 'Variation ready!',
        message: 'Generating image...',
      });

      // Use the same config as the original image
      const variationConfig: GenerationConfig = {
        prompt: variedPrompt,
        promptPreparation: createPromptPreparation('variation', textOptions),
        youtubeSource: resolved.youtubeSource,
        count: 1,
        aspectRatio: resolved.aspectRatio,
        resolution: resolved.resolution,
        imageModel,
        imageProvider, imageOperation: resolved.imageOperation, seedreamOptions: resolved.seedreamOptions, nanoBanana3Options: resolved.nanoBanana3Options,
        openaiImageOptions: resolved.openaiImageOptions,
        imagePromptCategory: resolved.imagePromptCategory,
        referenceImages: variationReferences,
        referenceVideos: [],
        referenceAudios: [],
        mode: 'image',
        videoModel: DEFAULT_VIDEO_MODEL,
        videoOperation: 'generate',
        videoAspectRatio: '16:9',
        videoQuality: '720p',
        videoDuration: 5,
        audioEnabled: true,
        videoPromptExpansionMode: 'balanced',
      };

      const timestamp = Date.now();
      const placeholder: GeneratedMedia = {
        id: crypto.randomUUID(),
        url: '',
        prompt: variedPrompt,
        promptPreparation: variationConfig.promptPreparation,
        aspectRatio: variationConfig.aspectRatio,
        resolution: variationConfig.resolution,
        imageOperation: getImageOperation(variationConfig), seedreamOptions: variationConfig.seedreamOptions, nanoBanana3Options: variationConfig.nanoBanana3Options, generationProvider: imageProvider,
        imageModel: variationConfig.imageModel,
        openaiImageOptions: isOpenAIImageModel(variationConfig.imageModel) ? getOpenAIImageOptions(variationConfig.openaiImageOptions, variationConfig.imageModel) : undefined,
        imageRequestedSize: isOpenAIImageModel(variationConfig.imageModel) ? getOpenAIImageSize(variationConfig) : undefined,
        imagePromptCategory: variationConfig.imagePromptCategory,
        createdAt: timestamp,
        referenceImages: variationConfig.referenceImages,
        folderId: resolved.folderId || currentFolderId,
        isLoading: true,
        isFavorite: false,
        mediaType: 'image' as const,
      };

      setGeneratedMedia(prev => [placeholder, ...prev]);
      setActiveRequests(prev => prev + 1);
      variationsStartingRef.current.delete(media.id);

      try {
        const result = await runImageGeneration(placeholder, variationConfig, placeholder.folderId ?? null);
        if (!result.ok) throw new Error(result.error);
        toast.dismissToast(toastId);
        toast.success('Variation Generated!', variedPrompt.length > 60 ? variedPrompt.substring(0, 60) + '...' : variedPrompt);
      } catch (error: any) {
        console.error("Variation generation failed", error);
        const { title, message } = parseErrorMessage(error);
        toast.dismissToast(toastId);
        toast.error(title, message);
      } finally {
        setActiveRequests(prev => Math.max(0, prev - 1));
      }
    } catch (error: any) {
      variationsStartingRef.current.delete(media.id);
      console.error("Failed to generate prompt variation", error);
      const { title, message } = parseErrorMessage(error);
      toast.dismissToast(toastId);
      toast.error(title, message);
    }
  };

  const handleSaveCapturedFrame = async (request: CapturedFrameSaveRequest): Promise<string> => {
    await assertWorkspaceSession();
    if (adminGalleryUser) throw new Error('This gallery is read-only.');

    const frameName = request.filename.replace(/\.png$/i, '');
    const id = `${frameName}-${crypto.randomUUID().slice(0, 8)}`;
    const media: GeneratedMedia = {
      id,
      url: request.dataUrl,
      prompt: `Still frame captured at ${formatFrameTimestamp(request.timestamp)} from video ${request.sourceVideoId}.`,
      aspectRatio: inferAspectRatio(request.width, request.height),
      resolution: inferResolutionLabel(request.width, request.height),
      createdAt: Date.now(),
      referenceImages: [],
      folderId: request.folderId,
      isFavorite: false,
      mediaType: 'image',
      status: 'completed',
      imageOutputSize: `${request.width}x${request.height}`,
      imageRequestedSize: `${request.width}x${request.height}`,
      generationCost: { usd: 0 },
    };

    // Reuse the normal gallery persistence path. Hosted workspaces upload and
    // create a thumbnail; local-only workspaces retain the PNG in IndexedDB.
    const saved = await saveImage(media);
    const savedMedia = saved ? mergeSavedMedia(media, saved) : { ...media, syncStatus: 'local-only' as const };
    setGeneratedMedia(previous => [savedMedia, ...previous]);
    return id;
  };

  // The limit is checked against the latest config inside the updater. flushSync
  // runs that pure updater now, so exactly one toast reports what happened.
  const handleUseAsReference = async (media: GeneratedMedia, signal?: AbortSignal) => {
    const loadId = recreateLoadIdRef.current;
    const isCurrent = () => !signal?.aborted && loadId === recreateLoadIdRef.current;
    // Generate waits for the item; a cleared, replaced or switched draft resets the count.
    setReferenceReads(count => count + 1);
    try {
      const url = await workspaceStorage.refreshMediaAccessUrl(media.url, false).catch(() => media.url);
      if (!isCurrent()) return;
      if (media.mediaType === 'video') {
        const duration = await galleryVideoDuration({ url, videoOutputDuration: media.videoOutputDuration, videoDuration: media.videoDuration });
        if (!isCurrent()) return;
        let limit: number | null = null;
        let durationError: string | null = null;
        flushSync(() => setConfig(prev => {
          const MAX_VIDEOS = prev.videoModel === 'muse-video-2' ? getMuseVideo2Limits(prev.museVideo2Mode).videos
            : prev.videoModel === 'magi-2' ? getMagi2Limits(prev.magi2Mode).videos
            : prev.videoModel === OMNI_MODEL ? prev.videoOperation === 'generate' ? OMNI_LIMITS.referenceVideos : 1
            : prev.videoModel === HAPPY_WAN_MODEL ? getHappyWanLimits(prev.videoOperation).videos
            : prev.videoModel === 'minimax-h3' && prev.videoProvider === 'evolink' ? prev.h3MaxMode === 'reference_to_video' ? Math.max(0, Math.min(EVO_H3_CAPABILITIES.maxVideos, EVO_H3_CAPABILITIES.maxReferences - prev.referenceImages.length - (prev.referenceAudios?.length || 0))) : 0
            : prev.videoProvider === 'fal' && isFalSeedanceModel(prev.videoModel) ? falSeedanceLimits(prev.videoModel).videos
            : prev.videoProvider === 'openrouter' ? 0 : prev.videoModel === 'minimax-h3'
            ? getH3ReferenceLimits({ ...prev, mode: 'video', h3MaxMode: !prev.h3MaxMode || prev.h3MaxMode === 'auto' ? 'reference_to_video' : prev.h3MaxMode }).videos
            : prev.videoModel === 'seedance-2.5'
            ? (prev.videoOperation === 'edit' || prev.videoOperation === 'extend' ? 1 : 10)
            : 3;
          // A zero limit (e.g. Text to Video Max) is full too.
          if ((prev.referenceVideos?.length || 0) >= MAX_VIDEOS) { limit = MAX_VIDEOS; return prev; }
          if (prev.videoModel === 'muse-video-2') {
            durationError = getMuseVideo2DurationError(prev.museVideo2Mode ?? 'text_to_video',
              [...(prev.referenceVideos || []).map(video => video.duration), duration]);
            if (durationError) return prev;
          }
          return {
            ...prev,
            referenceVideos: [
              ...(prev.referenceVideos || []),
              {
                id: Math.random().toString(36).substr(2, 9),
                url,
                mimeType: media.falSeedanceOptions?.outputFormat === 'mov' ? 'video/quicktime' : 'video/mp4',
                duration,
                previousPrompt: media.prompt,
              }
            ],
            mode: 'video',
          };
        }));
        if (limit !== null) toast.warning('Limit Reached', `Maximum of ${limit} ${limit === 1 ? 'reference video' : 'reference videos'} allowed for this operation.`);
        else if (durationError) toast.warning('Video inputs', durationError);
        else toast.success('Video Reference Added', 'Video added as reference. Switched to video mode.');
        return;
      }

      const response = await fetch(url, { signal });
      if (!isCurrent()) return;
      // An expired link returns an error page; never add that as an image.
      if (!response.ok) throw new Error(`Reference download failed (${response.status})`);
      const blob = await response.blob();
      if (!isCurrent()) return;
      if (!blob.size || /^(?:text\/|application\/json)/i.test(blob.type)) throw new Error('Reference download did not return an image.');

      const reader = new FileReader();
      const read = new Promise<void>(resolve => { reader.onloadend = () => resolve(); });
      reader.readAsDataURL(blob);
      await read;
      if (!isCurrent()) return;
      const base64Data = reader.result;
      if (typeof base64Data !== 'string') throw new Error('Reference image could not be read.');
      let limit: number | null = null;

      flushSync(() => setConfig(prev => {
        const MAX_IMAGES = prev.mode === 'video' && prev.videoModel === 'minimax-h3' && prev.videoProvider !== 'evolink'
          ? getH3ReferenceLimits(prev).images : getReferenceImageLimit(prev);
        if ((prev.referenceImages?.length || 0) >= MAX_IMAGES) { limit = MAX_IMAGES; return prev; }

        return {
          ...prev,
          referenceImages: [
            ...(prev.referenceImages || []),
            {
              id: Math.random().toString(36).substr(2, 9),
              data: base64Data,
              mimeType: blob.type || 'image/png'
            }
          ]
        };
      }));
      if (limit !== null) toast.warning('Limit Reached', `Maximum of ${limit} ${limit === 1 ? 'reference image' : 'reference images'} allowed for this action.`);
      else toast.success('Reference Added', 'Image added as reference.');
    } catch (e) {
      if (!isCurrent()) return;
      console.error("Failed to process reference media", e);
      toast.error('Reference Failed', 'Could not add image as reference.');
    } finally {
      if (isCurrent()) setReferenceReads(count => count - 1);
    }
  };

  // --- Template Handlers ---
  const handleSaveTemplate = async (name: string) => {
    const newTemplate: Template = {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      name,
      config: { ...config }, // Snapshot current config
      createdAt: Date.now()
    };

    try {
      const saved = await saveTemplate(newTemplate);
      setTemplates(prev => [saved, ...prev]);
      toast.success('Template Saved', `"${name}" has been saved.`);
    } catch (e) {
      console.error("Failed to save template", e);
      toast.error('Save Failed', 'Could not save template.');
    }
  };

  const handleUpdateTemplate = async (template: Template) => {
    const updatedTemplate: Template = {
      ...template,
      config: { ...config } // Update with current config
    };
    try {
      const saved = await saveTemplate(updatedTemplate);
      setTemplates(prev => prev.map(t => t.id === template.id ? saved : t));
      toast.success('Template Updated', `"${template.name}" has been updated.`);
    } catch (e) {
      console.error("Failed to update template", e);
      toast.error('Update Failed', 'Could not update template.');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    const template = templates.find(t => t.id === id);
    try {
      await deleteTemplate(id);
      setTemplates(prev => prev.filter(t => t.id !== id));
      toast.success('Template Deleted', template ? `"${template.name}" removed.` : 'Template removed.');
    } catch (e) {
      console.error("Failed to delete template", e);
      toast.error('Delete Failed', 'Could not delete template.');
    }
  };

  const handleSelectTemplate = (template: Template) => {
    try {
      const imageModel = resolveImageModel(template.config.imageModel ?? config.imageModel);
      const videoModel = getActiveVideoModel(template.config.videoModel ?? config.videoModel);
      const videoProvider = videoModel === (template.config.videoModel ?? config.videoModel) ? template.config.videoProvider : undefined;
      const videoOperation = template.config.videoOperation === 'reference_edit'
        ? ((template.config.referenceVideos?.length || 0) > 0 ? 'edit' : 'generate')
        : template.config.videoOperation;
      const merged = mergePersonReferenceInputs(template.config.referenceImages || [], config.referenceImages || [], template.config.prompt, config.prompt, template.config.personGroups, config.personGroups);
      const target = { ...template.config, imageModel, videoModel, videoProvider, videoOperation, referenceImages: merged.references };
      const limit = target.mode === 'video' && videoModel === 'minimax-h3' && videoProvider !== 'evolink'
        ? getH3ReferenceLimits(target).images : getReferenceImageLimit(target);
      if (merged.references.length > limit) throw new Error(`With this template the draft would have ${merged.references.length} references. Remove some first; the limit is ${limit}.`);
      recreateLoadIdRef.current += 1;
      recreateLoadingRef.current = null;
      setIsRecreateLoading(false);
      setConfig({
        ...template.config,
        prompt: merged.prompt,
        originalPrompt: undefined,
        promptPreparation: undefined,
        enhancedForMode: undefined,
        enhancedForImageModel: undefined,
        enhancedForImageContextKey: undefined,
        enhancedForVideoModel: undefined,
        enhancedForVideoOperation: undefined,
        enhancedForVideoReferenceKey: undefined,
        enhancedForH3MaxMode: undefined, enhancedForH3MaxOptionsKey: undefined,
        referenceImages: merged.references,
        personGroups: merged.personGroups,
        imageModel,
        videoModel,
        videoProvider,
        videoOperation,
        count: config.count
      });
      setPromptLoadVersion(version => version + 1);
      toast.info('Template Applied', `"${template.name}" settings loaded.`);
    } catch (error) {
      toast.error('Template could not be applied', error instanceof Error ? error.message : 'Check the template references.');
    }
  };


  const displayedMedia = adminGalleryUser ? adminGalleryMedia : generatedMedia;
  const historySource = isHistoryOpen && !adminGalleryUser ? generatedMedia : null;
  const historyImages = React.useMemo(() => historySource?.filter(img => !img.isLoading) ?? [], [historySource]);
  const savedCosts = imageCostHistory?.userId === userProfile?.id ? imageCostHistory?.samples : undefined;
  const costSamples = React.useMemo(() => {
    if (!savedCosts?.length) return generatedMedia;
    return generatedMedia.length ? [...generatedMedia, ...savedCosts] : savedCosts;
  }, [generatedMedia, savedCosts]);
  const sampleId = brainstormReview?.sampleId;
  const sample = React.useMemo(() => sampleId ? generatedMedia.find(media => media.id === sampleId) : undefined, [generatedMedia, sampleId]);

  const openInComposer = (load: (media: GeneratedMedia) => void) => (media: GeneratedMedia) => {
    if (adminGalleryUser) return;
    openComposer();
    return load(media);
  };

  return (
    <div className="pr-shell relative flex h-dvh w-full flex-col overflow-hidden font-sans selection:bg-royal-500/30">

      {canOpenAdmin ? <AdminPanel
        activeTab={adminTab}
        onTabChange={setAdminTab}
        onClose={() => setAdminTab(null)}
        onViewUserGallery={handleViewUserGallery}
        onBillingReconciled={refreshReconciledGalleryBilling}
      /> : <WorkspaceSettingsDialog open={isAiSettingsOpen} onClose={() => setIsAiSettingsOpen(false)} />}

      <Gallery
        key={adminGalleryUser?.user_id || 'own-gallery'}
        onOpenComposer={openComposer}
        onViewerOpenChange={setIsViewerOpen}
        images={displayedMedia}
        currentFolderId={currentFolderId}
        onFolderSelect={setCurrentFolderId}
        selectedImageId={selectedImageId}
        onImageSelect={setSelectedImageId}
        onClear={handleClearHistory}
        onToggleHistory={() => { if (!adminGalleryUser) setIsHistoryOpen(open => !open); }}
        onUseAsReference={openInComposer(media => handleUseAsReference(media, galleryAttachment.current?.signal))}
        onRecreate={openInComposer(handleRecreate)}
        onRecoverVideo={handleRecoverVideo}
        onRecoverImage={handleRecoverImage}
        onGenerateVariation={handleGenerateVariation}
        onEditGenerate={async editConfig => {
          if (adminGalleryUser) throw new Error('This gallery is read-only.');
          return await handleGenerate(editConfig, true) as string[];
        }}
        onSaveCapturedFrame={handleSaveCapturedFrame}
        onCancelBrainstorm={handleCancelBrainstorm}
        brainstormReview={!adminGalleryUser && brainstormReview ? <BrainstormSampleReview key={brainstormReview.id}
          state={brainstormReview} sample={sample}
          onViewed={viewed => handleBrainstormSampleViewed(brainstormReview.id, viewed)}
          onApprove={() => handleApproveBrainstorm(brainstormReview.id)} onStop={() => handleCancelBrainstorm(brainstormReview.id)} /> : undefined}
        onDelete={handleDelete}
        onDeleteMultiple={handleDeleteMultiple}
        onToggleFavorite={handleToggleFavorite}
        onMove={handleMoveImages}
        onMoveFolder={handleMoveFolder}
        onDeleteFolder={handleDeleteFolder}
        isHistoryOpen={isHistoryOpen}
        toasts={toast.toasts}
        onDismissToast={toast.dismissToast}
        onDismissAllToasts={toast.dismissAll}
        userProfile={userProfile}
        onSignOut={handleSignOut}
        onOpenAdmin={canOpenAdmin ? setAdminTab : undefined}
        onOpenAiSettings={canOpenAdmin ? undefined : () => setIsAiSettingsOpen(true)}
        spendingStatus={spendingStatus}
        galleryOwner={adminGalleryUser}
        isReadOnly={!!adminGalleryUser}
        isGalleryLoading={adminGalleryUser ? isAdminGalleryLoading : isInitialGalleryLoading}
        isGalleryIndexLoading={adminGalleryUser ? isAdminGalleryLoading : isGalleryIndexLoading}
        galleryLoadError={adminGalleryUser ? adminGalleryError : galleryHistoryError}
        onExitAdminGallery={handleExitAdminGallery}
      />

      {!adminGalleryUser && (
        <Controls
          hidden={isViewerOpen}
          expanded={composer.expanded}
          focusRequest={composer.focusRequest}
          onExpandedChange={setComposerExpanded}
          config={config}
          isDraftLoading={isRecreateLoading}
          isReferenceLoading={referenceReads > 0}
          onClearDraft={cancelDraftReads}
          promptLoadVersion={promptLoadVersion}
          imageCostHistory={costSamples}
          onChange={setConfig}
          onGenerate={() => handleGenerate(config, false, showAcceptedGeneration)}
          onBrainstormGenerate={request => handleBrainstormGenerate(request, showAcceptedGeneration)}
          isBrainstormPreparing={isBrainstormPreparing}
          hasBrainstormSample={!!brainstormReview}
          onBrainstormContextChange={handleCheckBrainstorm}
          activeRequests={activeRequests}
          generationProgress={generationProgress}
          templates={templates}
          onSaveTemplate={handleSaveTemplate}
          onUpdateTemplate={handleUpdateTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          onSelectTemplate={template => { openComposer(); handleSelectTemplate(template); }}
        />
      )}

      <HistoryPanel
        images={historyImages}
        isOpen={!!historySource}
        onClose={() => setIsHistoryOpen(false)}
        onSelect={openInComposer(handleHistorySelect)}
      />

      {/* The open viewer covers the page; its waiting errors show once it closes. */}
      {!isViewerOpen && <ToastContainer toasts={toast.toasts} onDismiss={toast.dismissToast} onExpire={toast.expireToast} />}
    </div>
  );
}
