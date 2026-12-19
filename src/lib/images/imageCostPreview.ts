import { estimateImageCost, type GeneratedMedia, type GenerationConfig, type OpenAIImageOptions } from '../../types';
import { calculateOpenAIImageCost, getOpenAIImageOptions, getOpenAIImageSize, GPT_IMAGE_26_SUNBURST_MODEL, isOpenAIImageModel, validateOpenAIImageOptions, validateOpenAIImageSize } from './openaiImage';
import { estimateNanoBanana21OutputCost, NANO_BANANA_21_MODEL } from './nanoBanana21';
import { estimateNanoBanana3OutputCost, getNanoBanana3OutputCountBounds, NANO_BANANA_3_MODEL, normalizeNanoBanana3Options } from './nanoBanana3';
import { DEFAULT_SEEDREAM_OPTIONS, SEEDREAM_MODEL } from './seedream55';
import { getSeedreamCostBounds } from './seedreamPricing';
import { getImagineArtImageCost, isImagineArtImageModel, isImagineArtOwnImageModel } from './imagineArt';

const dollars = (value: number) => `$${value > 0 && value < 0.001 ? value.toPrecision(3) : value.toFixed(value > 0 && value < 1 ? 3 : 2)}`;
export interface ImageCostPreview {
  min: number | null;
  max: number | null;
  label: string;
  description: string;
  note: string;
  basis: 'output' | 'history' | 'fixed' | 'unknown';
}

export type ImageCostSample = Pick<GeneratedMedia, 'id' | 'generationProvider' | 'imageModel' | 'openaiImageOptions' | 'imageRequestedSize' | 'imageOutputSize' | 'imageGenerationReferenceIds' | 'referenceImages' | 'openaiUsage' | 'generationCost'> & { createdAt?: number };

// Similar input workloads, without requiring the same reference photo IDs.
const referenceBucket = (count: number) => count <= 1 ? count : count <= 4 ? 2 : count <= 8 ? 3 : 4;

const getGpt26CostPreview = (config: CostConfig, options: OpenAIImageOptions, size: string, count: number, history: ImageCostSample[]): ImageCostPreview => {
  // Gallery and history can both contain a generation. Keep one charge per ID,
  // preferring a reconciled amount (including zero) over token calculations.
  const byId = new Map<string, { sample: ImageCostSample; usd: number; priority: number }>();
  for (const sample of history) {
    if (!sample.id || sample.imageModel !== GPT_IMAGE_26_SUNBURST_MODEL) continue;
    const recorded = sample.generationCost;
    const confirmed = recorded && (recorded.source === 'provider_actual' || recorded.source === 'provider_usage')
      && Number.isFinite(recorded.usd) && recorded.usd >= 0 ? recorded : null;
    const usd = confirmed?.usd ?? (sample.generationProvider === 'fal' ? null : calculateOpenAIImageCost(sample.openaiUsage));
    if (usd == null || !Number.isFinite(usd)) continue;
    const priority = confirmed?.source === 'provider_actual' ? 2 : confirmed ? 1 : 0;
    const previous = byId.get(sample.id);
    if (!previous) {
      byId.set(sample.id, { sample, usd, priority });
      continue;
    }
    if (priority > previous.priority) {
      previous.usd = usd;
      previous.priority = priority;
    }
    // A lite gallery copy can lack inputs present on the saved generation.
    if (Array.isArray(sample.imageGenerationReferenceIds) || (!previous.sample.imageGenerationReferenceIds
      && (sample.referenceImages?.length ?? 0) > (previous.sample.referenceImages?.length ?? 0))) previous.sample = sample;
  }
  const records = Array.from(byId.values(), ({ sample, usd }) => {
    const imageTokens = (sample.openaiUsage?.input_tokens_details as { image_tokens?: number } | undefined)?.image_tokens;
    // Context-only attachments are not sent to the provider.
    const refs = Array.isArray(sample.imageGenerationReferenceIds) ? referenceBucket(sample.imageGenerationReferenceIds.length)
      : Array.isArray(sample.referenceImages) && (sample.referenceImages.length || (imageTokens ?? 0) === 0)
        ? referenceBucket(sample.referenceImages.length) : null;
    return { sample, usd, refs, options: getOpenAIImageOptions(sample.openaiImageOptions, sample.imageModel) };
  }).sort((a, b) => (b.sample.createdAt || 0) - (a.sample.createdAt || 0));
  const bucket = referenceBucket(config.referenceImages.length);
  const sameSizeQuality = (record: typeof records[number]) => record.sample.imageRequestedSize === size && record.options.quality === options.quality;
  const exact = records.filter(record => sameSizeQuality(record) && record.options.complexity === options.complexity
    && record.options.outputFormat === options.outputFormat && record.refs === bucket
    && (options.outputFormat !== 'gif' || record.options.gifFrameCount === options.gifFrameCount));
  // Prefer the same size and quality; if neither exists, use the closest known
  // workload and explicitly label it as similar instead of inventing a table.
  const distance = (record: typeof records[number]) =>
    Number(record.sample.imageRequestedSize !== size) * 100 + Number(record.options.quality !== options.quality) * 50
    + Number(record.options.outputFormat !== options.outputFormat) * 10 + Number(record.options.complexity !== options.complexity) * 5
    + Math.abs((record.refs ?? 5) - bucket) + (options.outputFormat === 'gif' ? Math.abs((record.options.gifFrameCount || 0) - options.gifFrameCount!) : 0);
  const same = records.filter(sameSizeQuality);
  const candidates = same.length ? same : records;
  const nearest = candidates.length ? Math.min(...candidates.map(distance)) : Infinity;
  const matching = (exact.length ? exact : candidates.filter(record => distance(record) === nearest)).slice(0, 10);
  if (!matching.length) return {
    min: null, max: null, label: '$30 / 1M output tokens', basis: 'unknown', note: 'Prompt and references extra',
    description: 'GPT Image 2.6 Sunburst bills $5 / 1M text input tokens, $8 / 1M image input tokens and $30 / 1M image output tokens. No usable Sunburst 2.6 cost history is available. Actual cost is saved from provider usage after generation.',
  };
  const costs = matching.map(record => record.usd).sort((a, b) => a - b);
  const middle = Math.floor(costs.length / 2);
  const unit = costs.length % 2 ? costs[middle] : (costs[middle - 1] + costs[middle]) / 2;
  const total = unit * count;
  const similar = exact.length ? '' : ' (similar settings)';
  return {
    min: total, max: total, basis: 'history',
    label: `${count === 1 ? '' : `~${dollars(total)} total · `}~${dollars(unit)} / image${similar}`,
    note: `${matching.length} ${exact.length ? 'matching' : 'similar'} generation${matching.length === 1 ? '' : 's'} · Median recorded cost`,
    description: `Estimated total for ${count} image${count === 1 ? '' : 's'}: ${dollars(total)}, including prompt, reference and output costs. Median of the last ${matching.length} recorded Sunburst 2.6 costs with ${exact.length ? 'matching model, size, quality, complexity, format and reference-count bucket (0, 1, 2–4, 5–8, 9–16)' : 'the nearest available settings, preferring the same size and quality'}. Prompt changes and caching can change the final cost; this is not a spending limit.`,
  };
};

type CostConfig = Pick<GenerationConfig, 'imageProvider' | 'imageModel' | 'resolution' | 'aspectRatio' | 'openaiImageOptions' | 'seedreamOptions' | 'nanoBanana3Options' | 'referenceImages' | 'count'>;
export const getImageCostPreview = (config: CostConfig, count = config.count, history: ImageCostSample[] = []): ImageCostPreview => {
  // Reject invalid draft counts before selecting a model-specific estimator.
  // Otherwise zero, fractional, negative or non-finite counts can display a
  // misleading $0 or negative price for a potentially billable operation.
  if (!Number.isSafeInteger(count) || count < 1) {
    return { min: null, max: null, label: 'Choose valid image count',
      description: 'Choose a positive whole number of images before estimating generation cost.',
      note: '', basis: 'unknown' };
  }
  if (config.imageProvider && config.imageProvider !== 'fal' && config.imageProvider !== 'imagineart' && !(isOpenAIImageModel(config.imageModel) && config.imageProvider === 'openai')) return { min: null, max: null, label: 'Provider usage-based', description: 'This route uses the selected provider’s billing. Actual cost is shown when returned; another provider’s estimate is not used.', note: '', basis: 'unknown' };
  if ((config.imageProvider === 'imagineart' && isImagineArtImageModel(config.imageModel)) || isImagineArtOwnImageModel(config.imageModel)) {
    const unit = getImagineArtImageCost(config.imageModel, config.resolution);
    const total = unit == null ? null : Number((unit * count).toFixed(6));
    return {
      min: total, max: total,
      label: total == null ? 'Usage-based' : `~${dollars(total)}`,
      note: 'Public ImagineArt cost table',
      description: total == null
        ? 'ImagineArt cost could not be estimated for these settings.'
        : `Estimated ImagineArt charge for ${count} image${count === 1 ? '' : 's'} at $0.003 per credit from ImagineArt's public cost table. Actual credits are recorded when the task completes.`,
      basis: total == null ? 'unknown' : 'fixed',
    };
  }
  if (config.imageModel === SEEDREAM_MODEL) {
    const options = { ...DEFAULT_SEEDREAM_OPTIONS, ...config.seedreamOptions };
    const layerize = options.mode === 'layerize';
    // Here count means requests (one per idea), not images in a native batch.
    const range = getSeedreamCostBounds(options, config.referenceImages.length, layerize ? 1 : options.numImages, layerize ? options.maxImages : options.numImages);
    if (!range) return { min: null, max: null, label: 'Choose valid image count', description: 'Choose a valid number of outputs.', note: '', basis: 'unknown' };
    const min = Number((range.min * count).toFixed(4));
    const max = Number((range.max * count).toFixed(4));
    return { min, max, basis: 'fixed', label: min === max ? `~$${min}` : `~$${min}–$${max}`, note: 'Billed by fal.ai',
      description: layerize ? 'Estimated range for the base and separated layers, including one source-image fee per request. Final cost depends on the returned images.'
        : 'Estimated fal.ai charge for all outputs, including each reference image fee for each edited output.' };
  }
  if (config.imageModel === NANO_BANANA_21_MODEL) {
    const cost = estimateNanoBanana21OutputCost(config.resolution, count);
    return { min: cost, max: cost, label: cost == null ? 'Usage-based' : `~${dollars(cost)} output`,
      description: `Representative output-image estimate for ${count} image${count === 1 ? '' : 's'}. Nano Banana 2.1 bills tokens: prompt, reference images and High thinking cost extra for every image. This is not a total price or spending limit; the queue does not return final token usage.`,
      note: 'Input and thinking extra', basis: cost == null ? 'unknown' : 'output' };
  }
  if (config.imageModel === NANO_BANANA_3_MODEL) {
    const options = normalizeNanoBanana3Options(config.nanoBanana3Options, config);
    const bounds = getNanoBanana3OutputCountBounds(options);
    const min = estimateNanoBanana3OutputCost(options.resolution, bounds.min * count);
    const max = estimateNanoBanana3OutputCost(options.resolution, bounds.max * count);
    const totalLabel = min == null || max == null
      ? 'Usage-based'
      : min === max
        ? `~${dollars(min)} output`
        : `~${dollars(min)}–${dollars(max)} output`;
    const isSvg = options.mode === 'svg-layering';
    return {
      min, max,
      label: totalLabel,
      note: 'Input & thinking extra · fal.ai',
      basis: min == null ? 'unknown' : 'output',
      description: isSvg
        ? `Representative ${options.resolution} output estimate for ${count} SVG layering request${count === 1 ? '' : 's'} ($35.294 / 1M output image tokens, $8.823 / 1M text/SVG/thinking tokens, $1.764 / 1M input tokens).`
        : `Representative ${options.resolution} output-image estimate for ${count} request${count === 1 ? '' : 's'} (${bounds.min === bounds.max ? `${bounds.min * count}` : `${bounds.min * count}–${bounds.max * count}`} output image${bounds.max * count === 1 ? '' : 's'} at $35.294 / 1M output image tokens: 1K=1,120, 2K=1,680, 4K=3,780, 8K=11,340 tokens). Prompt, attached media ($1.764 / 1M) and ${options.thinkingLevel} thinking ($8.823 / 1M) are billed extra by fal.ai.`,
    };
  }
  if (!isOpenAIImageModel(config.imageModel)) {
    const cost = estimateImageCost(config.imageModel, config.resolution, count, config.aspectRatio, config.referenceImages.length > 0);
    return { min: cost, max: cost, label: cost == null ? 'Usage-based' : `~$${cost.toFixed(2)}`, description: 'Estimated generation cost.', note: '', basis: cost == null ? 'unknown' : 'fixed' };
  }
  const options = getOpenAIImageOptions(config.openaiImageOptions, config.imageModel);
  const size = getOpenAIImageSize(config);
  if (validateOpenAIImageOptions(options, config.imageModel) || validateOpenAIImageSize(size, options.outputFormat)) {
    return { min: null, max: null, label: 'Choose valid size', description: 'Choose valid image settings to preview cost.', note: '', basis: 'unknown' };
  }
  const fal = config.imageProvider === 'fal';
  const providerHistory = history.filter(sample => fal ? sample.generationProvider === 'fal' : !sample.generationProvider || sample.generationProvider === 'openai');
  const preview = getGpt26CostPreview(config, options, size, count, providerHistory);
  if (!fal || preview.basis === 'history') return preview;
  return { min: null, max: null, label: 'Usage-based', basis: 'unknown', note: 'Billed by fal.ai',
    description: 'fal.ai determines the charge from the image settings and usage.' };
};
