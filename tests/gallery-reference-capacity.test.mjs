import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const start = app.indexOf('  const handleUseAsReference = async');
const controls = readFileSync(new URL('../src/components/Controls.tsx', import.meta.url), 'utf8');
const compiled = await build({ stdin: { contents: `
  import * as referenceHelpers from './src/lib/images/imageReferences';
  import { getH3MaxUIState } from './src/components/H3MaxSettings';
  ${controls.slice(controls.indexOf('const getH3ReferenceLimits ='), controls.indexOf('const isH3MetadataOnlyUpdate ='))}
  import { getHappyWanLimits, HAPPY_WAN_MODEL } from './src/lib/video/happyWan';
  import { getMagi2Limits } from './src/lib/video/magi2Config';
  import { OMNI_LIMITS, OMNI_MODEL } from './src/lib/video/omniFlash';
  import { EVO_H3_CAPABILITIES } from './src/lib/video/evoH3Max';
  import { isFalSeedanceModel, falSeedanceLimits } from './src/lib/video/falSeedance25';
  export const add = async (config, media = { id: 'gallery-result', mediaType: 'image', url: 'https://example.invalid/result.png' }) => {
    const { getReferenceImageLimit } = referenceHelpers;
    const galleryVideoDuration = async () => 5;
    const recreateLoadIdRef = { current: 0 }, setReferenceReads = () => {};
    const warnings = [], errors = [];
    const setConfig = update => { config = update(config); };
    const flushSync = run => run();
    const toast = { success() {}, warning: (...args) => warnings.push(args), error: (...args) => errors.push(args) };
    const workspaceStorage = { refreshMediaAccessUrl: async url => url };
    const fetch = async () => new Response('synthetic PNG bytes', { headers: { 'content-type': 'image/png' } });
    class FileReader { readAsDataURL() { this.result = 'data:image/png;base64,new-photo'; this.onloadend(); } }
    ${app.slice(start, app.indexOf('  // --- Template Handlers ---', start))}
    await handleUseAsReference(media);
    return { config, warnings, errors };
  };
`, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node' });
const { add } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const config = count => ({ mode: 'video', videoModel: 'seedance-2.5', videoOperation: 'generate', imageModel: 'gpt-image-2.6-sunburst',
  prompt: 'My video scene', referenceImages: Array.from({ length: count }, (_, i) => ({ id: `photo-${i}`, data: `data:image/png;base64,${i}`, mimeType: 'image/png' })) });

test('gallery Use as reference can fill the thirtieth supported Seedance image slot', async () => {
  const result = await add(config(29));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.config.referenceImages.length, 30);
  assert.equal(result.config.prompt, 'My video scene');
});
test('gallery additions preserve the two-image frame-only limit', async () => {
  const current = config(2); current.referenceImages[0].isFirstFrame = true;
  const result = await add(current);
  assert.equal(result.config, current);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0][1], /2 reference images/);
});
test('fal H3 gallery references share twelve slots but exclude keyframes and target audio', async () => {
  const draft = { ...config(8), videoModel: 'minimax-h3', videoProvider: 'fal', h3MaxMode: 'reference_to_video',
    referenceVideos: [{ id: 'v1' }, { id: 'v2' }], referenceAudios: [{ id: 'a1' }, { id: 'a2' }] };
  const video = { id: 'clip', mediaType: 'video', url: 'https://example.invalid/clip.mp4' };
  const fullImages = await add(draft), fullVideos = await add(draft, video);
  assert.equal(fullImages.config, draft);
  assert.equal(fullVideos.config, draft);
  assert.match(fullImages.warnings[0][1], /8 reference images/);
  assert.match(fullVideos.warnings[0][1], /2 reference videos/);

  const framed = await add({ ...draft, h3MaxOptions: { startImageId: 'photo-0' } });
  assert.equal(framed.config.referenceImages.length, 9);
  const scored = await add({ ...draft, ...config(9), videoModel: 'minimax-h3', referenceAudios: [{ id: 'score' }], h3MaxOptions: { useTargetAudio: true } }, video);
  assert.equal(scored.config.referenceVideos.length, 3);
});
test('gallery Use as reference respects Happy Wan limits (50 images, 10 videos)', async () => {
  const imgDraft = {
    mode: 'video', videoModel: 'happy-wan', videoOperation: 'generate', imageModel: 'gpt-image-2.6-sunburst',
    prompt: 'Happy Wan scene',
    referenceImages: Array.from({ length: 49 }, (_, i) => ({ id: `img-${i}`, data: `data:image/png;base64,${i}`, mimeType: 'image/png' })),
    referenceVideos: Array.from({ length: 9 }, (_, i) => ({ id: `vid-${i}`, url: `https://example.invalid/${i}.mp4`, mimeType: 'video/mp4', duration: 3 })),
  };
  const addedImg = await add(imgDraft);
  assert.equal(addedImg.config.referenceImages.length, 50);
  assert.deepEqual(addedImg.warnings, []);
  const fullImg = await add(addedImg.config);
  assert.equal(fullImg.config.referenceImages.length, 50);
  assert.match(fullImg.warnings[0][1], /50 reference images/);
  const addedVid = await add(addedImg.config, { id: 'vid-result', mediaType: 'video', url: 'https://example.invalid/new.mp4', prompt: 'clip' });
  assert.equal(addedVid.config.referenceVideos.length, 10);
  assert.deepEqual(addedVid.warnings, []);
  const fullVid = await add(addedVid.config, { id: 'vid-extra', mediaType: 'video', url: 'https://example.invalid/extra.mp4', prompt: 'clip' });
  assert.equal(fullVid.config.referenceVideos.length, 10);
  assert.match(fullVid.warnings[0][1], /10 reference videos/);
});
