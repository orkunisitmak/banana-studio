import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { MODEL_ROUTES, PROVIDER_LABELS, modelRoutes, resolveProvider } from '../src/lib/providers.ts';
import { getAntigravityNanoBanana3Error } from '../src/lib/images/antigravityNanoBanana3.ts';
import {
  buildAntigravityEnv, parseDataUrlImage, runAntigravityImage, runAntigravityText,
} from '../desktop/server/antigravity.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';

function fakeAgySource({ logFile, behavior }) {
  return `
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
const logFile = ${JSON.stringify(logFile)};
const behavior = ${JSON.stringify(behavior)};
const log = value => fs.appendFileSync(logFile, JSON.stringify(value) + '\\n');
const args = process.argv.slice(2);
const dirIndex = args.indexOf('--gemini-dir');
const geminiDir = dirIndex >= 0 ? args[dirIndex + 1] : '';
log({
  event: 'start', args, cwd: process.cwd(), geminiDir, geminiDirExists: fs.existsSync(geminiDir),
  envKeys: Object.keys(process.env),
  secretEnv: Object.fromEntries(Object.entries(process.env).filter(([key]) => /(KEY|TOKEN|SECRET|PASSWORD)/i.test(key)))
});
if (behavior.marker && geminiDir) {
  fs.mkdirSync(geminiDir, { recursive: true });
  fs.writeFileSync(path.join(geminiDir, 'marker.txt'), 'marker');
}
if (behavior.marker) fs.writeFileSync(path.join(process.cwd(), 'marker.txt'), 'marker');
const send = value => process.stdout.write(JSON.stringify(value) + '\\n');
let permissionResolved;
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('close', () => { log({ event: 'stdin-close' }); setTimeout(() => process.exit(0), 10); });
rl.on('line', line => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  log({
    event: 'message', method: message.method, id: message.id,
    params: message.method === 'session/prompt'
      ? { sessionId: message.params?.sessionId, model: message.params?.model,
          prompt: message.params?.prompt?.map(block => block.type === 'image'
            ? { type: 'image', mimeType: block.mimeType, length: block.data?.length }
            : { type: block.type, text: block.text }) }
      : message.params,
  });
  if (message.method === 'initialize') {
    send({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false } } });
    return;
  }
  if (message.method === 'session/new') {
    send({ jsonrpc: '2.0', id: message.id, result: { sessionId: 'session-1' } });
    return;
  }
  if (message.method === 'session/prompt') {
    if (behavior.error) { send({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: behavior.error } }); return; }
    if (behavior.exitEarly) { process.stderr.write('synthetic exit'); process.exit(3); }
    if (behavior.hang) return;
    const finish = () => {
      if (behavior.imageBase64) {
        if (behavior.writeFile) fs.writeFileSync(path.join(process.cwd(), behavior.writeFile), Buffer.from(behavior.imageBase64, 'base64'));
        else send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: message.params.sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'image', data: behavior.imageBase64, mimeType: behavior.imageMime || 'image/png' } } } });
      }
      for (const text of behavior.chunks || []) {
        send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: message.params.sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
      }
      send({ jsonrpc: '2.0', id: message.id, result: { stopReason: 'end_turn' } });
    };
    if (behavior.permission) {
      permissionResolved = finish;
      send({ jsonrpc: '2.0', id: 'perm-1', method: 'session/request_permission',
        params: { sessionId: message.params.sessionId, options: [{ optionId: 'allow-1', name: 'Allow once', kind: 'allow_once' }] } });
    } else finish();
    return;
  }
  if (message.id === 'perm-1') {
    log({ event: 'permission-response', result: message.result });
    permissionResolved?.();
    return;
  }
  if (message.method === 'session/cancel') log({ event: 'cancel', params: message.params });
});
`;
}

async function withFakeAgy(t, behavior) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-agy-test-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const scriptPath = path.join(dir, 'fake-agy.mjs');
  const logFile = path.join(dir, 'agy-log.jsonl');
  fs.writeFileSync(scriptPath, fakeAgySource({ logFile, behavior }));
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(bin, 'agy.cmd'), `@echo off\r\nnode "${scriptPath}" %*\r\n`);
  } else {
    const executable = path.join(bin, 'agy');
    fs.writeFileSync(executable, `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`, { mode: 0o755 });
    fs.chmodSync(executable, 0o755);
  }
  const previous = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previous || ''}`;
  t.after(() => {
    if (previous === undefined) delete process.env.PATH; else process.env.PATH = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const entries = () => fs.existsSync(logFile)
    ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    : [];
  return { dir, bin, scriptPath, logFile, entries };
}

const promptOf = entries => entries.find(entry => entry.event === 'message' && entry.method === 'session/prompt');

const createWorkspace = directory => {
  const store = new LocalWorkspace(directory);
  if (store.db.isOpen === undefined) Object.defineProperty(store.db, 'isOpen', { configurable: true, get: () => true });
  return store;
};

test('Antigravity text runs ACP handshake, permissions, env allowlist and removes its temp workspace', async t => {
  const savedKeys = {};
  const injected = {
    GEMINI_API_KEY: 'synthetic-gemini-key', GOOGLE_API_KEY: 'synthetic-google-key',
    OPENAI_API_KEY: 'synthetic-openai-key', FAL_KEY: 'synthetic-fal-key', ANTHROPIC_API_KEY: 'synthetic-anthropic-key',
  };
  for (const [name, value] of Object.entries(injected)) { savedKeys[name] = process.env[name]; process.env[name] = value; }
  t.after(() => { for (const [name, value] of Object.entries(savedKeys)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const fake = await withFakeAgy(t, { chunks: ['Hello ', 'world'], permission: true, marker: true });
  const result = await runAntigravityText({
    model: 'gemini-4-hydrogen',
    messages: [{ role: 'system', content: 'System rule' }, { role: 'user', content: 'Say hello' }],
  });
  assert.deepEqual(result, { text: 'Hello world' });
  const entries = fake.entries();
  const start = entries.find(entry => entry.event === 'start');
  assert.deepEqual(start.args.slice(0, 4), ['acp', '--gemini-dir', start.geminiDir, '--sandbox']);
  assert.equal(start.geminiDirExists, true);
  assert.equal(path.basename(start.cwd), 'workspace');
  assert.equal(fs.existsSync(start.geminiDir), false, 'gemini-dir must be removed');
  assert.equal(fs.existsSync(start.cwd), false, 'workspace temp directory must be removed');
  assert.equal(fs.existsSync(path.dirname(start.cwd)), false, 'temp root must be removed');
  assert.deepEqual(start.secretEnv, {});
  for (const name of Object.keys(injected)) assert.equal(start.envKeys.includes(name), false, `${name} must not be forwarded`);
  assert.equal(start.envKeys.some(name => name.toLowerCase() === 'path'), true);
  const methods = entries.filter(entry => entry.event === 'message' && entry.method).map(entry => entry.method);
  assert.deepEqual(methods, ['initialize', 'session/new', 'session/prompt']);
  const sessionNew = entries.find(entry => entry.event === 'message' && entry.method === 'session/new');
  assert.equal(sessionNew.params.model, 'gemini-4-hydrogen');
  const prompt = promptOf(entries).params;
  assert.match(prompt.prompt[0].text, /gemini-4-hydrogen/);
  assert.match(prompt.prompt[0].text, /System rule/);
  assert.match(prompt.prompt[0].text, /Say hello/);
  assert.ok(entries.some(entry => entry.event === 'permission-response' && entry.result?.outcome?.outcome === 'selected' && entry.result.outcome.optionId === 'allow-1'));
});

test('Antigravity env allowlist never forwards credentials or runtime overrides', () => {
  const env = buildAntigravityEnv({
    PATH: '/usr/bin', HOME: '/home/user', LANG: 'en_US.UTF-8',
    GEMINI_API_KEY: 'secret', OPENAI_API_KEY: 'secret', FAL_KEY: 'secret', GOOGLE_APPLICATION_CREDENTIALS: 'secret',
    NODE_OPTIONS: '--inspect', BANANA_RUNTIME: 'local', ELECTRON_RUN_AS_NODE: '1',
  }, 'linux');
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/home/user', LANG: 'en_US.UTF-8' });
  const win = buildAntigravityEnv({
    Path: 'C:\\Windows\\system32', SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\system32\\cmd.exe',
    OPENAI_API_KEY: 'secret', GEMINI_API_KEY: 'secret', TEMP: 'C:\\Temp',
  }, 'win32');
  assert.equal(win.OPENAI_API_KEY, undefined);
  assert.equal(win.GEMINI_API_KEY, undefined);
  assert.equal(win.PATH, 'C:\\Windows\\system32');
  assert.equal(win.SystemRoot, 'C:\\Windows');
});

test('Antigravity image generate reads the temp output file, edit forwards source and mask blocks', async t => {
  const generateFake = await withFakeAgy(t, { imageBase64: pngBase64, writeFile: 'banana-output.png' });
  const generated = await runAntigravityImage({
    model: 'gemini-nano-banana-3', mode: 'generate', prompt: 'Paint a cat.',
    aspectRatio: '16:9', resolution: '2K', outputFormat: 'png',
  });
  assert.deepEqual(generated.bytes, Buffer.from(pngBase64, 'base64'));
  assert.equal(generated.format, 'png');
  assert.equal(generated.mimeType, 'image/png');
  const generateStart = generateFake.entries().find(entry => entry.event === 'start');
  assert.equal(generateStart.geminiDirExists, true);
  assert.equal(fs.existsSync(generateStart.geminiDir), false);
  assert.equal(fs.existsSync(generateStart.cwd), false);
  const generatePrompt = promptOf(generateFake.entries()).params.prompt;
  assert.equal(generatePrompt.length, 1);
  assert.match(generatePrompt[0].text, /gemini-nano-banana-3/);
  assert.match(generatePrompt[0].text, /mode=generate/);
  assert.match(generatePrompt[0].text, /aspect ratio=16:9/);
  assert.match(generatePrompt[0].text, /resolution=2K/);
  assert.match(generatePrompt[0].text, /Paint a cat\./);

  const editFake = await withFakeAgy(t, { imageBase64: pngBase64, imageMime: 'image/png' });
  const edited = await runAntigravityImage({
    model: 'gemini-nano-banana-3', mode: 'edit', prompt: 'Replace the mug.',
    images: [{ dataUrl: `data:image/png;base64,${pngBase64}`, label: 'reference image 1' }],
    maskDataUrl: `data:image/png;base64,${pngBase64}`,
    aspectRatio: '1:1', resolution: '1K', outputFormat: 'png',
  });
  assert.deepEqual(edited.bytes, Buffer.from(pngBase64, 'base64'));
  const editPrompt = promptOf(editFake.entries()).params.prompt;
  assert.equal(editPrompt.length, 3);
  assert.deepEqual(editPrompt.slice(1).map(block => [block.type, block.mimeType]), [['image', 'image/png'], ['image', 'image/png']]);
  assert.match(editPrompt[0].text, /binary mask/);
  assert.match(editPrompt[0].text, /Replace the mug\./);
  const editStart = editFake.entries().find(entry => entry.event === 'start');
  assert.equal(fs.existsSync(editStart.geminiDir), false);
  assert.equal(fs.existsSync(editStart.cwd), false);
});

test('Antigravity rejects fal-only Nano Banana 3 options before any provider call', () => {
  for (const options of [
    { mode: 'svg-layering' }, { mode: 'layer-decomposition' }, { mode: 'segment' },
    { mode: 'dense-perception' }, { mode: 'video-to-image' },
    { mode: 'generate', resolution: '8K' }, { mode: 'generate', numImages: 2 },
    { mode: 'generate', background: 'transparent' }, { mode: 'edit', videoUrl: 'https://example.invalid/v.mp4' },
    { mode: 'edit', pdfUrl: 'https://example.invalid/f.pdf' },
  ]) {
    const error = getAntigravityNanoBanana3Error(options);
    assert.ok(error, JSON.stringify(options));
    assert.match(error, /Antigravity|fal\.ai/);
  }
  for (const mode of ['generate', 'edit']) {
    assert.equal(getAntigravityNanoBanana3Error({ mode, resolution: '4K', numImages: 1, background: 'auto' }), null);
  }
  assert.ok(getAntigravityNanoBanana3Error({ mode: 'edit' }, { hasVideo: true }));
  assert.ok(getAntigravityNanoBanana3Error({ mode: 'edit' }, { hasPdf: true }));
  assert.throws(() => parseDataUrlImage('data:image/svg+xml;base64,PHN2Zz4='), /PNG, JPEG or WebP/);
});

test('Antigravity JSON-RPC errors surface cleanly, timeouts cancel, and temp directories are removed', async t => {
  const errorFake = await withFakeAgy(t, { error: 'Plan quota exceeded for this session.' });
  await assert.rejects(runAntigravityText({
    model: 'gemini-4-neon', messages: [{ role: 'user', content: 'Hello' }],
  }), /Plan quota exceeded/);
  const errorStart = errorFake.entries().find(entry => entry.event === 'start');
  assert.equal(fs.existsSync(errorStart.geminiDir), false);
  assert.equal(fs.existsSync(errorStart.cwd), false);

  const hangFake = await withFakeAgy(t, { hang: true });
  await assert.rejects(runAntigravityText({
    model: 'gemini-4-hydrogen', messages: [{ role: 'user', content: 'Wait forever' }], timeoutMs: 250,
  }), error => error.name === 'TimeoutError' && /timed out/.test(error.message));
  const hangStart = hangFake.entries().find(entry => entry.event === 'start');
  assert.equal(fs.existsSync(hangStart.geminiDir), false);
  assert.equal(fs.existsSync(hangStart.cwd), false);
});

test('antigravity is a secondary desktop-only provider route and local workspace can store it', () => {
  assert.equal(PROVIDER_LABELS.antigravity, 'Gemini plan (Antigravity)');
  assert.deepEqual(MODEL_ROUTES['gemini-nano-banana-3'], ['fal', 'antigravity']);
  for (const model of ['gemini-nano-banana-3', 'gemini-4-hydrogen', 'gemini-4-neon']) {
    assert.deepEqual(MODEL_ROUTES[model][0], 'fal');
    assert.equal(MODEL_ROUTES[model].includes('antigravity'), true);
    assert.equal(modelRoutes(model, true).includes('antigravity'), true);
    assert.equal(modelRoutes(model, false).includes('antigravity'), false);
    assert.equal(resolveProvider(model, 'auto', { fal: true, antigravity: true }), 'fal');
    assert.equal(resolveProvider(model, undefined, { fal: true, antigravity: true }), 'fal');
    assert.equal(resolveProvider(model, 'antigravity', { antigravity: true }), 'antigravity');
    assert.throws(() => resolveProvider(model, 'antigravity', { fal: true }), /Antigravity CLI/);
  }
  for (const model of ['gpt-image-2.6-sunburst', 'claude-opus-5.5', 'gpt-6.3-astra']) {
    assert.equal(MODEL_ROUTES[model].includes('antigravity'), false);
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-antigravity-store-'));
  const store = createWorkspace(directory);
  try {
    const save = (p_model, p_provider) => store.rpc('save_provider_preference', {
      p_expected_user_id: store.user.id, p_model, p_provider,
    }, false);
    for (const model of ['gemini-nano-banana-3', 'gemini-4-hydrogen', 'gemini-4-neon']) {
      assert.equal(save(model, 'antigravity'), true);
      assert.equal(store.rpc('get_provider_preferences', {}, false)[model], 'antigravity');
    }
  } finally { store.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

const configBundle = await build({
  entryPoints: [path.join(root, 'api/_lib/providerConfiguration.ts')],
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'auth-stub',
    setup(b) {
      b.onResolve({ filter: /(^|\/)auth\.js$/ }, () => ({ path: 'auth', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const createUserScopedClient=()=>({rpc:async()=>({data:{}})});',
      }));
    },
  }],
});
const providerConfig = await import(`data:text/javascript;base64,${Buffer.from(configBundle.outputFiles[0].text).toString('base64')}`);

test('desktop provider availability advertises Antigravity only in local desktop runtime with agy present', async t => {
  const savedRuntime = process.env.BANANA_RUNTIME;
  const oldPath = process.env.PATH;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-agy-detect-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'agy.cmd'), '@echo off\r\n');
  else { const executable = path.join(bin, 'agy'); fs.writeFileSync(executable, '#!/bin/sh\n'); fs.chmodSync(executable, 0o755); }
  process.env.PATH = `${bin}${path.delimiter}${oldPath || ''}`;
  t.after(() => {
    if (savedRuntime === undefined) delete process.env.BANANA_RUNTIME; else process.env.BANANA_RUNTIME = savedRuntime;
    if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.env.BANANA_RUNTIME = 'local';
  assert.equal(providerConfig.providerAvailability().antigravity, true);
  process.env.BANANA_RUNTIME = 'cloud';
  assert.equal(providerConfig.providerAvailability().antigravity, undefined);
  assert.equal(providerConfig.providerKey('antigravity'), undefined);
});

const desktopBoundary = () => ({
  name: 'desktop-boundary',
  setup(b) {
    const replacements = { auth: 'auth.mjs', openaiGuard: 'guard.mjs', imageJobQueue: 'queue.mjs', providerMedia: 'providerMedia.mjs' };
    b.onResolve({ filter: /(auth|openaiGuard|imageJobQueue|providerMedia)\.(js|ts)$/ }, args => {
      const resolved = path.resolve(args.resolveDir, args.path);
      if (path.dirname(resolved) !== path.join(root, 'api/_lib')) return;
      const name = path.basename(args.path).replace(/\.(js|ts)$/, '');
      return { path: path.join(root, 'desktop/server', replacements[name]) };
    });
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true });
  },
});

const routeBundle = await build({
  stdin: {
    contents: `export { default as handler } from './desktop/server/antigravityText.mjs';
      export { setWorkspace, LOCAL_AUTH } from './desktop/server/context.mjs';`,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'esm', platform: 'node', plugins: [desktopBoundary()],
});
const route = await import(`data:text/javascript;base64,${Buffer.from(routeBundle.outputFiles[0].text).toString('base64')}`);

test('desktop antigravity text route normalizes brainstorm output and logs zero cost usage', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-antigravity-text-'));
  const store = createWorkspace(directory);
  route.setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const fake = await withFakeAgy(t, { chunks: ['{"ideas":["Idea 1","Idea 2"]}'] });
  const res = {
    code: 0, body: null, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; return this; },
    end() { this.writableEnded = true; return this; },
    on() { return this; }, off() { return this; },
  };
  await route.handler({
    method: 'POST', headers: {}, [route.LOCAL_AUTH]: true,
    body: {
      model: 'gemini-4-neon', provider: 'antigravity',
      contents: { parts: [{ text: 'Write two ideas.' }] },
      usageContext: { action: 'brainstorm', prompt: 'Synthetic brainstorm' },
      brainstormCount: 2,
      config: { thinkingConfig: { thinkingLevel: 'HIGH' } },
    },
  }, res);
  assert.equal(res.code, 200, JSON.stringify(res.body));
  assert.equal(res.body.usageMetadata.textProvider, 'antigravity');
  assert.equal(res.body.usageMetadata.providerCost, 0);
  assert.deepEqual(JSON.parse(res.body.text), ['Idea 1', 'Idea 2']);
  const logs = store.all('usage_logs');
  assert.equal(logs.length, 1);
  assert.deepEqual({ action: logs[0].action, model: logs[0].model, image_count: logs[0].image_count, estimated_cost: logs[0].estimated_cost },
    { action: 'brainstorm', model: 'gemini-4-neon', image_count: 0, estimated_cost: 0 });
  const prompt = promptOf(fake.entries()).params.prompt[0].text;
  assert.match(prompt, /gemini-4-neon/);
  assert.match(prompt, /Write two ideas\./);
});

const jobBundle = await build({
  stdin: {
    contents: `export { runImageJobWithAntigravity } from './desktop/server/antigravityImageJob.mjs';
      export { setWorkspace } from './desktop/server/context.mjs';`,
    resolveDir: root,
  },
  bundle: true, write: false, format: 'esm', platform: 'node', plugins: [desktopBoundary()],
});
const jobs = await import(`data:text/javascript;base64,${Buffer.from(jobBundle.outputFiles[0].text).toString('base64')}`);

const enqueue = (store, id, payload) => store.workerRpc('enqueue_image_job', {
  p_id: id, p_metadata: {}, p_payload: {
    id, model: 'gemini-nano-banana-3', provider: 'antigravity', prompt: 'A scene.', displayPrompt: 'A scene.',
    aspectRatio: '1:1', resolution: '1K', imageOperation: 'generate', options: {}, folderId: null,
    nanoBanana3Options: { mode: 'generate', aspectRatio: '1:1', resolution: '1K', numImages: 1, background: 'auto', outputFormat: 'png' },
    referenceImages: [], privateReferencePaths: [], ...payload,
  },
});

test('desktop antigravity image job completes a generate request with zero-cost usage and subscription cost metadata', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-antigravity-job-'));
  const store = createWorkspace(directory);
  const oldUrl = process.env.SUPABASE_URL, oldEnv = process.env.VERCEL_ENV;
  store.origin = 'http://127.0.0.1:12345';
  process.env.SUPABASE_URL = store.origin;
  delete process.env.VERCEL_ENV;
  jobs.setWorkspace(store);
  t.after(() => {
    store.close(); fs.rmSync(directory, { recursive: true, force: true });
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = oldEnv;
  });
  const fake = await withFakeAgy(t, { imageBase64: pngBase64 });
  enqueue(store, 'antigravity-generate');
  await jobs.runImageJobWithAntigravity(store.client(true), { id: 'antigravity-generate', userId: store.user.id });
  const row = store.get('generations', 'antigravity-generate');
  assert.equal(row.status, 'completed', row.metadata?.error);
  assert.equal(row.metadata.generationProvider, 'antigravity');
  assert.deepEqual(row.metadata.generationCost, { usd: 0, source: 'subscription' });
  assert.ok(row.storage_path);
  assert.deepEqual(fs.readFileSync(store.mediaPath(row.storage_path)), Buffer.from(pngBase64, 'base64'));
  const logs = store.all('usage_logs');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].estimated_cost, 0);
  assert.equal(logs[0].action, 'generate');
  assert.equal(logs[0].image_count, 1);
  const prompt = promptOf(fake.entries()).params.prompt[0].text;
  assert.match(prompt, /gemini-nano-banana-3/);
  assert.match(prompt, /A scene\./);
  const start = fake.entries().find(entry => entry.event === 'start');
  assert.equal(fs.existsSync(start.geminiDir), false);
  assert.equal(fs.existsSync(start.cwd), false);
});

test('desktop antigravity image job rejects unsupported fal-only options before dispatch', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-antigravity-reject-'));
  const store = createWorkspace(directory);
  const oldUrl = process.env.SUPABASE_URL, oldEnv = process.env.VERCEL_ENV;
  store.origin = 'http://127.0.0.1:12345';
  process.env.SUPABASE_URL = store.origin;
  delete process.env.VERCEL_ENV;
  jobs.setWorkspace(store);
  t.after(() => {
    store.close(); fs.rmSync(directory, { recursive: true, force: true });
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = oldEnv;
  });
  const fake = await withFakeAgy(t, { imageBase64: pngBase64 });
  enqueue(store, 'antigravity-bad-options', { nanoBanana3Options: { mode: 'generate', resolution: '8K', numImages: 2 } });
  await jobs.runImageJobWithAntigravity(store.client(true), { id: 'antigravity-bad-options', userId: store.user.id });
  const row = store.get('generations', 'antigravity-bad-options');
  assert.equal(row.status, 'failed');
  assert.match(row.metadata.error, /fal\.ai|Antigravity/);
  assert.equal(fake.entries().length, 0, 'the CLI must not be spawned for unsupported options');
  assert.equal(store.job('antigravity-bad-options').dispatchedAt, undefined);
});

test('desktop antigravity protected region edit preserves the original pixels outside the selected area', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-antigravity-protected-'));
  const store = createWorkspace(directory);
  const oldUrl = process.env.SUPABASE_URL, oldEnv = process.env.VERCEL_ENV;
  store.origin = 'http://127.0.0.1:12345';
  process.env.SUPABASE_URL = store.origin;
  delete process.env.VERCEL_ENV;
  jobs.setWorkspace(store);
  t.after(() => {
    store.close(); fs.rmSync(directory, { recursive: true, force: true });
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = oldEnv;
  });
  const sourceBytes = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 10, g: 20, b: 220, alpha: 1 } } }).png().toBuffer();
  const outputBytes = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 220, g: 30, b: 20, alpha: 1 } } }).png().toBuffer();
  const key = `${store.user.id}/refs/antigravity-source.png`;
  await store.upload(key, sourceBytes);
  const fake = await withFakeAgy(t, { imageBase64: outputBytes.toString('base64') });
  const sourceUrl = store.mediaUrl(key);
  enqueue(store, 'antigravity-protected', {
    prompt: 'Change the selected object to red.',
    imageOperation: 'edit',
    nanoBanana3Options: { mode: 'edit', aspectRatio: '1:1', resolution: '1K', numImages: 1, background: 'auto', outputFormat: 'png' },
    referenceImages: [{ id: 'gallery-source', data: sourceUrl, mimeType: 'image/png', isEditSource: true, editRegion: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } }],
    privateReferencePaths: [key],
  });
  await jobs.runImageJobWithAntigravity(store.client(true), { id: 'antigravity-protected', userId: store.user.id });
  const row = store.get('generations', 'antigravity-protected');
  assert.equal(row.status, 'completed', row.metadata?.error);
  assert.equal(row.metadata.imageEditProtection.preservedOutsideRegion, true);
  assert.equal(row.metadata.imageEditProtection.mode, 'region');
  assert.ok(row.metadata.imageEditProtection.providerOutputSha256);
  const saved = fs.readFileSync(store.mediaPath(row.storage_path));
  const decoded = await sharp(saved).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => Array.from(decoded.data.subarray((y * decoded.info.width + x) * decoded.info.channels, (y * decoded.info.width + x) * decoded.info.channels + 3));
  assert.deepEqual(at(0, 0), [10, 20, 220], 'outside the selected region must stay original');
  assert.deepEqual(at(4, 4), [220, 30, 20], 'inside the selected region must use the generated image');
  const editPrompt = promptOf(fake.entries()).params.prompt;
  assert.equal(editPrompt.filter(block => block.type === 'image').length, 2, 'source image and binary mask must be sent');
  assert.match(editPrompt[0].text, /binary mask/);
  assert.deepEqual(row.metadata.generationCost, { usd: 0, source: 'subscription' });
});
