import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';
import { recommendTextModels, memoryBudget, extractJson, stripThinking, vendorFromName, LOCAL_TEXT_CATALOG, alwaysThinks, instructBuild, sharesGraphicsMemory } from '../src/lib/localModels/catalog.ts';
import { MODEL_ROUTES, resolveProvider, LOCAL_TEXT_MODEL_ID } from '../src/lib/providers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;

const machine = (extra) => ({ platform: 'win32', arch: 'x64', cpuModel: 'CPU', cpuCores: 8, ramGb: 16, gpus: [], ...extra });
const nvidia = (vramGb) => [{ name: 'NVIDIA GeForce RTX', vendor: 'nvidia', vramGb }];

test('recommendation follows the memory this computer can give a model', () => {
  const cases = [
    [machine({ gpus: nvidia(8) }), 'qwen3-vl:8b-instruct'],
    [machine({ gpus: nvidia(12), ramGb: 32 }), 'qwen3.5:9b'],
    [machine({ gpus: nvidia(24), ramGb: 64 }), 'qwen3.5:27b'],
    [machine({ platform: 'darwin', arch: 'arm64', ramGb: 16 }), 'qwen3.5:9b'],
    [machine({ platform: 'darwin', arch: 'arm64', ramGb: 128 }), 'qwen3.5:27b'],
    [machine({ ramGb: 16 }), 'qwen3.5:4b'],
    [machine({ ramGb: 8 }), 'qwen3.5:2b'],
  ];
  for (const [hardware, expected] of cases) {
    const result = recommendTextModels(hardware);
    assert.equal(result.recommended, expected, JSON.stringify(hardware));
    assert.equal(result.models.filter(model => model.fit === 'recommended').length, 1);
  }
  assert.equal(recommendTextModels(machine({ ramGb: 4 })).recommended, null, 'too little memory for a useful director');
});

test('integrated graphics do not count as model memory', () => {
  const budget = memoryBudget(machine({ gpus: [{ name: 'Intel UHD Graphics', vendor: 'intel', vramGb: null }] }));
  assert.equal(budget.accelerator, 'cpu');
  assert.equal(memoryBudget(machine({ gpus: [{ name: 'AMD Radeon RX 7800 XT', vendor: 'amd', vramGb: 16 }] })).accelerator, 'gpu');
  assert.equal(vendorFromName('NVIDIA GeForce RTX 4070'), 'nvidia');
  assert.equal(vendorFromName('AMD Radeon RX 6600'), 'amd');
  assert.equal(vendorFromName('Intel(R) Iris(R) Xe Graphics'), 'intel');
});

test('a model that only fits with CPU offload is marked slow, never recommended over a fast one', () => {
  const result = recommendTextModels(machine({ gpus: nvidia(8), ramGb: 32 }));
  const fits = Object.fromEntries(result.models.map(model => [model.tag, model.fit]));
  assert.equal(fits['gemma4:12b'], 'slow');
  assert.equal(fits['qwen3.5:122b'], 'too-large');
  assert.ok(LOCAL_TEXT_CATALOG.every(model => /^[a-z0-9.-]+:[a-z0-9-]+$/.test(model.tag)));
});

test('reasoning tags and code fences are removed from local answers', () => {
  assert.equal(stripThinking('<think>plan</think>\nFinal prompt'), 'Final prompt');
  assert.equal(extractJson('Here you go:\n```json\n{"ideas":["a"]}\n```'), '{"ideas":["a"]}');
  assert.equal(extractJson('Sure! {"ideas":["a"]} Hope it helps.'), '{"ideas":["a"]}');
});

test('the local text model routes only to this computer and needs no key', () => {
  assert.deepEqual(MODEL_ROUTES[LOCAL_TEXT_MODEL_ID], ['local']);
  assert.equal(resolveProvider(LOCAL_TEXT_MODEL_ID, undefined, { local: true }), 'local');
  assert.throws(() => resolveProvider(LOCAL_TEXT_MODEL_ID, 'auto', { fal: true }), /Local models.*No API key/);
  assert.throws(() => resolveProvider(LOCAL_TEXT_MODEL_ID, 'local', {}), /Local models/);
  assert.throws(() => resolveProvider('claude-opus-5.5', 'local', { local: true }), /does not serve/);
});

async function loadRoute(entry) {
  const result = await build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external',
    plugins: [{ name: 'local-workspace', setup(b) {
      b.onResolve({ filter: /context\.mjs$/ }, () => ({ path: contextUrl, external: true }));
      b.onResolve({ filter: /\/auth\.(js|ts)$/ }, args => args.importer.includes(`${path.sep}desktop${path.sep}server${path.sep}`) ? undefined : { path: path.join(root, 'desktop/server/auth.mjs') });
    } }] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-local-models-'));
  const store = new LocalWorkspace(directory);
  setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  return store;
}
const response = () => {
  const res = { statusCode: 200, body: undefined, headers: {}, written: [] };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.write = chunk => { res.written.push(chunk); return true; };
  res.on = () => res; res.off = () => res;
  res.end = () => res;
  return res;
};
const textRequest = (extra = {}, headers = {}) => ({ method: 'POST', headers, query: {}, [LOCAL_AUTH]: true, body: {
  model: 'local-text', provider: 'local', usageContext: { action: 'enhance', prompt: 'draft' },
  contents: { parts: [{ text: 'A cat on a roof' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }, ...extra } });

test('local text requests go only to the loopback runtime, free and with schema-checked retries', async t => {
  const store = workspace(t);
  const { default: route } = await loadRoute('desktop/server/localText.mjs');
  const originalFetch = globalThis.fetch;
  const calls = [];
  let replies = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return Response.json(replies.shift()); };
  const previousRuntime = process.env.BANANA_RUNTIME;
  process.env.BANANA_RUNTIME = 'local';
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.LOCAL_TEXT_MODEL; if (previousRuntime === undefined) delete process.env.BANANA_RUNTIME; else process.env.BANANA_RUNTIME = previousRuntime; });

  // Without a selected local model nothing is sent.
  let res = response();
  await route(textRequest(), res);
  assert.equal(res.statusCode, 503);
  assert.equal(calls.length, 0);

  store.setting('localModels', { runtime: 'ollama', model: 'gemma3:1b', vision: false });
  process.env.LOCAL_TEXT_MODEL = 'gemma3:1b';
  replies = [{ message: { content: '<think>x</think>Rooftop cat at dusk' }, done_reason: 'stop', prompt_eval_count: 10, eval_count: 5 }];
  res = response();
  await route(textRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.text, 'Rooftop cat at dusk');
  assert.equal(res.body.usageMetadata.providerCost, 0);
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(calls[0].body.messages[1].images, undefined, 'a text-only model never receives image bytes');
  assert.match(calls[0].body.messages[0].content, /could not be shown/);

  // A vision model receives the reference; a broken Brainstorm shape is retried once.
  store.setting('localModels', { runtime: 'ollama', model: 'gemma3:4b', vision: true });
  replies = [{ message: { content: 'not json' }, done_reason: 'stop' }, { message: { content: '```json\n{"ideas":{"idea_1":"One","idea_2":"Two"}}\n```' }, done_reason: 'stop' }];
  calls.length = 0; res = response();
  await route(textRequest({ usageContext: { action: 'brainstorm', prompt: 'draft' }, brainstormCount: 2 }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual(JSON.parse(res.body.text), ['One', 'Two']);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.messages[1].images, ['AAAA']);
  assert.ok(calls[0].body.format?.properties?.ideas, 'the JSON schema is enforced by the runtime');

  // LM Studio uses its OpenAI-compatible endpoint on its own fixed port.
  store.setting('localModels', { runtime: 'lmstudio', model: 'google/gemma-3-12b', vision: true });
  replies = [{ choices: [{ message: { content: 'Done' }, finish_reason: 'stop' }] }];
  calls.length = 0; res = response();
  await route(textRequest(), res);
  assert.equal(res.body.text, 'Done');
  assert.equal(calls[0].url, 'http://127.0.0.1:1234/v1/chat/completions');
  assert.equal(calls[0].body.max_tokens, undefined);

  // Director steps are exact and capped; an answer cut at the cap is still returned for the app to trim.
  store.setting('localModels', { runtime: 'ollama', model: 'qwen3.5:4b', vision: true });
  replies = [{ message: { content: 'cat, cafe, cat, cafe' }, done_reason: 'length' }];
  calls.length = 0; res = response();
  await route(textRequest({ localStep: 'prompt' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0].body.options.num_predict, 700);
  replies = [{ message: { content: '{"english":"A cat"}' }, done_reason: 'stop' }];
  calls.length = 0; res = response();
  await route(textRequest({ localStep: 'brief' }), res);
  assert.equal(calls[0].body.options.temperature, 0);
  for (const bad of [{ localStep: 'run' }, { localStep: 'brief', usageContext: { action: 'brainstorm', prompt: 'x' } }]) {
    calls.length = 0; res = response();
    await route(textRequest(bad), res);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
  }
  replies = [{ message: { content: 'cut' }, done_reason: 'length' }];
  res = response();
  await route(textRequest(), res);
  assert.equal(res.statusCode, 502, 'ordinary requests still refuse a cut answer');
});

test('local text stays fast: thinking builds, context size, streaming and taking turns on the card', async t => {
  // Every Qwen3-VL tag without "instruct" is the thinking build and ignores think:false.
  for (const tag of ['qwen3-vl:8b', 'qwen3-vl:latest', 'qwen3-vl:4b-thinking', 'hf.co/unsloth/Qwen3-VL-8B-Thinking-GGUF:Q4_K_M']) assert.ok(alwaysThinks(tag), tag);
  for (const tag of ['qwen3-vl:8b-instruct', 'qwen3.5:9b', 'qwen2.5vl:7b', 'hf.co/unsloth/Qwen3.8-27B-GGUF:UD-IQ2_XXS']) assert.ok(!alwaysThinks(tag), tag);
  assert.equal(instructBuild('qwen3-vl:8b'), 'qwen3-vl:8b-instruct');
  assert.equal(instructBuild('qwen3-vl:latest'), 'qwen3-vl:8b-instruct');
  assert.equal(instructBuild('qwen3-vl:30b'), 'qwen3-vl:30b-a3b-instruct');
  assert.ok(LOCAL_TEXT_CATALOG.every(model => !alwaysThinks(model.tag)), 'nothing recommended always thinks');
  assert.ok(sharesGraphicsMemory(machine({ gpus: nvidia(8) })));
  assert.ok(!sharesGraphicsMemory(machine({ gpus: nvidia(24) })));
  assert.ok(!sharesGraphicsMemory(machine({ platform: 'darwin', arch: 'arm64', ramGb: 16 })));

  const store = workspace(t);
  const { default: route, contextFor, localTextWarm } = await loadRoute('desktop/server/localText.mjs');
  // The smallest context that fits, or the one already loaded when it is large enough.
  assert.equal(contextFor({ system: 'x'.repeat(1500), text: 'y'.repeat(3000), images: 0, output: 700 }), 4096);
  assert.equal(contextFor({ system: 'x'.repeat(1500), text: 'y'.repeat(3000), images: 2, output: 2048 }), 8192);
  assert.equal(contextFor({ system: 'x', text: 'y', images: 0, output: 700 }, 8192), 8192, 'no reload for a smaller request');
  assert.equal(contextFor({ system: 'x'.repeat(30000), text: '', images: 0, output: 700 }, 4096), 16384);

  const originalFetch = globalThis.fetch;
  const calls = [];
  let chat = [], loaded = [], queue = { queue_running: [], queue_pending: [] };
  const stream = events => new Response(events.map(event => JSON.stringify(event)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
  globalThis.fetch = async (url, init = {}) => {
    const address = String(url);
    calls.push({ url: address, body: init.body ? JSON.parse(init.body) : null });
    if (address.endsWith('/api/ps')) return Response.json({ models: loaded });
    if (address.endsWith('/queue')) return Response.json(queue);
    if (address.endsWith('/free') || address.endsWith('/api/generate')) return Response.json({});
    return stream(chat);
  };
  const saved = Object.fromEntries(['BANANA_RUNTIME', 'LOCAL_GPU_SHARED', 'LOCAL_COMFY_ORIGIN', 'LOCAL_TEXT_MODEL', 'LOCAL_TEXT_RUNTIME'].map(key => [key, process.env[key]]));
  Object.assign(process.env, { BANANA_RUNTIME: 'local', LOCAL_GPU_SHARED: '1', LOCAL_COMFY_ORIGIN: 'http://127.0.0.1:8188', LOCAL_TEXT_MODEL: 'qwen3-vl:8b' });
  t.after(() => { globalThis.fetch = originalFetch; for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });

  // A thinking build is refused at once, with the build to download instead.
  store.setting('localModels', { runtime: 'ollama', model: 'qwen3-vl:8b', vision: true, thinking: true });
  let res = response();
  await route(textRequest(), res);
  assert.equal(res.statusCode, 422);
  assert.match(res.body.error, /qwen3-vl:8b-instruct/);
  assert.ok(!calls.some(call => call.url.endsWith('/api/chat')));

  // Streamed: the prompt reaches the app as it is written; the model stays loaded;
  // an idle ComfyUI makes room on a shared card before the model loads.
  store.setting('localModels', { runtime: 'ollama', model: 'qwen3-vl:8b-instruct', vision: true, thinking: true });
  chat = [{ message: { content: 'A cat ' } }, { message: { content: 'on a roof' } }, { message: { content: '' }, done: true, done_reason: 'stop', eval_count: 4 }];
  calls.length = 0; res = response();
  await route(textRequest({ localStep: 'prompt' }, { accept: 'application/x-ndjson' }), res);
  const events = res.written.join('').trim().split('\n').map(line => JSON.parse(line));
  assert.ok(events.some(event => event.type === 'text' && event.text.startsWith('A cat')), 'the first piece is shown');
  assert.equal(events.at(-1).result.text, 'A cat on a roof');
  const request = calls.find(call => call.url.endsWith('/api/chat')).body;
  assert.equal(request.stream, true);
  assert.equal(request.keep_alive, '30m');
  assert.equal(request.options.num_ctx, 4096);
  assert.equal(request.think, false);
  assert.ok(calls.some(call => call.url === 'http://127.0.0.1:8188/free' && call.body.unload_models === true && !call.body.free_memory), 'models move to memory, the cache stays');

  // Already on the card: no ComfyUI call, and its context size is kept.
  loaded = [{ name: 'qwen3-vl:8b-instruct', size: 100, size_vram: 100, context_length: 8192 }];
  chat = [{ message: { content: 'Done' }, done: true, done_reason: 'stop' }];
  calls.length = 0; res = response();
  await route(textRequest({ localStep: 'prompt' }), res);
  assert.equal(res.statusCode, 200);
  assert.ok(!calls.some(call => call.url.includes('8188')));
  assert.equal(calls.find(call => call.url.endsWith('/api/chat')).body.options.num_ctx, 8192);

  // A model that thinks anyway is stopped early instead of thinking to the limit.
  loaded = [];
  chat = Array.from({ length: 40 }, () => ({ message: { content: '', thinking: 'Let me think about the scene. ' } }));
  res = response();
  await route(textRequest({ localStep: 'prompt' }), res);
  assert.equal(res.statusCode, 422);
  assert.match(res.body.error, /always thinks/);

  // A busy ComfyUI is never interrupted.
  queue = { queue_running: [[0, 'job']], queue_pending: [] };
  chat = [{ message: { content: 'Done' }, done: true, done_reason: 'stop' }];
  calls.length = 0; res = response();
  await route(textRequest({ localStep: 'prompt' }), res);
  assert.ok(!calls.some(call => call.url.endsWith('/free')));

  // Warm-up loads the model ahead of use.
  queue = { queue_running: [], queue_pending: [] };
  calls.length = 0; res = response();
  await localTextWarm({ method: 'POST', headers: {}, [LOCAL_AUTH]: true, body: {} }, res);
  assert.deepEqual(res.body, { warm: true });
  const warm = calls.find(call => call.url.endsWith('/api/generate')).body;
  assert.equal(warm.model, 'qwen3-vl:8b-instruct');
  assert.equal(warm.keep_alive, '30m');

  // Before ComfyUI runs, the text model leaves the shared card.
  const { queueComfyPrompt } = await loadRoute('api/_lib/comfyui.ts');
  Object.assign(process.env, { LOCAL_TEXT_MODEL: 'qwen3-vl:8b-instruct', LOCAL_TEXT_RUNTIME: 'ollama' });
  loaded = [{ name: 'qwen3-vl:8b-instruct', size: 100, size_vram: 100 }];
  calls.length = 0;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/api/ps')) return Response.json({ models: loaded });
    if (String(url).endsWith('/prompt')) return Response.json({ prompt_id: 'p1' });
    return Response.json({});
  };
  assert.equal(await queueComfyPrompt('http://127.0.0.1:8188', {}), 'p1');
  const unload = calls.findIndex(call => call.url.endsWith('/api/generate') && call.body.keep_alive === 0);
  assert.ok(unload >= 0 && unload < calls.findIndex(call => call.url.endsWith('/prompt')), 'the text model unloads first');
});

test('only catalog models can be downloaded and a saved model must be installed', async t => {
  workspace(t);
  const { localPullRoute, localConfigRoute, readLocalConfig } = await loadRoute('desktop/server/localModels.mjs');
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    if (String(url).endsWith('/api/tags')) return Response.json({ models: [{ name: 'gemma3:4b', size: 3.3 * 1024 ** 3 }] });
    if (String(url).endsWith('/api/show')) return Response.json({ capabilities: ['completion', 'vision'] });
    return new Response('', { status: 404 });
  };
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.LOCAL_TEXT_MODEL; });

  let res = response();
  await localPullRoute({ method: 'POST', headers: {}, body: { model: 'evil/model:latest' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(urls.length, 0);

  res = response();
  await localConfigRoute({ method: 'POST', headers: {}, body: { runtime: 'ollama', model: 'gemma3:27b' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 404);

  res = response();
  await localConfigRoute({ method: 'POST', headers: {}, body: { runtime: 'ollama', model: 'gemma3:4b' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(readLocalConfig(), { runtime: 'ollama', model: 'gemma3:4b', vision: true });
  assert.equal(process.env.LOCAL_TEXT_MODEL, 'gemma3:4b');
  assert.ok(urls.every(url => url.startsWith('http://127.0.0.1:')), 'only loopback runtimes are contacted');

  res = response();
  await localConfigRoute({ method: 'POST', headers: {}, body: { runtime: 'remote', model: 'x' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 400);
});

test('a model Ollama lists but cannot open is flagged and cannot be chosen', async t => {
  workspace(t);
  const { localConfigRoute, localSystemRoute } = await loadRoute('desktop/server/localModels.mjs');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/api/tags')) return Response.json({ models: [{ name: 'llama3.1:8b', size: 4.6 * 1024 ** 3 }, { name: 'gemma3:4b', size: 3.3 * 1024 ** 3 }] });
    if (String(url).endsWith('/api/show')) return JSON.parse(init.body).model === 'llama3.1:8b' ? Response.json({ error: "model 'llama3.1:8b' not found" }, { status: 404 }) : Response.json({ capabilities: ['vision'] });
    throw new Error('offline');
  };
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.LOCAL_TEXT_MODEL; });

  let res = response();
  await localSystemRoute({ method: 'GET', headers: {}, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.runtimes.ollama.models.map(model => [model.id, !!model.missing]), [['llama3.1:8b', true], ['gemma3:4b', false]]);
  assert.equal(typeof res.body.diskFreeGb, 'number', 'the download list can say how much space is free');

  res = response();
  await localConfigRoute({ method: 'POST', headers: {}, body: { runtime: 'ollama', model: 'llama3.1:8b' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /files are missing/);
});

test('a text download runs in the background, reports progress, can be cancelled and the model deleted', async t => {
  workspace(t);
  const { localPullRoute, localDownloadsRoute, readLocalConfig } = await loadRoute('desktop/server/localModels.mjs');
  const originalFetch = globalThis.fetch;
  const deleted = [];
  let installed = [], release, hang = false;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith('/api/version')) return Response.json({ version: '0.12.0' });
    if (target.endsWith('/api/tags')) return Response.json({ models: installed.map(name => ({ name, size: 3.3 * 1024 ** 3 })) });
    if (target.endsWith('/api/show')) return Response.json({ capabilities: ['vision'] });
    if (target.endsWith('/api/delete')) { deleted.push(JSON.parse(init.body).model); installed = []; return new Response(''); }
    if (target.endsWith('/api/pull')) {
      const lines = [{ status: 'pulling manifest' }, { status: 'pulling a', digest: 'a', total: 300, completed: 300 }, { status: 'pulling b', digest: 'b', total: 100, completed: 50 }];
      const body = new ReadableStream({ async start(controller) {
        for (const line of lines) controller.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n'));
        if (hang) {
          await new Promise(resolve => { release = resolve; init.signal.addEventListener('abort', resolve); });
          controller.error(new DOMException('aborted', 'AbortError'));
          return;
        }
        installed = ['qwen3.5:4b'];
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ status: 'success' }) + '\n'));
        controller.close();
      } });
      return new Response(body);
    }
    throw new Error(`unexpected ${target}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; delete process.env.LOCAL_TEXT_MODEL; });
  const request = body => ({ method: 'POST', headers: {}, body, [LOCAL_AUTH]: true });
  const list = async () => { const res = response(); await localDownloadsRoute({ method: 'GET', headers: {}, [LOCAL_AUTH]: true }, res); return res.body.downloads; };
  const settle = async state => { for (let i = 0; i < 100; i++) { const job = (await list())[0]; if (job?.state === state) return job; await new Promise(resolve => setTimeout(resolve, 10)); } assert.fail(`never reached ${state}`); };

  let res = response();
  await localPullRoute(request({ model: 'qwen3.5:4b' }), res);
  assert.equal(res.statusCode, 202, 'the request returns at once; the download continues on the server');
  const done = await settle('done');
  assert.deepEqual([done.key, done.completed, done.total], ['text:qwen3.5:4b', 400, 400]);
  assert.deepEqual(readLocalConfig(), { runtime: 'ollama', model: 'qwen3.5:4b', vision: true }, 'the first text model is selected when it finishes');

  res = response();
  await localDownloadsRoute(request({ action: 'delete', type: 'text', model: 'qwen3.5:4b' }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(deleted, ['qwen3.5:4b']);
  assert.equal(readLocalConfig(), null, 'deleting the model in use clears the selection');

  hang = true;
  res = response();
  await localPullRoute(request({ model: 'qwen3.5:4b' }), res);
  const running = await settle('downloading');
  for (let i = 0; i < 100 && !release; i++) await new Promise(resolve => setTimeout(resolve, 10));
  res = response();
  await localPullRoute(request({ model: 'gemma4:12b' }), res);
  assert.equal(res.statusCode, 409, 'one text download at a time');
  res = response();
  await localDownloadsRoute(request({ action: 'cancel', key: running.key }), res);
  assert.equal((await settle('cancelled')).error, '');
  res = response();
  await localDownloadsRoute(request({ action: 'delete', type: 'text', model: 'not-installed' }), res);
  assert.equal(res.statusCode, 404);
});

test('deleting a ComfyUI model removes only its catalog files', async t => {
  workspace(t);
  const { localDownloadsRoute } = await loadRoute('desktop/server/localModels.mjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-comfy-delete-'));
  const checkpoints = path.join(directory, 'checkpoints');
  fs.mkdirSync(checkpoints);
  fs.writeFileSync(path.join(checkpoints, 'sd_xl_base_1.0.safetensors'), 'x');
  fs.writeFileSync(path.join(checkpoints, 'my-own-model.safetensors'), 'x');
  const originalFetch = globalThis.fetch;
  const freed = [];
  globalThis.fetch = async url => {
    const target = String(url);
    if (!target.startsWith('http://127.0.0.1:8188')) throw new Error('offline');
    if (target.endsWith('/system_stats')) return Response.json({ system: { comfyui_version: '0.47.0' }, devices: [] });
    if (target.endsWith('/models/checkpoints')) return Response.json(fs.readdirSync(checkpoints));
    if (target.includes('/models/')) return Response.json([]);
    if (target.endsWith('/internal/folder_paths')) return Response.json({ checkpoints: [[checkpoints, 'checkpoints']] });
    if (target.endsWith('/free')) { freed.push(target); return new Response(''); }
    throw new Error(`unexpected ${target}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; fs.rmSync(directory, { recursive: true, force: true }); });
  const res = response();
  await localDownloadsRoute({ method: 'POST', headers: {}, body: { action: 'delete', type: 'comfy', model: 'sdxl' }, [LOCAL_AUTH]: true }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(fs.readdirSync(checkpoints), ['my-own-model.safetensors']);
  assert.equal(freed.length, 1, 'ComfyUI is asked to unload models first');
});

test('engines are found in the app folder or a chosen ComfyUI folder, and only app-started engines can be stopped', async t => {
  const store = workspace(t);
  const { localRuntimesRoute } = await loadRoute('desktop/server/localRuntimes.mjs');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const call = async (method, body) => { const res = response(); await localRuntimesRoute({ method, headers: {}, body, [LOCAL_AUTH]: true }, res); return res; };
  const windows = process.platform === 'win32';

  let res = await call('GET');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body.runtimes), ['ollama', 'comfyui']);
  assert.ok(['not-installed', 'stopped'].includes(res.body.runtimes.ollama.status), 'nothing runs, so nothing is reported running');
  assert.ok(Array.isArray(res.body.downloads));

  const managed = path.join(store.directory, 'runtimes', 'ollama', 'nested');
  fs.mkdirSync(managed, { recursive: true });
  fs.writeFileSync(path.join(managed, windows ? 'ollama.exe' : 'ollama'), '');
  res = await call('GET');
  assert.deepEqual([res.body.runtimes.ollama.status, res.body.runtimes.ollama.source], ['stopped', 'managed'], 'an installed copy is found even one folder deeper');

  res = await call('POST', { action: 'folder', runtime: 'comfyui', value: store.directory });
  assert.equal(res.statusCode, 400, 'a folder without ComfyUI is refused');
  const portable = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-portable-'));
  t.after(() => fs.rmSync(portable, { recursive: true, force: true }));
  fs.mkdirSync(path.join(portable, 'python_embeded')); fs.mkdirSync(path.join(portable, 'ComfyUI'));
  fs.writeFileSync(path.join(portable, 'python_embeded', windows ? 'python.exe' : 'python'), '');
  fs.writeFileSync(path.join(portable, 'ComfyUI', 'main.py'), '');
  res = await call('POST', { action: 'folder', runtime: 'comfyui', value: `"${portable}"` });
  assert.equal(res.statusCode, 200);
  res = await call('GET');
  assert.deepEqual([res.body.runtimes.comfyui.source, res.body.runtimes.comfyui.folder, res.body.runtimes.comfyui.autoStart], ['folder', path.resolve(portable), true]);

  res = await call('POST', { action: 'stop', runtime: 'ollama' });
  assert.equal(res.statusCode, 409, 'an engine this app did not start is left alone');
  res = await call('POST', { action: 'start', runtime: 'remote' });
  assert.equal(res.statusCode, 400);
});

test('every local change is announced once, and the first look is silent', async () => {
  const { describeChanges } = await import('../src/lib/localModels/localActivity.ts');
  const runtime = (id, status, extra = {}) => ({ id, label: id === 'ollama' ? 'Ollama' : 'ComfyUI', status, error: '', ...extra });
  const job = (state, extra = {}) => ({ key: 'comfy:sdxl', type: 'comfy', id: 'sdxl', label: 'Stable Diffusion XL', state, error: '', ...extra });
  const before = { downloads: [job('downloading')], runtimes: { ollama: runtime('ollama', 'starting'), comfyui: runtime('comfyui', 'running') } };
  const after = { downloads: [job('done'), { ...job('downloading'), key: 'runtime:ollama', type: 'runtime', label: 'Ollama' }],
    runtimes: { ollama: runtime('ollama', 'running'), comfyui: runtime('comfyui', 'failed', { error: 'out of memory' }) } };
  assert.deepEqual(describeChanges(before, after).map(notice => [notice.type, notice.title]), [
    ['success', 'Stable Diffusion XL installed'],
    ['info', 'Installing Ollama engine'],
    ['success', 'Ollama is running'],
    ['error', 'ComfyUI stopped unexpectedly'],
  ]);
  assert.deepEqual(describeChanges(after, after), []);
});

test('engines get an allowlisted environment, so provider keys never reach them', async t => {
  const { engineEnv, TOOLS } = await import('../desktop/server/systemTools.mjs');
  process.env.FAL_KEY = 'secret-fal'; process.env.OPENAI_API_KEY = 'secret-openai';
  t.after(() => { delete process.env.FAL_KEY; delete process.env.OPENAI_API_KEY; });
  const env = engineEnv({ OLLAMA_HOST: '127.0.0.1:11434' });
  assert.equal(env.FAL_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.ok(!Object.values(env).some(value => String(value).startsWith('secret-')));
  assert.equal(env.OLLAMA_HOST, '127.0.0.1:11434');
  assert.ok(env.PATH, 'engines still get a PATH when the app started this server without one');
  for (const tool of Object.values(TOOLS)) assert.ok(path.isAbsolute(tool), `${tool} is called by absolute path`);
});

test('text features fall back to the local text model when the saved model cannot run', async () => {
  const { pickTextModel } = await import('../src/lib/providers.ts');
  const saved = 'gemini-4-hydrogen';
  assert.equal(pickTextModel(saved, {}, { local: true }), 'local-text');
  assert.equal(pickTextModel(saved, {}, { fal: true, local: true }), saved);
  assert.equal(pickTextModel(saved, {}, {}), saved);
  assert.equal(pickTextModel(saved, { 'local-text': 'off' }, { local: true }), saved);
});

test('Enhance and the prompt warm-up fall back to the local text model when the saved model has no key', () => {
  const service = fs.readFileSync(path.join(root, 'src/services/geminiService.ts'), 'utf8');
  const controls = fs.readFileSync(path.join(root, 'src/components/Controls.tsx'), 'utf8');
  // A caller that already picked a model (the Enhance button does) still gets the fallback.
  assert.match(service, /if \(options\.model && options\.reasoningEffort && options\.thinkingLevel\) return \{ \.\.\.options, model: await usableTextModel\(options\.model, options\.signal\) \};/);
  assert.match(controls, /model: await usableTextModel\(preferences\.model\)/, 'the Enhance label names the model that runs');
  assert.match(controls, /usesLocalText\(config\.mode === 'video' \? 'video_enhance' : 'enhance'\)/, 'focusing the prompt warms the local model when Enhance will use it');
});
