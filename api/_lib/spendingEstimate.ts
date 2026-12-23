import type { GenerationConfig } from '../../src/types.js';
import { getImageCostPreview } from '../../src/lib/images/imageCostPreview.js';
import { NANO_BANANA_3_MODEL, normalizeNanoBanana3Options } from '../../src/lib/images/nanoBanana3.js';
import { estimateFalSeedance25RangeUsd, estimateFalSeedance25Usd } from '../../src/lib/video/falSeedance25.js';
import type { SpendingEstimate } from './spendingLimit.js';

type ImageRequest = Pick<GenerationConfig, 'resolution' | 'aspectRatio' | 'seedreamOptions' | 'nanoBanana3Options'> & {
  model: string; provider?: string; options?: GenerationConfig['openaiImageOptions']; referenceImages?: unknown[];
};

/** The price the composer shows, but only where it is the whole price. Token-billed models
 * preview the output alone, so they stay unpriced and follow the unknown-cost rule. */
export function estimateImageRequest(request: ImageRequest): SpendingEstimate {
  const preview = getImageCostPreview({ ...request, imageModel: request.model, imageProvider: request.provider,
    openaiImageOptions: request.options, referenceImages: request.referenceImages ?? [] } as unknown as GenerationConfig, 1);
  const nb3 = request.model === NANO_BANANA_3_MODEL ? normalizeNanoBanana3Options(request.nanoBanana3Options, request) : undefined;
  return { model: request.model, usd: preview.basis === 'fixed' ? preview.max : null,
    // The same count its usage record will carry.
    units: nb3 && ['generate', 'edit', 'video-to-image'].includes(nb3.mode) ? nb3.numImages : 1 };
}

/** fal's published Seedance rate; an automatic length is held at its longest. */
export function estimateFalSeedanceRequest(body: { mode?: string; quality?: string; duration?: number | 'auto'; draft?: boolean; videoUrls?: string[]; videoDurations?: number[] }): number | undefined {
  const config = {
    videoQuality: body.quality ?? '720p', videoDuration: typeof body.duration === 'number' ? body.duration : -1,
    videoOperation: body.mode === 'video_edit' ? 'edit' : body.mode === 'video_extend' ? 'extend' : 'generate',
    falSeedanceOptions: { draft: body.draft }, referenceVideos: (body.videoUrls ?? []).map((_, index) => ({ duration: body.videoDurations?.[index] })),
  };
  return estimateFalSeedance25Usd(config) ?? estimateFalSeedance25RangeUsd(config)?.max;
}
