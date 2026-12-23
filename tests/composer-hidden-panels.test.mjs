import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Same in-memory Controls harness as muse-video-2-ui. Leaving Create (by hand or
// when a generation is accepted) must hide the composer, not unmount the panels
// whose requests are still running.
const root = fileURLToPath(new URL('..', import.meta.url));
const modules = {
  react: `
    const slots = new Map(); let state, index;
    export function reset() { slots.clear(); }
    export function begin(type) {
      if (!slots.has(type)) slots.set(type, []);
      state = slots.get(type); index = 0;
    }
    export function useState(initial) {
      const store = state, i = index++;
      if (!(i in store)) store[i] = typeof initial === 'function' ? initial() : initial;
      return [store[i], next => { store[i] = typeof next === 'function' ? next(store[i]) : next; }];
    }
    export function useRef(current) { return state[index++] ??= { current }; }
    export function useLayoutEffect(run, deps) {
      const i = index++, previous = state[i];
      if (deps && previous && deps.every((v, j) => Object.is(v, previous.deps[j]))) return;
      previous?.cleanup?.();
      state[i] = { deps, cleanup: run() };
    }
    export const useEffect = () => {}, useMemo = fn => fn(), useCallback = fn => fn;
    export const useId = () => 'hidden-test';
    export default { useId, useState, useRef, useLayoutEffect, useEffect, useMemo, useCallback };
  `,
  'react/jsx-runtime': `export const Fragment = Symbol(), jsx = (type, props) => ({ type, props }), jsxs = jsx;`,
  'react-dom': 'export const createPortal = node => node, flushSync = fn => fn();',
  'lucide-react': 'module.exports = new Proxy({}, { get: (_, key) => key === "__esModule" ? false : () => null });',
  ControlDropdown: 'export const Dropdown = props => ({ type: "Dropdown", props });',
  ProviderRoutingSettings: `
    export function useProviderWorkspace(model) {
      return { settings: { preferences: {}, loading: false }, route: { model, provider: 'fal', available: { fal: true, evolink: true, openai: true } } };
    }
  `,
  providerRouting: `export const selectProvider = async () => 'fal';`,
  geminiService: 'export const enhancePrompt = () => { throw Error("Unexpected Enhance"); }, enhanceVideoPrompt = enhancePrompt;',
  storageService: `
    export const compressImage = async data => data, estimateBase64Size = () => 32, refreshMediaAccessUrl = async url => url;
    export const saveReferenceImage = async () => null, getReferenceGallery = async () => [], deleteReferenceImage = async () => {};
    export const uploadVideoBlobToPublicUrl = () => { throw Error('Unexpected upload'); }, uploadBlobToPublicUrl = uploadVideoBlobToPublicUrl;
  `,
  authService: 'export const logUsage = async () => {}, supabase = null;',
  h3MaxReferenceMetadata: 'export const hydrateH3MaxReferenceDimensions = async c => c, isH3ReferenceDimensionKnown = () => true;',
};
// Panels render as markers so the test sees their props; null when unmounted.
for (const name of ['YouTubeChannelRef', 'MuseVideo2Brainstorm']) modules[name] = `export const ${name} = props => ({ type: '${name}', props });`;
for (const name of ['SavedPeople', 'SavedReferenceImages', 'ImageEditArea']) modules[name] = `export const ${name} = () => null;`;
const bundle = await build({
  stdin: { contents: `export { begin, reset } from 'react'; export { Controls } from './src/components/Controls.tsx';`, resolveDir: root },
  write: false, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic',
  define: { 'import.meta.url': '"file:///x/"', 'import.meta.env': '{}' },
  plugins: [{ name: 'hidden-controls', setup(builder) {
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
globalThis.fetch = async () => { throw Error('Unexpected network request'); };
globalThis.document = {
  body: { appendChild() {}, removeChild() {} }, querySelector: () => null,
  documentElement: { style: { setProperty() {}, removeProperty() {} } },
  addEventListener() {}, removeEventListener() {},
  createElement: () => ({ style: {}, appendChild() {}, removeAttribute() {}, load() {} }),
};
globalThis.getComputedStyle = () => [];
const { begin, reset, Controls } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

function mount(overrides = {}, initialView = 'gallery') {
  reset();
  let config = {
    mode: 'image', imageModel: 'gemini-nano-banana-2.1', prompt: 'Cosy studio', referenceImages: [], referenceVideos: [], referenceAudios: [],
    count: 1, aspectRatio: '16:9', resolution: '1K', videoModel: 'muse-video-2', videoProvider: 'fal', videoOperation: 'generate',
    videoQuality: '720p', videoDuration: 5, videoAspectRatio: '16:9', audioEnabled: true, ...overrides,
  };
  let studioView = initialView, promptLoadVersion = 0, tree, nodes;
  const field = { focus() {}, setSelectionRange() {}, scrollTop: 0, style: {} };
  const visit = node => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(visit);
    if (typeof node.type === 'function') {
      begin(node.type);
      return visit(node.type(node.props));
    }
    if (node.type === 'textarea' && node.props.ref) node.props.ref.current = field;
    nodes.push(node);
    node.props.children = visit(node.props.children);
    return node;
  };
  const render = () => {
    nodes = [];
    tree = visit({ type: Controls, props: {
      config, studioView, promptLoadVersion, activeRequests: 0, templates: [], onGenerate() {},
      onStudioViewChange: view => { studioView = view; },
      onChange: update => { config = typeof update === 'function' ? update(config) : update; },
    } });
  };
  render();
  return {
    render,
    show(view) { studioView = view; render(); },
    // Re-create or a template loads a new prompt from Gallery.
    load() { promptLoadVersion++; render(); },
    node: predicate => nodes.find(predicate),
    get composer() { return nodes.find(n => n.props['aria-label'] === 'Create'); },
    get config() { return config; },
    get view() { return studioView; },
  };
}

test('Gallery before the first visit to Create renders no composer', () => {
  const view = mount();
  assert.equal(view.composer, undefined);
  assert.equal(view.node(n => n.type === 'YouTubeChannelRef'), undefined);
});

test('leaving Create hides the composer but keeps the YouTube panel mounted', () => {
  const view = mount({}, 'create');
  assert.equal(view.composer.props.hidden, false);
  assert.equal(view.node(n => n.type === 'YouTubeChannelRef').props.hidden, false);
  // The automatic switch after an accepted generation works the same way.
  view.show('gallery');
  assert.equal(view.composer.props.hidden, true);
  const youtube = view.node(n => n.type === 'YouTubeChannelRef');
  assert.ok(youtube, 'a running analysis must not be unmounted');
  assert.equal(youtube.props.hidden, true);
  view.show('create');
  assert.equal(view.composer.props.hidden, false);
  assert.equal(view.node(n => n.type === 'YouTubeChannelRef').props.hidden, false);
});

test('the Muse Brainstorm dialog stays mounted, hidden, while Gallery is shown', () => {
  const view = mount({ mode: 'video', prompt: 'Quiet harbour' }, 'create');
  assert.equal(view.node(n => n.type === 'MuseVideo2Brainstorm').props.hidden, false);
  view.show('gallery');
  assert.equal(view.node(n => n.type === 'MuseVideo2Brainstorm').props.hidden, true);
});

test('a YouTube brief that finishes in Gallery applies the draft and opens Brainstorm only back in Create', () => {
  const view = mount({}, 'create');
  view.node(n => n.props['aria-label'] === 'Brainstorm Ideas').props.ref.current = { focus() {}, contains: () => false };
  const { draftKey, onPrepareBrainstorm } = view.node(n => n.type === 'YouTubeChannelRef').props;
  view.show('gallery');
  onPrepareBrainstorm({
    video: { id: 'A9_az-04bCd', title: 'Episode' }, selectedPersonIds: [], expectedDraftKey: draftKey,
    analysis: { source: 'video', brief: 'What happens', premise: 'The promise' },
  });
  view.render();
  assert.equal(view.config.youtubeSource?.videoId, 'A9_az-04bCd');
  assert.equal(view.composer?.props.hidden, true);
  assert.equal(view.node(n => n.props['data-brainstorm-panel']), undefined, 'no panel over Gallery');
  view.show('create');
  view.render();
  assert.ok(view.node(n => n.props['data-brainstorm-panel']), 'Brainstorm opens on return');
});

test('a new prompt load drops a Brainstorm opening deferred from Gallery', () => {
  const view = mount({}, 'create');
  view.node(n => n.props['aria-label'] === 'Brainstorm Ideas').props.ref.current = { focus() {}, contains: () => false };
  const { draftKey, onPrepareBrainstorm } = view.node(n => n.type === 'YouTubeChannelRef').props;
  view.show('gallery');
  onPrepareBrainstorm({
    video: { id: 'A9_az-04bCd', title: 'Episode' }, selectedPersonIds: [], expectedDraftKey: draftKey,
    analysis: { source: 'video', brief: 'What happens', premise: 'The promise' },
  });
  view.load();
  assert.equal(view.view, 'create', 'loading a prompt returns to Create');
  view.show('create');
  view.render();
  assert.equal(view.node(n => n.props['data-brainstorm-panel']), undefined);
});
