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
      export { generateAntigravityChat } from './api/_lib/antigravityText.ts';
      export { buildGeminiChat } from './api/_lib/geminiTextChat.ts';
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
const { generateAntigravityChat, buildGeminiChat } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64')
);

const withEnv = async (values, run) => {
  values = { ANTIGRAVITY_ENABLED: undefined, ...values };
  const saved = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) value == null ? delete process.env[key] : process.env[key] = value;
  try { return await run(); } finally { for (const [key, value] of Object.entries(saved)) value == null ? delete process.env[key] : process.env[key] = value; }
};

const setupTextFixture = (t, { reply = 'OK', fail, hang, fenced, rejectConfig, askPermission, stopReason = 'end_turn' } = {}) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-agy-text-test-'));
  fs.mkdirSync(path.join(home, 'antigravity-cli'), { recursive: true });
  fs.writeFileSync(path.join(home, 'antigravity-cli', 'installation_id'), 'test-install-id');
  const file = path.join(home, 'agy');
  const logFile = path.join(home, 'calls.jsonl');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const textPayload = typeof reply === 'string' ? reply : JSON.stringify(reply);
  const emittedText = fenced ? `\`\`\`json\n${textPayload}\n\`\`\`` : textPayload;

  fs.writeFileSync(file, `#!${process.execPath}
const fs = require('node:fs'), readline = require('node:readline');
let model = null, thoughtLevel = null;
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }));
  } else if (msg.method === 'session/new') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'text-session-1' } }));
  } else if (msg.method === 'session/set_config_option') {
    if (msg.params.configId === ${JSON.stringify(rejectConfig)}) {
      console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unsupported option' } }));
      return;
    }
    if (msg.params.configId === 'model') model = msg.params.value;
    if (msg.params.configId === 'thought_level') thoughtLevel = msg.params.value;
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
  } else if (msg.method === 'session/prompt') {
    const secrets = ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'FAL_KEY', 'EVOLINK_API_KEY'].filter(k => k in process.env);
    fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ model, thoughtLevel, prompt: msg.params.prompt, secrets }) + '\\n');
    if (${Boolean(askPermission)}) {
      console.log(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'session/request_permission', params: {} }));
      return;
    }
    ${hang ? 'return;' : ''}
    ${fail ? `console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Quota limit reached on Google plan' } })); return;` : `
    console.log(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'text-session-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ${JSON.stringify(emittedText)} } } } }));
    console.log(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: ${JSON.stringify(stopReason)} } }));`}
  }
});
`, { mode: 0o755 });

  return {
    home,
    file,
    calls: () => fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse) : [],
  };
};

test('generateAntigravityChat enforces desktop runtime and signed-in CLI', async t => {
  const f = setupTextFixture(t, { reply: 'Enhanced prompt.' });
  const chat = buildGeminiChat({ parts: [{ text: 'Enhance a rainy neon street' }] }, {}, false, false);
  const signal = new AbortController().signal;

  await withEnv({ BANANA_RUNTIME: 'vercel', ANTIGRAVITY_HOME: f.home, AGY_BIN: f.file }, async () => {
    await assert.rejects(generateAntigravityChat(chat, signal, false, false), err => err.status === 404);
  });

  fs.writeFileSync(path.join(f.home, 'antigravity-cli', 'settings.json'), JSON.stringify({ modelProvider: 'gemini' }));
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: f.home, AGY_BIN: f.file }, async () => {
    await assert.rejects(generateAntigravityChat(chat, signal, false, false), err => err.status === 401);
  });
  assert.deepEqual(f.calls(), []);
});

test('generateAntigravityChat routes Hydrogen & Neon with thought_level mapping and image blocks', { skip: process.platform === 'win32' }, async t => {
  const f = setupTextFixture(t, { reply: 'A crisp cinematic street at dawn.' });
  const signal = new AbortController().signal;
  const contents = {
    parts: [
      { text: 'Person one reference:' },
      { inlineData: { mimeType: 'image/png', data: 'YWJj' } },
      { text: 'Style reference:' },
      { inlineData: { mimeType: 'image/jpeg', data: 'ZGVm' } },
      { text: 'Enhance this scene' },
    ],
  };

  for (const [model, effort, expectedThought] of [
    ['gemini-4-hydrogen', 'HIGH', 'high'],
    ['gemini-4-neon', 'XHIGH', 'xhigh'],
    ['gemini-4-hydrogen', 'LOW', 'low'],
  ]) {
    const chat = buildGeminiChat(contents, { thinkingConfig: { thinkingLevel: effort } }, false, false);
    const result = await withEnv({
      BANANA_RUNTIME: 'local',
      ANTIGRAVITY_HOME: f.home,
      AGY_BIN: f.file,
      GEMINI_API_KEY: 'should-not-leak',
      FAL_KEY: 'should-not-leak',
    }, () => generateAntigravityChat(chat, signal, false, false, undefined, model));

    assert.equal(result.text, 'A crisp cinematic street at dawn.');
    assert.equal(result.usageMetadata.textProvider, 'antigravity');
    assert.equal(result.usageMetadata.providerCost, 0);

    const last = f.calls().at(-1);
    assert.equal(last.model, model);
    assert.equal(last.thoughtLevel, expectedThought);
    assert.deepEqual(last.secrets, []);
    const images = last.prompt.filter(block => block.type === 'image');
    assert.deepEqual(images, [
      { type: 'image', mimeType: 'image/png', data: 'YWJj' },
      { type: 'image', mimeType: 'image/jpeg', data: 'ZGVm' },
    ]);
  }

  // Clamp 'max' effort to 'high' cleanly.
  const maxChat = buildGeminiChat(contents, {}, false, false);
  maxChat.effort = 'max';
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: f.home, AGY_BIN: f.file }, () =>
    generateAntigravityChat(maxChat, signal, false, false, undefined, 'gemini-4-hydrogen'),
  );
  assert.equal(f.calls().at(-1).thoughtLevel, 'high');
});

test('generateAntigravityChat strips markdown fences and normalizes brainstorm & wardrobe JSON', { skip: process.platform === 'win32' }, async t => {
  const ideas = {
    idea_2: { prompt: 'Second portrait with dotted and dotless I', wardrobe: [{ personId: 1, garments: ['shirt'], outfit: 'white shirt' }] },
    idea_1: { prompt: 'First portrait with "TEK NOKTA"', wardrobe: [{ personId: 1, garments: ['jacket'], outfit: 'blue jacket' }] },
  };
  const f = setupTextFixture(t, { reply: { ideas }, fenced: true });
  const chat = buildGeminiChat({ parts: [{ text: 'Create 2 wardrobe ideas' }] }, {}, true, true, 2);
  const result = await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: f.home, AGY_BIN: f.file }, () =>
    generateAntigravityChat(chat, new AbortController().signal, true, true, 2, 'gemini-4-hydrogen'),
  );
  assert.deepEqual(JSON.parse(result.text), [ideas.idea_1, ideas.idea_2]);
});

test('generateAntigravityChat rejects incomplete brainstorm JSON, invalid JSON, empty output, and supports cancellation', { skip: process.platform === 'win32' }, async t => {
  const signal = new AbortController().signal;

  const incomplete = setupTextFixture(t, { reply: { ideas: { idea_1: 'Only one' } } });
  const bsChat = buildGeminiChat({ parts: [{ text: '2 ideas' }] }, {}, true, false, 2);
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: incomplete.home, AGY_BIN: incomplete.file }, async () => {
    await assert.rejects(generateAntigravityChat(bsChat, signal, true, false, 2), err => err.status === 502);
  });

  const nonJson = setupTextFixture(t, { reply: 'Not JSON at all' });
  const jsonChat = buildGeminiChat({ parts: [{ text: 'JSON please' }] }, { responseMimeType: 'application/json' }, false, false);
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: nonJson.home, AGY_BIN: nonJson.file }, async () => {
    await assert.rejects(generateAntigravityChat(jsonChat, signal, false, false), err => err.status === 502);
  });

  const empty = setupTextFixture(t, { reply: '   ' });
  const plainChat = buildGeminiChat({ parts: [{ text: 'Hi' }] }, {}, false, false);
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: empty.home, AGY_BIN: empty.file }, async () => {
    await assert.rejects(generateAntigravityChat(plainChat, signal, false, false), err => err.status === 502);
  });

  const quota = setupTextFixture(t, { fail: true });
  await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: quota.home, AGY_BIN: quota.file }, async () => {
    await assert.rejects(generateAntigravityChat(plainChat, signal, false, false), /Quota/);
  });

  const hang = setupTextFixture(t, { hang: true });
  const controller = new AbortController();
  const pending = withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: hang.home, AGY_BIN: hang.file }, () =>
    generateAntigravityChat(plainChat, controller.signal, false, false),
  );
  const { setTimeout: delay } = await import('node:timers/promises');
  const until = Date.now() + 5000;
  while (!hang.calls().length && Date.now() < until) await delay(10);
  assert.equal(hang.calls().length, 1);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('ACP rejects partial output, denied permissions and unsupported configuration', { skip: process.platform === 'win32' }, async t => {
  const input = buildGeminiChat('Write a prompt', {}, false, false);
  for (const [options, pattern] of [
    [{ stopReason: 'max_tokens' }, /before completing/],
    [{ askPermission: true }, /permission/],
    [{ rejectConfig: 'model' }, /selected model/],
    [{ rejectConfig: 'thought_level' }, /thinking level/],
  ]) {
    const fixture = setupTextFixture(t, options);
    await withEnv({ BANANA_RUNTIME: 'local', ANTIGRAVITY_HOME: fixture.home, AGY_BIN: fixture.file }, async () => {
      await assert.rejects(generateAntigravityChat(input, new AbortController().signal, false, false), pattern);
    });
    assert.equal(fixture.calls().length, options.rejectConfig ? 0 : 1);
  }
});
