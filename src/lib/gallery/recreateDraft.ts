import type { FalSeedanceOptions, GeneratedMedia, GenerationConfig, ReferenceAudio, ReferenceImage, ReferenceVideo, SavedPerson, VideoAspectRatio, VideoOperation } from '../../types.js';
import { DEFAULT_VIDEO_MODEL, HAPPY_WAN_MODEL, getActiveImageModel, getActiveVideoModel, getPromptEnhancementTarget } from '../../types.js';
import { getRecreateOriginalPrompt, getRecreatePrompt } from '../prompts/promptHistory.js';
import { normalizeH3MaxDraft } from '../video/h3MaxConfig.js';
import { isSeedanceModel, seedanceDraftDuration } from '../video/seedance.js';
import { getImageOperation, resolveImageOperation } from '../images/imageOperation.js';
import { NANO_BANANA_3_MODEL } from '../images/nanoBanana3Model.js';
import { resolveHappyWanTier } from '../video/happyWan.js';
import { getMuseVideo2AspectRatios, MUSE_VIDEO_2_ENDPOINTS, MUSE_VIDEO_2_MODEL, MUSE_VIDEO_2_QUEUE_APP, type MuseVideo2Mode } from '../video/museVideo2.js';

const museModeByEndpoint = new Map<string, MuseVideo2Mode>(
  (Object.keys(MUSE_VIDEO_2_ENDPOINTS) as MuseVideo2Mode[]).map(mode => [MUSE_VIDEO_2_ENDPOINTS[mode], mode]),
);

/** An accepted child endpoint is more specific than a draft mode. Older or
 * interrupted saves can have it in only one of the model/queue fields. */
export function getSavedMuseVideo2Settings(
  saved: Pick<GeneratedMedia, 'providerModel' | 'falEndpoint' | 'falQueueEndpoint' | 'museVideo2Mode' | 'videoAspectRatio' | 'videoDuration' | 'videoOutputDuration'> & { videoModel?: string },
  columnModel?: string,
  columnRatio?: VideoAspectRatio,
) {
  const acceptedMode = museModeByEndpoint.get(saved.falEndpoint ?? '')
    ?? museModeByEndpoint.get(saved.providerModel ?? '')
    ?? museModeByEndpoint.get(saved.videoModel ?? '')
    ?? museModeByEndpoint.get(columnModel ?? '')
    ?? museModeByEndpoint.get(saved.falQueueEndpoint ?? '');
  const savedMode = saved.museVideo2Mode && Object.hasOwn(MUSE_VIDEO_2_ENDPOINTS, saved.museVideo2Mode)
    ? saved.museVideo2Mode : undefined;
  const isMuse = acceptedMode || saved.videoModel === MUSE_VIDEO_2_MODEL || columnModel === MUSE_VIDEO_2_MODEL
    || saved.providerModel === MUSE_VIDEO_2_MODEL || saved.videoModel === MUSE_VIDEO_2_QUEUE_APP
    || saved.falEndpoint === MUSE_VIDEO_2_QUEUE_APP || saved.falQueueEndpoint === MUSE_VIDEO_2_QUEUE_APP
    || saved.providerModel === MUSE_VIDEO_2_QUEUE_APP || columnModel === MUSE_VIDEO_2_QUEUE_APP
    || (!saved.videoModel && !columnModel && savedMode);
  if (!isMuse) return undefined;
  const mode = acceptedMode ?? savedMode ?? 'text_to_video';
  const ratios = getMuseVideo2AspectRatios(mode);
  // Only a missing field falls back to the legacy column. An explicit null
  // or empty ratio on a source-matching action means Auto.
  const ratio = saved.videoAspectRatio === undefined ? columnRatio : saved.videoAspectRatio;
  return {
    videoModel: MUSE_VIDEO_2_MODEL,
    museVideo2Mode: mode,
    videoOperation: 'generate',
    videoQuality: '720p',
    videoAspectRatio: ratio && ratios.includes(ratio) ? ratio : ratios[0],
    // Measured clip timing stays on the gallery item; requests use whole seconds.
    videoDuration: saved.videoDuration ?? (saved.videoOutputDuration ? Math.round(saved.videoOutputDuration) : 5),
    audioEnabled: true,
  } as const;
}

/** Keep only still-editable Seedance options; drop retired codec, bitrate, last-frame, task and seed flags. */
export const sanitizeFalSeedanceOptions = (options?: FalSeedanceOptions | null): FalSeedanceOptions | undefined => {
  if (!options) return undefined;
  const cleaned: FalSeedanceOptions = {
    ...(typeof options.draft === 'boolean' ? { draft: options.draft } : {}),
    ...(options.outputFormat === 'mp4' || options.outputFormat === 'mov' ? { outputFormat: options.outputFormat } : {}),
  };
  return Object.keys(cleaned).length ? cleaned : undefined;
};

const savedPhotoId = /^saved-person:([^:]+):(.+)$/;
const hasPixels = (ref: { data?: unknown } | null | undefined) => typeof ref?.data === 'string' && Boolean(ref.data.trim());

// A detail read renews private media, but may return only part of the card's
// snapshot. Match by ID, never by position. Prefer the complete list's order.
function mergeAttachments<T extends ReferenceImage | ReferenceVideo | ReferenceAudio>(card: T[] = [], detail: T[] = []): T[] {
  if (!card.length || card === detail) return detail;
  if (!detail.length) return card;
  const byId = new Map(card.map(ref => [ref.id, ref]));
  for (const ref of detail) {
    const known = byId.get(ref.id);
    if (!known) {
      byId.set(ref.id, ref);
      continue;
    }
    const merged = { ...known, ...ref };
    if ('data' in known && 'data' in merged && !hasPixels(merged)) {
      merged.data = known.data;
      merged.mimeType = known.mimeType;
    } else if ('url' in known && 'url' in merged && !merged.url?.trim()) {
      merged.url = known.url;
    }
    byId.set(ref.id, merged);
  }
  return byId.size === detail.length ? detail.map(ref => byId.get(ref.id)!) : [...byId.values()];
}

const mergeManifest = (card?: string[], detail?: string[]) => {
  if (!card?.length || card === detail) return detail ?? card;
  if (!detail?.length) return card;
  if (card.every(id => detail.includes(id))) return detail;
  return [...new Set([...card, ...detail])];
};

export const mergeRecreateMedia = (card: GeneratedMedia, detail: GeneratedMedia): GeneratedMedia => ({
  ...card,
  ...Object.fromEntries(Object.entries(detail).filter(([, value]) => value != null)),
  prompt: detail.prompt?.trim() || !card.prompt?.trim() ? detail.prompt ?? card.prompt : card.prompt,
  imageGenerationPrompt: detail.imageGenerationPrompt?.trim() ? detail.imageGenerationPrompt : card.imageGenerationPrompt,
  imageGenerationReferenceIds: mergeManifest(card.imageGenerationReferenceIds, detail.imageGenerationReferenceIds),
  videoReferenceImageIds: mergeManifest(card.videoReferenceImageIds, detail.videoReferenceImageIds),
  referenceImages: mergeAttachments(card.referenceImages, detail.referenceImages),
  referenceVideos: mergeAttachments(card.referenceVideos, detail.referenceVideos),
  referenceAudios: mergeAttachments(card.referenceAudios, detail.referenceAudios),
});

/** Look up only the people whose pixels are missing. Reserve exact matches
 * before assigning replacements so an earlier missing photo cannot consume a
 * later slot's exact photo. Never change a slot's identity, role, or position. */
export async function restoreRecreateReferences(
  refs: ReferenceImage[],
  loadPerson: (id: string) => Promise<SavedPerson>,
): Promise<ReferenceImage[]> {
  const people = new Map<string, number[]>();
  refs.forEach((ref, index) => {
    const match = !hasPixels(ref) && savedPhotoId.exec(ref.id);
    if (!match) return;
    const indices = people.get(match[1]);
    if (indices) indices.push(index);
    else people.set(match[1], [index]);
  });
  if (!people.size) return refs;
  const restored = [...refs];
  await Promise.all([...people].map(async ([personId, indices]) => {
    let person: SavedPerson;
    try { person = await loadPerson(personId); } catch { return; }
    if (person?.id !== personId || !Array.isArray(person.photos)) return;
    const used = new Set(refs.filter(hasPixels).map(ref => ref.data));
    const usedIds = new Set(refs.filter(hasPixels).map(ref => ref.id));
    const prefix = `saved-person:${personId}:`;
    const take = (i: number, exact: boolean) => {
      const photo = person.photos.find(p => hasPixels(p) && typeof p.id === 'string' && !used.has(p.data) && !usedIds.has(prefix + p.id)
        && (!exact || prefix + p.id === refs[i].id));
      if (!photo) return;
      used.add(photo.data);
      usedIds.add(prefix + photo.id);
      restored[i] = { ...refs[i], data: photo.data, mimeType: photo.mimeType || refs[i].mimeType };
    };
    indices.forEach(i => take(i, true));
    indices.forEach(i => { if (!hasPixels(restored[i])) take(i, false); });
  }));
  return restored;
}

/** Prompt indices bind to the saved slots, even when a detail read is partial. */
export function getVideoReferenceImages(media: GeneratedMedia): ReferenceImage[] {
  const available = media.referenceImages || [];
  const manifest = media.videoReferenceImageIds;
  if (!manifest?.length || (manifest.length === available.length && manifest.every((id, i) => available[i].id === id))) return available;
  return [
    ...manifest.map(id => available.find(ref => ref.id === id) || { id, data: '', mimeType: 'image/png' }),
    ...available.filter(ref => !manifest.includes(ref.id)),
  ];
}

export const createRecreateConfig = (media: GeneratedMedia, savedImageModel: GenerationConfig['imageModel']): GenerationConfig => {
  const imageModel = getActiveImageModel(savedImageModel);
  const provider = media.generationProvider === 'codex' ? undefined : media.generationProvider;
  const mode = media.mediaType === 'video' ? 'video' : 'image';
  const muse = mode === 'video' ? getSavedMuseVideo2Settings(media) : undefined;
  const videoModel = muse?.videoModel ?? getActiveVideoModel(media.videoModel);
  const operation: VideoOperation = media.videoOperation === 'reference_edit'
    ? ((media.referenceVideos?.length || 0) > 0 ? 'edit' : 'generate')
    : (media.videoOperation || 'generate');
  const evoH3 = videoModel === 'minimax-h3' && media.generationProvider === 'evolink';
  const duration = media.videoDuration ?? media.videoOutputDuration;
  const magi = mode === 'video' && videoModel === 'magi-2';
  const happyWan = mode === 'video' && videoModel === HAPPY_WAN_MODEL;
  const happyWanTier = happyWan ? resolveHappyWanTier(media.happyWanOptions, media.falEndpoint) : undefined;
  const happyWanOptions = happyWan
    ? media.happyWanOptions
      ? {
          ...media.happyWanOptions,
          enableSafetyChecker: false,
          ...(media.happyWanOptions.tier != null || happyWanTier === 'prime'
            ? { tier: happyWanTier }
            : {}),
        }
      : happyWanTier === 'prime'
        ? { enableSafetyChecker: false, tier: 'prime' as const }
        : { enableSafetyChecker: false }
    : undefined;
  const referenceImages = mode === 'video' ? getVideoReferenceImages(media) : [...(media.referenceImages || [])];
  if (mode === 'image') {
    for (const id of media.imageGenerationReferenceIds || []) {
      if (!referenceImages.some(ref => ref.id === id)) referenceImages.push({ id, data: '', mimeType: 'image/png' });
    }
  }
  // Nano Banana 3 submission uses its native mode. Without that field, use
  // the saved Action first and only infer an edit for older actionless rows.
  const nanoBanana3Options = mode === 'image' && imageModel === NANO_BANANA_3_MODEL && media.nanoBanana3Options?.mode == null
    ? { ...media.nanoBanana3Options, mode: getImageOperation({ imageOperation: media.imageOperation, referenceImages }) }
    : media.nanoBanana3Options;
  const imageOperation = mode === 'image' ? getImageOperation({ imageModel, imageOperation: media.imageOperation,
    seedreamOptions: media.seedreamOptions, nanoBanana3Options, referenceImages }) : 'generate';
  const draft: GenerationConfig = {
    prompt: getRecreatePrompt(media),
    originalPrompt: mode === 'image' ? getRecreateOriginalPrompt(media) : media.originalPrompt,
    promptPreparation: media.promptPreparation,
    youtubeSource: media.youtubeSource,
    count: 1,
    // A saved video stores its quality and ratio in these columns; the image
    // controls keep their defaults so switching to Image shows valid options.
    aspectRatio: mode === 'video' ? '1:1' : media.aspectRatio,
    resolution: mode === 'video' ? '1K' : media.resolution,
    imageModel,
    imageProvider: mode === 'image' && imageModel === media.imageModel ? provider : undefined,
    imageOperation,
    seedreamOptions: media.seedreamOptions,
    nanoBanana3Options,
    openaiImageOptions: media.openaiImageOptions,
    imagePromptCategory: media.imagePromptCategory,
    referenceImages,
    referenceVideos: media.referenceVideos || [],
    referenceAudios: media.referenceAudios || [],
    mode,
    videoModel,
    videoProvider: muse ? 'fal' : mode === 'video' && videoModel === (media.videoModel || DEFAULT_VIDEO_MODEL) ? provider : undefined,
    magi2Mode: magi ? media.magi2Mode ?? 'text_only' : undefined,
    ...(happyWanOptions ? { happyWanOptions } : {}),
    falSeedanceOptions: isSeedanceModel(videoModel) ? sanitizeFalSeedanceOptions(media.falSeedanceOptions) : undefined,
    h3MaxMode: videoModel === 'minimax-h3' ? media.h3MaxMode ?? (evoH3 ? 'text_to_video' : undefined) : undefined,
    h3MaxOptions: videoModel === 'minimax-h3' && !evoH3 ? media.h3MaxOptions : undefined,
    videoOperation: operation,
    videoAspectRatio: media.videoAspectRatio || (happyWan ? 'adaptive' : magi && media.magi2Mode === 'image_to_video' || evoH3 && media.h3MaxMode === 'reference_to_video' ? 'adaptive' : '16:9'),
    videoQuality: media.videoQuality || (magi || happyWan ? '1080p' : evoH3 ? '768p' : '720p'),
    videoDuration: mode === 'video' && isSeedanceModel(videoModel)
      ? (media.generationProvider === 'fal' && duration === -1 ? -1 : seedanceDraftDuration(videoModel, operation, duration ?? 5))
      : happyWan ? (operation === 'edit' ? -1 : media.videoDuration ?? 5)
      : media.videoDuration || (videoModel === 'gemini-omni-1.2-flash' ? 8 : 5),
    audioEnabled: mode === 'video' && isSeedanceModel(videoModel) && provider === 'fal' ? true : media.audioEnabled !== false,
    videoPromptExpansionMode: muse ? 'disabled' : media.videoPromptExpansionMode || 'balanced',
    ...muse,
  };
  // Generate must not show a stale mask or pass it to a later Enhance.
  if (mode === 'image' && imageOperation === 'generate') return resolveImageOperation(draft);
  // Prepared video prompts retain their original Revert target and model/ref
  // binding. Image recreations remain directly editable without Enhance.
  const restored = mode === 'video' && draft.videoModel === 'minimax-h3' && !evoH3 ? normalizeH3MaxDraft(draft) : draft;
  return {
    ...restored,
    ...(mode === 'video' && restored.originalPrompt != null ? getPromptEnhancementTarget(restored) : {}),
  };
};

/** Complete a lazy recreation without replacing edits made while it loaded. */
export const mergeRecreateHydration = (
  current: GenerationConfig,
  initial: GenerationConfig,
  hydrated: GenerationConfig,
): GenerationConfig => {
  if (current === initial) return hydrated;
  if (current.mode !== initial.mode || current.imageModel !== initial.imageModel
    || current.videoModel !== initial.videoModel || current.videoProvider !== initial.videoProvider
    || current.h3MaxMode !== initial.h3MaxMode || current.magi2Mode !== initial.magi2Mode
    || current.museVideo2Mode !== initial.museVideo2Mode) return current;
  if (initial.prompt.trim() && !current.prompt.trim()
    && current.referenceImages.length === 0
    && (current.referenceVideos?.length || 0) === 0
    && (current.referenceAudios?.length || 0) === 0) return current;
  const next = { ...current };
  const imagesChanged = current.referenceImages !== initial.referenceImages;
  // A restored person tag may now name another photo. Keep the card's stable
  // image bindings if an original slot was removed or reassigned.
  const bindingsChanged = current.mode === 'image' && imagesChanged
    && initial.referenceImages.some(ref => !current.referenceImages.includes(ref));
  for (const key of Object.keys(hydrated) as (keyof GenerationConfig)[]) {
    // Composer edits replace values immutably. Don't serialize entire photos
    // or restore a preparation label after the user has edited the text.
    if (current[key] !== initial[key]) continue;
    if (key === 'promptPreparation' && current.prompt !== initial.prompt) continue;
    if (bindingsChanged && (key === 'prompt' || key === 'originalPrompt')) continue;
    (next as unknown as Record<string, unknown>)[key] = hydrated[key];
  }
  if (imagesChanged) {
    // A new photo, reorder, removal or role change must not strand the other
    // slots without pixels. Only complete slots still present in this draft.
    current.referenceImages.forEach((ref, index) => {
      if (hasPixels(ref)) return;
      const before = initial.referenceImages.find(item => item.id === ref.id);
      if (!before || hasPixels(before)) return;
      const loaded = hydrated.referenceImages.find(item => item.id === ref.id);
      if (!loaded || !hasPixels(loaded)) return;
      if (next.referenceImages === current.referenceImages) next.referenceImages = current.referenceImages.slice();
      next.referenceImages[index] = ref === before ? loaded : { ...ref, data: loaded.data, mimeType: loaded.mimeType };
    });
  }
  return next.mode === 'image' && next.imageOperation === 'generate' ? resolveImageOperation(next) : next;
};

/** Variation rewrites the prompt and starts an image generation; there is no video variation path. */
export const canGenerateVariation = (media: GeneratedMedia): boolean => media.mediaType !== 'video';
