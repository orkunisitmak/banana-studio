import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const compiled = await build({ stdin: { contents: `export { runImageJob } from './api/_lib/imageJobRunner.ts'; export { queueFalCostCheck, reconcileFalCosts } from './api/_lib/falCostChecks.ts';`, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'packages', setup(b) { b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }); } }] });
const { runImageJob, queueFalCostCheck, reconcileFalCosts } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';

const inline = () => Response.json({ images: [{ url: 'data:image/png;base64,' + png }] }, { headers: { 'x-fal-request-id': 'fal-1' } });
async function workspace(t, billing, respond = inline) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-costs-')), store = new LocalWorkspace(directory);
  const env = { ...process.env };
  store.origin = process.env.SUPABASE_URL = 'http://127.0.0.1:12345';
  process.env.FAL_KEY = 'synthetic'; delete process.env.VERCEL_ENV; delete process.env.FAL_ENABLED;
  const lookups = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (!String(url).startsWith('https://api.fal.ai/v1/models/billing-events')) {
      return respond(String(url), init);
    }
    const ids = new URL(url).searchParams.get('request_id').split(',');
    lookups.push(ids);
    return billing(ids);
  });
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); for (const key of ['SUPABASE_URL', 'FAL_KEY', 'VERCEL_ENV', 'FAL_ENABLED']) if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key]; });
  const db = store.client(true);
  const makeDue = () => { for (const row of store.all('usage_cost_checks')) if (row.next_check_at) store.put('usage_cost_checks', row.id, { ...row, next_check_at: new Date(0).toISOString() }); };
  return { store, db, lookups, makeDue };
}
const events = (...rows) => Response.json({ billing_events: rows, has_more: false, next_cursor: null });

test('a queued fal image is logged without a cost, then receives its actual charge once fal publishes it', async t => {
  let published = false;
  const { store, db, lookups, makeDue } = await workspace(t, () => published ? events({ request_id: 'fal-1', cost_total: 0.21 }) : events());
  store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: {}, p_payload: { id: 'job', model: 'gpt-image-2.6-sunburst', provider: 'fal', prompt: 'p', displayPrompt: 'p', aspectRatio: '1:1', resolution: '1K', options: {}, referenceImages: [], privateReferencePaths: [], folderId: null } });
  await runImageJob(db, { id: 'job', userId: store.user.id });
  assert.equal(store.get('generations', 'job').status, 'completed');
  assert.equal(store.all('usage_logs')[0].estimated_cost, null);
  assert.deepEqual(lookups, [], 'generation does not wait for billing');
  assert.deepEqual(await reconcileFalCosts(db, 'key'), { checked: 0, recorded: 0 });
  makeDue();
  assert.deepEqual(await reconcileFalCosts(db, 'key'), { checked: 1, recorded: 0 });
  assert.equal(store.all('usage_logs')[0].estimated_cost, null, 'a missing charge is never stored as zero');
  published = true; makeDue();
  store.put('generations', 'job', { ...store.get('generations', 'job'), metadata: { ...store.get('generations', 'job').metadata, caption: 'Edited' } });
  assert.deepEqual(await reconcileFalCosts(db, 'key'), { checked: 1, recorded: 1 });
  assert.equal(store.all('usage_logs')[0].estimated_cost, 0.21);
  const { metadata } = store.get('generations', 'job');
  assert.deepEqual(metadata.generationCost, { usd: 0.21, source: 'provider_actual' });
  assert.equal(metadata.caption, 'Edited'); assert.equal(metadata.falRequestId, 'fal-1');
  makeDue();
  await reconcileFalCosts(db, 'key');
  assert.equal(lookups.length, 2, 'a recorded charge is not looked up again');
});

for (const [name, respond] of Object.entries({
  'no image': () => Response.json({ images: [] }, { headers: { 'x-fal-request-id': 'fal-1' } }),
  'an unreachable image': url => url.includes('fal.media') ? new Response('', { status: 503 }) : Response.json({ images: [{ url: 'https://v3.fal.media/a.png' }] }, { headers: { 'x-fal-request-id': 'fal-1' } }),
})) test(`a finished fal request with ${name} fails its card but keeps the charge and request ID`, async t => {
  const { store, db, makeDue } = await workspace(t, () => events({ request_id: 'fal-1', cost_total: 0.21 }), respond);
  store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: {}, p_payload: { id: 'job', model: 'gemini-nano-banana-2.1', provider: 'fal', prompt: 'p', displayPrompt: 'p', aspectRatio: '1:1', resolution: '1K', referenceImages: [], privateReferencePaths: [], folderId: null } });
  await runImageJob(db, { id: 'job', userId: store.user.id });
  const { status, metadata } = store.get('generations', 'job');
  assert.equal(status, 'failed');
  assert.match(metadata.error, /returned no image/);
  assert.equal(metadata.falRequestId, 'fal-1');
  makeDue();
  assert.deepEqual(await reconcileFalCosts(db, 'key'), { checked: 1, recorded: 1 });
  assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [0.21]);
});

for (const [model, options] of [['seedream-5.5', { seedreamOptions: { mode: 'text-to-image', numImages: 4 } }], ['gemini-nano-banana-3', { nanoBanana3Options: { mode: 'generate', numImages: 4 } }]]) {
  test(`${model}: deleting the card while it renders keeps the paid usage, and its real charge arrives later`, async t => {
    let polls = 0;
    const { store, db, makeDue } = await workspace(t, () => events({ request_id: 'fal-1', cost_total: 0.3 }), (url, init) => init?.method === 'POST' ? Response.json({ request_id: 'fal-1' })
      : url.endsWith('/status') ? Response.json({ status: ++polls === 1 ? 'IN_PROGRESS' : 'COMPLETED' }) : inline());
    const job = { id: 'job', userId: store.user.id };
    store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: options, p_payload: { id: 'job', model, provider: 'fal', ...options, imageOperation: 'generate', prompt: 'A cat on a roof', displayPrompt: 'A cat', aspectRatio: '1:1', resolution: '1K', referenceImages: [], privateReferencePaths: [], folderId: null } });
    await assert.rejects(runImageJob(db, job));
    await db.from('generations').delete().eq('id', 'job');
    store.job('job', { ...store.job('job'), dispatchedAt: new Date(0).toISOString() });
    await runImageJob(db, job);
    assert.equal(store.job('job').state, 'failed');
    assert.deepEqual(store.all('usage_logs').map(row => [row.user_id, row.model, row.prompt, row.image_count, row.estimated_cost]), [[job.userId, model, 'A cat', 4, null]]);
    makeDue();
    await reconcileFalCosts(db, 'key');
    assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [0.3]);
  });
}

const deferred = [['seedream-5.5', { seedreamOptions: { mode: 'text-to-image', numImages: 4 } }], ['gemini-nano-banana-3', { nanoBanana3Options: { mode: 'generate', numImages: 4 } }]];
const failures = {
  error: () => Response.json({ status: 'ERROR', error: 'Rejected prompt' }), cancelled: () => Response.json({ status: 'COMPLETED', error_type: 'client_cancelled' }),
  'result refused': url => url.endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ detail: 'Rejected prompt' }, { status: 422 }),
};
for (const [model, options] of deferred) for (const [name, failure] of Object.entries(failures)) {
  test(`${model} ${name}: a confirmed failure stops counting as unknown spend, and a charge fal still publishes wins`, async t => {
    let billed = [];
    const { store, db, makeDue } = await workspace(t, () => events(...billed), (url, init) => init?.method === 'POST' ? Response.json({ request_id: 'fal-1' }) : failure(url));
    store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: options, p_payload: { id: 'job', model, provider: 'fal', ...options, imageOperation: 'generate', prompt: 'A cat', displayPrompt: 'A cat', aspectRatio: '1:1', resolution: '1K', referenceImages: [], privateReferencePaths: [], folderId: null } });
    await runImageJob(db, { id: 'job', userId: store.user.id });
    assert.equal(store.get('generations', 'job').status, 'failed');
    assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [0]);
    makeDue();
    await reconcileFalCosts(db, 'key');
    const status = store.spendingStatus();
    assert.deepEqual([status.spentUsd, status.unknownCostRequests], [0, 0]);
    makeDue(); billed = [{ request_id: 'fal-1', cost_total: 0.3 }];
    await reconcileFalCosts(db, 'key');
    assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [0.3]);
  });
}

for (const [model, options] of deferred) test(`${model}: a failure keeps a charge already saved, and a finished result we could not keep stays billed`, async t => {
  for (const [cost, result, kept] of [[0.3, failures.error, 0.3], [null, url => url.endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ images: 'broken' }), null]]) {
    let polls = 0;
    const { store, db } = await workspace(t, () => events(), (url, init) => init?.method === 'POST' ? Response.json({ request_id: 'fal-1' }) : polls++ ? result(url) : Response.json({ status: 'IN_PROGRESS' }));
    const job = { id: 'job', userId: store.user.id };
    store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: options, p_payload: { id: 'job', model, provider: 'fal', ...options, imageOperation: 'generate', prompt: 'A cat', displayPrompt: 'A cat', aspectRatio: '1:1', resolution: '1K', referenceImages: [], privateReferencePaths: [], folderId: null } });
    await assert.rejects(runImageJob(db, job));
    const [log] = store.all('usage_logs');
    store.put('usage_logs', log.id, { ...log, estimated_cost: cost });
    await runImageJob(db, job);
    assert.equal(store.get('generations', 'job').status, 'failed');
    assert.deepEqual(store.all('usage_logs').map(row => row.estimated_cost), [kept]);
  }
});

test('missing charges and failed lookups stop after six attempts and stay unknown; lookups hold at most 50 requests', async t => {
  let calls = 0;
  const { store, db, lookups, makeDue } = await workspace(t, () => ++calls % 2 ? new Response('{}', { status: 403 }) : events());
  for (let i = 0; i < 51; i++) {
    await db.from('usage_logs').insert({ id: 'log-' + i, action: 'generate', model: 'synthetic', estimated_cost: null });
    await queueFalCostCheck(db, { usageLogId: 'log-' + i, userId: store.user.id, requestId: 'r-' + i });
  }
  for (let i = 0; i < 20; i++) { makeDue(); await reconcileFalCosts(db, 'key'); }
  assert.ok(lookups.every(ids => ids.length <= 50));
  const attempts = new Map();
  for (const id of lookups.flat()) attempts.set(id, (attempts.get(id) ?? 0) + 1);
  assert.equal(attempts.size, 51); assert.ok([...attempts.values()].every(count => count === 6));
  assert.ok(store.all('usage_cost_checks').every(row => row.outcome === 'unavailable' && row.next_check_at === null));
  assert.ok(store.all('usage_logs').every(row => row.estimated_cost === null));
});
