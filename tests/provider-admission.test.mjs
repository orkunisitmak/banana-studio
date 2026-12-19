import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ADMISSION_LIMITS, LocalWorkspace } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;

async function loadLocalRoute(entry) {
  const replacements = { auth: 'auth.mjs', openaiGuard: 'guard.mjs', providerMedia: 'providerMedia.mjs', rasterCodec: 'rasterCodec.mjs' };
  const result = await build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external',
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

async function loadHostedRoute(entry) {
  const stubs = {
    auth: `export const applyCors=()=>{};export const requireUser=async()=>({id:"u1"});export const createUserScopedClient=()=>({rpc:name=>name==='get_spending_status'?Promise.resolve(globalThis.__spending()):{abortSignal:async()=>name==='get_provider_preferences'?{data:globalThis.__prefs,error:null}:{error:'Unknown RPC'}}});export const createServiceRoleClient=()=>({rpc:(name,args)=>({abortSignal:async()=>globalThis.__ledger(name,args)})});`,
    providerTasks: 'export const prepareTaskRegistry=async()=>globalThis.__registry;export const registerProviderTask=async()=>{};export const requireProviderTask=async()=>true;export const isGenerationId=()=>true;export const requireSavedVideo=async()=>true;export const saveGenerationTask=async()=>true;',
    h3Usage: 'export const recordH3Usage=async()=>{};',
    falBillingCosts: 'export const fetchFalRequestCosts=async()=>null;',
    imageStorage: 'export const signedMediaUrl=async()=>"https://signed";',
  };
  const out = await build({ entryPoints: [entry], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /(^|\/)(auth|providerTasks|h3Usage|falBillingCosts|imageStorage)\.js$/ }, a => ({ path: a.path.match(/(\w+)\.js$/)[1], namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, a => (a.path.startsWith('node:') ? undefined : { path: import.meta.resolve(a.path), external: true }));
    } }] });
  return (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
}

function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-admission-'));
  const store = new LocalWorkspace(directory);
  setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  return store;
}

const response = () => {
  const res = { statusCode: 200, headers: {} };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.end = () => res;
  res.on = () => {};
  res.off = () => {};
  res.write = () => {};
  return res;
};

test('local admission enforces rolling limits, terminal release and records the provider', async t => {
  const store = workspace(t);
  const client = store.client(false);
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'first', p_kind: 'image', p_provider: 'fal.ai' }), { allowed: true });
  const saved = JSON.parse(store.db.prepare('SELECT payload FROM ledger WHERE id=?').get('first').payload);
  assert.equal(saved.provider, 'fal.ai');
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'first', p_outcome: 'completed', p_provider_status: 200 }), true);
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'first', p_outcome: 'failed' }), true);
  assert.equal(JSON.parse(store.db.prepare('SELECT payload FROM ledger WHERE id=?').get('first').payload).state, 'completed');

  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'dup-1', p_kind: 'image', p_generation_id: 'gen-1', p_provider: 'EvoLink' }), { allowed: true });
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'dup-2', p_kind: 'image', p_generation_id: 'gen-1' }), { allowed: false, reason: 'duplicate' });
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'dup-1', p_outcome: 'rejected' }), true);
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'dup-3', p_kind: 'image', p_generation_id: 'gen-1' }), { allowed: true });
  store.workerRpc('finish_openai_request', { p_id: 'dup-3', p_outcome: 'completed' });

  for (let index = 0; index < 57; index++) {
    const id = `fill-${index}`;
    assert.deepEqual(store.workerRpc('start_openai_request', { p_id: id, p_kind: 'text', p_provider: 'OpenRouter' }), { allowed: true });
    store.workerRpc('finish_openai_request', { p_id: id, p_outcome: 'completed' });
  }
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'over', p_kind: 'text', p_provider: 'OpenRouter' }), { allowed: false, reason: 'rate', retry_after: 60 });
  const status = (await client.rpc('get_request_admission_status')).data;
  assert.equal(status.minute.used, 60);
  assert.equal(status.minute.limit, ADMISSION_LIMITS.user.minute);
  assert.equal(status.minute.remaining, 0);
  assert.equal(status.workspace.minute.limit, ADMISSION_LIMITS.workspace.minute);
  assert.equal(status.active.used, 0);
});

test('local queued image claims use the same admission limits before preparing', async t => {
  const store = workspace(t);
  store.workerRpc('enqueue_image_job', {
    p_id: 'job-1',
    p_payload: { model: 'gpt-image-2.6-sunburst', provider: 'openai', prompt: 'Synthetic', displayPrompt: 'Synthetic', referenceImages: [] },
    p_metadata: {},
  });
  for (let index = 0; index < 60; index++) {
    store.db.prepare('INSERT INTO ledger VALUES (?,?)').run(`seed-${index}`, JSON.stringify({ id: `seed-${index}`, kind: 'image', state: 'completed', at: Date.now() - 1000 }));
  }
  const blocked = store.workerRpc('claim_image_job', { p_id: 'job-1', p_claim: 'claim-1' });
  assert.deepEqual(blocked, { action: 'wait', retryAfter: 60 });
  assert.equal(store.job('job-1').state, 'queued');
  assert.equal(store.get('generations', 'job-1').status, 'pending');
});

test('a local paid route returns 429 with Retry-After and never calls the provider', async t => {
  const store = workspace(t);
  const route = await loadLocalRoute('api/fal-image-generate.ts');
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (...args) => { calls.push(args); return new Response(JSON.stringify({ request_id: 'req_1' }), { status: 200 }); };
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.FAL_KEY; });
  process.env.FAL_KEY = 'synthetic-key';
  for (let index = 0; index < 60; index++) {
    store.db.prepare('INSERT INTO ledger VALUES (?,?)').run(`seed-${index}`, JSON.stringify({ id: `seed-${index}`, kind: 'image', state: 'completed', at: Date.now() - 1000 }));
  }
  const res = response();
  await route({ method: 'POST', headers: {}, query: {}, body: { endpoint: 'google/nano-banana-2.1', prompt: 'Synthetic' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '60');
  assert.equal(res.body.code, 'IMAGE_CAPACITY_WAIT');
  assert.equal(res.body.providerRequestSent, false);
  assert.equal(res.body.retryAfter, 60);
  assert.equal(calls.length, 0);
});

test('concurrent paid route submissions admit once and send one provider request', async t => {
  const route = await loadHostedRoute('api/fal-image-generate.ts');
  let active = 0;
  const started = [];
  const finished = [];
  globalThis.__prefs = { 'gemini-3-pro-image-preview': 'fal' };
  globalThis.__spending = () => ({ data: { blocked: false, spentUsd: 0, limitUsd: null }, error: null });
  globalThis.__registry = { from: () => ({ insert: async () => ({ error: null }), upsert: async () => ({ error: null }) }) };
  globalThis.__ledger = (name, args) => {
    if (name === 'start_openai_request') {
      started.push(args);
      if (active >= 1) return { data: { allowed: false, reason: 'rate', retry_after: 60 }, error: null };
      active++;
      return { data: { allowed: true }, error: null };
    }
    if (name === 'finish_openai_request') { finished.push(args); active = Math.max(0, active - 1); return { data: null, error: null }; }
    return { data: null, error: null };
  };
  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = async () => { providerCalls++; return new Response(JSON.stringify({ request_id: 'r1' }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const saved = { FAL_KEY: process.env.FAL_KEY, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY, FAL_ENABLED: process.env.FAL_ENABLED, FAL_DISABLED: process.env.FAL_DISABLED };
  process.env.FAL_KEY = 'k';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    delete globalThis.__prefs; delete globalThis.__spending; delete globalThis.__registry; delete globalThis.__ledger;
  });
  const token = `h.${Buffer.from(JSON.stringify({ session_id: '00000000-0000-4000-8000-000000000001' })).toString('base64url')}.s`;
  const request = { method: 'POST', headers: { authorization: `Bearer ${token}` }, query: {}, body: { endpoint: 'fal-ai/nano-banana-pro', input: { prompt: 'a cat' } } };
  const first = response(), second = response();
  await Promise.all([route(request, first), route(request, second)]);
  assert.deepEqual([first.statusCode, second.statusCode].sort((a, b) => a - b), [200, 429]);
  const denied = first.statusCode === 429 ? first : second;
  assert.equal(denied.headers['Retry-After'], '60');
  assert.equal(denied.body.code, 'IMAGE_CAPACITY_WAIT');
  assert.equal(providerCalls, 1);
  assert.equal(started.length, 2);
  assert.equal(finished.length, 1);
  assert.ok(started.every(args => args.p_provider === 'fal.ai'));
});

test('direct OpenAI image route uses shared admission before the provider', async t => {
  const stubs = {
    auth: `export const applyCors=()=>{};export const requireUser=async()=>({id:"u1"});export const createUserScopedClient=()=>({rpc:name=>name==='get_spending_status'?Promise.resolve({data:{blocked:false,spentUsd:0,limitUsd:null},error:null}):{abortSignal:async()=>name==='get_provider_preferences'?{data:{'gpt-image-2.6-sunburst':'openai'},error:null}:{data:null,error:{message:'Unknown RPC'}}},from:()=>({insert:async()=>({error:null}),update:()=>({eq:()=>({eq:async()=>({error:null})})})})});export const createServiceRoleClient=()=>({rpc:(name,args)=>({abortSignal:async()=>globalThis.__ledger(name,args)})});`,
    providerMedia: 'export const isReferenceUrl=v=>typeof v==="string"&&v.startsWith("https://");export const providerImageUrl=async(_db,v)=>v;',
    providerConfiguration: 'export const admitProvider=async()=>"openai";export const chooseProvider=()=>"openai";export const providerKey=()=>"k";export const missingProviderMessage=()=>"";',
    imageProviders: 'export const imageProviderModel=()=>"gpt-image-2.6-sunburst";export const requestImage=async()=>{globalThis.__providerCalls++;return new Response(JSON.stringify({data:[]}),{status:500});};',
  };
  const out = await build({ entryPoints: ['api/openai-image-generate.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /(^|[\\/])(auth|providerMedia|providerConfiguration|imageProviders)\.js$/ }, a => ({ path: '/' + a.path.split(/[\\/]/).pop(), namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path.slice(1).replace(/\.js$/, '')], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, a => (a.path.startsWith('node:') ? undefined : { path: import.meta.resolve(a.path), external: true }));
    } }] });
  const { executeOpenAIImage } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const parsed = [], finished = [];
  const savedKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'k';
  globalThis.__providerCalls = 0;
  globalThis.__ledger = (name, args) => {
    if (name === 'start_openai_request') { parsed.push(args); return { data: { allowed: false, reason: 'rate', retry_after: 60 }, error: null }; }
    if (name === 'finish_openai_request') { finished.push(args); return { data: null, error: null }; }
    return { data: null, error: null };
  };
  t.after(() => {
    delete globalThis.__ledger; delete globalThis.__providerCalls;
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = savedKey;
  });
  const token = `h.${Buffer.from(JSON.stringify({ session_id: '00000000-0000-4000-8000-000000000001' })).toString('base64url')}.s`;
  const db = { from: () => ({ insert: async () => ({ error: null }), update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }) };
  const res = response();
  await executeOpenAIImage({ method: 'POST', headers: { authorization: `Bearer ${token}` },
    body: { id: 'gen-admit', model: 'gpt-image-2.6-sunburst', prompt: 'a red apple', aspectRatio: '1:1', resolution: '1K', provider: 'openai' } },
  res, { user: { id: 'u1' }, db });
  assert.equal(res.statusCode, 429, JSON.stringify(res.body));
  assert.equal(res.headers['Retry-After'], '60');
  assert.equal(res.body.code, 'IMAGE_CAPACITY_WAIT');
  assert.equal(res.body.retryAfter, 60);
  assert.equal(globalThis.__providerCalls, 0);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].p_provider, 'OpenAI');
  assert.equal(parsed[0].p_generation_id, 'gen-admit');
  assert.equal(finished.length, 0);
});

test('SQL and desktop admission limits stay in sync', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261219120000_provider_request_admission.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'unknown'/);
  assert.match(sql, /v_user_month >= 8000 OR v_global_month >= 24000/);
  assert.match(sql, /v_user_day >= 400 OR v_global_day >= 1200/);
  assert.match(sql, /v_user_minute >= 60 OR v_global_minute >= 150 OR v_user_active >= 24 OR v_global_active >= 48/);
  assert.match(sql, /CREATE FUNCTION public\.get_request_admission_status/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.get_request_admission_status\(uuid\) TO authenticated/);
  assert.equal(ADMISSION_LIMITS.user.minute, 60);
  assert.equal(ADMISSION_LIMITS.user.day, 400);
  assert.equal(ADMISSION_LIMITS.user.month, 8000);
  assert.equal(ADMISSION_LIMITS.user.active, 24);
  assert.equal(ADMISSION_LIMITS.workspace.minute, 150);
  assert.equal(ADMISSION_LIMITS.workspace.day, 1200);
  assert.equal(ADMISSION_LIMITS.workspace.month, 24000);
  assert.equal(ADMISSION_LIMITS.workspace.active, 48);
});
