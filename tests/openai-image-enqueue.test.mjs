import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Auth, routing and storage are local fixtures; reference preparation uses the real cache.
const stubs = {
  providerRouting: 'export const selectProvider=async()=>{globalThis.__enqueueAuth?.onRoute?.();return "openai"};',
  authService: `
    const s={access_token:"t",user:{id:"u1"}};
    export const supabase={auth:{refreshSession:async()=>({data:{session:globalThis.__enqueueAuth.refreshed}})}};
    export const getSession=async()=>globalThis.__enqueueAuth?.session ?? s;`,
  storageService: `
    export const getImageById=async id=>{globalThis.__imageIds.push(id);return {id,status:"completed",url:"https://done"}};
    export const uploadBase64ToPublicUrl=async(data,mime,prefix,owner)=>{globalThis.__enqueueAuth.uploads.push(owner);return "https://media.invalid/item.png"};
    export const refreshMediaAccessUrl=async v=>v;`,
  imagePrompting: 'export const validateImageGenerationReferences=()=>{};',
};
const stubbed = new RegExp(`/(${Object.keys(stubs).join('|')})$`);
// A relative entry with absWorkingDir: an absolute Windows entry (D:\\...) would match the package filter below.
const out = await build({ entryPoints: ['src/services/openaiImageService.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: stubbed }, args => ({ path: args.path.match(stubbed)[1], namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') ? undefined : { path: import.meta.resolve(args.path), external: true });
  } }] });
const { generateOpenAIImage } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

let count = 0;
// Every enqueue sends the card's own id once; a reconnect reads that same id back.
const generate = async (fetch, imageModel = 'gpt-image-2.6-sunburst') => {
  const id = `img-${count++}`, sent = [];
  globalThis.__imageIds = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body).id); return fetch(url, init); };
  try { return { id, sent, read: globalThis.__imageIds, result: await generateOpenAIImage({ prompt: 'p', imageModel, aspectRatio: '1:1', resolution: '1K', referenceImages: [] }, 'p', { id }) }; }
  catch (error) { return { id, sent, read: globalThis.__imageIds, error }; }
  finally { globalThis.fetch = previousFetch; }
};
const respond = (status, body) => async () => ({ status, ok: status < 300,
  json: () => body === undefined ? Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')) : Promise.resolve(body) });

test('reference preparation requires a stable account id, never just a credential', async t => {
  const state = globalThis.__enqueueAuth = { session: { access_token: 'synthetic' }, uploads: [] };
  t.after(() => { delete globalThis.__enqueueAuth; });
  const id = 'scoped-reference';
  globalThis.__imageIds = [];
  const post = t.mock.method(globalThis, 'fetch', respond(202, { id, durable: true }));
  const submit = () => generateOpenAIImage({
    prompt: 'p', imageModel: 'gpt-image-2.6-sunburst', aspectRatio: '1:1', resolution: '1K',
    referenceImages: [{ id: 'input', data: 'data:image/png;base64,YWJj', mimeType: 'image/png' }],
  }, 'p', { id });
  await assert.rejects(submit(), /Sign in/);
  state.session = { access_token: 'renew', user: { id: 'alice' }, expires_at: 1 };
  state.refreshed = { access_token: 'replacement', user: { id: 'bob' } };
  await assert.rejects(submit(), /Session changed/);
  assert.deepEqual(state.uploads, []);
  assert.equal(post.mock.callCount(), 0);
  state.session = { access_token: 'current', user: { id: 'alice' } };
  await submit();
  assert.deepEqual(state.uploads, ['alice']);
  assert.equal(post.mock.callCount(), 1);
});

test('an account switch during provider selection cannot submit the previous draft', async t => {
  const state = globalThis.__enqueueAuth = { session: { access_token: 'a', user: { id: 'alice' } } };
  t.after(() => { delete globalThis.__enqueueAuth; });
  state.onRoute = () => { state.session = { access_token: 'b', user: { id: 'bob' } }; };
  const run = await generate(respond(202));
  assert.match(run.error?.message || '', /Session changed/);
  assert.deepEqual(run.sent, []);
  assert.deepEqual(run.read, []);
});

test('an account switch at acknowledgement cannot poll the new gallery for the old job', async t => {
  const state = globalThis.__enqueueAuth = { session: { access_token: 'a', user: { id: 'alice' } } };
  t.after(() => { delete globalThis.__enqueueAuth; });
  globalThis.__imageIds = [];
  const id = 'accepted-by-alice';
  const post = t.mock.method(globalThis, 'fetch', respond(202, { id, durable: true }));
  await assert.rejects(generateOpenAIImage({
    prompt: 'p', imageModel: 'gpt-image-2.6-sunburst', aspectRatio: '1:1', resolution: '1K', referenceImages: [],
  }, 'p', { id, onStage(stage) {
    if (stage === 'queued') state.session = { access_token: 'b', user: { id: 'bob' } };
  } }), /Session changed/);
  assert.equal(post.mock.callCount(), 1);
  assert.deepEqual(globalThis.__imageIds, []);
});

test('a non-queue gallery conflict is not mistaken for an accepted image', async () => {
  const run = await generate(respond(409, { code: 'GENERATION_EXISTS', error: 'This generation could not be queued.' }));
  assert.match(run.error?.message || '', /could not be queued/);
  assert.deepEqual(run.sent, [run.id]);
  assert.deepEqual(run.read, []);
});

test('an explicit retired GPT model never enqueues a replacement or reconnects to another job', async () => {
  for (const model of ['gpt-image-2.5-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2-beta']) {
    const run = await generate(() => assert.fail('retired request reached the queue'), model);
    assert.match(run.error?.message || '', /unsupported image model/i);
    assert.deepEqual(run.sent, []);
    assert.deepEqual(run.read, []);
  }
});

test('an accepted enqueue whose body times out reconnects to the saved job', async () => {
  const run = await generate(respond(202));
  assert.equal(run.result.url, 'https://done');
  assert.deepEqual(run.sent, [run.id]);
  assert.deepEqual([...new Set(run.read)], [run.id]);
});

test('an unreadable or rejected non-202 enqueue still fails', async () => {
  for (const [status, body] of [[400, undefined], [202, { durable: false }]]) {
    const run = await generate(respond(status, body));
    assert.match(run.error?.message || '', new RegExp(`Image queue request failed \\(${status}\\)`));
    assert.equal(run.sent.length, 1);
  }
});

test('a stalled enqueue is aborted by its timeout and reconnects without a second request', { timeout: 5000 }, async () => {
  const timeout = AbortSignal.timeout; let ms;
  // The request never answers; the timeout signal is fired by the test instead of waiting 75 s.
  const fired = new AbortController();
  AbortSignal.timeout = value => { ms = value; return fired.signal; };
  try {
    const pending = generate((_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
    for (let i = 0; i < 50 && ms === undefined; i++) await new Promise(r => setImmediate(r));
    assert.ok(ms > 60_000);
    fired.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    const run = await pending;
    assert.equal(run.result?.url, 'https://done');
    assert.deepEqual(run.sent, [run.id]);
    assert.deepEqual([...new Set(run.read)], [run.id]);
  } finally { AbortSignal.timeout = timeout; }
});
