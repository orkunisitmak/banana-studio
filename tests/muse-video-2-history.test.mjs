import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';

// Use the app's submission, resume and gallery handlers with a JSON round trip
// at the storage boundary. Never contact a provider or a real workspace.
const root = fileURLToPath(new URL('..', import.meta.url));
const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const handlers = [];
function collect(node) {
  if (ts.isVariableDeclaration(node) && ['handleGenerate', 'resumeVideoPolling', 'handleUseAsReference', 'handleSelectTemplate'].includes(node.name.getText(app))) {
    handlers.push(`const ${node.getText(app)};`);
  }
  ts.forEachChild(node, collect);
}
collect(app);

const tables = { generations: new Map(), templates: new Map() };
const wire = value => JSON.parse(JSON.stringify(value));
const signed = path => `https://storage.example/storage/v1/object/sign/media/${path}?token=renewed`;
const userId = 'owner';
globalThis.__museHistory = {
  auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
  from: table => new WorkspaceQuery(async plan => {
    const rows = tables[table];
    if (plan.operation === 'insert' || plan.operation === 'upsert') {
      rows.set(plan.value.id, { ...rows.get(plan.value.id), ...wire(plan.value) });
      return { error: null };
    }
    const matched = [...rows.values()].filter(row => plan.filters.every(({ column, value }) =>
      column.split('->').reduce((data, key) => data[key], row) === value));
    if (plan.operation === 'update') for (const row of matched) Object.assign(row, wire(plan.value));
    return { data: wire(plan.single ? matched[0] ?? null : matched), error: null };
  }, table),
  storage: { from: () => ({
    upload: async () => ({ error: null }),
    createSignedUrl: async path => ({ data: { signedUrl: signed(path) } }),
    createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: signed(path) })) }),
  }) },
};
const compiled = await build({
  stdin: { resolveDir: root, loader: 'ts', contents: `
    import * as workspaceStorage from './src/services/storageService';
    import { supabase } from './src/services/authService';
    import { DEFAULT_VIDEO_MODEL, getActiveImageModel, getActiveVideoModel, isEnhancedPromptStale } from './src/types';
    import { videoDraftError } from './src/lib/video/videoDraftValidation';
    import { isFalSeedanceModel } from './src/lib/video/falSeedance25';
    import { HAPPY_WAN_MODEL } from './src/lib/video/happyWan';
    import { estimateMuseVideo2Cost, getMuseVideo2Limits, getMuseVideo2DurationError, MUSE_VIDEO_2_MODEL } from './src/lib/video/museVideo2';
    import { saveVideoTaskId } from './src/lib/gallery/videoSubmissionLease';
    import { VIDEO_SUBMISSION_HEARTBEAT_INTERVAL_MS } from './src/lib/gallery/stuckPending';
    import { getReferenceImageLimit } from './src/lib/images/imageReferences';
    import { mergePersonReferenceInputs } from './src/lib/references/personReferences';
    export { createRecreateConfig, mergeRecreateHydration } from './src/lib/gallery/recreateDraft';
    export { workspaceStorage as storage, isEnhancedPromptStale, videoDraftError };
    export function session(config, { createVideoTask, pollVideoTask, galleryVideoDuration, initial = [] } = {}) {
      const userId = 'owner', currentFolderId = null, resolveImageModel = getActiveImageModel;
      const generateStartingRef = { current: false }, setReferenceReads = () => {};
      const recreateLoadingRef = { current: null }, recreateLoadIdRef = { current: 0 }, deletedMediaIdsRef = { current: new Set() };
      const { createPendingVideo, savePreparedVideoReferences, updateVideoStatus, getImageById } = workspaceStorage;
      const persistCompletedVideo = item => workspaceStorage.saveVideo(item, userId);
      const notices = [], usage = [];
      let media = initial;
      const setConfig = update => { config = typeof update === 'function' ? update(config) : update; };
      const setGeneratedMedia = update => { media = update(media); };
      const logVideoUsage = (...args) => usage.push(args);
      const flushSync = run => run(), setIsRecreateLoading = () => {}, setPromptLoadVersion = () => {};
      const setActiveRequests = () => {}, selectProvider = async () => 'fal', assertWorkspaceSession = async () => {};
      const isRecoverableVideoTaskError = () => false, parseErrorMessage = e => { throw e; };
      const warn = (...args) => notices.push(args);
      const toast = { info() {}, loading() {}, updateToast() {}, dismissToast() {}, success() {}, warning: warn, error: warn };
      ${handlers.join('\n')}
      return { generate: () => handleGenerate(config), resume: item => resumeVideoPolling(item.id, item.taskId, item),
        attach: handleUseAsReference, apply: handleSelectTemplate, get config() { return config; },
        get media() { return media; }, notices, usage };
    }
  ` },
  platform: 'node', format: 'esm', bundle: true, write: false,
  plugins: [{ name: 'offline-storage', setup(b) {
    const stubs = {
      authService: `export const supabase = globalThis.__museHistory, SUPABASE_URL = 'https://storage.example', getCurrentUserId = async () => 'owner';`,
      runtimeConfig: 'export const isLocalWorkspace = () => false;',
      'tus-js-client': 'export class Upload {}',
      '@supabase/supabase-js': 'export const isAuthSessionMissingError = () => false;',
    };
    b.onResolve({ filter: /\/(authService|runtimeConfig)$|^tus-js-client$|^@supabase\/supabase-js$/ }, args => ({
      path: Object.keys(stubs).find(key => args.path.endsWith(key)), namespace: 'offline',
    }));
    b.onLoad({ filter: /.*/, namespace: 'offline' }, args => ({ contents: stubs[args.path] }));
  } }],
});
const { session, storage, createRecreateConfig, isEnhancedPromptStale, mergeRecreateHydration, videoDraftError } =
  await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
delete globalThis.__museHistory;

const model = 'muse-video-2', parent = 'meta/muse-video-2', imageModel = 'gpt-image-2.6-sunburst';
const image = i => ({ id: `i${i}`, mimeType: 'image/png', data: `https://assets.example/${i}.png`, width: 1440, height: 960 });
const video = (duration, i = 0) => ({ id: `v${i}`, url: `https://assets.example/${i}.mp4`, mimeType: 'video/mp4', duration, previousPrompt: `Scene ${i}` });
const photos = Array.from({ length: 20 }, (_, i) => image(i));
const recordings = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, name: `voice-${i}`, url: `https://assets.example/${i}.wav`, mimeType: 'audio/wav', duration: 64.5 }));
const draft = (mode, extra = {}) => ({
  mode: 'video', videoModel: model, videoProvider: 'fal', museVideo2Mode: mode, videoOperation: 'generate',
  videoDuration: 5, videoQuality: '720p', videoAspectRatio: '16:9', audioEnabled: true, videoPromptExpansionMode: 'disabled',
  count: 1, imageModel, aspectRatio: '1:1', resolution: '1K', prompt: 'She says “Günaydın, dünya!”',
  originalPrompt: 'A morning greeting', promptPreparation: { action: 'enhance', model: 'gemini-4-neon' },
  referenceImages: [], referenceVideos: [], referenceAudios: [], ...extra,
});
const output = 'https://assets.example/render.mp4';
test.beforeEach(t => {
  tables.generations.clear();
  tables.templates.clear();
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, output);
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'video/mp4' } });
  });
});

for (const [mode, ratio, seconds, usd, refs] of [
  ['text_to_video', '21:9', 4, 0.32, {}],
  ['image_to_video', 'adaptive', 8, 0.64, { referenceImages: [{ ...image(1), isFirstFrame: true }] }],
  ['reference_to_video', '3:4', 17, 1.36, { prompt: '@Image20 sings to @Audio5.', referenceImages: photos, referenceAudios: recordings }],
  ['video_to_video', '9:16', 30, 4.8, { prompt: 'Match @Video5 to @Image20 and @Audio5.', referenceImages: photos, referenceVideos: [4, 5, 6, 7, 8].map(video), referenceAudios: recordings }],
  ['continue_video', 'adaptive', 7, 2.96, { prompt: 'Hard cut to @Image1, playing @Audio1.', referenceImages: [image(1)], referenceVideos: [video(71.25)], referenceAudios: [recordings[0]] }],
]) test(`${mode}: pending, prepared, accepted, completed and recreated settings agree`, async () => {
  const endpoint = `${parent}/${mode.replaceAll('_', '-')}`;
  const config = draft(mode, { ...refs, videoDuration: seconds, videoAspectRatio: ratio });
  const { referenceImages, referenceVideos, referenceAudios } = config;
  const prepared = { referenceImages, referenceVideos, referenceAudios };
  const quote = { usd, source: 'published_estimate' };
  let pending, uploaded, accepted, pollArgs;
  const view = session({ ...config, referenceVideos: referenceVideos.map(ref => ({ ...ref, duration: undefined })) }, {
    createVideoTask: async (_draft, context) => {
      pending = await storage.getImageById(context.id, userId);
      await context.savePreparedReferences(prepared);
      uploaded = await storage.getImageById(context.id, userId);
      return { ...prepared, taskId: 'receipt', provider: 'fal', endpoint, queueEndpoint: parent, mode, cost: quote };
    },
    pollVideoTask: async (id, _progress, ...args) => {
      pollArgs = [id, ...args];
      accepted = await storage.getImageById(pending.id, userId);
      return { urls: [output], duration: seconds + 0.125, actualCostUsd: 0.37, expandedPrompt: 'Not a Muse prompt' };
    },
  });
  await view.generate();
  assert.deepEqual(view.notices, []);
  assert.deepEqual(pollArgs, ['receipt', model, endpoint, parent, 'fal', userId]);
  assert.equal(pending.status, 'pending');
  assert.deepEqual(pending.generationCost, referenceVideos.length ? undefined : quote);
  assert.deepEqual(uploaded.generationCost, quote);
  assert.deepEqual(view.usage[0][2].referenceVideos, referenceVideos);
  assert.equal(accepted.status, 'processing');
  assert.equal(accepted.taskId, 'receipt');
  assert.equal(accepted.falEndpoint, endpoint);
  assert.equal(accepted.falQueueEndpoint, parent);
  const saved = await storage.getImageById(pending.id, userId);
  for (const row of [pending, uploaded, accepted, view.media[0], saved]) {
    assert.deepEqual([row.videoModel, row.generationProvider, row.museVideo2Mode, row.videoOperation], [model, 'fal', mode, 'generate']);
    assert.deepEqual([row.videoDuration, row.videoQuality, row.videoAspectRatio], [seconds, '720p', ratio]);
    assert.deepEqual([row.audioEnabled, row.videoPromptExpansionMode, row.providerExpandedPrompt], [true, undefined, undefined]);
  }
  assert.equal(saved.status, 'completed');
  assert.equal(saved.videoOutputDuration, seconds + 0.125);
  assert.deepEqual(saved.generationCost, { usd: 0.37, source: 'provider_actual' });
  const restored = createRecreateConfig(saved, imageModel);
  for (const [key, value] of Object.entries(config)) assert.deepEqual(restored[key], value, key);
  assert.equal(isEnhancedPromptStale(restored), false);
  assert.equal(videoDraftError(restored), null);
});

test('a raw accepted task resumes on its child queue without the draft model or the browser acknowledgement', async () => {
  const endpoint = `${parent}/continue-video`;
  const actual = { source: 'provider_actual', usd: 0 };
  tables.generations.set('resumed', { id: 'resumed', type: 'video', user_id: userId, task_id: 'raw-receipt', status: 'processing',
    prompt: 'Hard cut to a rooftop.', aspect_ratio: '4:3', created_at: 1, metadata: {
      generationProvider: 'evolink', providerModel: endpoint, falQueueEndpoint: endpoint, museVideo2Mode: 'text_to_video',
      generationCost: actual, videoDuration: 13, audioEnabled: false, videoPromptExpansionMode: 'balanced', videoOperation: 'extend',
      referenceVideos: [video(220.25)],
    } });
  const accepted = await storage.getImageById('resumed', userId);
  let polled;
  const view = session({}, { initial: [accepted], pollVideoTask: async (id, _progress, ...args) => {
    polled = [id, ...args];
    return { urls: [output], reservedCost: { usd: 3.44, source: 'provider_reserved' } };
  } });
  await view.resume(accepted);
  assert.deepEqual(view.notices, []);
  assert.deepEqual(polled, ['raw-receipt', model, endpoint, endpoint, 'fal', userId]);
  const saved = await storage.getImageById('resumed', userId);
  assert.equal(saved.status, 'completed');
  assert.deepEqual(saved.generationCost, actual);
  assert.deepEqual(view.media[0].generationCost, actual);
  const restored = createRecreateConfig(saved, imageModel);
  assert.deepEqual([restored.museVideo2Mode, restored.videoAspectRatio, restored.videoDuration, restored.videoQuality], ['continue_video', '4:3', 13, '720p']);
  assert.deepEqual([restored.videoProvider, restored.audioEnabled, restored.videoOperation, restored.videoPromptExpansionMode], ['fal', true, 'generate', 'disabled']);
  assert.deepEqual(restored.referenceVideos, [video(220.25)]);
});

test('a sparse accepted row restores the saved framing, explicit Auto, or mode default without guessing from references', async () => {
  for (const [mode, metadata, expected] of [
    ['video-to-video', {}, '1:1'],
    ['image-to-video', { videoAspectRatio: null }, 'adaptive'],
    ['continue-video', { videoAspectRatio: '' }, 'adaptive'],
    ['reference-to-video', { videoAspectRatio: 'adaptive' }, '16:9'],
    ['text-to-video', { videoAspectRatio: '21:9' }, '21:9'],
  ]) {
    const endpoint = `${parent}/${mode}`;
    tables.generations.set(mode, { id: mode, type: 'video', user_id: userId, task_id: 'receipt', image_model: endpoint,
      status: 'processing', prompt: 'Camera moves in.', aspect_ratio: '1:1', metadata });
    const saved = await storage.getImageById(mode, userId);
    const restored = createRecreateConfig(saved, imageModel);
    assert.deepEqual([saved.falEndpoint, saved.falQueueEndpoint, restored.videoProvider], [endpoint, parent, 'fal']);
    assert.deepEqual([restored.museVideo2Mode, restored.videoAspectRatio], [mode.replaceAll('-', '_'), expected]);
  }
});

test('saving a resumed clip with one unavailable reference URL preserves the full ordered source list', async () => {
  const referenceVideos = [4, 8, 12].map(video);
  const referenceAudios = recordings.slice(0, 3);
  const settings = draft('video_to_video', { referenceVideos, referenceAudios });
  await storage.createPendingVideo('partial', 'receipt', 'Follow @Video3 and @Audio3.', settings);
  const item = await storage.getImageById('partial', userId);
  item.referenceVideos[1].url = '';
  item.referenceAudios[0].url = '';
  await storage.saveVideo({ ...item, url: output }, userId);
  const saved = await storage.getImageById('partial', userId);
  assert.equal(saved.storagePath, 'owner/partial.mp4');
  assert.deepEqual(saved.referenceVideos, referenceVideos);
  assert.deepEqual(saved.referenceAudios, referenceAudios);
});

test('endpoint-only cards recover Auto, keep missing photo slots and cannot hydrate a different Muse action', () => {
  const card = { mediaType: 'video', falEndpoint: `${parent}/video-to-video`, videoOutputDuration: 25,
    prompt: 'Match @Image2 to @Video1.', referenceImages: [image(2)], videoReferenceImageIds: ['i1', 'i2'], referenceVideos: [video(8)] };
  const initial = createRecreateConfig(card, imageModel);
  assert.deepEqual([initial.videoProvider, initial.videoModel, initial.museVideo2Mode, initial.videoDuration, initial.videoAspectRatio], ['fal', model, 'video_to_video', 25, 'adaptive']);
  assert.deepEqual(initial.referenceImages.map(ref => [ref.id, ref.data]), [['i1', ''], ['i2', image(2).data]]);
  const detail = createRecreateConfig({ ...card, referenceImages: [image(2), image(1)] }, imageModel);
  const edited = { ...initial, museVideo2Mode: 'continue_video', referenceImages: [] };
  assert.equal(mergeRecreateHydration(edited, initial, detail), edited);
  assert.deepEqual(mergeRecreateHydration(initial, initial, detail).referenceImages, [image(1), image(2)]);
});

test('template reuse keeps the action and timing but not temporary access tokens or inherited video settings', async () => {
  const ref = { ...video(84.75), url: signed('owner/source.mp4') };
  const config = draft('continue_video', { videoProvider: 'evolink', videoOperation: 'edit', audioEnabled: false, videoPromptExpansionMode: 'quality',
    videoDuration: 29, videoAspectRatio: '21:9', referenceVideos: [ref], referenceImages: photos, referenceAudios: recordings });
  await storage.saveTemplate({ id: 'template', name: 'Next shot', createdAt: 1, config });
  const [loaded] = await storage.getTemplates();
  const view = session({ prompt: '', count: 1, imageModel, referenceImages: [] });
  view.apply(loaded);
  assert.deepEqual(view.notices, []);
  const restored = view.config;
  assert.deepEqual([restored.videoModel, restored.videoProvider, restored.museVideo2Mode, restored.videoOperation], [model, 'fal', 'continue_video', 'generate']);
  assert.deepEqual([restored.audioEnabled, restored.videoPromptExpansionMode, restored.videoAspectRatio, restored.videoDuration], [true, 'disabled', '21:9', 29]);
  assert.deepEqual(restored.referenceImages, photos);
  assert.deepEqual(restored.referenceAudios, recordings);
  assert.equal(tables.templates.get('template').config.referenceVideos[0].url, 'https://storage.example/storage/v1/object/authenticated/media/owner/source.mp4');
  assert.deepEqual(restored.referenceVideos, [ref]);
  assert.equal(config.referenceVideos[0].url, signed('owner/source.mp4'));
});

test('gallery attachment uses output timing, enforces counts and combined lengths, and allows long continuations', async () => {
  const add = async (mode, existing, duration) => {
    const view = session(draft(mode, { referenceVideos: existing.map(video) }), { galleryVideoDuration: async media => media.videoOutputDuration });
    await view.attach({ mediaType: 'video', url: output, videoOutputDuration: duration, videoDuration: 5 });
    return view;
  };
  for (const [mode, existing, duration] of [
    ['text_to_video', [], 5], ['image_to_video', [], 5], ['reference_to_video', [], 5],
    ['video_to_video', [4, 4, 4, 4, 4], 4], ['video_to_video', [20, 6], 4.01],
    ['continue_video', [5], 6], ['continue_video', [], 3.99],
  ]) {
    const view = await add(mode, existing, duration);
    assert.deepEqual(view.config.referenceVideos, existing.map(video));
    assert.equal(view.notices.length, 1);
  }
  const full = await add('video_to_video', [4, 5, 6, 7], 8);
  assert.deepEqual(full.config.referenceVideos.map(ref => ref.duration), [4, 5, 6, 7, 8]);
  const long = await add('continue_video', [], 123.45);
  assert.equal(long.config.referenceVideos[0].duration, 123.45);
});

test('a duration read retired by a composer context switch cannot append the old clip', async () => {
  const controller = new AbortController();
  const view = session(draft('video_to_video'), { galleryVideoDuration: async () => { controller.abort(); return 6; } });
  await view.attach({ mediaType: 'video', url: output }, controller.signal);
  assert.deepEqual(view.config.referenceVideos, []);
  assert.deepEqual(view.notices, []);
});
