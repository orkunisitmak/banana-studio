import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Exercise the real preference resolver, provider selection, HTTP client and usage boundary.
const adapters = {
  authService: `export const account = {};
    export const supabase = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'fixture' } } } }) },
      rpc: name => ({ abortSignal: async () => {
        if (name !== 'get_provider_preferences') throw Error('Unexpected RPC: ' + name);
        return { data: account.pins };
      } }),
    };
    export const logUsage = async (...args) => account.usage.push(args);`,
  runtimeConfig: 'export const isLocalWorkspace = () => true;',
  storageService: 'export const refreshMediaAccessUrl = async url => url;',
  imageCompression: 'export const compressBase64Image = async data => ({ data, mimeType: "image/jpeg" });',
  openaiImageService: 'export function generateOpenAIImage() { throw Error("Unexpected image generation"); }',
};
const bundle = await build({
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
    export { account } from './src/services/authService';
    export { enhanceVideoPrompt, brainstormMuseVideo2 } from './src/services/geminiService';
    export { configureTextModelPreferences } from './src/lib/prompts/textModels';` },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'workspace-io', setup(b) {
    b.onResolve({ filter: /\/(authService|runtimeConfig|storageService|imageCompression|openaiImageService)$/ },
      ({ path }) => ({ path: path.split('/').at(-1), namespace: 'adapter' }));
    b.onLoad({ filter: /.*/, namespace: 'adapter' }, ({ path }) => ({ contents: adapters[path] }));
  } }],
});
const { account, enhanceVideoPrompt, brainstormMuseVideo2, configureTextModelPreferences } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const enhanceModel = 'gpt-6.2-sol';
const ideaModel = 'gemini-4-neon';
const usageMetadata = { input_tokens: 31, output_tokens: 29 };
function workspace(t, replies) {
  account.usage = [];
  account.pins = { [enhanceModel]: 'openai', [ideaModel]: 'evolink' };
  t.after(configureTextModelPreferences(async () => ({
    model: 'gpt-6.3-astra', reasoningEffort: 'low', thinkingLevel: 'MEDIUM',
    featureModels: { video_enhance: enhanceModel, brainstorm: ideaModel },
  })));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    if (endpoint === '/api/gemini-status') return Response.json({ providers: { openai: true, evolink: true, fal: true } });
    const request = JSON.parse(options.body);
    requests.push({ endpoint, ...request });
    assert.ok(replies.length, `unexpected request to ${endpoint}`);
    return Response.json({ text: replies.shift(), usageMetadata });
  });
  return requests;
}

const base = {
  mode: 'video', videoModel: 'muse-video-2', museVideo2Mode: 'text_to_video', videoOperation: 'generate',
  videoDuration: 8, videoAspectRatio: '9:16', videoQuality: '720p', audioEnabled: true,
  referenceImages: [], referenceVideos: [], referenceAudios: [], prompt: 'A boat turns.',
};
const first = { id: 'first', data: 'Zmlyc3Q=', mimeType: 'image/png' };
const second = { id: 'second', data: 'c2Vjb25k', mimeType: 'image/jpeg' };
const clip = { id: 'clip', url: 'https://media.invalid/source.mp4', mimeType: 'video/mp4', duration: 6, previousPrompt: 'A boat approaches a pier.' };
const voice = { id: 'voice', url: 'https://media.invalid/audio.wav', mimeType: 'audio/wav', duration: 42 };
const enhance = (config, options = {}) => enhanceVideoPrompt(config.prompt, config.referenceImages, config.videoDuration,
  config.videoModel, config.videoOperation, config.referenceVideos, config.referenceAudios, options,
  undefined, undefined, undefined, { mode: config.museVideo2Mode, aspectRatio: config.videoAspectRatio });

const scenes = [
  {
    config: { prompt: 'Deniz “İşte, ışık!” diyor. Tabelada "ÇIKIŞ @Image9" yazıyor.' },
    result: 'Deniz says “İşte, ışık!” once as the sign reads "ÇIKIŞ @Image9".',
    guidance: [/text alone/, /No media/, /9:16/],
  },
  {
    config: { museVideo2Mode: 'image_to_video', videoAspectRatio: 'adaptive', referenceImages: [first], prompt: 'Animate the boat.' },
    result: 'The boat tips gently from the opening pose, waves lapping against its hull.',
    guidance: [/exact first frame/, /closest to the first frame/, /9964/], labels: ['First frame'],
  },
  {
    config: { museVideo2Mode: 'reference_to_video', referenceImages: [second, { ...first, personId: 3, personName: 'İpek' }],
      referenceAudios: [voice], prompt: 'İpek from @Image2 says “Hoş geldin!” in @Audio1 at the pier from @Image1.' },
    result: 'At the pier from @Image1, İpek from @Image2 says “Hoş geldin!” in the voice of @Audio1.',
    guidance: [/Create a new scene/, /first 30 seconds/, /speaker and exact line/, /@Audio1.*42/],
    labels: ['@Image1: visual reference', '@Image2: identity group 3 ("İpek")'],
  },
  {
    config: { museVideo2Mode: 'video_to_video', referenceImages: [second], referenceVideos: [clip,
      { ...clip, id: 'motion', duration: 9, url: 'https://media.invalid/motion.mp4', previousPrompt: 'A tracking shot.' }],
      referenceAudios: [voice], prompt: 'Restyle @VIDEO_1 using @Image1, follow @VIDEO_2 and use the music from @Audio1.' },
    result: 'Restyle @Video1 with the palette from @Image1, camera motion from @Video2 and music from @Audio1.',
    guidance: [/do not continue it/, /@Video1.*6.*A boat approaches a pier.*@Video2.*9.*A tracking shot/, /User draft: Restyle @Video1.*follow @Video2/],
    labels: ['@Image1: visual reference'],
  },
  {
    config: { museVideo2Mode: 'continue_video', referenceImages: [first], referenceVideos: [{ ...clip, duration: 52 }],
      referenceAudios: [voice], videoAspectRatio: 'adaptive', prompt: 'The pilot from @Image1 calls out “Kıyı!” in the voice of @Audio1.' },
    result: 'Continue seamlessly as the pilot from @Image1 calls out “Kıyı!” with the voice of @Audio1.',
    guidance: [/only what happens next/, /the previous video/, /last 30 seconds/, /Hard cut to/, /only the new clip/, /closest to the first video/],
    labels: ['@Image1: visual reference'],
  },
];

for (const scene of scenes) {
  const config = Object.freeze({ ...base, ...scene.config });
  test(`Muse ${config.museVideo2Mode}: Enhance and Brainstorm route one text request each with the actual ordered inputs`, async t => {
    const ideas = ['Wide framing.', 'Slow pan.', 'Close tracking shot.'].map(camera => `${scene.result} ${camera}`);
    const requests = workspace(t, [scene.result, JSON.stringify(ideas)]);
    assert.equal(await enhance(config), scene.result);
    assert.deepEqual(await brainstormMuseVideo2(config, {}), ideas);
    assert.deepEqual(requests.map(r => [r.endpoint, r.model, r.provider, r.reasoningEffort, r.brainstormCount]), [
      ['/api/openai-text-generate', enhanceModel, 'openai', 'low', undefined],
      ['/api/gemini-generate', ideaModel, 'evolink', 'medium', 3],
    ]);
    assert.equal(requests[1].config.thinkingConfig.thinkingLevel, 'MEDIUM');
    assert.deepEqual(account.usage, ['video_enhance', 'brainstorm'].map((action, index) => [action, requests[index].model, config.prompt, 0, {
      targetVideoModel: config.videoModel, usageMetadata, referenceImageCount: config.referenceImages.length,
      referenceVideoCount: config.referenceVideos.length, referenceAudioCount: config.referenceAudios.length,
    }]));
    for (const [index, request] of requests.entries()) {
      assert.deepEqual(request.usageContext, { action: index ? 'brainstorm' : 'video_enhance', prompt: config.prompt });
      const parts = request.contents.parts;
      assert.deepEqual(parts.slice(0, -2), config.referenceImages.flatMap((image, i) => [
        { text: scene.labels[i] }, { inlineData: { data: image.data, mimeType: 'image/jpeg' } },
      ]));
      assert.match(parts.at(-1).text, /Preserve exact visible text.*quoted dialogue/);
      const guide = parts.at(-2).text;
      assert.ok(guide.includes(config.museVideo2Mode));
      assert.match(guide, /8 seconds at 720p/);
      assert.match(guide, /Synchronize effects/);
      assert.match(guide, index ? /JSON array of 3 strings/ : /one production prompt as plain prose/);
      assert.doesNotMatch(guide, /media\.invalid/);
      if (config.referenceVideos.length || config.referenceAudios.length) assert.match(guide, /never claim to have seen a video or heard audio/);
      if (config.museVideo2Mode === 'continue_video') assert.doesNotMatch(guide, /@Video/);
      for (const rule of scene.guidance) assert.match(guide, rule);
    }
  });
}

test('a blank Brainstorm brief can start from a first frame or text alone; supplied text settings win', async t => {
  const ideas = ['A slow push into the mist.', 'Ripples spread outward.', 'The tide rises.'];
  const requests = workspace(t, [JSON.stringify(ideas), JSON.stringify(ideas)]);
  for (const inputs of [base, scenes[1].config]) {
    const config = Object.freeze({ ...base, ...inputs, prompt: '' });
    assert.deepEqual(await brainstormMuseVideo2(config, { model: enhanceModel, reasoningEffort: 'medium', thinkingLevel: 'HIGH' }), ideas);
    assert.equal(requests.at(-1).model, enhanceModel);
    assert.equal(requests.at(-1).reasoningEffort, 'medium');
    assert.equal(requests.at(-1).contents.parts.filter(p => p.inlineData).length, config.referenceImages.length);
  }
});

test('invalid mode inputs, unreadable references and cancellation stop before text submission', async t => {
  const requests = workspace(t, []);
  for (const patch of [
    { videoDuration: 3 }, { videoDuration: 8.5 }, { videoOperation: 'extend' }, { referenceImages: [first] },
    { museVideo2Mode: 'video_to_video' }, { museVideo2Mode: 'continue_video', referenceVideos: [clip, clip] },
    { museVideo2Mode: 'image_to_video', referenceImages: [{ ...first, data: '' }] },
    { museVideo2Mode: 'reference_to_video', referenceImages: [first], prompt: 'Use @Image2.' },
  ]) {
    const config = { ...base, ...patch };
    await assert.rejects(enhance(config));
    await assert.rejects(brainstormMuseVideo2(config, {}));
  }
  await assert.rejects(enhance({ ...base, prompt: '  ' }));
  const options = { signal: AbortSignal.abort() };
  await assert.rejects(enhance(base, options), { name: 'AbortError' });
  await assert.rejects(brainstormMuseVideo2(base, options), { name: 'AbortError' });
  assert.deepEqual(requests, []);
  assert.deepEqual(account.usage, []);
});

test('reject malformed, duplicate or partial batches and invalid enhanced prompts without replacing the draft or retrying', async t => {
  const config = Object.freeze({ ...base, prompt: 'The sign reads “İYİ GÜNLER”.' });
  const firstIdea = 'Pan. The sign reads “İYİ GÜNLER”.';
  const secondIdea = 'Zoom. The sign reads “İYİ GÜNLER”.';
  const invalid = ['', null, '```text\nUnexpected\n```', '{"prompt":"truncated', 'The sign reads “GOOD DAY”.',
    'The sign reads “İYİ GÜNLER”. Repeat “İYİ GÜNLER”.', 'Track @Image1. “İYİ GÜNLER”', 'Use @Scene5. “İYİ GÜNLER”'];
  const malformed = ['not JSON', '[]', '{}', JSON.stringify([firstIdea, secondIdea]),
    JSON.stringify([firstIdea, secondIdea, `  ${firstIdea} `]), JSON.stringify([firstIdea, secondIdea, { prompt: firstIdea }]),
    ...invalid.map(value => JSON.stringify([firstIdea, secondIdea, value]))];
  const requests = workspace(t, [...invalid, ...malformed]);
  for (const _ of invalid) await assert.rejects(enhance(config), /draft was not changed/);
  for (const _ of malformed) await assert.rejects(brainstormMuseVideo2(config, {}), /draft was not changed/);
  assert.equal(requests.length, invalid.length + malformed.length);
  assert.equal(account.usage.length, requests.length);
});

test('a continuation cannot tag the previous video or silently drop an attached reference', async t => {
  const config = { ...base, ...scenes[4].config };
  const correct = scenes[4].result;
  const illegal = `${correct} Resume @Video1.`;
  const requests = workspace(t, [illegal, correct.replace('@Image1', '@image1'), JSON.stringify([correct, `Pan. ${correct}`, correct.replace('@Audio1', 'the pilot')])]);
  await assert.rejects(enhance(config), /reference labels/);
  await assert.rejects(enhance(config), /reference labels/);
  await assert.rejects(brainstormMuseVideo2(config, {}), /reference labels/);
  assert.equal(requests.length, 3);
});

test('image-to-video applies the 9964 Unicode code point limit to each result, not the whole batch', async t => {
  const config = { ...base, ...scenes[1].config };
  const atLimit = '𐐀'.repeat(9964);
  const tooLong = `${atLimit}x`;
  const ideas = ['Track the boat.', atLimit, 'Move closer.'];
  workspace(t, [atLimit, tooLong, JSON.stringify(ideas), JSON.stringify([...ideas.slice(0, 2), tooLong])]);
  assert.equal(await enhance(config), atLimit);
  await assert.rejects(enhance(config), /9964/);
  assert.deepEqual(await brainstormMuseVideo2(config, {}), ideas);
  await assert.rejects(brainstormMuseVideo2(config, {}), /9964/);
});
