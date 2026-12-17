/** Meta Muse Video 2 on fal. See https://fal.ai/models/meta/muse-video-2/text-to-video/llms.txt
 * and the corresponding image-to-video, reference-to-video, video-to-video and continue-video schemas.
 * Prompt addressing: https://dev.meta.ai/docs/skills/muse-video-2-guide.md */
import type { GenerationConfig, ReferenceAudio, ReferenceImage, ReferenceVideo, VideoAspectRatio, VideoCost } from '../../types.js';
import { getPersonId } from '../references/personReferences.js';
import { getMultilineQuotedPromptPattern, resolveStableImageReferences } from '../references/referenceTokens.js';
import { isMagi2PublicUrl as isPublicMediaUrl } from './magi2.js';
import { exceedsCharacterLimit } from './providerTextLimits.js';

export const MUSE_VIDEO_2_MODEL = 'muse-video-2';
export const MUSE_VIDEO_2_QUEUE_APP = 'meta/muse-video-2';
export type MuseVideo2Mode = 'text_to_video' | 'image_to_video' | 'reference_to_video' | 'video_to_video' | 'continue_video';
export const MUSE_VIDEO_2_ENDPOINTS: Record<MuseVideo2Mode, string> = {
  text_to_video: `${MUSE_VIDEO_2_QUEUE_APP}/text-to-video`,
  image_to_video: `${MUSE_VIDEO_2_QUEUE_APP}/image-to-video`,
  reference_to_video: `${MUSE_VIDEO_2_QUEUE_APP}/reference-to-video`,
  video_to_video: `${MUSE_VIDEO_2_QUEUE_APP}/video-to-video`,
  continue_video: `${MUSE_VIDEO_2_QUEUE_APP}/continue-video`,
};
export const MUSE_VIDEO_2_MODE_LABELS: Record<MuseVideo2Mode, string> = {
  text_to_video: 'Text to Video', image_to_video: 'Image to Video', reference_to_video: 'Reference to Video',
  video_to_video: 'Video to Video', continue_video: 'Continue Video',
};

const isMuseMode = (mode: unknown): mode is MuseVideo2Mode =>
  typeof mode === 'string' && Object.hasOwn(MUSE_VIDEO_2_ENDPOINTS, mode);

type MediaCounts = { images: number; videos: number; audios: number };
const limits: Record<MuseVideo2Mode, MediaCounts> = {
  text_to_video: { images: 0, videos: 0, audios: 0 },
  image_to_video: { images: 1, videos: 0, audios: 0 },
  reference_to_video: { images: 20, videos: 0, audios: 5 },
  video_to_video: { images: 20, videos: 5, audios: 5 },
  continue_video: { images: 20, videos: 1, audios: 5 },
};
export const getMuseVideo2Limits = (mode: MuseVideo2Mode = 'text_to_video'): MediaCounts =>
  isMuseMode(mode) ? limits[mode] : limits.text_to_video;

const fixedRatios = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const;
const sourceRatios = ['adaptive', ...fixedRatios] as const;
export const getMuseVideo2AspectRatios = (mode: MuseVideo2Mode): readonly VideoAspectRatio[] =>
  mode === 'image_to_video' || mode === 'video_to_video' || mode === 'continue_video' ? sourceRatios : fixedRatios;
export const getMuseVideo2PromptLimit = (mode: MuseVideo2Mode): number => mode === 'image_to_video' ? 9964 : 10000;

const validDuration = (duration: number) => Number.isInteger(duration) && duration >= 4 && duration <= 30;

function outputRatio(mode: MuseVideo2Mode, duration = 5, resolution = '720p', aspectRatio?: string | null): VideoAspectRatio {
  if (!isMuseMode(mode)) throw new Error('Choose a supported Muse Video 2 action.');
  if (!validDuration(duration)) throw new Error('Choose a whole output duration from 4 to 30 seconds.');
  if (resolution !== '720p') throw new Error('Muse Video 2 supports 720p only.');
  const ratios = getMuseVideo2AspectRatios(mode);
  if (aspectRatio === undefined) return ratios[0];
  if (ratios[0] === 'adaptive' && (aspectRatio === null || aspectRatio === '')) return 'adaptive';
  const ratio = ratios.find(value => value === aspectRatio);
  if (!ratio) throw new Error(`Choose a supported aspect ratio for ${MUSE_VIDEO_2_MODE_LABELS[mode]}.`);
  return ratio;
}

function videoCountError(mode: MuseVideo2Mode, count: number): string | null {
  const max = limits[mode].videos;
  if (!max) return count ? `${MUSE_VIDEO_2_MODE_LABELS[mode]} does not take videos.` : null;
  if (count >= 1 && count <= max) return null;
  return mode === 'continue_video' ? 'Continue Video needs exactly one source video.' : `Video to Video needs 1–${max} source videos.`;
}

function validateMedia(mode: MuseVideo2Mode, images: number, videos: number, audios: number): void {
  if (mode === 'text_to_video' && (images || videos || audios)) throw new Error('Text to Video does not take media.');
  if (mode === 'image_to_video' && (images !== 1 || videos || audios)) throw new Error('Image to Video needs exactly one first frame and no video or audio references.');
  const videoError = videoCountError(mode, videos);
  if (videoError) throw new Error(videoError);
  const max = limits[mode];
  if (images > max.images) throw new Error(`Use up to ${max.images} reference images.`);
  if (audios > max.audios) throw new Error(`Use up to ${max.audios} reference audio clips.`);
}

/** Unknown lengths are valid while editing, but cannot produce a quote or a paid request. */
function sourceSeconds(mode: MuseVideo2Mode, durations: readonly (number | undefined)[]): number | string | null {
  let total = 0, measured = true;
  for (const duration of durations) {
    if (duration === undefined) { measured = false; continue; }
    if (!Number.isFinite(duration) || duration < 4) return 'Each source video must be at least 4 seconds long.';
    total += duration;
  }
  if (mode === 'video_to_video' && total > 30) return 'Video to Video source videos must total at most 30 seconds.';
  // Continue Video processes only the last 30 seconds of its one source.
  return measured ? Math.min(total, 30) : null;
}

export function getMuseVideo2DurationError(mode: MuseVideo2Mode, durations: readonly (number | undefined)[]): string | null {
  const seconds = sourceSeconds(mode, durations);
  return typeof seconds === 'string' ? seconds : null;
}

/** fal bills eight cents per output second plus the same rate per processed input video second. */
export function estimateMuseVideo2Cost(config: Pick<GenerationConfig, 'museVideo2Mode' | 'videoDuration' | 'referenceVideos'>): VideoCost | null {
  const { museVideo2Mode: mode = 'text_to_video', videoDuration: duration = 5, referenceVideos: videos = [] } = config;
  if (!isMuseMode(mode) || !validDuration(duration) || videoCountError(mode, videos.length)) return null;
  const seconds = videos.length ? sourceSeconds(mode, videos.map(video => video.duration)) : 0;
  if (typeof seconds !== 'number') return null;
  return { usd: (duration + seconds) * 8 / 100, source: 'published_estimate' };
}

/** Only the editor has stable IDs and people. The server checks the final tags against URL counts. */
function resolvePrompt(prompt: string, mode: MuseVideo2Mode, counts: MediaCounts, images?: ReferenceImage[]): string {
  const trimmed = prompt.trim();
  if (!/[@#]/.test(trimmed)) return trimmed;
  const label = (kind: 'Image' | 'Video' | 'Audio', number: number): string => {
    const key = kind === 'Image' ? 'images' : kind === 'Video' ? 'videos' : 'audios';
    if (!Number.isInteger(number) || number < 1 || number > counts[key] || number > limits[mode][key]) {
      throw new Error(`${kind} ${number} is not attached to this Muse Video 2 action.`);
    }
    if (kind === 'Image' && mode === 'image_to_video') return 'the first frame';
    if (kind === 'Video' && mode === 'continue_video') return 'the previous video';
    return `@${kind}${number}`;
  };
  const references = (text: string) => text.replace(/\\_/g, '_')
    .replace(/@REFERENCE\[(?:[^\]\n]*\])?|@MISSING_IMAGE_\d+\b/gi, token => {
      if (!images || token.endsWith('[')) throw new Error('Resolve the image reference before submission.');
      const resolved = resolveStableImageReferences(token, images);
      return label('Image', Number(resolved.slice('image '.length)));
    })
    .replace(/[@#](?:REF[_ ]?)?(IMAGE|VIDEO|AUDIO)(?:[_ ]?(-?\d+(?:\.\d+)?))?\b/gi, (tag, kind, index) => {
      if (!index && tag.startsWith('#')) return tag;
      if (/^image$/i.test(kind)) {
        if (!index) throw new Error('Include a reference number, for example @Image1.');
        return label('Image', Number(index));
      }
      return label(/^video$/i.test(kind) ? 'Video' : 'Audio', Number(index || 1));
    })
    .replace(/[@#](FIRST|LAST)[_ ]?FRAME\b/gi, (_tag, role) => {
      if (mode !== 'image_to_video' || /^last$/i.test(role)) throw new Error('Only Image to Video supports a first frame. Muse Video 2 has no last frame.');
      return label('Image', 1);
    })
    .replace(/@MAIN[_ ]?PERSON\b|@SECOND[_ ]?PERSON\b|(?<!\w)@ME\b(?!\.\w)|@PERSON[_ ]?(\d+)\b/gi, (tag, index) => {
      const id = Number(index || (/^@second/i.test(tag) ? 2 : 1));
      const photos = images?.flatMap((image, i) => getPersonId(image) === id ? [label('Image', i + 1)] : []);
      if (!photos?.length) throw new Error(`No identity image is attached for ${tag}.`);
      return `the person shown in ${photos.join(' and ')}`;
    });

  // Spoken dialogue can wrap lines. Never normalize tags, spaces or punctuation inside quotes.
  let end = 0, result = '';
  for (const match of trimmed.matchAll(getMultilineQuotedPromptPattern())) {
    result += references(trimmed.slice(end, match.index)) + match[0];
    end = match.index! + match[0].length;
  }
  return result + references(trimmed.slice(end));
}

export function normalizeMuseVideo2Prompt(
  prompt: string, mode: MuseVideo2Mode, images: ReferenceImage[], videos: ReferenceVideo[], audios: ReferenceAudio[],
): string {
  return resolvePrompt(prompt, mode, { images: images.length, videos: videos.length, audios: audios.length }, images);
}

function validatePrompt(prompt: string, mode: MuseVideo2Mode): void {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Enter a prompt for Muse Video 2.');
  if (exceedsCharacterLimit(prompt, getMuseVideo2PromptLimit(mode))) {
    throw new Error(`Prompt must not exceed ${mode === 'image_to_video' ? '9,964' : '10,000'} characters.`);
  }
}

type MuseVideo2Config = Pick<GenerationConfig, 'museVideo2Mode' | 'referenceImages' | 'referenceVideos' | 'referenceAudios'
  | 'videoDuration' | 'videoQuality' | 'videoAspectRatio' | 'videoOperation' | 'prompt'>;

/** Pure preflight. The service measures missing video lengths before uploading references. */
export function getMuseVideo2ConfigError(config: MuseVideo2Config): string | null {
  const { museVideo2Mode: mode = 'text_to_video', referenceImages: images = [], referenceVideos: videos = [], referenceAudios: audios = [] } = config;
  if (config.videoOperation !== undefined && config.videoOperation !== 'generate') return 'Choose one of the five Muse Video 2 actions.';
  try {
    outputRatio(mode, config.videoDuration, config.videoQuality, config.videoAspectRatio);
    validateMedia(mode, images.length, videos.length, audios.length);
    if (images.some(image => image.isLastFrame || (image.isFirstFrame && mode !== 'image_to_video'))) return 'Only Image to Video takes a first frame. Remove other frame roles.';
    if (mode !== 'continue_video' && videos.some(video => video.isContinuation)) return 'Choose Continue Video or remove the continuation role.';
    if (typeof config.prompt !== 'string') return 'Enter a prompt for Muse Video 2.';
    validatePrompt(normalizeMuseVideo2Prompt(config.prompt, mode, images, videos, audios), mode);
    return videos.length ? getMuseVideo2DurationError(mode, videos.map(video => video.duration)) : null;
  } catch (error) { return (error as Error).message; }
}

export type MuseVideo2RequestBody = {
  videoModel: typeof MUSE_VIDEO_2_MODEL; mode: MuseVideo2Mode; prompt: string;
  duration?: number; resolution?: string; aspectRatio?: string | null;
  imageUrls?: string[]; videoUrls?: string[]; audioUrls?: string[]; videoDurations?: number[]; generationId?: string;
};

/** Only these fields are accepted from the client. Duration metadata and queue IDs never reach fal. */
const requestKeys: Record<keyof MuseVideo2RequestBody, true> = {
  videoModel: true, mode: true, prompt: true, duration: true, resolution: true, aspectRatio: true,
  imageUrls: true, videoUrls: true, audioUrls: true, videoDurations: true, generationId: true,
};

export function buildMuseVideo2Input(body: MuseVideo2RequestBody): { endpoint: string; mode: MuseVideo2Mode; input: Record<string, unknown> } {
  if (!body || body.videoModel !== MUSE_VIDEO_2_MODEL || Array.isArray(body)) throw new Error('Invalid Muse Video 2 request.');
  for (const key of Object.keys(body)) {
    if (!Object.hasOwn(requestKeys, key)) throw new Error(`Muse Video 2 does not accept ${key}.`);
  }
  const { mode = 'text_to_video', duration = 5, resolution = '720p', imageUrls = [], videoUrls = [], audioUrls = [], videoDurations = [] } = body;
  const ratio = outputRatio(mode, duration, resolution, body.aspectRatio);
  if (!Array.isArray(imageUrls) || !Array.isArray(videoUrls) || !Array.isArray(audioUrls)) throw new Error('Supply media URLs as arrays.');
  validateMedia(mode, imageUrls.length, videoUrls.length, audioUrls.length);
  if (!Array.isArray(videoDurations) || videoDurations.length !== videoUrls.length) throw new Error('Provide one duration per source video.');
  const seconds = sourceSeconds(mode, videoDurations);
  if (typeof seconds !== 'number') throw new Error(seconds ?? 'Provide one duration per source video.');
  for (const urls of [imageUrls, videoUrls, audioUrls]) {
    for (const url of urls) {
      if (typeof url !== 'string' || url.length > 4000 || /\p{Cc}/u.test(url) || !isPublicMediaUrl(url)) {
        throw new Error('Muse Video 2 requires public HTTPS media URLs without credentials.');
      }
    }
  }

  validatePrompt(body.prompt, mode);
  const prompt = resolvePrompt(body.prompt, mode, { images: imageUrls.length, videos: videoUrls.length, audios: audioUrls.length });
  if (prompt !== body.prompt) validatePrompt(prompt, mode);
  const input: Record<string, unknown> = { prompt, duration, resolution };
  if (ratio !== 'adaptive') input.aspect_ratio = ratio;
  if (mode === 'image_to_video') input.image_url = imageUrls[0];
  else if (imageUrls.length) input.reference_image_urls = imageUrls;
  if (audioUrls.length) input.reference_audio_urls = audioUrls;
  if (mode === 'video_to_video') input.video_urls = videoUrls;
  if (mode === 'continue_video') input.video_url = videoUrls[0];
  return { endpoint: MUSE_VIDEO_2_ENDPOINTS[mode], mode, input };
}
