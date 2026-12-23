import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  stdin: {
    contents: `
      export * from './src/lib/images/nanoBanana3.ts';
      export * from './src/lib/images/nanoBanana3PromptGuide.ts';
      export { getImageCostPreview } from './src/lib/images/imageCostPreview.ts';
      export { buildBinaryEditMaskPixels } from './src/lib/images/imageEditPixels.ts';
      export {
        buildSimpleBrainstormGuidance,
        buildCompactSunburstBrainstormGuidance,
        buildSunburstGuidance,
        prepareNanoBanana3Generation,
        supportsWholeImageEdit,
        validateImageGenerationReferences,
      } from './src/lib/images/imagePrompting.ts';
      export { getImagePromptContextKey, isImagePromptContextCurrent } from './src/lib/images/openaiImage.ts';
      export { getBrainstormSampleError } from './src/lib/brainstorm/brainstormGeneration.ts';
      export { createRecreateConfig } from './src/lib/gallery/recreateDraft.ts';
      export { originalDownloadExtension } from './src/lib/gallery/mediaDownload.ts';
      export { collectBatchDownload } from './src/lib/gallery/batchDownload.ts';
      export { buildGalleryImageEditConfig } from './src/components/galleryImageEdit.ts';
      export { DEFAULT_IMAGE_MODEL } from './src/types.ts';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const img1 = 'https://example.invalid/ref1.png';
const img2 = 'https://example.invalid/ref2.png';
const vid1 = 'https://example.invalid/clip.mp4';
const pdf1 = 'https://example.invalid/brief.pdf';

test('all seven Nano Banana 3 endpoints, enums, and OpenAPI payloads are mapped accurately', () => {
  assert.deepEqual(mod.NANO_BANANA_3_ALL_ENDPOINTS, [
    'google/nano-banana-3',
    'google/nano-banana-3/edit',
    'google/nano-banana-3/svg-layering',
    'google/nano-banana-3/layer-decomposition',
    'google/nano-banana-3/segment',
    'google/nano-banana-3/dense-perception',
    'google/nano-banana-3/video-to-image',
  ]);
  assert.equal(mod.NANO_BANANA_3_ASPECT_RATIOS.length, 15);
  assert.deepEqual(mod.NANO_BANANA_3_RESOLUTIONS, ['1K', '2K', '4K', '8K']);
  assert.deepEqual(mod.NANO_BANANA_3_THINKING_LEVELS, ['minimal', 'medium', 'high']);

  assert.throws(
    () => mod.buildNanoBanana3Request({ mode: 'generate', outputFormat: 'webp', background: 'transparent' }, 'Invalid format', []),
    /Transparent backgrounds require PNG/i,
  );

  const gen = mod.buildNanoBanana3Request(
    {
      mode: 'generate',
      aspectRatio: '16:9',
      resolution: '8K',
      thinkingLevel: 'high',
      outputFormat: 'png',
      background: 'transparent',
      numImages: 3,
      safetyTolerance: '2',
      limitGenerations: false,
      enableWebSearch: true,
      enableImageSearch: true,
      systemPrompt: 'Keep lighting crisp',
      seed: 42,
      syncMode: true,
      videoUrl: vid1, // leftover field must be stripped on generate
      pdfUrl: pdf1, // leftover field must be stripped on generate
    },
    'Studio bottle on transparent background',
    [],
  );
  assert.equal(gen.endpoint, 'google/nano-banana-3');
  assert.deepEqual(gen.input, {
    prompt: 'Studio bottle on transparent background',
    aspect_ratio: '16:9',
    resolution: '8K',
    thinking_level: 'high',
    output_format: 'png',
    background: 'transparent',
    num_images: 3,
    safety_tolerance: '2',
    limit_generations: false,
    enable_web_search: true,
    enable_image_search: true,
    system_prompt: 'Keep lighting crisp',
    seed: 42,
    sync_mode: true,
  });
  assert.equal(mod.getNanoBanana3DraftError({ mode: 'generate', videoUrl: vid1, pdfUrl: pdf1 }, 'Clean scene', []), null);

  // Attaching image references in generate auto-routes to edit endpoint cleanly
  const genWithRefs = mod.buildNanoBanana3Request({ mode: 'generate' }, 'Use @[Reference 1]', [img1]);
  assert.equal(genWithRefs.endpoint, 'google/nano-banana-3/edit');
  assert.deepEqual(genWithRefs.input.image_urls, [img1]);

  const edit = mod.buildNanoBanana3Request(
    { mode: 'edit', videoUrl: vid1, pdfUrl: pdf1, numImages: 2 },
    'Replace mug',
    [img1],
    { maskImageUrl: 'https://example.invalid/mask.png' },
  );
  assert.equal(edit.endpoint, 'google/nano-banana-3/edit');
  assert.equal(edit.input.mask_image_url, 'https://example.invalid/mask.png');
  assert.equal(edit.input.video_url, vid1);
  assert.equal(edit.input.pdf_url, pdf1);

  const svg = mod.buildNanoBanana3Request({ mode: 'svg-layering', systemPrompt: 'Flat vector' }, 'Geometric fox', [img1]);
  assert.equal(svg.endpoint, 'google/nano-banana-3/svg-layering');
  assert.deepEqual(svg.input.image_urls, [img1]);
  assert.equal(svg.input.system_prompt, 'Flat vector');

  const decompCount = mod.buildNanoBanana3Request({ mode: 'layer-decomposition', numLayers: 5 }, 'Separate layers', [img1]);
  assert.equal(decompCount.endpoint, 'google/nano-banana-3/layer-decomposition');
  assert.equal(decompCount.input.image_url, img1);
  assert.equal(decompCount.input.num_layers, 5);
  assert.equal(decompCount.input.layers, undefined);

  const decompNamed = mod.buildNanoBanana3Request(
    { mode: 'layer-decomposition', layers: ['sky', 'mountain', 'train'] },
    'Separate by description',
    [img1],
  );
  assert.deepEqual(decompNamed.input.layers, ['sky', 'mountain', 'train']);
  assert.equal(decompNamed.input.num_layers, undefined);

  const segment = mod.buildNanoBanana3Request(
    { mode: 'segment', objects: ['red cup', 'notebook'], placement: 'centered', useMarkedSecondImage: true },
    'Isolate objects',
    [img1, img2],
  );
  assert.equal(segment.endpoint, 'google/nano-banana-3/segment');
  assert.equal(segment.input.image_url, img1);
  assert.equal(segment.input.marked_image_url, img2);
  assert.equal(segment.input.placement, 'centered');
  assert.deepEqual(segment.input.objects, ['red cup', 'notebook']);

  const perception = mod.buildNanoBanana3Request(
    { mode: 'dense-perception', perceptionTask: 'metric_depth', perceptionTarget: 'train cars' },
    'Depth map',
    [img1],
  );
  assert.equal(perception.endpoint, 'google/nano-banana-3/dense-perception');
  assert.equal(perception.input.task, 'metric_depth');
  assert.equal(perception.input.target, 'train cars');

  const v2i = mod.buildNanoBanana3Request(
    { mode: 'video-to-image', videoUrl: vid1, numImages: 2, enableWebSearch: true },
    'Extract hero frame',
    [img1],
  );
  assert.equal(v2i.endpoint, 'google/nano-banana-3/video-to-image');
  assert.equal(v2i.input.video_url, vid1);
  assert.deepEqual(v2i.input.image_urls, [img1]);
  assert.equal(v2i.input.num_images, 2);
});

test('Nano Banana 3 validation rejects invalid modes, counts, and missing required sources', () => {
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3', { prompt: 'x', num_images: 5 }));
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3', { prompt: 'x', extra_field: 1 }));
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3/edit', { prompt: 'x', image_urls: Array(15).fill(img1) }));
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3/layer-decomposition', { prompt: 'x', image_url: img1, num_layers: 2 }));
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3/segment', { prompt: 'x', image_url: img1, objects: Array(11).fill('a') }));
  assert.ok(mod.validateNanoBanana3Input('google/nano-banana-3/video-to-image', { prompt: 'x', video_url: 'http://insecure.invalid/v.mp4' }));

  assert.match(mod.getNanoBanana3DraftError({ mode: 'layer-decomposition' }, 'Decompose', []), /1 source image/);
  assert.match(mod.getNanoBanana3DraftError({ mode: 'layer-decomposition', layers: ['one', 'two'] }, 'Decompose', [{ id: '1', data: img1, mimeType: 'image/png' }]) || '', /3–6 layers/);
  assert.match(mod.getNanoBanana3DraftError({ mode: 'generate' }, 'Edit area wrong mode', [{ id: '1', data: img1, mimeType: 'image/png', editRegion: { x: 0, y: 0, width: 0.5, height: 0.5 } }]) || '', /Edit mode/);
  assert.match(mod.getNanoBanana3DraftError({ mode: 'segment', useMarkedSecondImage: true }, 'Seg', [{ id: '1', data: img1, mimeType: 'image/png' }]) || '', /second marked/);

  const area = [{ id: '1', data: img1, mimeType: 'image/png', editRegion: { x: 0, y: 0, width: 0.5, height: 0.5 } }];
  assert.match(mod.getNanoBanana3DraftError({ mode: 'edit', resolution: '8K' }, 'Recolor the sign', area), /up to 4K/);
  assert.equal(mod.getNanoBanana3DraftError({ mode: 'edit', resolution: '4K' }, 'Recolor the sign', area), null);
  assert.equal(mod.getNanoBanana3DraftError({ mode: 'edit', resolution: '8K' }, 'Recolor the sign', [{ id: '1', data: img1, mimeType: 'image/png' }]), null);
});

test('Nano Banana 3 token cost preview covers 1K, 2K, 4K, 8K, multi-output bounds, and fallback reserve behavior', () => {
  const expectedSingle = {
    '1K': 1120 * 35.294 / 1_000_000,
    '2K': 1680 * 35.294 / 1_000_000,
    '4K': 3780 * 35.294 / 1_000_000,
    '8K': 11340 * 35.294 / 1_000_000,
  };
  for (const [resolution, expected] of Object.entries(expectedSingle)) {
    assert.ok(Math.abs(mod.estimateNanoBanana3OutputCost(resolution, 1) - expected) < 1e-9);
    const preview = mod.getImageCostPreview({
      imageModel: mod.NANO_BANANA_3_MODEL,
      imageProvider: 'fal',
      aspectRatio: '16:9',
      resolution,
      count: 1,
      nanoBanana3Options: { mode: 'generate', resolution, numImages: 1 },
    });
    assert.equal(preview.basis, 'output');
    assert.ok(Math.abs(preview.min - expected) < 1e-9);
    assert.ok(Math.abs(preview.max - expected) < 1e-9);
  }
  const multi = mod.getImageCostPreview({
    imageModel: mod.NANO_BANANA_3_MODEL,
    imageProvider: 'fal',
    aspectRatio: '16:9',
    resolution: '2K',
    count: 2,
    nanoBanana3Options: { mode: 'generate', resolution: '2K', numImages: 3 },
  });
  assert.equal(multi.basis, 'output');
  assert.ok(Math.abs(multi.min - expectedSingle['2K'] * 6) < 1e-9);
  assert.ok(Math.abs(multi.max - expectedSingle['2K'] * 6) < 1e-9);

  const segmentRange = mod.getImageCostPreview({
    imageModel: mod.NANO_BANANA_3_MODEL,
    imageProvider: 'fal',
    aspectRatio: 'auto',
    resolution: '1K',
    count: 1,
    nanoBanana3Options: { mode: 'segment', resolution: '1K', objects: [] },
  });
  assert.equal(segmentRange.basis, 'output');
  assert.ok(Math.abs(segmentRange.min - expectedSingle['1K']) < 1e-9);
  assert.ok(Math.abs(segmentRange.max - expectedSingle['1K'] * 10) < 1e-9);
});

test('buildBinaryEditMaskPixels paints white inside selected region and black outside', () => {
  const pixels = mod.buildBinaryEditMaskPixels(8, 8, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  assert.equal(pixels.length, 8 * 8 * 4);
  // Outside pixel (0, 0) -> black opaque
  assert.deepEqual(Array.from(pixels.slice(0, 4)), [0, 0, 0, 255]);
  // Inside pixel (4, 4) -> white opaque
  const center = (4 * 8 + 4) * 4;
  assert.deepEqual(Array.from(pixels.slice(center, center + 4)), [255, 255, 255, 255]);
});

test('Nano Banana 3 prompting guide wires Enhance, Brainstorm, Variation, and staleness detection across modes', () => {
  assert.equal(mod.supportsWholeImageEdit(mod.NANO_BANANA_3_MODEL), true);
  assert.doesNotThrow(() => mod.validateImageGenerationReferences({
    prompt: 'Studio scene',
    imageModel: mod.NANO_BANANA_3_MODEL,
    referenceImages: Array(14).fill(0).map((_, i) => ({ id: `r-${i}`, mimeType: 'image/png', data: img1 })),
  }));
  assert.throws(() => mod.validateImageGenerationReferences({
    prompt: 'Studio scene',
    imageModel: mod.NANO_BANANA_3_MODEL,
    referenceImages: Array(15).fill(0).map((_, i) => ({ id: `r-${i}`, mimeType: 'image/png', data: img1 })),
  }), /at most 14/);

  const transparentEnhance = mod.buildSunburstGuidance(
    'enhance',
    [],
    {
      imageModel: mod.NANO_BANANA_3_MODEL,
      aspectRatio: '1:1',
      resolution: '2K',
      nanoBanana3Options: { mode: 'generate', background: 'transparent' },
    },
    'simple',
    1,
    'Glass bottle sticker',
  );
  assert.match(transparentEnhance, /NANO BANANA 3 PROMPTING PRINCIPLES/);
  assert.match(transparentEnhance, /NATIVE ALPHA TRANSPARENCY/);
  assert.match(transparentEnhance, /checkerboard/i);

  for (const mode of mod.NANO_BANANA_3_MODES) {
    const refs = mode === 'generate' ? [] : [{ id: 'r1', label: 'Reference 1', mimeType: 'image/png', data: img1, role: 'person' }];
    const settings = {
      imageModel: mod.NANO_BANANA_3_MODEL,
      aspectRatio: '16:9',
      resolution: '2K',
      nanoBanana3Options: { mode, perceptionTask: 'surface_normals', perceptionTarget: 'hoodie', objects: ['mug'] },
    };
    const guidance = mod.buildSunburstGuidance('enhance', refs, settings, 'simple', 1, 'Scene brief');
    assert.ok(guidance.length > 200);
    const modeNote = mod.buildNanoBanana3ModeGuidance(settings.nanoBanana3Options, refs.length > 0, false);
    assert.ok(modeNote.length > 40);
    const prepared = mod.prepareNanoBanana3Generation('Scene brief', refs, settings);
    assert.ok(typeof prepared.prompt === 'string');
    assert.doesNotMatch(prepared.prompt, /Avoid plastic-looking skin/);
  }

  const ytBrainstorm = mod.buildSunburstGuidance(
    'brainstorm',
    [{ id: 'p1', label: 'Orkun2', personId: '1', personName: 'Orkun2', mimeType: 'image/png', data: img1, role: 'person' }],
    {
      imageModel: mod.NANO_BANANA_3_MODEL,
      aspectRatio: '16:9',
      resolution: '2K',
      imagePromptCategory: 'youtube_thumbnail',
      brainstormNoText: true,
      nanoBanana3Options: { mode: 'generate', resolution: '2K', thinkingLevel: 'medium', background: 'auto' },
    },
    'youtube_thumbnail',
    5,
    'Kerala Express train in India',
  );
  assert.match(ytBrainstorm, /Nano Banana 3/i);
  assert.match(ytBrainstorm, /THUMBNAIL SCOPE/);
  assert.match(ytBrainstorm, /NANO BANANA 3 PROMPTING PRINCIPLES/);

  const simpleBrainstorm = mod.buildSimpleBrainstormGuidance(
    [],
    { imageModel: mod.NANO_BANANA_3_MODEL, aspectRatio: '1:1', resolution: '2K', nanoBanana3Options: { mode: 'generate' } },
    5,
    'Simple prompt',
  );
  assert.match(simpleBrainstorm, /Nano Banana 3/);

  const baseCtx = {
    imageModel: mod.NANO_BANANA_3_MODEL,
    referenceImages: [],
    imagePromptCategory: 'youtube_thumbnail',
    nanoBanana3Options: { mode: 'generate', resolution: '2K', thinkingLevel: 'medium', background: 'auto' },
  };
  const key = mod.getImagePromptContextKey(baseCtx);
  assert.equal(mod.isImagePromptContextCurrent(key, { ...baseCtx, nanoBanana3Options: { mode: 'edit', resolution: '2K', thinkingLevel: 'medium', background: 'auto' } }), false);
  assert.equal(mod.isImagePromptContextCurrent(key, { ...baseCtx, nanoBanana3Options: { mode: 'generate', resolution: '2K', thinkingLevel: 'medium', background: 'transparent' } }), false);
  assert.equal(mod.isImagePromptContextCurrent(key, { ...baseCtx, nanoBanana3Options: { mode: 'generate', resolution: '4K', thinkingLevel: 'high', background: 'auto' } }), true);
  assert.equal(mod.isImagePromptContextCurrent(key, baseCtx), true);
});

test('Brainstorm sample_first guard, recreate, and batch/original download helpers handle Nano Banana 3', async () => {
  assert.ok(mod.getBrainstormSampleError({ imageModel: mod.NANO_BANANA_3_MODEL, nanoBanana3Options: { mode: 'generate', numImages: 2 } }));
  assert.ok(mod.getBrainstormSampleError({ imageModel: mod.NANO_BANANA_3_MODEL, nanoBanana3Options: { mode: 'layer-decomposition', numLayers: 4 } }));
  assert.equal(mod.getBrainstormSampleError({ imageModel: mod.NANO_BANANA_3_MODEL, nanoBanana3Options: { mode: 'generate', numImages: 1 } }), null);

  const recreated = mod.createRecreateConfig({
    id: 'nb3-item',
    mediaType: 'image',
    prompt: 'Train exterior',
    referenceImages: [],
    imageModel: mod.NANO_BANANA_3_MODEL,
    generationProvider: 'fal',
    nanoBanana3Options: { mode: 'svg-layering', thinkingLevel: 'high' },
  }, mod.NANO_BANANA_3_MODEL);
  assert.equal(recreated.imageModel, mod.NANO_BANANA_3_MODEL);
  assert.equal(recreated.nanoBanana3Options.mode, 'svg-layering');

  assert.equal(mod.originalDownloadExtension({ mediaType: 'image', nanoBanana3Options: { outputFormat: 'webp' } }, ''), 'webp');
  assert.equal(mod.originalDownloadExtension({ mediaType: 'image', nanoBanana3Options: { outputFormat: 'jpeg' } }, ''), 'jpg');

  const collected = await mod.collectBatchDownload(
    ['svg-item'],
    [{
      id: 'svg-item',
      url: 'https://example.invalid/preview.png',
      mediaType: 'image',
      nanoBanana3Options: { outputFormat: 'png' },
      nanoBanana3Result: {
        mode: 'svg-layering',
        images: [{ url: 'https://example.invalid/preview.png', file_name: 'preview.png' }],
        svg: { url: 'https://example.invalid/vector.svg', file_name: 'vector.svg' },
      },
    }],
    async url => new Response(url.endsWith('.svg') ? '<svg xmlns="http://www.w3.org/2000/svg"></svg>' : 'PNG', {
      status: 200,
      headers: { 'Content-Type': url.endsWith('.svg') ? 'image/svg+xml' : 'image/png' },
    }),
  );
  assert.equal(collected.failed, 0);
  assert.deepEqual(collected.files.map(f => f.name), [
    'banana-svg-item/0.png',
    'banana-svg-item/vector.svg',
    'banana-svg-item/manifest.json',
  ]);
});

test('Nano Banana 3 supports Gallery editing both WITH mask and WITHOUT mask (text-based whole image)', () => {
  const sourceMedia = {
    id: 'mug-1',
    url: img1,
    prompt: 'Red ceramic mug',
    aspectRatio: '1:1',
    resolution: '2K',
    imageModel: mod.NANO_BANANA_3_MODEL,
  };
  const donorRef = { id: 'donor-1', data: img2, mimeType: 'image/png' };
  const region = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

  const maskedCfg = mod.buildGalleryImageEditConfig(
    sourceMedia,
    'Change handle to cobalt blue',
    mod.NANO_BANANA_3_MODEL,
    1,
    { width: 1024, height: 1024 },
    region,
    [donorRef],
  );
  assert.equal(maskedCfg.referenceImages[0].editRegion, region);
  assert.equal(maskedCfg.referenceImages[0].editScope, undefined);
  const maskedReq = mod.buildNanoBanana3Request(
    maskedCfg.nanoBanana3Options,
    maskedCfg.prompt,
    [img1, img2],
    { maskImageUrl: 'https://example.invalid/mask.png' },
  );
  assert.equal(maskedReq.endpoint, 'google/nano-banana-3/edit');
  assert.equal(maskedReq.input.mask_image_url, 'https://example.invalid/mask.png');

  const unmaskedCfg = mod.buildGalleryImageEditConfig(
    sourceMedia,
    'Switch the background to a warm wooden table',
    mod.NANO_BANANA_3_MODEL,
    1,
    { width: 1024, height: 1024 },
    undefined,
    [donorRef],
    'image',
  );
  assert.equal(unmaskedCfg.referenceImages[0].editRegion, undefined);
  assert.equal(unmaskedCfg.referenceImages[0].editScope, 'image');
  assert.equal(unmaskedCfg.referenceImages[0].isEditSource, true);
  assert.equal(unmaskedCfg.nanoBanana3Options.mode, 'edit');
  const unmaskedReq = mod.buildNanoBanana3Request(
    unmaskedCfg.nanoBanana3Options,
    unmaskedCfg.prompt,
    [img1, img2],
  );
  assert.equal(unmaskedReq.endpoint, 'google/nano-banana-3/edit');
  assert.equal(unmaskedReq.input.mask_image_url, undefined);
});
