import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const compiled = await build({
  stdin: {
    contents: `
      export * from './api/_lib/antigravityImage.ts';
      export * from './src/lib/images/nanoBanana3.ts';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  packages: 'external',
});
const {
  antigravityAcpArguments,
  antigravityAvailable,
  buildAntigravityImagePrompt,
  detectImageMediaType,
  findAntigravityBinary,
  findGeneratedImage,
  getAntigravityNanoBanana3Error,
  getNanoBanana3DraftError,
  hasAntigravityLogin,
  normalizeNanoBanana3Options,
  requestAntigravityImage,
  writeReference,
} = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x11, 0x00,
  0xff, 0xd9,
]);
const WEBP = Buffer.from('5249464618000000574542505650382000000000', 'hex');

const withEnv = async (values, run) => {
  const saved = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) value == null ? delete process.env[key] : process.env[key] = value;
  try { return await run(); } finally { for (const [key, value] of Object.entries(saved)) value == null ? delete process.env[key] : process.env[key] = value; }
};

const makeHome = (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-agy-home-'));
  fs.mkdirSync(path.join(home, 'antigravity-cli'), { recursive: true });
  fs.writeFileSync(path.join(home, 'antigravity-cli', 'installation_id'), 'test-install-id');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
};

const fakeAgy = (home, { fail, authError, hang, omitImage, subagentDir = true, writeBytes = PNG, ext = 'png' } = {}) => {
  const file = path.join(home, 'agy');
  const logFile = path.join(home, 'calls.jsonl');
  fs.writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path'), readline = require('node:readline');
const args = process.argv.slice(2);
const geminiDir = args[args.indexOf('--gemini-dir') + 1];
const appDataDir = args[args.indexOf('--app-data-dir') + 1];
let cwd = process.cwd();
const sessionId = 'agy-session-1';
const outSession = ${subagentDir ? "'subagent-session-2'" : 'sessionId'};
const methods = [];
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  methods.push([msg.id, msg.method, msg.params?.configId, msg.params?.value]);
  if (msg.method === 'initialize') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }));
  } else if (msg.method === 'session/new') {
    cwd = msg.params.cwd;
    ${authError ? `console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Authentication required' } })); return;` : ''}
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId } }));
  } else if (msg.method === 'session/set_config_option') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
  } else if (msg.method === 'session/prompt') {
    const refFiles = fs.existsSync(cwd) ? fs.readdirSync(cwd).filter(n => /\\.(png|jpe?g|webp)$/i.test(n)).sort().map(n => [n, fs.readFileSync(path.join(cwd, n)).toString('base64')]) : [];
    const secrets = ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'FAL_KEY', 'EVOLINK_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => k in process.env);
    fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ args, cwd, methods, prompt: msg.params.prompt, refFiles, secrets }) + '\\n');
    ${hang ? 'return;' : ''}
    ${fail ? `console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Quota limit reached on Google plan' } })); return;` : omitImage ? `
    console.log(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'No image generated.' } } } }));
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }));` : `
    const sysDir = path.join(geminiDir, appDataDir, 'brain', sessionId, '.system_generated', 'logs', 'media');
    fs.mkdirSync(sysDir, { recursive: true });
    fs.writeFileSync(path.join(sysDir, 'step_1_media_0.png'), Buffer.from('${PNG.toString('base64')}', 'base64'));
    const outDir = path.join(geminiDir, appDataDir, 'brain', outSession);
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'generated.${ext}');
    fs.writeFileSync(outPath, Buffer.from('${writeBytes.toString('base64')}', 'base64'));
    console.log(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: outPath } } } }));
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }));`}
  }
});
`, { mode: 0o755 });
  return { file, calls: () => fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse) : [] };
};

test('Antigravity availability checks desktop runtime, flag, binary, and API key override', async t => {
  const home = makeHome(t);
  const bin = path.join(home, process.platform === 'win32' ? 'agy.exe' : 'agy');
  fs.writeFileSync(bin, 'stub', { mode: 0o755 });
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: bin, ANTIGRAVITY_ENABLED: undefined }, () => {
    assert.equal(findAntigravityBinary(), bin);
    assert.equal(hasAntigravityLogin(), true);
    assert.equal(antigravityAvailable(), true);
  });
  await withEnv({ BANANA_RUNTIME: 'vercel', ANTIGRAVITY_HOME: home, AGY_BIN: bin }, () => {
    assert.equal(antigravityAvailable(), false);
  });
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: bin, ANTIGRAVITY_ENABLED: 'false' }, () => {
    assert.equal(antigravityAvailable(), false);
  });
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: 'relative/agy' }, () => {
    assert.equal(findAntigravityBinary(), null);
  });

  const apiKeyHome = makeHome(t);
  fs.writeFileSync(path.join(apiKeyHome, 'antigravity-cli', 'settings.json'), JSON.stringify({ modelProvider: 'gemini' }));
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: apiKeyHome, AGY_BIN: bin, ANTIGRAVITY_ENABLED: undefined }, () => {
    assert.equal(hasAntigravityLogin(), false);
    assert.equal(antigravityAvailable(), false);
  });
});

test('Nano Banana 3 Antigravity guards restrict unsupported fal-only options cleanly', () => {
  const base = normalizeNanoBanana3Options({ mode: 'generate', aspectRatio: '16:9', resolution: '2K', numImages: 1, background: 'auto' });
  assert.equal(getAntigravityNanoBanana3Error(base), null);
  assert.equal(getAntigravityNanoBanana3Error({ ...base, videoUrl: 'https://example.invalid/video' }), null);
  for (const patch of [{ seed: 42 }, { enableImageSearch: true }, { enableWebSearch: true }, { syncMode: true }]) {
    assert.match(getAntigravityNanoBanana3Error({ ...base, ...patch }), /fal.ai/);
  }
  assert.equal(getAntigravityNanoBanana3Error({ ...base, mode: 'edit' }), null);

  for (const [patch, pattern] of [
    [{ mode: 'svg-layering' }, /Generate and Edit/],
    [{ mode: 'layer-decomposition' }, /Generate and Edit/],
    [{ numImages: 2 }, /1 image per call/],
    [{ resolution: '8K' }, /1K, 2K and 4K/],
    [{ background: 'transparent' }, /alpha transparency/],
    [{ mode: 'edit', videoUrl: 'https://example.invalid/clip.mp4' }, /Video and PDF/],
    [{ mode: 'edit', pdfUrl: 'https://example.invalid/brief.pdf' }, /Video and PDF/],
  ]) {
    assert.match(getAntigravityNanoBanana3Error({ ...base, ...patch }) || '', pattern);
  }

  // Draft validation enforces Antigravity limits only when provider === 'antigravity'.
  assert.equal(getNanoBanana3DraftError({ resolution: '8K', numImages: 2 }, 'Test prompt here', [], false, 'fal'), null);
  assert.match(getNanoBanana3DraftError({ resolution: '8K' }, 'Test prompt here', [], false, 'antigravity') || '', /1K, 2K and 4K/);
  assert.match(getNanoBanana3DraftError({ mode: 'svg-layering' }, 'Minimal flat badge', [], false, 'antigravity') || '', /Generate and Edit/);
});

test('detectImageMediaType and findGeneratedImage ignore references and .system_generated copies', t => {
  assert.equal(detectImageMediaType(PNG, 'a.bin'), 'image/png');
  assert.equal(detectImageMediaType(JPEG, 'a.bin'), 'image/jpeg');
  assert.equal(detectImageMediaType(WEBP, 'a.bin'), 'image/webp');

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-agy-find-'));
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));
  const workdir = path.join(tempRoot, 'work');
  const geminiDir = path.join(tempRoot, '.gemini');
  fs.mkdirSync(workdir, { recursive: true });
  const refPath = writeReference(workdir, `data:image/png;base64,${PNG.toString('base64')}`, 0);
  const sysDir = path.join(geminiDir, 'banana-acp', 'brain', 'sess-1', '.system_generated', 'logs');
  fs.mkdirSync(sysDir, { recursive: true });
  fs.writeFileSync(path.join(sysDir, 'copy.png'), PNG);

  assert.equal(findGeneratedImage(tempRoot, geminiDir, workdir, 'sess-1', path.join(sysDir, 'copy.png'), [refPath]), null);

  const subDir = path.join(geminiDir, 'banana-acp', 'brain', 'sub-uuid');
  fs.mkdirSync(subDir, { recursive: true });
  const realOut = path.join(subDir, 'output.png');
  fs.writeFileSync(realOut, PNG);
  assert.equal(findGeneratedImage(tempRoot, geminiDir, workdir, 'sess-1', 'Done', [refPath]), fs.realpathSync(realOut));
});

test('antigravityAcpArguments and buildAntigravityImagePrompt enforce isolation and references', () => {
  const args = antigravityAcpArguments('/tmp/g');
  assert.deepEqual(args, ['acp', '--gemini-dir', '/tmp/g', '--app-data-dir', 'banana-acp', '--include-default-customizations=false', '--sandbox']);
  const prompt = buildAntigravityImagePrompt({ prompt: 'Portrait studio shot', aspectRatio: '16:9', resolution: '2K', systemPrompt: 'Keep natural light.' }, ['/tmp/image-1.jpg']);
  assert.match(prompt, /image-generator/);
  assert.match(prompt, /Aspect ratio: 16:9\./);
  assert.match(prompt, /Resolution: 2K\./);
  assert.match(prompt, /Keep natural light\./);
  assert.match(prompt, /Image 1: \/tmp\/image-1\.jpg/);
});

test('requestAntigravityImage runs sequential ACP, strips API keys, finds subagent output, and cleans temp dirs', { skip: process.platform === 'win32' }, async t => {
  const home = makeHome(t);
  const agy = fakeAgy(home, { writeBytes: PNG, ext: 'png', subagentDir: true });

  const result = await withEnv({
    BANANA_RUNTIME: 'local',
    ANTIGRAVITY_HOME: home,
    AGY_BIN: agy.file,
    ANTIGRAVITY_ENABLED: undefined,
    FAL_KEY: 'secret-fal',
    GEMINI_API_KEY: 'secret-gem',
    OPENAI_API_KEY: 'secret-oai',
  }, () => requestAntigravityImage({
    prompt: 'Cinematic portrait of a robot baker',
    aspectRatio: '16:9',
    resolution: '2K',
    thinkingLevel: 'high',
    references: [{ url: 'https://example.invalid/ref1.jpg' }, { url: 'https://example.invalid/ref2.png' }],
    imageData: async url => url.endsWith('.jpg')
      ? `data:image/jpeg;base64,${JPEG.toString('base64')}`
      : `data:image/png;base64,${PNG.toString('base64')}`,
  }));

  assert.equal(result.format, 'png');
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.dimensions, '1x1');
  assert.equal(result.requestId, 'agy-session-1');
  assert.ok(result.bytes.equals(PNG));

  const [call] = agy.calls();
  assert.deepEqual(call.secrets, []);
  assert.deepEqual(call.methods, [
    [1, 'initialize', null, null],
    [2, 'session/new', null, null],
    [3, 'session/set_config_option', 'model', 'gemini-4-hydrogen'],
    [4, 'session/set_config_option', 'thought_level', 'high'],
    [5, 'session/prompt', null, null],
  ]);
  assert.equal(call.refFiles.length, 2);
  assert.equal(call.refFiles[0][0], 'image-1.jpg');
  assert.equal(call.refFiles[1][0], 'image-2.png');

  assert.equal(fs.existsSync(path.dirname(call.cwd)), false);
});

test('requestAntigravityImage surfaces auth, missing output, and cancellation cleanly with temp cleanup', { skip: process.platform === 'win32' }, async t => {
  const home = makeHome(t);
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: fakeAgy(home, { authError: true }).file }, async () => {
    await assert.rejects(
      requestAntigravityImage({ prompt: 'Test', imageData: async () => '' }),
      err => err.status === 401 && /agy login/.test(err.message),
    );
  });

  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: fakeAgy(home, { omitImage: true }).file }, async () => {
    await assert.rejects(
      requestAntigravityImage({ prompt: 'Test', imageData: async () => '' }),
      err => err.status === 502 && /without an image/.test(err.message),
    );
  });

  const hangAgy = fakeAgy(home, { hang: true });
  const controller = new AbortController();
  const promise = withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: home, AGY_BIN: hangAgy.file }, () =>
    requestAntigravityImage({ prompt: 'Hang test', imageData: async () => '', signal: controller.signal }),
  );
  const { setTimeout: delay } = await import('node:timers/promises');
  const until = Date.now() + 5000;
  while (!hangAgy.calls().length && Date.now() < until) await delay(10);
  controller.abort();
  await assert.rejects(promise, { name: 'AbortError' });
});
