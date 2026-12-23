/**
 * Happy Wan (Alibaba Wan 4.0) on fal (Standard & Prime tiers). Contracts verified 2026-12-08 against:
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/text-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/image-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/reference-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/edit-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/extend-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/prime/text-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/prime/image-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/prime/reference-to-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/prime/edit-video
 * https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=alibaba/happy-wan/prime/extend-video
 */
import type { GenerationConfig, ReferenceAudio, ReferenceImage, ReferenceVideo, VideoCost, VideoOperation, VideoQuality } from '../../types.js';
import { mapUnquotedPrompt, resolveStableImageReferences } from '../references/referenceTokens.js';
import { exceedsCharacterLimit } from './providerTextLimits.js';

export const HAPPY_WAN_MODEL = 'happy-wan' as const;
export const HAPPY_WAN_LABEL = 'Happy Wan';
export const HAPPY_WAN_PRIME_LABEL = 'Happy Wan Prime';
/** fal serves status/result for every route from the parent queue app. */
export const HAPPY_WAN_QUEUE_APP = 'alibaba/happy-wan';

export type HappyWanMode = 'text_to_video' | 'image_to_video' | 'reference_to_video' | 'edit' | 'extend';
export type HappyWanTier = 'standard' | 'prime';

/** Composer options, Standard first (default). */
export const HAPPY_WAN_TIERS: { label: string; value: HappyWanTier }[] = [
  { label: 'Standard', value: 'standard' },
  { label: 'Prime', value: 'prime' },
];

export const HAPPY_WAN_ENDPOINTS: Record<HappyWanMode, string> = {
  text_to_video: 'alibaba/happy-wan/text-to-video',
  image_to_video: 'alibaba/happy-wan/image-to-video',
  reference_to_video: 'alibaba/happy-wan/reference-to-video',
  edit: 'alibaba/happy-wan/edit-video',
  extend: 'alibaba/happy-wan/extend-video',
};

export const HAPPY_WAN_PRIME_ENDPOINTS: Record<HappyWanMode, string> = {
  text_to_video: 'alibaba/happy-wan/prime/text-to-video',
  image_to_video: 'alibaba/happy-wan/prime/image-to-video',
  reference_to_video: 'alibaba/happy-wan/prime/reference-to-video',
  edit: 'alibaba/happy-wan/prime/edit-video',
  extend: 'alibaba/happy-wan/prime/extend-video',
};

/** All ten endpoint ids (standard then Prime) for allow-lists. */
export const HAPPY_WAN_ALL_ENDPOINTS: readonly string[] = [
  ...Object.values(HAPPY_WAN_ENDPOINTS),
  ...Object.values(HAPPY_WAN_PRIME_ENDPOINTS),
];

export const getHappyWanEndpoint = (mode: HappyWanMode, tier: HappyWanTier = 'standard'): string =>
  tier === 'prime' ? HAPPY_WAN_PRIME_ENDPOINTS[mode] : HAPPY_WAN_ENDPOINTS[mode];

const ENDPOINT_LOOKUP = new Map<string, { mode: HappyWanMode; tier: HappyWanTier }>([
  ...(Object.entries(HAPPY_WAN_ENDPOINTS) as [HappyWanMode, string][]).map(
    ([mode, endpoint]): [string, { mode: HappyWanMode; tier: HappyWanTier }] => [endpoint, { mode, tier: 'standard' }],
  ),
  ...(Object.entries(HAPPY_WAN_PRIME_ENDPOINTS) as [HappyWanMode, string][]).map(
    ([mode, endpoint]): [string, { mode: HappyWanMode; tier: HappyWanTier }] => [endpoint, { mode, tier: 'prime' }],
  ),
]);

/** Mode and tier of a saved fal endpoint id; undefined for anything that is not one of the ten. */
export const parseHappyWanEndpoint = (endpoint: unknown): { mode: HappyWanMode; tier: HappyWanTier } | undefined => {
  if (typeof endpoint !== 'string') return undefined;
  const match = ENDPOINT_LOOKUP.get(endpoint);
  return match ? { ...match } : undefined;
};

export const HAPPY_WAN_MODE_LABELS: Record<HappyWanMode, string> = {
  text_to_video: 'Text to video',
  image_to_video: 'Image to video',
  reference_to_video: 'Reference to video',
  edit: 'Video edit',
  extend: 'Extend',
};

/** Happy Wan uses the shared Action menu; Generate picks text/image/reference input by attachments. */
export const HAPPY_WAN_OPERATIONS: { label: string; value: VideoOperation }[] = [
  { label: 'Generate', value: 'generate' },
  { label: 'Edit', value: 'edit' },
  { label: 'Extend', value: 'extend' },
];

export const HAPPY_WAN_ASPECT_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;
export type HappyWanAspectRatio = typeof HAPPY_WAN_ASPECT_RATIOS[number];
export const HAPPY_WAN_QUALITIES: VideoQuality[] = ['480p', '720p', '1080p'];
export const HAPPY_WAN_DURATION = { min: 2, max: 45, default: 5, auto: -1 } as const;
export const HAPPY_WAN_LIMITS = {
  referenceImages: 50,
  referenceVideos: 10,
  extraReferenceVideos: 9,
  referenceAudios: 10,
  clipMinSeconds: 2,
  clipMaxSeconds: 45,
  totalVideoSeconds: 45,
  totalAudioSeconds: 45,
  videoMinFps: 24,
  videoMaxFps: 60,
  videoMaxMB: 100,
  audioMaxMB: 15,
  prompt: 20000,
} as const;

// fal list prices per second, charged at the output resolution (output + billed input video seconds).
// Prime input video is billed at 60% of the output rate. Audio, frames and reference images are free.
export const HAPPY_WAN_PRICING: Record<HappyWanTier, {
  output: Record<'480p' | '720p' | '1080p', number>;
  inputVideo: Record<'480p' | '720p' | '1080p', number>;
}> = {
  standard: {
    output: { '480p': 0.05, '720p': 0.10, '1080p': 0.20 },
    inputVideo: { '480p': 0.05, '720p': 0.10, '1080p': 0.20 },
  },
  prime: {
    output: { '480p': 0.068, '720p': 0.14, '1080p': 0.28 },
    inputVideo: { '480p': 0.0408, '720p': 0.084, '1080p': 0.168 },
  },
};

export interface HappyWanOptions {
  enableSafetyChecker: boolean;
  tier: HappyWanTier;
}
export const DEFAULT_HAPPY_WAN_OPTIONS: HappyWanOptions = { enableSafetyChecker: false, tier: 'standard' };

/** 'prime' only for the exact string 'prime'; anything else (undefined, unknown) is 'standard'. */
export const getHappyWanTier = (options?: Partial<HappyWanOptions> | null): HappyWanTier =>
  options?.tier === 'prime' ? 'prime' : 'standard';

/** Tier of a saved Happy Wan item: a valid saved tier wins, then the tier of its fal endpoint, then Standard. */
export const resolveHappyWanTier = (
  options: { tier?: unknown } | null | undefined,
  falEndpoint?: string | null,
): HappyWanTier =>
  options?.tier === 'prime' || options?.tier === 'standard'
    ? options.tier
    : parseHappyWanEndpoint(falEndpoint)?.tier ?? 'standard';

export const getHappyWanLabel = (tier: HappyWanTier = 'standard'): string =>
  tier === 'prime' ? HAPPY_WAN_PRIME_LABEL : HAPPY_WAN_LABEL;

/** WAV/MP3 audio and MP4/MOV video MIME checks for attachments. */
export const HAPPY_WAN_CLIP_MIME = {
  video: /^video\/(?:mp4|quicktime|mov)$/i,
  audio: /^audio\/(?:mpeg|mp3|wav|wave|x-wav|vnd\.wave)$/i,
} as const;

type HappyWanConfig = Pick<GenerationConfig, 'videoOperation' | 'videoQuality' | 'videoDuration' | 'videoAspectRatio' | 'referenceImages' | 'referenceVideos'>
  & Partial<Pick<GenerationConfig, 'referenceAudios' | 'prompt' | 'audioEnabled' | 'happyWanOptions'>>;

export const isHappyWanQuality = (quality: unknown): quality is '480p' | '720p' | '1080p' =>
  HAPPY_WAN_QUALITIES.includes(quality as VideoQuality);

export const getHappyWanFrames = (images: ReferenceImage[]) => ({
  start: images.find(image => image.isFirstFrame),
  end: images.find(image => image.isLastFrame),
});

/** Generate is text, start/end-frame or reference input, chosen only by attachments. */
export const getHappyWanMode = (
  config: Pick<HappyWanConfig, 'videoOperation' | 'referenceImages' | 'referenceVideos' | 'referenceAudios'>,
): HappyWanMode => {
  const operation = config.videoOperation || 'generate';
  if (operation === 'edit' || operation === 'extend') return operation;
  const images = config.referenceImages || [];
  if (images.some(image => image.isFirstFrame || image.isLastFrame)) return 'image_to_video';
  return images.length || config.referenceVideos?.length || config.referenceAudios?.length
    ? 'reference_to_video'
    : 'text_to_video';
};

/** Composer attachment capacity for the selected action (Generate/Edit/Extend all allow 50 images, 10 videos, 10 audio). */
export const getHappyWanLimits = (_operation?: VideoOperation): { images: number; videos: number; audios: number } => ({
  images: HAPPY_WAN_LIMITS.referenceImages,
  videos: HAPPY_WAN_LIMITS.referenceVideos,
  audios: HAPPY_WAN_LIMITS.referenceAudios,
});

const DURATION_OPTIONS: number[] = [
  HAPPY_WAN_DURATION.auto,
  ...Array.from({ length: HAPPY_WAN_DURATION.max - HAPPY_WAN_DURATION.min + 1 }, (_, index) => HAPPY_WAN_DURATION.min + index),
];

/** [] for edit (follows source); otherwise [-1 (Auto), 2, 3, …, 45]. */
export const getHappyWanDurationOptions = (mode: HappyWanMode): number[] =>
  mode === 'edit' ? [] : [...DURATION_OPTIONS];

/** -1 for edit; keeps -1/valid integers; clamps other positive numbers into 2–45; anything else → 5. */
export const normalizeHappyWanDuration = (mode: HappyWanMode, current: number): number => {
  if (mode === 'edit') return HAPPY_WAN_DURATION.auto;
  if (current === HAPPY_WAN_DURATION.auto) return HAPPY_WAN_DURATION.auto;
  if (Number.isFinite(current) && current > 0) {
    return Math.max(HAPPY_WAN_DURATION.min, Math.min(HAPPY_WAN_DURATION.max, Math.round(current)));
  }
  return HAPPY_WAN_DURATION.default;
};

const clipMimeMatches = (mime: string | undefined, pattern: RegExp): boolean =>
  !mime || pattern.test(mime.split(';', 1)[0].trim());

/** Browser-side validation before upload or billing; the server repeats the schema checks. */
export const getHappyWanConfigError = (config: HappyWanConfig): string | null => {
  if (config.videoOperation && !['generate', 'edit', 'extend'].includes(config.videoOperation)) {
    return 'Happy Wan supports Generate, Edit, and Extend.';
  }
  const rawTier = config.happyWanOptions?.tier;
  if (rawTier !== undefined && rawTier !== 'standard' && rawTier !== 'prime') {
    return 'Choose Standard or Prime for Happy Wan.';
  }
  const mode = getHappyWanMode(config);
  const images = config.referenceImages || [];
  const videos = config.referenceVideos || [];
  const audios = config.referenceAudios || [];

  if (!isHappyWanQuality(config.videoQuality)) {
    return `Choose ${HAPPY_WAN_QUALITIES.join(', ')} for Happy Wan ${HAPPY_WAN_MODE_LABELS[mode]}.`;
  }

  if (mode === 'text_to_video' || mode === 'image_to_video' || mode === 'reference_to_video') {
    if (!HAPPY_WAN_ASPECT_RATIOS.includes(config.videoAspectRatio as HappyWanAspectRatio)) {
      return `Happy Wan supports ${HAPPY_WAN_ASPECT_RATIOS.join(', ')}.`;
    }
    const duration = Number(config.videoDuration);
    if (duration !== HAPPY_WAN_DURATION.auto && (!Number.isInteger(duration) || duration < HAPPY_WAN_DURATION.min || duration > HAPPY_WAN_DURATION.max)) {
      return 'Choose 2–45 seconds, or Auto.';
    }
  }

  if (mode === 'image_to_video') {
    if (videos.length || audios.length) {
      return 'Image to video uses a start image, an end image, or both only. Remove the videos and audio or clear the frame roles.';
    }
    if (images.some(image => !image.isFirstFrame && !image.isLastFrame)) {
      return 'With frame roles set, every image must be the start or end frame. Clear the frame roles to use images as references.';
    }
    if (images.some(image => image.isFirstFrame && image.isLastFrame)) {
      return 'A single image cannot be both the start and end frame.';
    }
    if (images.filter(image => image.isFirstFrame).length > 1) {
      return 'Choose at most one start frame.';
    }
    if (images.filter(image => image.isLastFrame).length > 1) {
      return 'Choose at most one end frame.';
    }
  }

  if (mode === 'reference_to_video') {
    if (images.length > HAPPY_WAN_LIMITS.referenceImages) {
      return `Use up to ${HAPPY_WAN_LIMITS.referenceImages} reference images.`;
    }
    if (videos.length > HAPPY_WAN_LIMITS.referenceVideos) {
      return `Use up to ${HAPPY_WAN_LIMITS.referenceVideos} reference videos.`;
    }
    if (audios.length > HAPPY_WAN_LIMITS.referenceAudios) {
      return `Use up to ${HAPPY_WAN_LIMITS.referenceAudios} reference audio clips.`;
    }
  }

  if (mode === 'edit' || mode === 'extend') {
    if (videos.length < 1) {
      return `${HAPPY_WAN_MODE_LABELS[mode]} needs a source video.`;
    }
    if (videos.length - 1 > HAPPY_WAN_LIMITS.extraReferenceVideos) {
      return `${HAPPY_WAN_MODE_LABELS[mode]} accepts a source video plus up to ${HAPPY_WAN_LIMITS.extraReferenceVideos} extra reference videos.`;
    }
    if (images.length > HAPPY_WAN_LIMITS.referenceImages) {
      return `Use up to ${HAPPY_WAN_LIMITS.referenceImages} reference images.`;
    }
    if (audios.length > HAPPY_WAN_LIMITS.referenceAudios) {
      return `Use up to ${HAPPY_WAN_LIMITS.referenceAudios} reference audio clips.`;
    }
    if (images.some(image => image.isFirstFrame || image.isLastFrame)) {
      return `${HAPPY_WAN_MODE_LABELS[mode]} does not use frame roles. Clear the frame roles to use images as references.`;
    }
    if (mode === 'extend') {
      const duration = Number(config.videoDuration);
      if (duration !== HAPPY_WAN_DURATION.auto && (!Number.isInteger(duration) || duration < HAPPY_WAN_DURATION.min || duration > HAPPY_WAN_DURATION.max)) {
        return 'Extend adds 2–45 seconds, or Auto.';
      }
    }
  }

  let totalVideoSeconds = 0;
  for (const video of videos) {
    if (!clipMimeMatches(video.mimeType, HAPPY_WAN_CLIP_MIME.video)) {
      return 'Happy Wan reference videos must be MP4 or MOV.';
    }
    if (video.size != null && (!Number.isFinite(video.size) || video.size <= 0 || video.size > HAPPY_WAN_LIMITS.videoMaxMB * 1024 * 1024)) {
      return `Each reference video must be ${HAPPY_WAN_LIMITS.videoMaxMB} MB or smaller.`;
    }
    if (video.duration != null) {
      if (!Number.isFinite(video.duration) || video.duration < HAPPY_WAN_LIMITS.clipMinSeconds || video.duration > HAPPY_WAN_LIMITS.clipMaxSeconds) {
        return `Each reference video must be ${HAPPY_WAN_LIMITS.clipMinSeconds}–${HAPPY_WAN_LIMITS.clipMaxSeconds} seconds.`;
      }
      totalVideoSeconds += video.duration;
    }
  }
  if (totalVideoSeconds > HAPPY_WAN_LIMITS.totalVideoSeconds) {
    return `Reference videos must total at most ${HAPPY_WAN_LIMITS.totalVideoSeconds} seconds.`;
  }

  let totalAudioSeconds = 0;
  for (const audio of audios) {
    if (!clipMimeMatches(audio.mimeType, HAPPY_WAN_CLIP_MIME.audio)) {
      return 'Happy Wan reference audio must be WAV or MP3.';
    }
    if (audio.size != null && (!Number.isFinite(audio.size) || audio.size <= 0 || audio.size > HAPPY_WAN_LIMITS.audioMaxMB * 1024 * 1024)) {
      return `Each reference audio clip must be ${HAPPY_WAN_LIMITS.audioMaxMB} MB or smaller.`;
    }
    if (audio.duration != null) {
      if (!Number.isFinite(audio.duration) || audio.duration < HAPPY_WAN_LIMITS.clipMinSeconds || audio.duration > HAPPY_WAN_LIMITS.clipMaxSeconds) {
        return `Each reference audio clip must be ${HAPPY_WAN_LIMITS.clipMinSeconds}–${HAPPY_WAN_LIMITS.clipMaxSeconds} seconds.`;
      }
      totalAudioSeconds += audio.duration;
    }
  }
  if (totalAudioSeconds > HAPPY_WAN_LIMITS.totalAudioSeconds) {
    return `Reference audio clips must total at most ${HAPPY_WAN_LIMITS.totalAudioSeconds} seconds.`;
  }

  if (!config.prompt?.trim()) return 'Enter a prompt for Happy Wan.';
  if (exceedsCharacterLimit(config.prompt || '', HAPPY_WAN_LIMITS.prompt)) {
    return 'Prompt must not exceed 20,000 characters.';
  }
  return null;
};

/** Published per-second estimate incl. billed input video; null when a needed length is unknown (Auto, unmeasured clip). */
export const estimateHappyWanCost = (config: HappyWanConfig): VideoCost | null => {
  if (!isHappyWanQuality(config.videoQuality)) return null;
  const mode = getHappyWanMode(config);
  const tier = getHappyWanTier(config.happyWanOptions);
  const pricing = HAPPY_WAN_PRICING[tier];
  const videos = config.referenceVideos || [];

  const positiveDuration = (value?: number): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

  let outputSeconds: number | null;
  if (mode === 'edit') {
    outputSeconds = positiveDuration(videos[0]?.duration);
  } else {
    const duration = Number(config.videoDuration);
    outputSeconds = Number.isInteger(duration) && duration >= HAPPY_WAN_DURATION.min && duration <= HAPPY_WAN_DURATION.max ? duration : null;
  }
  if (outputSeconds == null) return null;

  let billedInputSeconds = 0;
  if (mode === 'reference_to_video' || mode === 'edit' || mode === 'extend') {
    if ((mode === 'edit' || mode === 'extend') && videos.length < 1) return null;
    for (const video of videos) {
      const duration = positiveDuration(video.duration);
      if (duration == null) return null;
      billedInputSeconds += duration;
    }
  }

  const usd = pricing.output[config.videoQuality] * outputSeconds + pricing.inputVideo[config.videoQuality] * billedInputSeconds;
  return { usd: Math.round(usd * 1e4) / 1e4, source: 'published_estimate' };
};

const imagePersonId = (ref: ReferenceImage): number | undefined => {
  if (ref.isFirstFrame || ref.isLastFrame) return undefined;
  if (Number.isInteger(ref.personId) && ref.personId! > 0 && ref.personId! <= 9999) return ref.personId;
  return ref.isSubjectImage ? 1 : ref.isSecondPerson ? 2 : undefined;
};

/** Rewrite editor tags to fal's Image N / Video N / Audio N addressing (frames in image_to_video). */
export const normalizeHappyWanPrompt = (
  prompt: string,
  mode: HappyWanMode,
  images: ReferenceImage[],
  _videos?: ReferenceVideo[],
  _audios?: ReferenceAudio[],
): string => {
  const indexed = mode === 'reference_to_video' || mode === 'edit' || mode === 'extend';
  const imageByIndex = (index: number): string => {
    if (indexed) return `Image ${index + 1}`;
    if (mode === 'image_to_video') return images[index]?.isLastFrame ? 'the last frame' : 'the first frame';
    return 'the image';
  };
  const stableImage = (token: string, encodedId?: string): string => {
    if (encodedId == null) return 'the image';
    try { decodeURIComponent(encodedId); } catch { return token; }
    try {
      const resolved = resolveStableImageReferences(token, images);
      const index = Number(resolved.slice('image '.length)) - 1;
      return Number.isInteger(index) && index >= 0 ? imageByIndex(index) : 'the image';
    } catch {
      return 'the image';
    }
  };
  const video = (raw?: string): string => {
    const number = Math.max(1, Number(raw || 1));
    return indexed ? `Video ${number}` : 'the video';
  };
  const audio = (raw?: string): string => {
    const number = Math.max(1, Number(raw || 1));
    return indexed ? `Audio ${number}` : 'the audio';
  };
  const person = (id: number): string => {
    const refs = images.flatMap((ref, index) => imagePersonId(ref) === id ? [index] : []);
    if (!refs.length) return id === 1 ? 'the main person' : `person ${id}`;
    if (indexed) return `the person shown in ${refs.map(index => `Image ${index + 1}`).join(' and ')}`;
    return 'the person in the frame';
  };

  return mapUnquotedPrompt(prompt, text => text
    .replace(/\\_/g, '_')
    .replace(/@REFERENCE\[([^\]\n]*)\]|@MISSING_IMAGE_\d+\b/gi, (token, encodedId) => stableImage(token, encodedId))
    .replace(/[@#](?:REF[_ ]?)?IMAGE[_ ]?(\d+)\b/gi, (_match, number) => imageByIndex(Math.max(0, Number(number) - 1)))
    .replace(/[@#]FIRST[_ ]?FRAME\b/gi, 'the first frame')
    .replace(/[@#]LAST[_ ]?FRAME\b/gi, 'the last frame')
    .replace(/[@#]VIDEO(?:[_ ]?(\d+))?\b/gi, (_match, number) => video(number))
    .replace(/[@#]AUDIO(?:[_ ]?(\d+))?\b/gi, (_match, number) => audio(number))
    .replace(/@MAIN[_ ]?PERSON\b|(?<!\w)@ME\b(?!\.\w)/gi, () => person(1))
    .replace(/@SECOND[_ ]?PERSON\b/gi, () => person(2))
    .replace(/@PERSON[_ ]?(\d+)\b/gi, (_match, number) => person(Number(number)))
    .replace(/[ \t]+/g, ' '),
  ).trim();
};

/** Client → server body (camelCase). The server never trusts it: buildHappyWanInput whitelists every field. */
export type HappyWanRequestBody = {
  mode: HappyWanMode;
  tier?: HappyWanTier;
  prompt: string;
  resolution: string;
  aspectRatio?: string;
  duration?: number | null;
  audio?: boolean;
  enableSafetyChecker?: boolean;
  startImageUrl?: string;
  endImageUrl?: string;
  videoUrl?: string;
  imageUrls?: string[];
  videoUrls?: string[];
  audioUrls?: string[];
};

const httpsUrl = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.length > 4000) throw new Error(`${label} must be an HTTPS URL.`);
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${label} must be an HTTPS URL.`); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error(`${label} must be an HTTPS URL.`);
  return value;
};

const urlList = (value: unknown, label: string, max: number): string[] => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error(`Use up to ${max} ${label}.`);
  return value.map((item, index) => httpsUrl(item, `${label} ${index + 1}`));
};

const booleanOption = (value: unknown, defaultValue: boolean, label: string): boolean => {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') throw new Error(`${label} must be a boolean.`);
  return value;
};

const parseDuration = (value: unknown): number | null => {
  if (value === undefined || value === null || value === HAPPY_WAN_DURATION.auto) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < HAPPY_WAN_DURATION.min || value > HAPPY_WAN_DURATION.max) {
    throw new Error(`Duration must be ${HAPPY_WAN_DURATION.min}–${HAPPY_WAN_DURATION.max} seconds or Auto.`);
  }
  return value;
};

/** Server admission: map the whitelisted body onto the exact fal schema; throws Error with a user-facing message. */
export const buildHappyWanInput = (
  body: HappyWanRequestBody,
): { endpoint: string; mode: HappyWanMode; tier: HappyWanTier; input: Record<string, unknown> } => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid Happy Wan request.');
  const mode = body.mode;
  if (!Object.prototype.hasOwnProperty.call(HAPPY_WAN_ENDPOINTS, mode)) throw new Error('Unsupported Happy Wan action.');
  const rawTier: unknown = body.tier;
  if (rawTier !== undefined && rawTier !== 'standard' && rawTier !== 'prime') {
    throw new Error('Choose Standard or Prime for Happy Wan.');
  }
  const tier: HappyWanTier = rawTier === 'prime' ? 'prime' : 'standard';
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || exceedsCharacterLimit(body.prompt, HAPPY_WAN_LIMITS.prompt)) {
    throw new Error('Prompt must contain 1–20,000 characters.');
  }
  const resolution = typeof body.resolution === 'string' ? body.resolution.toLowerCase() : '';
  if (!isHappyWanQuality(resolution)) {
    throw new Error(`Resolution must be ${HAPPY_WAN_QUALITIES.join(', ')}.`);
  }
  const audio = booleanOption(body.audio, true, 'audio');
  const enable_safety_checker = booleanOption(body.enableSafetyChecker, DEFAULT_HAPPY_WAN_OPTIONS.enableSafetyChecker, 'enableSafetyChecker');

  const input: Record<string, unknown> = {
    prompt: body.prompt,
    resolution,
    audio,
    enable_safety_checker,
  };

  if (mode === 'text_to_video' || mode === 'image_to_video' || mode === 'reference_to_video') {
    const aspectRatio = body.aspectRatio ?? 'adaptive';
    if (!HAPPY_WAN_ASPECT_RATIOS.includes(aspectRatio as HappyWanAspectRatio)) {
      throw new Error(`Aspect ratio must be ${HAPPY_WAN_ASPECT_RATIOS.join(', ')}.`);
    }
    input.aspect_ratio = aspectRatio;
    input.duration = parseDuration(body.duration);
  }

  if (mode === 'text_to_video') {
    if (
      body.startImageUrl != null || body.endImageUrl != null || body.videoUrl != null
      || body.imageUrls != null || body.videoUrls != null || body.audioUrls != null
    ) {
      throw new Error('Text to video does not take media.');
    }
  } else if (mode === 'image_to_video') {
    if (body.videoUrl != null || body.imageUrls != null || body.videoUrls != null || body.audioUrls != null) {
      throw new Error('Image to video accepts only start and/or end frames.');
    }
    const start = body.startImageUrl != null ? httpsUrl(body.startImageUrl, 'Start image') : undefined;
    const end = body.endImageUrl != null ? httpsUrl(body.endImageUrl, 'End image') : undefined;
    if (!start && !end) throw new Error('Image to video needs a start image, an end image, or both.');
    if (start) input.start_image_url = start;
    if (end) input.end_image_url = end;
  } else if (mode === 'reference_to_video') {
    if (body.startImageUrl != null || body.endImageUrl != null || body.videoUrl != null) {
      throw new Error('Reference to video does not take frame URLs or a source video_url.');
    }
    const images = urlList(body.imageUrls, 'reference images', HAPPY_WAN_LIMITS.referenceImages);
    const videos = urlList(body.videoUrls, 'reference videos', HAPPY_WAN_LIMITS.referenceVideos);
    const audios = urlList(body.audioUrls, 'reference audio clips', HAPPY_WAN_LIMITS.referenceAudios);
    if (!images.length && !videos.length && !audios.length) {
      throw new Error('Reference to video needs at least one image, video, or audio reference.');
    }
    if (images.length) input.reference_image_urls = images;
    if (videos.length) input.reference_video_urls = videos;
    if (audios.length) input.reference_audio_urls = audios;
  } else {
    if (body.aspectRatio != null) {
      throw new Error(`${HAPPY_WAN_MODE_LABELS[mode]} does not accept aspectRatio.`);
    }
    if (mode === 'edit' && body.duration !== undefined) {
      throw new Error('Video edit follows the source length and does not accept duration.');
    }
    if (body.startImageUrl != null || body.endImageUrl != null) {
      throw new Error(`${HAPPY_WAN_MODE_LABELS[mode]} does not take frame URLs.`);
    }
    if (body.videoUrl == null) {
      throw new Error(`${HAPPY_WAN_MODE_LABELS[mode]} requires a source videoUrl.`);
    }
    input.video_url = httpsUrl(body.videoUrl, 'Source video');
    const images = urlList(body.imageUrls, 'reference images', HAPPY_WAN_LIMITS.referenceImages);
    const videos = urlList(body.videoUrls, 'extra reference videos', HAPPY_WAN_LIMITS.extraReferenceVideos);
    const audios = urlList(body.audioUrls, 'reference audio clips', HAPPY_WAN_LIMITS.referenceAudios);
    if (images.length) input.reference_image_urls = images;
    if (videos.length) input.reference_video_urls = videos;
    if (audios.length) input.reference_audio_urls = audios;
    if (mode === 'extend') {
      input.duration = parseDuration(body.duration);
    }
  }

  return { endpoint: getHappyWanEndpoint(mode, tier), mode, tier, input };
};
