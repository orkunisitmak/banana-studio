import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({ stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts', contents: `
  export { buildGalleryImageEditConfig } from './src/components/galleryImageEdit';
  export { buildNanoBanana3Request, NANO_BANANA_3_MODEL } from './src/lib/images/nanoBanana3';
  export { prepareProtectedImageSource } from './src/services/imageEditService';` },
  bundle: true, write: false, platform: 'node', format: 'esm' });
const { buildGalleryImageEditConfig, buildNanoBanana3Request, NANO_BANANA_3_MODEL, prepareProtectedImageSource } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const region = { x: .1, y: .1, width: .2, height: .2 };
const source = { id: 'src', mediaType: 'image', url: 'https://x/src.png', prompt: 'A city.', createdAt: 1, imageModel: NANO_BANANA_3_MODEL };

test('a gallery edit does not resend the hidden inputs of the request that made the image', () => {
  const image = { ...source, nanoBanana3Options: { mode: 'video-to-image', videoUrl: 'https://x/source.mp4', pdfUrl: 'https://x/source.pdf', seed: 42, systemPrompt: 'Always add a neon border' } };
  const config = buildGalleryImageEditConfig(image, 'Remove the logo.', NANO_BANANA_3_MODEL, 1, { width: 1024, height: 1024 }, region);
  const { input } = buildNanoBanana3Request(config.nanoBanana3Options, config.prompt, ['https://x/src.png']);
  assert.deepEqual([input.video_url, input.pdf_url, input.seed], [undefined, undefined, undefined]);
  assert.equal(input.system_prompt, 'Always add a neon border');
});

test('an area edit keeps a 3:2 source with Nano Banana 3; other models still refuse an unsupported canvas', async t => {
  const previous = { Image: globalThis.Image, document: globalThis.document };
  t.after(() => Object.assign(globalThis, previous));
  globalThis.Image = class { naturalWidth = 1536; naturalHeight = 1024; async decode() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }) }) };
  const edit = model => prepareProtectedImageSource(buildGalleryImageEditConfig(source, 'Remove the logo.', model, 1, { width: 1536, height: 1024 }, region));
  assert.equal((await edit(NANO_BANANA_3_MODEL)).decoded.width, 1536);
  await assert.rejects(edit('gemini-nano-banana-2.1'), /cannot keep this source canvas/);
});
