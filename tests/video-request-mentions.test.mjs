import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const stubs = {
  authService: 'export const logUsage = async () => {}; export const supabase = { auth: { getSession: async () => ({ data: { session: { user: { id: "owner" }, access_token: "test" } } }) } };',
  providerRouting: 'export const selectProvider = async () => globalThis.__videoProvider;',
  storageService: `export const refreshMediaAccessUrl = async url => { globalThis.__mediaReads++; return url; };
    export const uploadBase64ToPublicUrl = async () => null, uploadBlobToPublicUrl = async () => null, uploadVideoBlobToPublicUrl = async () => null;`,
};
const bundle = await build({ entryPoints: ['src/services/runwayService.ts'], absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'video-fixtures', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|providerRouting)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: stubs[args.path] }));
  } }] });
const { createVideoTask } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const image = (id, extra) => ({ id, data: `https://media.test/${id.length}.png`, mimeType: 'image/png', width: 1024, height: 1024, ...extra });
// Saved photos carry IDs such as "saved-person:x:y"; tags store them percent-encoded.
const refs = [image('plain'), image('a.b*(c)+[d]$')];
const tag = '@REFERENCE[a.b*(c)%2B%5Bd%5D%24]';
const submit = async (t, provider, config) => {
  globalThis.__videoProvider = provider; globalThis.__mediaReads = 0;
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => { sent.push(JSON.parse(init.body)); return Response.json({ taskId: 'task', usageRecorded: true }); });
  const result = await createVideoTask({ mode: 'video', videoProvider: provider, videoOperation: 'generate', videoAspectRatio: '16:9', videoQuality: '720p', videoDuration: 5,
    referenceImages: refs, referenceVideos: [], referenceAudios: [], ...config }, { id: 'card' });
  return { sent, result };
};
const routes = [
  ['fal', { videoModel: 'seedance-2.5' }, '@image2'],
  ['evolink', { videoModel: 'seedance-2.5' }, '@image2'],
  ['openrouter', { videoModel: 'seedance-2.5' }, '@image2'],
  ['fal', { videoModel: 'minimax-h3', h3MaxMode: 'reference_to_video', videoQuality: '768p' }, 'Image 2'],
  ['evolink', { videoModel: 'minimax-h3', h3MaxMode: 'reference_to_video', videoQuality: '768p' }, 'Image 2'],
  ['fal', { videoModel: 'gemini-omni-1.2-flash' }, '<IMAGE_REF_1>'],
  ['fal', { videoModel: 'happy-wan' }, 'Image 2'],
  ['evolink', { videoModel: 'magi-2', magi2Mode: 'reference_to_video', videoQuality: '1080p' }, 'Image 2'],
  ['fal', { videoModel: 'muse-video-2', museVideo2Mode: 'reference_to_video' }, '@Image2'],
];

test('every video route names a mention from Image mode by its own numbering and reports a recorded usage row', async t => {
  for (const [provider, config, expected] of routes) {
    const label = `${config.videoModel} on ${provider}`;
    const { sent, result } = await submit(t, provider, { ...config, prompt: `Push in on ${tag}'deki araba; the sign reads "${tag}".` });
    assert.equal(sent.length, 1, label);
    assert.equal(sent[0].prompt, `Push in on ${expected}'deki araba; the sign reads "${tag}".`, label);
    assert.equal(result.usageRecorded, true, label);
  }
});

test('Seedance and H3 Max frames keep their roles for a mention from Image mode', async t => {
  const frames = [image('start', { isFirstFrame: true }), image('end', { isLastFrame: true })];
  const prompt = 'Move from @REFERENCE[start] to @REFERENCE[end].';
  const seedance = await submit(t, 'fal', { videoModel: 'seedance-2.5', referenceImages: frames, prompt });
  assert.ok(seedance.sent[0].prompt.endsWith('Move from the provided first frame to the provided last frame.'));
  const h3 = await submit(t, 'fal', { videoModel: 'minimax-h3', h3MaxMode: 'image_to_video', videoQuality: '768p', referenceImages: frames, prompt });
  assert.equal(h3.sent[0].prompt, 'Move from the start image to the end image.');
});

test('a mention of a removed picture stops before any reference is read or sent', async t => {
  for (const [provider, config] of routes.slice(0, 4)) {
    await assert.rejects(submit(t, provider, { ...config, prompt: 'Push in on @REFERENCE[removed].' }), /no longer attached/);
    assert.equal(globalThis.__mediaReads, 0, `${config.videoModel} on ${provider}`);
  }
});

test('an email address ending in @me.com is plain text on every video route', async t => {
  for (const [provider, config] of routes) {
    const { sent } = await submit(t, provider, { ...config, prompt: 'Write info@me.com on the van.' });
    assert.equal(sent[0].prompt, 'Write info@me.com on the van.', `${config.videoModel} on ${provider}`);
  }
});

test('prompts without references and with twenty references stay correct', async t => {
  const text = await submit(t, 'evolink', { videoModel: 'seedance-2.5', referenceImages: [], prompt: 'A cat naps.' });
  assert.equal(text.sent[0].prompt, 'A cat naps.');
  const many = Array.from({ length: 20 }, (_, i) => image(`photo-${i + 1}`));
  const all = await submit(t, 'evolink', { videoModel: 'seedance-2.5', referenceImages: many, prompt: many.map(ref => `@REFERENCE[${ref.id}]`).join(' ') });
  assert.equal(all.sent[0].prompt, many.map((_, i) => `@image${i + 1}`).join(' '));
});
