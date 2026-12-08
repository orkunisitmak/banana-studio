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
    [machine({ gpus: nvidia(8) }), 'qwen2.5vl:7b'],
    [machine({ gpus: nvidia(12), ramGb: 32 }), 'gemma3:12b'],
    [machine({ gpus: nvidia(24), ramGb: 64 }), 'gemma3:27b'],
    [machine({ platform: 'darwin', arch: 'arm64', ramGb: 16 }), 'qwen2.5vl:7b'],
    [machine({ platform: 'darwin', arch: 'arm64', ramGb: 128 }), 'qwen2.5vl:72b'],
    [machine({ ramGb: 16 }), 'gemma3:4b'],
    [machine({ ramGb: 4 }), 'gemma3:1b'],
  ];
  for (const [hardware, expected] of cases) {
    const result = recommendTextModels(hardware);
    assert.equal(result.recommended, expected, JSON.stringify(hardware));
    assert.equal(result.models.filter(model => model.fit === 'recommended').length, 1);
  }
  assert.equal(recommendTextModels(machine({ ramGb: 1 })).recommended, null);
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
  assert.equal(fits['gemma3:12b'], 'slow');
  assert.equal(fits['qwen2.5vl:72b'], 'too-large');
  assert.ok(LOCAL_TEXT_CATALOG.every(model => /^[a-z0-9.]+:[a-z0-9]+$/.test(model.tag)));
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
