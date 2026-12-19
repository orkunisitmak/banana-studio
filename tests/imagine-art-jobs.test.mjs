import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const compiled = await build({ entryPoints: ['api/_lib/imageJobRunner.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'packages', setup(b) { b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }); } }] });
const { runImageJob, ImageJobWait } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');

const withWorkspace = async run => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-imagineart-'));
  const store = new LocalWorkspace(directory);
  if (store.db.isOpen === undefined) store.db.isOpen = true;
  const saved = { url: process.env.SUPABASE_URL, env: process.env.VERCEL_ENV, key: process.env.IMAGINE_API_KEY, enabled: process.env.IMAGINEART_ENABLED, fetch: globalThis.fetch };
  try {
    store.origin = 'http://127.0.0.1:12345';
    process.env.SUPABASE_URL = store.origin;
    delete process.env.VERCEL_ENV;
    delete process.env.IMAGINEART_ENABLED;
    process.env.IMAGINE_API_KEY = 'synthetic-imagine-key';
    await run({ store, db: store.client(true) });
  } finally {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [['SUPABASE_URL', saved.url], ['VERCEL_ENV', saved.env], ['IMAGINE_API_KEY', saved.key], ['IMAGINEART_ENABLED', saved.enabled]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
};

const enqueue = (store, id, payload = {}) => {
  const model = payload.model ?? 'imagineart-2.0';
  const provider = payload.provider ?? 'imagineart';
  const body = {
    id, model, provider, prompt: 'A glass teapot on a windowsill.', displayPrompt: 'A glass teapot on a windowsill.',
    aspectRatio: '16:9', resolution: '1K', options: {}, referenceImages: [], privateReferencePaths: [], folderId: null,
    ...payload,
  };
  return store.workerRpc('enqueue_image_job', { p_id: id, p_metadata: {}, p_payload: body });
};

const taskId = '9e9f558c-4b4e-40fd-b67e-8617906c2cd1';

test('ImagineArt image jobs submit once, retain the provider task ID and log usage from credits', () => withWorkspace(async ({ store, db }) => {
  enqueue(store, 'own-image');
  let posts = 0, statusReads = 0, downloads = 0;
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /^https:\/\/(?:api\.imagine\.art|asset\.imagine\.art)\//);
    if (init.method === 'POST') {
      posts++;
      assert.equal(String(url), 'https://api.imagine.art/v1/image/generate');
      assert.equal(init.headers.Authorization, 'Bearer synthetic-imagine-key');
      assert.deepEqual(JSON.parse(init.body), { model: 'imagineart-2.0', input: { prompt: 'A glass teapot on a windowsill.', aspect_ratio: '16:9' } });
      return Response.json({ status: 'success', data: { id: taskId, model: 'imagineart-2.0', status: 'pending', images: [] } }, { status: 202 });
    }
    if (String(url).endsWith(`/generations/${taskId}/status`)) {
      statusReads++;
      return Response.json({ status: 'success', data: { id: taskId, status: statusReads === 1 ? 'processing' : 'completed', images: statusReads === 1 ? [] : [{ url: 'https://asset.imagine.art/processed/own-image' }], credits: 15 } });
    }
    assert.equal(String(url), 'https://asset.imagine.art/processed/own-image');
    assert.equal(init.redirect, 'error');
    downloads++;
    return new Response(PNG, { headers: { 'Content-Type': 'image/png' } });
  };
  const job = { id: 'own-image', userId: store.user.id };
  await assert.rejects(runImageJob(db, job), error => error instanceof ImageJobWait);
  assert.equal(store.get('generations', 'own-image').task_id, taskId);
  assert.equal(store.get('generations', 'own-image').metadata.generationProvider, 'imagineart');
  assert.ok(store.db.prepare("SELECT payload FROM records WHERE collection='provider_tasks'").all().map(row => JSON.parse(row.payload)).some(row => row.provider === 'imagineart' && row.task_id === taskId && row.user_id === store.user.id));
  await runImageJob(db, job);
  const row = store.get('generations', 'own-image');
  assert.equal(row.status, 'completed');
  assert.equal(row.storage_path, `openai/${store.user.id}/own-image.png`);
  assert.ok(fs.existsSync(store.mediaPath(row.storage_path)));
  assert.equal(row.metadata.generationProvider, 'imagineart');
  assert.equal(row.metadata.providerModel, 'imagineart-2.0');
  assert.equal(row.metadata.imagineArtCredits, 15);
  assert.deepEqual(row.metadata.generationCost, { usd: 0.045, source: 'provider_actual' });
  assert.equal(row.metadata.error, null);
  const usage = store.db.prepare("SELECT payload FROM records WHERE collection='usage_logs'").all().map(record => JSON.parse(record.payload));
  assert.equal(usage.length, 1);
  assert.equal(usage[0].model, 'imagineart-2.0');
  assert.equal(usage[0].image_count, 1);
  assert.equal(usage[0].estimated_cost, 0.045);
  await runImageJob(db, job);
  assert.equal(posts, 1); assert.equal(statusReads, 2); assert.equal(downloads, 1);
}));

test('completed ImagineArt tasks recover from the saved provider and task identity without resubmitting', () => withWorkspace(async ({ store, db }) => {
  enqueue(store, 'recovered', { model: 'gemini-nano-banana-3', resolution: '2K' });
  const claim = store.workerRpc('claim_image_job', { p_id: 'recovered', p_claim: 'claim-recovered' });
  assert.equal(claim.action, 'prepare');
  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'recovered', p_claim: 'claim-recovered', p_metadata: { generationProvider: 'imagineart', providerModel: 'nano-banana-3', imagineArtResolution: '2K' } }), true);
  const row = store.get('generations', 'recovered');
  store.put('generations', 'recovered', { ...row, task_id: taskId, metadata: { ...row.metadata, generationProvider: 'imagineart', providerModel: 'nano-banana-3', imagineArtResolution: '2K' } });
  const registryRow = { id: `imagineart:${taskId}`, provider: 'imagineart', task_id: taskId, user_id: store.user.id };
  store.put('provider_tasks', registryRow.id, registryRow);
  let posts = 0, statusReads = 0;
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'POST') { posts++; throw new Error('must not resubmit'); }
    if (String(url).endsWith(`/generations/${taskId}/status`)) {
      statusReads++;
      return Response.json({ status: 'success', data: { id: taskId, status: 'completed', images: [{ url: 'https://asset.imagine.art/processed/recovered' }], credits: 15 } });
    }
    return new Response(PNG, { headers: { 'Content-Type': 'image/png' } });
  };
  await runImageJob(db, { id: 'recovered', userId: store.user.id });
  const saved = store.get('generations', 'recovered');
  assert.equal(saved.status, 'completed');
  assert.equal(saved.metadata.providerModel, 'nano-banana-3');
  assert.deepEqual(saved.metadata.generationCost, { usd: 0.045, source: 'provider_actual' });
  assert.equal(posts, 0); assert.equal(statusReads, 1);
  const usage = store.db.prepare("SELECT payload FROM records WHERE collection='usage_logs'").all().map(record => JSON.parse(record.payload));
  assert.equal(usage.length, 1);
  assert.equal(usage[0].model, 'gemini-nano-banana-3');
}));

test('a failed ImagineArt task ends without a second paid submission and unsupported options never dispatch', () => withWorkspace(async ({ store, db }) => {
  enqueue(store, 'failed-task');
  let posts = 0;
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'POST') {
      posts++;
      return Response.json({ status: 'success', data: { id: taskId, status: 'pending', images: [] } }, { status: 202 });
    }
    if (String(url).endsWith(`/generations/${taskId}/status`)) return Response.json({ status: 'success', data: { id: taskId, status: 'failed', message: 'Content policy rejection' } });
    throw new Error('no image should be downloaded');
  };
  const job = { id: 'failed-task', userId: store.user.id };
  await runImageJob(db, job);
  const row = store.get('generations', 'failed-task');
  assert.equal(row.status, 'failed');
  assert.equal(row.task_id, taskId);
  assert.match(row.metadata.error, /Content policy rejection.*task ID was retained/);
  await runImageJob(db, job);
  assert.equal(posts, 1);

  enqueue(store, 'invalid-options', { model: 'seedream-5.5', seedreamOptions: { mode: 'layerize' } });
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls++; throw new Error('unreachable'); };
  await runImageJob(db, { id: 'invalid-options', userId: store.user.id });
  assert.equal(networkCalls, 0);
  assert.equal(store.job('invalid-options').state, 'failed');
  assert.equal(store.job('invalid-options').dispatchedAt, undefined);
  assert.match(store.get('generations', 'invalid-options').metadata.error, /Layerize/);
}));


