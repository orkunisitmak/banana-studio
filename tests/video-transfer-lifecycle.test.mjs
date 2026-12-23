import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  authService: `export const session = { user: { id: 'owner' }, access_token: 'test' };
    export const supabase = { auth: { getSession: async () => ({ data: { session: structuredClone(session) } }) } };
    export const logUsage = async () => {};`,
  providerRouting: `export const selectProvider = async model => model === 'minimax-h3' ? 'fal' : 'evolink';`,
  storageService: `import { session } from './authService';
    export const refreshMediaAccessUrl = async url => url.includes('missing') ? null : url.replace('expired', 'fresh');
    export const uploadBase64ToPublicUrl = async () => null;
    export const uploads = [];
    export const uploadVideoBlobToPublicUrl = async (_blob, _mime, _prefix, _extension, options) => {
      if (options?.expectedUserId !== undefined && options.expectedUserId !== session.user.id) return null;
      uploads.push(session.user.id);
      return 'https://media.test/stored.mp4';
    };
    export const uploadBlobToPublicUrl = async () => { throw Error('Unexpected upload'); };`,
};
const compiled = await build({
  absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'esm',
  stdin: { resolveDir: root, contents: `export { createVideoTask, pollVideoTask, isRecoverableVideoTaskError } from './src/services/runwayService';
    export { session, supabase } from './src/services/authService';
    export { uploads } from './src/services/storageService';` },
  plugins: [{ name: 'video-fixtures', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|providerRouting)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: stubs[args.path] }));
  } }],
});
const { session, supabase, uploads, createVideoTask, pollVideoTask, isRecoverableVideoTaskError } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const edit = { videoModel: 'seedance-2.5', videoProvider: 'evolink', videoOperation: 'edit', prompt: 'Turn the sky orange.',
  videoQuality: '720p', videoAspectRatio: 'adaptive', videoDuration: -1, referenceImages: [], referenceAudios: [],
  referenceVideos: [{ id: 'v', url: 'https://media.test/source.mp4', mimeType: 'video/mp4' }] };
const context = { id: 'card', userId: 'owner' };
const resultUrl = 'https://media.test/result.mp4';
const success = () => Response.json({ status: 'SUCCEEDED', output: [resultUrl] });

function offline(t, reply, onLoad) {
  const requests = [], delays = [], reads = [];
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  t.after(() => { globalThis.window = oldWindow; globalThis.document = oldDocument; session.user.id = 'owner'; uploads.length = 0; });
  globalThis.window = { setTimeout: () => 0, clearTimeout() {} };
  globalThis.document = { createElement: kind => ({
    duration: 7, videoWidth: 1920, videoHeight: 1080, pause() {}, load() {}, removeAttribute() {},
    set src(value) { reads.push([kind, value]); queueMicrotask(() => {
      onLoad?.();
      if (value.includes('expired')) this.onerror(); else this.onloadedmetadata();
    }); },
  }) };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, method: init?.method || 'GET', body: init?.body && JSON.parse(init.body) });
    return reply(url, requests.length);
  });
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { delays.push(ms); queueMicrotask(fn); });
  return { requests, delays, reads };
}

test('Seedance measures renewed hosted audio and reuses the local video duration in both request and saved references', async t => {
  const { requests, reads } = offline(t, url => url === 'blob:local' ? new Response(new Blob(['video'], { type: 'video/mp4' })) : Response.json({ taskId: 'id' }));
  let saved;
  await createVideoTask({ ...edit, videoOperation: 'generate', videoDuration: 5, videoAspectRatio: '16:9',
    referenceVideos: [{ id: 'v', url: 'blob:local', mimeType: 'video/mp4' }],
    referenceAudios: [{ id: 'a', url: 'https://media.test/expired.mp3', mimeType: 'audio/mpeg' }],
  }, { ...context, savePreparedReferences: async refs => { saved = refs; return true; } });
  assert.deepEqual(reads, [['audio', 'https://media.test/fresh.mp3'], ['video', 'blob:local']]);
  assert.deepEqual(requests.at(-1).body.videoDurations, [7]);
  assert.deepEqual(requests.at(-1).body.audioDurations, [7]);
  assert.equal(saved.referenceAudios[0].duration, 7);
  assert.equal(saved.referenceVideos[0].url, 'https://media.test/stored.mp4');
});

test('a broken reference cannot start billable Edit preprocessing', async t => {
  const { requests } = offline(t, () => Response.json({ error: 'unexpected' }, { status: 400 }));
  await assert.rejects(createVideoTask({ ...edit, referenceImages: [{ id: 'unavailable', data: 'https://media.test/missing.png', mimeType: 'image/png' }] }, context), /reference image could not be loaded/);
  assert.deepEqual(requests, []);
});

test('switching accounts while inspecting Edit footage blocks the paid scale request', async t => {
  const { requests } = offline(t, () => Response.json({ error: 'unexpected' }, { status: 400 }), () => { session.user.id = 'other'; });
  await assert.rejects(createVideoTask(edit, context), /Session changed/);
  assert.deepEqual(requests, []);
});

test('switching accounts during a local probe cannot write the clip to the new account', async t => {
  const { requests } = offline(t, () => new Response(new Blob(['video'], { type: 'video/mp4' })), () => { session.user.id = 'other'; });
  await assert.rejects(createVideoTask({ ...edit, referenceVideos: [{ id: 'v', url: 'blob:local', mimeType: 'video/mp4' }] }, context));
  assert.deepEqual(uploads, []);
  assert.deepEqual(requests.map(r => r.url), ['blob:local']);
});

test('a failed gallery save blocks both the paid resize and generation', async t => {
  const { requests } = offline(t, () => Response.json({ error: 'unexpected' }, { status: 400 }));
  await assert.rejects(createVideoTask(edit, { ...context, savePreparedReferences: async () => false }), /No provider request/);
  assert.deepEqual(requests, []);
});

test('deletion during a paid resize stops generation without saving the scaled copy', async t => {
  let deleted = false;
  const saved = [];
  const { requests } = offline(t, (_url, n) => {
    if (n === 1) return Response.json({ requestId: 'resize' });
    deleted = true;
    return Response.json({ status: 'SUCCEEDED', videoUrl: 'https://media.test/scaled.mp4' });
  });
  await assert.rejects(createVideoTask(edit, {
    ...context, assertActive() { if (deleted) throw new Error('Deleted'); },
    savePreparedReferences: async refs => { saved.push(refs.referenceVideos[0].url); return true; },
  }), /Deleted/);
  assert.deepEqual(saved, [edit.referenceVideos[0].url]);
  assert.deepEqual(requests.map(r => r.url), ['/api/fal-video-scale', '/api/fal-video-scale?requestId=resize']);
});

test('a rate-limited resize honors the requested delay and cancellation ends the same job', async t => {
  const { requests, delays } = offline(t, (_url, n) => {
    if (n === 1) return Response.json({ requestId: 'resize' });
    if (n === 2) return Response.json({}, { status: 429, headers: { 'Retry-After': '20' } });
    return Response.json({ status: 'CANCELLED', error: 'Resize cancelled' });
  });
  await assert.rejects(createVideoTask(edit, context), /Resize cancelled/);
  assert.ok(delays.includes(20000));
  assert.deepEqual(requests.map(r => r.method), ['POST', 'GET', 'GET']);
});

test('Edit polls the original resize after a gateway failure, submitting only the scaled URL but retaining the original', async t => {
  const scaled = 'https://media.test/scaled.mp4';
  const { requests } = offline(t, (_url, n) => {
    if (n === 1) return Response.json({ requestId: 'resize' });
    if (n === 2) return Response.json({ error: 'bad gateway' }, { status: 502 });
    if (n === 3) return Response.json({ status: 'SUCCEEDED', videoUrl: scaled });
    return Response.json({ taskId: 'job' });
  });
  const result = await createVideoTask(edit, context);
  assert.deepEqual(requests.map(r => r.url), ['/api/fal-video-scale', '/api/fal-video-scale?requestId=resize', '/api/fal-video-scale?requestId=resize', '/api/seedance-video']);
  assert.deepEqual(requests.at(-1).body.videoUrls, [scaled]);
  assert.equal(result.referenceVideos[0].url, 'https://media.test/source.mp4');
});

test('H3 measures a saved Auto duration without probing an already measured reference', async t => {
  const { requests, reads } = offline(t, () => Response.json({ taskId: 'h3' }));
  const metadata = { mimeType: 'video/mp4', width: 1920, height: 1080 };
  let savedDurations;
  await createVideoTask({
    videoModel: 'minimax-h3', videoProvider: 'fal', h3MaxMode: 'reference_to_video', prompt: 'Keep the same scene.',
    videoDuration: 5, videoQuality: '1080p', videoAspectRatio: '16:9', referenceImages: [], referenceAudios: [],
    referenceVideos: [
      { ...metadata, id: 'auto', url: 'https://media.test/expired.mp4', duration: -1 },
      { ...metadata, id: 'measured', url: 'https://media.test/measured.mp4', duration: 4.5 },
    ],
  }, { ...context, savePreparedReferences: async refs => {
    savedDurations = refs.referenceVideos.map(video => video.duration);
    return true;
  } });
  assert.deepEqual(reads, [['video', 'https://media.test/fresh.mp4']]);
  assert.deepEqual(savedDurations, [7, 4.5]);
  assert.deepEqual(requests.map(request => request.url), ['/api/fal-h3-video']);
  assert.deepEqual(requests[0].body.mediaMetadata.videos.map(video => video.duration), [7, 4.5]);
});

test('H3 cannot deliver the old account’s completion after the optional output duration probe', async t => {
  const progress = [];
  const { requests } = offline(t, success, () => { session.user.id = 'other'; });
  await assert.rejects(pollVideoTask('h3', p => progress.push(p), 'minimax-h3', 'minimax/h3-max/text-to-video', undefined, 'fal', 'owner'), isRecoverableVideoTaskError);
  assert.deepEqual(progress, []);
  assert.equal(requests.length, 1);
});

test('OpenRouter keeps its route and Retry-After delay through repeated progress and a malformed completion', async t => {
  const progress = [];
  const { requests, delays } = offline(t, (_url, n) => {
    if (n <= 2) return Response.json({ status: 'RUNNING', progress: 0.5 });
    if (n === 3) return Response.json({ retryable: true }, { status: 429, headers: { 'Retry-After': '20' } });
    if (n === 4) return Response.json({ status: 'SUCCEEDED', output: [''] });
    return success();
  });
  const result = await pollVideoTask('bs_openrouter_seedance-2.5_job', p => progress.push(p), 'seedance-2.5', undefined, undefined, 'openrouter', 'owner');
  assert.deepEqual(result.urls, [resultUrl]);
  assert.deepEqual(progress, [0.5, 1]);
  assert.ok(delays.includes(20000));
  assert.ok(requests.every(r => r.method === 'GET' && r.url === '/api/seedance-video?taskId=bs_openrouter_seedance-2.5_job'));
});

test('a transient first session read cannot mark an accepted video failed', async t => {
  const { requests } = offline(t, success);
  t.mock.method(supabase.auth, 'getSession', async () => { throw new TypeError('Offline'); }, { times: 1 });
  const result = await pollVideoTask('saved', undefined, 'seedance-2.5', undefined, undefined, 'evolink', 'owner');
  assert.deepEqual(result.urls, [resultUrl]);
  assert.deepEqual(requests.map(r => r.method), ['GET']);
});

test('H3 Max keeps following a paid video through a short outage', async t => {
  const { delays } = offline(t, (_url, n) => {
    if (n === 1) return Response.json({ status: 'RUNNING', progress: 0.2 });
    if (n <= 5) throw new TypeError('Failed to fetch');
    return Response.json({ status: 'SUCCEEDED', output: [resultUrl], duration: 5 });
  });
  const result = await pollVideoTask('h3', undefined, 'minimax-h3', 'minimax/h3-max/text-to-video', undefined, 'fal', 'owner');
  assert.deepEqual(result.urls, [resultUrl]);
  assert.deepEqual(delays, [750, 5000, 5000, 5000, 5000]);
});

test('a long rate limit releases the status response and keeps the task resumable', async t => {
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  const { requests } = offline(t, () => new Response(body, { status: 429, headers: { 'Retry-After': '1800' } }));
  await assert.rejects(pollVideoTask('saved', undefined, 'seedance-2.5', undefined, undefined, 'evolink', 'owner'), isRecoverableVideoTaskError);
  assert.equal(cancelled, true);
  assert.equal(requests.length, 1);
});

test('malformed or credential-bearing result URLs do not complete an accepted video', async t => {
  const progress = [];
  const { requests } = offline(t, (_url, n) => n <= 2
    ? Response.json({ status: 'SUCCEEDED', output: [n === 1 ? 'https://' : 'https://example@media.test/result.mp4'] })
    : success());
  const result = await pollVideoTask('saved', p => progress.push(p), 'seedance-2.5', undefined, undefined, 'evolink', 'owner');
  assert.deepEqual(result.urls, [resultUrl]);
  assert.deepEqual(progress, [1]);
  assert.equal(requests.length, 3);
});

test('a running job clears the read failure budget but a provider failure terminates immediately', async t => {
  const { requests } = offline(t, (_url, n) => {
    if (n === 5) return Response.json({ status: 'RUNNING', progress: 0.25 });
    if (n <= 9) return Response.json({ error: 'interrupted' }, { status: 502 });
    if (n === 10) return Response.json({ status: 'FAILED', error: 'Render failed' });
    return success();
  });
  await assert.rejects(pollVideoTask('saved', undefined, 'seedance-2.5', undefined, undefined, 'evolink', 'owner'),
    error => !isRecoverableVideoTaskError(error) && /Render failed/.test(error.message));
  assert.equal(requests.length, 10);
});

test('unrecognized successful responses exhaust the status read budget without failing a paid video', async t => {
  const { requests } = offline(t, (_url, n) => n <= 5 ? Response.json({ error: 'unavailable' }) : success());
  await assert.rejects(pollVideoTask('saved', undefined, 'seedance-2.5', undefined, undefined, 'evolink', 'owner'), isRecoverableVideoTaskError);
  assert.equal(requests.length, 5);
});
