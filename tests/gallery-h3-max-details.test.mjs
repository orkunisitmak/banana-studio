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
const renderGallery = media => renderToStaticMarkup(React.createElement(Gallery, {
  images: [media], currentFolderId: null, onFolderSelect() {}, selectedImageId: media.id, onImageSelect() {},
  onClear() {}, onUseAsReference() {}, onRecreate() {}, onGenerateVariation() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {},
}));
const cell = (html, label) => html.match(new RegExp(`>${label}</span></div><span[^>]*>([^<]*)</span>`))?.[1];
const details = media => {
  const html = renderGallery(media);
  return { action: cell(html, 'Action'), duration: cell(html, 'Duration') };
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
  const html = renderGallery(media);
  assert.equal(cell(html, 'Action'), 'Video edit');
  assert.match(html, />Happy Wan</);
  assert.match(html, />fal\.ai</);
  assert.match(html, />Generated audio<\/div><span[^>]*>Off</);

  const primeFromOptions = video('hw-prime-1', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'extend', videoQuality: '1080p',
    videoDuration: 5, audioEnabled: true, happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
    falEndpoint: 'alibaba/happy-wan/prime/extend-video',
  });
  const primeHtml = renderGallery(primeFromOptions);
  assert.equal(cell(primeHtml, 'Action'), 'Extend');
  assert.match(primeHtml, />Happy Wan Prime</);

  const primeFromEndpoint = video('hw-prime-2', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'generate', videoQuality: '1080p',
    videoDuration: 5, falEndpoint: 'alibaba/happy-wan/prime/reference-to-video',
  });
  const primeEndpointHtml = renderGallery(primeFromEndpoint);
  assert.equal(cell(primeEndpointHtml, 'Action'), 'Reference to video');
  assert.match(primeEndpointHtml, />Happy Wan Prime</);

  const primeFromMalformedTier = video('hw-prime-3', {
    videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'generate', videoQuality: '1080p',
    videoDuration: 5, happyWanOptions: { enableSafetyChecker: true, tier: 'Prime' },
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
  });
  const primeMalformedHtml = renderGallery(primeFromMalformedTier);
  assert.equal(cell(primeMalformedHtml, 'Action'), 'Text to video');
  assert.match(primeMalformedHtml, />Happy Wan Prime</);
});

const muse = (mode, settings) => video(`muse-${mode}`, {
  videoModel: 'muse-video-2', museVideo2Mode: mode, generationProvider: 'fal', videoOperation: 'generate',
  videoQuality: '720p', videoDuration: 5, ...settings,
});
const photo = id => ({ id, data: `https://example.invalid/${id}.png`, mimeType: 'image/png' });
const clip = (id, duration) => ({ id, url: `https://example.invalid/${id}.mp4`, mimeType: 'video/mp4', duration });
const numberedPreviews = html => [...html.matchAll(/<(?:img|video|audio)\b[^>]*>/g)].flatMap(([tag]) => {
  const label = tag.match(/(?:aria-label|alt)="(@[^"]+)"/)?.[1];
  return label ? [[label, tag.match(/\bsrc="([^"]+)"/)?.[1]]] : [];
});

test('Muse text generation shows its own action, synchronized audio and output price despite unrelated saved options', () => {
  const html = renderGallery(muse('text_to_video', {
    videoAspectRatio: '21:9', audioEnabled: false, h3MaxMode: 'recast', magi2Mode: 'image_to_video',
    falSeedanceOptions: { draft: true }, falSeedanceResult: { seed: 7 }, providerExpandedPrompt: 'Unrelated expansion',
    imageGenerationPrompt: 'Unrelated image prompt', prompt: 'A long tracking shot.',
  }));
  assert.equal(cell(html, 'Model'), 'Muse Video 2');
  assert.equal(cell(html, 'Action'), 'Text to Video');
  assert.equal(cell(html, 'Ratio'), '21:9');
  assert.equal(cell(html, 'Duration'), '5s');
  assert.equal(cell(html, 'Quality'), '720p');
  assert.match(html, />fal\.ai</);
  assert.match(html, />Generated audio<\/div><span[^>]*>On \(synchronized\)</);
  assert.match(html, />Est\. Cost</);
  assert.match(html, />\$0\.40(?:00)?</);
  assert.match(html, />A long tracking shot\.</);
  assert.doesNotMatch(html, /Unrelated expansion|Unrelated image prompt|Requested output:|Generation seed:|First \/ last frames|Generate variation/i);
});

test('Muse image input is the first frame, not a numbered reference or an end frame', () => {
  const html = renderGallery(muse('image_to_video', {
    referenceImages: [{ ...photo('opening'), isLastFrame: true, isDraftImage: true }],
  }));
  assert.equal(cell(html, 'Action'), 'Image to Video');
  assert.equal(cell(html, 'Ratio'), 'Auto (first frame)');
  assert.match(html, />First frame</);
  assert.doesNotMatch(html, /@Image1|>Draft<|First \/ last frames/);
});

test('Muse references keep the submitted order and independent photo and audio numbers across missing previews', () => {
  const street = photo('street'), cafe = photo('cafe');
  const music = { id: 'music', url: 'https://example.invalid/music.wav', name: 'Music', mimeType: 'audio/wav' };
  const html = renderGallery(muse('reference_to_video', {
    videoReferenceImageIds: ['street', 'missing', 'cafe'], referenceImages: [cafe, street],
    referenceAudios: [{ ...music, id: 'voice', url: '', name: 'Voice' }, music], videoDuration: 30,
  }));
  assert.equal(cell(html, 'Action'), 'Reference to Video');
  assert.equal(cell(html, 'Ratio'), '16:9');
  assert.deepEqual(numberedPreviews(html), [['@Image1', street.data], ['@Image3', cafe.data], ['@Audio2 · Music', music.url]]);
  assert.match(html, /@Image2<br\/?>Unavailable/);
  assert.match(html, /first 30s of each audio reference/);
  assert.match(html, />\$2\.40(?:00)?</);
});

test('Muse video transformations price all inputs plus the output and identify each source in upload order', () => {
  const first = { ...clip('walk', 4.5), isContinuation: true }, second = clip('arrival', 6.5);
  const html = renderGallery(muse('video_to_video', { referenceVideos: [first, second] }));
  assert.equal(cell(html, 'Action'), 'Video to Video');
  assert.equal(cell(html, 'Ratio'), 'Auto (first video)');
  assert.deepEqual(numberedPreviews(html), [['@Video1', first.url], ['@Video2', second.url]]);
  assert.match(html, />4\.5s · video\/mp4</);
  assert.match(html, />6\.5s · video\/mp4</);
  assert.match(html, />\$1\.28(?:00)?</);
});

test('Muse continuation recognizes a recovered endpoint, caps the processed source, and reports only the new duration', () => {
  const html = renderGallery(muse(undefined, {
    falEndpoint: 'meta/muse-video-2/continue-video', falQueueEndpoint: 'meta/muse-video-2',
    referenceVideos: [clip('prior', 47)], videoDuration: 8,
  }));
  assert.equal(cell(html, 'Action'), 'Continue Video');
  assert.equal(cell(html, 'Duration'), '8s');
  assert.equal(cell(html, 'Ratio'), 'Auto (previous video)');
  assert.match(html, />Previous video</);
  assert.match(html, />47s · video\/mp4</);
  assert.match(html, /last 30s of the previous video/);
  assert.doesNotMatch(html, /@Video1/);
  assert.match(html, />\$3\.04(?:00)?</);
});

test('Muse never quotes output-only pricing for an unmeasured source or replaces a recorded charge', () => {
  const media = muse('video_to_video', { referenceVideos: [clip('unmeasured')] });
  const unknown = renderGallery(media);
  assert.match(unknown, />Unavailable</);
  assert.doesNotMatch(unknown, />\$0\.40(?:00)?</);
  const reconciled = renderGallery({ ...media, generationCost: { source: 'provider_actual', usd: 0.8765 } });
  assert.match(reconciled, />Actual Cost</);
  assert.match(reconciled, />\$0\.8765</);
});
