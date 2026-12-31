import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, transformSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const fixture = { rows: new Map() };
globalThis.__variationJobs = fixture;
const stubs = {
  providerRouting: 'export const selectProvider=async()=>"openai";',
  authService: 'export const supabase={}; export const getSession=async()=>({access_token:"synthetic",user:{id:"owner"}});',
  storageService: 'export const getImageById=async id=>globalThis.__variationJobs.rows.get(id); export const uploadBase64ToPublicUrl=async()=>{throw new Error("No references expected")}; export const refreshMediaAccessUrl=async url=>url;',
};
const pattern = new RegExp(`/(${Object.keys(stubs).join('|')})$`);
const bundle = await build({ stdin: { contents: `
  export { generateOpenAIImage } from './src/services/openaiImageService';
  export { mergeRecreateMedia } from './src/lib/gallery/recreateDraft';
`, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'variation-backend', setup(b) {
  b.onResolve({ filter: pattern }, args => ({ path: args.path.match(pattern)[1], namespace: 'fixture' }));
  b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: stubs[args.path] }));
} }] });
const { generateOpenAIImage, mergeRecreateMedia } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
// Keep the actual App handler and the actual enqueue/deduplication/queue code.
const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const handleGenerateVariation = async');
const end = source.indexOf('  // The limit is checked', start);
const compiled = transformSync(`module.exports = env => {
  const SEEDREAM_MODEL='seedream-5.5', isOpenAIImageModel=m=>m==='gpt-image-2.6-sunburst', ownImageJobsRef={current:new Set()}, variationsStartingRef={current:new Set()},
    selectProvider=async()=>"openai", getImageOperation=()=>"generate", resolveImageDraft=c=>c;
  const { config, currentFolderId, toast, resolveImageModel, getImageById, mergeRecreateMedia, resolveTextModelPreferences, generatePromptVariation,
    createPromptPreparation, DEFAULT_VIDEO_MODEL, getOpenAIImageOptions, getOpenAIImageSize,
    setGeneratedMedia, setActiveRequests, prepareProtectedImageSource, generateMedia, finishProtectedImageEdit,
    assertWorkspaceSession, saveImage, mergeSavedMedia, parseErrorMessage } = env;
  ${source.slice(source.indexOf('  const runImageGeneration ='), source.indexOf('  const handleGenerate = async'))}
  ${source.slice(start,end)}; return handleGenerateVariation;
};`, { loader: 'ts', format: 'cjs' }).code;
function setup(t, failPrompt, getImageById = async () => assert.fail('No missing references')) {
  fixture.rows = new Map(); let media = [], active = 0, toastId = 0;
  const requests = [], errors = [], calls = { loading: 0, prompt: 0, generate: 0 };
  // Privacy settings can coarsen the browser clock; two independent responses may also settle in one millisecond.
  t.mock.method(Date, 'now', () => 1793349000000);
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/openai-image-enqueue');
    const body = JSON.parse(init.body); requests.push(body);
    if (body.displayPrompt === failPrompt) return new Response(JSON.stringify({ error: 'Synthetic enqueue failure' }), { status: 400 });
    fixture.rows.set(body.id, { id: body.id, prompt: body.displayPrompt, url: `https://storage.invalid/${body.id}.png`, status: 'completed', mediaType: 'image', openaiStartedAt: Date.now() });
    return new Response(JSON.stringify({ id: body.id, durable: true }), { status: 202 });
  });
  const mod = { exports: {} }; new Function('module', compiled)(mod);
  const handler = mod.exports({ config: { imageModel: 'gpt-image-2.6-sunburst' }, currentFolderId: 'folder',
    toast: { loading: () => (calls.loading++, ++toastId), updateToast() {}, dismissToast() {}, success() {}, error: (...args) => errors.push(args) },
    resolveImageModel: value => value, getImageById, mergeRecreateMedia,
    resolveTextModelPreferences: async () => ({ model: 'gpt-6.2-sol' }), generatePromptVariation: async prompt => (calls.prompt++, `Variation of ${prompt}`),
    createPromptPreparation: () => ({ kind: 'variation' }), DEFAULT_VIDEO_MODEL: 'seedance-2.5',
    getOpenAIImageOptions: () => ({}), getOpenAIImageSize: () => '1024x1024',
    setGeneratedMedia: update => { media = update(media); }, setActiveRequests: update => { active = update(active); },
    prepareProtectedImageSource: async () => undefined,
    generateMedia: (config, progress, _created, context) => (calls.generate++, generateOpenAIImage(config, config.prompt, context, progress)),
    finishProtectedImageEdit: async generated => generated, assertWorkspaceSession: async () => {},
    saveImage: async () => assert.fail('Durable worker results are already saved'), mergeSavedMedia: value => value,
    parseErrorMessage: error => ({ title: 'Generation failed', message: error.message }),
  });
  const original = prompt => ({ id: prompt, prompt, mediaType: 'image', aspectRatio: '1:1', resolution: '1K', imageModel: 'gpt-image-2.6-sunburst', referenceImages: [] });
  return { run: (prompt, patch) => handler({ ...original(prompt), ...patch }), runVideo: id => handler({ ...original(id), mediaType: 'video', videoModel: 'seedance-2.5' }), calls, requests, errors, media: () => media, active: () => active };
}
test('variation refuses a partial reference manifest before asking either provider', async t => {
  const kept = { id: 'kept', data: 'data:image/png;base64,eA==', mimeType: 'image/png' };
  const reads = [];
  const f = setup(t, undefined, async id => {
    reads.push(id);
    return { id, imageGenerationReferenceIds: ['kept'], referenceImages: [kept] };
  });
  await f.run('portrait', { imageGenerationReferenceIds: ['kept', 'missing'], referenceImages: [kept] });
  assert.deepEqual(reads, ['portrait']);
  assert.match(f.errors[0][1], /reference images could not be restored/);
  assert.equal(f.calls.prompt, 0);
  assert.equal(f.calls.generate, 0);
  assert.deepEqual(f.media(), []);
});
test('concurrent variations sharing a clock tick enqueue distinct jobs and retain both results', async t => {
  const f = setup(t);
  await Promise.all([f.run('portrait'), f.run('landscape')]);
  assert.equal(f.requests.length, 2, 'different variations must not coalesce into one durable job');
  assert.equal(new Set(f.requests.map(request => request.id)).size, 2);
  assert.equal(new Set(f.media().map(media => media.id)).size, 2);
  assert.deepEqual(f.media().map(media => media.prompt).sort(), ['Variation of landscape', 'Variation of portrait']);
  assert.equal(f.active(), 0); assert.deepEqual(f.errors, []);
});
test('a second click while the same variation is being prepared does not start another paid job', async t => {
  const f = setup(t);
  await Promise.all([f.run('portrait'), f.run('portrait')]);
  assert.deepEqual([f.calls.prompt, f.requests.length, f.media().length], [1, 1, 1]);
  await f.run('portrait');
  assert.equal(f.requests.length, 2, 'the next variation is a new choice');
});
test('one failed concurrent variation leaves the other result intact and retry gets its own job', async t => {
  const f = setup(t, 'Variation of landscape');
  await Promise.all([f.run('portrait'), f.run('landscape')]);
  assert.equal(f.requests.length, 2);
  assert.equal(f.media().filter(media => media.status === 'completed').length, 1);
  assert.equal(f.media().find(media => media.status === 'completed').prompt, 'Variation of portrait');
  assert.equal(f.media().filter(media => media.status === 'failed').length, 1);
  assert.equal(f.active(), 0);
  await f.run('retry');
  assert.equal(new Set(f.requests.map(request => request.id)).size, 3);
  assert.equal(f.media().filter(media => media.status === 'completed').length, 2);
  assert.equal(f.active(), 0);
});
test('only an image the server accepted can offer saved-file recovery after it fails', async t => {
  const f = setup(t, 'Variation of refused');
  await f.run('refused');
  assert.equal(f.media()[0].status, 'failed');
  assert.equal(f.media()[0].imageNotSubmitted, true);
  const accept = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const response = await accept(url, init), { id } = JSON.parse(init.body);
    fixture.rows.set(id, { ...fixture.rows.get(id), url: '', status: 'failed', error: 'Synthetic provider failure' });
    return response;
  });
  await f.run('accepted');
  const failed = f.media().find(media => media.prompt === 'Variation of accepted');
  assert.equal(failed.status, 'failed');
  assert.equal(failed.imageNotSubmitted, false);
});
test('variation on a video does nothing: no prompt rewrite, no provider request, no image generation', async t => {
  const f = setup(t);
  await f.run('image-control');
  assert.deepEqual(f.calls, { loading: 1, prompt: 1, generate: 1 }, 'the same handler does run for an image');
  assert.equal(f.requests.length, 1);
  const before = { calls: { ...f.calls }, requests: f.requests.length, media: f.media().length };
  await f.runVideo('clip');
  assert.deepEqual(f.calls, before.calls);
  assert.equal(f.requests.length, before.requests);
  assert.equal(f.media().length, before.media);
  assert.equal(f.active(), 0); assert.deepEqual(f.errors, []);
});
