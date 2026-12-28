import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Same in-memory Controls harness as muse-video-2-ui. An open gallery item must
// hide the prompt box, not unmount the panels whose requests are still running.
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

function mount(overrides = {}) {
  reset();
  let config = {
    mode: 'image', imageModel: 'gemini-nano-banana-2.1', prompt: 'Cosy studio', referenceImages: [], referenceVideos: [], referenceAudios: [],
    count: 1, aspectRatio: '16:9', resolution: '1K', videoModel: 'muse-video-2', videoProvider: 'fal', videoOperation: 'generate',
    videoQuality: '720p', videoDuration: 5, videoAspectRatio: '16:9', audioEnabled: true, ...overrides,
  };
  let hidden = false, expanded = false, promptLoadVersion = 0, tree, nodes;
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
      config, hidden, expanded, promptLoadVersion, activeRequests: 0, templates: [], onGenerate() {},
      onExpandedChange: next => { expanded = next; },
      onChange: update => { config = typeof update === 'function' ? update(config) : update; },
    } });
  };
  render();
  return {
    render,
    openItem(open) { hidden = open; render(); },
    // Re-create or a template loads a new prompt.
    load() { promptLoadVersion++; render(); },
    node: predicate => nodes.find(predicate),
    get composer() { return nodes.find(n => n.props['aria-label'] === 'Create'); },
    get config() { return config; },
    get expanded() { return expanded; },
  };
}

test('the prompt box is on the gallery from the start, folded until its field is used', () => {
  const view = mount();
  assert.equal(view.composer.props.hidden, false);
  assert.equal(view.composer.props['data-expanded'], false);
  view.node(n => n.props.id === 'pr-prompt').props.onFocus();
  view.render();
  assert.equal(view.composer.props['data-expanded'], true);
  view.node(n => n.props['aria-label'] === 'Fold prompt box').props.onClick();
  assert.equal(view.expanded, false);
});

test('an open gallery item hides the box but keeps the YouTube panel mounted', () => {
  const view = mount();
  assert.equal(view.node(n => n.type === 'YouTubeChannelRef').props.hidden, false);
  view.openItem(true);
  assert.equal(view.composer.props.hidden, true);
  const youtube = view.node(n => n.type === 'YouTubeChannelRef');
  assert.ok(youtube, 'a running analysis must not be unmounted');
  assert.equal(youtube.props.hidden, true);
  view.openItem(false);
  assert.equal(view.composer.props.hidden, false);
  assert.equal(view.node(n => n.type === 'YouTubeChannelRef').props.hidden, false);
});

test('the Muse Brainstorm dialog stays mounted, hidden, while a gallery item is open', () => {
  const view = mount({ mode: 'video', prompt: 'Quiet harbour' });
  assert.equal(view.node(n => n.type === 'MuseVideo2Brainstorm').props.hidden, false);
  view.openItem(true);
  assert.equal(view.node(n => n.type === 'MuseVideo2Brainstorm').props.hidden, true);
});

const finishYouTubeBehindItem = view => {
  view.node(n => n.props['aria-label'] === 'Brainstorm Ideas').props.ref.current = { focus() {}, contains: () => false };
  const { draftKey, onPrepareBrainstorm } = view.node(n => n.type === 'YouTubeChannelRef').props;
  view.openItem(true);
  onPrepareBrainstorm({
    video: { id: 'A9_az-04bCd', title: 'Episode' }, selectedPersonIds: [], expectedDraftKey: draftKey,
    analysis: { source: 'video', brief: 'What happens', premise: 'The promise' },
  });
};

test('a YouTube brief that finishes behind an open item applies the draft and opens Brainstorm once it closes', () => {
  const view = mount();
  finishYouTubeBehindItem(view);
  view.render();
  assert.equal(view.config.youtubeSource?.videoId, 'A9_az-04bCd');
  assert.equal(view.node(n => n.props['data-brainstorm-panel']), undefined, 'no panel over the item');
  view.openItem(false);
  view.render();
  assert.ok(view.node(n => n.props['data-brainstorm-panel']), 'Brainstorm opens on return');
  assert.equal(view.expanded, true, 'the folded box has no button for the panel to stand beside');
});

test('a new prompt load drops a Brainstorm opening deferred behind an item', () => {
  const view = mount();
  finishYouTubeBehindItem(view);
  view.load();
  view.openItem(false);
  view.render();
  assert.equal(view.node(n => n.props['data-brainstorm-panel']), undefined);
});

test('only the total stands beside Generate, in Image and Video; how it was calculated stays one focus away', () => {
  for (const [draft, amount] of [[{ count: 4 }, /^~\$\d+\.\d\d$/], [{ mode: 'video' }, /^~\$0\.40$/], [{ imageModel: 'gpt-image-2.6-sunburst', count: 4 }, /^Price unknown$/]]) {
    const price = mount(draft).node(n => n.props.className === 'pr-cost').props;
    assert.match(price.children, amount);
    assert.ok(price['aria-label'].startsWith(`Cost estimate: ${price.children}. `) && price['aria-label'].length > 60, price['aria-label']);
    assert.equal(typeof price.onFocus, 'function');
  }
});

test('folding keeps the draft, and a click on the folded line opens the box while its buttons keep their own action', () => {
  const view = mount({ referenceImages: [{ id: 'a', data: 'data:image/png;base64,AA', mimeType: 'image/png' }] });
  const box = () => view.node(n => n.type === 'article').props;
  const click = button => { const target = { closest: () => button }; box().onClick({ target, currentTarget: { contains: () => true } }); view.render(); };
  assert.equal(view.node(n => n.props['aria-label'] === 'Open prompt box').props['aria-expanded'], false);
  assert.ok(view.node(n => n.props['aria-label'] === '1 reference'));
  click({});
  assert.equal(view.expanded, false);
  const draft = view.config;
  click(null);
  assert.equal(view.expanded, true);
  assert.equal(box().onClick, undefined);
  view.node(n => n.props['aria-label'] === 'Fold prompt box').props.onClick();
  view.render();
  assert.equal(view.config, draft);
  assert.equal(view.node(n => n.props.id === 'pr-prompt').props.value, 'Cosy studio');
});
