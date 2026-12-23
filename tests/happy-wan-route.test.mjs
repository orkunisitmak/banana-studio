import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { createMediaUploader } from '../desktop/server/uploads.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const state = {
  userId: 'owner',
  prefs: {},
  tasks: [],
  generations: [],
  ledger: [],
  h3Usage: [],
  billingCosts: new Map(),
};
globalThis.__happyWanRouteTest = state;

const stubs = {
  'auth.js': `
    const s = () => globalThis.__happyWanRouteTest;
    export const applyCors = () => {};
    export const requireUser = async (req, res) => {
      const id = req.headers?.['x-test-user'] || s().userId;
      if (!id) { res.status(401).json({ error: 'Missing authorization token' }); return null; }
      return { id };
    };
    export const createUserScopedClient = () => ({
      rpc: (name) => ({ abortSignal: async () => name === 'get_provider_preferences' ? { data: { ...s().prefs }, error: null } : { error: 'Unknown RPC' } }),
    });
    export const createServiceRoleClient = () => null;
  `,
  'openaiGuard.js': `
    const s = () => globalThis.__happyWanRouteTest;
    export const startPaidRequest = async (_req, _res, user, kind, provider) => {
      s().ledger.push({ name: 'start', userId: user.id, kind, provider });
      return { finish: async (outcome, _id, status) => { s().ledger.push({ name: 'finish', outcome, status }); } };
    };
  `,
  'providerTasks.js': `
    const s = () => globalThis.__happyWanRouteTest;
    const makeRegistry = () => ({
      from: (table) => {
        if (table !== 'generations') return { insert: async () => ({ error: null }) };
        return {
          select: () => {
            const filters = [];
            const q = {
              eq(k, v) { filters.push(r => r[k] === v); return q; },
              async maybeSingle() {
                const row = s().generations.find(r => filters.every(f => f(r)));
                return { data: row ? JSON.parse(JSON.stringify(row)) : null, error: null };
              },
            };
            return q;
          },
          update: (values) => {
            const filters = [];
            const q = {
              eq(k, v) { filters.push(r => k === 'metadata' ? JSON.stringify(r[k]) === v : r[k] === v); return q; },
              is(k, v) { filters.push(r => r[k] === v || (v === null && r[k] == null)); return q; },
              select() { return q; },
              async maybeSingle() {
                const row = s().generations.find(r => filters.every(f => f(r)));
                if (!row) return { data: null, error: null };
                Object.assign(row, JSON.parse(JSON.stringify(values)));
                return { data: { id: row.id }, error: null };
              },
            };
            return q;
          },
        };
      },
    });
    export const prepareTaskRegistry = async () => makeRegistry();
    export const registerProviderTask = async (_reg, provider, task_id, user_id) => {
      s().tasks.push({ provider, task_id, user_id });
    };
    export const requireProviderTask = async (req, res, provider, task_id) => {
      const id = req.headers?.['x-test-user'] || s().userId;
      const owned = s().tasks.some(t => t.provider === provider && t.task_id === task_id && t.user_id === id);
      if (!owned) { res.status(404).json({ error: 'Task not found' }); return false; }
      return true;
    };
  `,
  'h3Usage.js': `
    export const recordH3Usage = async (_reg, entry) => { globalThis.__happyWanRouteTest.h3Usage.push(entry); };
  `,
  'falBillingCosts.js': `
    export const fetchFalRequestCosts = async (ids) => {
      const out = new Map();
      for (const id of ids) if (globalThis.__happyWanRouteTest.billingCosts.has(id)) out.set(id, globalThis.__happyWanRouteTest.billingCosts.get(id));
      return out;
    };
  `,
};

const bundle = await build({
  stdin: {
    resolveDir: root,
    contents: `
      export { default as falVideo, handleFalVideo } from './api/fal-h3-video.ts';
      export { default as falStatus } from './api/fal-status.ts';
      export { HAPPY_WAN_ALL_ENDPOINTS, HAPPY_WAN_ENDPOINTS, HAPPY_WAN_MODEL, HAPPY_WAN_PRIME_ENDPOINTS, HAPPY_WAN_QUEUE_APP } from './src/lib/video/happyWan.ts';
    `,
  },
  absWorkingDir: root,
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
  plugins: [{
    name: 'happy-wan-route-stubs',
    setup(b) {
      b.onResolve({ filter: /(^|\/)(auth|openaiGuard|providerTasks|h3Usage|falBillingCosts)\.js$/ }, args => ({
        path: args.path.split('/').pop(),
        namespace: 'stub',
      }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, args => (
        args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }
      ));
    },
  }],
});

const { falVideo, handleFalVideo, falStatus, HAPPY_WAN_ALL_ENDPOINTS, HAPPY_WAN_ENDPOINTS, HAPPY_WAN_MODEL, HAPPY_WAN_PRIME_ENDPOINTS, HAPPY_WAN_QUEUE_APP } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

const parent = HAPPY_WAN_QUEUE_APP;
const prefix = `https://queue.fal.run/${parent}`;
const prompt = 'A lantern floats down a quiet river.';
const img1 = 'https://media.test/img-1.png', img2 = 'https://media.test/img-2.png';
const vid1 = 'https://media.test/vid-1.mp4', vid2 = 'https://media.test/vid-2.mp4';
const aud1 = 'https://media.test/aud-1.mp3';

const reset = (t, prefs = {}) => {
  state.userId = 'owner';
  state.prefs = { ...prefs };
  state.tasks = [];
  state.generations = [];
  state.ledger = [];
  state.h3Usage = [];
  state.billingCosts = new Map();
  const savedKey = process.env.FAL_KEY, savedEnabled = process.env.FAL_ENABLED;
  process.env.FAL_KEY = 'offline-fal';
  delete process.env.FAL_ENABLED;
  t.after(() => {
    if (savedKey === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = savedKey;
    if (savedEnabled === undefined) delete process.env.FAL_ENABLED; else process.env.FAL_ENABLED = savedEnabled;
  });
};

const invoke = async (handler, req, extra) => {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(v) { this.body = v; return this; },
    end() { return this; },
  };
  await handler(req, res, extra);
  return res;
};

const post = (body, user = 'owner') => invoke(falVideo, { method: 'POST', headers: { 'x-test-user': user }, query: {}, body });
const poll = (endpoint, user = 'owner', requestId = 'hw-1') => invoke(falVideo, {
  method: 'GET',
  headers: { 'x-test-user': user },
  query: { requestId, endpoint },
});
const mockFetch = (t, fn) => t.mock.method(globalThis, 'fetch', fn);

const modes = [
  [
    'text_to_video',
    'text-to-video',
    { mode: 'text_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true },
    { prompt, resolution: '1080p', aspect_ratio: '16:9', duration: 5, audio: true, enable_safety_checker: true },
  ],
  [
    'text_to_video (auto duration, silent, safety off)',
    'text-to-video',
    { mode: 'text_to_video', prompt, resolution: '480p', aspectRatio: '21:9', duration: null, audio: false, enableSafetyChecker: false },
    { prompt, resolution: '480p', aspect_ratio: '21:9', duration: null, audio: false, enable_safety_checker: false },
  ],
  [
    'image_to_video',
    'image-to-video',
    { mode: 'image_to_video', prompt, resolution: '720p', aspectRatio: 'adaptive', duration: 8, audio: false, enableSafetyChecker: false, startImageUrl: img1, endImageUrl: img2 },
    { prompt, resolution: '720p', aspect_ratio: 'adaptive', duration: 8, audio: false, enable_safety_checker: false, start_image_url: img1, end_image_url: img2 },
  ],
  [
    'reference_to_video',
    'reference-to-video',
    { mode: 'reference_to_video', prompt, resolution: '1080p', aspectRatio: '9:16', duration: -1, audio: true, enableSafetyChecker: true, imageUrls: [img1, img2], videoUrls: [vid1], audioUrls: [aud1] },
    { prompt, resolution: '1080p', aspect_ratio: '9:16', duration: null, audio: true, enable_safety_checker: true, reference_image_urls: [img1, img2], reference_video_urls: [vid1], reference_audio_urls: [aud1] },
  ],
  [
    'edit',
    'edit-video',
    { mode: 'edit', prompt, resolution: '720p', audio: false, enableSafetyChecker: false, videoUrl: vid1, imageUrls: [img1], videoUrls: [vid2], audioUrls: [aud1] },
    { prompt, video_url: vid1, resolution: '720p', audio: false, enable_safety_checker: false, reference_image_urls: [img1], reference_video_urls: [vid2], reference_audio_urls: [aud1] },
  ],
  [
    'extend',
    'extend-video',
    { mode: 'extend', prompt, resolution: '1080p', duration: 12, audio: true, enableSafetyChecker: false, videoUrl: vid1, imageUrls: [img1], videoUrls: [vid2], audioUrls: [aud1] },
    { prompt, video_url: vid1, resolution: '1080p', duration: 12, audio: true, enable_safety_checker: false, reference_image_urls: [img1], reference_video_urls: [vid2], reference_audio_urls: [aud1] },
  ],
];

for (const [label, route, fields, expectedWire] of modes) {
  test(`Happy Wan ${label}: posts exact fal payload, registers task, returns parent queue app`, async t => {
    reset(t);
    let calls = 0;
    mockFetch(t, async (raw, init) => {
      calls++;
      assert.equal(raw, `${prefix}/${route}`);
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, 'Key offline-fal');
      assert.deepEqual(JSON.parse(init.body), expectedWire);
      return Response.json({ request_id: 'hw-1', status_url: `${prefix}/requests/hw-1/status` });
    });
    const res = await post({ videoModel: HAPPY_WAN_MODEL, ...fields });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(calls, 1);
    assert.deepEqual(res.body, { taskId: 'hw-1', endpoint: `${parent}/${route}`, queueEndpoint: parent });
    assert.deepEqual(state.tasks, [{ provider: 'fal', task_id: 'hw-1', user_id: 'owner' }]);
    assert.deepEqual(state.h3Usage, [], 'Happy Wan follows Omni without H3 usage rows');
    assert.deepEqual(state.ledger.map(row => row.name), ['start', 'finish']);
  });
}

for (const [label, route, fields, expectedWire] of modes) {
  test(`Happy Wan Prime ${label}: posts to prime endpoint with no tier key, returns parent queue app`, async t => {
    reset(t);
    let calls = 0;
    mockFetch(t, async (raw, init) => {
      calls++;
      assert.equal(raw, `${prefix}/prime/${route}`);
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, 'Key offline-fal');
      const parsed = JSON.parse(init.body);
      assert.equal(Object.hasOwn(parsed, 'tier'), false);
      assert.deepEqual(parsed, expectedWire);
      return Response.json({ request_id: 'hw-prime-1', status_url: `${prefix}/requests/hw-prime-1/status` });
    });
    const res = await post({ videoModel: HAPPY_WAN_MODEL, tier: 'prime', ...fields });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(calls, 1);
    assert.deepEqual(res.body, { taskId: 'hw-prime-1', endpoint: `${parent}/prime/${route}`, queueEndpoint: parent });
    assert.deepEqual(state.tasks, [{ provider: 'fal', task_id: 'hw-prime-1', user_id: 'owner' }]);
    assert.deepEqual(state.h3Usage, []);
    assert.deepEqual(state.ledger.map(row => row.name), ['start', 'finish']);
  });
}

test('Happy Wan rejects invalid bodies before paid admission or fal calls', async t => {
  reset(t);
  const fetchSpy = mockFetch(t, () => { throw new Error('No provider call expected'); });
  for (const invalid of [
    { mode: 'text_to_video', prompt: '   ', resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'text_to_video', prompt, resolution: '4K', aspectRatio: '16:9', duration: 5 },
    { mode: 'text_to_video', prompt, resolution: '1080p', aspectRatio: '2:1', duration: 5 },
    { mode: 'text_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 1 },
    { mode: 'text_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 46 },
    { mode: 'text_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5, imageUrls: [img1] },
    { mode: 'image_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'image_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5, startImageUrl: img1, videoUrls: [vid1] },
    { mode: 'reference_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'reference_to_video', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5, startImageUrl: img1 },
    { mode: 'edit', prompt, resolution: '1080p', videoUrl: vid1, aspectRatio: '16:9' },
    { mode: 'edit', prompt, resolution: '1080p', videoUrl: vid1, duration: 5 },
    { mode: 'edit', prompt, resolution: '1080p' },
    { mode: 'extend', prompt, resolution: '1080p', videoUrl: vid1, aspectRatio: '16:9', duration: 5 },
    { mode: 'extend', prompt, resolution: '1080p', duration: 5 },
    { mode: 'edit', prompt, resolution: '1080p', videoUrl: 'http://insecure.test/v.mp4' },
    { mode: 'upscale', prompt, resolution: '1080p' },
    { mode: 'text_to_video', tier: null, prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'text_to_video', tier: 'Prime', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'text_to_video', tier: 1, prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
    { mode: 'text_to_video', tier: '', prompt, resolution: '1080p', aspectRatio: '16:9', duration: 5 },
  ]) {
    const res = await post({ videoModel: HAPPY_WAN_MODEL, ...invalid });
    assert.equal(res.statusCode, 400, JSON.stringify(invalid));
  }
  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.equal(state.ledger.length, 0);
});

test('disabled Happy Wan model setting is refused before taking a limit slot or calling fal', async t => {
  reset(t, { [HAPPY_WAN_MODEL]: 'off' });
  const fetchSpy = mockFetch(t, () => { throw new Error('No provider call expected'); });
  const res = await post({
    videoModel: HAPPY_WAN_MODEL, mode: 'text_to_video', prompt,
    resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true,
  });
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'PROVIDER_ADMISSION_REJECTED');
  assert.equal(res.body.providerRequestSent, false);
  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.equal(state.ledger.length, 0);
});

test('Happy Wan saved-generation claim records metadata and refuses cross-model mismatches in both directions without calling fal', async t => {
  reset(t);
  state.generations.push(
    { id: 'other-model-gen', user_id: 'owner', type: 'video', status: 'pending', task_id: null, metadata: { videoModel: 'minimax-h3' } },
    { id: 'happy-wan-gen', user_id: 'owner', type: 'video', status: 'pending', task_id: null, metadata: { videoModel: HAPPY_WAN_MODEL } },
  );
  const fetchSpy = mockFetch(t, () => { throw new Error('No provider call expected'); });

  const hwOnOther = await post({
    videoModel: HAPPY_WAN_MODEL, generationId: 'other-model-gen', mode: 'text_to_video', prompt,
    resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true,
  });
  assert.equal(hwOnOther.statusCode, 409);
  assert.equal(hwOnOther.body.code, 'GENERATION_MODEL_MISMATCH');

  const otherOnHw = await post({
    videoModel: 'minimax-h3', generationId: 'happy-wan-gen', mode: 'text_to_video', prompt,
    resolution: '768P', aspectRatio: '16:9', duration: 5,
  });
  assert.equal(otherOnHw.statusCode, 409);
  assert.equal(otherOnHw.body.code, 'GENERATION_MODEL_MISMATCH');

  const omniOnHw = await post({
    videoModel: 'gemini-omni-1.2-flash', generationId: 'happy-wan-gen', mode: 'text_to_video', prompt,
    resolution: '720p', aspectRatio: '16:9', duration: 5,
  });
  assert.equal(omniOnHw.statusCode, 409);
  assert.equal(omniOnHw.body.code, 'GENERATION_MODEL_MISMATCH');

  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.equal(state.ledger.length, 0);

  // Valid claim stores happyWanMode and queue endpoint, and does not create H3 usage rows.
  mockFetch(t, async () => Response.json({ request_id: 'hw-claimed', status_url: `${prefix}/requests/hw-claimed/status` }));
  const claimed = await post({
    videoModel: HAPPY_WAN_MODEL, generationId: 'happy-wan-gen', mode: 'extend', prompt,
    resolution: '1080p', duration: 6, audio: false, enableSafetyChecker: true, videoUrl: vid1,
  });
  assert.equal(claimed.statusCode, 200, JSON.stringify(claimed.body));
  const row = state.generations.find(r => r.id === 'happy-wan-gen');
  assert.equal(row.task_id, 'hw-claimed');
  assert.equal(row.metadata.videoModel, HAPPY_WAN_MODEL);
  assert.equal(row.metadata.happyWanMode, 'extend');
  assert.equal(row.metadata.happyWanTier, 'standard');
  assert.equal(row.metadata.falEndpoint, HAPPY_WAN_ENDPOINTS.extend);
  assert.equal(row.metadata.falQueueEndpoint, parent);
  assert.deepEqual(state.h3Usage, []);
});

test('Happy Wan Prime saved-generation claim records happyWanTier and Prime endpoint, and Prime polling uses alibaba/happy-wan', async t => {
  reset(t);
  state.generations.push({
    id: 'happy-wan-prime-gen', user_id: 'owner', type: 'video', status: 'pending', task_id: null,
    metadata: { videoModel: HAPPY_WAN_MODEL },
  });
  state.billingCosts.set('hw-prime-claimed', 1.4);
  const polled = [];
  mockFetch(t, async (raw, init) => {
    if (init?.method === 'POST') {
      assert.equal(raw, `${prefix}/prime/text-to-video`);
      assert.equal(Object.hasOwn(JSON.parse(init.body), 'tier'), false);
      return Response.json({ request_id: 'hw-prime-claimed', status_url: `${prefix}/requests/hw-prime-claimed/status` });
    }
    polled.push(String(raw));
    // fal serves lifecycle reads from the queue app only; the action path answers 405.
    if (String(raw).startsWith(`${prefix}/prime/text-to-video/requests/`)) return Response.json({ detail: 'Method Not Allowed' }, { status: 405 });
    if (raw === `${prefix}/requests/hw-prime-claimed/status`) return Response.json({ status: 'COMPLETED' });
    assert.equal(raw, `${prefix}/requests/hw-prime-claimed`);
    return Response.json({ video: { url: 'https://results.test/hw-prime.mp4', duration: 5 }, duration: 5 });
  });
  const claimed = await post({
    videoModel: HAPPY_WAN_MODEL, generationId: 'happy-wan-prime-gen', mode: 'text_to_video', tier: 'prime', prompt,
    resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true,
  });
  assert.equal(claimed.statusCode, 200, JSON.stringify(claimed.body));
  assert.deepEqual(claimed.body, { taskId: 'hw-prime-claimed', endpoint: HAPPY_WAN_PRIME_ENDPOINTS.text_to_video, queueEndpoint: parent });
  const row = state.generations.find(r => r.id === 'happy-wan-prime-gen');
  assert.equal(row.metadata.happyWanMode, 'text_to_video');
  assert.equal(row.metadata.happyWanTier, 'prime');
  assert.equal(row.metadata.falEndpoint, HAPPY_WAN_PRIME_ENDPOINTS.text_to_video);
  assert.equal(row.metadata.falQueueEndpoint, parent);

  // Poll via queue app and via the Prime endpoint itself (fallback to parent queue app).
  const completed = await poll(parent, 'owner', 'hw-prime-claimed');
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.body.status, 'SUCCEEDED');
  assert.deepEqual(completed.body.output, ['https://results.test/hw-prime.mp4']);
  assert.equal(completed.body.actualCostUsd, 1.4);
  assert.deepEqual(polled, [
    `${prefix}/requests/hw-prime-claimed/status`,
    `${prefix}/requests/hw-prime-claimed`,
  ]);

  // Polling with a Prime endpoint id is allow-listed too.
  polled.length = 0;
  const viaPrimeEndpoint = await poll(HAPPY_WAN_PRIME_ENDPOINTS.text_to_video, 'owner', 'hw-prime-claimed');
  assert.equal(viaPrimeEndpoint.statusCode, 200);
  assert.equal(viaPrimeEndpoint.body.status, 'SUCCEEDED');
  assert.deepEqual(polled, [
    `${prefix}/prime/text-to-video/requests/hw-prime-claimed/status`,
    `${prefix}/requests/hw-prime-claimed/status`,
    `${prefix}/requests/hw-prime-claimed`,
  ]);
});

test('Happy Wan poll uses alibaba/happy-wan queue app, enforces ownership, returns video URL and duration, and refuses unknown endpoints', async t => {
  reset(t);
  state.billingCosts.set('hw-1', 1.0);
  const polled = [];
  mockFetch(t, async (raw, init) => {
    if (init?.method === 'POST') return Response.json({ request_id: 'hw-1' });
    polled.push(String(raw));
    if (raw === `${prefix}/requests/hw-1/status`) return Response.json({ status: 'COMPLETED' });
    assert.equal(raw, `${prefix}/requests/hw-1`);
    return Response.json({ video: { url: 'https://results.test/hw-1.mp4', duration: 5 }, duration: 5 });
  });
  const submit = await post({
    videoModel: HAPPY_WAN_MODEL, mode: 'text_to_video', prompt,
    resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true,
  });
  assert.equal(submit.statusCode, 200);
  assert.equal(submit.body.queueEndpoint, parent);

  // Foreign user cannot poll the task.
  const foreign = await poll(parent, 'other-user');
  assert.equal(foreign.statusCode, 404);
  assert.equal(polled.length, 0);

  // Unknown endpoint is refused before upstream lookup.
  const unknown = await poll('alibaba/happy-wan/unknown-action');
  assert.equal(unknown.statusCode, 400);
  assert.equal(polled.length, 0);

  // Turning the model off does not block polling an accepted task.
  state.prefs[HAPPY_WAN_MODEL] = 'off';
  const completed = await poll(parent);
  assert.equal(completed.statusCode, 200);
  assert.equal(completed.body.status, 'SUCCEEDED');
  assert.deepEqual(completed.body.output, ['https://results.test/hw-1.mp4']);
  assert.equal(completed.body.duration, 5);
  assert.equal(completed.body.actualCostUsd, 1.0);
  assert.deepEqual(polled, [
    `${prefix}/requests/hw-1/status`,
    `${prefix}/requests/hw-1`,
  ]);
});

test('fal-status accepts all ten Happy Wan endpoints (standard and Prime) and maps video.url via alibaba/happy-wan queue app', async t => {
  reset(t);
  state.tasks.push({ provider: 'fal', task_id: 'hw-status-1', user_id: 'owner' });
  const polled = [];
  mockFetch(t, async raw => {
    polled.push(String(raw));
    if (String(raw).endsWith('/status')) return Response.json({ status: 'COMPLETED' });
    return Response.json({ video: { url: 'https://results.test/hw-status.mp4' }, duration: 5 });
  });
  for (const endpoint of HAPPY_WAN_ALL_ENDPOINTS) {
    const res = await invoke(falStatus, { method: 'GET', headers: { 'x-test-user': 'owner' }, query: { requestId: 'hw-status-1', endpoint } });
    assert.equal(res.statusCode, 200, endpoint);
    assert.equal(res.body.status, 'SUCCEEDED', endpoint);
    assert.deepEqual(res.body.output, ['https://results.test/hw-status.mp4'], endpoint);
  }
  assert.ok(polled.every(u => u.startsWith(`${prefix}/requests/hw-status-1`)), 'every poll hits the alibaba/happy-wan queue app');
});

test('desktop local media preparation uploads Happy Wan frame, source video, and reference media before fal submission', async t => {
  reset(t);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-happy-wan-local-'));
  const store = new LocalWorkspace(directory);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  store.origin = 'http://127.0.0.1:45678';
  await store.upload('refs/source.mp4', Buffer.from('mp4-bytes'));
  await store.upload('refs/ref-img.png', Buffer.from('png-bytes'));
  await store.upload('refs/ref-vid.mp4', Buffer.from('mp4-extra'));
  await store.upload('refs/ref-aud.mp3', Buffer.from('mp3-bytes'));

  let uploaded = 0;
  const uploader = createMediaUploader(store, {
    falUpload: async file => `https://fal.media/uploaded-${++uploaded}-${file.name.split('.').pop()}`,
  });
  let sentBody;
  mockFetch(t, async (raw, init) => {
    assert.equal(raw, `${prefix}/extend-video`);
    sentBody = JSON.parse(init.body);
    return Response.json({ request_id: 'hw-local-1', status_url: `${prefix}/requests/hw-local-1/status` });
  });

  const res = await invoke(handleFalVideo, {
    method: 'POST',
    headers: { 'x-test-user': 'owner' },
    query: {},
    body: {
      videoModel: HAPPY_WAN_MODEL,
      mode: 'extend',
      prompt,
      resolution: '720p',
      duration: 6,
      audio: true,
      enableSafetyChecker: true,
      videoUrl: store.mediaUrl('refs/source.mp4'),
      imageUrls: [store.mediaUrl('refs/ref-img.png')],
      videoUrls: [store.mediaUrl('refs/ref-vid.mp4')],
      audioUrls: [store.mediaUrl('refs/ref-aud.mp3')],
    },
  }, body => uploader('fal', body));

  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(uploaded, 4);
  assert.match(sentBody.video_url, /^https:\/\/fal\.media\/uploaded-\d+-mp4$/);
  assert.match(sentBody.reference_image_urls[0], /^https:\/\/fal\.media\/uploaded-\d+-png$/);
  assert.match(sentBody.reference_video_urls[0], /^https:\/\/fal\.media\/uploaded-\d+-mp4$/);
  assert.match(sentBody.reference_audio_urls[0], /^https:\/\/fal\.media\/uploaded-\d+-mp3$/);

  // image_to_video local start/end frames are also rewritten before buildHappyWanInput.
  await store.upload('refs/start.png', Buffer.from('start-png'));
  await store.upload('refs/end.png', Buffer.from('end-png'));
  let i2vBody;
  mockFetch(t, async (raw, init) => {
    assert.equal(raw, `${prefix}/image-to-video`);
    i2vBody = JSON.parse(init.body);
    return Response.json({ request_id: 'hw-local-2', status_url: `${prefix}/requests/hw-local-2/status` });
  });
  const i2vRes = await invoke(handleFalVideo, {
    method: 'POST',
    headers: { 'x-test-user': 'owner' },
    query: {},
    body: {
      videoModel: HAPPY_WAN_MODEL,
      mode: 'image_to_video',
      prompt,
      resolution: '1080p',
      aspectRatio: 'adaptive',
      duration: null,
      audio: false,
      enableSafetyChecker: false,
      startImageUrl: store.mediaUrl('refs/start.png'),
      endImageUrl: store.mediaUrl('refs/end.png'),
    },
  }, body => uploader('fal', body));
  assert.equal(i2vRes.statusCode, 200, JSON.stringify(i2vRes.body));
  assert.match(i2vBody.start_image_url, /^https:\/\/fal\.media\/uploaded-\d+-png$/);
  assert.match(i2vBody.end_image_url, /^https:\/\/fal\.media\/uploaded-\d+-png$/);

  // Desktop media rewriting also preserves tier: 'prime' and submits to the Prime endpoint without forwarding tier.
  let primeBody;
  mockFetch(t, async (raw, init) => {
    assert.equal(raw, `${prefix}/prime/image-to-video`);
    primeBody = JSON.parse(init.body);
    return Response.json({ request_id: 'hw-local-prime', status_url: `${prefix}/requests/hw-local-prime/status` });
  });
  const primeRes = await invoke(handleFalVideo, {
    method: 'POST',
    headers: { 'x-test-user': 'owner' },
    query: {},
    body: {
      videoModel: HAPPY_WAN_MODEL,
      mode: 'image_to_video',
      tier: 'prime',
      prompt,
      resolution: '1080p',
      aspectRatio: 'adaptive',
      duration: 5,
      audio: true,
      enableSafetyChecker: true,
      startImageUrl: store.mediaUrl('refs/start.png'),
      endImageUrl: store.mediaUrl('refs/end.png'),
    },
  }, body => uploader('fal', body));
  assert.equal(primeRes.statusCode, 200, JSON.stringify(primeRes.body));
  assert.equal(primeRes.body.endpoint, HAPPY_WAN_PRIME_ENDPOINTS.image_to_video);
  assert.equal(Object.hasOwn(primeBody, 'tier'), false);
  assert.match(primeBody.start_image_url, /^https:\/\/fal\.media\/uploaded-\d+-png$/);
  assert.match(primeBody.end_image_url, /^https:\/\/fal\.media\/uploaded-\d+-png$/);
});
