import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Same in-memory Controls harness as composer-hidden-panels, plus passive effects and
// a provider per model, so model, action and attachment changes run the real handlers.
const root = fileURLToPath(new URL('..', import.meta.url));
const modules = {
  react: `
    const slots = new Map(); let state, index, pending = [];
    export function reset() { slots.clear(); pending = []; }
    export function begin(type, path) { const key = path + type.name; if (!slots.has(key)) slots.set(key, []); state = slots.get(key); index = 0; }
    export function flush() { const run = pending; pending = []; for (const effect of run) effect(); }
    export function useState(initial) {
      const store = state, i = index++;
      if (!(i in store)) store[i] = typeof initial === 'function' ? initial() : initial;
      return [store[i], next => { store[i] = typeof next === 'function' ? next(store[i]) : next; }];
    }
    export function useRef(current) { return state[index++] ??= { current }; }
    const effect = later => (run, deps) => {
      const store = state, i = index++, previous = store[i];
      if (deps && previous && deps.every((v, j) => Object.is(v, previous.deps[j]))) return;
      const next = store[i] = { deps };
      const start = () => { previous?.cleanup?.(); next.cleanup = run(); };
      if (later) pending.push(start); else start();
    };
    export const useLayoutEffect = effect(false), useEffect = effect(true);
    export const useMemo = fn => { index++; return fn(); }, useCallback = fn => { index++; return fn; }, useId = () => 'draft-test';
    export default { useId, useState, useRef, useLayoutEffect, useEffect, useMemo, useCallback };
  `,
  'react/jsx-runtime': `export const Fragment = Symbol(), jsx = (type, props) => ({ type, props }), jsxs = jsx;`,
  'react-dom': 'export const createPortal = node => node, flushSync = fn => fn();',
  'lucide-react': 'module.exports = new Proxy({}, { get: (_, key) => key === "__esModule" ? false : () => null });',
  ControlDropdown: 'export const Dropdown = props => ({ type: "Dropdown", props });',
  ProviderRoutingSettings: `
    export function useProviderWorkspace(model) {
      const { providers, settings, available } = globalThis.__workspace, provider = providers[model] || 'fal';
      return { settings, route: { model, provider, choice: provider, available } };
    }
  `,
  providerRouting: `export const selectProvider = async () => 'fal';`,
  geminiService: 'export const enhancePrompt = () => { throw Error("Unexpected Enhance"); }, enhanceVideoPrompt = enhancePrompt;',
  storageService: `
    const storage = globalThis.__storage;
    export const compressImage = data => storage.compressImage(data), estimateBase64Size = data => storage.estimateBase64Size(data), refreshMediaAccessUrl = async url => url;
    export const saveReferenceImage = image => storage.saveReferenceImage(image), getReferenceGallery = () => storage.getReferenceGallery(), deleteReferenceImage = async () => {};
    export const uploadVideoBlobToPublicUrl = () => { throw Error('Unexpected upload'); }, uploadBlobToPublicUrl = uploadVideoBlobToPublicUrl;
  `,
  authService: 'export const logUsage = async () => {}, supabase = null;',
  h3MaxReferenceMetadata: 'export const hydrateH3MaxReferenceDimensions = async c => c, isH3ReferenceDimensionKnown = () => true;',
};
// Panels render as markers so the test can call their props.
for (const name of ['YouTubeChannelRef', 'MuseVideo2Brainstorm', 'SavedReferenceImages', 'ImageEditArea']) modules[name] = `export const ${name} = props => ({ type: '${name}', props });`;
modules.SavedPeople = 'export const SavedPeople = () => null;';
globalThis.__storage = {};
const bundle = await build({
  stdin: { contents: `export { begin, reset, flush } from 'react'; export { Controls } from './src/components/Controls.tsx'; export { getPromptEnhancementTarget } from './src/types.ts';`, resolveDir: root },
  write: false, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic',
  define: { 'import.meta.url': '"file:///x/"', 'import.meta.env': '{}' },
  plugins: [{ name: 'draft-controls', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => {
      const name = path.startsWith('.') ? path.split('/').at(-1) : path;
      if (Object.hasOwn(modules, name)) return { path: name, namespace: 'harness' };
    });
    builder.onLoad({ filter: /.*/, namespace: 'harness' }, ({ path }) => ({ contents: modules[path] }));
  } }],
});

globalThis.window = globalThis;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '11111111-1111-1111-1111-111111111111', sessionId: '22222222-2222-2222-2222-222222222222' };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.location = { hostname: 'localhost', origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.Node ??= class Node {};
globalThis.HTMLTextAreaElement ??= class extends Node {};
globalThis.HTMLInputElement ??= class extends Node {};
globalThis.document = {
  body: { appendChild() {}, removeChild() {}, style: {} }, querySelector: () => null,
  documentElement: { style: { setProperty() {}, removeProperty() {} } },
  addEventListener() {}, removeEventListener() {},
  createElement: () => ({ style: {}, appendChild() {}, removeAttribute() {}, load() {} }),
};
globalThis.getComputedStyle = () => [];
const { begin, reset, flush, Controls, getPromptEnhancementTarget } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const image = id => ({ id, data: `data:image/png;base64,${id}`, mimeType: 'image/png' });
const until = async ready => { for (let i = 0; i < 100 && !ready(); i++) await new Promise(resolve => setImmediate(resolve)); assert.ok(ready(), 'the expected read never started'); };

function mount(overrides = {}, extra = {}) {
  reset();
  const providers = extra.providers || {};
  globalThis.__workspace = { providers, available: { fal: true, evolink: true, openai: true, openrouter: true }, settings: { preferences: { ...providers }, loading: false } };
  Object.assign(globalThis.__storage, { compressImage: async data => data, estimateBase64Size: () => 32, saveReferenceImage: async saved => saved, getReferenceGallery: async () => [] });
  globalThis.fetch = async () => { throw Error('Unexpected network request'); };
  let config = {
    mode: 'image', imageModel: 'gpt-image-2.6-sunburst', prompt: 'Cosy studio', referenceImages: [], referenceVideos: [], referenceAudios: [],
    count: 1, aspectRatio: '1:1', resolution: '1K', videoModel: 'seedance-2.5', videoProvider: 'fal', videoOperation: 'generate',
    videoQuality: '720p', videoDuration: 5, videoAspectRatio: '16:9', audioEnabled: true, videoPromptExpansionMode: 'balanced', ...overrides,
  };
  let nodes;
  const props = { activeRequests: 0, templates: [], onGenerate() {}, expanded: true, promptLoadVersion: 0, ...extra.props };
  const visit = (node, path) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((child, i) => visit(child, `${path}/${i}`));
    if (typeof node.type === 'function') { begin(node.type, path); return visit(node.type(node.props), `${path}>${node.type.name}`); }
    nodes.push(node);
    node.props.children = visit(node.props.children, `${path}.`);
    return node;
  };
  const pass = () => {
    nodes = [];
    visit({ type: Controls, props: { ...props, config, onChange: update => { config = typeof update === 'function' ? update(config) : update; } } }, '');
    flush();
  };
  // Effects may correct the draft; React would render again until it is stable.
  const render = () => { let before, rounds = 0; do { before = config; pass(); } while (config !== before && ++rounds < 20); assert.ok(rounds < 20, 'the draft never settles'); pass(); };
  render();
  const view = {
    render, props,
    get config() { return config; },
    set(patch) { config = { ...config, ...patch }; render(); },
    node: predicate => nodes.find(predicate),
    dropdown: label => nodes.find(node => node.type === 'Dropdown' && node.props.label === label)?.props,
    label: label => nodes.find(node => node.props['aria-label'] === label),
    text: () => JSON.stringify(nodes.map(node => node.props.children).filter(child => typeof child === 'string' || Array.isArray(child))),
    pick(label, value) { nodes.find(node => node.type === 'Dropdown' && node.props.label === label).props.onSelect(value); render(); },
    get field() { return nodes.find(node => node.props.id === 'pr-prompt'); },
    get canGenerate() { return !nodes.find(node => /pr-compose-generate/.test(node.props.className)).props.disabled; },
    tile: () => nodes.find(node => node.type === 'div' && node.props.role === 'button' && node.props['aria-haspopup'] === 'menu'),
    openTile() { view.tile().props.onClick({ currentTarget: { focus() {}, getBoundingClientRect: () => ({ width: 1 }) } }); render(); },
    menu: label => nodes.find(node => node.type === 'button' && node.props.title === label),
    load(patch) { props.promptLoadVersion++; view.set(patch); },
  };
  return view;
}
const video = view => [view.config.videoDuration, view.config.videoAspectRatio, view.config.videoQuality];

test('a photo mention made in Image mode stays readable in Video mode and in the saved prompt', () => {
  const view = mount({ imageModel: 'gemini-nano-banana-2.1', referenceImages: [image('photo1')], prompt: '@REFERENCE[photo1] spins, sign says "@REFERENCE[photo1]"' });
  view.label('Video generation').props.onClick(); view.render();
  assert.equal(view.field.props.value, '@[Reference 1] spins, sign says "@REFERENCE[photo1]"');
  view.field.props.onChange({ target: { value: '@[Reference 1] spins slowly', selectionStart: 27 } });
  assert.equal(view.config.prompt, '@REFERENCE[photo1] spins slowly');
});

test('Generate waits for a photo that is still being read, and Clear or a failed read releases it', async () => {
  const readers = [];
  globalThis.FileReader = class { readAsDataURL() { readers.push(this); } };
  const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0])], 'me.png', { type: 'image/png' });
  for (const mode of ['image', 'video']) {
    const view = mount({ mode });
    const input = () => view.node(node => node.type === 'input' && node.props.type === 'file' && !node.props['aria-label']);
    const start = async () => {
      const count = readers.length, done = input().props.onChange({ target: { files: [png] } });
      await until(() => readers.length > count);
      view.render();
      return { done, reader: readers.at(-1) };
    };
    assert.equal(view.canGenerate, true);
    const failed = await start();
    assert.equal(view.canGenerate, false, mode);
    assert.match(view.text(), /Reading media…/);
    failed.reader.onerror(new Error('The photo could not be read.'));
    await failed.done; view.render();
    assert.equal(view.canGenerate, true);

    const cleared = await start();
    view.node(node => /^Clear Prompt/.test(node.props.title)).props.onClick(); view.set({ prompt: 'New idea' });
    assert.equal(view.canGenerate, true);
    cleared.reader.result = 'data:image/png;base64,AAAA'; cleared.reader.onload();
    await cleared.done; view.render();
    assert.deepEqual(view.config.referenceImages, []);

    const added = await start();
    added.reader.result = 'data:image/png;base64,AAAA'; added.reader.onload();
    await added.done; view.render();
    assert.equal(view.config.referenceImages.length, 1);
    assert.equal(view.canGenerate, true);
  }
  assert.equal(mount({}, { props: { isReferenceLoading: true } }).canGenerate, false, 'Use as reference is still downloading');
});

test('a compressed video reference keeps the type of its new bytes', async () => {
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/png;base64,AAAA'; queueMicrotask(this.onload); } };
  const view = mount({ mode: 'video' });
  Object.assign(globalThis.__storage, { estimateBase64Size: () => 5_000_000, compressImage: async () => 'data:image/webp;base64,BBBB' });
  await view.node(node => node.type === 'input' && node.props.type === 'file' && !node.props['aria-label']).props.onChange({ target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } });
  assert.equal(view.config.referenceImages[0].mimeType, 'image/webp');
});

test('visiting Edit or another model gives back the length, ratio and quality chosen before', () => {
  for (const provider of ['fal', 'evolink']) {
    const own = { mode: 'video', videoProvider: provider, videoDuration: 5, videoAspectRatio: '9:16', videoQuality: '720p' };
    const view = mount(own, { providers: { 'seedance-2.5': provider, 'magi-2': 'evolink' } });
    view.pick('Action', 'edit');
    assert.equal(view.config.videoDuration, -1);
    view.pick('Action', 'generate');
    assert.deepEqual(video(view), [5, '9:16', '720p'], provider);
    view.pick('Model', 'magi-2');
    assert.equal(view.config.videoQuality, '1080p');
    view.pick('Model', 'seedance-2.5');
    assert.deepEqual(video(view), [5, '9:16', '720p'], provider);
    // A choice made in the other action is newer than the remembered one.
    view.pick('Action', 'extend'); view.pick('Duration', '10'); view.pick('Action', 'generate');
    assert.deepEqual(video(view), [10, '9:16', '720p'], provider);
    // A saved Edit draft has nothing to go back to; Auto must not follow into a new video.
    view.load({ videoOperation: 'edit', videoDuration: -1, videoAspectRatio: 'adaptive' });
    view.pick('Action', 'generate');
    assert.deepEqual(video(view), [5, '16:9', '720p'], provider);
  }
});

test('an action change never brings back a setting that only the previous model has', () => {
  for (const provider of ['fal', 'evolink', 'openrouter']) {
    const providers = { 'seedance-2.5': provider };
    const h3 = mount({ mode: 'video', videoModel: 'minimax-h3', h3MaxMode: 'text_to_video', videoQuality: '768p', videoDuration: 6 }, { providers });
    h3.pick('Model', 'seedance-2.5');
    const actions = provider === 'openrouter' ? ['generate'] : ['extend', 'edit', 'generate'];
    assert.deepEqual(actions.map(action => { h3.pick('Action', action); return h3.config.videoQuality; }), actions.map(() => '720p'), provider);
    assert.equal(h3.canGenerate, true, provider);
    h3.pick('Model', 'minimax-h3');
    assert.deepEqual(video(h3), [6, '16:9', '768p'], provider);

    const omni = mount({ mode: 'video', videoModel: 'gemini-omni-1.2-flash', videoDuration: 3, videoAspectRatio: '9:16' }, { providers });
    omni.pick('Model', 'seedance-2.5'); omni.pick('Action', 'generate');
    assert.deepEqual(video(omni), [4, '9:16', '720p'], provider);
    assert.equal(omni.canGenerate, true, provider);
  }
  const clip = mount({ mode: 'video', videoModel: 'minimax-h3', h3MaxMode: 'reference_to_video', videoQuality: '768p', videoDuration: 6, referenceVideos: [{ id: 'clip', url: 'https://media.example/a.mp4', mimeType: 'video/mp4', duration: 5 }] }, { providers: { 'seedance-2.5': 'evolink' } });
  clip.pick('Model', 'seedance-2.5');
  clip.openTile(); clip.menu('Continue').props.onClick(); clip.render();
  assert.deepEqual([clip.config.videoQuality, clip.config.referenceVideos[0].isContinuation], ['720p', true]);

  // Edit kept across a model change still gives back the length and ratio chosen before it.
  const edit = mount({ mode: 'video', videoDuration: 8, videoAspectRatio: '9:16' });
  for (const [label, value] of [['Action', 'edit'], ['Model', 'happy-wan'], ['Action', 'generate']]) edit.pick(label, value);
  assert.deepEqual(video(edit), [8, '9:16', '720p']);
});

test('every walk between models and actions ends on settings that the new pair offers', () => {
  const settings = ['Ratio', 'Quality', 'Duration', 'Added duration'];
  for (const [seedance, h3] of [['fal', 'fal'], ['evolink', 'evolink'], ['openrouter', 'fal']]) for (const extreme of [0, -1]) {
    const view = mount({ mode: 'video', videoProvider: seedance }, { providers: { 'seedance-2.5': seedance, 'minimax-h3': h3, 'magi-2': 'evolink' } });
    const actions = () => ['Action', 'H3 Max action', 'Muse Video 2 action', 'MAGI-2 action']
      .flatMap(label => (view.dropdown(label)?.options ?? []).filter(option => !option.disabled).map(({ value }) => [label, value]));
    let path = [];
    const go = (label, value) => {
      view.pick(label, value); path.push(value);
      for (const name of settings) {
        const shown = view.dropdown(name);
        if (shown) assert.ok(shown.options.some(option => option.value === shown.value), `${seedance}: ${path.join(' > ')} shows ${name} ${shown.value}`);
      }
    };
    const models = view.dropdown('Model').options.map(option => option.value);
    for (const from of models) {
      view.pick('Model', from);
      for (const action of actions()) for (const to of models) {
        path = [];
        go('Model', from); go(...action);
        // The shortest and longest, lowest and highest choices are the ones another model lacks.
        for (const name of settings) if (view.dropdown(name)?.options.length) go(name, view.dropdown(name).options.at(extreme).value);
        go('Model', to);
        for (const next of actions()) go(...next);
      }
    }
  }
});

test('a silent choice from another model does not follow into Seedance, which has no sound control', () => {
  for (const provider of ['fal', 'evolink', 'openrouter']) {
    const view = mount({ mode: 'video', videoModel: 'magi-2', videoProvider: 'evolink', magi2Mode: 'text_only', videoQuality: '1080p', audioEnabled: false }, { providers: { 'magi-2': 'evolink', 'seedance-2.5': provider } });
    view.pick('Model', 'seedance-2.5');
    assert.equal(view.config.audioEnabled, true, provider);
  }
});

test('choosing the video model already in use keeps its settings', () => {
  const view = mount({ mode: 'video', videoModel: 'magi-2', videoProvider: 'evolink', magi2Mode: 'reference_to_video', videoDuration: 12, videoAspectRatio: '9:16', videoQuality: '1080p', audioEnabled: false }, { providers: { 'magi-2': 'evolink' } });
  const before = view.config;
  view.pick('Model', 'magi-2');
  assert.equal(view.config, before);
});

test('switching to Nano Banana 3 keeps a drawn edit area and the source canvas', () => {
  const region = { x: .1, y: .1, width: .2, height: .2 };
  const view = mount({ imageOperation: 'edit', nanoBanana3Options: { mode: 'generate', aspectRatio: '1:1' }, referenceImages: [{ ...image('room'), isEditSource: true, editRegion: region }] });
  view.pick('Model', 'gemini-nano-banana-3');
  assert.deepEqual([view.config.nanoBanana3Options.mode, view.config.nanoBanana3Options.aspectRatio], ['edit', 'auto']);
  assert.deepEqual(view.config.referenceImages[0].editRegion, region);
});

test('a Nano Banana 3 edit area leaves the ratio to the source image', () => {
  const view = mount({ imageModel: 'gemini-nano-banana-3', nanoBanana3Options: { mode: 'generate', aspectRatio: '1:1' }, referenceImages: [image('wide')] });
  view.openTile(); view.menu('Edit area').props.onClick(); view.render();
  view.node(node => node.type === 'ImageEditArea').props.onSave({ x: 0, y: 0, width: .5, height: .5 }, { width: 1600, height: 900 });
  assert.equal(view.config.nanoBanana3Options.aspectRatio, 'auto');
});

test('Edit whole image takes the ratio of the attached photo without the photo load editing the draft', () => {
  const view = mount({ imageModel: 'gemini-nano-banana-2.1', referenceImages: [image('wide')] });
  const before = view.config;
  view.node(node => node.type === 'img' && node.props.src.endsWith('wide')).props.onLoad({ currentTarget: { naturalWidth: 1920, naturalHeight: 1080 } });
  assert.equal(view.config, before, 'a late thumbnail must not stop a Brainstorm or Enhance');
  view.openTile(); view.menu('Edit whole image').props.onClick();
  assert.equal(view.config.aspectRatio, '16:9');
});

test('a failed settings read keeps the Brainstorm sample, and another provider stops it', async () => {
  let request;
  const view = mount({}, { providers: { 'gpt-image-2.6-sunburst': 'openai' }, props: { onBrainstormGenerate: accepted => { request = accepted; return 'batch'; } } });
  view.label('Brainstorm Ideas').props.onClick(); view.render();
  view.node(node => node.type === 'button' && node.props.children?.includes?.('Simple')).props.onClick(); view.render();
  await view.label('Generate brainstorm images').props.onClick(); view.render();
  assert.equal(request.isCurrent(), true);
  const { preferences } = globalThis.__workspace.settings;
  globalThis.__workspace.settings = { preferences, loading: true }; view.render();
  globalThis.__workspace.settings = { preferences: {}, loading: false, error: 'Provider preferences could not be loaded.' }; view.render();
  assert.equal(request.isCurrent(), true);
  globalThis.__workspace.settings = { preferences: { 'gpt-image-2.6-sunburst': 'fal' }, loading: false };
  globalThis.__workspace.providers['gpt-image-2.6-sunburst'] = 'fal'; view.render();
  assert.equal(request.isCurrent(), false);
});

test('an accepted Brainstorm closes its panel, so Generate works again', async () => {
  const view = mount({}, { props: { onBrainstormGenerate: () => 'batch' } });
  view.label('Brainstorm Ideas').props.onClick(); view.render();
  view.node(node => node.type === 'button' && node.props.children?.includes?.('Simple')).props.onClick(); view.render();
  view.node(node => node.type === 'label' && node.props.children?.includes?.('Generate all')).props.children.find(child => child.type === 'input').props.onChange(); view.render();
  assert.equal(view.canGenerate, false);
  await view.label('Generate brainstorm images').props.onClick(); view.render();
  assert.equal(view.label('Generate brainstorm images'), undefined);
  assert.equal(view.canGenerate, true);
});

test('Undo restores a cleared draft but never mixes it into a newly loaded one', () => {
  const view = mount({ prompt: 'Old cats', referenceImages: [image('cat')] });
  const clear = () => { view.node(node => /^Clear Prompt/.test(node.props.title)).props.onClick(); view.render(); };
  clear();
  view.node(node => node.props.title === 'Undo').props.onClick(); view.render();
  assert.equal(view.config.prompt, 'Old cats');
  clear();
  view.load({ prompt: 'Product shot of a watch', referenceImages: [image('watch')] });
  assert.equal(view.node(node => node.props.title === 'Undo'), undefined);
});

test('choosing the H3 Max value already shown does not mark a paid Enhance as stale', () => {
  const view = mount({ mode: 'video', videoModel: 'minimax-h3', h3MaxMode: 'text_to_video', videoQuality: '768p', videoDuration: 6, prompt: 'Enhanced', originalPrompt: 'Brief' });
  view.set(getPromptEnhancementTarget(view.config));
  view.pick('H3 Max prompt expansion', 'balanced');
  assert.equal(view.canGenerate, true);
  view.pick('H3 Max prompt expansion', 'quality');
  assert.equal(view.canGenerate, false);
});

test('Seedream borrows the image count and gives it back', () => {
  const view = mount({ count: 4 });
  view.pick('Model', 'seedream-5.5');
  assert.equal(view.config.count, 1);
  view.pick('Model', 'gemini-nano-banana-2.1');
  assert.equal(view.config.count, 4);
});

test('Ctrl/Cmd+Enter on a focused photo is left to Generate', () => {
  const view = mount({ referenceImages: [image('photo')] });
  const press = keys => { const event = { key: 'Enter', prevented: false, preventDefault() { this.prevented = true; }, currentTarget: { click() { event.clicked = true; } }, ...keys }; view.tile().props.onKeyDown(event); return [event.prevented, !!event.clicked]; };
  assert.deepEqual(press({ metaKey: true }), [false, false]);
  assert.deepEqual(press({ ctrlKey: true }), [false, false]);
  assert.deepEqual(press({}), [true, true]);
});

test('a library read that started before a save does not undo it', async () => {
  const saved = { id: 'saved', data: 'data:image/png;base64,new', mimeType: 'image/png', createdAt: 1 };
  const reads = [];
  const view = mount({ referenceImages: [image('photo')] });
  globalThis.__storage.getReferenceGallery = () => new Promise(resolve => reads.push(resolve));
  globalThis.__storage.saveReferenceImage = async () => saved;
  view.label('Reference Gallery').props.onClick(); view.render();
  await view.label('Reference Gallery').props.onDrop({ preventDefault() {}, dataTransfer: { types: [], getData: type => type === 'application/nanogen-ref-id' ? 'photo' : '' } });
  reads.shift()([]);
  await until(() => reads.length);
  reads.shift()([saved]);
  await new Promise(resolve => setImmediate(resolve)); view.render();
  assert.deepEqual(view.node(node => node.type === 'SavedReferenceImages').props.images, [saved]);
});

test('a gallery image that cannot be saved or attached says so', async () => {
  const view = mount();
  globalThis.fetch = async () => new Response('expired', { status: 400 });
  const drop = { preventDefault() {}, stopPropagation() {}, currentTarget: {}, dataTransfer: { types: ['application/nanogen-media'], files: [], getData: type => type === 'application/nanogen-media' ? JSON.stringify({ mediaType: 'image', url: 'https://media.example/a.png' }) : '' } };
  await view.label('Reference Gallery').props.onDrop(drop); view.render();
  assert.match(view.text(), /Gallery image download failed \(400\)/);
  const attach = mount();
  globalThis.fetch = async () => new Response('expired', { status: 403 });
  await attach.label('Create').props.onDrop(drop); attach.render();
  assert.match(attach.text(), /Gallery image download failed \(403\)/);
  assert.equal(attach.canGenerate, true);
});
