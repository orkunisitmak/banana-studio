import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    contents: `
      export * from './src/lib/images/imagineArt.ts';
      export { getImageCostPreview } from './src/lib/images/imageCostPreview.ts';
      export { MODEL_ROUTES, PROVIDER_KEYS, PROVIDER_LABELS, resolveProvider, isProviderChoice } from './src/lib/providers.ts';
      export { buildImagineArtImageRequest, getImagineArtImageCost, imagineArtUsageCost } from './src/lib/images/imagineArt.ts';
      export * from './api/_lib/imagineArt.ts';
    `,
    loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const api = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const prompt = 'A glass teapot of hibiscus tea on a sunlit windowsill';
const refs = ['https://asset.example.invalid/one.png', 'https://asset.example.invalid/two.png'];
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';

test('ImagineArt is a server-keyed provider with routing for existing and own image models', () => {
  assert.equal(api.PROVIDER_LABELS.imagineart, 'ImagineArt');
  assert.equal(api.PROVIDER_KEYS.imagineart, 'IMAGINE_API_KEY');
  assert.deepEqual(api.MODEL_ROUTES['imagineart-2.0'], ['imagineart']);
  assert.deepEqual(api.MODEL_ROUTES['z-image-turbo'], ['imagineart']);
  for (const model of ['gemini-3-pro-image-preview', 'gemini-nano-banana-2.1', 'gemini-nano-banana-3', 'seedream-5.5', 'gpt-image-2.6-sunburst']) {
    assert.ok(api.MODEL_ROUTES[model].includes('imagineart'), model);
    assert.equal(api.isProviderChoice(model, 'imagineart'), true);
    assert.equal(api.resolveProvider(model, 'imagineart', { imagineart: true }), 'imagineart');
  }
  assert.equal(api.isProviderChoice('imagineart-2.0', 'fal'), false);
  assert.equal(api.isProviderChoice('imagineart-2.0', 'auto'), true);
  assert.equal(api.resolveProvider('imagineart-2.0', undefined, { imagineart: true }), 'imagineart');
});

test('ImagineArt own models send only their documented inputs', () => {
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'imagineart-2.0', prompt, aspectRatio: '16:9', resolution: '1K' }), {
    model: 'imagineart-2.0', input: { prompt, aspect_ratio: '16:9' },
  });
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'imagineart-2.0-edit', prompt, aspectRatio: '4:3', resolution: '1K', imageUrls: refs }), {
    model: 'imagineart-2.0-edit', input: { prompt, aspect_ratio: '4:3', image_urls: refs },
  });
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'imagineart-1.5', prompt, aspectRatio: '1:1', resolution: '1K' }).input, { prompt, aspect_ratio: '1:1' });
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'z-image-turbo', prompt, aspectRatio: '9:16', resolution: '1K' }).input, { prompt, aspect_ratio: '9:16' });
  for (const model of ['imagineart-2.0', 'imagineart-1.5', 'imagineart-1.5-pro', 'z-image-turbo']) {
    assert.match(api.validateImagineArtImageRequest({ model, prompt, aspectRatio: '1:1', resolution: '2K' }), /does not accept a resolution/);
    assert.match(api.validateImagineArtImageRequest({ model, prompt, aspectRatio: '1:1', resolution: '1K', imageUrls: refs }), /does not accept reference images/);
  }
  assert.match(api.validateImagineArtImageRequest({ model: 'imagineart-2.0-edit', prompt, aspectRatio: '1:1', resolution: '1K' }), /requires at least one reference/);
  assert.match(api.validateImagineArtImageRequest({ model: 'imagineart-2.0-edit', prompt, aspectRatio: '1:1', resolution: '1K', imageUrls: [...refs, refs[0], refs[1]] }), /up to 3 reference/);
});

test('existing image models map to ImagineArt generate/edit variants and reject unsupported settings', () => {
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'gemini-nano-banana-3', prompt, aspectRatio: '16:9', resolution: '2K' }), {
    model: 'nano-banana-3', input: { prompt, aspect_ratio: '16:9', resolution: '2K' },
  });
  assert.deepEqual(api.buildImagineArtImageRequest({ model: 'gemini-nano-banana-3', prompt, aspectRatio: '16:9', resolution: '4K', imageUrls: refs }), {
    model: 'nano-banana-3-edit', input: { prompt, aspect_ratio: '16:9', resolution: '4K', image_urls: refs },
  });
  assert.equal(api.buildImagineArtImageRequest({ model: 'gemini-3-pro-image-preview', prompt, aspectRatio: '1:1', resolution: '4K' }).model, 'nano-banana-pro');
  assert.equal(api.buildImagineArtImageRequest({ model: 'seedream-5.5', prompt, aspectRatio: '1:1', resolution: '2K', imageUrls: refs, seedreamOptions: { mode: 'edit', imageSize: 'auto_2K', layerSize: 'auto', outputFormat: 'png', background: 'auto', numImages: 1, maxImages: 30, enableTextRecognition: false, watermark: false, syncMode: false, enableSafetyChecker: true } }).model, 'seedream-5.5-edit');
  assert.equal(api.buildImagineArtImageRequest({ model: 'gpt-image-2.6-sunburst', prompt, aspectRatio: '1:1', resolution: '2K' }).model, 'gpt-image-2.6-sunburst');
  assert.match(api.validateImagineArtImageRequest({ model: 'seedream-5.5', prompt, aspectRatio: '1:1', resolution: '4K' }), /supports 1K, 2K/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gemini-nano-banana-2.1', prompt, aspectRatio: '1:1', resolution: '2K' }), /supports 1K/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gpt-image-2.6-sunburst', prompt, aspectRatio: '1:1', resolution: '4K' }), /supports 1K, 2K/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gpt-image-2.6-sunburst', prompt, aspectRatio: '1:1', resolution: '1K', options: { quality: 'high' } }), /GPT Image 2\.6 quality/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gpt-image-2.6-sunburst', prompt, aspectRatio: '1:1', resolution: '1K', options: { outputFormat: 'svg' } }), /outputFormat/);
  assert.match(api.validateImagineArtImageRequest({ model: 'seedream-5.5', prompt, aspectRatio: '1:1', resolution: '1K', seedreamOptions: { mode: 'layerize' } }), /Layerize/);
  assert.match(api.validateImagineArtImageRequest({ model: 'seedream-5.5', prompt, aspectRatio: '1:1', resolution: '1K', seedreamOptions: { mode: 'text-to-image', watermark: true } }), /watermark/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gemini-nano-banana-3', prompt, aspectRatio: '1:1', resolution: '1K', nanoBanana3Options: { mode: 'svg-layering' } }), /Generate and Edit only/);
  assert.match(api.validateImagineArtImageRequest({ model: 'gemini-nano-banana-3', prompt, aspectRatio: '1:1', resolution: '1K', nanoBanana3Options: { thinkingLevel: 'high' } }), /thinking levels/);
  assert.match(api.validateImagineArtImageRequest({ model: 'imagineart-2.0', prompt, aspectRatio: '1:1', resolution: '1K', hasEditRegion: true }), /protected Edit area/);
});

test('prompt and reference limits are enforced before submission', () => {
  assert.match(api.validateImagineArtImageRequest({ model: 'imagineart-2.0', prompt: 'x'.repeat(2001), aspectRatio: '1:1', resolution: '1K' }), /2,000 characters/);
  assert.equal(api.validateImagineArtImageRequest({ model: 'imagineart-2.0', prompt: 'x'.repeat(2000), aspectRatio: '1:1', resolution: '1K' }), null);
  for (const url of ['http://asset.example.invalid/a.png', 'https://user:pass@asset.example.invalid/a.png', 'https://asset.example.invalid/' + 'a'.repeat(2049), 'data:image/png;base64,abc']) {
    assert.ok(api.validateImagineArtImageRequest({ model: 'imagineart-2.0-edit', prompt, aspectRatio: '1:1', resolution: '1K', imageUrls: [url] }), url.slice(0, 40));
  }
  assert.equal(api.validateImagineArtImageRequest({ model: 'imagineart-2.0-edit', prompt, aspectRatio: '1:1', resolution: '1K', imageUrls: [png], allowDataUrls: true }), null);
  assert.match(api.validateImagineArtImageRequest({ model: 'imagineart-2.0', prompt, aspectRatio: '21:9', resolution: '1K' }), /aspect ratio/);
});

test('ImagineArt costs follow the public credit table and feed previews', () => {
  const cases = [
    ['imagineart-2.0', '1K', 0.045], ['imagineart-2.0-edit', '1K', 0.075],
    ['imagineart-1.5', '1K', 0.03], ['imagineart-1.5-pro', '1K', 0.054], ['z-image-turbo', '1K', 0.015],
    ['gemini-3-pro-image-preview', '4K', 0.18], ['gemini-nano-banana-2.1', '1K', 0.024],
    ['gemini-nano-banana-3', '4K', 0.066], ['seedream-5.5', '2K', 0.018], ['gpt-image-2.6-sunburst', '2K', 0.081],
  ];
  for (const [model, resolution, usd] of cases) assert.equal(api.getImagineArtImageCost(model, resolution), usd, `${model} ${resolution}`);
  assert.deepEqual(api.imagineArtUsageCost(15, 'imagineart-2.0', '1K'), { usd: 0.045, source: 'provider_actual' });
  assert.deepEqual(api.imagineArtUsageCost(null, 'imagineart-2.0', '1K'), { usd: 0.045, source: 'provider_usage' });
  const own = api.getImageCostPreview({ imageModel: 'imagineart-2.0', imageProvider: 'imagineart', resolution: '1K', aspectRatio: '1:1', referenceImages: [] }, 2);
  assert.equal(own.min, 0.09); assert.equal(own.max, 0.09); assert.equal(own.basis, 'fixed');
  assert.match(own.label, /0\.090/);
  const existing = api.getImageCostPreview({ imageModel: 'gpt-image-2.6-sunburst', imageProvider: 'imagineart', resolution: '2K', aspectRatio: '1:1', referenceImages: [] }, 1);
  assert.equal(existing.max, 0.081);
});

test('ImagineArt submit and poll clients use Bearer auth, stubbed responses and transient flags', async t => {
  const calls = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/image/generate')) return Response.json({ status: 'success', data: { id: 'task-1', model: 'imagineart-2.0', status: 'pending', images: [] } }, { status: 202 });
    return Response.json({ status: 'success', data: { id: 'task-1', status: 'processing', images: [] } });
  });
  const submitted = await api.submitImagineArtImage('secret-key', { model: 'imagineart-2.0', input: { prompt, aspect_ratio: '1:1' } });
  assert.deepEqual(submitted, { id: 'task-1', status: 202 });
  assert.equal(calls[0].url, 'https://api.imagine.art/v1/image/generate');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer secret-key');
  assert.deepEqual(JSON.parse(calls[0].init.body), { model: 'imagineart-2.0', input: { prompt, aspect_ratio: '1:1' } });
  const running = await api.readImagineArtImageStatus('secret-key', 'task-1');
  assert.equal(running.http, 200); assert.equal(running.body.status, 'RUNNING');
  assert.equal(calls[1].url, 'https://api.imagine.art/v1/generations/task-1/status');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer secret-key');
  mock.mock.restore();

  const statusMock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).endsWith('/image/generate')) return Response.json({ status: 'error', code: 422, message: 'Content filter refused the prompt' }, { status: 422 });
    if (String(url).includes('/generations/done/status')) return Response.json({ status: 'success', data: { id: 'done', status: 'completed', images: [{ url: 'https://asset.imagine.art/processed/done' }], credits: 15 } });
    if (String(url).includes('/generations/failed/status')) return Response.json({ status: 'success', data: { id: 'failed', status: 'failed', message: 'Upstream failed' } });
    if (String(url).includes('/generations/limited/status')) return Response.json({ status: 'error', message: 'slow down' }, { status: 429, headers: { 'Retry-After': '7' } });
    if (String(url).includes('/generations/other/status')) return Response.json({ status: 'success', data: { id: 'different', status: 'completed', images: [] } });
    return new Response('not-json', { status: 502 });
  });
  await assert.rejects(() => api.submitImagineArtImage('secret-key', { model: 'imagineart-2.0', input: { prompt } }), /Content filter refused/);
  const done = await api.readImagineArtImageStatus('secret-key', 'done');
  assert.equal(done.body.status, 'SUCCEEDED'); assert.deepEqual(done.body.output, ['https://asset.imagine.art/processed/done']); assert.equal(done.body.credits, 15);
  const failed = await api.readImagineArtImageStatus('secret-key', 'failed');
  assert.equal(failed.body.status, 'FAILED'); assert.match(failed.body.error, /Upstream failed.*task ID was retained/);
  const limited = await api.readImagineArtImageStatus('secret-key', 'limited');
  assert.equal(limited.http, 429); assert.equal(limited.retryAfterSeconds, 7); assert.equal(limited.body.retryable, true);
  const other = await api.readImagineArtImageStatus('secret-key', 'other');
  assert.equal(other.http, 502); assert.equal(other.body.retryable, true);
  statusMock.mock.restore();
});

test('ImagineArt local data references use the documented three-step upload', async t => {
  const requests = [];
  let statusPolls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).endsWith('/assets/files/uploads')) return Response.json({ status: 'success', data: { id: 'upload-1', upload_url: 'https://upload.imagine.art/signed', content_type: 'image/png', content_length: 68 } }, { status: 201 });
    if (String(url) === 'https://upload.imagine.art/signed') return new Response(null, { status: 200 });
    if (String(url).endsWith('/assets/files/upload-1/status')) {
      statusPolls++;
      return Response.json({ status: 'success', data: { id: 'upload-1', status: statusPolls === 1 ? 'pending' : 'finished' } });
    }
    throw new Error('unexpected ' + url);
  });
  const url = await api.uploadImagineArtDataUrl('secret-key', png, { pollIntervalMs: 0 });
  assert.equal(url, 'https://asset.imagine.art/processed/upload-1');
  assert.equal(requests.length, 4);
  assert.equal(requests[0].init.headers.Authorization, 'Bearer secret-key');
  assert.equal(requests[1].init.headers.Authorization, undefined);
  assert.equal(requests[1].init.method, 'PUT');
  assert.equal(requests[1].init.headers['Content-Type'], 'image/png');
  assert.equal(requests[3].init.headers.Authorization, 'Bearer secret-key');
  mock.mock.restore();
});
