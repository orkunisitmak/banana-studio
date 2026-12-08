import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(new URL('../package.json', import.meta.url));
const { build } = req('esbuild');
const out = await build({
  entryPoints: ['./src/components/Gallery.tsx'], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
});
globalThis.window = globalThis; globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.sessionStorage = globalThis.localStorage;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '00000000-0000-0000-0000-000000000000', sessionId: '00000000-0000-0000-0000-000000000000' };
globalThis.document = { body: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const mod = { exports: {} };
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
const { renderToStaticMarkup } = req('react-dom/server');
const React = req('react');
req('react-dom').createPortal = node => node;
const { Gallery } = mod.exports;

const video = (id, o) => ({ id, url: `https://example.com/${id}.mp4`, prompt: 'p', aspectRatio: '16:9', resolution: '1K', mediaType: 'video', createdAt: Date.now(),
  referenceImages: [], referenceVideos: [], referenceAudios: [], status: 'completed', videoQuality: '768p', videoAspectRatio: 'adaptive', ...o });
const details = media => {
  const html = renderToStaticMarkup(React.createElement(Gallery, { images: [media], currentFolderId: null, onFolderSelect() {}, selectedImageId: media.id, onImageSelect() {},
    onClear() {}, onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {} }));
  const cell = label => html.match(new RegExp(`>${label}</span></div><span[^>]*>([^<]*)</span>`))?.[1];
  return { action: cell('Action'), duration: cell('Duration') };
};
const h3 = (id, mode, o) => video(id, { videoModel: 'minimax-h3', videoOperation: 'generate', h3MaxMode: mode, falEndpoint: `minimax/h3-max/${mode}`, videoDuration: 5, ...o });

test('an H3 Max Recast video names its action and shows the output length, not the composer duration', () => {
  assert.deepEqual(details(h3('r', 'recast', { videoOutputDuration: 20 })), { action: 'Recast', duration: '20s' });
});

test('an H3 Max Lip Sync video names its action and follows the audio length', () => {
  assert.deepEqual(details(h3('l', 'lip_sync', { videoOutputDuration: 42.04 })), { action: 'Lip Sync', duration: '42s' });
});

test('an H3 Max video without a saved output length shows a dash for source-driven actions', () => {
  assert.deepEqual(details(h3('r2', 'recast')), { action: 'Recast', duration: '—' });
});

test('H3 Max Extend names its action and keeps the chosen duration', () => {
  assert.deepEqual(details(h3('e', 'extend_video', { videoDuration: 7 })), { action: 'Extend', duration: '7s' });
});

test('a plain H3 Max generate video and a Seedance Edit video are unchanged', () => {
  assert.deepEqual(details(h3('t', 'text_to_video')), { action: 'Generate', duration: '5s' });
  assert.deepEqual(details(video('s', { videoModel: 'seedance-2.5', videoOperation: 'edit', videoDuration: -1 })), { action: 'Edit', duration: 'Auto' });
});

test('gallery details distinguish fal and EvoLink actions on the same logical model', () => {
  assert.equal(details(h3('evo', 'image_to_video', { generationProvider: 'evolink' })).action, 'Image to Video');
  assert.equal(details(video('us', { videoModel: 'seedance-2.5', generationProvider: 'fal', videoOperation: 'generate', falEndpoint: 'bytedance/seedance-2.5/us/image-to-video' })).action, 'First / last frames');
  assert.equal(details(video('magi', { videoModel: 'magi-2', generationProvider: 'evolink', magi2Mode: 'reference_to_video' })).action, 'Reference to Video');
});

test('gallery details label Happy Wan model, provider, route action and generated audio', () => {
  const media = video('hw-1', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'edit', videoQuality: '1080p',
    videoDuration: -1, audioEnabled: false, falEndpoint: 'alibaba/happy-wan/edit-video',
  });
  const html = renderToStaticMarkup(React.createElement(Gallery, { images: [media], currentFolderId: null, onFolderSelect() {}, selectedImageId: media.id, onImageSelect() {},
    onClear() {}, onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {} }));
  assert.equal(details(media).action, 'Video edit');
  assert.match(html, />Happy Wan</);
  assert.match(html, />fal\.ai</);
  assert.match(html, />Generated audio<\/div><span[^>]*>Off</);

  const primeFromOptions = video('hw-prime-1', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'extend', videoQuality: '1080p',
    videoDuration: 5, audioEnabled: true, happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
    falEndpoint: 'alibaba/happy-wan/prime/extend-video',
  });
  const primeHtml = renderToStaticMarkup(React.createElement(Gallery, { images: [primeFromOptions], currentFolderId: null, onFolderSelect() {}, selectedImageId: primeFromOptions.id, onImageSelect() {},
    onClear() {}, onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {} }));
  assert.equal(details(primeFromOptions).action, 'Extend');
  assert.match(primeHtml, />Happy Wan Prime</);

  const primeFromEndpoint = video('hw-prime-2', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'generate', videoQuality: '1080p',
    videoDuration: 5, falEndpoint: 'alibaba/happy-wan/prime/reference-to-video',
  });
  const primeEndpointHtml = renderToStaticMarkup(React.createElement(Gallery, { images: [primeFromEndpoint], currentFolderId: null, onFolderSelect() {}, selectedImageId: primeFromEndpoint.id, onImageSelect() {},
    onClear() {}, onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {} }));
  assert.equal(details(primeFromEndpoint).action, 'Reference to video');
  assert.match(primeEndpointHtml, />Happy Wan Prime</);

  const primeFromMalformedTier = video('hw-prime-3', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'generate', videoQuality: '1080p',
    videoDuration: 5, happyWanOptions: { enableSafetyChecker: true, tier: 'Prime' },
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
  });
  const primeMalformedHtml = renderToStaticMarkup(React.createElement(Gallery, { images: [primeFromMalformedTier], currentFolderId: null, onFolderSelect() {}, selectedImageId: primeFromMalformedTier.id, onImageSelect() {},
    onClear() {}, onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {} }));
  assert.equal(details(primeFromMalformedTier).action, 'Text to video');
  assert.match(primeMalformedHtml, />Happy Wan Prime</);
});
