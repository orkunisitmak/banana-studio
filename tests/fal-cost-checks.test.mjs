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

async function workspace(t, billing) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-costs-')), store = new LocalWorkspace(directory);
  const env = { ...process.env };
  store.origin = process.env.SUPABASE_URL = 'http://127.0.0.1:12345';
  process.env.FAL_KEY = 'synthetic'; delete process.env.VERCEL_ENV; delete process.env.FAL_ENABLED;
  const lookups = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async url => {
    if (!String(url).startsWith('https://api.fal.ai/v1/models/billing-events')) {
      return Response.json({ images: [{ url: 'data:image/png;base64,' + png }] }, { headers: { 'x-fal-request-id': 'fal-1' } });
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
