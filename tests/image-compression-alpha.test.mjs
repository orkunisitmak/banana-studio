import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));

const compressionBundle = await build({
  entryPoints: ['src/services/imageCompression.ts'],
  absWorkingDir: root,
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
});
const { compressBase64Image } = await import(
  'data:text/javascript;base64,' + Buffer.from(compressionBundle.outputFiles[0].text).toString('base64')
);

const installDom = (t, {
  width = 2,
  height = 1,
  pixels,
  decodeFails = false,
  webpSupported = true,
  getImageDataFails = false,
} = {}) => {
  const calls = [];
  let canvas;
  const previousImage = globalThis.Image;
  const previousDocument = globalThis.document;
  const context = {
    fillStyle: '',
    globalCompositeOperation: 'source-over',
    save() {},
    restore() {},
    drawImage(_img, _x, _y, drawWidth, drawHeight) {
      calls.push({ op: 'drawImage', width: drawWidth, height: drawHeight });
    },
    fillRect(_x, _y, fillWidth, fillHeight) {
      calls.push({ op: 'fillRect', width: fillWidth, height: fillHeight, fillStyle: this.fillStyle, composite: this.globalCompositeOperation });
    },
    getImageData() {
      if (getImageDataFails) throw new Error('Pixels unavailable');
      return { data: pixels || new Uint8ClampedArray(width * height * 4).fill(255) };
    },
  };
  canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL(type, quality) {
      calls.push({ op: 'toDataURL', type, quality });
      if (type === 'image/webp' && !webpSupported) return 'data:image/png;base64,cG5n';
      return `data:${type};base64,${Buffer.from(type).toString('base64')}`;
    },
  };
  class MockImage {
    naturalWidth = width;
    naturalHeight = height;
    onload;
    onerror;
    set src(value) {
      this._src = value;
      queueMicrotask(() => decodeFails ? this.onerror?.(new Error('decode')) : this.onload?.());
    }
    get src() { return this._src; }
  }
  globalThis.Image = MockImage;
  globalThis.document = { createElement: tag => tag === 'canvas' ? canvas : {} };
  t.after(() => {
    if (previousImage === undefined) delete globalThis.Image; else globalThis.Image = previousImage;
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
  });
  return { calls, canvas };
};

test('a transparent PNG reference is encoded as WebP without a white backdrop', async t => {
  const pixels = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 0]);
  const { calls } = installDom(t, { pixels });
  const result = await compressBase64Image('AAAA', 'image/png');
  assert.equal(result.mimeType, 'image/webp');
  assert.equal(result.data, Buffer.from('image/webp').toString('base64'));
  assert.deepEqual(calls.map(call => call.op), ['drawImage', 'toDataURL']);
  assert.equal(calls[1].type, 'image/webp');
  assert.ok(!calls.some(call => call.op === 'fillRect'), 'transparent output must not be flattened onto white');
});

test('an opaque PNG or photo reference keeps the existing JPEG encoding', async t => {
  const { calls } = installDom(t, { width: 2, height: 2 });
  const result = await compressBase64Image('AAAA', 'image/png');
  assert.equal(result.mimeType, 'image/jpeg');
  assert.equal(result.data, Buffer.from('image/jpeg').toString('base64'));
  assert.deepEqual(calls.filter(call => call.op === 'toDataURL').map(call => call.type), ['image/jpeg']);
  assert.ok(!calls.some(call => call.op === 'fillRect'));
});

test('transparent references still fit the dimension cap', async t => {
  const pixels = new Uint8ClampedArray([0, 0, 0, 0]);
  const { canvas, calls } = installDom(t, { width: 3200, height: 1600, pixels });
  const result = await compressBase64Image('AAAA', 'image/png');
  assert.equal(result.mimeType, 'image/webp');
  assert.deepEqual([canvas.width, canvas.height], [1568, 784]);
  assert.equal(calls.find(call => call.op === 'drawImage').width, 1568);
});

test('when WebP encoding is unavailable the transparent reference falls back to flattened JPEG', async t => {
  const pixels = new Uint8ClampedArray([0, 0, 0, 0]);
  const { calls } = installDom(t, { pixels, webpSupported: false });
  const result = await compressBase64Image('AAAA', 'image/png');
  assert.equal(result.mimeType, 'image/jpeg');
  const flatten = calls.find(call => call.op === 'fillRect');
  assert.ok(flatten, 'white backdrop was not painted');
  assert.deepEqual([flatten.fillStyle, flatten.composite], ['#ffffff', 'destination-over']);
  assert.deepEqual(calls.filter(call => call.op === 'toDataURL').map(call => call.type), ['image/webp', 'image/jpeg']);
});

test('unreadable pixels preserve the existing opaque JPEG path', async t => {
  const { calls } = installDom(t, { getImageDataFails: true });
  const result = await compressBase64Image('AAAA', 'image/png');
  assert.equal(result.mimeType, 'image/jpeg');
  assert.deepEqual(calls.filter(call => call.op === 'toDataURL').map(call => call.type), ['image/jpeg']);
});

test('a decode failure returns the original payload and input MIME type', async t => {
  installDom(t, { decodeFails: true });
  t.mock.method(console, 'warn', () => {});
  const result = await compressBase64Image('data:image/png;base64,AAAA', 'image/png');
  assert.deepEqual(result, { data: 'AAAA', mimeType: 'image/png' });
});

test('an empty payload keeps the declared MIME type', async () => {
  assert.deepEqual(await compressBase64Image('', 'image/png'), { data: '', mimeType: 'image/png' });
});

const adapters = {
  authService: 'export const supabase = { auth: { getSession: async () => ({ data: { session: null } }) } }; export const logUsage = async () => {};',
  storageService: 'export const refreshMediaAccessUrl = async url => url;',
  providerRouting: 'export const selectProvider = async () => "openai";',
  imageCompression: 'export const compressBase64Image = async (data, mimeType) => ({ data: "d2VicA==", mimeType: "image/webp" });',
  openaiImageService: 'export function generateOpenAIImage() { throw new Error("unexpected image generation"); }',
};
const geminiBundle = await build({
  absWorkingDir: root,
  stdin: { contents: 'export { enhanceVideoPrompt } from "./src/services/geminiService";', resolveDir: root },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'workspace-io',
    setup(b) {
      b.onResolve({ filter: /^\.\/(authService|storageService|providerRouting|imageCompression|openaiImageService)$/ }, ({ path }) => ({ path: path.slice(2), namespace: 'adapter' }));
      b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({ path }) => ({ contents: adapters[path] }));
    },
  }],
});
const { enhanceVideoPrompt } = await import(
  'data:text/javascript;base64,' + Buffer.from(geminiBundle.outputFiles[0].contents).toString('base64')
);

test('Gemini prompt requests send the WebP MIME type returned by compression', async t => {
  const caption = JSON.stringify({
    global_caption: { core_caption: 'A logo on a sign.' },
    reference_bank: [],
    shot_timeline: [{ action: 'The camera pans.', time_range: [0, 5] }],
    audio_event_timeline: [],
    visible_text: [],
    generation_requirements: [],
  });
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: caption }));
  await enhanceVideoPrompt(
    'Pan across the sign.',
    [{ id: 'logo', data: 'iVBORw0KGgo=', mimeType: 'image/png' }],
    5,
    'magi-2',
    'generate',
    [],
    [],
    { model: 'gpt-6.2-sol', reasoningEffort: 'low', thinkingLevel: 'MEDIUM' },
    undefined,
    { mode: 'image_to_video', audioEnabled: false, aspectRatio: '16:9' },
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  const body = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
  const inline = body.contents.parts.find(part => part.inlineData).inlineData;
  assert.deepEqual(inline, { data: 'd2VicA==', mimeType: 'image/webp' });
});
