import type { GenerationConfig } from '../../types';
import { isFalSeedanceModel, FAL_SEEDANCE_QUALITIES, falSeedanceLimits, falSeedanceDurationError, falSeedanceReferenceError, falSeedanceReferenceDurationError, isFalSeedanceMime } from './falSeedance25';
import { isSeedanceModel, seedanceConfigError, seedanceMode, type SeedanceMode } from './seedance';
import { getSeedanceFrameError } from './seedanceFrames';
import { seedanceProviderError } from './seedanceProviders';
import { getOmniConfigError, OMNI_MODEL } from './omniFlash';
import { isMagi2PublicUrl as isPublicMediaUrl, MAGI2_MODEL } from './magi2';
import { getMagi2Error, isWorkspaceMediaUrl } from './magi2Config';
import { getMuseVideo2ConfigError, MUSE_VIDEO_2_MODEL } from './museVideo2';
import { getHappyWanConfigError, HAPPY_WAN_MODEL } from './happyWan';
import { getEvoH3MaxError } from './evoH3MaxConfig';
import { getH3MaxConfigError } from './h3MaxConfig';

function falSeedanceDraftError(config: GenerationConfig, mode: SeedanceMode) {
  const images = config.referenceImages, videos = config.referenceVideos || [], audios = config.referenceAudios || [];
  const model = config.videoModel;
  if (!isFalSeedanceModel(model)) return 'Unsupported video model.';
  const caps = falSeedanceLimits(model);
  if (config.videoOperation === 'upscale' || config.videoOperation === 'reference_edit') return 'Choose a supported Seedance action.';
  if (mode === 'text_only' && !config.prompt.trim()) return 'Enter a prompt to generate a video.';
  if (!FAL_SEEDANCE_QUALITIES.some(value => value === config.videoQuality)) return 'Choose a fal Seedance output quality.';
  if (images.some(image => !isFalSeedanceMime('images', image.mimeType))) return 'Choose a JPEG, PNG, WebP, BMP, TIFF, GIF, HEIC or HEIF image.';
  if (videos.some(video => !isFalSeedanceMime('videos', video.mimeType) || (video.size || 0) > caps.videoMB * 1024 ** 2)) return `Reference videos must be MP4 or MOV files up to ${caps.videoMB} MB.`;
  if (audios.some(audio => !isFalSeedanceMime('audios', audio.mimeType) || (audio.size || 0) > caps.audioMB * 1024 ** 2)) return `Reference audio must be MP3 or WAV files up to ${caps.audioMB} MB.`;
  return getSeedanceFrameError(images, videos.length, audios.length, config.videoOperation)
    || falSeedanceDurationError(mode, config.videoDuration, model)
    || falSeedanceReferenceError(mode, images.length, videos.length, audios.length, model)
    || falSeedanceReferenceDurationError(mode, 'video', videos.map(video => video.duration), model)
    || falSeedanceReferenceDurationError(mode, 'audio', audios.map(audio => audio.duration), model);
}

/** Desktop object URLs are local until the sidecar uploads them. Only public URLs reach fal. */
function museVideo2DraftError(config: GenerationConfig): string | null {
  if (config.videoProvider && config.videoProvider !== 'fal') return 'Muse Video 2 is available only on fal.ai.';
  const error = getMuseVideo2ConfigError(config);
  if (error) return error;
  const validUrl = (value: string) => /^(?:blob:|data:)/i.test(value) || isPublicMediaUrl(value) || isWorkspaceMediaUrl(value);
  for (const [index, image] of (config.referenceImages || []).entries()) {
    const data = image.data;
    // Raw base64 is also a valid draft image.
    if (!data?.trim() || (/^[a-z][a-z\d+.-]*:/i.test(data) && !validUrl(data))) return `Attach a file or use a public HTTPS URL for Image ${index + 1}.`;
  }
  for (const [kind, clips] of [['Video', config.referenceVideos], ['Audio', config.referenceAudios]] as const) {
    if (!clips) continue;
    for (const [index, clip] of clips.entries()) {
      if (!clip.url || !validUrl(clip.url)) return `Attach a file or use a public HTTPS URL for ${kind} ${index + 1}.`;
    }
  }
  return null;
}

/** The same validation guards the visible composer and every submission entry point. */
export function videoDraftError(config: GenerationConfig): string | null | undefined {
  const model = config.videoModel;
  if (model === MAGI2_MODEL) return getMagi2Error(config);
  if (model === OMNI_MODEL) return getOmniConfigError(config);
  if (model === HAPPY_WAN_MODEL) return getHappyWanConfigError(config);
  if (model === MUSE_VIDEO_2_MODEL) return museVideo2DraftError(config);
  if (model === 'minimax-h3') return config.videoProvider === 'evolink' ? getEvoH3MaxError(config) : getH3MaxConfigError(config);
  if (!isSeedanceModel(model)) return 'Unsupported video model.';
  const images = config.referenceImages, videos = config.referenceVideos || [], audios = config.referenceAudios || [];
  const mode = seedanceMode(images, videos, audios, config.videoOperation);
  if (config.videoProvider === 'fal') return falSeedanceDraftError(config, mode);
  if (!config.prompt.trim()) return 'Enter a prompt to generate a video.';
  if (config.videoProvider === 'openrouter') return seedanceProviderError('openrouter', {
    videoModel: model, mode, duration: config.videoDuration, quality: config.videoQuality, aspectRatio: config.videoAspectRatio,
    referenceEditMode: config.videoOperation === 'reference_edit', imageUrls: images.map(ref => ref.data),
    videoUrls: videos.map(ref => ref.url), audioUrls: audios.map(ref => ref.url),
  });
  return seedanceConfigError(config);
}
