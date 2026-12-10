import type { GenerationConfig, VideoAspectRatio, VideoDuration, VideoQuality } from '../../types';
import { LOCAL_VIDEO_DURATIONS } from '../localModels/catalog.ts';

/** Wan 2.2 5B through ComfyUI on this computer: text-to-video, or
 * image-to-video from one start frame. Silent, 24 fps, 2–5 seconds. */
export const LOCAL_VIDEO_MODEL = 'local-video' as const;
export const LOCAL_VIDEO_ASPECT_RATIOS = ['16:9', '9:16', '1:1'] as const satisfies readonly VideoAspectRatio[];
export const LOCAL_VIDEO_QUALITIES = ['480p', '720p'] as const satisfies readonly VideoQuality[];
export const LOCAL_VIDEO_MAX_IMAGES = 1;

export interface LocalVideoRequestBody {
  videoModel: typeof LOCAL_VIDEO_MODEL;
  prompt: string;
  aspectRatio: typeof LOCAL_VIDEO_ASPECT_RATIOS[number];
  quality: typeof LOCAL_VIDEO_QUALITIES[number];
  duration: number;
  startImageUrl?: string;
}

export const getLocalVideoConfigError = (config: Pick<GenerationConfig, 'prompt' | 'referenceImages' | 'referenceVideos' | 'referenceAudios' | 'videoAspectRatio' | 'videoQuality' | 'videoDuration' | 'videoOperation'>): string | null => {
  if ((config.videoOperation || 'generate') !== 'generate') return 'Local video can only generate new clips.';
  if (!config.prompt.trim()) return 'Enter a prompt to generate a video.';
  if (config.referenceImages.length > LOCAL_VIDEO_MAX_IMAGES) return 'Local video uses at most one image, as the first frame.';
  if (config.referenceVideos?.length || config.referenceAudios?.length) return 'Local video does not use reference video or audio.';
  if (!LOCAL_VIDEO_ASPECT_RATIOS.includes(config.videoAspectRatio as never)) return 'Choose 16:9, 9:16 or 1:1 for local video.';
  if (!LOCAL_VIDEO_QUALITIES.includes(config.videoQuality as never)) return 'Choose 480p or 720p for local video.';
  if (!LOCAL_VIDEO_DURATIONS.includes(Number(config.videoDuration) as never)) return 'Choose a 2–5 second duration for local video.';
  return null;
};

/** Switch a draft to local video, keeping compatible settings. */
export const selectLocalVideo = (config: GenerationConfig): GenerationConfig => ({
  ...config,
  videoModel: LOCAL_VIDEO_MODEL,
  videoOperation: 'generate',
  happyWanOptions: undefined,
  h3MaxMode: undefined,
  h3MaxOptions: undefined,
  referenceImages: config.referenceImages.slice(0, LOCAL_VIDEO_MAX_IMAGES),
  referenceVideos: [],
  referenceAudios: [],
  videoAspectRatio: LOCAL_VIDEO_ASPECT_RATIOS.includes(config.videoAspectRatio as never) ? config.videoAspectRatio : '16:9',
  videoQuality: LOCAL_VIDEO_QUALITIES.includes(config.videoQuality as never) ? config.videoQuality : '480p',
  videoDuration: (LOCAL_VIDEO_DURATIONS.includes(Number(config.videoDuration) as never) ? Number(config.videoDuration) : 3) as VideoDuration,
});
