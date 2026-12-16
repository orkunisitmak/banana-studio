import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Real api/openai-text-generate.ts handler. Only auth and the spend ledger are stubbed.
const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  auth: `
    export const applyCors = () => {};
    export const requireUser = async () => ({ id: 'u1' });
    export const createUserScopedClient = req => ({
      rpc: () => ({ abortSignal: async () => ({ data: req.preferences }) }),
      from: table => ({ insert: row => ({ abortSignal: async () => {
        req.writes.push({ table, ...row });
        return { error: null };
      } }) }),
    });`,
  openaiGuard: 'export const startOpenAIRequest=async()=>({id:"g1",finish:async()=>{}});export const startPaidRequest=startOpenAIRequest;export {openAIErrorMessage} from "./api/_lib/openaiError.ts";',
};
const stubbed = new RegExp(`/(${Object.keys(stubs).join('|')})\\.js$`);
const out = await build({ entryPoints: ['api/openai-text-generate.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: stubbed }, a => ({ path: a.path.match(stubbed)[1], namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js', resolveDir: root }));
  } }] });
const handler = (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;

process.env.OPENAI_API_KEY = 'k';
process.env.EVOLINK_API_KEY = 'fixture';
const call = async (t, body, respond) => {
  const fetch = t.mock.method(globalThis, 'fetch', respond);
  const preferences = { [body.model]: body.provider ?? 'openai' };
  const writes = [];
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; }, on() {}, off() {} };
  await handler({ method: 'POST', headers: {}, preferences, writes, body: { contents: { parts: [{ text: 'a brief' }] }, usageContext: { action: 'enhance', prompt: 'p' }, ...body } }, res);
  return { res, calls: fetch.mock.calls, writes };
};

for (const status of [500, 503]) {
  test(`GPT-6.2 Sol text: upstream ${status} does not say an image was involved`, async t => {
    const { res } = await call(t, { model: 'gpt-6.2-sol' }, async () => Response.json({ error: {} }, { status }));
    assert.ok(res.body?.error, 'an error is returned');
    assert.doesNotMatch(res.body.error, /image/i, res.body.error);
  });
}

for (const [status, message] of [[503, /HTTP 503/], [429, /rate limited/]]) {
  test(`GPT-6.2 Sol text: a non-JSON upstream ${status} keeps its status and message`, async t => {
    const { res } = await call(t, { model: 'gpt-6.2-sol' }, async () => new Response('<html>gateway error</html>', { status, headers: { 'content-type': 'text/html' } }));
    assert.equal(res.code, status);
    assert.match(res.body.error, message);
  });
}

for (const [provider, url, cost] of [
  ['openai', 'https://api.openai.com/v1/responses', 0.012],
  ['evolink', 'https://direct.evolink.ai/v1/responses', 0.05],
]) {
  test(`${provider} Responses sends Astra at high by default and records its own cost`, async t => {
    const model = 'gpt-6.3-astra';
    const usage = { input_tokens: 1000, output_tokens: 100, ...(provider === 'evolink' && { cost }) };
    const { res, calls, writes } = await call(t, { model, provider }, async () => Response.json({
      status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Finished' }] }], usage,
    }));
    assert.equal(res.code, 200);
    assert.equal(calls.length, 1);
    const [endpoint, init] = calls[0].arguments;
    assert.equal(endpoint, url);
    const request = JSON.parse(init.body);
    assert.equal(request.model, model);
    assert.equal(request.reasoning.effort, 'high');
    assert.equal(request.store, false);
    assert.equal(request.safety_identifier, provider === 'openai' ? 'u1' : undefined);
    assert.equal(res.body.usageMetadata.textProvider, provider);
    assert.equal(res.body.usageMetadata.usageLogged, true);
    assert.deepEqual(res.body.usageMetadata.openaiUsage, usage);
    assert.deepEqual(writes, [{ table: 'usage_logs', user_id: 'u1', action: 'enhance', model, prompt: 'p', image_count: 0, estimated_cost: cost }]);
  });
}

test('incomplete Astra output names the selected model without retrying', async t => {
  const { res, calls } = await call(t, { model: 'gpt-6.3-astra' }, async () => Response.json({ status: 'incomplete' }));
  assert.equal(res.code, 502);
  assert.match(res.body.error, /GPT-6\.3 Astra/);
  assert.equal(calls.length, 1);
});

test('Responses rejects non-string GPT model IDs before provider submission', async t => {
  const { res, calls, writes } = await call(t, { model: ['gpt-6.3-astra'] }, async () => Response.json({}));
  assert.equal(res.code, 400);
  assert.equal(res.body.error, 'Unsupported text model');
  assert.equal(calls.length, 0);
  assert.deepEqual(writes, []);
});

test('EvoLink GPT uploads references before one Responses call and never substitutes OpenAI pricing', async t => {
  const { res, calls } = await call(t, {
    model: 'gpt-6.2-sol', provider: 'evolink', contents: { parts: [{ text: 'Prompt' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] },
    usageContext: { action: 'variation', prompt: 'Prompt' },
  }, async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture');
    if (url === 'https://files-api.evolink.ai/api/v1/files/upload/base64') {
      assert.equal(body.base64_data, 'data:image/png;base64,AAAA');
      return Response.json({ success: true, data: { file_url: 'https://example.invalid/temporary' } });
    }
    assert.equal(body.model, 'gpt-6.2-sol');
    assert.equal(body.store, false);
    assert.deepEqual(body.input[0].content.map(p => p.type), ['input_text', 'input_image']);
    assert.equal(body.input[0].content[1].image_url, 'https://example.invalid/temporary');
    return Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Finished' }] }], usage: { input_tokens: 45, output_tokens: 120 } });
  });
  assert.deepEqual(calls.map(call => call.arguments[0]), ['https://files-api.evolink.ai/api/v1/files/upload/base64', 'https://direct.evolink.ai/v1/responses']);
  assert.equal(res.code, 200);
  assert.equal(res.body.usageMetadata.textProvider, 'evolink');
  assert.equal(res.body.usageMetadata.providerCost, null);
});
