import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundled = await build({ stdin: { contents: `export * from './api/_lib/geminiTextChat'; export * from './api/_lib/textRouting'; export * from './src/lib/prompts/youtubeFootage'; export * from './src/lib/prompts/textModels'; export * from './src/lib/prompts/brainstormText';`, resolveDir: root }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { buildGeminiChat, generateGeminiChat, hasYouTubeFootage, postEvoOpus, postTextChat, configureTextModelPreferences, resolveTextModelPreferences, resolveTextModelId, buildBrainstormTextInstruction, applyBrainstormTextPolicy } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const signal = new AbortController().signal;
const multimodal = { parts: [{ inlineData: { data: 'AAAA', mimeType: 'image/png' } }, { text: 'Describe the image.' }] };

for (const [id, slug] of [['gemini-4-hydrogen', 'google/gemini-4-hydrogen'], ['gemini-4-neon', 'google/gemini-4-neon'], ['gpt-6.2-sol', 'openai/gpt-6.2-sol'], ['claude-opus-5.5', 'anthropic/claude-opus-5.5']]) {
  test(`fal routes ${id} through the corresponding physical model without fallback`, async t => {
    const once = t.mock.method(globalThis, 'fetch', async (url, init) => {
      assert.equal(url, 'https://fal.run/openrouter/router/openai/v1/chat/completions');
      assert.equal(new Headers(init.headers).get('authorization'), 'Key fixture');
      assert.equal(init.redirect, 'error');
      const body = JSON.parse(init.body);
      assert.equal(body.model, slug);
      assert.deepEqual(body.reasoning, { effort: 'high', exclude: true });
      assert.equal(body.provider.allow_fallbacks, false);
      assert.deepEqual(body.messages[0].content.map(p => p.type), ['image_url', 'text']);
      return Response.json({});
    });
    await postTextChat('fal', 'fixture', id, buildGeminiChat(multimodal, { thinkingConfig: { thinkingLevel: 'HIGH' } }, false, false), signal);
    assert.equal(once.mock.callCount(), 1);
  });
}

test('EvoLink Hydrogen uploads only its own references, then returns normalized structured output', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(url);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture');
    if (calls.length === 1) {
      assert.equal(body.base64_data, 'data:image/png;base64,AAAA');
      return Response.json({ success: true, data: { file_url: 'https://example.invalid/image' } });
    }
    assert.equal(body.model, 'gemini-4-hydrogen');
    assert.equal(body.messages.at(-1).content[0].image_url.url, 'https://example.invalid/image');
    assert.equal(body.response_format.json_schema.strict, true);
    assert.deepEqual(body.response_format.json_schema.schema.properties.ideas.required, ['idea_1', 'idea_2']);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ideas":{"idea_2":"Second","idea_1":"First"}}' } }], usage: { cost: 0.125, prompt_tokens: 8 } });
  });
  const result = await generateGeminiChat('evolink', 'fixture', buildGeminiChat(multimodal, {}, true, false, 2), signal, true, false, 2);
  assert.deepEqual(calls, ['https://files-api.evolink.ai/api/v1/files/upload/base64', 'https://direct.evolink.ai/v1/chat/completions']);
  assert.deepEqual(JSON.parse(result.text), ['First', 'Second']);
  assert.equal(result.usageMetadata.textProvider, 'evolink');
  assert.equal(result.usageMetadata.providerCost, 0.125);
});

test('generateGeminiChat forwards gemini-4-neon to fal, openrouter and evolink with its exact model ID', async t => {
  for (const [provider, expectedModel] of [['fal', 'google/gemini-4-neon'], ['openrouter', 'google/gemini-4-neon'], ['evolink', 'gemini-4-neon']]) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(url);
      if (url.includes('/files/upload/')) return Response.json({ success: true, data: { file_url: 'https://example.invalid/image' } });
      assert.equal(body.model, expectedModel);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Enhanced prompt.' } }], usage: { cost: 0.05 } });
    });
    const result = await generateGeminiChat(provider, 'fixture', buildGeminiChat(multimodal, {}, false, false), signal, false, false, undefined, 'gemini-4-neon');
    assert.equal(result.text, 'Enhanced prompt.');
    assert.equal(calls.length, provider === 'evolink' ? 2 : 1);
  }
});

test('failed EvoLink image upload cannot submit a paid completion', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false }));
  await assert.rejects(postTextChat('evolink', 'fixture', 'gemini-4-hydrogen', buildGeminiChat(multimodal, {}, false, false), signal), /No model request/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('EvoLink Opus uses Messages blocks, adaptive reasoning and the Anthropic schema shape', async t => {
  const { messages } = buildGeminiChat(multimodal, {}, false, false);
  const schema = { type: 'object', properties: { brief: { type: 'string' } } };
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://direct.evolink.ai/v1/messages');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'claude-opus-5-5');
    assert.deepEqual(body.messages[0].content, [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'Describe the image.' }]);
    assert.deepEqual(body.output_config, { effort: 'high', format: { type: 'json_schema', schema } });
    assert.equal(body.thinking.type, 'adaptive');
    return Response.json({});
  });
  await postEvoOpus('fixture', 'system', messages[0].content, 'high', schema, signal);
  assert.equal(fetch.mock.callCount(), 1);
});

test('only one canonical YouTube URL enables the native exception; chat rejects file references', () => {
  const video = { fileData: { fileUri: 'https://www.youtube.com/watch?v=abcdefghijk' } };
  assert.equal(hasYouTubeFootage({ parts: [video, ...multimodal.parts] }), true);
  assert.equal(hasYouTubeFootage({ parts: [video, video] }), false);
  assert.equal(hasYouTubeFootage({ parts: [{ fileData: { fileUri: `${video.fileData.fileUri}&list=playlist` } }] }), false);
  assert.equal(hasYouTubeFootage(multimodal), false);
  assert.throws(() => buildGeminiChat({ parts: [video, ...multimodal.parts] }, {}, false, false), /references/);
  assert.throws(() => buildGeminiChat(multimodal, { httpOptions: {} }, false, false), /configuration/);
});

function assertTextChoice(preferences, model, reasoningEffort) {
  assert.equal(preferences.model, model);
  assert.equal(preferences.reasoningEffort, reasoningEffort);
}

const astraFeatures = ['enhance', 'video_enhance', 'brainstorm'];

test('without an account loader, image and video Enhance and Brainstorm synchronously default to Astra high', () => {
  for (const feature of astraFeatures) {
    assertTextChoice(resolveTextModelPreferences(feature), 'gpt-6.3-astra', 'high');
  }
  for (const feature of [undefined, 'variation']) {
    assertTextChoice(resolveTextModelPreferences(feature), 'claude-opus-5.5', 'medium');
  }
});

for (const effort of ['medium', 'low']) {
  test(`Astra defaults leave shared Opus ${effort} and the stored feature map intact`, async t => {
    const saved = Object.freeze({ model: 'claude-opus-5.5', reasoningEffort: effort, thinkingLevel: 'LOW', featureModels: Object.freeze({}) });
    t.after(configureTextModelPreferences(async () => saved));
    for (const feature of astraFeatures) {
      assertTextChoice(await resolveTextModelPreferences(feature), 'gpt-6.3-astra', 'high');
    }
    assert.deepEqual(await resolveTextModelPreferences(), saved);
    assertTextChoice(await resolveTextModelPreferences('variation'), saved.model, effort);
  });
}

test('explicit Astra uses high for image and video Enhance and Brainstorm but not Variation', async t => {
  const model = 'gpt-6.3-astra';
  assert.equal(resolveTextModelId(model), model);
  const featureModels = { enhance: model, brainstorm: model, video_enhance: model, variation: model };
  t.after(configureTextModelPreferences(async () => ({ model: 'claude-opus-5.5', reasoningEffort: 'xhigh', thinkingLevel: 'MEDIUM', featureModels })));
  for (const feature of astraFeatures) {
    assertTextChoice(await resolveTextModelPreferences(feature), model, 'high');
  }
  assertTextChoice(await resolveTextModelPreferences('variation'), model, 'xhigh');
});

test('account feature model overrides do not change the shared model or an earlier job', async () => {
  const prefs = { model: 'gemini-4-hydrogen', featureModels: { video_enhance: 'claude-opus-5.5', brainstorm: 'gpt-6.2-sol' }, thinkingLevel: 'HIGH', reasoningEffort: 'low' };
  const dispose = configureTextModelPreferences(async () => prefs);
  try {
    const captured = await resolveTextModelPreferences('brainstorm');
    assertTextChoice(captured, 'gpt-6.2-sol', 'low');
    assertTextChoice(await resolveTextModelPreferences('enhance'), 'gpt-6.3-astra', 'high');
    assertTextChoice(await resolveTextModelPreferences('video_enhance'), 'claude-opus-5.5', 'low');
    assertTextChoice(await resolveTextModelPreferences('variation'), prefs.model, 'low');
    prefs.featureModels.brainstorm = 'claude-opus-5.5';
    assertTextChoice(await resolveTextModelPreferences('brainstorm'), 'claude-opus-5.5', 'low');
    assertTextChoice(captured, 'gpt-6.2-sol', 'low');
    assert.equal(resolveTextModelId('anthropic/claude-opus-5.5'), 'claude-opus-5.5');
    assert.equal(resolveTextModelId('arbitrary'), undefined);
  } finally { dispose(); }
});

test('text-free brainstorm requests constrain both idea preparation and dispatch exactly once', () => {
  const idea = 'An illuminated cinema marquee';
  assert.equal(buildBrainstormTextInstruction(false), '');
  assert.equal(applyBrainstormTextPolicy(idea, false), idea);
  assert.match(buildBrainstormTextInstruction(true), /overrides requests for visible text/);
  const prepared = applyBrainstormTextPolicy(idea, true);
  assert.match(prepared, /No text, no letters/);
  assert.equal(applyBrainstormTextPolicy(prepared, true), prepared);
});
