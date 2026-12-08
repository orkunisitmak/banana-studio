import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = {
  session: { user: { id: 'user-a' }, access_token: 'token-a' },
  requests: [],
  refreshes: [],
  uploads: [],
  usageLogs: [],
  insertedRow: null,
  readRow: null,
  provider: 'fal',
};
globalThis.__happyWanClientFixture = fixture;

const load = async (contents, stubs) => {
  const compiled = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' },
    absWorkingDir: root,
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    plugins: [{
      name: 'happy-wan-client-stubs',
      setup(b) {
        b.onResolve({ filter: /.*/ }, args => {
          const match = Object.keys(stubs).find(key => args.path === key || args.path.endsWith(`/${key}`));
          return match ? { path: match, namespace: 'stub' } : undefined;
        });
        b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
};

const runway = await load(`
  export { createVideoTask, pollVideoTask, logVideoUsage } from './src/services/runwayService.ts';
`, {
  authService: `
    const f = globalThis.__happyWanClientFixture;
    export const supabase = { auth: { getSession: async () => ({ data: { session: f.session } }) } };
    export const logUsage = async (...args) => { f.usageLogs.push(args); };
  `,
  providerRouting: `
    const f = globalThis.__happyWanClientFixture;
    export const selectProvider = async () => f.provider;
    export const getProviderPreferences = async () => ({}); export const getProviderAvailability = async () => ({});
  `,
  storageService: `
    const f = globalThis.__happyWanClientFixture;
    export const refreshMediaAccessUrl = async url => { f.refreshes.push(url); return url.replace('expired', 'renewed'); };
    export const uploadBase64ToPublicUrl = async (...args) => { f.uploads.push({ kind: 'base64', args }); return 'https://media.test/upload.png'; };
    export const uploadBlobToPublicUrl = async (...args) => { f.uploads.push({ kind: 'blob', args }); return 'https://media.test/upload.mp3'; };
    export const uploadVideoBlobToPublicUrl = async (...args) => { f.uploads.push({ kind: 'video', args }); return 'https://media.test/upload.mp4'; };
  `,
});

const storage = await load(`
  export { createPendingVideo, getImageById } from './src/services/storageService.ts';
`, {
  authService: `
    const f = globalThis.__happyWanClientFixture;
    export const SUPABASE_URL = 'https://storage.example';
    export const getCurrentUserId = async () => f.session?.user?.id || null;
    const from = () => {
      let inserted;
      const q = {
        insert(value) { f.insertedRow = value; inserted = value; return Promise.resolve({ error: null }); },
        select() { return q; },
        eq() { return q; },
        maybeSingle() { return q; },
        then(ok, fail) { return Promise.resolve({ data: f.readRow ?? inserted, error: null }).then(ok, fail); },
      };
      return q;
    };
    export const supabase = {
      auth: { getSession: async () => ({ data: { session: f.session } }) },
      from,
      storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'https://storage.example/signed/' + path, error: null })), error: null }) }) },
    };
  `,
  runtimeConfig: `export const isLocalWorkspace = () => false;`,
  'tus-js-client': `export class Upload {}`,
});

const enhance = await load(`
  export { enhanceVideoPrompt } from './src/services/geminiService.ts';
  export { getPromptEnhancementTarget, isEnhancedPromptStale } from './src/types.ts';
  export { createRecreateConfig } from './src/lib/gallery/recreateDraft.ts';
  export { getReferenceImageLimit } from './src/lib/images/imageReferences.ts';
`, {
  authService: `
    const f = globalThis.__happyWanClientFixture;
    export const supabase = { auth: { getSession: async () => ({ data: { session: f.session } }) } };
    export const logUsage = async (...args) => { f.usageLogs.push(args); };
  `,
  storageService: `export const refreshMediaAccessUrl = async url => url;`,
  providerRouting: `export const selectProvider = async () => 'openai'; export const getProviderPreferences = async () => ({}); export const getProviderAvailability = async () => ({});`,
  imageCompression: `export const compressBase64Image = async data => ({ data });`,
  openaiImageService: `export function generateOpenAIImage() { throw new Error('unexpected image generation'); }`,
});

const baseDraft = {
  prompt: 'A blue cube',
  count: 1,
  aspectRatio: '1:1',
  resolution: '1K',
  imageModel: 'gpt-image-2.6-sunburst',
  referenceImages: [],
  referenceVideos: [],
  referenceAudios: [],
  mode: 'video',
  videoModel: 'happy-wan',
  videoProvider: 'fal',
  videoOperation: 'generate',
  videoAspectRatio: 'adaptive',
  videoQuality: '1080p',
  videoDuration: 5,
  audioEnabled: true,
  videoPromptExpansionMode: 'balanced',
  happyWanOptions: { enableSafetyChecker: true },
};

const draft = (overrides = {}) => ({ ...baseDraft, ...overrides });
const refImage = (id, extra = {}) => ({ id, data: `https://media.test/${id}-expired.png`, mimeType: 'image/png', ...extra });
const refVideo = (id, duration = 6, mimeType = 'video/mp4') => ({ id, url: `https://media.test/${id}-expired.mp4`, mimeType, duration });
const refAudio = (id, duration = 8, mimeType = 'audio/mpeg') => ({ id, url: `https://media.test/${id}-expired.mp3`, mimeType, duration });

const reset = (response = {}) => {
  fixture.session = { user: { id: 'user-a' }, access_token: 'token-a' };
  fixture.requests = [];
  fixture.refreshes = [];
  fixture.uploads = [];
  fixture.usageLogs = [];
  fixture.insertedRow = null;
  fixture.readRow = null;
  fixture.provider = 'fal';
  globalThis.fetch = async (url, options) => {
    fixture.requests.push({ url, options });
    return new Response(JSON.stringify(response));
  };
};

test('Happy Wan prepares exact request bodies for all five modes and polls its fal queue', async () => {
  // 1. text_to_video with Auto duration (-1 -> null), audio off, safety checker off
  reset({ taskId: 'hw-t2v', endpoint: 'alibaba/happy-wan/text-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const t2v = await runway.createVideoTask(draft({
    prompt: 'A lone lighthouse in mist.', videoQuality: '720p', videoAspectRatio: '21:9', videoDuration: -1,
    audioEnabled: false, happyWanOptions: { enableSafetyChecker: false },
  }), { id: 'hw-card-1', userId: 'user-a' });
  assert.equal(fixture.requests[0].url, '/api/fal-h3-video');
  assert.deepEqual(JSON.parse(fixture.requests[0].options.body), {
    videoModel: 'happy-wan', generationId: 'hw-card-1', mode: 'text_to_video',
    prompt: 'A lone lighthouse in mist.', resolution: '720p', aspectRatio: '21:9',
    duration: null, audio: false, enableSafetyChecker: false,
  });
  assert.equal(t2v.cost, undefined);
  assert.equal(t2v.provider, 'fal');
  assert.equal(t2v.queueEndpoint, 'alibaba/happy-wan');

  // 2. image_to_video: start-only, end-only, and both frames
  const start = refImage('start', { isFirstFrame: true });
  const end = refImage('end', { isLastFrame: true });
  for (const [frames, expectedFrames] of [
    [[start], { startImageUrl: 'https://media.test/start-renewed.png' }],
    [[end], { endImageUrl: 'https://media.test/end-renewed.png' }],
    [[end, start], { startImageUrl: 'https://media.test/start-renewed.png', endImageUrl: 'https://media.test/end-renewed.png' }],
  ]) {
    reset({ taskId: 'hw-i2v', endpoint: 'alibaba/happy-wan/image-to-video' });
    const accepted = await runway.createVideoTask(draft({
      prompt: 'Move from @FIRST_FRAME to @LAST_FRAME.', videoQuality: '480p', videoAspectRatio: '16:9', videoDuration: 10,
      referenceImages: frames,
    }));
    assert.deepEqual(JSON.parse(fixture.requests[0].options.body), {
      videoModel: 'happy-wan', mode: 'image_to_video',
      prompt: 'Move from the first frame to the last frame.', resolution: '480p', aspectRatio: '16:9',
      duration: 10, audio: true, enableSafetyChecker: false, ...expectedFrames,
    });
    assert.equal(accepted.queueEndpoint, 'alibaba/happy-wan');
    assert.deepEqual(accepted.cost, { usd: 0.5, source: 'published_estimate' });
  }

  // 3. reference_to_video: preserves image, video, and audio order + rewrites tags
  reset({ taskId: 'hw-r2v', endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const r2v = await runway.createVideoTask(draft({
    prompt: '@IMAGE_1 meets @IMAGE_2 in @VIDEO_1 while @AUDIO_1 plays.',
    videoQuality: '720p', videoAspectRatio: '9:16', videoDuration: 5,
    referenceImages: [refImage('a'), refImage('b')],
    referenceVideos: [refVideo('v1', 5)],
    referenceAudios: [refAudio('a1', 7)],
  }));
  assert.deepEqual(JSON.parse(fixture.requests[0].options.body), {
    videoModel: 'happy-wan', mode: 'reference_to_video',
    prompt: 'Image 1 meets Image 2 in Video 1 while Audio 1 plays.', resolution: '720p', aspectRatio: '9:16',
    duration: 5, audio: true, enableSafetyChecker: false,
    imageUrls: ['https://media.test/a-renewed.png', 'https://media.test/b-renewed.png'],
    videoUrls: ['https://media.test/v1-renewed.mp4'],
    audioUrls: ['https://media.test/a1-renewed.mp3'],
  });
  assert.deepEqual(r2v.cost, { usd: 1.0, source: 'published_estimate' });

  // 4. edit: source is first video, remaining videos in videoUrls, no duration, no aspectRatio
  reset({ taskId: 'hw-edit', endpoint: 'alibaba/happy-wan/edit-video', queueEndpoint: 'alibaba/happy-wan' });
  const edited = await runway.createVideoTask(draft({
    videoOperation: 'edit', prompt: 'Convert @VIDEO_1 using @VIDEO_2, @IMAGE_1 and @AUDIO_1.',
    videoQuality: '1080p', videoDuration: -1, audioEnabled: false,
    referenceImages: [refImage('style')],
    referenceVideos: [refVideo('src', 10), refVideo('extra', 5)],
    referenceAudios: [refAudio('voice', 6)],
  }));
  assert.deepEqual(JSON.parse(fixture.requests[0].options.body), {
    videoModel: 'happy-wan', mode: 'edit',
    prompt: 'Convert Video 1 using Video 2, Image 1 and Audio 1.', resolution: '1080p',
    audio: false, enableSafetyChecker: false,
    videoUrl: 'https://media.test/src-renewed.mp4',
    imageUrls: ['https://media.test/style-renewed.png'],
    videoUrls: ['https://media.test/extra-renewed.mp4'],
    audioUrls: ['https://media.test/voice-renewed.mp3'],
  });
  assert.deepEqual(edited.cost, { usd: 5.0, source: 'published_estimate' });

  // 5. extend: source is first video, extra refs, duration sent, no aspectRatio
  reset({ taskId: 'hw-ext', endpoint: 'alibaba/happy-wan/extend-video', queueEndpoint: 'alibaba/happy-wan' });
  const extended = await runway.createVideoTask(draft({
    videoOperation: 'extend', prompt: 'Extend @VIDEO_1 indoors.',
    videoQuality: '1080p', videoDuration: 5,
    referenceVideos: [refVideo('src', 10)],
    referenceImages: [refImage('prop')],
  }));
  assert.deepEqual(JSON.parse(fixture.requests[0].options.body), {
    videoModel: 'happy-wan', mode: 'extend',
    prompt: 'Extend Video 1 indoors.', resolution: '1080p', duration: 5,
    audio: true, enableSafetyChecker: false,
    videoUrl: 'https://media.test/src-renewed.mp4',
    imageUrls: ['https://media.test/prop-renewed.png'],
  });
  assert.deepEqual(extended.cost, { usd: 3.0, source: 'published_estimate' });

  // Poll routes to /api/fal-h3-video defaulting to alibaba/happy-wan when queueEndpoint is omitted
  reset({ status: 'SUCCEEDED', output: ['https://media.test/hw-out.mp4'], duration: 5, actualCostUsd: 1.5 });
  const polled = await runway.pollVideoTask('hw-ext', undefined, 'happy-wan');
  assert.equal(fixture.requests[0].url, '/api/fal-h3-video?requestId=hw-ext&endpoint=alibaba%2Fhappy-wan');
  assert.deepEqual(polled.urls, ['https://media.test/hw-out.mp4']);
  assert.equal(polled.duration, 5);
  assert.equal(polled.actualCostUsd, 1.5);
});

test('Happy Wan Prime sends tier: "prime" on all five modes, keeps standard byte-identical, and logs prime usage model', async () => {
  const start = refImage('start', { isFirstFrame: true });
  const cases = [
    ['text_to_video', { videoQuality: '1080p', videoDuration: 5 }, 'alibaba/happy-wan/prime/text-to-video', 1.4],
    ['image_to_video', { videoQuality: '1080p', videoDuration: 5, referenceImages: [start] }, 'alibaba/happy-wan/prime/image-to-video', 1.4],
    ['reference_to_video', { videoQuality: '720p', videoDuration: 5, referenceVideos: [refVideo('v1', 5)] }, 'alibaba/happy-wan/prime/reference-to-video', 1.12],
    ['edit', { videoOperation: 'edit', videoQuality: '1080p', videoDuration: -1, referenceVideos: [refVideo('src', 10)] }, 'alibaba/happy-wan/prime/edit-video', 4.48],
    ['extend', { videoOperation: 'extend', videoQuality: '1080p', videoDuration: 5, referenceVideos: [refVideo('src', 10)] }, 'alibaba/happy-wan/prime/extend-video', 3.08],
  ];
  for (const [mode, overrides, endpoint, expectedUsd] of cases) {
    reset({ taskId: `hw-prime-${mode}`, endpoint, queueEndpoint: 'alibaba/happy-wan' });
    const primeDraft = draft({ ...overrides, happyWanOptions: { enableSafetyChecker: true, tier: 'prime' } });
    const accepted = await runway.createVideoTask(primeDraft);
    const sent = JSON.parse(fixture.requests[0].options.body);
    assert.equal(sent.tier, 'prime');
    assert.equal(sent.mode, mode);
    assert.equal(accepted.queueEndpoint, 'alibaba/happy-wan');
    assert.equal(Math.round(accepted.cost.usd * 100) / 100, expectedUsd);

    runway.logVideoUsage(primeDraft.prompt, 1, primeDraft, mode, accepted.cost);
    assert.equal(fixture.usageLogs.at(-1)[1], `happy-wan-prime-${mode.replace(/_/g, '-')}`);

    // Standard tier must omit the tier key and keep the standard usage model string
    reset({ taskId: `hw-std-${mode}`, endpoint: endpoint.replace('/prime/', '/'), queueEndpoint: 'alibaba/happy-wan' });
    const stdDraft = draft({ ...overrides, happyWanOptions: { enableSafetyChecker: true, tier: 'standard' } });
    await runway.createVideoTask(stdDraft);
    const stdSent = JSON.parse(fixture.requests[0].options.body);
    assert.equal('tier' in stdSent, false);
    runway.logVideoUsage(stdDraft.prompt, 1, stdDraft, mode, undefined);
    assert.equal(fixture.usageLogs.at(-1)[1], `happy-wan-${mode.replace(/_/g, '-')}`);
  }
});

test('Happy Wan rejects invalid drafts before uploading or refreshing references', async () => {
  for (const patch of [
    { videoOperation: 'upscale' },
    { videoQuality: '4K' },
    { videoDuration: 1 },
    { videoDuration: 46 },
    { prompt: '   ' },
    { videoOperation: 'edit', referenceVideos: [] },
    { videoOperation: 'extend', referenceVideos: [] },
    { referenceImages: [refImage('a', { isFirstFrame: true }), refImage('extra')] },
    { referenceVideos: [refVideo('v1', 25), refVideo('v2', 21)] },
    { referenceAudios: [refAudio('a1', 30), refAudio('a2', 16)] },
    { referenceVideos: [refVideo('bad', 5, 'video/webm')] },
    { referenceAudios: [refAudio('bad', 5, 'audio/ogg')] },
  ]) {
    reset();
    await assert.rejects(runway.createVideoTask(draft(patch)));
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.refreshes.length, 0);
    assert.equal(fixture.uploads.length, 0);
  }
});

test('Happy Wan measures clips before uploading, re-measures duration 0, and saves prepared references before POST', async t => {
  const previous = { document: globalThis.document, window: globalThis.window };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  let measuredVideo = 10;
  let measuredAudio = 8;
  globalThis.window = { setTimeout, clearTimeout };
  globalThis.document = {
    createElement: kind => ({
      set src(_value) {
        this.duration = kind === 'video' ? measuredVideo : measuredAudio;
        queueMicrotask(() => this.onloadedmetadata());
      },
      removeAttribute() {},
      load() {},
    }),
  };

  const unmeasured = draft({
    referenceVideos: [refVideo('v1', 30), refVideo('v2', null)],
    referenceAudios: [refAudio('a1', null)],
  });
  reset({ taskId: 'hw-measured', endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const accepted = await runway.createVideoTask(unmeasured);
  assert.deepEqual(accepted.referenceVideos.map(v => v.duration), [30, 10]);
  assert.deepEqual(accepted.referenceAudios.map(a => a.duration), [8]);

  // Exceeding total 45s video budget after measuring must abort before POST
  reset();
  measuredVideo = 20;
  await assert.rejects(runway.createVideoTask(unmeasured), /45 seconds/);
  assert.equal(fixture.requests.length, 0);

  // Out-of-range local clips reject with zero uploads and zero POSTs
  for (const [patch, videoSeconds, expected] of [
    [{ referenceVideos: [{ id: 'local-long', url: 'blob:local-long', mimeType: 'video/mp4', duration: undefined }] }, 46, /2–45 seconds/],
    [{ referenceVideos: [{ id: 'local-short', url: 'blob:local-short', mimeType: 'video/mp4', duration: undefined }] }, 1.5, /2–45 seconds/],
    [{ referenceVideos: [refVideo('v1', 30), { id: 'local-over-total', url: 'blob:local-over-total', mimeType: 'video/mp4', duration: undefined }] }, 20, /45 seconds/],
  ]) {
    reset();
    measuredVideo = videoSeconds;
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith('blob:')) return { ok: true, blob: async () => ({ type: 'video/mp4', size: 1024 }) };
      fixture.requests.push({ url, options });
      return new Response(JSON.stringify({ taskId: 'unexpected' }));
    };
    await assert.rejects(runway.createVideoTask(draft(patch)), expected);
    assert.equal(fixture.uploads.length, 0);
    assert.equal(fixture.requests.length, 0);
  }

  // Stored duration: 0 is treated as unmeasured and re-measured
  reset({ taskId: 'hw-zero', endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan' });
  measuredVideo = 9;
  measuredAudio = 6;
  const remeasured = await runway.createVideoTask(draft({
    referenceVideos: [refVideo('v0', 0)],
    referenceAudios: [refAudio('a0', 0)],
  }));
  assert.deepEqual(remeasured.referenceVideos.map(v => v.duration), [9]);
  assert.deepEqual(remeasured.referenceAudios.map(a => a.duration), [6]);

  // savePreparedReferences receives prepared references before the POST and aborts POST on failure
  reset({ taskId: 'hw-saved', endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan' });
  let saved;
  const savedRefs = await runway.createVideoTask(draft({
    referenceImages: [refImage('img')],
    referenceVideos: [refVideo('vid', 6)],
    referenceAudios: [refAudio('aud', 7)],
  }), {
    id: 'hw-card-save',
    userId: 'user-a',
    savePreparedReferences: async refs => {
      assert.equal(fixture.requests.length, 0);
      saved = refs;
      return true;
    },
  });
  assert.equal(fixture.requests.length, 1);
  assert.deepEqual(saved.referenceImages.map(i => i.data), ['https://media.test/img-renewed.png']);
  assert.deepEqual(saved.referenceVideos.map(v => v.url), ['https://media.test/vid-renewed.mp4']);
  assert.deepEqual(saved.referenceAudios.map(a => a.url), ['https://media.test/aud-renewed.mp3']);
  assert.deepEqual(savedRefs.referenceImages, saved.referenceImages);
  assert.deepEqual(savedRefs.referenceVideos, saved.referenceVideos);
  assert.deepEqual(savedRefs.referenceAudios, saved.referenceAudios);

  reset();
  await assert.rejects(
    runway.createVideoTask(draft(), { id: 'hw-unsaved', userId: 'user-a', savePreparedReferences: async () => false }),
    /No provider request/,
  );
  assert.equal(fixture.requests.length, 0);
});

test('Happy Wan submits desktop-local workspace media URLs so the local sidecar can upload them', async t => {
  const previous = { window: globalThis.window };
  t.after(() => {
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
  });
  const origin = 'http://127.0.0.1:43123';
  const localMedia = path => `${origin}/storage/v1/object/authenticated/media/${path}`;
  globalThis.window = {
    location: { origin },
    __BANANA_STUDIO_CONFIG__: { mode: 'local' },
  };

  // image_to_video: startImageUrl + endImageUrl
  const startUrl = localMedia('u1/start.png');
  const endUrl = localMedia('u1/end.png');
  reset({ taskId: 'hw-local-i2v', endpoint: 'alibaba/happy-wan/image-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const i2v = await runway.createVideoTask(draft({
    prompt: 'Glide forward from @FIRST_FRAME to @LAST_FRAME.',
    referenceImages: [
      { id: 'start', data: startUrl, mimeType: 'image/png', isFirstFrame: true },
      { id: 'end', data: endUrl, mimeType: 'image/png', isLastFrame: true },
    ],
  }));
  assert.equal(i2v.taskId, 'hw-local-i2v');
  assert.equal(fixture.requests[0].url, '/api/fal-h3-video');
  assert.equal(JSON.parse(fixture.requests[0].options.body).startImageUrl, startUrl);
  assert.equal(JSON.parse(fixture.requests[0].options.body).endImageUrl, endUrl);

  // reference_to_video: imageUrls + videoUrls + audioUrls
  const refImgUrl = localMedia('u1/ref.png');
  const refVidUrl = localMedia('u1/ref.mp4');
  const refAudUrl = localMedia('u1/ref.mp3');
  reset({ taskId: 'hw-local-r2v', endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const r2v = await runway.createVideoTask(draft({
    prompt: 'Combine @IMAGE_1, @VIDEO_1, and @AUDIO_1.',
    referenceImages: [{ id: 'r1', data: refImgUrl, mimeType: 'image/png' }],
    referenceVideos: [{ id: 'v1', url: refVidUrl, mimeType: 'video/mp4', duration: 6 }],
    referenceAudios: [{ id: 'a1', url: refAudUrl, mimeType: 'audio/mpeg', duration: 8 }],
  }));
  assert.equal(r2v.taskId, 'hw-local-r2v');
  assert.equal(fixture.requests[0].url, '/api/fal-h3-video');
  const r2vBody = JSON.parse(fixture.requests[0].options.body);
  assert.deepEqual(r2vBody.imageUrls, [refImgUrl]);
  assert.deepEqual(r2vBody.videoUrls, [refVidUrl]);
  assert.deepEqual(r2vBody.audioUrls, [refAudUrl]);

  // edit + extend: source videoUrl + extra reference URLs
  const srcVidUrl = localMedia('u1/source.mp4');
  const extraVidUrl = localMedia('u1/extra.mp4');
  for (const [videoOperation, taskId, endpoint] of [
    ['edit', 'hw-local-edit', 'alibaba/happy-wan/edit-video'],
    ['extend', 'hw-local-extend', 'alibaba/happy-wan/extend-video'],
  ]) {
    reset({ taskId, endpoint, queueEndpoint: 'alibaba/happy-wan' });
    const accepted = await runway.createVideoTask(draft({
      videoOperation,
      prompt: 'Transform @VIDEO_1 with @VIDEO_2, @IMAGE_1, and @AUDIO_1.',
      referenceImages: [{ id: 'img', data: refImgUrl, mimeType: 'image/png' }],
      referenceVideos: [
        { id: 'src', url: srcVidUrl, mimeType: 'video/mp4', duration: 10 },
        { id: 'extra', url: extraVidUrl, mimeType: 'video/mp4', duration: 5 },
      ],
      referenceAudios: [{ id: 'aud', url: refAudUrl, mimeType: 'audio/mpeg', duration: 6 }],
    }));
    assert.equal(accepted.taskId, taskId);
    assert.equal(fixture.requests[0].url, '/api/fal-h3-video');
    const body = JSON.parse(fixture.requests[0].options.body);
    assert.equal(body.videoUrl, srcVidUrl);
    assert.deepEqual(body.imageUrls, [refImgUrl]);
    assert.deepEqual(body.videoUrls, [extraVidUrl]);
    assert.deepEqual(body.audioUrls, [refAudUrl]);
  }

  // text_to_video in desktop mode (no media) still reaches /api/fal-h3-video
  reset({ taskId: 'hw-local-t2v', endpoint: 'alibaba/happy-wan/text-to-video', queueEndpoint: 'alibaba/happy-wan' });
  const t2v = await runway.createVideoTask(draft({ prompt: 'A calm mountain lake at dawn.' }));
  assert.equal(t2v.taskId, 'hw-local-t2v');
  assert.equal(fixture.requests[0].url, '/api/fal-h3-video');
  assert.equal('tier' in JSON.parse(fixture.requests[0].options.body), false);

  // Desktop-local Prime submit sends tier: 'prime' across all five modes
  for (const [mode, overrides, endpoint] of [
    ['text_to_video', { prompt: 'Lake at dawn.' }, 'alibaba/happy-wan/prime/text-to-video'],
    ['image_to_video', { prompt: 'Move from @FIRST_FRAME.', referenceImages: [{ id: 'start', data: startUrl, mimeType: 'image/png', isFirstFrame: true }] }, 'alibaba/happy-wan/prime/image-to-video'],
    ['reference_to_video', { prompt: 'Use @VIDEO_1.', referenceVideos: [{ id: 'v1', url: refVidUrl, mimeType: 'video/mp4', duration: 6 }] }, 'alibaba/happy-wan/prime/reference-to-video'],
    ['edit', { videoOperation: 'edit', prompt: 'Edit @VIDEO_1.', referenceVideos: [{ id: 'src', url: srcVidUrl, mimeType: 'video/mp4', duration: 10 }] }, 'alibaba/happy-wan/prime/edit-video'],
    ['extend', { videoOperation: 'extend', prompt: 'Extend @VIDEO_1.', referenceVideos: [{ id: 'src', url: srcVidUrl, mimeType: 'video/mp4', duration: 10 }] }, 'alibaba/happy-wan/prime/extend-video'],
  ]) {
    reset({ taskId: `hw-local-prime-${mode}`, endpoint, queueEndpoint: 'alibaba/happy-wan' });
    await runway.createVideoTask(draft({ ...overrides, happyWanOptions: { enableSafetyChecker: true, tier: 'prime' } }));
    const body = JSON.parse(fixture.requests[0].options.body);
    assert.equal(body.tier, 'prime');
    assert.equal(body.mode, mode);
  }
  // Hosted mode must still pre-validate with buildHappyWanInput and reject non-HTTPS URLs before POST
  delete globalThis.window;
  reset();
  await assert.rejects(
    runway.createVideoTask(draft({
      prompt: 'Glide forward from @FIRST_FRAME.',
      referenceImages: [{ id: 'start', data: startUrl, mimeType: 'image/png', isFirstFrame: true }],
    })),
    /Start image must be an HTTPS URL/,
  );
  assert.equal(fixture.requests.length, 0);

  reset();
  await assert.rejects(
    runway.createVideoTask(draft({
      videoOperation: 'edit',
      prompt: 'Edit @VIDEO_1.',
      referenceVideos: [{ id: 'src', url: srcVidUrl, mimeType: 'video/mp4', duration: 6 }],
    })),
    /Source video must be an HTTPS URL/,
  );
  assert.equal(fixture.requests.length, 0);
});

test('Happy Wan pending and stored rows preserve model, options, Auto duration, audio, and fallbacks', async () => {
  reset();
  const pendingConfig = {
    videoModel: 'happy-wan',
    videoOperation: 'extend',
    videoAspectRatio: 'adaptive',
    videoQuality: '720p',
    videoDuration: -1,
    audioEnabled: false,
    happyWanOptions: { enableSafetyChecker: false },
  };
  assert.equal(await storage.createPendingVideo('hw-job', 'hw-req', 'Extend Video 1 indoors.', pendingConfig), true);

  for (const row of [
    fixture.insertedRow,
    { ...fixture.insertedRow, metadata: { ...fixture.insertedRow.metadata, videoModel: undefined } },
  ]) {
    fixture.readRow = row;
    const saved = await storage.getImageById('hw-job', 'user-a');
    assert.equal(saved.videoModel, 'happy-wan');
    assert.equal(saved.generationProvider, 'fal');
    assert.equal(saved.videoOperation, 'extend');
    assert.equal(saved.videoQuality, '720p');
    assert.equal(saved.videoDuration, -1);
    assert.equal(saved.audioEnabled, false);
    assert.deepEqual(saved.happyWanOptions, { enableSafetyChecker: false });
  }

  fixture.readRow = {
    id: 'hw-bare', user_id: 'user-a', type: 'video', prompt: 'Bare Happy Wan row', url: 'https://storage.example/hw.mp4',
    image_model: 'happy-wan', created_at: 1, status: 'completed', metadata: {},
  };
  const bare = await storage.getImageById('hw-bare', 'user-a');
  assert.equal(bare.videoModel, 'happy-wan');
  assert.equal(bare.generationProvider, 'fal');
  assert.equal(bare.videoQuality, '1080p');
  assert.equal(bare.videoAspectRatio, 'adaptive');
  assert.equal(bare.videoDuration, 5);
  assert.equal(bare.audioEnabled, true);

  // Prime tier round-trips through pending + saved rows and falls back to the saved Prime endpoint
  reset();
  assert.equal(await storage.createPendingVideo('hw-prime-job', 'hw-prime-req', 'Prime shot.', {
    videoModel: 'happy-wan',
    videoOperation: 'generate',
    videoAspectRatio: '16:9',
    videoQuality: '1080p',
    videoDuration: 5,
    audioEnabled: true,
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
  }), true);
  fixture.readRow = fixture.insertedRow;
  const savedPrime = await storage.getImageById('hw-prime-job', 'user-a');
  assert.deepEqual(savedPrime.happyWanOptions, { enableSafetyChecker: true, tier: 'prime' });

  fixture.readRow = {
    id: 'hw-prime-fallback', user_id: 'user-a', type: 'video', prompt: 'Prime without options.tier',
    url: 'https://storage.example/hw-prime.mp4', image_model: 'happy-wan', created_at: 2, status: 'completed',
    metadata: { videoModel: 'happy-wan', falEndpoint: 'alibaba/happy-wan/prime/edit-video', happyWanOptions: { enableSafetyChecker: false } },
  };
  const fallbackPrime = await storage.getImageById('hw-prime-fallback', 'user-a');
  assert.deepEqual(fallbackPrime.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });

  fixture.readRow = {
    id: 'hw-prime-malformed', user_id: 'user-a', type: 'video', prompt: 'Prime with malformed options.tier',
    url: 'https://storage.example/hw-prime-malformed.mp4', image_model: 'happy-wan', created_at: 3, status: 'completed',
    metadata: { videoModel: 'happy-wan', falEndpoint: 'alibaba/happy-wan/prime/edit-video', happyWanOptions: { enableSafetyChecker: false, tier: 'Prime' } },
  };
  const malformedPrime = await storage.getImageById('hw-prime-malformed', 'user-a');
  assert.deepEqual(malformedPrime.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
});

test('Happy Wan Enhance selects the Wan 4.0 plain-text guide, passes stills, normalizes tags, and marks audio/ratio changes stale', async t => {
  const runEnhance = async ({ prompt, images = [], videos = [], audios = [], duration = 5, operation = 'generate', happyWanContext, response }) => {
    let sentBody;
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return Response.json({ text: response });
    });
    const output = await enhance.enhanceVideoPrompt(
      prompt, images, duration, 'happy-wan', operation, videos, audios,
      { model: 'gpt-6.2-sol', reasoningEffort: 'low', thinkingLevel: 'MEDIUM' },
      undefined, undefined, happyWanContext,
    );
    const parts = sentBody.contents.parts;
    return { output, parts, instruction: parts.filter(part => typeof part.text === 'string').map(part => part.text).join('\n') };
  };

  const start = { id: 'start', data: 'c3RhcnQ=', mimeType: 'image/jpeg', isFirstFrame: true };
  const end = { id: 'end', data: 'ZW5k', mimeType: 'image/jpeg', isLastFrame: true };
  const refA = { id: 'ref-a', data: 'cmVmYQ==', mimeType: 'image/jpeg' };

  const t2v = await runEnhance({
    prompt: 'A paper boat sails down a gutter.',
    duration: -1,
    happyWanContext: { aspectRatio: '21:9', audioEnabled: false },
    response: 'Plain prose prompt for Happy Wan.',
  });
  assert.equal(t2v.output, 'Plain prose prompt for Happy Wan.');
  assert.match(t2v.instruction, /Happy Wan \(Alibaba Wan 4\.0\)/);
  assert.match(t2v.instruction, /Duration is set to Auto/);
  assert.match(t2v.instruction, /21:9 aspect ratio/);
  assert.match(t2v.instruction, /AUDIO: Off/);

  const i2v = await runEnhance({
    prompt: 'Transition from @FIRST_FRAME to @LAST_FRAME.',
    images: [end, start],
    duration: 8,
    happyWanContext: { aspectRatio: 'adaptive', audioEnabled: true },
    response: 'Smooth camera move from @FIRST_FRAME to @LAST_FRAME.',
  });
  assert.match(i2v.instruction, /=== START FRAME ===/);
  assert.match(i2v.instruction, /=== END FRAME ===/);
  assert.deepEqual(i2v.parts.filter(p => p.inlineData).map(p => p.inlineData.data), [start.data, end.data]);
  assert.equal(i2v.output, 'Smooth camera move from the first frame to the last frame.');

  const ext = await runEnhance({
    operation: 'extend',
    prompt: 'Continue @VIDEO_1 with @IMAGE_1 and @AUDIO_1.',
    images: [refA],
    videos: [{ id: 'src', url: 'https://media.test/src.mp4', mimeType: 'video/mp4', duration: 6 }],
    audios: [{ id: 'voice', url: 'https://media.test/voice.mp3', mimeType: 'audio/mpeg', duration: 6 }],
    duration: 10,
    happyWanContext: { aspectRatio: '16:9', audioEnabled: true },
    response: 'Extend @VIDEO_1: @IMAGE_1 walks indoors with @AUDIO_1.',
  });
  assert.match(ext.instruction, /MODE: Extend video/);
  assert.match(ext.instruction, /Framing and aspect ratio follow Video 1/);
  assert.deepEqual(ext.parts.filter(p => p.inlineData).map(p => p.inlineData.data), [refA.data]);
  assert.equal(ext.output, 'Extend Video 1: Image 1 walks indoors with Audio 1.');

  // Staleness on audio/ratio changes and image reference limit
  const media = {
    id: 'saved-hw', mediaType: 'video', videoModel: 'happy-wan', generationProvider: 'fal', videoOperation: 'generate',
    prompt: 'A glowing paper lantern drifts over a canal.', originalPrompt: 'Lantern over canal',
    videoQuality: '720p', videoAspectRatio: '21:9', videoDuration: -1, audioEnabled: false,
    happyWanOptions: { enableSafetyChecker: false }, aspectRatio: '16:9', resolution: '1K',
    referenceImages: [], referenceVideos: [], referenceAudios: [],
  };
  const recreated = enhance.createRecreateConfig(media, 'gpt-image-2.6-sunburst');
  assert.equal(enhance.isEnhancedPromptStale(recreated), false);
  assert.equal(enhance.isEnhancedPromptStale({ ...recreated, happyWanOptions: { ...recreated.happyWanOptions, tier: 'prime' } }), false);
  assert.equal(enhance.isEnhancedPromptStale({ ...recreated, audioEnabled: true }), true);
  assert.equal(enhance.isEnhancedPromptStale({ ...recreated, videoAspectRatio: '9:16' }), true);
  assert.equal(enhance.getReferenceImageLimit(recreated), 50);
  assert.equal(enhance.getReferenceImageLimit({ ...recreated, videoOperation: 'edit' }), 50);

  // Recreate preserves saved tier and falls back to Prime when only falEndpoint indicates Prime
  const recreatedPrime = enhance.createRecreateConfig({
    ...media,
    happyWanOptions: { enableSafetyChecker: false, tier: 'prime' },
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
  }, 'gpt-image-2.6-sunburst');
  assert.deepEqual(recreatedPrime.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
  const recreatedFromEndpoint = enhance.createRecreateConfig({
    ...media,
    happyWanOptions: undefined,
    falEndpoint: 'alibaba/happy-wan/prime/extend-video',
  }, 'gpt-image-2.6-sunburst');
  assert.deepEqual(recreatedFromEndpoint.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
  const recreatedFromMalformedTier = enhance.createRecreateConfig({
    ...media,
    happyWanOptions: { enableSafetyChecker: false, tier: 'Prime' },
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
  }, 'gpt-image-2.6-sunburst');
  assert.deepEqual(recreatedFromMalformedTier.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
});

test('Happy Wan Enhance rejects invalid drafts without calling the text model', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected text call'); });
  const start = { id: 'start', data: 'c3RhcnQ=', mimeType: 'image/jpeg', isFirstFrame: true };
  const unmarked = { id: 'unmarked', data: 'dW5tYXJrZWQ=', mimeType: 'image/jpeg' };
  const srcVideo = { id: 'src', url: 'https://media.test/src.mp4', mimeType: 'video/mp4', duration: 6 };

  for (const [label, run, expected] of [
    ['first-frame mixed with unmarked image', () => enhance.enhanceVideoPrompt('Animate this.', [start, unmarked], 5, 'happy-wan', 'generate', [], [], {}, undefined, undefined, { aspectRatio: 'adaptive', audioEnabled: true }), /frame roles/],
    ['duration 46 outside 2-45', () => enhance.enhanceVideoPrompt('A storm rolls in.', [], 46, 'happy-wan', 'generate', [], [], {}, undefined, undefined, { aspectRatio: '16:9', audioEnabled: true }), /2–45 seconds/],
    ['frame roles on Edit', () => enhance.enhanceVideoPrompt('Edit shot.', [start], -1, 'happy-wan', 'edit', [srcVideo], [], {}, undefined, undefined, { aspectRatio: 'adaptive', audioEnabled: true }), /frame roles/],
    ['missing source video on Extend', () => enhance.enhanceVideoPrompt('Continue shot.', [], 5, 'happy-wan', 'extend', [], [], {}, undefined, undefined, { aspectRatio: 'adaptive', audioEnabled: true }), /source video/],
    ['empty brief', () => enhance.enhanceVideoPrompt('   ', [], 5, 'happy-wan', 'generate', [], [], {}, undefined, undefined, { aspectRatio: 'adaptive', audioEnabled: true }), /Enter a prompt/],
  ]) {
    await assert.rejects(run(), expected, label);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});
