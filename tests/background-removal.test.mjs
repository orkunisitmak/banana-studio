import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const routeStubs = {
  'auth.js': `
    export const applyCors = () => {};
    export const requireUser = async () => ({ id: 'u1' });
    export const createUserScopedClient = () => ({});
  `,
  'providerConfiguration.js': `
    export const providerKey = () => globalThis.__bgRoute.key;
    export const missingProviderMessage = (provider, variable) => provider + ' is not configured. Add ' + variable + ' to the server environment.';
    export const admitProvider = async (_req, res, model, requested) => {
      const state = globalThis.__bgRoute;
      state.admissions.push({ model, requested });
      if (!state.admitted) {
        res.status(403).json({ code: 'PROVIDER_ADMISSION_REJECTED', providerRequestSent: false, error: 'This model is turned off in AI settings.' });
        return null;
      }
      return 'fal';
    };
  `,
  'openaiGuard.js': `
    export const startPaidRequest = async (_req, res, user, kind, provider) => {
      const state = globalThis.__bgRoute;
      state.starts.push({ user: user.id, kind, provider });
      if (!state.guardAllowed) {
        res.status(402).json({ code: 'SPENDING_LIMIT', error: 'Monthly spending limit reached.' });
        return null;
      }
      return { finish: async (outcome, id, status) => state.finished.push({ outcome, id, status }) };
    };
  `,
  'providerTasks.js': `
    export const prepareTaskRegistry = async () => globalThis.__bgRoute.registry;
    export const registerProviderTask = async (_registry, provider, taskId, userId) => {
      const state = globalThis.__bgRoute;
      if (state.registerError) throw new Error(state.registerError);
      state.registered.push({ provider, taskId, userId });
    };
  `,
  'providerMedia.js': `
    export const isReferenceUrl = value => {
      try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
      catch { return false; }
    };
    export const providerImageUrl = async (_db, value) => {
      const state = globalThis.__bgRoute;
      if (state.providerUrlError) throw new Error(state.providerUrlError);
      return state.providerUrl || value;
    };
  `,
};

const bundleRoute = async () => {
  const out = await build({
    entryPoints: ['api/fal-remove-background.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'bg-route-stubs', setup(b) {
      b.onResolve({ filter: /(^|\/)(auth|providerConfiguration|openaiGuard|providerTasks|providerMedia)\.js$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: routeStubs[args.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, args => (args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }));
    } }],
  });
  return (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
};

const handler = await bundleRoute();

const response = () => {
  const res = { statusCode: 200, headers: {}, status(code) { res.statusCode = code; return res; }, json(body) { res.body = body; return res; }, end() { return res; }, setHeader(name, value) { res.headers[name] = value; } };
  return res;
};

function fixture(t, { key = 'fal-key' } = {}) {
  const state = {
    key, admitted: true, guardAllowed: true, providerUrl: null, providerUrlError: '', registerError: '',
    admissions: [], starts: [], finished: [], registered: [], usageLogs: [], calls: [], replies: [],
    registry: {
      from(table) {
        assert.equal(table, 'usage_logs');
        return { upsert: async (row, options) => { state.usageLogs.push({ row, options }); return { error: null }; } };
      },
    },
  };
  globalThis.__bgRoute = state;
  const savedKey = process.env.FAL_KEY;
  if (key === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = key;
  t.after(() => {
    delete globalThis.__bgRoute;
    if (savedKey === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = savedKey;
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    state.calls.push({ url: String(url), init });
    if (!state.replies.length) throw new Error(`Unexpected request: ${url}`);
    return state.replies.shift();
  });
  return state;
}

const invoke = async (body, method = 'POST') => {
  const res = response();
  await handler({ method, headers: {}, body }, res);
  return res;
};

test('background removal rejects a missing fal key clearly before any provider work', async t => {
  const state = fixture(t, { key: '' });
  const res = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'PROVIDER_ADMISSION_REJECTED');
  assert.equal(res.body.providerRequestSent, false);
  assert.match(res.body.error, /FAL_KEY/);
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.admissions, []);
});

test('background removal validates the source URL before admission and provider submission', async t => {
  const state = fixture(t);
  for (const body of [{}, { imageUrl: '' }, { imageUrl: 'http://media.test/source.png' }, { imageUrl: 'data:image/png;base64,AAAA' }, { imageUrl: 'https://user:pass@media.test/source.png' }, { imageUrl: 'https://media.test/' + 'a'.repeat(9000) }]) {
    const res = await invoke(body);
    assert.equal(res.statusCode, 400, JSON.stringify(body).slice(0, 120));
    assert.ok(res.body.error);
  }
  const invalidJson = await invoke('{');
  assert.equal(invalidJson.statusCode, 400);
  assert.ok(state.calls.length === 0);
  assert.deepEqual(state.admissions, []);
  assert.deepEqual(state.starts, []);
});

test('background removal respects provider admission and spending admission without calling fal', async t => {
  const state = fixture(t);
  state.admitted = false;
  const denied = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body.code, 'PROVIDER_ADMISSION_REJECTED');
  assert.deepEqual(state.admissions, [{ model: 'background-removal', requested: 'fal' }]);
  assert.deepEqual(state.starts, []);
  assert.deepEqual(state.calls, []);

  state.admitted = true;
  state.guardAllowed = false;
  const limited = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(limited.statusCode, 402);
  assert.equal(limited.body.code, 'SPENDING_LIMIT');
  assert.deepEqual(state.calls, []);
  assert.deepEqual(state.registered, []);
  assert.deepEqual(state.usageLogs, []);
});

test('background removal submits one BiRefNet PNG task, registers it and logs usage once', async t => {
  const state = fixture(t);
  state.providerUrl = 'data:image/png;base64,AAAA';
  state.replies.push(Response.json({ request_id: 'bg-task-1' }));
  const res = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body, { requestId: 'bg-task-1', endpoint: 'fal-ai/birefnet/v2' });
  assert.equal(state.calls.length, 1);
  const [{ url, init }] = state.calls;
  assert.equal(url, 'https://queue.fal.run/fal-ai/birefnet/v2');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.headers.Authorization, 'Key fal-key');
  assert.equal(init.headers['X-Fal-No-Retry'], '1');
  assert.deepEqual(JSON.parse(init.body), { image_url: 'data:image/png;base64,AAAA', output_format: 'png' });
  assert.deepEqual(state.starts, [{ user: 'u1', kind: 'image', provider: 'fal.ai' }]);
  assert.deepEqual(state.finished, [{ outcome: 'completed', id: 'bg-task-1', status: 200 }]);
  assert.deepEqual(state.registered, [{ provider: 'fal', taskId: 'bg-task-1', userId: 'u1' }]);
  assert.equal(state.usageLogs.length, 1);
  assert.equal(state.usageLogs[0].row.user_id, 'u1');
  assert.equal(state.usageLogs[0].row.action, 'generate');
  assert.equal(state.usageLogs[0].row.model, 'birefnet-v2');
  assert.equal(state.usageLogs[0].row.image_count, 1);
  assert.equal(state.usageLogs[0].row.estimated_cost, null);
  assert.deepEqual(state.usageLogs[0].options, { onConflict: 'id', ignoreDuplicates: true });
  assert.match(state.usageLogs[0].row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('background removal exposes a provider refusal without registering or billing it', async t => {
  const state = fixture(t);
  state.replies.push(Response.json({ detail: [{ msg: 'Image is not supported', input: { image_url: 'echoed' } }] }, { status: 422 }));
  const res = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(res.body, { error: 'Image is not supported' });
  assert.deepEqual(state.finished, [{ outcome: 'failed', id: null, status: 422 }]);
  assert.deepEqual(state.registered, []);
  assert.deepEqual(state.usageLogs, []);
});

test('background removal settles malformed or incomplete provider responses as failed', async t => {
  const state = fixture(t);
  state.replies.push(new Response('not json', { status: 502 }));
  const broken = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(broken.statusCode, 502);
  assert.match(broken.body.error, /non-JSON/);
  assert.deepEqual(state.finished, [{ outcome: 'failed', id: null, status: 502 }]);

  state.finished.length = 0;
  state.replies.push(Response.json({ ok: true }));
  const missing = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(missing.statusCode, 502);
  assert.match(missing.body.error, /request_id/);
  assert.deepEqual(state.finished, [{ outcome: 'failed', id: null, status: 200 }]);
  assert.deepEqual(state.registered, []);
});

test('background removal keeps the accepted task ID when the registry fails and never submits twice', async t => {
  const state = fixture(t);
  state.registerError = 'Could not record the task.';
  state.replies.push(Response.json({ request_id: 'bg-task-2' }));
  const res = await invoke({ imageUrl: 'https://media.test/source.png' });
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.taskId, 'bg-task-2');
  assert.match(res.body.error, /Could not record the task/);
  assert.equal(state.calls.length, 1);
  assert.deepEqual(state.finished, [{ outcome: 'completed', id: 'bg-task-2', status: 200 }]);
  assert.deepEqual(state.usageLogs, []);
});

const statusStubs = {
  'auth.js': 'export const applyCors=()=>{}; export const requireUser=async()=>({id:"u1"}); export const createUserScopedClient=()=>({});',
  'providerTasks.js': 'export const requireProviderTask=async()=>true;',
};
const statusOut = await build({
  entryPoints: ['api/fal-status.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'bg-status-stubs', setup(b) {
    b.onResolve({ filter: /_lib\/(auth|providerTasks)\.js$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: statusStubs[args.path], loader: 'js' }));
    b.onResolve({ filter: /^[^./]/ }, args => (args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }));
  } }],
});
const statusHandler = (await import('data:text/javascript;base64,' + Buffer.from(statusOut.outputFiles[0].text).toString('base64'))).default;

test('fal-status returns the transparent cutout image URL for BiRefNet results', async t => {
  const oldKey = process.env.FAL_KEY;
  process.env.FAL_KEY = 'synthetic';
  const calls = [];
  t.after(() => { if (oldKey === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = oldKey; });
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url));
    return String(url).endsWith('/status')
      ? Response.json({ status: 'COMPLETED' })
      : Response.json({ image: { url: 'https://fal.media/cutout.png', content_type: 'image/png' } });
  });
  const res = response();
  await statusHandler({ method: 'GET', headers: {}, query: { requestId: 'bg-task-1', endpoint: 'fal-ai/birefnet/v2' } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { status: 'SUCCEEDED', output: ['https://fal.media/cutout.png'], progress: 1 });
  assert.deepEqual(calls, [
    'https://queue.fal.run/fal-ai/birefnet/requests/bg-task-1/status',
    'https://queue.fal.run/fal-ai/birefnet/requests/bg-task-1',
  ]);
});

const serviceStubs = {
  '/authService': 'export const supabase={auth:{getSession:async()=>({data:{session:{access_token:"session-token"}}})}};',
  '/storageService': `
    export const uploadBase64ToPublicUrl = async (data, mimeType, prefix) => {
      globalThis.__bgClient.uploads.push({ kind: 'base64', data, mimeType, prefix });
      return globalThis.__bgClient.uploadUrl;
    };
    export const uploadBlobToPublicUrl = async (blob, mimeType, prefix, fallback) => {
      globalThis.__bgClient.uploads.push({ kind: 'blob', size: blob.size, mimeType, prefix, fallback });
      return globalThis.__bgClient.uploadUrl;
    };
  `,
  '/falImageService': `
    export const pollImageTask = async (requestId, endpoint, onProgress) => {
      globalThis.__bgClient.polls.push({ requestId, endpoint });
      onProgress?.(0.5);
      return globalThis.__bgClient.outputs;
    };
    export const fetchImageAsDataUrl = async url => {
      globalThis.__bgClient.downloads.push(url);
      return 'data:image/png;base64,iVBORw0KGgo=';
    };
  `,
};
const serviceOut = await build({
  entryPoints: ['src/services/backgroundRemovalService.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'bg-client-stubs', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|falImageService)$/ }, args => ({ path: '/' + args.path.split('/').pop(), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: serviceStubs[args.path], loader: 'js' }));
  } }],
});
const { removeBackground, resolveBackgroundRemovalSource } = await import('data:text/javascript;base64,' + Buffer.from(serviceOut.outputFiles[0].text).toString('base64'));

function clientFixture(t, replies) {
  const state = { uploadUrl: 'https://storage.test/source.png', uploads: [], polls: [], downloads: [], outputs: ['https://fal.media/cutout.png'], requests: [], progress: [] };
  globalThis.__bgClient = state;
  t.after(() => { delete globalThis.__bgClient; });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    state.requests.push({ url: String(url), init });
    if (!replies.length) throw new Error(`Unexpected request: ${url}`);
    const next = replies.shift();
    return typeof next === 'function' ? next() : next;
  });
  return state;
}

test('removeBackground uploads a data URL, submits once for concurrent clicks and returns a PNG data URL', async t => {
  const state = clientFixture(t, [Response.json({ requestId: 'bg-1', endpoint: 'fal-ai/birefnet/v2' })]);
  const source = { data: 'data:image/png;base64,AAAA', mimeType: 'image/png' };
  const first = removeBackground(source, progress => state.progress.push(progress));
  const second = removeBackground(source);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(b, a);
  assert.equal(state.uploads.length, 1);
  assert.deepEqual(state.uploads[0], { kind: 'base64', data: source.data, mimeType: 'image/png', prefix: 'cutout' });
  assert.equal(state.requests.length, 1);
  assert.equal(state.requests[0].url, '/api/fal-remove-background');
  assert.equal(state.requests[0].init.method, 'POST');
  assert.equal(state.requests[0].init.headers.Authorization, 'Bearer session-token');
  assert.deepEqual(JSON.parse(state.requests[0].init.body), { imageUrl: 'https://storage.test/source.png' });
  assert.deepEqual(state.polls, [{ requestId: 'bg-1', endpoint: 'fal-ai/birefnet/v2' }]);
  assert.deepEqual(state.downloads, ['https://fal.media/cutout.png']);
  assert.ok(state.progress.includes(0.5));
});

test('removeBackground surfaces a server refusal and allows a later retry', async t => {
  const state = clientFixture(t, [
    Response.json({ error: 'fal.ai is not configured.' }, { status: 503 }),
    Response.json({ requestId: 'bg-2', endpoint: 'fal-ai/birefnet/v2' }),
  ]);
  await assert.rejects(removeBackground({ data: 'https://media.test/a.png', mimeType: 'image/png' }), /fal\.ai is not configured/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.polls.length, 0);
  const retried = await removeBackground({ data: 'https://media.test/a.png', mimeType: 'image/png' });
  assert.equal(retried, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(state.requests.length, 2);
  assert.equal(state.polls.length, 1);
});

test('removeBackground rejects unsupported or empty sources without calling the server', async t => {
  const state = clientFixture(t, []);
  await assert.rejects(removeBackground({ data: '' }), /no pixel data/);
  await assert.rejects(removeBackground({ data: 'file:///tmp/a.png' }), /cannot be used/);
  await assert.rejects(resolveBackgroundRemovalSource({ data: '   ' }), /no pixel data/);
  assert.equal(state.requests.length, 0);
});
