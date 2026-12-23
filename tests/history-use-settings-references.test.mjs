import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';

// Run the app's real handlers and the real draft helpers; only the I/O around them is faked.
const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const cancelDraftReads =');
const end = source.indexOf('  const handleGenerateVariation = async', start);
assert.ok(start > 0 && end > start);
const load = async (code, format) => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const draft = await build({ entryPoints: [fileURLToPath(new URL('../src/lib/gallery/recreateDraft.ts', import.meta.url))], bundle: true, write: false, format: 'esm', logLevel: 'silent' });
const { createRecreateConfig, mergeRecreateMedia, mergeRecreateHydration, restoreRecreateReferences } = await load(draft.outputFiles[0].text);
const { code } = await transform(`export const create = env => { const { config, recreateLoadIdRef, recreateLoadingRef, setIsRecreateLoading, setReferenceReads, setConfig, setPromptLoadVersion, resolveImageModel, createRecreateConfig, mergeRecreateMedia, mergeRecreateHydration, restoreRecreateReferences, getImageById, getSavedPerson, toast } = env;
${source.slice(start, end)}
return { cancelDraftReads, handleHistorySelect }; };`, { loader: 'ts', format: 'esm' });
const { create } = await load(code);

const listRow = { id: 'img-1', mediaType: 'image', prompt: 'portrait of @Alex', imageGenerationPrompt: 'portrait of Image 1', imageGenerationReferenceIds: ['ref-1'],
  referenceImages: [], aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-3-pro-image-preview' };

const refPhoto = id => ({ id, data: 'data:image/png;base64,AAAA', mimeType: 'image/png' });
const withIds = (ids, extra = {}) => ({ ...listRow, imageGenerationReferenceIds: ids, ...extra });

// One editor session: every call goes through the same handlers, config and load counter, like the real component.
const session = (getImageById, getSavedPerson) => {
  const state = { config: { imageModel: 'gemini-3-pro-image-preview', referenceImages: [] }, toasts: [] };
  const handlers = create({ config: state.config, recreateLoadIdRef: { current: 0 }, recreateLoadingRef: { current: null }, setIsRecreateLoading(value) { state.loading = value; }, setReferenceReads() {}, setPromptLoadVersion() {},
    setConfig: value => { state.config = typeof value === 'function' ? value(state.config) : value; }, resolveImageModel: model => model, createRecreateConfig, mergeRecreateMedia, mergeRecreateHydration,
    getImageById, getSavedPerson, restoreRecreateReferences, toast: { info: (t) => state.toasts.push('info:' + t), error: (t) => state.toasts.push('error:' + t) } });
  return { state, select: handlers.handleHistorySelect, cancel: handlers.cancelDraftReads };
};
const run = async (getImageById, row = listRow) => {
  const { state, select } = session(getImageById);
  await select(row);
  return state;
};

test('History "Use Settings" restores the saved reference photos', async () => {
  const fetched = [];
  const { config, toasts } = await run(async id => { fetched.push(id); return { ...listRow, referenceImages: [refPhoto('ref-1')] }; });
  assert.deepEqual(fetched, ['img-1']);
  assert.equal(config.referenceImages.length, 1);
  assert.ok(config.referenceImages.every(ref => ref.data));
  assert.deepEqual(toasts, ['info:Settings Loaded']);
});

test('History "Use Settings" warns when the detail read returns nothing', async () => {
  const { toasts } = await run(async () => null);
  assert.deepEqual(toasts, ['error:References unavailable']);
});

test('History "Use Settings" warns when the detail read throws', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { toasts, config } = await run(async () => { throw new Error('network down'); });
    assert.deepEqual(toasts, ['error:References unavailable']);
    assert.ok(config.prompt.trim());
  } finally { console.warn = warn; }
});

test('History "Use Settings" warns on a failed read even when the row has no saved reference ids (video)', async () => {
  const video = { ...listRow, id: 'vid-1', mediaType: 'video', imageGenerationReferenceIds: undefined, referenceVideos: [] };
  const { toasts } = await run(async () => null, video);
  assert.deepEqual(toasts, ['error:References unavailable']);
});

test('History "Use Settings" warns when only some of the saved references come back', async () => {
  const row = withIds(['ref-1', 'ref-2']);
  const { config, toasts } = await run(async () => ({ ...row, referenceImages: [refPhoto('ref-1')] }), row);
  assert.deepEqual(toasts, ['error:References unavailable']);
  assert.deepEqual(config.referenceImages.map(ref => [ref.id, Boolean(ref.data)]), [['ref-1', true], ['ref-2', false]]);
});

test('History "Use Settings" stays quiet-success when every saved reference comes back', async () => {
  const row = withIds(['ref-1', 'ref-2']);
  const { toasts } = await run(async () => ({ ...row, referenceImages: [refPhoto('ref-2'), refPhoto('ref-1')] }), row);
  assert.deepEqual(toasts, ['info:Settings Loaded']);
});

test('a partial detail row preserves the card’s identity, bytes and missing provider slots', async () => {
  const portrait = { ...refPhoto('alice'), personId: 3, personName: 'Alice' };
  const row = withIds(['alice', 'lost', 'scene'], { referenceImages: [portrait], imageGenerationPrompt: 'Image 1 in image 3' });
  const { config, toasts } = await run(async () => ({
    ...row, imageGenerationPrompt: '', imageGenerationReferenceIds: ['scene'],
    referenceImages: [{ id: 'alice', data: '' }, refPhoto('scene')],
  }), row);
  assert.equal(config.prompt, '@PERSON_3 in @REFERENCE[scene]');
  assert.deepEqual(config.referenceImages.find(ref => ref.id === 'alice'), portrait);
  assert.equal(config.referenceImages.find(ref => ref.id === 'lost').data, '');
  assert.deepEqual(toasts, ['error:References unavailable']);
});

test('partial video detail keeps known frames, continuation and audio while renewing matching links', async () => {
  const first = { ...refPhoto('frame'), isFirstFrame: true };
  const source = { id: 'source', isContinuation: true, url: 'https://example.test/source.mp4' };
  const music = { id: 'music', url: 'https://example.test/song.mp3' };
  const row = { id: 'clip', mediaType: 'video', prompt: 'Continue', videoModel: 'seedance-2.5',
    videoReferenceImageIds: ['frame', 'missing'], referenceImages: [first], referenceVideos: [source], referenceAudios: [music] };
  const { config, toasts } = await run(async () => ({
    ...row, videoReferenceImageIds: [], referenceImages: [],
    referenceVideos: [{ id: 'source', url: 'https://example.test/renewed.mp4' }], referenceAudios: [],
  }), row);
  assert.deepEqual(config.referenceImages[0], first);
  assert.equal(config.referenceImages[1].id, 'missing');
  assert.deepEqual(config.referenceVideos, [{ ...source, url: 'https://example.test/renewed.mp4' }]);
  assert.deepEqual(config.referenceAudios, [music]);
  assert.deepEqual(toasts, ['error:References unavailable']);
});

test('a blank saved clip link triggers renewal even when every attachment list is populated', async () => {
  const row = { id: 'clip', mediaType: 'video', videoModel: 'happy-wan', prompt: 'A river',
    referenceImages: [refPhoto('view')], referenceVideos: [{ id: 'clip', url: '' }],
    referenceAudios: [{ id: 'music', url: 'https://example.test/song.mp3' }] };
  const renewed = { id: 'clip', url: 'https://example.test/river.mp4' };
  const { config, toasts } = await run(async () => ({ ...row, referenceVideos: [renewed] }), row);
  assert.deepEqual(config.referenceVideos, [renewed]);
  assert.deepEqual(toasts, ['info:Settings Loaded']);
  const missingAudio = { ...row, referenceVideos: [renewed], referenceAudios: [{ id: 'music', url: '' }] };
  const unresolved = await run(async () => missingAudio, missingAudio);
  assert.deepEqual(unresolved.toasts, ['error:References unavailable']);
});

test('a reassigned placeholder cannot bind a portrait to a different person during hydration', async () => {
  let release;
  const { state, select } = session(() => new Promise(resolve => { release = resolve; }));
  const selection = select(listRow);
  const slot = state.config.referenceImages[0];
  state.config = { ...state.config, referenceImages: [
    { ...slot, personId: 7 }, { ...refPhoto('new-main'), personId: 1 },
  ] };
  release({ ...listRow, referenceImages: [{ ...refPhoto(slot.id), personId: 1 }] });
  await selection;
  assert.equal(state.config.referenceImages[0].personId, 7);
  assert.equal(state.config.prompt, 'portrait of @REFERENCE[ref-1]');
});

test('editing while references load completes retained photos without undoing removals, order, roles or typing', async () => {
  const row = withIds(['a', 'b', 'c']);
  let release;
  const { state, select } = session(() => new Promise(resolve => { release = resolve; }));
  const selection = select(row);
  const [a, , c] = state.config.referenceImages;
  const added = refPhoto('new');
  state.config = { ...state.config, prompt: 'My unsent prompt', referenceImages: [{ ...c, personId: 7 }, added, a] };
  const savedA = { ...refPhoto('a'), personId: 1 };
  release({ ...row, promptPreparation: { kind: 'enhance' }, referenceImages: [savedA, refPhoto('b'), { ...refPhoto('c'), personId: 2 }] });
  await selection;
  assert.equal(state.config.prompt, 'My unsent prompt');
  assert.equal(state.config.promptPreparation, undefined);
  assert.deepEqual(state.config.referenceImages, [{ ...refPhoto('c'), personId: 7 }, added, savedA]);
});

test('Clear releases loading immediately and a late detail read cannot replace the next unsent draft', async () => {
  let release;
  const { state, select, cancel } = session(() => new Promise(resolve => { release = resolve; }));
  const selection = select(listRow);
  assert.equal(state.loading, true);
  cancel();
  assert.equal(state.loading, false);
  state.config = { ...state.config, prompt: 'New draft', referenceImages: [] };
  release({ ...listRow, referenceImages: [refPhoto('ref-1')] });
  await selection;
  assert.equal(state.config.prompt, 'New draft');
  assert.deepEqual(state.config.referenceImages, []);
  assert.deepEqual(state.toasts, []);
});

test('History "Use Settings" retries the same selection after a failed read', async () => {
  let attempts = 0;
  const { state, select } = session(async () => (++attempts === 1 ? null : { ...listRow, referenceImages: [refPhoto('ref-1')] }));
  await select(listRow);
  assert.deepEqual(state.toasts, ['error:References unavailable']);
  assert.equal(state.config.referenceImages[0].data, '');
  await select(listRow);
  assert.equal(attempts, 2);
  assert.deepEqual(state.toasts, ['error:References unavailable', 'info:Settings Loaded']);
  assert.equal(state.config.referenceImages.length, 1);
  assert.ok(state.config.referenceImages[0].data);
});

test('a stale read that finishes late does not override the newer History selection', async () => {
  const other = { ...listRow, id: 'img-2', prompt: 'landscape', imageGenerationPrompt: 'landscape', imageGenerationReferenceIds: ['ref-2'] };
  const releases = {};
  const { state, select } = session(id => new Promise(resolve => { releases[id] = () => resolve(id === 'img-1'
    ? { ...listRow, referenceImages: [refPhoto('ref-1')] } : { ...other, referenceImages: [refPhoto('ref-2')] }); }));
  const first = select(listRow);
  const second = select(other);
  releases['img-2']();
  await second;
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
  assert.deepEqual(state.config.referenceImages.map(ref => ref.id), ['ref-2']);
  releases['img-1']();
  await first;
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
  assert.equal(state.config.prompt, 'landscape');
  assert.deepEqual(state.config.referenceImages.map(ref => ref.id), ['ref-2']);
});

test('a stale read that fails late does not warn over the newer selection', async () => {
  const other = { ...listRow, id: 'img-2', prompt: 'landscape', imageGenerationPrompt: 'landscape', imageGenerationReferenceIds: ['ref-2'] };
  const releases = {};
  const { state, select } = session(id => new Promise(resolve => { releases[id] = () => resolve(id === 'img-1' ? null : { ...other, referenceImages: [refPhoto('ref-2')] }); }));
  const first = select(listRow);
  const second = select(other);
  releases['img-2']();
  await second;
  releases['img-1']();
  await first;
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
  assert.equal(state.config.prompt, 'landscape');
});

test('restores missing Saved People slots by owner and photo, preserving role and exact matches before fallback', async () => {
  const missing = ['removed', 'b', 'unavailable'].map(id => ({ id: `saved-person:alice:${id}`, personId: 2, data: '' }));
  const row = withIds(missing.map(ref => ref.id), { referenceImages: missing });
  const reads = [];
  const { state, select } = session(async () => row, async id => {
    reads.push(id);
    return { id, photos: ['b', 'c'].map(key => ({ id: key, data: `data:image/png;base64,${key}`, mimeType: 'image/png' })) };
  });
  await select(row);
  assert.deepEqual(reads, ['alice']);
  assert.deepEqual(state.config.referenceImages.map(ref => [ref.id, ref.personId, ref.data]), [
    [missing[0].id, 2, 'data:image/png;base64,c'], [missing[1].id, 2, 'data:image/png;base64,b'], [missing[2].id, 2, ''],
  ]);
  assert.deepEqual(state.toasts, ['error:References unavailable']);
});

test('slow Saved People recovery cannot overwrite a newer selection', async () => {
  const id = 'saved-person:alice:photo';
  const row = withIds([id]);
  let begin, finish;
  const started = new Promise(resolve => { begin = resolve; });
  const { select, state } = session(async key => key === row.id ? row : null, () => new Promise(resolve => { finish = resolve; begin(); }));
  const first = select(row);
  await started;
  assert.equal(state.loading, true, 'keep Generate and Brainstorm blocked until recovery finishes');
  await select({ ...listRow, id: 'new', referenceImages: [refPhoto('ref-1')] });
  finish({ id: 'alice', photos: [refPhoto('photo')] });
  await first;
  assert.deepEqual(state.config.referenceImages, [refPhoto('ref-1')]);
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
});

test('Magi keeps numbered image slots and recovers the matching person even from a partial detail row', async () => {
  const ids = ['saved-person:alice:first', 'middle', 'last'];
  const row = { ...listRow, mediaType: 'video', videoModel: 'magi-2', magi2Mode: 'reference_to_video',
    videoReferenceImageIds: ids, imageGenerationReferenceIds: undefined, referenceImages: [refPhoto('last')],
    referenceVideos: [{ id: 'clip', url: 'https://example.test/clip.mp4' }], referenceAudios: [{ id: 'audio', url: 'https://example.test/audio.wav' }] };
  const fetched = [];
  const { state, select } = session(async id => { fetched.push(id); return { ...row, referenceImages: [refPhoto('last'), refPhoto('middle')] }; },
    async id => ({ id, photos: [{ ...refPhoto('first'), data: 'first-pixels' }] }));
  await select(row);
  assert.deepEqual(fetched, [row.id]);
  assert.deepEqual(state.config.referenceImages.map(({ id }) => id), ids);
  assert.equal(state.config.referenceImages[0].data, 'first-pixels');
  assert.equal(state.loading, false);
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
});

test('Happy Wan non-text History "Use Settings" fetches the full row and restores reference images, videos, audio and options', async () => {
  const row = {
    ...listRow,
    mediaType: 'video',
    videoModel: 'happy-wan',
    generationProvider: 'fal',
    videoOperation: 'generate',
    videoQuality: '1080p',
    videoAspectRatio: '16:9',
    videoDuration: 8,
    audioEnabled: false,
    happyWanOptions: { enableSafetyChecker: false },
    falEndpoint: 'alibaba/happy-wan/reference-to-video',
    imageGenerationReferenceIds: undefined,
    referenceImages: [],
    referenceVideos: [],
    referenceAudios: [],
  };
  const fetched = [];
  const { state, select } = session(async id => {
    fetched.push(id);
    return {
      ...row,
      referenceImages: [refPhoto('hw-img-1')],
      referenceVideos: [{ id: 'hw-vid-1', url: 'https://example.test/v1.mp4', mimeType: 'video/mp4', duration: 5 }],
      referenceAudios: [{ id: 'hw-aud-1', url: 'https://example.test/a1.wav', mimeType: 'audio/wav', duration: 4 }],
    };
  });
  await select(row);
  assert.deepEqual(fetched, [row.id]);
  assert.equal(state.config.videoModel, 'happy-wan');
  assert.equal(state.config.referenceImages.length, 1);
  assert.equal(state.config.referenceVideos.length, 1);
  assert.equal(state.config.referenceAudios.length, 1);
  assert.deepEqual(state.config.happyWanOptions, { enableSafetyChecker: false });
  assert.equal(state.config.audioEnabled, false);
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
});

test('Happy Wan in-memory row with all references already present does not trigger an extra detail fetch', async () => {
  const row = {
    ...listRow,
    mediaType: 'video',
    videoModel: 'happy-wan',
    generationProvider: 'fal',
    videoOperation: 'generate',
    videoQuality: '1080p',
    videoAspectRatio: '16:9',
    videoDuration: 8,
    audioEnabled: false,
    happyWanOptions: { enableSafetyChecker: false },
    falEndpoint: 'alibaba/happy-wan/reference-to-video',
    imageGenerationReferenceIds: undefined,
    referenceImages: [refPhoto('hw-img-1')],
    referenceVideos: [{ id: 'hw-vid-1', url: 'https://example.test/v1.mp4', mimeType: 'video/mp4', duration: 5 }],
    referenceAudios: [{ id: 'hw-aud-1', url: 'https://example.test/a1.wav', mimeType: 'audio/wav', duration: 4 }],
  };
  const fetched = [];
  const { state, select } = session(async id => {
    fetched.push(id);
    throw new Error('should not fetch');
  });
  await select(row);
  assert.deepEqual(fetched, []);
  assert.equal(state.config.videoModel, 'happy-wan');
  assert.equal(state.config.referenceImages.length, 1);
  assert.equal(state.config.referenceVideos.length, 1);
  assert.equal(state.config.referenceAudios.length, 1);
  assert.deepEqual(state.config.happyWanOptions, { enableSafetyChecker: false });
  assert.equal(state.config.audioEnabled, false);
  assert.deepEqual(state.toasts, ['info:Settings Loaded']);
});

test('Happy Wan Prime History "Use Settings" restores tier from saved options or Prime falEndpoint fallback', async () => {
  const fromEndpoint = {
    ...listRow,
    mediaType: 'video',
    videoModel: 'happy-wan',
    generationProvider: 'fal',
    videoOperation: 'generate',
    videoQuality: '1080p',
    videoAspectRatio: '16:9',
    videoDuration: 5,
    audioEnabled: true,
    happyWanOptions: undefined,
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
    imageGenerationReferenceIds: undefined,
    referenceImages: [],
    referenceVideos: [],
    referenceAudios: [],
  };
  const { state, select } = session(async () => fromEndpoint);
  await select(fromEndpoint);
  assert.equal(state.config.videoModel, 'happy-wan');
  assert.deepEqual(state.config.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
});
