import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { build } from 'esbuild';
import { LocalWorkspace } from '../desktop/server/store.mjs';

// Real submit routes, claim, registry and usage helpers over the desktop store, which implements
// the same filters as the hosted database. Only auth, admission and the providers are faked.
const stubs = {
  'auth.js': `export const applyCors=()=>{};export const requireUser=async()=>({id:globalThis.__video.user});
    export const createServiceRoleClient=()=>globalThis.__video.db;export const createUserScopedClient=createServiceRoleClient;`,
  '/providerConfiguration.js': 'export const admitProvider=async(_req,_res,_model,provider)=>provider||"fal";export const providerKey=()=>"synthetic";',
  '/openaiGuard.js': 'export const startPaidRequest=async()=>({finish:async outcome=>{globalThis.__video.audit.push(outcome);}});',
};
const compiled = await build({
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts', contents: `
    export { default as fal } from './api/fal-h3-video.ts'; export { default as evolink } from './api/evolink-generate.ts'; export { default as seedance } from './api/seedance-video.ts';
    export { refreshPendingVideoSubmission } from './src/lib/gallery/videoSubmissionLease.ts';` },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /.*/ }, args => { const key = Object.keys(stubs).find(stub => args.path.endsWith(stub)); return key ? { path: key, namespace: 'stub' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true });
  } }],
});
const routes = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-video-')), store = new LocalWorkspace(directory);
  const names = ['FAL_KEY', 'EVOLINK_API_KEY', 'OPENROUTER_API_KEY', 'FAL_ADMIN_KEY'], env = names.map(name => process.env[name]);
  process.env.FAL_KEY = process.env.EVOLINK_API_KEY = process.env.OPENROUTER_API_KEY = 'synthetic'; delete process.env.FAL_ADMIN_KEY;
  const state = globalThis.__video = { user: store.user.id, db: store.client(true), audit: [] };
  const sent = [];
  let reply = () => Response.json({ request_id: 'task_1', id: 'task_1', usage: { credits_reserved: 68 } });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init?.method === 'POST') sent.push(String(url));
    return reply(String(url), init);
  });
  t.after(() => {
    store.close(); fs.rmSync(directory, { recursive: true, force: true }); delete globalThis.__video;
    names.forEach((name, i) => { if (env[i] === undefined) delete process.env[name]; else process.env[name] = env[i]; });
  });
  return { store, state, sent, respond: next => { reply = next; },
    save: (metadata = {}) => store.put('generations', 'v1', { id: 'v1', user_id: store.user.id, type: 'video', status: 'pending', task_id: '', metadata: { submissionHeartbeatAt: 1000, ...metadata } }),
    row: () => store.get('generations', 'v1') };
}
async function call(handler, req) {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; } };
  await handler({ headers: { 'x-usage-recorded-by': 'server' }, query: {}, ...req }, res);
  return res;
}
const text = { prompt: 'A fox walks', duration: 5 };
const muse = { videoModel: 'muse-video-2', mode: 'text_to_video', ...text, generationId: 'v1' };
const evolink = { videoModel: 'seedance-2.5', mode: 'text_only', ...text, quality: '720p', aspectRatio: '16:9', generateAudio: true, generationId: 'v1' };

for (const [name, body] of [['fal', muse], ['evolink', evolink]]) {
  test(`${name}: a heartbeat between the read and the claim does not stop the submission`, async t => {
    const { state, sent, save, row } = workspace(t);
    save({ originalPrompt: 'A long story. '.repeat(1000) });
    const { db } = state;
    let beats = 0;
    state.db = { ...db, from: table => { const query = db.from(table); const { update } = query;
      query.update = values => { if (values.status === 'processing' && !beats++) query.then = (ok, fail) => routes.refreshPendingVideoSubmission(db, state.user, 'v1', 16_000).then(() => query.send(query.plan)).then(ok, fail); return update.call(query, values); };
      return query; } };
    const res = await call(routes[name], { method: 'POST', body });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(sent.length, 1);
    assert.equal(row().task_id, 'task_1');
    assert.equal(row().metadata.submissionHeartbeatAt, 16_000, 'the retry keeps the newer lease');
    assert.deepEqual(state.audit, ['completed']);
  });

  test(`${name}: two tabs submitting one saved video reach the provider once`, async t => {
    const { state, sent, save } = workspace(t);
    save();
    const replies = await Promise.all([1, 2].map(() => call(routes[name], { method: 'POST', body })));
    assert.deepEqual(replies.map(res => res.code).sort(), [200, 409]);
    assert.equal(sent.length, 1);
    assert.deepEqual(state.audit.sort(), ['completed', 'rejected']);
  });
}

test('saving a video never puts its prompts in a request URL', async t => {
  const { state, save, row, respond } = workspace(t);
  const long = 'İstanbul’da "güneş" doğuyor '.repeat(750).slice(0, 20_000), urls = [];
  // The hosted client sends its filters in the URL; map each request back onto the store.
  const { db } = state;
  state.db = createClient('https://project.example.invalid', 'synthetic', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) => {
    const url = new URL(String(input)), table = url.pathname.split('/').at(-1);
    urls.push(String(input).length);
    if (init.method === 'POST') { await db.from(table).upsert(JSON.parse(init.body)); return new Response(null, { status: 201 }); }
    if (init.method === 'PATCH' && table === 'generations') Object.assign(state.saved, JSON.parse(init.body));
    return Response.json(table === 'generations' ? [state.saved] : table === 'provider_tasks' ? [{ task_id: 'task_1', user_id: state.user }] : []);
  } } });
  for (const [body, fail] of [[muse, false], [{ ...text, mode: 'text_to_video', generationId: 'v1' }, false], [muse, true]]) {
    save({ originalPrompt: long, referenceVideos: [{ previousPrompt: long }] });
    state.saved = row();
    respond(() => fail ? Response.json({ detail: 'Rejected' }, { status: 422 }) : Response.json({ request_id: 'task_1' }));
    const res = await call(routes.fal, { method: 'POST', body });
    assert.equal(res.code, fail ? 422 : 200, JSON.stringify(res.body));
    assert.equal(state.saved.status, fail ? 'failed' : 'processing');
    assert.equal(state.saved.metadata.originalPrompt, long);
    if (!fail) {
      respond(url => Response.json(url.endsWith('/status') ? { status: 'COMPLETED', error: 'Video rejected' } : { billing_events: [], has_more: false, next_cursor: null }));
      await call(routes.fal, { method: 'GET', query: { requestId: 'task_1', endpoint: res.body.queueEndpoint } });
      assert.equal(state.saved.status, 'failed');
      assert.equal(state.saved.metadata.error, 'Video rejected');
    }
  }
  assert.ok(Math.max(...urls) < 2000, `longest URL: ${Math.max(...urls)}`);
});

test('every accepted video is logged once by the server, under the name and estimate the browser used', async t => {
  const omni = { videoModel: 'gemini-omni-1.2-flash', resolution: '720p', aspectRatio: '16:9', ...text, generationId: 'v1' };
  const wan = { videoModel: 'happy-wan', resolution: '720p', ...text, generationId: 'v1' };
  const clip = 'https://media.example/clip.mp4';
  for (const [route, body, model, cost, metadata] of [
    ['fal', { ...omni, mode: 'text_to_video' }, 'gemini-omni-1.2-flash-text-to-video', 0.4095],
    ['fal', { ...omni, mode: 'edit', aspectRatio: undefined, duration: undefined, videoUrls: [clip] }, 'gemini-omni-1.2-flash-edit', 0.819, { referenceVideos: [{ duration: 10 }] }],
    ['fal', { ...wan, mode: 'text_to_video', aspectRatio: '16:9', tier: 'prime', duration: null }, 'happy-wan-prime-text-to-video', null],
    ['fal', { ...wan, mode: 'extend', videoUrl: clip }, 'happy-wan-extend', null],
    ['fal', muse, 'muse-video-2-text-to-video', 0.4],
    ['evolink', evolink, 'seedance-2.5-text-only', 1],
    ['evolink', { videoModel: 'magi-2', mode: 'text_only', ...text, generationId: 'v1' }, 'magi-2-text-to-video', 1],
    ['evolink', { videoModel: 'minimax-h3', mode: 'text_only', ...text, quality: '768p', aspectRatio: '16:9', generationId: 'v1' }, 'minimax-h3-max-text-to-video', 1],
    ['seedance', { ...evolink, provider: 'openrouter' }, 'seedance-2.5-text-only', null],
    ['seedance', { ...evolink, provider: 'evolink' }, 'seedance-2.5-text-only', 1],
  ]) await t.test(`${route} ${model}`, async t => {
    const { store, state, sent, save, row } = workspace(t);
    save(metadata);
    const res = await call(routes[route], { method: 'POST', body });
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(res.body.usageRecorded, true);
    // The same delivery again: no second charge, no second usage row.
    const again = await call(routes[route], { method: 'POST', body });
    assert.equal(sent.length, 1);
    if (again.code === 200) assert.deepEqual([again.body.taskId, again.body.usageRecorded], [res.body.taskId, true]);
    else assert.equal(again.body.code, 'GENERATION_SUBMITTING');
    const [log, ...others] = store.all('usage_logs');
    assert.deepEqual(others, []);
    assert.deepEqual([log.user_id, log.action, log.model, log.image_count, log.prompt], [state.user, 'video_generate', model, 1, 'A fox walks']);
    assert.equal(log.estimated_cost === null ? null : Number(log.estimated_cost.toFixed(4)), cost);
    assert.deepEqual(store.all('usage_cost_checks').map(check => [check.usage_log_id, check.request_id, check.generation_id]), route === 'fal' ? [[log.id, 'task_1', 'v1']] : []);
    assert.equal(row().task_id, res.body.taskId);
  });
});

test('a tab opened before the server recorded these videos keeps logging them itself until its grace period ends', async t => {
  const omni = { videoModel: 'gemini-omni-1.2-flash', mode: 'text_to_video', resolution: '720p', aspectRatio: '16:9', ...text, generationId: 'v1' };
  const h3 = { ...text, mode: 'text_to_video', generationId: 'v1' };
  for (const [route, body, alwaysRecorded] of [['fal', omni], ['fal', muse], ['evolink', evolink], ['seedance', { ...evolink, provider: 'evolink' }], ['seedance', { ...evolink, provider: 'openrouter' }],
    ['fal', h3, true], ['seedance', { ...evolink, provider: 'fal' }, true]]) for (const [date, recorded] of [['2027-01-06T23:59:59.999Z', !!alwaysRecorded], ['2027-01-07T00:00:00Z', true]]) {
    await t.test(`${route} ${body.provider ?? body.videoModel ?? 'H3'} ${date}`, async t => {
      const { store, save, row } = workspace(t);
      save();
      t.mock.method(Date, 'now', () => Date.parse(date));
      const { code, body: receipt } = await call(routes[route], { method: 'POST', body, headers: {} });
      assert.equal(code, 200, JSON.stringify(receipt));
      assert.equal(receipt.usageRecorded, recorded ? true : undefined);
      assert.equal(store.all('usage_logs').length, recorded ? 1 : 0);
      if (!recorded) assert.deepEqual([store.all('usage_cost_checks'), row().metadata.videoUsageLogId], [[], undefined]);
      // A reconnect answers the same.
      if (route === 'fal') assert.equal((await call(routes.fal, { method: 'POST', body, headers: {} })).body.usageRecorded, receipt.usageRecorded);
    });
  }
});

test('a response never claims a usage row that was not saved, and a failed card save still reports the one that was', async t => {
  const { store, state, save } = workspace(t);
  const { db } = state, down = { data: null, error: { message: 'down' } };
  const broken = (table, method) => ({ ...db, from: name => { const query = db.from(name); const original = query[method];
    if (name === table) query[method] = values => { original.call(query, values); if (table !== 'generations' || values.task_id) query.then = (ok, fail) => Promise.resolve(down).then(ok, fail); return query; };
    return query; } });
  for (const [route, body] of [['fal', muse], ['fal', { ...text, mode: 'text_to_video', generationId: 'v1' }], ['evolink', evolink], ['seedance', { ...evolink, provider: 'fal' }]]) {
    save(); state.db = broken('usage_logs', 'upsert');
    const unlogged = await call(routes[route], { method: 'POST', body });
    assert.equal(unlogged.code, 200, JSON.stringify(unlogged.body));
    assert.equal('usageRecorded' in unlogged.body, false);
    store.db.exec("DELETE FROM records WHERE collection='provider_tasks'");
    save(); state.db = broken('generations', 'update');
    const unlinked = await call(routes[route], { method: 'POST', body });
    assert.equal(unlinked.code, 503);
    assert.ok(unlinked.body.taskId.endsWith('task_1'));
    assert.equal(unlinked.body.usageRecorded, true);
    store.db.exec("DELETE FROM records WHERE collection='provider_tasks'");
  }
  assert.equal(new Set(store.all('usage_logs').map(row => row.id)).size, store.all('usage_logs').length);
});

test('the final OpenRouter charge replaces the unknown cost, including a real zero', async t => {
  for (const [usage, status, cost] of [[{ cost: 0.42 }, 'completed', 0.42], [{ cost: 0 }, 'failed', 0], [undefined, 'completed', null]]) {
    await t.test(`${status} ${JSON.stringify(usage)}`, async t => {
      const { store, save, respond } = workspace(t);
      save();
      const { body } = await call(routes.seedance, { method: 'POST', body: { ...evolink, provider: 'openrouter' } });
      respond(() => Response.json({ status, usage, urls: ['https://media.example/out.mp4'] }));
      const polled = await call(routes.seedance, { method: 'GET', query: { taskId: body.taskId } });
      assert.equal(polled.body.status, status === 'completed' ? 'SUCCEEDED' : 'FAILED');
      assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [cost]);
    });
  }
});

test('a provider rejection after the claim fails the card without a charge and keeps newer details', async t => {
  const { store, state, sent, save, row, respond } = workspace(t);
  save();
  respond(() => {
    store.put('generations', 'v1', { ...row(), metadata: { ...row().metadata, caption: 'Edited' } });
    return Response.json({ detail: 'Invalid media' }, { status: 422 });
  });
  const res = await call(routes.fal, { method: 'POST', body: muse });
  assert.equal(res.code, 422);
  assert.equal(sent.length, 1);
  assert.equal(row().status, 'failed');
  assert.deepEqual([row().metadata.error, row().metadata.caption], ['Invalid media', 'Edited']);
  assert.deepEqual(store.all('usage_logs'), []);
  assert.deepEqual(state.audit, ['failed']);
});
