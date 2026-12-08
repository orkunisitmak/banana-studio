import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';
import { recommendTextModels, memoryBudget, extractJson, stripThinking, vendorFromName, LOCAL_TEXT_CATALOG } from '../src/lib/localModels/catalog.ts';
import { MODEL_ROUTES, resolveProvider, LOCAL_TEXT_MODEL_ID } from '../src/lib/providers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;

const machine = (extra) => ({ platform: 'win32', arch: 'x64', cpuModel: 'CPU', cpuCores: 8, ramGb: 16, gpus: [], ...extra });
const nvidia = (vramGb) => [{ name: 'NVIDIA GeForce RTX', vendor: 'nvidia', vramGb }];

test('recommendation follows the memory this computer can give a model', () => {
  const cases = [
    [machine({ gpus: nvidia(8) }), 'qwen3-vl:8b'],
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
  assert.ok(LOCAL_TEXT_CATALOG.every(model => /^[a-z0-9.-]+:[a-z0-9]+$/.test(model.tag)));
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
const textRequest = (extra = {}) => ({ method: 'POST', headers: {}, query: {}, [LOCAL_AUTH]: true, body: {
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
