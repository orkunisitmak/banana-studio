import type { NanoBanana3Options } from './nanoBanana3.js';

export const ANTIGRAVITY_NANO_BANANA_3_MODEL = 'gemini-nano-banana-3';

export interface AntigravityNanoBanana3Extras {
  hasVideo?: boolean;
  hasPdf?: boolean;
  videoUrl?: unknown;
  pdfUrl?: unknown;
}

const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

export function getAntigravityNanoBanana3Error(
  rawOptions?: Partial<NanoBanana3Options> | null,
  extras: AntigravityNanoBanana3Extras = {},
): string | null {
  const options = (rawOptions ?? {}) as Partial<NanoBanana3Options>;
  const mode = options.mode ?? 'generate';
  if (mode !== 'generate' && mode !== 'edit') {
    return `Gemini plan (Antigravity) supports only Nano Banana 3 Generate and Edit. ${mode} is available on fal.ai.`;
  }
  if (options.resolution === '8K') {
    return 'Gemini plan (Antigravity) supports Nano Banana 3 resolutions from 1K to 4K. Choose 1K–4K or use fal.ai for 8K.';
  }
  if (typeof options.numImages === 'number' && options.numImages > 1) {
    return 'Gemini plan (Antigravity) generates 1 image per call for Nano Banana 3. Choose 1 image or use fal.ai for multiple images.';
  }
  if (options.background === 'transparent') {
    return 'Transparent backgrounds are not supported for Nano Banana 3 on Gemini plan (Antigravity). Choose auto or opaque, or use fal.ai.';
  }
  if (hasText(options.videoUrl) || hasText(extras.videoUrl) || extras.hasVideo) {
    return 'Video inputs are not supported for Nano Banana 3 on Gemini plan (Antigravity). Use still-image references or fal.ai.';
  }
  if (hasText(options.pdfUrl) || hasText(extras.pdfUrl) || extras.hasPdf) {
    return 'PDF inputs are not supported for Nano Banana 3 on Gemini plan (Antigravity). Use still-image references or fal.ai.';
  }
  return null;
}
