import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = async (contents, stubs = {}) => {
  const out = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /.*/ }, args => { const key = Object.keys(stubs).find(stub => args.path.endsWith(stub)); return key ? { path: key, namespace: 'stub' } : undefined; });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true });
    } }] });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const response = () => ({ setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; }, on() {}, off() {} });
const env = (t, values) => { for (const [name, value] of Object.entries(values)) { const saved = process.env[name]; process.env[name] = value; t.after(() => { if (saved === undefined) delete process.env[name]; else process.env[name] = saved; }); } };

const { readStoredImage } = await bundle(`export { readStoredImage } from './api/_lib/imageStorage.ts';`);
test('only a reply that says the file is missing counts as missing, as the installed Storage client reports it', async () => {
  const read = reply => readStoredImage(createClient('https://project.example.invalid', 'synthetic', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async () => reply() } })
    .storage.from('media'), 'openai/u1/a.png', undefined, true);
  for (const reply of [() => new Response('', { status: 404 }), () => Response.json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, { status: 400 })]) assert.equal(await read(reply), null);
  for (const reply of [() => Response.json({ statusCode: '403', message: 'new row violates row-level security policy' }, { status: 400 }), () => new Response('<html>', { status: 400 }),
    () => new Response('Object not found', { status: 503 }), () => { throw new TypeError('fetch failed'); }]) await assert.rejects(read(reply), /could not be checked/);
});

const { requireUser } = await bundle(`export { requireUser } from './api/_lib/auth.ts';`);
test('an auth outage is temporary, not an expired session', async t => {
  env(t, { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  t.mock.method(console, 'error', () => {});
  for (const [reply, code] of [[() => new Response('upstream', { status: 503 }), 503], [() => { throw new TypeError('fetch failed'); }, 503],
    [() => Response.json({ code: 'bad_jwt', msg: 'invalid JWT' }, { status: 401 }), 401], [() => Response.json({ code: 'bad_jwt', msg: 'invalid JWT' }, { status: 403 }), 401]]) {
    const stub = t.mock.method(globalThis, 'fetch', async () => reply()), res = response();
    assert.equal(await requireUser({ headers: { authorization: 'Bearer a.b.c' } }, res), null);
    assert.equal(res.code, code);
    stub.mock.restore();
  }
});

const { enqueue, gemini } = await bundle(`export { default as enqueue } from './api/openai-image-enqueue.ts'; export { default as gemini } from './api/gemini-generate.ts';`, {
  '/auth.js': `export const applyCors=()=>{};export const requireUser=async()=>({id:'u1'});export const createServiceRoleClient=()=>globalThis.__reporting;export const createUserScopedClient=()=>globalThis.__reporting;`,
  '/openaiGuard.js': `export const getOpenAISessionId=()=>'s1';export const startPaidRequest=async()=>({id:'a1',finish:async()=>{}});export const startOpenAIRequest=startPaidRequest;`,
  '/providerConfiguration.js': `export const admitProvider=async()=>'fal';export const chooseProvider=()=>'fal';`,
  '/spendingLimit.js': 'export const requireSpendingAllowance=async()=>true;export const reservationArgs=()=>({});export const spendingLimitReached=()=>{};export const rpcWithinLimit=(call,limited,plain,args)=>call(plain,args);',
});
test('a queue insert the database rejected names the problem instead of an unknown state', async t => {
  const row = { select: () => row, eq: () => row, maybeSingle: async () => ({ data: null, error: null }) };
  env(t, { SUPABASE_URL: 'https://project.example.invalid' });
  const submit = async error => { globalThis.__reporting = { from: () => row, rpc: async () => ({ data: null, error }) }; const res = response();
    await enqueue({ method: 'POST', body: { id: 'job', model: 'gpt-image-2.6-sunburst', prompt: 'A cat', aspectRatio: '1:1', resolution: '1K', folderId: 'gone' } }, res); return res; };
  t.after(() => { delete globalThis.__reporting; });
  for (const [code, message] of [['23503', /folder no longer exists/], ['P0001', /too large/]]) {
    const res = await submit({ code, message: 'rejected' });
    assert.equal(res.code, 400);
    assert.match(res.body.error, message);
    assert.equal(res.body.code, undefined);
  }
  assert.equal((await submit({ code: '57014', message: 'timeout' })).body.code, 'QUEUE_STATE_UNKNOWN');
});

test('a cut-off or malformed routed Gemini answer is still recorded, and a complete one is recorded only once', async t => {
  env(t, { FAL_KEY: 'synthetic' });
  for (const method of ['info', 'log', 'error']) t.mock.method(console, method, () => {});
  t.after(() => { delete globalThis.__reporting; });
  for (const [finish_reason, content, code] of [['length', 'cut', 502], ['stop', 'not ideas', 502], ['stop', '{"ideas":{"idea_1":"First","idea_2":"Second"}}', 200]]) {
    const writes = [];
    globalThis.__reporting = { from: table => ({ insert: row => { writes.push([table, row]); return { abortSignal: async () => ({ error: null }) }; } }) };
    t.mock.method(globalThis, 'fetch', async () => Response.json({ usage: { cost: 0.09 }, choices: [{ finish_reason, message: { role: 'assistant', content } }] }));
    const res = response();
    await gemini({ method: 'POST', headers: {}, body: { model: 'gemini-4-hydrogen', provider: 'fal', contents: { parts: [{ text: 'Write ideas' }] }, brainstormCount: 2, usageContext: { action: 'brainstorm', prompt: 'A brief' } } }, res);
    assert.equal(res.code, code, JSON.stringify(res.body));
    assert.deepEqual(writes, [['usage_logs', { user_id: 'u1', action: 'brainstorm', model: 'gemini-4-hydrogen', prompt: 'A brief', image_count: 0, estimated_cost: 0.09 }]]);
    if (code === 200) assert.equal(res.body.usageMetadata.usageLogged, true, 'the browser must not log a second copy');
  }
});

const { recordH3Usage } = await bundle(`export { recordH3Usage } from './api/_lib/h3Usage.ts';`);
test('H3 usage and its link to the card are saved independently', async t => {
  t.mock.method(console, 'warn', () => {});
  for (const broken of ['generations', 'usage_logs']) {
    const saved = [];
    const db = { from(table) { let write; const reply = () => { if (write && table === broken) return { data: null, error: { message: 'down' } }; if (write) saved.push([table, write]);
      return { data: table === 'provider_tasks' ? { user_id: 'u1' } : { id: 'v1', user_id: 'u1', type: 'video', status: 'processing', task_id: 'task', metadata: {} }, error: null }; };
      const query = { select: () => query, eq: () => query, is: () => query, update(row) { write = row; return query; }, upsert(row) { write = row; return query; }, maybeSingle: async () => reply(), then: (ok, fail) => Promise.resolve(reply()).then(ok, fail) }; return query; } };
    const result = await recordH3Usage(db, { taskId: 'task', userId: 'u1', mode: 'text_to_video', prompt: 'x', generationId: 'v1', estimatedCostUsd: 0.8 });
    assert.equal(result.recorded, broken !== 'usage_logs');
    assert.deepEqual(saved.map(([table]) => table), [broken === 'usage_logs' ? 'generations' : 'usage_logs']);
    if (broken === 'usage_logs') assert.equal(saved[0][1].metadata.videoUsageLogId, result.usageLogId);
  }
});
