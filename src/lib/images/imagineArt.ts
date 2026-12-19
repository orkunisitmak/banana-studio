import type { AspectRatio, OpenAIImageOptions, Resolution } from '../../types.js';
import { DEFAULT_SEEDREAM_OPTIONS, type SeedreamOptions } from './seedream55.js';
import { DEFAULT_NANO_BANANA_3_OPTIONS, normalizeNanoBanana3Options, type NanoBanana3Options } from './nanoBanana3.js';

// Public API contracts checked 2026-12-19:
// https://platform.imagine.art/docs and https://api.imagine.art/v1/models, /v1/cost, /v1/cost/rate
export const IMAGINEART_BASE_URL = 'https://api.imagine.art/v1';
export const IMAGINEART_USD_PER_CREDIT = 0.003;
export const IMAGINEART_PROMPT_MAX_LENGTH = 2000;
export const IMAGINEART_REFERENCE_URL_MAX_LENGTH = 2048;
export const IMAGINEART_APP_ASPECT_RATIOS: readonly AspectRatio[] = ['1:1', '4:3', '3:4', '16:9', '9:16'];

export const IMAGINEART_20_MODEL = 'imagineart-2.0';
export const IMAGINEART_20_EDIT_MODEL = 'imagineart-2.0-edit';
export const IMAGINEART_15_MODEL = 'imagineart-1.5';
export const IMAGINEART_15_PRO_MODEL = 'imagineart-1.5-pro';
export const IMAGINEART_Z_IMAGE_TURBO_MODEL = 'z-image-turbo';
export const IMAGINEART_OWN_IMAGE_MODELS = [
  IMAGINEART_20_MODEL, IMAGINEART_20_EDIT_MODEL, IMAGINEART_15_MODEL, IMAGINEART_15_PRO_MODEL, IMAGINEART_Z_IMAGE_TURBO_MODEL,
] as const;
export type ImagineArtOwnImageModelId = typeof IMAGINEART_OWN_IMAGE_MODELS[number];

export const IMAGINEART_EXISTING_IMAGE_ROUTES: Readonly<Record<string, { base: string; edit: string }>> = {
  'gemini-3-pro-image-preview': { base: 'nano-banana-pro', edit: 'nano-banana-pro-edit' },
  'gemini-nano-banana-2.1': { base: 'nano-banana-2.1', edit: 'nano-banana-2.1-edit' },
  'gemini-nano-banana-3': { base: 'nano-banana-3', edit: 'nano-banana-3-edit' },
  'seedream-5.5': { base: 'seedream-5.5', edit: 'seedream-5.5-edit' },
  'gpt-image-2.6-sunburst': { base: 'gpt-image-2.6-sunburst', edit: 'gpt-image-2.6-sunburst-edit' },
};

interface ImagineArtApiImageSpec {
  label: string;
  resolutions: readonly Resolution[] | null;
  maxReferences: number;
  requiresReferences: boolean;
  credits: Partial<Record<Resolution, number>>;
}

const APP_RESOLUTIONS: readonly Resolution[] = ['1K', '2K', '4K'];

const API_SPECS: Record<string, ImagineArtApiImageSpec> = {
  [IMAGINEART_20_MODEL]: { label: 'ImagineArt 2.0', resolutions: null, maxReferences: 0, requiresReferences: false, credits: { '1K': 15 } },
  [IMAGINEART_20_EDIT_MODEL]: { label: 'ImagineArt 2.0 Edit', resolutions: null, maxReferences: 3, requiresReferences: true, credits: { '1K': 25 } },
  [IMAGINEART_15_MODEL]: { label: 'ImagineArt 1.5', resolutions: null, maxReferences: 0, requiresReferences: false, credits: { '1K': 10 } },
  [IMAGINEART_15_PRO_MODEL]: { label: 'ImagineArt 1.5 Pro', resolutions: null, maxReferences: 0, requiresReferences: false, credits: { '1K': 18 } },
  [IMAGINEART_Z_IMAGE_TURBO_MODEL]: { label: 'Z-Image Turbo', resolutions: null, maxReferences: 0, requiresReferences: false, credits: { '1K': 5 } },
  'nano-banana-pro': { label: 'Nano Banana Pro', resolutions: ['1K', '2K', '4K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 30, '2K': 30, '4K': 60 } },
  'nano-banana-pro-edit': { label: 'Nano Banana Pro', resolutions: ['1K', '2K', '4K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 30, '2K': 30, '4K': 60 } },
  'nano-banana-2.1': { label: 'Nano Banana 2.1', resolutions: ['1K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 8 } },
  'nano-banana-2.1-edit': { label: 'Nano Banana 2.1', resolutions: ['1K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 8 } },
  'nano-banana-3': { label: 'Nano Banana 3', resolutions: ['1K', '2K', '4K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 15, '2K': 15, '4K': 22 } },
  'nano-banana-3-edit': { label: 'Nano Banana 3', resolutions: ['1K', '2K', '4K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 15, '2K': 15, '4K': 22 } },
  'seedream-5.5': { label: 'Seedream 5.5', resolutions: ['1K', '2K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 6, '2K': 6 } },
  'seedream-5.5-edit': { label: 'Seedream 5.5', resolutions: ['1K', '2K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 6, '2K': 6 } },
  'gpt-image-2.6-sunburst': { label: 'GPT Image 2.6 Sunburst', resolutions: ['1K', '2K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 14, '2K': 27 } },
  'gpt-image-2.6-sunburst-edit': { label: 'GPT Image 2.6 Sunburst', resolutions: ['1K', '2K'], maxReferences: 10, requiresReferences: false, credits: { '1K': 14, '2K': 27 } },
};

export const isImagineArtOwnImageModel = (model: unknown): model is ImagineArtOwnImageModelId =>
  typeof model === 'string' && (IMAGINEART_OWN_IMAGE_MODELS as readonly string[]).includes(model);

export const isImagineArtExistingImageModel = (model: unknown): model is keyof typeof IMAGINEART_EXISTING_IMAGE_ROUTES =>
  typeof model === 'string' && Object.hasOwn(IMAGINEART_EXISTING_IMAGE_ROUTES, model);

export const isImagineArtImageModel = (model: unknown): model is string =>
  isImagineArtOwnImageModel(model) || isImagineArtExistingImageModel(model);

export const resolveImagineArtApiModel = (model: string, hasReferences: boolean): string => {
  if (isImagineArtOwnImageModel(model)) return model;
  const route = IMAGINEART_EXISTING_IMAGE_ROUTES[model];
  if (!route) throw new Error('Unsupported ImagineArt image model.');
  return hasReferences ? route.edit : route.base;
};

export const getImagineArtApiSpec = (apiModel: string): ImagineArtApiImageSpec => {
  const spec = API_SPECS[apiModel];
  if (!spec) throw new Error('Unsupported ImagineArt image model.');
  return spec;
};

export const getImagineArtMaxReferences = (model: string, hasReferences = false): number => {
  const apiModel = isImagineArtOwnImageModel(model) ? model : resolveImagineArtApiModel(model, hasReferences);
  return getImagineArtApiSpec(apiModel).maxReferences;
};

export const getImagineArtImageCost = (model: string, resolution: string): number | null => {
  if (!isImagineArtImageModel(model)) return null;
  const apiModel = resolveImagineArtApiModel(model, false);
  const spec = getImagineArtApiSpec(apiModel);
  const billedResolution = spec.resolutions === null ? '1K' : resolution;
  if (!APP_RESOLUTIONS.includes(billedResolution as Resolution)) return null;
  const credits = spec.credits[billedResolution as Resolution];
  return typeof credits === 'number' ? Number((credits * IMAGINEART_USD_PER_CREDIT).toFixed(6)) : null;
};

export const getImagineArtCredits = (model: string, resolution: string): number | null => {
  if (!isImagineArtImageModel(model)) return null;
  const apiModel = resolveImagineArtApiModel(model, false);
  const spec = getImagineArtApiSpec(apiModel);
  const billedResolution = spec.resolutions === null ? '1K' : resolution;
  const credits = spec.credits[billedResolution as Resolution];
  return typeof credits === 'number' ? credits : null;
};

export const imagineArtUsageCost = (credits: unknown, model: string, resolution: string): { usd: number; source: 'provider_actual' | 'provider_usage' } | null => {
  if (typeof credits === 'number' && Number.isFinite(credits) && credits >= 0) {
    return { usd: Number((credits * IMAGINEART_USD_PER_CREDIT).toFixed(6)), source: 'provider_actual' };
  }
  const table = getImagineArtImageCost(model, resolution);
  return table == null ? null : { usd: table, source: 'provider_usage' };
};

const codePointLength = (value: string): number => {
  let count = 0;
  for (const _ of value) count++;
  return count;
};

const validateReferenceUrl = (value: unknown, allowDataUrls: boolean): string | null => {
  if (typeof value !== 'string' || !value) return 'Invalid ImagineArt reference image URL.';
  if (value.startsWith('data:')) {
    if (!allowDataUrls) return 'ImagineArt requires uploaded or public HTTPS reference images.';
    if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)) return 'ImagineArt references must be PNG, JPEG or WebP images.';
    if (value.length > 4 * Math.ceil(20 * 1024 * 1024 / 3) + 64) return 'ImagineArt references must be at most 20 MB.';
    return null;
  }
  let url: URL;
  try { url = new URL(value); } catch { return 'Invalid ImagineArt reference image URL.'; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return 'ImagineArt references must be public HTTPS URLs without embedded credentials.';
  }
  if (value.length > IMAGINEART_REFERENCE_URL_MAX_LENGTH) {
    return `ImagineArt reference URLs must be at most ${IMAGINEART_REFERENCE_URL_MAX_LENGTH.toLocaleString('en-US')} characters.`;
  }
  return null;
};

const defaultOption = (key: string, actual: unknown, expected: unknown, family: string): string | null =>
  actual === expected ? null : `ImagineArt does not support the ${family} ${key} setting. Reset it to the default or choose another provider.`;

const validateSunburstOptions = (options: OpenAIImageOptions | undefined): string | null => {
  if (!options) return null;
  return defaultOption('outputFormat', options.outputFormat ?? 'png', 'png', 'GPT Image 2.6')
    ?? defaultOption('size', options.size ?? 'preset', 'preset', 'GPT Image 2.6')
    ?? defaultOption('quality', options.quality ?? 'auto', 'auto', 'GPT Image 2.6')
    ?? defaultOption('complexity', options.complexity ?? 'high', 'high', 'GPT Image 2.6')
    ?? defaultOption('background', options.background ?? 'auto', 'auto', 'GPT Image 2.6')
    ?? defaultOption('moderation', options.moderation ?? 'low', 'low', 'GPT Image 2.6');
};

const validateSeedreamOptions = (options: SeedreamOptions | undefined, hasReferences: boolean): string | null => {
  if (options?.mode === 'layerize') return 'ImagineArt does not support Seedream Layerize. Choose fal.ai for Seedream-specific modes.';
  const actual = { ...DEFAULT_SEEDREAM_OPTIONS, ...options };
  const expectedMode = hasReferences ? 'edit' : 'text-to-image';
  if (actual.mode !== expectedMode) {
    return hasReferences
      ? 'Choose Edit for Seedream references on ImagineArt.'
      : 'Seedream Edit on ImagineArt requires reference images.';
  }
  for (const key of ['imageSize', 'layerSize', 'outputFormat', 'background', 'numImages', 'maxImages', 'enableTextRecognition', 'watermark', 'syncMode', 'enableSafetyChecker'] as const) {
    const error = defaultOption(key, actual[key], DEFAULT_SEEDREAM_OPTIONS[key], 'Seedream');
    if (error) return error;
  }
  return null;
};

const validateNanoBanana3Options = (options: NanoBanana3Options | undefined, input: { aspectRatio: string; resolution: string; hasReferences: boolean }): string | null => {
  const actual = normalizeNanoBanana3Options(options, { aspectRatio: input.aspectRatio, resolution: input.resolution });
  if (actual.mode !== 'generate' && actual.mode !== 'edit') {
    return 'ImagineArt supports Nano Banana 3 Generate and Edit only. Choose fal.ai for specialized modes.';
  }
  if (actual.mode === 'edit' && !input.hasReferences) return 'Nano Banana 3 Edit requires reference images.';
  if (actual.aspectRatio !== input.aspectRatio) return 'ImagineArt uses the composer Aspect Ratio for Nano Banana 3. Reset the Nano Banana 3 aspect ratio.';
  if (actual.resolution !== input.resolution) return 'ImagineArt uses the composer Resolution for Nano Banana 3. Reset the Nano Banana 3 resolution.';
  if (actual.thinkingLevel !== DEFAULT_NANO_BANANA_3_OPTIONS.thinkingLevel) return 'ImagineArt does not support Nano Banana 3 thinking levels. Choose Medium or use fal.ai.';
  if (actual.outputFormat !== DEFAULT_NANO_BANANA_3_OPTIONS.outputFormat) return 'ImagineArt returns PNG images for Nano Banana 3. Choose PNG output.';
  if (actual.background !== DEFAULT_NANO_BANANA_3_OPTIONS.background) return 'ImagineArt does not support Nano Banana 3 background options. Choose Auto.';
  if (actual.numImages !== DEFAULT_NANO_BANANA_3_OPTIONS.numImages) return 'ImagineArt generates one image per Nano Banana 3 request.';
  if (actual.safetyTolerance !== DEFAULT_NANO_BANANA_3_OPTIONS.safetyTolerance) return 'ImagineArt does not support Nano Banana 3 safety tolerance options.';
  if (actual.limitGenerations !== DEFAULT_NANO_BANANA_3_OPTIONS.limitGenerations) return 'ImagineArt does not support Nano Banana 3 generation limits.';
  if (actual.enableWebSearch || actual.enableImageSearch) return 'ImagineArt does not support Nano Banana 3 search grounding.';
  if (actual.systemPrompt) return 'ImagineArt does not support a Nano Banana 3 system prompt.';
  if (actual.seed !== undefined) return 'ImagineArt does not support a Nano Banana 3 seed.';
  if (actual.syncMode !== DEFAULT_NANO_BANANA_3_OPTIONS.syncMode) return 'ImagineArt does not support Nano Banana 3 sync mode.';
  if (actual.videoUrl || actual.pdfUrl) return 'ImagineArt does not accept video or PDF inputs for Nano Banana 3.';
  if (actual.layers.length || actual.objects.length || actual.placement !== DEFAULT_NANO_BANANA_3_OPTIONS.placement || actual.useMarkedSecondImage || actual.perceptionTarget) {
    return 'ImagineArt does not support Nano Banana 3 layer, object, placement or marked-image options.';
  }
  return null;
};

export interface ImagineArtImageRequestInput {
  model: string;
  prompt: string;
  aspectRatio: string;
  resolution: string;
  imageUrls?: readonly string[];
  options?: OpenAIImageOptions;
  seedreamOptions?: SeedreamOptions;
  nanoBanana3Options?: NanoBanana3Options;
  hasEditRegion?: boolean;
  allowDataUrls?: boolean;
  validateUrls?: boolean;
}

export const validateImagineArtImageRequest = (input: ImagineArtImageRequestInput): string | null => {
  if (!isImagineArtImageModel(input.model)) return 'Unsupported ImagineArt image model.';
  if (typeof input.prompt !== 'string' || !input.prompt.trim()) return 'ImagineArt requires a prompt.';
  if (codePointLength(input.prompt) > IMAGINEART_PROMPT_MAX_LENGTH) {
    return `ImagineArt prompts must be at most ${IMAGINEART_PROMPT_MAX_LENGTH.toLocaleString('en-US')} characters. Shorten the prompt or choose another provider.`;
  }
  if (!IMAGINEART_APP_ASPECT_RATIOS.includes(input.aspectRatio as AspectRatio)) return 'Choose a supported ImagineArt aspect ratio.';
  const imageUrls = input.imageUrls ?? [];
  if (!Array.isArray(imageUrls)) return 'Invalid ImagineArt reference images.';
  const apiModel = resolveImagineArtApiModel(input.model, imageUrls.length > 0);
  const spec = getImagineArtApiSpec(apiModel);
  if (spec.resolutions === null) {
    if (input.resolution !== '1K') return `${spec.label} on ImagineArt does not accept a resolution setting. Choose 1K.`;
  } else if (!spec.resolutions.includes(input.resolution as Resolution)) {
    return `${spec.label} on ImagineArt supports ${spec.resolutions.join(', ')}. Choose a supported resolution or another provider.`;
  }
  if (spec.requiresReferences && imageUrls.length === 0) return `${spec.label} requires at least one reference image.`;
  if (imageUrls.length > spec.maxReferences) {
    return spec.maxReferences === 0
      ? `${spec.label} on ImagineArt does not accept reference images. Remove them or choose another model.`
      : `${spec.label} on ImagineArt accepts up to ${spec.maxReferences} reference images.`;
  }
  if (input.hasEditRegion) {
    return 'ImagineArt does not support a protected Edit area. Use a whole-image edit or choose another provider.';
  }
  const hasReferences = imageUrls.length > 0;
  if (input.model === 'gpt-image-2.6-sunburst') {
    const error = validateSunburstOptions(input.options);
    if (error) return error;
  } else if (input.model === 'seedream-5.5') {
    const error = validateSeedreamOptions(input.seedreamOptions, hasReferences);
    if (error) return error;
  } else if (input.model === 'gemini-nano-banana-3') {
    const error = validateNanoBanana3Options(input.nanoBanana3Options, { aspectRatio: input.aspectRatio, resolution: input.resolution, hasReferences });
    if (error) return error;
  }
  if (input.validateUrls !== false) {
    for (const url of imageUrls) {
      const error = validateReferenceUrl(url, input.allowDataUrls === true);
      if (error) return error;
    }
  }
  return null;
};

export const buildImagineArtImageRequest = (input: ImagineArtImageRequestInput): { model: string; input: Record<string, unknown> } => {
  const error = validateImagineArtImageRequest(input);
  if (error) throw new Error(error);
  const imageUrls = input.imageUrls ?? [];
  const apiModel = resolveImagineArtApiModel(input.model, imageUrls.length > 0);
  const spec = getImagineArtApiSpec(apiModel);
  return {
    model: apiModel,
    input: {
      prompt: input.prompt,
      aspect_ratio: input.aspectRatio,
      ...(spec.resolutions !== null ? { resolution: input.resolution } : {}),
      ...(imageUrls.length ? { image_urls: [...imageUrls] } : {}),
    },
  };
};

export interface ImagineArtStatusReport {
  http: number;
  body: {
    status?: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
    progress?: number;
    output?: string[];
    error?: string;
    credits?: number | null;
    retryable?: boolean;
    requestId?: string;
  };
  retryAfterSeconds?: number;
}

export const extractImagineArtOutputs = (data: Record<string, unknown>): string[] => {
  const images = Array.isArray(data.images) ? data.images : [];
  const urls: string[] = [];
  for (const item of images) {
    if (typeof item === 'string' && item) urls.push(item);
    else if (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string' && (item as { url: string }).url) urls.push((item as { url: string }).url);
  }
  return urls;
};

export const describeImagineArtFailure = (payload: unknown, fallback: string): string => {
  if (!payload || typeof payload !== 'object') return fallback;
  const record = payload as Record<string, unknown>;
  const nested = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : undefined;
  for (const value of [record.message, record.error, nested?.message, nested?.error]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  if (typeof record.code === 'number' || typeof record.code === 'string') return `${fallback} (code ${record.code})`;
  return fallback;
};
