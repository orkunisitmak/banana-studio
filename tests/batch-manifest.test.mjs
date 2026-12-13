import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const compiled = await build({ entryPoints: ['src/lib/gallery/batchManifest.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node' });
const { buildBatchManifest, loadManifestMedia, settleWithin } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const media = [
  { id: 'a', url: 'https://cdn/a?token=secret', mediaType: 'image', prompt: 'A pear', originalPrompt: 'pear', imageGenerationPrompt: 'A pear [ref: Me]',
    imageModel: 'gemini-3-pro-image-preview', generationProvider: 'gemini', aspectRatio: '16:9', resolution: '2K', createdAt: Date.UTC(2026, 9, 30),
    referenceImages: [{ id: 'r1', data: 'data:image/png;base64,xx', mimeType: 'image/png', personName: 'Me' }, { id: 'r2', data: 'https://cdn/r2?sig=1', mimeType: 'image/png' }] },
  { id: 'v', url: 'https://cdn/v', mediaType: 'video', prompt: 'Pan', videoModel: 'seedance-2.5', videoAspectRatio: '9:16', videoQuality: '1080p',
    videoDuration: 5, videoOutputDuration: 5.2, generationCost: { usd: 0.42 }, createdAt: Date.UTC(2026, 9, 30, 1), referenceImages: [],
    referenceVideos: [{ id: 'clip', url: 'https://cdn/clip?sig=2', mimeType: 'video/mp4' }], referenceAudios: [{ id: 'a1', url: 'https://cdn/a1', mimeType: 'audio/mpeg', name: 'Voice' }] },
];
const files = [{ name: 'banana-a.png' }];

test('the manifest lists every selected item next to its ZIP file name', () => {
  const { items } = JSON.parse(buildBatchManifest(['a', 'v', 'gone'], media, files));
  assert.deepEqual(items.map(item => [item.id, item.file]), [['a', 'banana-a.png'], ['v', null]]);
  assert.deepEqual(items[0].references, ['Me', 'r2']);
  assert.deepEqual(items[1].references, ['clip', 'Voice']);
  assert.equal(items[0].providerPrompt, 'A pear [ref: Me]');
  assert.deepEqual([items[0].model, items[0].aspectRatio, items[0].resolution], ['gemini-3-pro-image-preview', '16:9', '2K']);
  assert.deepEqual([items[1].model, items[1].aspectRatio, items[1].resolution, items[1].videoDuration, items[1].costUsd], ['seedance-2.5', '9:16', '1080p', 5.2, 0.42]);
  assert.equal(items[0].createdAt, '2026-10-30T00:00:00.000Z');
});

test('dotted and prefix IDs match only their own file or nested manifest, never a child asset', () => {
  const ids = ['a', 'a.layer', 'a.layer.v2', 'a.layer.v2.png', 'ab', 'a.missing'];
  const rows = ids.map(id => ({ ...media[0], id })).reverse();
  const archive = [
    'banana-a.layer/0.png',
    'banana-a.layer/vector.svg',
    'banana-a.layer/manifest.json',
    'banana-a.layer.v2.png.webp',
    'banana-ab.jpg',
    'banana-a.layer.v2.png',
    'banana-a.missing/0.png',
    'banana-a.png',
  ].map(name => ({ name }));
  const { items } = JSON.parse(buildBatchManifest(ids, rows, archive));
  assert.deepEqual(items.map(item => [item.id, item.file]), [
    ['a', 'banana-a.png'],
    ['a.layer', 'banana-a.layer/manifest.json'],
    ['a.layer.v2', 'banana-a.layer.v2.png'],
    ['a.layer.v2.png', 'banana-a.layer.v2.png.webp'],
    ['ab', 'banana-ab.jpg'],
    ['a.missing', null],
  ]);
});

test('duplicate gallery rows and archive names keep the first match on fallback', async () => {
  const index = [media[0], { ...media[0], prompt: 'older' }];
  const loaded = await loadManifestMedia(['a'], index, async () => null);
  const { items } = JSON.parse(buildBatchManifest(['a'], [...loaded, index[1]], [...files, { name: 'banana-a.jpg' }]));
  assert.deepEqual([items[0].prompt, items[0].source, items[0].file], ['A pear', 'index', 'banana-a.png']);
});

test('signed media and reference URLs never reach the manifest', () => {
  const text = buildBatchManifest(['a', 'v'], media, files);
  assert.ok(!/https?:|data:|secret|sig=/.test(text), text);
});

test('index records are replaced by the loaded detail record, with the index as fallback', async () => {
  // Gallery index rows omit reference_images and detail-only prompt fields.
  const index = [
    { id: 'a', url: 'https://cdn/a', mediaType: 'image', prompt: 'A pear', aspectRatio: '16:9', resolution: '2K', createdAt: 1, referenceImages: [] },
    { id: 'b', url: 'https://cdn/b', mediaType: 'image', prompt: 'B', aspectRatio: '1:1', resolution: '1K', createdAt: 2, referenceImages: [] },
  ];
  const load = async id => id === 'a' ? { ...index[0], imageGenerationPrompt: 'A pear [ref: Me]', referenceImages: [{ id: 'r1', data: 'x', mimeType: 'image/png', personName: 'Me' }] } : Promise.reject(new Error('offline'));
  const media = await loadManifestMedia(['a', 'b', 'gone'], index, load);
  assert.deepEqual(media.map(item => [item.media.id, item.source]), [['a', 'record'], ['b', 'index']]);
  const { version, items } = JSON.parse(buildBatchManifest(['a', 'b'], media, []));
  assert.equal(version, 1);
  assert.deepEqual([items[0].references, items[0].providerPrompt, items[0].source], [['Me'], 'A pear [ref: Me]', 'record']);
  assert.deepEqual([items[1].references, items[1].providerPrompt, items[1].source], [[], undefined, 'index']);
  // Passing the index records straight through is the bug this guards against.
  assert.deepEqual(JSON.parse(buildBatchManifest(['a'], index, [])).items[0].references, []);
});

test('a detail load that never settles falls back to the index record after the timeout', async () => {
  const index = [{ id: 'a', url: 'https://cdn/a', mediaType: 'image', prompt: 'A', aspectRatio: '1:1', resolution: '1K', createdAt: 1, referenceImages: [] }];
  const media = await loadManifestMedia(['a'], index, () => new Promise(() => {}), { timeoutMs: 20 });
  assert.deepEqual(media.map(item => [item.media.id, item.source]), [['a', 'index']]);
});

test('detail loads run at most `concurrency` at a time and keep selection order', async () => {
  const index = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, url: 'https://cdn/x', mediaType: 'image', prompt: 'P', aspectRatio: '1:1', resolution: '1K', createdAt: i, referenceImages: [] }));
  let active = 0, peak = 0;
  const load = async id => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 5)); active--; return { ...index.find(m => m.id === id), imageGenerationPrompt: id }; };
  const media = await loadManifestMedia(index.map(m => m.id), index, load, { concurrency: 3 });
  assert.equal(peak, 3);
  assert.deepEqual(media.map(item => item.media.imageGenerationPrompt), index.map(m => m.id));
});

test('settleWithin returns the result, or the fallback on rejection or timeout', async () => {
  assert.equal(await settleWithin(Promise.resolve('user-1'), 50, null), 'user-1');
  assert.equal(await settleWithin(Promise.reject(new Error('auth down')), 50, null), null);
  assert.equal(await settleWithin(new Promise(() => {}), 10, null), null);
});
