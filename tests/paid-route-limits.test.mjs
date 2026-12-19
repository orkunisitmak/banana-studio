import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Real routes and the real admission guard over a fake ledger. Only auth, the
// task registry, usage records and the provider's HTTP endpoint are faked.
const stubs = {
  auth: `export const applyCors=()=>{};export const requireUser=async()=>({id:"u1"});export const createUserScopedClient=()=>({rpc:name=>name==='get_spending_status'?Promise.resolve(globalThis.__spending(name)):{abortSignal:async()=>name==='get_provider_preferences'?{data:globalThis.__prefs,error:null}:{error:'Unknown RPC'}},from:()=>({insert:()=>({abortSignal:async()=>({error:null})})})});
export const createServiceRoleClient=()=>process.env.SUPABASE_SERVICE_ROLE_KEY?{rpc:(name,args)=>({abortSignal:async()=>globalThis.__ledger(name,args)})}:null;`,
  providerTasks: `export const prepareTaskRegistry=async()=>globalThis.__registry;export const registerProviderTask=async()=>{};export const requireProviderTask=async()=>true;export const isGenerationId=v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(v);export const requireSavedVideo=async()=>true;export const saveGenerationTask=async()=>true;`,
  h3Usage: 'export const recordH3Usage=async()=>{};',
  falBillingCosts: 'export const fetchFalRequestCosts=async()=>null;',
  imageStorage: 'export const signedMediaUrl=async()=>"https://signed";',
};
const root = fileURLToPath(new URL('..', import.meta.url));
const load = async entry => {
  const out = await build({
    entryPoints: [entry], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /(^|\/)(auth|providerTasks|h3Usage|falBillingCosts|imageStorage)\.js$/ }, a => ({ path: a.path.match(/(\w+)\.js$/)[1], namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, a => (a.path.startsWith('node:') ? undefined : { path: import.meta.resolve(a.path), external: true }));
    } }],
  });
  return (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
};

const seedance = { videoModel: 'seedance-2.5', mode: 'text_only', prompt: 'hi', duration: 5, quality: '720p', aspectRatio: '16:9' };
const ROUTES = [
  { name: 'fal image', entry: 'api/fal-image-generate.ts', kind: 'image', model:'gemini-3-pro-image-preview', pin:'fal', body: { endpoint: 'fal-ai/nano-banana-pro', input: { prompt: 'a cat' } } },
  { name: 'Seedream', entry:'api/fal-image-generate.ts', kind:'image', model:'seedream-5.5', pin:'fal', body:{endpoint:'bytedance/seedream/v5.5/text-to-image',input:{prompt:'a cat'}} },
  { name: 'fal video scale', entry: 'api/fal-video-scale.ts', kind: 'image', model:'seedance-2.5', pin:'evolink', body: { videoUrl: 'https://example.com/a.mp4', width: 640, height: 360 } },
  { name: 'MiniMax H3 video', entry: 'api/fal-h3-video.ts', kind: 'image', model:'minimax-h3', pin:'fal', body: { prompt: 'a cat', mode: 'text_to_video' } },
  { name: 'Omni video', entry:'api/fal-h3-video.ts', kind:'image', pin:'fal', body:{videoModel:'gemini-omni-1.2-flash',mode:'text_to_video',prompt:'a cat',duration:5,aspectRatio:'16:9',resolution:'720p'} },
  { name: 'Happy Wan video', entry:'api/fal-h3-video.ts', kind:'image', pin:'fal', body:{videoModel:'happy-wan',mode:'text_to_video',prompt:'a cat',duration:5,aspectRatio:'16:9',resolution:'1080p',audio:true,enableSafetyChecker:true} },
  { name: 'H3 on EvoLink', entry:'api/evolink-generate.ts', kind:'image', pin:'evolink', body:{videoModel:'minimax-h3',mode:'text_only',prompt:'a cat'} },
  { name: 'MAGI-2', entry:'api/evolink-generate.ts', kind:'image', pin:'evolink', body:{videoModel:'magi-2',mode:'text_only',prompt:'a cat'} },
  { name: 'EvoLink video', entry: 'api/evolink-generate.ts', kind: 'image', pin:'evolink', body: { mode: 'text_only', prompt: 'hi', duration: 5, quality: '720p', videoModel: 'seedance-2.5' } },
  { name: 'Seedance on fal', entry: 'api/seedance-video.ts', kind: 'image', body: { ...seedance, provider: 'fal' } },
  { name: 'Seedance on OpenRouter', entry: 'api/seedance-video.ts', kind: 'image', body: { ...seedance, provider: 'openrouter' } },
  { name: 'Seedance on EvoLink', entry: 'api/seedance-video.ts', kind: 'image', body: { ...seedance, provider: 'evolink' } },
  { name: 'Gemini text', entry: 'api/gemini-generate.ts', kind: 'text', pin:'gemini', body: { model: 'gemini-4-hydrogen', contents: { parts: [{ text: 'hi' }] } } },
  { name: 'Gemini text on fal', entry: 'api/gemini-generate.ts', kind: 'text', model:'gemini-4-hydrogen', pin:'fal', body: { model: 'gemini-4-hydrogen', contents: { parts: [{ text: 'hi' }] } } },
  { name: 'Gemini text on OpenRouter', entry: 'api/gemini-generate.ts', kind: 'text', model:'gemini-4-hydrogen', pin:'openrouter', body: { model: 'gemini-4-hydrogen', contents: { parts: [{ text: 'hi' }] } } },
  { name: 'Gemini text on EvoLink', entry: 'api/gemini-generate.ts', kind: 'text', model:'gemini-4-hydrogen', pin:'evolink', body: { model: 'gemini-4-hydrogen', contents: { parts: [{ text: 'hi' }] } } },
  { name: 'OpenAI text', entry: 'api/openai-text-generate.ts', kind: 'text', model:'gpt-6.2-sol', pin:'openai', body: { model: 'gpt-6.2-sol', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'Responses text on EvoLink', entry: 'api/openai-text-generate.ts', kind: 'text', model:'gpt-6.2-sol', pin:'evolink', body: { model: 'gpt-6.2-sol', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'OpenRouter text', entry: 'api/openrouter-text-generate.ts', kind: 'text', model:'claude-opus-5.5', pin:'openrouter', body: { model: 'claude-opus-5.5', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'OpenRouter text on fal', entry: 'api/openrouter-text-generate.ts', kind: 'text', model:'gpt-6.2-sol', pin:'fal', body: { model: 'gpt-6.2-sol', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'OpenRouter text on EvoLink', entry: 'api/openrouter-text-generate.ts', kind: 'text', model:'claude-opus-5.5', pin:'evolink', body: { model: 'claude-opus-5.5', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'Anthropic text', entry: 'api/anthropic-text-generate.ts', kind: 'text', model:'claude-opus-5.5', pin:'anthropic', body: { model: 'claude-opus-5.5', contents: { parts: [{ text: 'hi' }] }, usageContext: { action: 'enhance', prompt: 'hi' } } },
  { name: 'Gemini image', entry: 'api/gemini-generate.ts', kind: 'image', pin:'gemini', body: { model: 'gemini-3-pro-image-preview', contents: { parts: [{ text: 'hi' }] } } },
  { name: 'Gemini Nano Banana 2.1', entry: 'api/gemini-generate.ts', kind: 'image', pin:'gemini', body: { model: 'gemini-nano-banana-2.1', contents: { parts: [{ text: 'hi' }] } } },
].filter(route => existsSync(new URL(`../${route.entry}`, import.meta.url)));
const handlers = new Map();
for (const route of ROUTES) if (!handlers.has(route.entry)) handlers.set(route.entry, await load(route.entry));

const token = `h.${Buffer.from(JSON.stringify({ session_id: '00000000-0000-4000-8000-000000000001' })).toString('base64url')}.s`;
const json = body => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_1', 'request-id': 'req_1' } });
const sse = () => {
  const events = [
    ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } }],
    ['message_stop', { type: 'message_stop' }],
  ];
  return new Response(events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': 'req_1', 'x-request-id': 'req_1' } });
};
const accepted = (url) => {
  const target = String(url);
  if (target.includes('api.anthropic.com')) return sse();
  if (target.includes('/v1/responses')) return json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'ok' }] }], usage: { input_tokens: 10, output_tokens: 2 } });
  if (target.includes('/v1/messages')) return json({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 10, output_tokens: 2 } });
  if (target.includes('/chat/completions')) return json({ id: 'chat_1', choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.01 } });
  return json({ request_id: 'r1', id: 't1', candidates: [] });
};
const refused = () => new Response(JSON.stringify({ error: { message: 'no' } }), { status: 400, headers: { 'content-type': 'application/json' } });

// Sends one POST and reports the response, the provider calls and the ledger calls.
const post = async (route, { allowed = true, reason = 'daily', provider = accepted, headers = { authorization: `Bearer ${token}` }, env = {}, registry, choice = route.pin ?? route.body.provider, spending = { blocked: false, spentUsd: 0, limitUsd: null } } = {}) => {
  const ledger = [], writes = [];
  const write = table => async row => { writes.push({table,row}); return { error:null }; };
  globalThis.__spending = name => { ledger.push({ name }); return { data: spending, error: null }; };
  globalThis.__registry = registry ?? { from: table => ({ insert:write(table),upsert:write(table) }) };
  globalThis.__prefs = { [route.model ?? route.body.model ?? route.body.videoModel]: choice };
  globalThis.__ledger = (name, args) => {
    ledger.push({ name, ...args });
    return { data: name === 'start_openai_request' ? { allowed, reason, retry_after: 3600 } : null, error: null };
  };
  const names = { FAL_KEY: 'k', OPENAI_API_KEY: 'k', EVOLINK_API_KEY: 'k', OPENROUTER_API_KEY: 'k', GEMINI_API_KEY: 'k', ANTHROPIC_API_KEY: 'k', SUPABASE_SERVICE_ROLE_KEY: 'k', ...env };
  const saved = Object.fromEntries(Object.keys(names).map(name => [name, process.env[name]]));
  const savedFetch = globalThis.fetch;
  const calls = [];
  Object.assign(process.env, names);
  globalThis.fetch = async (url, init) => { calls.push(url); return provider(url, init); };
  const res = { statusCode: 200, headers: {}, status(code) { res.statusCode = code; return res; }, json(body) { res.body = body; return res; }, end() { return res; }, write() {}, on() {}, off() {}, setHeader(name, value) { res.headers[name] = value; } };
  try {
    await handlers.get(route.entry)({ method: 'POST', headers, query: {}, body: route.body }, res);
  } finally {
    globalThis.fetch = savedFetch;
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  return { res, calls, writes, started: ledger.filter(row => row.name === 'start_openai_request'), finished: ledger.filter(row => row.name === 'finish_openai_request') };
};

for (const route of ROUTES) {
  test(`${route.name}: Off stops new charges even on a direct API request`, async () => {
    const { res, calls, started, writes } = await post(route,{choice:'off'});
    assert.equal(res.statusCode,403,JSON.stringify(res.body));
    assert.match(res.body.error,/turned off/);
    assert.deepEqual(calls,[]); assert.deepEqual(started,[]); assert.deepEqual(writes,[]);
  });
  test(`${route.name}: an exhausted limit stops the request before the provider`, async () => {
    for (const reason of ['daily', 'rate']) {
      const { res, calls, started, finished } = await post(route, { allowed: false, reason });
      assert.equal(res.statusCode, 429);
      assert.equal(res.headers['Retry-After'], '3600');
      assert.equal(calls.length, 0);
      assert.equal(started.length, 1);
      assert.equal(finished.length, 0);
    }
  });

  test(`${route.name}: a reached monthly spending limit stops the request before the ledger and the provider`, async () => {
    const { res, calls, started } = await post(route, { spending: { blocked: true, spentUsd: 12, limitUsd: 10, unknownCostRequests: 0 } });
    assert.equal(res.statusCode, 402);
    assert.equal(res.body.code, 'SPENDING_LIMIT');
    assert.equal(calls.length, 0);
    assert.equal(started.length, 0);
  });

  test(`${route.name}: a request under the limit is admitted once, sent once and settled`, async () => {
    const { res, calls, started, finished } = await post(route);
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(calls.length, 1);
    assert.equal(started.length, 1);
    assert.equal(started[0].p_kind, route.kind);
    assert.equal(started[0].p_user_id, 'u1');
    assert.ok(typeof started[0].p_provider === 'string' && started[0].p_provider.length > 0, 'admission records the provider');
    assert.deepEqual(finished.map(row => row.p_outcome), ['completed']);
  });

  test(`${route.name}: a provider refusal settles the ledger as failed`, async () => {
    const { res, calls, finished } = await post(route, { provider: refused });
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 1);
    assert.deepEqual(finished.map(row => [row.p_outcome, row.p_provider_status]), [['failed', 400]]);
  });

  test(`${route.name}: a lost connection settles the ledger as failed`, async () => {
    const { calls, finished } = await post(route, { provider: () => { throw new Error('socket hang up'); } });
    assert.ok(calls.length >= 1);
    assert.deepEqual(finished.map(row => row.p_outcome), ['failed']);
  });

  test(`${route.name}: no provider request without a session or a working ledger`, async () => {
    const anonymous = await post(route, { headers: {} });
    assert.equal(anonymous.res.statusCode, 401);
    assert.equal(anonymous.calls.length, 0);
    const unprotected = await post(route, { env: { SUPABASE_SERVICE_ROLE_KEY: '' } });
    assert.equal(unprotected.res.statusCode, 503);
    assert.equal(unprotected.calls.length, 0);
  });

  test(`${route.name}: the OpenAI and OpenRouter switches do not close this route`, async () => {
    if (/OpenAI|OpenRouter|Anthropic/.test(route.name)) return;
    const { res, calls } = await post(route, { env: { OPENAI_ENABLED: 'false', OPENROUTER_ENABLED: 'false', VERCEL_ENV: 'preview' } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(calls.length, 1);
  });
}

test('EvoLink cannot start paid fal video scaling with a disabled fal key', async () => {
  const route = ROUTES.find(route => route.name === 'fal video scale');
  const {res,calls,started,writes} = await post(route,{env:{FAL_ENABLED:'false'}});
  assert.equal(res.statusCode,503);
  assert.equal(res.body.code,'PROVIDER_ADMISSION_REJECTED');
  assert.equal(res.body.providerRequestSent,false);
  assert.deepEqual(calls,[]); assert.deepEqual(started,[]); assert.deepEqual(writes,[]);
});

const savedVideo = (updates, row = { id: 'g1', user_id: 'u1', type: 'video', status: 'pending', task_id: null, metadata: {} }) => ({ from: () => ({
  select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }),
  update: values => {
    const predicates = [];
    const chain = {
      eq(key,value) { predicates.push(() => key === 'metadata' ? JSON.stringify(row[key]) === value : row[key] === value); return chain; },
      is(key,value) { assert.equal(value,null); predicates.push(() => row[key] == null); return chain; },
      select() { return chain; },
      async maybeSingle() {
        if (!predicates.every(matches => matches())) return {data:null,error:null};
        updates.push(values); Object.assign(row,values);
        return {data:{id:row.id},error:null};
      },
    };
    return chain;
  },
}) });
const h3 = { name: 'saved H3', entry: 'api/fal-h3-video.ts', model:'minimax-h3', pin:'fal', body: { prompt: 'a cat', mode: 'text_to_video', generationId: 'g1' } };

test('saved H3 video: the limit leaves it unclaimed, so it can be submitted later', async () => {
  const updates = [];
  const { res, calls } = await post(h3, { allowed: false, registry: savedVideo(updates) });
  assert.equal(res.statusCode, 429);
  assert.equal(calls.length, 0);
  assert.deepEqual(updates, []);
});

test('saved H3 video: an already submitted one takes no limit slot', async () => {
  const updates = [];
  const { res, calls, started } = await post(h3, { choice:'off', registry: savedVideo(updates, { id: 'g1', user_id: 'u1', type: 'video', status: 'processing', task_id: 'r0', metadata: {} }) });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.taskId, 'r0');
  assert.equal(calls.length, 0);
  assert.equal(started.length, 0);
});

test('saved H3 video: admitted, claimed and sent once', async () => {
  const updates = [];
  const registry = savedVideo(updates);
  const { res, calls, started, finished } = await post(h3, { registry });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(calls.length, 1);
  assert.equal(started.length, 1);
  assert.deepEqual(finished.map(row => row.p_outcome), ['completed']);
  assert.equal(updates[0].status, 'processing');
  const recovered = await post(h3,{registry,choice:'off'});
  assert.equal(recovered.res.statusCode,200);
  assert.equal(recovered.res.body.taskId,'r1');
  assert.equal(recovered.calls.length,0);
  assert.equal(recovered.started.length,0);
});
