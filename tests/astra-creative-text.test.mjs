import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Keep the real preference resolver, provider selection, service and HTTP client.
const adapters = {
  authService: `export const account = {};
    export const supabase = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'fixture' } } } }) },
      rpc: name => ({ abortSignal: async () => {
        if (name !== 'get_provider_preferences') throw Error('Unexpected RPC: ' + name);
        return { data: account.pins };
      } }),
    };
    export const logUsage = async (action, model) => account.usage.push([action, model]);`,
  runtimeConfig: 'export const isLocalWorkspace = () => true;',
  storageService: 'export const refreshMediaAccessUrl = async url => url;',
  imageCompression: 'export const compressBase64Image = async data => ({ data, mimeType: "image/jpeg" });',
  openaiImageService: 'export function generateOpenAIImage() { throw Error("Unexpected image request"); }',
};
const bundle = await build({
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
    export { account } from './src/services/authService';
    export { enhancePrompt, brainstormIdeas, enhanceVideoPrompt, generatePromptVariation } from './src/services/geminiService';
    export { configureTextModelPreferences, resolveTextModelPreferences } from './src/lib/prompts/textModels';
    export { createPromptPreparation } from './src/lib/prompts/promptPreparation';
    export { createBrainstormBatch } from './src/lib/brainstorm/brainstormGeneration';` },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'workspace-io', setup(b) {
    b.onResolve({ filter: /\/(authService|runtimeConfig|storageService|imageCompression|openaiImageService)$/ },
      ({ path }) => ({ path: path.split('/').at(-1), namespace: 'adapter' }));
    b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({ path }) => ({ contents: adapters[path] }));
  } }],
});
const { account, enhancePrompt, brainstormIdeas, enhanceVideoPrompt, generatePromptVariation, configureTextModelPreferences,
  resolveTextModelPreferences, createPromptPreparation, createBrainstormBatch } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const astra = 'gpt-6.3-astra';
const opus = 'claude-opus-5.5';
const image = { id: 'fixture', data: 'AAAA', mimeType: 'image/jpeg' };
const prompt = 'A lighthouse at sunset.';

function workspace(t, { pins = {}, featureModels = {}, ideas = [], effort = 'low' } = {}) {
  account.pins = pins;
  account.usage = [];
  t.after(configureTextModelPreferences(async () => ({ model: opus, reasoningEffort: effort, thinkingLevel: 'MEDIUM', featureModels })));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    if (endpoint === '/api/gemini-status') {
      return Response.json({ providers: { fal: true, evolink: true, openai: true, openrouter: true, gemini: true, anthropic: true } });
    }
    const body = JSON.parse(options.body);
    requests.push({ endpoint, ...body });
    return Response.json({ text: body.usageContext.action === 'brainstorm' ? JSON.stringify(ideas) : 'Golden light over the waves.' });
  });
  return requests;
}

function assertRoute(request, action, endpoint, provider, model, effort) {
  assert.equal(request.endpoint, endpoint);
  assert.equal(request.provider, provider);
  assert.equal(request.model, model);
  assert.equal(request.reasoningEffort, effort);
  assert.deepEqual(request.usageContext, { action, prompt });
}

for (const [pin, endpoint] of [[undefined, '/api/openrouter-text-generate'], ['openrouter', '/api/openrouter-text-generate'],
  ['openai', '/api/openai-text-generate'], ['evolink', '/api/openai-text-generate']]) {
  test(`image Enhance sends Astra high via ${pin || 'default fal'} and attributes usage to Astra`, async t => {
    const requests = workspace(t, { pins: pin ? { [astra]: pin } : {} });
    assert.equal(await enhancePrompt(prompt), 'Golden light over the waves.');
    assert.equal(requests.length, 1);
    assertRoute(requests[0], 'enhance', endpoint, pin || 'fal', astra, 'high');
    assert.deepEqual(account.usage, [['enhance', astra]]);
  });

  test(`video Enhance sends Astra high via ${pin || 'default fal'} and attributes usage to Astra`, async t => {
    const requests = workspace(t, { pins: pin ? { [astra]: pin } : {} });
    const result = await enhanceVideoPrompt(prompt, [{ ...image, isFirstFrame: true }], 8, 'gemini-omni-1.2-flash');
    assert.equal(result, 'Golden light over the waves.');
    assert.equal(requests.length, 1);
    assertRoute(requests[0], 'video_enhance', endpoint, pin || 'fal', astra, 'high');
    const { parts } = requests[0].contents;
    assert.deepEqual(parts.find(part => part.inlineData).inlineData, { data: image.data, mimeType: image.mimeType });
    assert.ok(parts.some(part => part.text?.includes('image_to_video') && part.text.includes(prompt)));
    assert.deepEqual(account.usage, [['video_enhance', astra]]);
  });
}

test('gallery whole-image Enhance records the same Astra high settings sent with the source', async t => {
  const requests = workspace(t, { effort: 'medium' });
  const options = await resolveTextModelPreferences('enhance');
  const source = { ...image, isEditSource: true, editScope: 'image' };
  await enhancePrompt(prompt, [source], { imageModel: 'gpt-image-2.6-sunburst', imageOperation: 'edit', aspectRatio: '1:1', resolution: '1K' }, options);
  assert.equal(requests.length, 1);
  assertRoute(requests[0], 'enhance', '/api/openrouter-text-generate', 'fal', astra, 'high');
  assert.deepEqual(requests[0].contents.parts.find(part => part.inlineData).inlineData, { data: image.data, mimeType: image.mimeType });
  assert.deepEqual(createPromptPreparation('enhance', options), { action: 'enhance', model: astra, reasoningEffort: 'high' });
});

test('Brainstorm sends one structured Astra request and records high on each prepared image', async t => {
  const ideas = [
    { prompt: 'On the pier.', wardrobe: [{ personId: 1, outfit: 'a yellow jacket' }] },
    { prompt: 'By the rocks.', wardrobe: [{ personId: 1, outfit: 'a blue sweater' }] },
  ];
  const requests = workspace(t, { pins: { [astra]: 'evolink' }, ideas });
  const { model, reasoningEffort, thinkingLevel } = await resolveTextModelPreferences('brainstorm');
  const generate = t.mock.fn(async () => ({ ok: true }));
  const patch = t.mock.fn();
  const batch = createBrainstormBatch({
    settings: { prompt, imageModel: 'gemini-3-pro-image-preview', aspectRatio: '16:9', resolution: '1K', count: 1,
      referenceImages: [{ ...image, personId: 1 }] },
    category: 'youtube_thumbnail', ideaCount: ideas.length, textModel: model, reasoningEffort, thinkingLevel,
  }, null, {
    prepare: (draft, count, task) => brainstormIdeas(draft.referenceImages, draft.imagePromptCategory, draft.prompt, undefined, count, draft, task),
    generate, patch,
  });
  assert.equal((await batch.run()).completed, ideas.length, patch.mock.calls[0]?.arguments[1].error);
  assert.equal(requests.length, 1);
  assertRoute(requests[0], 'brainstorm', '/api/openai-text-generate', 'evolink', astra, 'high');
  assert.equal(requests[0].brainstormFormat, 'wardrobe');
  assert.equal(requests[0].brainstormCount, ideas.length);
  assert.deepEqual(account.usage, [['brainstorm', astra]]);
  for (const [index, idea] of ideas.entries()) {
    const [card, settings] = generate.mock.calls[index].arguments;
    assert.ok(settings.prompt.includes(idea.wardrobe[0].outfit));
    assert.deepEqual(settings.promptPreparation, { action: 'brainstorm', model: astra, reasoningEffort: 'high' });
    assert.deepEqual(card.promptPreparation, settings.promptPreparation);
  }
});

test('explicit feature models keep their own routes and use the saved reasoning or thinking setting', async t => {
  const featureModels = { enhance: 'gpt-6.2-sol', brainstorm: 'gemini-4-neon' };
  const pins = { [featureModels.enhance]: 'openai', [featureModels.brainstorm]: 'gemini' };
  const requests = workspace(t, { featureModels, pins, ideas: ['Birds on the pier.'] });
  await enhancePrompt(prompt);
  await brainstormIdeas([], 'simple', prompt, undefined, 1);
  assert.equal(requests.length, 2);
  assertRoute(requests[0], 'enhance', '/api/openai-text-generate', 'openai', featureModels.enhance, 'low');
  assertRoute(requests[1], 'brainstorm', '/api/gemini-generate', 'gemini', featureModels.brainstorm, 'medium');
  assert.equal(requests[1].config.thinkingConfig.thinkingLevel, 'MEDIUM');
});

test('a saved video Enhance model uses its pinned provider and saved effort without changing image Enhance', async t => {
  const sol = 'gpt-6.2-sol';
  const requests = workspace(t, { featureModels: { video_enhance: sol }, pins: { [sol]: 'openai' }, effort: 'low' });
  await enhanceVideoPrompt(prompt, [], 8, 'gemini-omni-1.2-flash');
  await enhancePrompt(prompt);
  assert.equal(requests.length, 2);
  assertRoute(requests[0], 'video_enhance', '/api/openai-text-generate', 'openai', sol, 'low');
  assertRoute(requests[1], 'enhance', '/api/openrouter-text-generate', 'fal', astra, 'high');
  assert.deepEqual(account.usage, [['video_enhance', sol], ['enhance', astra]]);
});

test('image Variation still dispatches with shared Opus preferences', async t => {
  const requests = workspace(t, { pins: { [opus]: 'anthropic' } });
  await generatePromptVariation(prompt);
  assert.equal(requests.length, 1);
  assertRoute(requests[0], 'variation', '/api/anthropic-text-generate', 'anthropic', opus, 'low');
  assert.deepEqual(account.usage, [['variation', opus]]);
});
