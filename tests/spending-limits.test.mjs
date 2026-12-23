import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalWorkspace, UNKNOWN_COST_FALLBACK_USD, UNKNOWN_COST_RESERVE_USD } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';
import { setQueueWake } from '../desktop/server/queue.mjs';
import { parseErrorMessage } from '../src/services/generationErrors.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;

// Bundle a route the way build-desktop.mjs does, sharing this test's workspace context.
async function loadRoute(entry, define) {
  const replacements = { auth: 'auth.mjs', openaiGuard: 'guard.mjs', providerMedia: 'providerMedia.mjs', rasterCodec: 'rasterCodec.mjs' };
  const result = await build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external', define,
    plugins: [{ name: 'local-workspace', setup(b) {
      b.onResolve({ filter: /context\.mjs$/ }, () => ({ path: contextUrl, external: true }));
      b.onResolve({ filter: /imageJobQueue\.(js|ts)$/ }, () => ({ path: new URL('../desktop/server/queue.mjs', import.meta.url).href, external: true }));
      b.onResolve({ filter: /(auth|openaiGuard|providerMedia|rasterCodec)\.(js|ts)$/ }, args => {
        if (args.importer.includes(`${path.sep}desktop${path.sep}server${path.sep}`)) return undefined;
        const name = path.basename(args.path).replace(/\.(js|ts)$/, '');
        return { path: path.join(root, 'desktop/server', replacements[name]) };
      });
    } }] });
  return (await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)).default;
}

function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-spending-'));
  const store = new LocalWorkspace(directory);
  setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  return store;
}

const response = () => {
  const res = { statusCode: 200, body: undefined, headers: {} };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.end = () => res;
  return res;
};

test('spending denial blocks only a reached limit and tolerates a missing migration', async () => {
  const bundle = await build({ entryPoints: [path.join(root, 'api/_lib/spendingLimit.ts')], bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /\/auth\.js$/ }, () => ({ path: 'auth', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const createUserScopedClient=()=>{throw new Error("unused");};', loader: 'js' }));
    } }] });
  const { spendingDenial, rpcWithinLimit } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  assert.equal(spendingDenial({ data: { blocked: false, spentUsd: 9, limitUsd: 10, unknownCostRequests: 2 }, error: null }), null);
  assert.equal(spendingDenial({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_spending_status' } }), null);
  const names = [];
  const older = async name => { names.push(name); return name === 'start_openai_request' ? { data: { allowed: true }, error: null } : { data: null, error: { code: 'PGRST202' } }; };
  assert.deepEqual((await rpcWithinLimit(older, 'start_request_within_limit', 'start_openai_request', {}, {})).data, { allowed: true });
  assert.deepEqual(names, ['start_request_within_limit', 'start_openai_request']);
  const denied = spendingDenial({ data: { blocked: true, spentUsd: '10.5', limitUsd: '10', unknownCostRequests: 0 }, error: null });
  assert.equal(denied.status, 402);
  assert.equal(denied.body.code, 'SPENDING_LIMIT');
  assert.equal(denied.body.reason, 'limit');
  assert.match(denied.body.error, /\$10\.50 of \$10\.00/);
  assert.doesNotMatch(denied.body.error, /counted at an estimate/);
  assert.match(denied.body.error, /after the limit is raised/);
  assert.equal(spendingDenial({ data: null, error: { code: '42501', message: 'Application access required' } }).status, 503);
  // When unknown-cost rows contributed conservative reserves to the total, the
  // 402 notes how many generations were counted at an estimate and raising the
  // limit still resumes generations.
  const oneEstimated = spendingDenial({ data: { blocked: true, spentUsd: 10.3, limitUsd: 10, unknownCostRequests: 1 }, error: null });
  assert.equal(oneEstimated.status, 402);
  assert.equal(oneEstimated.body.code, 'SPENDING_LIMIT');
  assert.equal(oneEstimated.body.reason, 'limit');
  assert.equal(oneEstimated.body.unknownCostRequests, 1);
  assert.equal(oneEstimated.body.error, 'Monthly spending limit reached ($10.30 of $10.00). This total includes 1 generation counted at an estimate. New generations resume next month or after the limit is raised.');
  assert.equal(parseErrorMessage({ status: 402, code: 'SPENDING_LIMIT', error: oneEstimated.body.error }).title, 'Spending Limit Reached');
  const manyEstimated = spendingDenial({ data: { blocked: true, spentUsd: 12, limitUsd: 10, unknownCostRequests: 3 }, error: null });
  assert.match(manyEstimated.body.error, /This total includes 3 generations counted at an estimate\./);
  assert.match(manyEstimated.body.error, /after the limit is raised/);
});

test('local budget counts this UTC month, ignores negative estimates and validates changes', async t => {
  const store = workspace(t);
  const client = store.client(false);
  const monthStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  await client.from('usage_logs').insert([
    { action: 'generate', model: 'synthetic', estimated_cost: 3 },
    { action: 'generate', model: 'synthetic', estimated_cost: -50 },
    { action: 'generate', model: 'synthetic', estimated_cost: 40, created_at: monthStart - 1 },
    { action: 'generate', model: 'synthetic', estimated_cost: 2, created_at: new Date(monthStart).toISOString() },
  ]);
  let status = (await client.rpc('get_spending_status')).data;
  assert.deepEqual([status.spentUsd, status.limitUsd, status.blocked], [5, null, false]);
  status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: 5 })).data;
  assert.deepEqual([status.limitUsd, status.blocked], [5, true]);
  for (const args of [{ p_scope: 'workspace', p_mode: 'limit', p_limit_usd: -1 }, { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: null }, { p_scope: 'account', p_mode: 'exempt' }]) {
    assert.ok((await client.rpc('set_spending_limit', args)).error, JSON.stringify(args));
  }
  status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'none', p_limit_usd: null })).data;
  assert.equal(status.blocked, false);
});

test('a local generation without a usable cost uses a conservative reserve without blocking outright', async t => {
  const store = workspace(t);
  const client = store.client(false);
  const monthStart = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
  await client.from('usage_logs').insert([
    { action: 'generate', model: 'synthetic', estimated_cost: 1 },
    { action: 'generate', model: 'gemini-nano-banana-2.1', estimated_cost: null, created_at: monthStart - 1 },
  ]);
  let status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: 10 })).data;
  assert.deepEqual([status.spentUsd, status.unknownCostRequests, status.blocked], [1, 0, false], 'last month does not count');
  await client.from('usage_logs').insert([
    { action: 'generate', model: 'gemini-nano-banana-2.1', image_count: 1, estimated_cost: null },
    { action: 'generate', model: 'gpt-image-2.5-sunburst', image_count: 1, estimated_cost: null },
    { action: 'generate', model: 'seedream-5.5', image_count: 2, estimated_cost: null },
    { action: 'generate', model: 'synthetic', image_count: 0, estimated_cost: 'Infinity' },
  ]);
  // 1.00 recorded + 0.30 (Nano Banana 2.1) + 1.00 (GPT Image 2.5) + 2*0.17 (Seedream) + 1.00 (fallback) = 3.64.
  status = (await client.rpc('get_spending_status')).data;
  assert.deepEqual([status.spentUsd, status.unknownCostRequests, status.blocked], [3.64, 4, false]);
  // Stored usage_logs keep estimated_cost NULL; reserves apply only to the spending sum.
  const storedNulls = store.all('usage_logs').filter(row => row.estimated_cost === null);
  assert.equal(storedNulls.length, 4);
  status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: 3.64 })).data;
  assert.equal(status.blocked, true, 'reserve total blocks once it reaches the limit');
  status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: 4 })).data;
  assert.equal(status.blocked, false, 'raising the limit above the reserve total unblocks');
  status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'none', p_limit_usd: null })).data;
  assert.deepEqual([status.spentUsd, status.unknownCostRequests, status.blocked], [3.64, 4, false], 'without a budget nothing is blocked');
});

test('local reserve addition avoids binary floating-point drift at the limit boundary', async t => {
  const store = workspace(t);
  const client = store.client(false);
  await client.from('usage_logs').insert([
    { action: 'generate', model: 'gemini-nano-banana-2.1', image_count: 1, estimated_cost: null },
    { action: 'generate', model: 'gemini-nano-banana-2.1', image_count: 1, estimated_cost: null },
    { action: 'generate', model: 'gemini-nano-banana-2.1', image_count: 1, estimated_cost: null },
  ]);
  const status = (await client.rpc('set_spending_limit', { p_scope: 'workspace', p_mode: 'limit', p_limit_usd: 0.9 })).data;
  assert.deepEqual([status.spentUsd, status.unknownCostRequests, status.blocked], [0.9, 3, true]);
  await client.from('usage_logs').insert([
    { action: 'generate', model: 'gemini-nano-banana-3', image_count: 1, estimated_cost: null },
  ]);
  const withNb3 = (await client.rpc('get_spending_status')).data;
  assert.deepEqual([withNb3.spentUsd, withNb3.unknownCostRequests, withNb3.blocked], [1.4, 4, true]);
});

test('SQL and desktop conservative reserve tables match', () => {
  const migrations = [
    'supabase/migrations/20261031120000_spending_limits.sql',
    'supabase/migrations/20261208210000_nano_banana_3.sql',
    fs.readdirSync(path.join(root, 'supabase/migrations')).filter(name => name.endsWith('_spending_reservations.sql')).map(name => `supabase/migrations/${name}`)[0],
  ];
  const sqlReserves = {};
  let fallback = null;
  for (const rel of migrations) {
    const sql = fs.readFileSync(path.join(root, rel), 'utf8');
    const caseBlock = sql.match(/CASE model([\s\S]*?)END/);
    assert.ok(caseBlock, `CASE model block missing in ${rel}`);
    for (const [, model, value] of caseBlock[1].matchAll(/WHEN '([^']+)' THEN ([0-9.]+)/g)) {
      sqlReserves[model] = Number(value);
    }
    const foundFallback = caseBlock[1].match(/ELSE ([0-9.]+)/);
    assert.ok(foundFallback, `ELSE fallback missing in ${rel}`);
    fallback = Number(foundFallback[1]);
  }
  assert.deepEqual(sqlReserves, { ...UNKNOWN_COST_RESERVE_USD });
  assert.equal(fallback, UNKNOWN_COST_FALLBACK_USD);
});

test('a reached local budget stops a paid route before it reaches the provider', async t => {
  const store = workspace(t);
  const route = await loadRoute('api/fal-image-generate.ts');
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls.push(args); return new Response(JSON.stringify({ request_id: 'req_1' }), { status: 200 }); };
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.FAL_KEY; });
  process.env.FAL_KEY = 'synthetic-key';
  store.put('usage_logs', 'spent', { id: 'spent', user_id: store.user.id, action: 'generate', model: 'synthetic', estimated_cost: 12, created_at: Date.now() });
  store.setting('spendingLimit', { monthlyLimitUsd: 10 });
  const request = () => ({ method: 'POST', headers: {}, query: {}, body: { endpoint: 'google/nano-banana-2.1', prompt: 'Synthetic', generationId: 'gen-1' }, [LOCAL_AUTH]: true });
  const blocked = response();
  await route(request(), blocked);
  assert.equal(blocked.statusCode, 402);
  assert.equal(blocked.body.code, 'SPENDING_LIMIT');
  assert.equal(calls.length, 0);
  store.setting('spendingLimit', { monthlyLimitUsd: 20 });
  await route(request(), response());
  assert.ok(calls.length > 0, 'an allowed request reaches the provider');
});

test('desktop image retries keep the first job, wake once and still reconnect after the budget closes', async t => {
  const store = workspace(t);
  const route = await loadRoute('api/openai-image-enqueue.ts', { 'process.env': JSON.stringify({ FAL_KEY: 'synthetic' }) });
  let wakes = 0;
  setQueueWake(() => { wakes++; });
  t.after(() => setQueueWake(() => {}));
  const post = async body => {
    const res = response();
    await route({ method: 'POST', headers: {}, [LOCAL_AUTH]: true, body }, res);
    return res;
  };
  const job = { id: 'local-image', model: 'gpt-image-2.6-sunburst', prompt: 'A hillside', aspectRatio: '1:1', resolution: '1K' };
  const receipt = { id: job.id, queued: true, durable: true };
  const rpc = t.mock.method(store, 'rpc');
  // Race the reads before either enqueue commits.
  const results = await Promise.all([post(job), post({ ...job, prompt: 'A duplicate' })]);
  for (const res of results) {
    assert.equal(res.statusCode, 202, JSON.stringify(res.body));
    assert.deepEqual(res.body, receipt);
  }
  assert.equal(wakes, 1);
  const original = store.job(job.id);
  assert.equal(original.payload.prompt, job.prompt);
  store.setting('spendingLimit', { monthlyLimitUsd: 0 });
  const retry = await post({ id: job.id });
  assert.equal(retry.statusCode, 202);
  assert.deepEqual(retry.body, receipt);
  assert.equal((await post({ ...job, id: 'another-image' })).statusCode, 402);
  assert.equal(wakes, 1);
  const enqueues = rpc.mock.calls.filter(call => call.arguments[0] === 'enqueue_image_job_within_limit');
  assert.deepEqual(enqueues.map(call => call.result.created), [true, false]);
  assert.deepEqual(store.pendingJobs(), [original], 'the periodic worker scan must still find the saved job');
});

test('hosted image recovery needs a signed-in session and an owned queue receipt, not current admission', async t => {
  const store = workspace(t);
  // Run the hosted auth, session, spending and payload checks. Serve SDK reads
  // from the isolated workspace, where even other owners' rows are visible.
  const bundle = await build({ entryPoints: [path.join(root, 'api/openai-image-enqueue.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external' });
  const env = { VERCEL_ENV: 'production', SUPABASE_URL: 'https://workspace.invalid', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SERVICE_ROLE_KEY: 'synthetic', FAL_KEY: 'synthetic' };
  const caller = store.client(false), user = store.user;
  const privileged = [], published = [], checks = [];
  let readFailure = false;
  const sdk = { createClient: (_url, key) => key === env.SUPABASE_SERVICE_ROLE_KEY
    ? { rpc: async (name, args) => { privileged.push(name); return { data: { id: args.p_id, state: 'queued', created: false }, error: null }; } }
    : {
      auth: { getUser: async () => ({ data: { user } }) },
      from(table) {
        if (readFailure && table === 'generations') throw new Error('offline');
        return caller.from(table);
      },
      rpc(name, args) { checks.push(name); return caller.rpc(name, args); },
    } };
  const queue = { QueueClient: class { async send(_topic, job) { published.push(job); } } };
  const req = createRequire(import.meta.url), mod = { exports: {} };
  new Function('module', 'exports', 'require', 'process', bundle.outputFiles[0].text)(
    mod, mod.exports, name => name === '@supabase/supabase-js' ? sdk : name === '@vercel/queue' ? queue : req(name), { env });
  const token = `h.${Buffer.from(JSON.stringify({ session_id: store.identity.sessionId })).toString('base64url')}.s`;
  const post = async (body, bearer = token) => {
    const res = response();
    await mod.exports.default({ method: 'POST', headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, body }, res);
    return res;
  };
  const job = { id: 'accepted', model: 'gpt-image-2.6-sunburst', prompt: 'A hillside', aspectRatio: '1:1', resolution: '1K' };
  const row = { id: job.id, user_id: user.id, type: 'image', status: 'pending', metadata: { imageQueue: { version: 1, queuedAt: 1 } } };
  for (const item of [row, { ...row, id: 'shared', user_id: 'someone-else' }, { ...row, id: 'video', type: 'video' }, { ...row, id: 'draft', metadata: {} }]) {
    store.put('generations', item.id, item);
  }
  store.setting('spendingLimit', { monthlyLimitUsd: 0 });
  store.setting('providerRoutes', { [job.model]: 'off' });
  const stale = { ...job, referenceImages: [{ id: 'removed', data: '' }] };
  assert.equal((await post(stale, '')).statusCode, 401);
  assert.equal((await post(stale, 'missing-session')).statusCode, 401);
  env.VERCEL_ENV = 'preview';
  assert.equal((await post(stale)).statusCode, 503);
  env.VERCEL_ENV = 'production';
  const retry = await post(JSON.stringify(stale));
  assert.equal(retry.statusCode, 202);
  assert.deepEqual(retry.body, { id: job.id, queued: true, durable: true });
  assert.deepEqual(checks, []);
  for (const id of ['shared', 'video', 'draft', 'new']) {
    const blocked = await post({ ...job, id, metadata: row.metadata, user_id: user.id });
    assert.equal(blocked.statusCode, 402, id);
    assert.equal(blocked.body.code, 'SPENDING_LIMIT');
  }
  store.setting('spendingLimit', { monthlyLimitUsd: null });
  assert.equal((await post({ ...job, id: 'new' })).statusCode, 403);
  store.setting('providerRoutes', {});
  assert.equal((await post({ ...stale, id: 'new' })).statusCode, 400);
  readFailure = true;
  const unknown = await post(job);
  assert.equal(unknown.statusCode, 503);
  assert.equal(unknown.body.code, 'QUEUE_STATE_UNKNOWN');
  assert.deepEqual(privileged, []);
  readFailure = false;
  // The transactional RPC found a competing insert after our lookup.
  assert.equal((await post({ ...job, id: 'raced' })).statusCode, 202);
  assert.deepEqual(privileged, ['enqueue_image_job_within_limit']);
  assert.deepEqual(published, []);
});

const queued = (id, over = {}) => ({ p_id: id, p_metadata: {}, p_payload: { id, model: 'seedream-5.5', provider: 'fal', prompt: 'p', displayPrompt: 'p', referenceImages: [] }, p_estimated_cost: 0.4, p_units: 1, ...over });
const totals = store => { const { spentUsd, reservedUsd, reservedRequests, blocked } = store.spendingStatus(); return [spentUsd, reservedUsd, reservedRequests, blocked]; };

test('queued work holds its price, and simultaneous submissions cannot pass the limit together', async t => {
  const store = workspace(t);
  store.setting('spendingLimit', { monthlyLimitUsd: 1 });
  const results = await Promise.all(['a', 'b', 'c'].map(async id => store.workerRpc('enqueue_image_job_within_limit', queued(id))));
  assert.deepEqual(results.map(result => result.created ?? result.error), [true, true, 'limit']);
  assert.deepEqual([results[2].spentUsd, results[2].reservedUsd, results[2].requestUsd], [0, 0.8, 0.4]);
  assert.equal(store.get('generations', 'c'), null, 'a refused image leaves nothing behind');
  assert.deepEqual(totals(store), [0, 0.8, 2, false]);
  assert.deepEqual(store.workerRpc('enqueue_image_job_within_limit', queued('a')), { state: 'queued', created: false }, 'a retry of accepted work is not refused or held twice');
  assert.equal(store.workerRpc('enqueue_image_job_within_limit', queued('d', { p_estimated_cost: 0.2 })).created, true, 'the exact remainder fits');
  assert.deepEqual(totals(store), [0, 1, 3, true]);
});

test('a finished, failed or cancelled job frees its hold and its recorded cost counts once', t => {
  const store = workspace(t);
  store.setting('spendingLimit', { monthlyLimitUsd: 1 });
  for (const id of ['done', 'failed', 'cancelled']) store.workerRpc('enqueue_image_job_within_limit', queued(id, { p_estimated_cost: 0.3 }));
  store.db.prepare("DELETE FROM records WHERE collection='generations' AND id='cancelled'").run();
  assert.deepEqual(totals(store), [0, 0.6, 2, false], 'a deleted waiting card is cancelled');
  const run = id => { store.workerRpc('claim_image_job', { p_id: id, p_claim: id }); store.workerRpc('dispatch_image_job', { p_id: id, p_claim: id, p_metadata: {} }); };
  run('failed'); store.workerRpc('finish_image_job', { p_id: 'failed', p_claim: 'failed', p_success: false });
  assert.deepEqual(totals(store), [0, 0.3, 1, false]);
  run('done');
  store.workerRpc('link_spending_usage', { p_usage_log_id: 'log', p_job_id: 'done' });
  assert.deepEqual(totals(store), [0, 0.3, 1, false], 'nothing is freed before the usage record exists');
  store.put('usage_logs', 'log', { id: 'log', model: 'seedream-5.5', image_count: 1, estimated_cost: null, created_at: Date.now() });
  assert.deepEqual(totals(store), [0.3, 0, 0, false], 'the pending charge keeps the admitted estimate');
  store.put('usage_logs', 'log', { ...store.get('usage_logs', 'log'), estimated_cost: 0.11 });
  store.workerRpc('finish_image_job', { p_id: 'done', p_claim: 'done', p_success: true });
  assert.deepEqual(totals(store), [0.11, 0, 0, false]);
});

test('work without a price follows the existing rule and is held at its model reserve', t => {
  const store = workspace(t);
  store.setting('spendingLimit', { monthlyLimitUsd: 0.6 });
  const unpriced = id => queued(id, { p_estimated_cost: null, p_payload: { ...queued(id).p_payload, model: 'gemini-nano-banana-3' } });
  assert.equal(store.workerRpc('enqueue_image_job_within_limit', unpriced('a')).created, true);
  assert.equal(store.workerRpc('enqueue_image_job_within_limit', unpriced('b')).created, true, 'below the limit it may start');
  assert.equal(store.workerRpc('enqueue_image_job_within_limit', unpriced('c')).error, 'limit');
  assert.deepEqual(totals(store), [0, 1, 2, true]);
});

test('a direct request holds its price until it ends, and a crash cannot keep it', t => {
  const store = workspace(t);
  store.setting('spendingLimit', { monthlyLimitUsd: 5 });
  const start = (id, over) => store.workerRpc('start_request_within_limit', { p_id: id, p_kind: 'image', p_model: 'minimax-h3', p_estimated_cost: 3, p_units: 1, ...over });
  assert.deepEqual(start('first'), { allowed: true });
  assert.equal(start('second').reason, 'spending');
  assert.deepEqual(start('text', { p_kind: 'text', p_model: undefined, p_estimated_cost: undefined }), { allowed: true });
  assert.deepEqual(totals(store), [0, 3, 1, false]);
  store.workerRpc('finish_openai_request', { p_id: 'first', p_outcome: 'failed' });
  assert.deepEqual(totals(store), [0, 0, 0, false]);
  start('crashed');
  assert.equal(store.spendingStatus(new Date(Date.now() + 9 * 60_000)).reservedUsd, 3);
  assert.equal(store.spendingStatus(new Date(Date.now() + 11 * 60_000)).reservedUsd, 0);
});

test('without a limit nothing is refused', t => {
  const store = workspace(t);
  for (let index = 0; index < 20; index++) assert.equal(store.workerRpc('enqueue_image_job_within_limit', queued(`job-${index}`, { p_estimated_cost: 500 })).created, true);
  assert.equal(store.spendingStatus().blocked, false);
});

test('the enqueue route holds the composer price and says why an image does not fit', async t => {
  const store = workspace(t);
  const route = await loadRoute('api/openai-image-enqueue.ts', { 'process.env': JSON.stringify({ FAL_KEY: 'synthetic' }) });
  store.setting('spendingLimit', { monthlyLimitUsd: 0.4 });
  const post = async id => { const res = response();
    await route({ method: 'POST', headers: {}, [LOCAL_AUTH]: true, body: { id, model: 'gemini-3-pro-image-preview', provider: 'fal', prompt: 'A hillside', aspectRatio: '1:1', resolution: '2K' } }, res); return res; };
  const results = await Promise.all(['one', 'two', 'three'].map(post));
  assert.deepEqual(results.map(res => res.statusCode).sort(), [202, 202, 402]);
  const refused = results.find(res => res.statusCode === 402).body;
  assert.equal(refused.code, 'SPENDING_LIMIT');
  assert.match(refused.error, /^Monthly spending limit would be exceeded: \$0\.30 of \$0\.40 is used and this generation is estimated at \$0\.15\. \$0\.30 is held for 2 generations/);
  assert.equal(parseErrorMessage(new Error(refused.error)).title, 'Spending Limit Reached');
});

test('a spending limit error is not reported as a provider rate limit', () => {
  const parsed = parseErrorMessage({ status: 402, code: 'SPENDING_LIMIT', error: 'Monthly spending limit reached ($12.00 of $10.00). New generations resume next month or after the limit is raised.' });
  assert.equal(parsed.title, 'Spending Limit Reached');
  assert.match(parsed.message, /\$12\.00 of \$10\.00/);
  // Provider text that merely mentions a monthly spending limit is the
  // provider's own billing problem, not this workspace's limit.
  for (const error of [
    { status: 400, error: 'Your organization has exceeded its monthly spending limit. Visit billing to raise it.' },
    { status: 429, message: 'Rate limit: monthly spending limit for this key' },
  ]) assert.notEqual(parseErrorMessage(error).title, 'Spending Limit Reached', JSON.stringify(error));
  // A client that prefixes the server's message still recognizes it.
  assert.equal(parseErrorMessage(new Error('Image request failed: Monthly spending limit reached ($12.00 of $10.00).')).title, 'Spending Limit Reached');
});

test('typed limits accept dollar amounts and reject ambiguous input', async () => {
  const bundle = await build({ entryPoints: [path.join(root, 'src/services/spendingService.ts')], bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /\/authService$/ }, () => ({ path: 'authService', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase={};', loader: 'js' }));
    } }] });
  const { parseLimitInput, normalizeSpendingStatus, spendingShare } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  assert.deepEqual(['', ' $25 ', '1,250.50', '1,000,000', '0', '12.345', '-5', 'abc', '1000001'].map(parseLimitInput), [null, 25, 1250.5, 1_000_000, 0, undefined, undefined, undefined, undefined]);
  // A decimal comma is rejected instead of becoming a 100× larger limit.
  assert.deepEqual(['12,50', '1,25', '1,2345', ',100', '1,,000', '1,000,00'].map(parseLimitInput), Array(6).fill(undefined));
  const status = normalizeSpendingStatus({ limitUsd: '10', spentUsd: '12.5', source: 'bogus', blocked: false });
  assert.deepEqual([status.limitUsd, status.spentUsd, status.source, status.blocked], [10, 12.5, 'none', true]);
  const estimatedBelow = normalizeSpendingStatus({ limitUsd: 10, spentUsd: 4.3, unknownCostRequests: 2, source: 'workspace', blocked: false });
  assert.deepEqual([estimatedBelow.unknownCostRequests, estimatedBelow.blocked], [2, false]);
  const estimatedAtLimit = normalizeSpendingStatus({ limitUsd: 10, spentUsd: 10.3, unknownCostRequests: 2, source: 'workspace', blocked: false });
  assert.deepEqual([estimatedAtLimit.unknownCostRequests, estimatedAtLimit.blocked], [2, true]);
  assert.equal(normalizeSpendingStatus({ limitUsd: null, spentUsd: 1, unknownCostRequests: 2 }).blocked, false);
  assert.equal(spendingShare(status), 1);
  assert.equal(spendingShare({ limitUsd: null, spentUsd: 3 }), null);
  assert.equal(spendingShare({ limitUsd: 0, spentUsd: 0 }), 1);
});

test('SpendingMeter notes generations counted at an estimate', async () => {
  const req = createRequire(import.meta.url);
  const React = req('react');
  const { renderToStaticMarkup } = req('react-dom/server');
  const bundle = await build({ entryPoints: [path.join(root, 'src/components/SpendingLimitSettings.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) {
      b.onResolve({ filter: /[\\/]authService$/ }, () => ({ path: 'authService', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const supabase={};', loader: 'js' }));
    } }] });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, req);
  const { SpendingMeter } = mod.exports;
  const base = { userId: 'u1', limitUsd: 10, spentUsd: 4.3, source: 'workspace', workspaceLimitUsd: 10, periodStart: '', blocked: false };
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, unknownCostRequests: 0 } })), /estimate/i);
  assert.match(renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, unknownCostRequests: 1 } })), /Includes 1 generation counted at an estimate\./);
  assert.match(renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, unknownCostRequests: 3 } })), /Includes 3 generations counted at an estimate\./);
  assert.match(renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, unknownCostRequests: 2 }, compact: true })), /Includes 2 estimated/);
  const held = renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, unknownCostRequests: 0, reservedUsd: 2.7, reservedRequests: 3 } }));
  assert.match(held, /\$2\.70 held for 3 queued or running generations\./);
  assert.match(held, /aria-valuenow="70"/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, limitUsd: null, unknownCostRequests: 0, reservedUsd: 2.7, reservedRequests: 3 } })), /held/);
  const over = renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, spentUsd: 12, limitUsd: 10, unknownCostRequests: 0 } }));
  assert.match(over, /aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" aria-valuetext="\$12\.00 of \$10\.00 this month"/);
  const zero = renderToStaticMarkup(React.createElement(SpendingMeter, { status: { ...base, spentUsd: 0, limitUsd: 0, unknownCostRequests: 0 } }));
  assert.match(zero, /aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" aria-valuetext="\$0\.00 of \$0\.00 this month"/);
});

// The limit lives in the shared admission that every paid route already
// passes, hosted and desktop. A paid route that skips admission, or a guard
// that admits before checking the limit, fails here.
test('every paid route reaches the spending check through the shared admission', () => {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const paid = ['anthropic-text-generate', 'evolink-generate', 'fal-h3-video', 'fal-image-generate', 'fal-video-scale', 'gemini-generate',
    'openai-image-generate', 'openai-text-generate', 'openrouter-text-generate', 'seedance-video'];
  const admitting = fs.readdirSync(path.join(root, 'api')).filter(name => name.endsWith('.ts'))
    .filter(name => /\bstart(?:Paid|OpenAI)Request\(req/.test(read(`api/${name}`))).map(name => name.replace(/\.ts$/, ''));
  assert.deepEqual(admitting.sort(), [...paid].sort(), 'paid routes and admitting routes differ');
  const hosted = read('api/_lib/openaiGuard.ts');
  const admit = hosted.slice(hosted.indexOf('async function admitRequest'));
  assert.ok(admit.indexOf('requireSpendingAllowance(req, res)') > 0
    && admit.indexOf('requireSpendingAllowance(req, res)') < admit.indexOf("'start_request_within_limit'"), 'hosted admission checks the limit first');
  const desktop = read('desktop/server/guard.mjs');
  assert.ok(desktop.indexOf('requireSpendingAllowance(req,res)') > 0
    && desktop.indexOf('requireSpendingAllowance(req,res)') < desktop.indexOf("'start_request_within_limit'"), 'desktop admission checks the limit first');
  // Queued images are admitted later by the worker, so enqueueing checks directly.
  const enqueue = read('api/openai-image-enqueue.ts');
  assert.ok(enqueue.indexOf('requireSpendingAllowance(req, res)') > enqueue.indexOf('requireUser(req'), 'enqueue checks the limit after sign-in');
  assert.ok(enqueue.indexOf('requireSpendingAllowance(req, res)') < enqueue.indexOf('publishImageJob('), 'enqueue checks the limit before queueing');
});
