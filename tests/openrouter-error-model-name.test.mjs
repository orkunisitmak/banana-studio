import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Real api/openrouter-text-generate.ts handler. Only auth and the spend ledger are stubbed.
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
  openaiGuard: 'export const startOpenAIRequest=async()=>({id:"g1",finish:async()=>{}});export const startPaidRequest=startOpenAIRequest;',
};
const stubbed = new RegExp(`/(${Object.keys(stubs).join('|')})\\.js$`);
const out = await build({ entryPoints: ['api/openrouter-text-generate.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: stubbed }, a => ({ path: a.path.match(stubbed)[1], namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
  } }] });
const handler = (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;

process.env.OPENROUTER_API_KEY = 'k';
process.env.FAL_KEY = 'fixture';
const call = async (t, body, respond) => {
  const fetch = t.mock.method(globalThis, 'fetch', respond);
  const preferences = { [body.model]: body.provider ?? 'openrouter' };
  const writes = [];
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; }, on() {}, off() {} };
  await handler({ method: 'POST', headers: {}, preferences, writes, body: { contents: { parts: [{ text: 'a brief' }] }, usageContext: { action: 'enhance', prompt: 'p' }, ...body } }, res);
  return { res, calls: fetch.mock.calls, writes };
};

for (const model of ['gpt-6.2-sol', 'gemini-4-hydrogen']) {
  for (const status of [429, 500]) {
    test(`${model} through OpenRouter: upstream ${status} does not blame Opus 5.5`, async t => {
      const { res, calls } = await call(t, { model }, async () => Response.json({ error: {} }, { status }));
      assert.equal(calls.length, 1, 'the request reached OpenRouter');
      assert.equal(JSON.parse(calls[0].arguments[1].body).reasoning.effort, 'medium');
      assert.equal(res.code, status);
      assert.ok(res.body?.error, 'an error is returned');
      assert.doesNotMatch(res.body.error, /Opus/, res.body.error);
      assert.match(res.body.error, /Metin modeli/, res.body.error);
    });
  }
}

for (const [provider, url, cost] of [
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions', 0.08],
  ['fal', 'https://fal.run/openrouter/router/openai/v1/chat/completions', 0.05],
]) {
  test(`${provider} sends structured Brainstorm to Astra at high and logs the reported cost`, async t => {
    const model = 'gpt-6.3-astra';
    const usage = { prompt_tokens: 1000, completion_tokens: 100, cost };
    const { res, calls, writes } = await call(t, {
      model, provider, brainstormCount: 2, usageContext: { action: 'brainstorm', prompt: 'p' },
    }, async () => Response.json({
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ideas":{"idea_2":"Second","idea_1":"First"}}' } }], usage,
    }));
    assert.equal(res.code, 200);
    assert.equal(calls.length, 1);
    const [endpoint, init] = calls[0].arguments;
    assert.equal(endpoint, url);
    const request = JSON.parse(init.body);
    assert.equal(request.model, 'openai/gpt-6.3-astra');
    assert.deepEqual(request.reasoning, { effort: 'high', exclude: true });
    assert.equal(request.provider.allow_fallbacks, false);
    assert.equal(request.response_format.json_schema.strict, true);
    assert.deepEqual(request.response_format.json_schema.schema.properties.ideas.required, ['idea_1', 'idea_2']);
    assert.deepEqual(JSON.parse(res.body.text), ['First', 'Second']);
    assert.equal(res.body.providerModel, request.model);
    assert.equal(res.body.usageMetadata.textProvider, provider);
    assert.equal(res.body.usageMetadata.providerCost, cost);
    assert.equal(res.body.usageMetadata.usageLogged, true);
    assert.deepEqual(res.body.usageMetadata.openrouterUsage, usage);
    assert.deepEqual(writes, [{ table: 'usage_logs', user_id: 'u1', action: 'brainstorm', model, prompt: 'p', image_count: 0, estimated_cost: cost }]);
  });
}

test('chat rejects physical slugs as client model IDs before provider submission', async t => {
  const { res, calls, writes } = await call(t, { model: 'openai/gpt-6.3-astra' }, async () => Response.json({}));
  assert.equal(res.code, 400);
  assert.equal(res.body.error, 'Unsupported text model');
  assert.equal(calls.length, 0);
  assert.deepEqual(writes, []);
});
