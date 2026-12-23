import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Exercise the real preference resolver, task registry, terminal persistence and billing parser.
const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  'auth.js': `
    export const applyCors = () => {};
    export const requireUser = async req => ({ id: req.user });
    export const createServiceRoleClient = () => globalThis.__museRoute.client();
    export const createUserScopedClient = req => globalThis.__museRoute.client(req.user);
  `,
  'openaiGuard.js': `
    export const startPaidRequest = async (_req, res, user, kind, provider) => {
      const state = globalThis.__museRoute;
      state.starts.push({ user: user.id, kind, provider });
      if (state.limited) { res.status(429).json({ error: 'Limit reached' }); return null; }
      return { finish: async outcome => { state.outcomes.push(outcome); } };
    };
  `,
  'h3Usage.js': 'export const recordH3Usage = async (_registry, entry) => { globalThis.__museRoute.h3Usage.push(entry); };',
};
const bundle = await build({
  stdin: { resolveDir: root, contents: `
    export { default as falVideo, handleFalVideo } from './api/fal-h3-video.ts';
    export { default as falStatus } from './api/fal-status.ts';
  ` },
  absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'offline-muse-routes', setup(b) {
    b.onResolve({ filter: /(^|\/)(auth|openaiGuard|h3Usage)\.js$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path] }));
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true });
  } }],
});
const { falVideo, handleFalVideo, falStatus } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const model = 'muse-video-2', parent = 'meta/muse-video-2', taskId = 'muse-1', generationId = 'card-1';
const queue = 'https://queue.fal.run';
const taskUrl = endpoint => `${queue}/${endpoint}/requests/${taskId}`;
const image1 = 'https://media.test/first.png', image2 = 'https://media.test/second.png';
const video1 = 'https://media.test/first.mp4', video2 = 'https://media.test/second.mp4';
const audio1 = 'https://media.test/voice.wav', audio2 = 'https://media.test/music.mp3';
const output = 'https://media.test/result.mp4';
const billing = cost => ({ billing_events: [{ request_id: taskId, cost_total: cost }], has_more: false, next_cursor: null });
const completed = { status: 'COMPLETED' }, result = { video: { url: output, content_type: 'video/mp4' } };

function fixture(t) {
  const replies = [];
  const state = {
    generation: { id: generationId, user_id: 'owner', status: 'pending', type: 'video', task_id: '', metadata: { videoModel: model } },
    tasks: [], usage: [], calls: [], starts: [], outcomes: [], h3Usage: [], preferences: { [model]: 'fal' },
    respond(...items) { replies.push(...items.map(item => item instanceof Response ? item : Response.json(item))); },
    client: user => ({
      rpc: name => ({ abortSignal: async () => name === 'get_provider_preferences' ? { data: state.preferences } : { error: name } }),
      from(table) {
        const rows = { provider_tasks: state.tasks, usage_logs: state.usage, generations: [state.generation] }[table] ?? [];
        const filters = [];
        let patch;
        const execute = () => {
          const row = rows.find(r => (!user || r.user_id === user) && filters.every(matches => matches(r)));
          if (state.failSave && patch?.task_id) return { error: 'Write failed' };
          if (row && patch) Object.assign(row, patch);
          return { data: row ? { ...row } : null };
        };
        return {
          select() { return this; }, limit: async () => ({ error: null }),
          async insert(row) { rows.push(row); return { error: null }; },
          async upsert(row) { if (!rows.some(saved => saved.id === row.id)) rows.push(row); return { error: null }; },
          update(values) { patch = values; return this; },
          eq(key, value) { filters.push(r => (key === 'metadata' ? JSON.stringify(r[key]) : r[key]) === value); return this; },
          is(key, value) { return this.eq(key, value); },
          maybeSingle: execute,
          then(resolve) { resolve(execute()); },
        };
      },
    }),
  };
  globalThis.__museRoute = state;
  const env = { FAL_KEY: 'offline-inference', FAL_ADMIN_KEY: 'offline-billing', FAL_ENABLED: 'true' };
  for (const [key, value] of Object.entries(env)) {
    const saved = process.env[key];
    process.env[key] = value;
    t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
  }
  t.after(() => { delete globalThis.__museRoute; });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    state.calls.push({ url, init });
    if (!replies.length) throw new Error(`Unexpected request: ${url}`);
    return replies.shift();
  });
  return state;
}

async function invoke(handler, req, prepareMedia) {
  const res = {
    headers: {}, setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; },
  };
  await handler({ user: 'owner', headers: { 'x-usage-recorded-by': 'server' }, query: {}, ...req }, res, prepareMedia);
  return res;
}
const post = (fields = {}, user = 'owner', prepareMedia) => invoke(prepareMedia ? handleFalVideo : falVideo, {
  method: 'POST', user, body: { videoModel: model, generationId, mode: 'text_to_video', prompt: 'A sailboat at dawn.', ...fields },
}, prepareMedia);
const poll = (endpoint, user = 'owner', handler = falVideo) => invoke(handler, { method: 'GET', user, query: { endpoint, requestId: taskId } });

const modes = [
  {
    mode: 'text_to_video', action: 'text-to-video', prompt: 'She whispers: "Günaydın, İstanbul."',
    fields: {}, wire: { duration: 5, aspect_ratio: '16:9' }, cost: 0.4,
  },
  {
    mode: 'image_to_video', action: 'image-to-video', prompt: 'The subject turns toward the camera.',
    fields: { duration: 4, imageUrls: [image1], aspectRatio: 'adaptive' },
    wire: { duration: 4, image_url: image1 }, cost: 0.32,
  },
  {
    mode: 'reference_to_video', action: 'reference-to-video', prompt: 'Place @Image2 in @Image1. Play @Audio2 behind @Audio1.',
    fields: { duration: 30, resolution: '720p', aspectRatio: '21:9', imageUrls: [image1, image2], audioUrls: [audio1, audio2] },
    wire: { duration: 30, aspect_ratio: '21:9', reference_image_urls: [image1, image2], reference_audio_urls: [audio1, audio2] }, cost: 2.4,
  },
  {
    mode: 'video_to_video', action: 'video-to-video', prompt: 'Restyle @Video2 after @Video1 using @Image1, with @Audio1.',
    fields: { duration: 8, aspectRatio: null, videoUrls: [video2, video1], videoDurations: [4.5, 25.5], imageUrls: [image1], audioUrls: [audio1] },
    wire: { duration: 8, video_urls: [video2, video1], reference_image_urls: [image1], reference_audio_urls: [audio1] }, cost: 3.04,
  },
  {
    mode: 'continue_video', action: 'continue-video', prompt: 'Hard cut to @Image1. The speaker says "İşte!" in the voice of @Audio1.',
    fields: { duration: 10, aspectRatio: '9:16', videoUrls: [video1], videoDurations: [61], imageUrls: [image1], audioUrls: [audio1] },
    wire: { duration: 10, aspect_ratio: '9:16', video_url: video1, reference_image_urls: [image1], reference_audio_urls: [audio1] }, cost: 3.2,
  },
];

for (const { mode, action, prompt, fields, wire, cost } of modes) {
  const endpoint = `${parent}/${action}`;
  test(`Muse ${mode}: submits the exact wire input once, resumes even when disabled and retrieves the billed result`, async t => {
    const state = fixture(t);
    state.respond({ request_id: taskId, status_url: `${taskUrl(parent)}/status` });
    const submitted = await post({ mode, prompt, ...fields });
    assert.equal(submitted.code, 200, JSON.stringify(submitted.body));
    assert.deepEqual(submitted.body, { taskId, endpoint, queueEndpoint: parent, usageRecorded: true });
    assert.deepEqual(state.usage.map(({ user_id, action, model: name, estimated_cost }) => [user_id, action, name, estimated_cost]),
      [['owner', 'video_generate', `${model}-${mode.replaceAll('_', '-')}`, cost]]);
    const [{ url, init }] = state.calls;
    assert.equal(url, `${queue}/${endpoint}`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Key offline-inference');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(JSON.parse(init.body), { prompt, resolution: '720p', ...wire });
    assert.deepEqual(state.tasks, [{ provider: 'fal', user_id: 'owner', task_id: taskId }]);
    const { metadata } = state.generation;
    assert.equal(state.generation.task_id, taskId);
    assert.equal(metadata.museVideo2Mode, mode);
    assert.equal(metadata.videoModel, model);
    assert.equal(metadata.generationProvider, 'fal');
    assert.equal(metadata.providerModel, endpoint);
    assert.equal(metadata.falEndpoint, endpoint);
    assert.equal(metadata.falQueueEndpoint, parent);
    assert.equal(metadata.h3MaxMode, undefined);
    assert.deepEqual(state.h3Usage, []);

    state.preferences[model] = 'off';
    const recovered = await post({ mode, prompt, ...fields });
    assert.equal(recovered.code, 200);
    assert.deepEqual(recovered.body, submitted.body);
    assert.deepEqual(state.starts, [{ user: 'owner', kind: 'image', provider: 'fal.ai' }]);
    assert.deepEqual(state.outcomes, ['completed']);
    assert.equal(state.calls.length, 1);

    state.respond({ status: 'IN_PROGRESS' }, completed, result, billing(cost));
    const running = await poll(parent);
    assert.equal(running.body.status, 'RUNNING');
    assert.match(running.headers['Cache-Control'], /no-store/);
    const finished = await poll(endpoint);
    assert.equal(finished.code, 200);
    assert.equal(finished.body.status, 'SUCCEEDED');
    assert.deepEqual(finished.body.output, [output]);
    assert.equal(finished.body.actualCostUsd, cost);
    assert.deepEqual(state.calls.slice(1, 4).map(c => c.url), [`${taskUrl(parent)}/status`, `${taskUrl(endpoint)}/status`, taskUrl(endpoint)]);
    assert.equal(state.calls.length, 5);
    const charge = state.calls.at(-1), chargeUrl = new URL(charge.url);
    assert.equal(chargeUrl.origin + chargeUrl.pathname, 'https://api.fal.ai/v1/models/billing-events');
    assert.equal(chargeUrl.searchParams.get('request_id'), taskId);
    assert.equal(charge.init.headers.Authorization, 'Key offline-billing');
  });

  test(`Muse ${mode}: a failed completion is persisted as a fal error, without a result fetch or H3 charge`, async t => {
    const state = fixture(t);
    state.respond({ request_id: taskId, status_url: `${taskUrl(endpoint)}/status` },
      { status: 'COMPLETED', error: 'Video rejected', error_type: 'validation_error' }, billing(0));
    const submitted = await post({ mode, prompt, ...fields });
    assert.equal(submitted.body.queueEndpoint, endpoint);
    const failed = await poll(submitted.body.queueEndpoint);
    assert.deepEqual(failed.body, { status: 'FAILED', progress: 0, error: 'Video rejected', actualCostUsd: 0 });
    assert.equal(state.calls.length, 3);
    assert.equal(state.generation.status, 'failed');
    assert.equal(state.generation.metadata.falTerminalState, 'ERROR');
    assert.equal(state.generation.metadata.h3TerminalState, undefined);
    assert.equal(state.generation.metadata.museVideo2Mode, mode);
    assert.deepEqual(state.generation.metadata.generationCost, { usd: 0, source: 'provider_actual' });
    assert.deepEqual(state.h3Usage, []);
  });
}

test('Muse rejects bad actions, media, references, prompts, format and timing before taking a paid slot', async t => {
  const state = fixture(t);
  for (const invalid of [
    { mode: 'extend' }, { mode: 'edit' }, { mode: '__proto__' }, { videoModel: 'meta/muse-video-2' },
    { generationId: '../card' }, { prompt: '  ' }, { prompt: 'a'.repeat(10001) },
    { duration: 3 }, { duration: 30.1 }, { duration: 5.5 }, { resolution: '1080p' }, { aspectRatio: '5:4' },
    { imageUrls: [image1] }, { audioUrls: [audio1] }, { videoUrls: [video1], videoDurations: [5] },
    { mode: 'image_to_video' }, { mode: 'image_to_video', imageUrls: [image1, image2] },
    { mode: 'image_to_video', imageUrls: ['file:///input.png'] },
    { mode: 'image_to_video', imageUrls: [image1], prompt: 'a'.repeat(9965) },
    { mode: 'image_to_video', imageUrls: [image1], audioUrls: [audio1] },
    { mode: 'reference_to_video', imageUrls: Array(21).fill(image1) },
    { mode: 'reference_to_video', audioUrls: Array(6).fill(audio1) },
    { mode: 'reference_to_video', imageUrls: [image1], prompt: 'Follow @Image2.' },
    { mode: 'reference_to_video', videoUrls: [video1], videoDurations: [4] },
    { mode: 'video_to_video' }, { mode: 'video_to_video', videoUrls: [video1] },
    { mode: 'video_to_video', videoUrls: [video1, video2], videoDurations: [5] },
    { mode: 'video_to_video', videoUrls: [video1, video2], videoDurations: [4, 3.9] },
    { mode: 'video_to_video', videoUrls: [video1, video2], videoDurations: [10, 20.1] },
    { mode: 'video_to_video', videoUrls: Array(6).fill(video1), videoDurations: Array(6).fill(4) },
    { mode: 'continue_video' }, { mode: 'continue_video', videoUrls: [video1], videoDurations: [3.9] },
    { mode: 'continue_video', videoUrls: [video1, video2], videoDurations: [4, 4] },
    { mode: 'continue_video', videoUrls: [video1], videoDurations: [5], prompt: 'Continue from @Video2.' },
  ]) {
    const res = await post(invalid);
    assert.equal(res.code, 400, JSON.stringify(invalid).slice(0, 160));
    assert.ok(res.body.error);
  }
  assert.deepEqual(state.starts, []);
  assert.deepEqual(state.calls, []);
  assert.equal(state.generation.status, 'pending');
});

test('Continue Video rewrites the editor source alias to prose, never a numbered fal video reference', async t => {
  const state = fixture(t);
  state.respond({ request_id: taskId, status_url: `${taskUrl(parent)}/status` });
  const res = await post({ mode: 'continue_video', videoUrls: [video1], videoDurations: [5], prompt: 'After @Video1, the bell rings.' });
  assert.equal(res.code, 200);
  assert.equal(JSON.parse(state.calls[0].init.body).prompt, 'After the previous video, the bell rings.');
});

test('Muse enforces owner, model, provider preferences and spending limits before claiming a generation', async t => {
  const state = fixture(t);
  const prepare = t.mock.fn(async body => body);
  assert.equal((await post({}, 'other')).code, 404);
  assert.equal((await post({ videoModel: 'minimax-h3' })).body.code, 'GENERATION_MODEL_MISMATCH');
  state.generation.metadata.videoModel = 'happy-wan';
  assert.equal((await post()).body.code, 'GENERATION_MODEL_MISMATCH');
  state.generation.metadata.videoModel = model;
  state.preferences[model] = 'off';
  const disabled = await post({}, 'owner', prepare);
  assert.equal(disabled.code, 403);
  assert.equal(disabled.body.providerRequestSent, false);
  state.preferences[model] = 'auto';
  process.env.FAL_ENABLED = 'false';
  assert.equal((await post({}, 'owner', prepare)).code, 503);
  assert.equal(prepare.mock.callCount(), 0);
  assert.deepEqual(state.starts, []);
  process.env.FAL_ENABLED = 'true';
  state.limited = true;
  assert.equal((await post()).code, 429);
  assert.deepEqual(state.calls, []);
  assert.equal(state.generation.status, 'pending');
});

test('Muse never trusts a copied task ID or an unlisted queue action, including on the shared status route', async t => {
  const state = fixture(t);
  state.generation.task_id = taskId;
  state.tasks.push({ provider: 'fal', task_id: taskId, user_id: 'other' });
  assert.equal((await post()).code, 404);
  for (const handler of [falVideo, falStatus]) {
    assert.equal((await poll(parent, 'owner', handler)).code, 404);
    assert.equal((await poll(`${parent}/unknown-action`, 'other', handler)).code, 400);
  }
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.starts, []);
  for (const endpoint of [parent, ...modes.map(({ action }) => `${parent}/${action}`)]) {
    state.respond(completed, result);
    const done = await poll(endpoint, 'other', falStatus);
    assert.equal(done.code, 200, endpoint);
    assert.deepEqual(done.body.output, [output]);
    assert.deepEqual(state.calls.slice(-2).map(c => c.url), [`${taskUrl(parent)}/status`, taskUrl(parent)]);
  }
});

test('Muse preserves a registered acceptance after a gallery save failure and retries only lookup on the parent', async t => {
  const state = fixture(t), endpoint = `${parent}/text-to-video`;
  state.failSave = true;
  state.respond({ request_id: taskId, status_url: `${taskUrl('minimax/h3-max')}/status`, response_url: `${taskUrl(endpoint)}/response` });
  const accepted = await post();
  assert.equal(accepted.code, 503);
  assert.equal(accepted.body.taskId, taskId);
  assert.equal(accepted.body.queueEndpoint, endpoint);
  assert.equal((await post()).body.code, 'GENERATION_SUBMITTING');
  state.respond(Response.json({ detail: 'Route miss' }, { status: 404 }), completed, result, billing(0.4));
  const done = await poll(accepted.body.queueEndpoint);
  assert.equal(done.body.status, 'SUCCEEDED');
  assert.deepEqual(state.calls.slice(1, 4).map(c => c.url), [`${taskUrl(endpoint)}/status`, `${taskUrl(parent)}/status`, taskUrl(parent)]);
  assert.equal(state.calls.filter(c => c.init.method === 'POST').length, 1);
  assert.deepEqual(state.h3Usage, []);
});

test('Muse does not turn a temporary result lookup failure into a terminal card or a second billable submission', async t => {
  const state = fixture(t);
  state.respond({ request_id: taskId, status_url: `https://untrusted.test/${parent}/requests/${taskId}/status` },
    completed, Response.json({ detail: 'Slow down' }, { status: 429 }), completed, result, billing(0.4));
  const submitted = await post();
  assert.equal(submitted.body.queueEndpoint, parent);
  const limited = await poll(parent);
  assert.equal(limited.code, 429);
  assert.equal(limited.body.retryable, true);
  assert.equal(state.generation.status, 'processing');
  assert.equal((await poll(parent)).body.status, 'SUCCEEDED');
  assert.equal(state.calls.filter(c => c.init.method === 'POST').length, 1);
});

test('Muse retains a rejected submission claim and reports only the provider error, not the echoed input', async t => {
  const state = fixture(t);
  state.respond(Response.json({ detail: [{ msg: 'Invalid media', input: { prompt: 'echoed' } }] }, { status: 422 }));
  const rejected = await post();
  assert.equal(rejected.code, 422);
  assert.deepEqual(rejected.body, { error: 'Invalid media' });
  assert.equal(state.generation.status, 'failed');
  assert.equal((await post()).body.code, 'GENERATION_SUBMITTING');
  assert.equal(state.calls.length, 1);
  assert.deepEqual(state.outcomes, ['failed']);
});
