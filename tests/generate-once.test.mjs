import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

// Runs the app's real submission and resume handlers; only providers, storage and React state are faked.
const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const handlers = [];
const collect = node => {
  if (ts.isVariableDeclaration(node) && ['handleGenerate', 'resumeVideoPolling', 'resumePendingImage'].includes(node.name.getText(app))) handlers.push(`const ${node.getText(app)};`);
  ts.forEachChild(node, collect);
};
collect(app);
const libraries = ['types', 'lib/images/imageDraftValidation', 'lib/video/videoDraftValidation', 'lib/images/openaiImage', 'lib/images/imageOperation', 'lib/images/seedream55', 'lib/gallery/galleryEditJobs',
  'lib/video/falSeedance25', 'lib/video/happyWan', 'lib/video/museVideo2', 'lib/video/h3Max', 'lib/video/h3MaxConfig', 'lib/video/evoH3MaxConfig', 'lib/gallery/recreateDraft', 'lib/gallery/stuckPending'];
const out = await build({ stdin: { contents: libraries.map(path => `export * from './src/${path}';`).join('\n'), resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node' });
const real = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const { outputText } = ts.transpileModule(`${handlers.join('\n')} return { handleGenerate, resumeVideoPolling, resumePendingImage };`, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.None } });
const create = new Function('env', `with (env) { ${outputText} }`);

const image = { mode: 'image', prompt: 'A red fox', count: 2, imageModel: 'gpt-image-2.6-sunburst', aspectRatio: '1:1', resolution: '1K', referenceImages: [], referenceVideos: [], referenceAudios: [] };
const video = { ...image, mode: 'video', videoModel: 'seedance-2.5', videoProvider: 'evolink', videoOperation: 'generate', videoDuration: 5, videoQuality: '720p', videoAspectRatio: '16:9', audioEnabled: true };
const session = (stubs = {}) => {
  const state = { media: [], active: 0, toasts: [], open: new Set(), paid: 0, usage: 0 };
  const toast = { loading: title => { state.open.add(title); return title; }, dismissToast: id => { state.open.delete(id); }, updateToast() {} };
  for (const level of ['info', 'success', 'warning', 'error']) toast[level] = title => state.toasts.push(`${level}:${title}`);
  const handlers = create({ ...real, config: image, userId: 'owner', currentFolderId: null, supabase: null, toast, console: { error() {}, warn() {} },
    recreateLoadingRef: { current: null }, generateStartingRef: { current: false }, deletedMediaIdsRef: { current: new Set() },
    DeletedVideoError: class extends Error {}, FalImageTaskFailedError: class extends Error {},
    selectProvider: async () => 'evolink', assertWorkspaceSession: async () => {},
    setGeneratedMedia: update => { state.media = update(state.media); }, setActiveRequests: update => { state.active = update(state.active); }, setGenerationProgress() {},
    runImageGeneration: async () => { state.paid++; return { ok: true }; },
    createPendingVideo: async () => true, refreshVideoSubmission: async () => true, deleteImage: async () => {}, savePreparedVideoReferences: async () => {},
    createVideoTask: async () => { state.paid++; return { taskId: 'task', provider: 'evolink', endpoint: 'seedance', referenceVideos: [], referenceAudios: [] }; },
    updateVideoStatus: async () => {}, updateImageStatus: async () => {}, logVideoUsage: () => { state.usage++; },
    pollVideoTask: async () => ({ urls: ['https://provider.example/v.mp4'] }), persistCompletedVideo: async () => ({ publicUrl: 'https://store.example/v.mp4' }),
    isRecoverableVideoTaskError: () => false, parseErrorMessage: error => ({ title: 'Generation failed', message: error.message }), getImageById: async () => null, ...stubs });
  return { ...handlers, state };
};
const offline = async () => { throw new Error('Session changed. Sign in again to continue.'); };

test('a second Generate during the provider check does not pay twice, and a blocked one can be retried', async () => {
  const checks = []; let blocked = false;
  const release = () => { for (const { resolve, reject } of checks.splice(0)) if (blocked) reject(new Error('No provider')); else resolve('openai'); };
  const { handleGenerate, state } = session({ selectProvider: () => new Promise((resolve, reject) => { checks.push({ resolve, reject }); }) });
  const first = handleGenerate(image), second = handleGenerate(image);
  release(); await Promise.all([first, second]);
  assert.deepEqual([state.media.length, state.paid], [2, 2]);
  blocked = true;
  const refused = handleGenerate(image); release(); await refused;
  assert.deepEqual(state.toasts.filter(title => title.startsWith('error')), ['error:Generation blocked']);
  blocked = false;
  const retry = handleGenerate(image); release(); await retry;
  assert.equal(state.paid, 4);
});

test('a video whose first save fails ends its card instead of loading forever', async () => {
  const { handleGenerate, state } = session({ createPendingVideo: offline, updateVideoStatus: offline });
  await handleGenerate(video);
  assert.deepEqual([state.media[0].isLoading, state.media[0].status, state.active, state.open.size, state.paid], [false, 'failed', 0, 0, 0]);
});

test('a failed status write leaves neither a new nor a resumed job loading', async () => {
  const failing = { updateVideoStatus: offline, updateImageStatus: offline, pollVideoTask: async () => { throw new Error('Task failed'); } };
  const fresh = session(failing);
  await fresh.handleGenerate(video);
  assert.deepEqual([fresh.state.media[0].isLoading, fresh.state.media[0].status, fresh.state.active, fresh.state.open.size], [false, 'failed', 0, 0]);
  assert.deepEqual(fresh.state.toasts, ['error:Generation failed']);

  const resumed = session({ ...failing, isRecoverableVideoTaskError: () => true });
  resumed.state.media = [{ id: 'v', mediaType: 'video', status: 'pending', isLoading: true }];
  await resumed.resumeVideoPolling('v', 'task');
  assert.deepEqual([resumed.state.media[0].isLoading, resumed.state.media[0].status], [false, 'processing']);
  assert.deepEqual(resumed.state.toasts, ['warning:Video Task Saved']);

  const pending = session(failing);
  pending.state.media = [{ id: 'i', mediaType: 'image', status: 'pending', isLoading: true, imageModel: 'gemini-nano-banana-2.1' }];
  await pending.resumePendingImage(pending.state.media[0]);
  assert.deepEqual([pending.state.media[0].isLoading, pending.state.media[0].status], [false, 'failed']);
});

test('a video deleted while its row is created frees its slot and is never submitted', async () => {
  const deletedMediaIdsRef = { current: new Set() };
  const { handleGenerate, state } = session({ deletedMediaIdsRef, createPendingVideo: async id => { deletedMediaIdsRef.current.add(id); return true; } });
  await handleGenerate(video);
  assert.deepEqual([state.paid, state.active, state.open.size], [0, 0, 0]);
});

test('usage the server already recorded is not logged a second time', async () => {
  for (const usageRecorded of [true, false]) {
    const { handleGenerate, state } = session({ createVideoTask: async () => ({ taskId: 'task', provider: 'evolink', usageRecorded, referenceVideos: [], referenceAudios: [] }) });
    await handleGenerate(video);
    assert.equal(state.usage, usageRecorded ? 0 : 1);
    assert.equal(state.media[0].status, 'completed');
  }
});
