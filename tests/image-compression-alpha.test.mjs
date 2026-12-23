import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const adapters = {
  authService: 'export const supabase = { auth: { getSession: async () => ({ data: { session: null } }) } }; export const logUsage = async () => {};',
  storageService: 'export const refreshMediaAccessUrl = async url => url;',
  providerRouting: 'export const selectProvider = async () => "evolink";',
  openaiImageService: 'export const generateOpenAIImage = 0;',
};
const bundle = await build({ stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
  export { compressBase64Image } from './src/services/imageCompression';
  export { enhancePrompt, enhanceVideoPrompt, brainstormIdeas } from './src/services/geminiService';` },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'workspace-io', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|providerRouting|openaiImageService)$/ }, ({ path }) => ({ path: path.split('/').pop(), namespace: 'adapter' }));
    b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({ path }) => ({ contents: adapters[path] }));
  } }] });
const { compressBase64Image, enhancePrompt, enhanceVideoPrompt, brainstormIdeas } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const textModel = { model: 'gpt-6.2-sol', reasoningEffort: 'low', thinkingLevel: 'MEDIUM' };

// `pixels` is what the canvas holds after drawing; toDataURL records the backdrop painted by then.
function browser(t, { pixels = [0, 0, 0, 255], webp = true, decodes = true } = {}) {
  const previous = { Image: globalThis.Image, document: globalThis.document };
  t.after(() => Object.assign(globalThis, previous));
  const context = { drawImage() {}, getImageData: () => ({ data: Uint8ClampedArray.from(pixels) }),
    fillRect() { this.backdrop = `${this.fillStyle} ${this.globalCompositeOperation}`; } };
  globalThis.Image = class { naturalWidth = 1; naturalHeight = 1; set src(_value) { queueMicrotask(() => decodes ? this.onload() : this.onerror()); } };
  globalThis.document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({ getContext: () => context,
    toDataURL: type => `data:${type === 'image/webp' && !webp ? 'image/png' : type};base64,${type.slice(6)}:${context.backdrop ?? 'none'}` }) };
}

test('a transparent reference keeps its alpha as WebP; a browser without WebP gets a white backdrop, not black', async t => {
  const transparent = [255, 0, 0, 255, 0, 0, 0, 128];
  browser(t, { pixels: transparent });
  assert.deepEqual(await compressBase64Image('AAAA', 'image/png'), { data: 'webp:none', mimeType: 'image/webp' });
  browser(t, { pixels: transparent, webp: false });
  assert.deepEqual(await compressBase64Image('AAAA', 'image/png'), { data: 'jpeg:#ffffff destination-over', mimeType: 'image/jpeg' });
  browser(t);
  assert.deepEqual(await compressBase64Image('AAAA', 'image/png'), { data: 'jpeg:none', mimeType: 'image/jpeg' }, 'an opaque photo stays a JPEG');
});

test('text models are told the type of the bytes they receive', async t => {
  t.mock.method(console, 'warn', () => {});
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => { sent.push(JSON.parse(init.body)); return Response.json({ text: 'A slow pan.' }); });
  browser(t, { pixels: [0, 0, 0, 0] });
  await enhanceVideoPrompt('A slow pan', [{ id: 'logo', data: 'AAAA', mimeType: 'image/png' }], 5, 'seedance-2.5', 'generate', [], [], textModel);
  browser(t, { decodes: false });
  await enhanceVideoPrompt('A slow pan', [{ id: 'photo', data: 'AAAA', mimeType: 'image/heic' }], 5, 'seedance-2.5', 'generate', [], [], textModel);
  assert.deepEqual(sent.map(body => body.contents.parts.find(part => part.inlineData).inlineData.mimeType), ['image/webp', 'image/heic']);
});

test('Cancel stops Enhance while it is still loading references', async t => {
  t.mock.method(console, 'error', () => {});
  const refs = ['a', 'b'].map(id => ({ id, data: `https://x/${id}.png`, mimeType: 'image/png' }));
  const settings = { imageModel: 'gemini-3-pro-image-preview', aspectRatio: '1:1', resolution: '1K' };
  for (const enhance of [options => enhancePrompt('A city.', refs, settings, options), options => enhanceVideoPrompt('A slow pan', refs, 5, 'seedance-2.5', 'generate', [], [], options)]) {
    const controller = new AbortController(), downloads = [];
    let started;
    const loading = new Promise(resolve => { started = resolve; });
    t.mock.method(globalThis, 'fetch', url => { downloads.push(url); started(); return new Promise(() => {}); });
    const pending = enhance({ ...textModel, signal: controller.signal });
    await loading;
    controller.abort(new Error('Cancelled'));
    await assert.rejects(pending, /Cancelled/);
    assert.deepEqual(downloads, [refs[0].data]);
  }
});

test('Brainstorm asks for as many different outfits as ideas', async t => {
  browser(t);
  let instruction;
  t.mock.method(globalThis, 'fetch', async (_url, init) => { instruction = JSON.parse(init.body).contents.parts.map(part => part.text || '').join('\n'); return Response.json({ text: '["One.","Two.","Three."]' }); });
  await brainstormIdeas([{ id: 'me', data: 'AAAA', mimeType: 'image/png', personId: 1 }], 'portrait', 'A portrait.', undefined, 3, { imageModel: 'gemini-3-pro-image-preview', aspectRatio: '1:1', resolution: '1K' }, textModel);
  assert.match(instruction, /Each of the 3 ideas/);
  assert.doesNotMatch(instruction, /\b5 (?:UNIQUE|ideas)/);
});
