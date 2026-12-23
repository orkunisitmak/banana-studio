import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Exercise the actual dispatcher, prompt/price policies, receipt handling and poller.
const root = fileURLToPath(new URL('..', import.meta.url));
const compiled = await build({
  stdin: { resolveDir: root, contents: `
    export { createVideoTask, pollVideoTask, logVideoUsage, isRecoverableVideoTaskError } from './src/services/runwayService.ts';
    export { fixture } from './authService';
  ` },
  absWorkingDir: root, platform: 'node', format: 'esm', bundle: true, write: false,
  plugins: [{ name: 'muse-client-fixture', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|providerRouting)$/ }, () => ({ path: 'services', namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const fixture = {};
      export const supabase = { auth: { getSession: async () => ({ data: { session: fixture.session } }) } };
      export const selectProvider = async () => fixture.provider;
      export const logUsage = async (...args) => { fixture.logs.push(args); };
      export const refreshMediaAccessUrl = async url => { fixture.refreshes.push(url); return url.replace('expired', 'renewed'); };
      export const uploadBase64ToPublicUrl = async (data, mime, prefix, owner) => fixture.upload('base64', data, mime, owner);
      export const uploadBlobToPublicUrl = async (blob, mime, prefix, ext, opts) => fixture.upload('blob', blob, mime, opts.expectedUserId);
      export const uploadVideoBlobToPublicUrl = async (blob, mime, prefix, ext, opts) => fixture.upload('video', blob, mime, opts.expectedUserId);
    ` }));
  } }],
});
const { createVideoTask, pollVideoTask, logVideoUsage, isRecoverableVideoTaskError, fixture } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64')
);

const model = 'muse-video-2';
const queue = 'meta/muse-video-2';
const path = '/api/fal-h3-video';
const draft = (overrides = {}) => ({
  mode: 'video', videoModel: model, videoProvider: 'fal', videoOperation: 'generate',
  videoDuration: 5, videoAspectRatio: '16:9', videoQuality: '720p', audioEnabled: true,
  prompt: 'A gull circles the ferry.', referenceImages: [], referenceVideos: [], referenceAudios: [], ...overrides,
});
const image = id => ({ id, data: `https://media.test/${id}-expired.png`, mimeType: 'image/png' });
const video = (id, duration) => ({ id, url: `https://media.test/${id}-expired.mp4`, mimeType: 'video/mp4', duration });
const audio = id => ({ id, url: `https://media.test/${id}-expired.mp3`, mimeType: 'audio/mpeg', duration: 45 });

function setup(t) {
  const f = Object.assign(fixture, {
    session: { user: { id: 'owner' }, access_token: 'synthetic' }, provider: 'fal',
    requests: [], logs: [], uploads: [], refreshes: [], local: new Map(),
    upload(kind, data, mime, owner) {
      this.uploads.push({ kind, data, mime, owner });
      return `https://media.test/upload-${mime.split('/')[0]}`;
    },
    receipt: { taskId: 'accepted' }, status: 200, result: { status: 'SUCCEEDED', output: ['https://media.test/output.mp4'] },
  });
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (f.local.has(url)) return new Response(f.local.get(url));
    f.requests.push({ url, ...init, body: init.body && JSON.parse(init.body) });
    if (init.method !== 'POST') return Response.json(f.result);
    if (f.receipt instanceof Error) throw f.receipt;
    return Response.json(f.receipt, { status: f.status });
  });
  return f;
}

function mediaEnvironment(t, durations, origin) {
  const previous = { window: globalThis.window, document: globalThis.document };
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  globalThis.window = { setTimeout, clearTimeout, ...(origin && { location: { origin }, __BANANA_STUDIO_CONFIG__: { mode: 'local' } }) };
  globalThis.document = { createElement: kind => ({
    set src(url) {
      this.duration = durations.get(url);
      queueMicrotask(() => this.duration == null ? this.onerror() : this.onloadedmetadata());
    },
    nodeName: kind, removeAttribute() {}, load() {},
  }) };
}

const cases = [
  {
    mode: 'text_to_video', usd: 0.4,
    config: { videoProvider: undefined, audioEnabled: false },
    prompt: 'A gull circles the ferry.',
  },
  {
    mode: 'image_to_video', usd: 0.8,
    config: { videoAspectRatio: 'adaptive', videoDuration: 10, referenceImages: [{ ...image('frame'), data: 'data:image/png;base64,AA==' }],
      prompt: 'Move forward from @FIRST_FRAME.' },
    prompt: 'Move forward from the first frame.', media: { imageUrls: ['https://media.test/upload-image'] },
  },
  {
    mode: 'reference_to_video', usd: 2.4,
    config: { videoDuration: 30, videoAspectRatio: '1:1', referenceImages: [image('b'), image('a')], referenceAudios: [audio('y'), audio('x')],
      prompt: '@REFERENCE[a] meets @REF_IMAGE_1. @AUDIO_2 says “Merhaba,  @VIDEO_1!” over @AUDIO_1.' },
    prompt: '@Image2 meets @Image1. @Audio2 says “Merhaba,  @VIDEO_1!” over @Audio1.',
    media: { imageUrls: ['https://media.test/b-renewed.png', 'https://media.test/a-renewed.png'],
      audioUrls: ['https://media.test/y-renewed.mp3', 'https://media.test/x-renewed.mp3'] },
  },
  {
    mode: 'video_to_video', usd: 1.22,
    config: { videoAspectRatio: '21:9', referenceVideos: [video('second', 6.25), video('first', 4)], referenceImages: [image('prop')],
      referenceAudios: [audio('voice')], prompt: 'Cut from @VIDEO_2 to @VIDEO_1. Match @REF_IMAGE_1 with @AUDIO_1.' },
    prompt: 'Cut from @Video2 to @Video1. Match @Image1 with @Audio1.',
    media: { videoUrls: ['https://media.test/second-renewed.mp4', 'https://media.test/first-renewed.mp4'], videoDurations: [6.25, 4],
      imageUrls: ['https://media.test/prop-renewed.png'], audioUrls: ['https://media.test/voice-renewed.mp3'] },
  },
  {
    mode: 'continue_video', usd: 3.2,
    config: { videoDuration: 10, videoAspectRatio: 'adaptive', referenceVideos: [video('source', 92)],
      referenceImages: [image('station')], referenceAudios: [audio('rain')], prompt: 'Continue @VIDEO_1 at @REF_IMAGE_1. Fade in @AUDIO_1.' },
    prompt: 'Continue the previous video at @Image1. Fade in @Audio1.',
    media: { videoUrls: ['https://media.test/source-renewed.mp4'], videoDurations: [92],
      imageUrls: ['https://media.test/station-renewed.png'], audioUrls: ['https://media.test/rain-renewed.mp3'] },
  },
];

for (const { mode, config, prompt, media, usd } of cases) {
  test(`Muse ${mode}: ordered inputs, normalized prompt, quote and usage`, async t => {
    const f = setup(t);
    const input = draft({ ...(mode !== 'text_to_video' && { museVideo2Mode: mode }), ...config });
    const accepted = await createVideoTask(input, { id: 'card', userId: 'owner' });
    assert.equal(f.requests.length, 1);
    const [request] = f.requests;
    assert.equal(request.url, path);
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.Authorization, 'Bearer synthetic');
    assert.equal(request.headers['X-Usage-Recorded-By'], 'server', 'otherwise the server leaves this usage to an old tab');
    assert.deepEqual(request.body, {
      videoModel: model, mode, generationId: 'card', prompt, resolution: '720p',
      duration: input.videoDuration, aspectRatio: input.videoAspectRatio, ...media,
    });
    assert.equal(accepted.mode, mode);
    assert.equal(accepted.endpoint, `${queue}/${mode.replaceAll('_', '-')}`);
    assert.equal(accepted.queueEndpoint, queue);
    assert.equal(accepted.provider, 'fal');
    assert.deepEqual(accepted.cost, { usd, source: 'published_estimate' });
    logVideoUsage(input.prompt, 1, input, accepted.mode, accepted.cost);
    const [[action, name, loggedPrompt, count, options]] = f.logs;
    assert.deepEqual([action, name, loggedPrompt, count], ['video_generate', `${model}-${mode.replaceAll('_', '-')}`, input.prompt, 1]);
    assert.deepEqual([options.videoProvider, options.museVideo2Mode, options.audioEnabled, options.estimatedCost], ['fal', mode, true, usd]);
  });
}

test('Muse measures signed and local media before upload and persists original durations before paying', async t => {
  const f = setup(t);
  const voice = 'data:audio/mpeg;base64,AA==';
  f.local.set('blob:frame', new Blob(['image'], { type: 'image/png' }));
  f.local.set('blob:clip', new Blob(['video'], { type: 'video/mp4' }));
  f.local.set(voice, new Blob(['sound'], { type: 'audio/mpeg' }));
  mediaEnvironment(t, new Map([['https://media.test/a-renewed.mp4', 4.5], ['blob:clip', 10], [voice, 38]]));
  const input = draft({
    museVideo2Mode: 'video_to_video', referenceImages: [{ ...image('frame'), data: 'blob:frame' }],
    referenceVideos: [video('a'), { ...video('b'), url: 'blob:clip' }],
    referenceAudios: [{ ...audio('voice'), url: voice, duration: undefined }],
  });
  let saved;
  const task = await createVideoTask(input, { id: 'card', userId: 'owner', savePreparedReferences: async refs => {
    assert.equal(f.requests.length, 0);
    saved = refs;
    return true;
  } });
  assert.deepEqual(saved.referenceImages.map(ref => ref.data), ['https://media.test/upload-image']);
  assert.deepEqual(saved.referenceVideos.map(ref => [ref.url, ref.duration]), [['https://media.test/a-renewed.mp4', 4.5], ['https://media.test/upload-video', 10]]);
  assert.deepEqual(saved.referenceAudios.map(ref => [ref.url, ref.duration]), [['https://media.test/upload-audio', 38]]);
  assert.deepEqual(f.uploads.map(u => `${u.kind}:${u.mime}:${u.owner}`).sort(), ['blob:audio/mpeg:owner', 'blob:image/png:owner', 'video:video/mp4:owner']);
  assert.deepEqual(f.requests[0].body.videoDurations, [4.5, 10]);
  assert.equal('audioDurations' in f.requests[0].body, false);
  assert.deepEqual(task.referenceVideos, saved.referenceVideos);
  assert.deepEqual(task.cost, { usd: 1.56, source: 'published_estimate' });
});

test('Muse leaves desktop workspace media for the sidecar instead of rejecting or reuploading it', async t => {
  const f = setup(t);
  const origin = 'http://127.0.0.1:43123';
  const local = name => `${origin}/storage/v1/object/authenticated/media/owner/${name}`;
  mediaEnvironment(t, new Map([[local('clip.mp4'), 60]]), origin);
  await createVideoTask(draft({ museVideo2Mode: 'continue_video', referenceImages: [{ ...image('frame'), data: local('frame.png') }],
    referenceVideos: [{ ...video('clip'), url: local('clip.mp4') }], referenceAudios: [{ ...audio('voice'), url: local('voice.mp3') }] }));
  const { imageUrls, videoUrls, audioUrls, videoDurations } = f.requests[0].body;
  assert.deepEqual([imageUrls, videoUrls, audioUrls, videoDurations], [[local('frame.png')], [local('clip.mp4')], [local('voice.mp3')], [60]]);
  assert.equal(f.uploads.length, 0);
});

test('Muse rejects incompatible drafts, stale tokens and wrong providers before touching any attachment', async t => {
  const f = setup(t);
  for (const overrides of [
    { referenceImages: [image('unwanted')] }, { museVideo2Mode: 'image_to_video' },
    { museVideo2Mode: 'reference_to_video', referenceVideos: [video('extra', 6)] },
    { museVideo2Mode: 'reference_to_video', referenceImages: [image('one')], prompt: 'Use @REF_IMAGE_2.' },
    { museVideo2Mode: 'video_to_video', referenceVideos: [video('short', 3.9)] },
    { museVideo2Mode: 'continue_video', referenceVideos: [video('a', 9), video('b', 9)] },
    { videoOperation: 'edit' }, { videoQuality: '1080p' }, { videoDuration: 5.5 }, { prompt: ' ' },
  ]) await assert.rejects(createVideoTask(draft(overrides)));
  f.provider = 'evolink';
  await assert.rejects(createVideoTask(draft({ videoProvider: undefined })), /fal/);
  assert.deepEqual([f.refreshes, f.uploads, f.requests], [[], [], []]);
});

test('Muse stops before any upload for unreadable or over-budget source lengths', async t => {
  const f = setup(t);
  const durations = new Map();
  mediaEnvironment(t, durations);
  f.local.set('blob:source', new Blob(['video'], { type: 'video/mp4' }));
  const input = draft({ museVideo2Mode: 'video_to_video', referenceImages: [{ ...image('i'), data: 'data:image/png;base64,AA==' }],
    referenceVideos: [video('known', 15), { ...video('unknown'), url: 'blob:source' }] });
  await assert.rejects(createVideoTask(input), /measure/i);
  durations.set('blob:source', 15.1);
  await assert.rejects(createVideoTask(input), /30/);
  assert.deepEqual([f.uploads, f.requests], [[], []]);
});

test('Muse never submits after a failed upload, failed reference save, deleted card or account switch', async t => {
  const f = setup(t);
  f.upload = () => null;
  await assert.rejects(createVideoTask(draft({ museVideo2Mode: 'image_to_video', referenceImages: [{ ...image('frame'), data: 'data:image/png;base64,AA==' }] })), /restore/i);
  await assert.rejects(createVideoTask(draft(), { id: 'card', savePreparedReferences: async () => false }), /No provider request/);
  await assert.rejects(createVideoTask(draft(), { id: 'card', assertActive() { throw new Error('Deleted'); } }), /Deleted/);
  await assert.rejects(createVideoTask(draft(), { id: 'card', savePreparedReferences: async () => { f.session = null; return true; } }), /Session changed/);
  assert.equal(f.requests.length, 0);
});

test('Muse preserves a paid receipt even on gallery failure and polls the accepted queue, not the current preference', async t => {
  const f = setup(t);
  const endpoint = `${queue}/text-to-video`;
  f.status = 503;
  f.receipt = { taskId: 'paid-1', endpoint, queueEndpoint: endpoint, error: 'Gallery save failed' };
  const task = await createVideoTask(draft(), { id: 'card' });
  f.provider = 'evolink';
  f.result = { ...f.result, duration: 5, actualCostUsd: '0.37' };
  const result = await pollVideoTask(task.taskId, undefined, model, task.endpoint, task.queueEndpoint, task.provider, 'owner');
  assert.deepEqual(f.requests.map(r => r.url), [path, `${path}?requestId=paid-1&endpoint=${encodeURIComponent(endpoint)}`]);
  assert.equal(f.requests[1].cache, 'no-store');
  assert.deepEqual(task.cost, { usd: 0.4, source: 'published_estimate' });
  assert.deepEqual([result.urls, result.duration, result.actualCostUsd], [f.result.output, 5, 0.37]);
});

test('Muse resumes raw IDs without route metadata and distinguishes zero actual cost from missing billing', async t => {
  const f = setup(t);
  for (const [actualCostUsd, expected] of [[null, undefined], ['', undefined], [0, 0]]) {
    f.result.actualCostUsd = actualCostUsd;
    const result = await pollVideoTask('saved', undefined, model);
    assert.equal(f.requests.at(-1).url, `${path}?requestId=saved&endpoint=meta%2Fmuse-video-2`);
    assert.equal(result.actualCostUsd, expected);
  }
  f.result = { status: 'FAILED', error: 'Rendering failed' };
  await assert.rejects(pollVideoTask('saved', undefined, model), /Rendering failed/);
});

test('Muse never retries ambiguous acceptance and distinguishes a definitive admission refusal', async t => {
  const f = setup(t);
  for (const [status, receipt, recoverable] of [
    [200, new Error('Disconnected'), true], [200, {}, true], [409, { code: 'GENERATION_SUBMITTING' }, true],
    [503, { code: 'PROVIDER_ADMISSION_REJECTED', providerRequestSent: false, error: 'Unavailable' }, false],
  ]) {
    f.status = status;
    f.receipt = receipt;
    const before = f.requests.length;
    await assert.rejects(createVideoTask(draft(), { id: 'card' }), error => isRecoverableVideoTaskError(error) === recoverable);
    assert.equal(f.requests.length, before + 1);
  }
});
