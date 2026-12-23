import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Real handlers, providerTasks.ts and usage helpers; only auth, admission and the database client are faked.
const recorder = `const from=table=>{const op={table,op:'select'};const q={select(){return q},update(v){op.op='update';op.value=v;return q},upsert(v){op.op='upsert';op.value=v;return q},insert(v){op.op='insert';op.value=v;return q},
  eq(k,v){(op.where=op.where||{})[k]=v;return q},is(k,v){return q.eq(k,v)},limit(){return q},maybeSingle(){return q},then(ok,fail){globalThis.__ops.push(op);return Promise.resolve(globalThis.__db(op)).then(ok,fail)}};return q;};`;
const stubs = {
  'auth.js': `export const applyCors=()=>{};export const requireUser=async()=>({id:'u1'});export const createUserScopedClient=()=>({from});${recorder}export const createServiceRoleClient=()=>({from});`,
  '/providerConfiguration.js': 'export const admitProvider=async(_req,_res,_model,provider)=>provider||"fal";export const providerKey=()=>"synthetic";',
  '/imageStorage.js': 'export const signedMediaUrl=async()=>"";',
  '/openaiGuard.js': 'export const startPaidRequest=async()=>({finish:async()=>{}});',
};
const load = async entry => {
  const compiled = await build({ entryPoints: [entry], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /.*/ }, args => { const key = Object.keys(stubs).find(stub => args.path.endsWith(stub)); return key ? { path: key, namespace: 'stub' } : undefined; });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, args => (args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true }));
    } }] });
  return (await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'))).default;
};
const seedance = await load('api/seedance-video.ts');
const h3 = await load('api/fal-h3-video.ts');

const savedRow = { id: 'gen-1', user_id: 'u1', type: 'video', status: 'pending', task_id: null, metadata: { keep: 'mine' } };
// The registry answers the availability check before the submit and then fails every write and read; the other tables work.
const registryDown = op => op.table === 'provider_tasks'
  ? (op.op === 'select' && !op.where ? { data: [], error: null } : { data: null, error: { message: 'down' } })
  : { data: op.table === 'generations' && op.op === 'select' ? savedRow : { id: 'gen-1' }, error: null };
const submit = async (handler, body, accepted) => {
  const saved = { fetch: globalThis.fetch, fal: process.env.FAL_KEY, openrouter: process.env.OPENROUTER_API_KEY };
  process.env.FAL_KEY = process.env.OPENROUTER_API_KEY = 'synthetic'; globalThis.__ops = []; globalThis.__db = registryDown;
  let billed = 0;
  globalThis.fetch = async () => { billed++; return new Response(JSON.stringify(accepted)); };
  let status = 0, json; const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { json = value; return this; }, end() { return this; } };
  try { await handler({ method: 'POST', headers: { 'x-usage-recorded-by': 'server' }, query: {}, body }, res); }
  finally {
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [['FAL_KEY', saved.fal], ['OPENROUTER_API_KEY', saved.openrouter]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  return { status, json, billed, usage: globalThis.__ops.filter(op => op.table === 'usage_logs' && op.op === 'upsert'),
    savedTask: globalThis.__ops.find(op => op.table === 'generations' && op.value?.task_id) };
};

test('an accepted Seedance task that cannot be registered is still logged as usage', async () => {
  const body = { videoModel: 'seedance-2.5', mode: 'text_only', prompt: 'a fox', duration: 5, quality: '720p', aspectRatio: '16:9', generationId: 'gen-1' };
  for (const provider of ['fal', 'openrouter']) {
    const result = await submit(seedance, { ...body, provider }, provider === 'fal' ? { request_id: 'acc1' } : { id: 'acc1' });
    assert.deepEqual([result.status, result.billed], [502, 1], provider);
    assert.match(result.json.error, new RegExp(`\\(Task: bs_${provider}_seedance-2\\.5_acc1\\)`));
    // An unregistered id cannot be polled, so the answer stays the registry message.
    assert.equal(result.json.taskId, undefined, provider);
    assert.equal(result.savedTask, undefined, provider);
    assert.equal(result.usage.length, 1, provider);
    const { user_id, action, model, prompt } = result.usage[0].value;
    assert.deepEqual({ user_id, action, model, prompt }, { user_id: 'u1', action: 'video_generate', model: 'seedance-2.5-text-only', prompt: 'a fox' }, provider);
  }
});

test('an accepted H3 task that cannot be registered is still logged as usage', async () => {
  const result = await submit(h3, { prompt: 'a cat', mode: 'text_to_video', generationId: 'gen-1' }, { request_id: 'h3acc' });
  assert.deepEqual([result.status, result.billed], [500, 1]);
  assert.match(result.json.error, /\(Task: h3acc\)/);
  assert.equal(result.json.taskId, undefined);
  assert.equal(result.savedTask, undefined);
  assert.equal(result.usage.length, 1);
  const { user_id, action, model, prompt, estimated_cost } = result.usage[0].value;
  assert.deepEqual({ user_id, action, model, prompt }, { user_id: 'u1', action: 'video_generate', model: 'minimax-h3-text-to-video', prompt: 'a cat' });
  assert.ok(estimated_cost > 0);
});

test('other accepted fal videos that cannot be registered are logged under their own model', async () => {
  const result = await submit(h3, { videoModel: 'gemini-omni-1.2-flash', mode: 'text_to_video', prompt: 'Sailboat', resolution: '4K', aspectRatio: '16:9', duration: 12 }, { request_id: 'omni1' });
  assert.deepEqual([result.status, result.usage.length], [500, 1]);
  const { model, estimated_cost } = result.usage[0].value;
  assert.equal(model, 'gemini-omni-1.2-flash-text-to-video');
  assert.ok(estimated_cost > 0);
});
