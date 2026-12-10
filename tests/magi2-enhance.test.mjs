import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Exercise the actual Enhance service, model routing client and serialized HTTP body.
// Only workspace I/O, the image encoder and the external fetch are substituted.
const adapters = {
  authService: 'export const supabase = {auth:{getSession:async()=>({data:{session:null}})}}; export const logUsage=async()=>{};',
  storageService: 'export const refreshMediaAccessUrl=async url=>url;',
  providerRouting: 'export const selectProvider=async()=>"openai"; export const getProviderPreferences=async()=>({}); export const getProviderAvailability=async()=>({});',
  imageCompression: 'export const compressBase64Image=async data=>({data});',
  openaiImageService: 'export function generateOpenAIImage(){throw Error("unexpected image generation")}',
};
const bundle = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  stdin: { contents: `export { enhanceVideoPrompt } from './src/services/geminiService';
    export { getMagi2Prompt } from './src/lib/video/magi2Config';
    export { getPromptEnhancementTarget, isEnhancedPromptStale } from './src/types';`, resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'workspace-io', setup(b) {
    b.onResolve({ filter: /^\.\/(authService|storageService|providerRouting|imageCompression|openaiImageService)$/ }, ({path}) => ({ path: path.slice(2), namespace: 'adapter' }));
    b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({path}) => ({ contents: adapters[path] }));
  } }],
});
const { enhanceVideoPrompt, getMagi2Prompt, getPromptEnhancementTarget, isEnhancedPromptStale } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const textCaption = JSON.stringify({
  global_layer: { description: 'The sign reads "@IMAGE_9".' },
  dynamic_layer: { timeline_segments: [{ segment_basic_info: { timestamp_range: '00:00.0-00:30.0', segment_description: 'The camera pans.' } }] },
});
const imageCaption = JSON.stringify({
  global_caption: { core_caption: 'A slow turn' }, reference_bank: [],
  shot_timeline: [{ action: 'Turn slowly.', time_range: [0, 4] }], audio_event_timeline: [], visible_text: [], generation_requirements: [],
});

async function rewrite(t, { draft, mode = 'text_only', model = 'magi-2', images = [], videos = [], audios = [], duration = 30,
  ratio = '9:16', audioEnabled = true, response = model !== 'magi-2' ? 'The camera pans.' : mode === 'image_to_video' ? imageCaption : textCaption }) {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: response }));
  const result = await enhanceVideoPrompt(draft, images, duration, model, 'generate', videos, audios,
    { model: 'gpt-6.2-sol', reasoningEffort: 'low', thinkingLevel: 'MEDIUM' }, undefined,
    model === 'magi-2' ? { mode, audioEnabled, aspectRatio: ratio } : undefined);
  assert.equal(result, response);
  assert.equal(fetch.mock.calls.length, 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, '/api/openai-text-generate');
  const request = JSON.parse(options.body);
  assert.equal(request.model, 'gpt-6.2-sol');
  assert.equal(request.reasoningEffort, 'low');
  assert.deepEqual(request.usageContext, { action: 'video_enhance', prompt: draft });
  const parts = request.contents.parts;
  assert.match(parts.at(-1).text, /Preserve exact visible text.*quoted dialogue/);
  return { parts, guide: parts.at(-2).text };
}

test('basic MAGI-2 Enhance sends the text caption schema, selected timeline and original brief to the text model', async t => {
  const draft = 'Kamera yaklaşır. Tabelada “Açık” yazıyor.';
  const { parts, guide } = await rewrite(t, { draft, duration: 30, ratio: '9:16', audioEnabled: false });
  assert.equal(parts.length, 2);
  assert.ok(guide.endsWith(draft));
  assert.match(guide, /Silent video/);
  const schema = JSON.parse(guide.slice(guide.indexOf('{"global_layer"'), guide.indexOf('\nSet video_metadata')));
  assert.deepEqual(schema.global_layer.video_metadata, { duration: 30, aspect_ratio: '9:16' });
  assert.ok(schema.dynamic_layer.timeline_segments[0].causal_events);
  assert.match(guide, /no media are attached/);
  assert.doesNotMatch(guide, /shot_timeline|10-second/);
});

test('image mode sends ordered frame pixels and requests the image caption and motion timeline', async t => {
  const first = { id: 'a', mimeType: 'image/jpeg', data: 'Zmlyc3Q=', isFirstFrame: true };
  const last = { id: 'b', mimeType: 'image/jpeg', data: 'bGFzdA==', isLastFrame: true };
  const { parts, guide } = await rewrite(t, { draft: 'Turn slowly.', mode: 'image_to_video', images: [last, first], duration: 4, ratio: 'adaptive' });
  assert.deepEqual(parts.slice(0, 4), [{ text: 'First frame' }, { inlineData: { mimeType: first.mimeType, data: first.data } },
    { text: 'Last frame' }, { inlineData: { mimeType: last.mimeType, data: last.data } }]);
  for (const key of ['global_caption', 'reference_bank', 'shot_timeline', 'audio_event_timeline', 'visible_text', 'generation_requirements']) assert.ok(guide.includes(`"${key}"`));
  assert.match(guide, /0\.0 to 4\.0/);
  assert.match(guide, /adaptive \(match the first frame\)/);
  assert.match(guide, /supplied Last frame/);
  assert.doesNotMatch(guide, /global_layer/);
});

test('audio-only reference mode sends roles without inventing frames or exposing media URLs', async t => {
  const clip = { id: 'beat', url: 'https://media.example.com/rhythm.wav', duration: 4 };
  const { parts, guide } = await rewrite(t, { draft: 'Flash with @AUDIO_1.', mode: 'reference_to_video', audios: [clip] });
  assert.equal(parts.length, 2);
  assert.match(guide, /Omni-reference: 0 images, 0 videos, 1 audio clips/);
  assert.match(guide, /not first or last frames/);
  assert.match(guide, /unheard audio/);
  assert.match(guide, /"global_layer"/);
  assert.match(guide, /User draft: Flash with Audio 1\./);
  assert.ok(!guide.includes(clip.url));
});

test('other video models sharing this path still request their natural-language prompt', async t => {
  const { guide } = await rewrite(t, { draft: 'Pan slowly.', model: 'gemini-omni-1.2-flash', duration: 8 });
  assert.match(guide, /Gemini Omni 1\.2 Flash, mode text_to_video, 8 seconds/);
  assert.match(guide, /Use natural language/);
  assert.doesNotMatch(guide, /MAGI-2|global_layer|shot_timeline/);
});

test('completed captions pass through generation byte-for-byte; ordinary prompts still resolve their editor references', () => {
  const inputs = { referenceImages: [{ id: 'sign' }], magi2Mode: 'reference_to_video' };
  assert.equal(getMagi2Prompt({ ...inputs, prompt: textCaption }), textCaption);
  assert.equal(getMagi2Prompt({ ...inputs, prompt: '  Track @IMAGE_1.  ' }), 'Track Image 1.');
});

test('MAGI-2 Enhance rejects prose, truncated JSON, wrong mode, and empty timelines', async t => {
  for (const response of ['Just text.', '{"global_layer":', imageCaption, '{"global_layer":{},"dynamic_layer":{"timeline_segments":[]}}']) {
    await assert.rejects(rewrite(t, { draft: 'Pan.', response }), /valid JSON caption with a shot timeline/);
  }
  await assert.rejects(rewrite(t, { draft: 'Animate.', mode: 'image_to_video', images: [{ data: 'Zmlyc3Q=', mimeType: 'image/jpeg' }],
    response: JSON.stringify({ ...JSON.parse(imageCaption), shot_timeline: [] }) }), /valid JSON caption with a shot timeline/);
});

test('invalid MAGI-2 durations fail before any text request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected request'); });
  for (const duration of [3, 6.5, 31]) {
    await assert.rejects(enhanceVideoPrompt('Pan.', [], duration, 'magi-2'), /whole MAGI-2 duration from 4 to 30/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('ratio changes invalidate a MAGI-2 caption but not an Omni prose prompt', () => {
  for (const videoModel of ['magi-2', 'gemini-omni-1.2-flash']) {
    const config = { mode: 'video', videoModel, videoDuration: 8, videoAspectRatio: '16:9', referenceImages: [], originalPrompt: 'Pan.' };
    const enhanced = { ...config, ...getPromptEnhancementTarget(config) };
    assert.equal(isEnhancedPromptStale(enhanced), false);
    assert.equal(isEnhancedPromptStale({ ...enhanced, videoAspectRatio: '9:16' }), videoModel === 'magi-2');
  }
});
