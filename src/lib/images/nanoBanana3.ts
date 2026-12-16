import type { ReferenceImage } from '../../types.js';
import { NANO_BANANA_3_MODEL } from './nanoBanana3Model.js';

// Schemas: https://fal.ai/models/google/nano-banana-3{,/edit,/svg-layering,/layer-decomposition,/segment,/dense-perception,/video-to-image}/api
export { NANO_BANANA_3_MODEL };

export const NANO_BANANA_3_ENDPOINTS = {
  generate: 'google/nano-banana-3',
  edit: 'google/nano-banana-3/edit',
  'svg-layering': 'google/nano-banana-3/svg-layering',
  'layer-decomposition': 'google/nano-banana-3/layer-decomposition',
  segment: 'google/nano-banana-3/segment',
  'dense-perception': 'google/nano-banana-3/dense-perception',
  'video-to-image': 'google/nano-banana-3/video-to-image',
} as const;

export type NanoBanana3Mode = keyof typeof NANO_BANANA_3_ENDPOINTS;
export const NANO_BANANA_3_ALL_ENDPOINTS = Object.values(NANO_BANANA_3_ENDPOINTS);

const ENDPOINT_MODES = new Map<string, NanoBanana3Mode>(
  (Object.keys(NANO_BANANA_3_ENDPOINTS) as NanoBanana3Mode[]).map(mode => [NANO_BANANA_3_ENDPOINTS[mode], mode]),
);

export const isNanoBanana3Endpoint = (endpoint: unknown): endpoint is typeof NANO_BANANA_3_ENDPOINTS[NanoBanana3Mode] =>
  typeof endpoint === 'string' && ENDPOINT_MODES.has(endpoint);

export const getNanoBanana3EndpointMode = (endpoint: unknown): NanoBanana3Mode | undefined =>
  typeof endpoint === 'string' ? ENDPOINT_MODES.get(endpoint) : undefined;

export const NANO_BANANA_3_MODES: readonly NanoBanana3Mode[] = [
  'generate',
  'edit',
  'svg-layering',
  'layer-decomposition',
  'segment',
  'dense-perception',
  'video-to-image',
] as const;

export const NANO_BANANA_3_MODE_LABELS: Record<NanoBanana3Mode, string> = {
  generate: 'Generate',
  edit: 'Edit',
  'svg-layering': 'SVG Layering',
  'layer-decomposition': 'Layer Decomposition',
  segment: 'Object Segment',
  'dense-perception': 'Dense Perception',
  'video-to-image': 'Video to Image',
};

export const NANO_BANANA_3_ASPECT_RATIOS = [
  'auto', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '4:1', '1:4', '8:1', '1:8',
] as const;
export type NanoBanana3AspectRatio = typeof NANO_BANANA_3_ASPECT_RATIOS[number];

export const NANO_BANANA_3_RESOLUTIONS = ['1K', '2K', '4K', '8K'] as const;
export type NanoBanana3Resolution = typeof NANO_BANANA_3_RESOLUTIONS[number];

export const NANO_BANANA_3_THINKING_LEVELS = ['minimal', 'medium', 'high'] as const;
export type NanoBanana3ThinkingLevel = typeof NANO_BANANA_3_THINKING_LEVELS[number];

export const NANO_BANANA_3_OUTPUT_FORMATS = ['png', 'jpeg', 'webp'] as const;
export type NanoBanana3OutputFormat = typeof NANO_BANANA_3_OUTPUT_FORMATS[number];

export const NANO_BANANA_3_BACKGROUNDS = ['auto', 'opaque', 'transparent'] as const;
export type NanoBanana3Background = typeof NANO_BANANA_3_BACKGROUNDS[number];

export const NANO_BANANA_3_SAFETY_TOLERANCES = ['1', '2', '3', '4', '5', '6'] as const;
export type NanoBanana3SafetyTolerance = typeof NANO_BANANA_3_SAFETY_TOLERANCES[number];

export const NANO_BANANA_3_PLACEMENTS = ['original', 'centered'] as const;
export type NanoBanana3Placement = typeof NANO_BANANA_3_PLACEMENTS[number];

export const NANO_BANANA_3_PERCEPTION_TASKS = ['instance_segmentation', 'metric_depth', 'surface_normals'] as const;
export type NanoBanana3PerceptionTask = typeof NANO_BANANA_3_PERCEPTION_TASKS[number];

export const NANO_BANANA_3_MAX_REFERENCES = 14;
export const NANO_BANANA_3_MAX_IMAGES = 4;
export const NANO_BANANA_3_MIN_LAYERS = 3;
export const NANO_BANANA_3_MAX_LAYERS = 6;
export const NANO_BANANA_3_MAX_OBJECTS = 10;
export const NANO_BANANA_3_MAX_MEDIA_BYTES = 15 * 1024 * 1024;

export interface NanoBanana3Options {
  mode: NanoBanana3Mode;
  aspectRatio: NanoBanana3AspectRatio;
  resolution: NanoBanana3Resolution;
  thinkingLevel: NanoBanana3ThinkingLevel;
  outputFormat: NanoBanana3OutputFormat;
  background: NanoBanana3Background;
  numImages: number;
  safetyTolerance: NanoBanana3SafetyTolerance;
  limitGenerations: boolean;
  enableWebSearch: boolean;
  enableImageSearch: boolean;
  systemPrompt: string;
  seed?: number;
  syncMode: boolean;
  videoUrl: string;
  pdfUrl: string;
  numLayers: number;
  layers: string[];
  objects: string[];
  placement: NanoBanana3Placement;
  useMarkedSecondImage: boolean;
  perceptionTask: NanoBanana3PerceptionTask;
  perceptionTarget: string;
}

export const DEFAULT_NANO_BANANA_3_OPTIONS: NanoBanana3Options = {
  mode: 'generate',
  aspectRatio: 'auto',
  resolution: '2K',
  thinkingLevel: 'medium',
  outputFormat: 'png',
  background: 'auto',
  numImages: 1,
  safetyTolerance: '6',
  limitGenerations: true,
  enableWebSearch: false,
  enableImageSearch: false,
  systemPrompt: '',
  seed: undefined,
  syncMode: false,
  videoUrl: '',
  pdfUrl: '',
  numLayers: 4,
  layers: [],
  objects: [],
  placement: 'original',
  useMarkedSecondImage: false,
  perceptionTask: 'instance_segmentation',
  perceptionTarget: '',
};

export interface NanoBanana3Image {
  url: string;
  content_type?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  width?: number | null;
  height?: number | null;
}

export interface NanoBanana3SvgFile {
  url: string;
  content_type?: string | null;
  file_name?: string | null;
  file_size?: number | null;
}

export interface NanoBanana3Result {
  mode: NanoBanana3Mode;
  images: NanoBanana3Image[];
  isLayers?: boolean;
  svg?: NanoBanana3SvgFile;
  task?: NanoBanana3PerceptionTask;
  description?: string;
}

/** Per-1M token billing rates published on fal.ai for google/nano-banana-3*. */
export const NANO_BANANA_3_TOKEN_PRICING = {
  input: 1.764,
  textOutput: 8.823,
  imageOutput: 35.294,
} as const;

/** Constant output image token counts by resolution from Google's gemini-nano-banana-3 docs. */
export const NANO_BANANA_3_OUTPUT_TOKENS: Record<NanoBanana3Resolution, number> = {
  '1K': 1120,
  '2K': 1680,
  '4K': 3780,
  '8K': 11340,
};

export const normalizeNanoBanana3Options = (
  options?: Partial<NanoBanana3Options> | null,
  fallback?: { aspectRatio?: string; resolution?: string; imageOperation?: string },
): NanoBanana3Options => {
  const raw = options || {};
  const mode = NANO_BANANA_3_MODES.includes(raw.mode as NanoBanana3Mode)
    ? (raw.mode as NanoBanana3Mode)
    : fallback?.imageOperation === 'edit'
      ? 'edit'
      : DEFAULT_NANO_BANANA_3_OPTIONS.mode;
  const aspectCandidate = raw.aspectRatio ?? fallback?.aspectRatio;
  const aspectRatio = NANO_BANANA_3_ASPECT_RATIOS.includes(aspectCandidate as NanoBanana3AspectRatio)
    ? (aspectCandidate as NanoBanana3AspectRatio)
    : DEFAULT_NANO_BANANA_3_OPTIONS.aspectRatio;
  const resCandidate = raw.resolution ?? fallback?.resolution;
  const resolution = NANO_BANANA_3_RESOLUTIONS.includes(resCandidate as NanoBanana3Resolution)
    ? (resCandidate as NanoBanana3Resolution)
    : DEFAULT_NANO_BANANA_3_OPTIONS.resolution;
  const thinkingLevel = NANO_BANANA_3_THINKING_LEVELS.includes(raw.thinkingLevel as NanoBanana3ThinkingLevel)
    ? (raw.thinkingLevel as NanoBanana3ThinkingLevel)
    : DEFAULT_NANO_BANANA_3_OPTIONS.thinkingLevel;
  const outputFormat = NANO_BANANA_3_OUTPUT_FORMATS.includes(raw.outputFormat as NanoBanana3OutputFormat)
    ? (raw.outputFormat as NanoBanana3OutputFormat)
    : DEFAULT_NANO_BANANA_3_OPTIONS.outputFormat;
  const background = NANO_BANANA_3_BACKGROUNDS.includes(raw.background as NanoBanana3Background)
    ? (raw.background as NanoBanana3Background)
    : DEFAULT_NANO_BANANA_3_OPTIONS.background;
  const numImages = Number.isInteger(raw.numImages) && raw.numImages! >= 1 && raw.numImages! <= NANO_BANANA_3_MAX_IMAGES
    ? raw.numImages!
    : DEFAULT_NANO_BANANA_3_OPTIONS.numImages;
  const safetyTolerance = NANO_BANANA_3_SAFETY_TOLERANCES.includes(raw.safetyTolerance as NanoBanana3SafetyTolerance)
    ? (raw.safetyTolerance as NanoBanana3SafetyTolerance)
    : DEFAULT_NANO_BANANA_3_OPTIONS.safetyTolerance;
  const numLayers = Number.isInteger(raw.numLayers) && raw.numLayers! >= NANO_BANANA_3_MIN_LAYERS && raw.numLayers! <= NANO_BANANA_3_MAX_LAYERS
    ? raw.numLayers!
    : DEFAULT_NANO_BANANA_3_OPTIONS.numLayers;
  const layers = Array.isArray(raw.layers)
    ? raw.layers.filter((item): item is string => typeof item === 'string').slice(0, NANO_BANANA_3_MAX_LAYERS)
    : [];
  const objects = Array.isArray(raw.objects)
    ? raw.objects.filter((item): item is string => typeof item === 'string').slice(0, NANO_BANANA_3_MAX_OBJECTS)
    : [];
  const placement = NANO_BANANA_3_PLACEMENTS.includes(raw.placement as NanoBanana3Placement)
    ? (raw.placement as NanoBanana3Placement)
    : DEFAULT_NANO_BANANA_3_OPTIONS.placement;
  const perceptionTask = NANO_BANANA_3_PERCEPTION_TASKS.includes(raw.perceptionTask as NanoBanana3PerceptionTask)
    ? (raw.perceptionTask as NanoBanana3PerceptionTask)
    : DEFAULT_NANO_BANANA_3_OPTIONS.perceptionTask;

  return {
    mode,
    aspectRatio,
    resolution,
    thinkingLevel,
    outputFormat,
    background,
    numImages,
    safetyTolerance,
    limitGenerations: typeof raw.limitGenerations === 'boolean' ? raw.limitGenerations : DEFAULT_NANO_BANANA_3_OPTIONS.limitGenerations,
    enableWebSearch: typeof raw.enableWebSearch === 'boolean' ? raw.enableWebSearch : DEFAULT_NANO_BANANA_3_OPTIONS.enableWebSearch,
    enableImageSearch: typeof raw.enableImageSearch === 'boolean' ? raw.enableImageSearch : DEFAULT_NANO_BANANA_3_OPTIONS.enableImageSearch,
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '',
    seed: raw.seed != null && Number.isSafeInteger(raw.seed) ? raw.seed : undefined,
    syncMode: typeof raw.syncMode === 'boolean' ? raw.syncMode : DEFAULT_NANO_BANANA_3_OPTIONS.syncMode,
    videoUrl: typeof raw.videoUrl === 'string' ? raw.videoUrl : '',
    pdfUrl: typeof raw.pdfUrl === 'string' ? raw.pdfUrl : '',
    numLayers,
    layers,
    objects,
    placement,
    useMarkedSecondImage: Boolean(raw.useMarkedSecondImage),
    perceptionTask,
    perceptionTarget: typeof raw.perceptionTarget === 'string' ? raw.perceptionTarget : '',
  };
};

export const getNanoBanana3MaxReferences = (mode: NanoBanana3Mode): number => {
  switch (mode) {
    case 'layer-decomposition':
    case 'dense-perception':
      return 1;
    case 'segment':
      return 2;
    default:
      return NANO_BANANA_3_MAX_REFERENCES;
  }
};

export const getNanoBanana3OutputCountBounds = (options?: Partial<NanoBanana3Options> | null): { min: number; max: number } => {
  const resolved = normalizeNanoBanana3Options(options);
  switch (resolved.mode) {
    case 'generate':
    case 'edit':
    case 'video-to-image':
      return { min: resolved.numImages, max: resolved.numImages };
    case 'layer-decomposition': {
      const cleanLayers = resolved.layers.map(item => item.trim()).filter(Boolean);
      const count = cleanLayers.length >= NANO_BANANA_3_MIN_LAYERS ? cleanLayers.length : resolved.numLayers;
      return { min: count, max: count };
    }
    case 'segment': {
      const cleanObjects = resolved.objects.map(item => item.trim()).filter(Boolean);
      if (cleanObjects.length > 0) return { min: cleanObjects.length, max: cleanObjects.length };
      return { min: 1, max: resolved.useMarkedSecondImage ? 1 : NANO_BANANA_3_MAX_OBJECTS };
    }
    case 'svg-layering':
    case 'dense-perception':
      return { min: 1, max: 1 };
  }
};

export const estimateNanoBanana3OutputCost = (resolution: NanoBanana3Resolution, count: number): number | null => {
  if (!Object.hasOwn(NANO_BANANA_3_OUTPUT_TOKENS, resolution) || !Number.isInteger(count) || count < 0) return null;
  return (NANO_BANANA_3_OUTPUT_TOKENS[resolution] * NANO_BANANA_3_TOKEN_PRICING.imageOutput / 1_000_000) * count;
};

// JSON Schema string lengths count Unicode code points, not UTF-16 code units.
const fitsText = (value: unknown, min: number, max: number): value is string => {
  if (typeof value !== 'string') return false;
  let count = 0;
  for (const _ of value) if (++count > max) return false;
  return count >= min;
};

const isValidMediaUrl = (value: unknown, kind: 'image' | 'video' | 'pdf'): boolean => {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (value.startsWith('data:')) {
    if (kind === 'image') return /^data:image\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/i.test(value);
    if (kind === 'video') return /^data:video\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/i.test(value);
    return /^data:application\/pdf;base64,[a-zA-Z0-9+/=]+$/i.test(value);
  }
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
};

const COMMON_SHARED_KEYS = ['prompt', 'aspect_ratio', 'resolution', 'thinking_level', 'seed', 'safety_tolerance', 'sync_mode'] as const;
const GENERATION_KEYS = [
  ...COMMON_SHARED_KEYS,
  'num_images',
  'output_format',
  'background',
  'limit_generations',
  'enable_web_search',
  'enable_image_search',
  'system_prompt',
] as const;

const ALLOWED_INPUT_KEYS: Record<NanoBanana3Mode, ReadonlySet<string>> = {
  generate: new Set(GENERATION_KEYS),
  edit: new Set([...GENERATION_KEYS, 'image_urls', 'mask_image_url', 'video_url', 'pdf_url']),
  'svg-layering': new Set([...COMMON_SHARED_KEYS, 'system_prompt', 'image_urls']),
  'layer-decomposition': new Set([...COMMON_SHARED_KEYS, 'image_url', 'layers', 'num_layers']),
  segment: new Set([...COMMON_SHARED_KEYS, 'image_url', 'objects', 'marked_image_url', 'placement']),
  'dense-perception': new Set([...COMMON_SHARED_KEYS, 'image_url', 'task', 'target']),
  'video-to-image': new Set([
    ...COMMON_SHARED_KEYS,
    'video_url',
    'image_urls',
    'num_images',
    'output_format',
    'system_prompt',
    'limit_generations',
    'enable_web_search',
  ]),
};

export function validateNanoBanana3Input(endpoint: string, input: Record<string, unknown>, awaitingBrainstormPrompt = false): string | null {
  const mode = ENDPOINT_MODES.get(endpoint);
  if (!mode || !input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Invalid Nano Banana 3 endpoint or input.';
  }
  const allowedKeys = ALLOWED_INPUT_KEYS[mode];
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) return `Nano Banana 3 ${mode} does not accept ${key}.`;
  }

  const promptOptional = mode === 'layer-decomposition' || mode === 'dense-perception' || mode === 'segment';
  if (!awaitingBrainstormPrompt) {
    if (promptOptional) {
      if (input.prompt !== undefined && !fitsText(input.prompt, 0, 50_000)) {
        return 'Nano Banana 3 prompt must be at most 50,000 characters.';
      }
    } else if (typeof input.prompt !== 'string' || !input.prompt.trim() || !fitsText(input.prompt, 3, 50_000)) {
      return `Nano Banana 3 (${NANO_BANANA_3_MODE_LABELS[mode]}) requires a prompt of 3–50,000 characters.`;
    }
  } else if (typeof input.prompt !== 'string' || !fitsText(input.prompt, 0, 50_000)) {
    return 'Nano Banana 3 prompt must be at most 50,000 characters.';
  }

  for (const [key, allowed] of [
    ['aspect_ratio', NANO_BANANA_3_ASPECT_RATIOS],
    ['resolution', NANO_BANANA_3_RESOLUTIONS],
    ['thinking_level', NANO_BANANA_3_THINKING_LEVELS],
    ['output_format', NANO_BANANA_3_OUTPUT_FORMATS],
    ['background', NANO_BANANA_3_BACKGROUNDS],
    ['safety_tolerance', NANO_BANANA_3_SAFETY_TOLERANCES],
    ['placement', NANO_BANANA_3_PLACEMENTS],
    ['task', NANO_BANANA_3_PERCEPTION_TASKS],
  ] as const) {
    if (input[key] !== undefined && !(allowed as readonly string[]).includes(input[key] as string)) {
      return `Invalid Nano Banana 3 ${key}.`;
    }
  }

  for (const boolKey of ['limit_generations', 'enable_web_search', 'enable_image_search', 'sync_mode'] as const) {
    if (input[boolKey] !== undefined && typeof input[boolKey] !== 'boolean') {
      return `Invalid Nano Banana 3 ${boolKey}.`;
    }
  }

  if (input.seed !== undefined && input.seed !== null && !Number.isSafeInteger(input.seed)) {
    return 'Invalid Nano Banana 3 seed.';
  }
  if (input.system_prompt !== undefined && !fitsText(input.system_prompt, 0, 50_000)) {
    return 'Invalid Nano Banana 3 system_prompt.';
  }
  if (input.num_images !== undefined && (!Number.isInteger(input.num_images) || Number(input.num_images) < 1 || Number(input.num_images) > NANO_BANANA_3_MAX_IMAGES)) {
    return `Nano Banana 3 supports 1–${NANO_BANANA_3_MAX_IMAGES} images per request.`;
  }
  if (input.background === 'transparent' && input.output_format != null && input.output_format !== 'png') {
    return 'Transparent backgrounds require PNG output for Nano Banana 3.';
  }

  if (input.image_urls !== undefined) {
    if (!Array.isArray(input.image_urls) || input.image_urls.length > NANO_BANANA_3_MAX_REFERENCES || input.image_urls.some(url => !isValidMediaUrl(url, 'image'))) {
      return `Nano Banana 3 accepts up to ${NANO_BANANA_3_MAX_REFERENCES} valid image URLs.`;
    }
  }

  if (mode === 'edit') {
    const hasImages = Array.isArray(input.image_urls) && input.image_urls.length > 0;
    const hasVideo = typeof input.video_url === 'string' && input.video_url.trim().length > 0;
    const hasPdf = typeof input.pdf_url === 'string' && input.pdf_url.trim().length > 0;
    if (!hasImages && !hasVideo && !hasPdf) {
      return 'Nano Banana 3 Edit requires at least one image, video_url, or pdf_url.';
    }
    if (input.video_url != null && input.video_url !== '' && !isValidMediaUrl(input.video_url, 'video')) {
      return 'Invalid Nano Banana 3 video_url.';
    }
    if (input.pdf_url != null && input.pdf_url !== '' && !isValidMediaUrl(input.pdf_url, 'pdf')) {
      return 'Invalid Nano Banana 3 pdf_url.';
    }
    if (input.mask_image_url != null && input.mask_image_url !== '') {
      if (!hasImages) return 'mask_image_url requires an edit source image.';
      if (!isValidMediaUrl(input.mask_image_url, 'image')) return 'Invalid Nano Banana 3 mask_image_url.';
    }
  }

  if (mode === 'layer-decomposition') {
    if (!isValidMediaUrl(input.image_url, 'image')) return 'Layer Decomposition requires one valid image_url.';
    if (input.num_layers !== undefined && (!Number.isInteger(input.num_layers) || Number(input.num_layers) < NANO_BANANA_3_MIN_LAYERS || Number(input.num_layers) > NANO_BANANA_3_MAX_LAYERS)) {
      return `Layer Decomposition supports ${NANO_BANANA_3_MIN_LAYERS}–${NANO_BANANA_3_MAX_LAYERS} layers.`;
    }
    if (input.layers !== undefined) {
      if (!Array.isArray(input.layers) || input.layers.length < NANO_BANANA_3_MIN_LAYERS || input.layers.length > NANO_BANANA_3_MAX_LAYERS
        || input.layers.some(item => typeof item !== 'string' || !item.trim())) {
        return `Named layers must contain ${NANO_BANANA_3_MIN_LAYERS}–${NANO_BANANA_3_MAX_LAYERS} non-empty descriptions.`;
      }
    }
  }

  if (mode === 'segment') {
    if (!isValidMediaUrl(input.image_url, 'image')) return 'Object Segmentation requires one valid image_url.';
    if (input.marked_image_url != null && input.marked_image_url !== '' && !isValidMediaUrl(input.marked_image_url, 'image')) {
      return 'Invalid marked_image_url.';
    }
    if (input.objects !== undefined) {
      if (!Array.isArray(input.objects) || input.objects.length > NANO_BANANA_3_MAX_OBJECTS || input.objects.some(item => typeof item !== 'string' || !item.trim())) {
        return `Object Segmentation accepts up to ${NANO_BANANA_3_MAX_OBJECTS} non-empty target descriptions.`;
      }
    }
    const hasObjects = Array.isArray(input.objects) && input.objects.length > 0;
    const hasMarked = typeof input.marked_image_url === 'string' && input.marked_image_url.trim().length > 0;
    const hasPrompt = typeof input.prompt === 'string' && input.prompt.trim().length > 0;
    if (!hasObjects && !hasMarked && !hasPrompt && !awaitingBrainstormPrompt) {
      return 'Object Segmentation needs objects, a marked image, or a prompt describing what to extract.';
    }
  }

  if (mode === 'dense-perception') {
    if (!isValidMediaUrl(input.image_url, 'image')) return 'Dense Perception requires one valid image_url.';
    if (typeof input.task !== 'string' || !(NANO_BANANA_3_PERCEPTION_TASKS as readonly string[]).includes(input.task)) {
      return 'Dense Perception requires a valid task.';
    }
    if (input.target !== undefined && !fitsText(input.target, 0, 5_000)) {
      return 'Dense Perception target must be at most 5,000 characters.';
    }
  }

  if (mode === 'video-to-image') {
    if (!isValidMediaUrl(input.video_url, 'video')) return 'Video to Image requires a valid video_url (<=15 MB or YouTube URL).';
  }

  return null;
}

export function buildNanoBanana3Request(
  rawOptions: Partial<NanoBanana3Options> | undefined,
  prompt: string,
  imageUrls: string[],
  extras: { maskImageUrl?: string; videoUrl?: string; pdfUrl?: string } = {},
): { endpoint: typeof NANO_BANANA_3_ENDPOINTS[NanoBanana3Mode]; input: Record<string, unknown> } {
  const options = normalizeNanoBanana3Options(rawOptions);
  const videoUrl = options.mode === 'edit' || options.mode === 'video-to-image' ? (extras.videoUrl ?? options.videoUrl).trim() : '';
  const pdfUrl = options.mode === 'edit' ? (extras.pdfUrl ?? options.pdfUrl).trim() : '';
  const systemPrompt = options.systemPrompt.trim();
  const resolvedMode: NanoBanana3Mode = options.mode === 'generate' && imageUrls.length > 0
    ? 'edit'
    : options.mode;
  const endpoint = NANO_BANANA_3_ENDPOINTS[resolvedMode];

  const common: Record<string, unknown> = {
    prompt,
    aspect_ratio: options.aspectRatio,
    resolution: options.resolution,
    thinking_level: options.thinkingLevel,
    safety_tolerance: options.safetyTolerance,
    ...(options.seed != null ? { seed: options.seed } : {}),
    sync_mode: options.syncMode,
  };

  let input: Record<string, unknown>;
  switch (resolvedMode) {
    case 'generate':
      input = {
        ...common,
        num_images: options.numImages,
        output_format: options.outputFormat,
        background: options.background,
        limit_generations: options.limitGenerations,
        enable_web_search: options.enableWebSearch,
        enable_image_search: options.enableImageSearch,
        ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
      };
      break;
    case 'edit':
      input = {
        ...common,
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
        ...(extras.maskImageUrl ? { mask_image_url: extras.maskImageUrl } : {}),
        ...(videoUrl ? { video_url: videoUrl } : {}),
        ...(pdfUrl ? { pdf_url: pdfUrl } : {}),
        num_images: options.numImages,
        output_format: options.outputFormat,
        background: options.background,
        limit_generations: options.limitGenerations,
        enable_web_search: options.enableWebSearch,
        enable_image_search: options.enableImageSearch,
        ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
      };
      break;
    case 'svg-layering':
      input = {
        ...common,
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
        ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
      };
      break;
    case 'layer-decomposition': {
      const layers = options.layers.map(item => item.trim()).filter(Boolean);
      input = {
        ...common,
        image_url: imageUrls[0],
        ...(layers.length >= NANO_BANANA_3_MIN_LAYERS ? { layers } : { num_layers: options.numLayers }),
      };
      break;
    }
    case 'segment': {
      const objects = options.objects.map(item => item.trim()).filter(Boolean);
      const markedUrl = options.useMarkedSecondImage && imageUrls.length >= 2 ? imageUrls[1] : undefined;
      input = {
        ...common,
        image_url: imageUrls[0],
        ...(objects.length ? { objects } : {}),
        ...(markedUrl ? { marked_image_url: markedUrl } : {}),
        placement: options.placement,
      };
      break;
    }
    case 'dense-perception':
      input = {
        ...common,
        image_url: imageUrls[0],
        task: options.perceptionTask,
        ...(options.perceptionTarget.trim() ? { target: options.perceptionTarget.trim() } : {}),
      };
      break;
    case 'video-to-image':
      input = {
        ...common,
        video_url: videoUrl,
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
        num_images: options.numImages,
        output_format: options.outputFormat,
        limit_generations: options.limitGenerations,
        enable_web_search: options.enableWebSearch,
        ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
      };
      break;
  }

  const error = validateNanoBanana3Input(endpoint, input);
  if (error) throw new Error(error);
  return { endpoint, input };
}

export function getAntigravityNanoBanana3Error(options: NanoBanana3Options): string | null {
  if (options.mode !== 'generate' && options.mode !== 'edit') {
    return 'Gemini plan (Antigravity) supports Generate and Edit modes for Nano Banana 3. Switch Nano Banana 3 to fal.ai in AI settings for other modes.';
  }
  if (options.numImages > 1) {
    return 'Gemini plan (Antigravity) generates 1 image per call. Set Images per call to 1 (or use prompt count), or switch Nano Banana 3 to fal.ai.';
  }
  if (options.resolution === '8K') {
    return 'Gemini plan (Antigravity) supports 1K, 2K and 4K resolution. Choose 4K or lower, or switch Nano Banana 3 to fal.ai for 8K.';
  }
  if (options.background === 'transparent') {
    return 'True alpha transparency requires fal.ai. Set Background to Auto/Opaque or switch Nano Banana 3 to fal.ai.';
  }
  if (options.seed != null || options.enableImageSearch || options.enableWebSearch || options.syncMode
    || !options.limitGenerations || options.safetyTolerance !== DEFAULT_NANO_BANANA_3_OPTIONS.safetyTolerance
    || options.outputFormat !== 'png') {
    return 'Custom seed, search, safety, output format and execution settings require fal.ai. Restore defaults or change provider.';
  }
  if (options.mode === 'edit' && (options.videoUrl.trim() || options.pdfUrl.trim())) {
    return 'Video and PDF inputs for Nano Banana 3 require fal.ai.';
  }
  return null;
}

/** Validate a UI draft cleanly (references may still be local data URIs). */
export function getNanoBanana3DraftError(
  rawOptions: Partial<NanoBanana3Options> | undefined,
  prompt: string,
  references: ReferenceImage[],
  awaitingBrainstormPrompt = false,
  provider?: string,
): string | null {
  const options = normalizeNanoBanana3Options(rawOptions);
  const { mode } = options;
  const maxRefs = getNanoBanana3MaxReferences(mode);
  if (references.length > maxRefs) {
    return `Nano Banana 3 (${NANO_BANANA_3_MODE_LABELS[mode]}) supports at most ${maxRefs} reference image${maxRefs === 1 ? '' : 's'}.`;
  }
  const hasEditRegion = references.some(ref => ref.editRegion != null);
  if (hasEditRegion && mode !== 'edit') {
    return 'Protected Edit areas are only supported in Nano Banana 3 Edit mode. Switch action to Edit or clear the selection.';
  }
  if (mode === 'layer-decomposition' || mode === 'dense-perception') {
    if (references.length !== 1) return `Nano Banana 3 (${NANO_BANANA_3_MODE_LABELS[mode]}) needs exactly 1 source image.`;
  }
  if (mode === 'segment') {
    if (references.length < 1) return 'Nano Banana 3 Object Segment needs a source image.';
    if (options.useMarkedSecondImage && references.length < 2) {
      return 'Attach a second marked overlay image or turn off "2nd image is marked".';
    }
  }
  if (mode === 'layer-decomposition') {
    const partialLayers = options.layers.map(item => item.trim()).filter(Boolean);
    if (partialLayers.length > 0 && (partialLayers.length < NANO_BANANA_3_MIN_LAYERS || partialLayers.length > NANO_BANANA_3_MAX_LAYERS)) {
      return `Layer descriptions must include ${NANO_BANANA_3_MIN_LAYERS}–${NANO_BANANA_3_MAX_LAYERS} layers, or leave empty to use Layer count.`;
    }
  }
  const dummyImages = references.map((_, index) => `https://example.invalid/ref-${index}.png`);
  const effectiveMode: NanoBanana3Mode = mode === 'generate' && dummyImages.length > 0
    ? 'edit'
    : mode;
  try {
    const { endpoint, input } = buildNanoBanana3Request(
      { ...options, mode },
      awaitingBrainstormPrompt && !prompt.trim() ? 'placeholder' : prompt,
      mode === 'generate' && dummyImages.length === 0 ? [] : dummyImages,
    );
    const inputError = validateNanoBanana3Input(endpoint, input, awaitingBrainstormPrompt);
    if (inputError) return inputError;
    return provider === 'antigravity' ? getAntigravityNanoBanana3Error(options) : null;
  } catch (error) {
    // Allow placeholder check when awaiting brainstorm prompt
    if (awaitingBrainstormPrompt && effectiveMode === 'edit' && !prompt.trim()) {
      return provider === 'antigravity' ? getAntigravityNanoBanana3Error(options) : null;
    }
    return error instanceof Error ? error.message : 'Invalid Nano Banana 3 settings.';
  }
}
