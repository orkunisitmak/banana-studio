import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';

// Same in-memory Controls harness as happy-wan-ui: mount the actual composer,
// settings, mention menu and idea chooser. No storage or provider requests.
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
    export const Component = class { constructor(props) { this.props = props; } };
    export const lazy = fn => ({ $$typeof: 'lazy', fn });
    export const Suspense = Symbol.for('react.suspense');
    export default { useState, useRef, useLayoutEffect, useEffect, useMemo, useCallback, Component, lazy, Suspense };
  `,
  'react/jsx-runtime': `export const Fragment = Symbol(), jsx = (type, props) => ({ type, props }), jsxs = jsx;`,
  'react-dom': 'export const createPortal = node => node, flushSync = fn => fn();',
  'lucide-react': 'module.exports = new Proxy({}, { get: (_, key) => key === "__esModule" ? false : () => null });',
  ControlDropdown: 'export const Dropdown = props => ({ type: "Dropdown", props });',
  ProviderRoutingSettings: `
    const preferences = { 'muse-video-2': 'fal', 'magi-2': 'evolink' };
    export function useProviderWorkspace(model) {
      return { settings: { preferences, loading: false }, route: { model, provider: preferences[model] || 'fal', available: { fal: true, evolink: true, openai: true } } };
    }
  `,
  providerRouting: `export const selectProvider = async () => 'fal';`,
  geminiService: `
    export const enhancePrompt = () => { throw Error('Unexpected image Enhance'); };
    export const enhanceVideoPrompt = (...args) => globalThis.museUI.enhance(...args);
    export const brainstormMuseVideo2 = async () => ['Ocean spray', 'A bell rings', 'Soft rain'];
  `,
  storageService: `
    export const compressImage = async data => data, estimateBase64Size = () => 32, refreshMediaAccessUrl = async url => url;
    export const saveReferenceImage = async () => null, getReferenceGallery = async () => [], deleteReferenceImage = async () => {};
    export const uploadVideoBlobToPublicUrl = blob => globalThis.museUI.upload(blob);
    export const uploadBlobToPublicUrl = () => { throw Error('Unexpected image upload'); };
  `,
  authService: 'export const logUsage = async () => {}, supabase = null;',
  h3MaxReferenceMetadata: 'export const hydrateH3MaxReferenceDimensions = async c => c, isH3ReferenceDimensionKnown = () => true;',
};
for (const name of ['YouTubeChannelRef', 'SavedPeople', 'SavedReferenceImages', 'ImageEditArea']) modules[name] = `export const ${name} = () => null;`;
const bundle = await build({
  stdin: { contents: `export { begin, reset } from 'react'; export { Controls } from './src/components/Controls.tsx';`, resolveDir: root },
  write: false, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic',
  define: { 'import.meta.url': '"file:///x/"', 'import.meta.env': '{}' },
  plugins: [{ name: 'muse-controls', setup(builder) {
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
  createElement: () => ({
    style: {}, appendChild() {}, offsetLeft: 0, offsetTop: 0,
    duration: 6, set src(_) { queueMicrotask(() => this.onloadedmetadata?.()); }, removeAttribute() {}, load() {},
  }),
};
globalThis.getComputedStyle = () => [];
globalThis.FileReader = class {
  readAsDataURL(file) {
    this.result = `data:${file.type};base64,eA==`;
    queueMicrotask(() => this.onload({ target: this }));
  }
};
const { begin, reset, Controls } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const image = id => ({ id, data: `https://example.test/${id}.png`, mimeType: 'image/png' });
const video = (id, duration) => ({ id, duration, url: `https://example.test/${id}.mp4`, mimeType: 'video/mp4' });
const sound = { id: 'track', url: 'https://example.test/song.wav', mimeType: 'audio/wav' };
const action = 'Muse Video 2 action';
const text = node => Array.isArray(node) ? node.map(text).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : node?.props ? text(node.props.children) : '';

function mount(overrides = {}) {
  reset();
  globalThis.museUI = {
    upload: async blob => `https://example.test/${await blob.text()}`,
    enhance: async () => 'Enhanced shot',
  };
  let config = {
    mode: 'video', videoModel: 'muse-video-2', videoProvider: 'fal', videoOperation: 'generate',
    videoQuality: '720p', videoDuration: 5, videoAspectRatio: '16:9', audioEnabled: true,
    prompt: 'Quiet harbour', referenceImages: [], referenceVideos: [], referenceAudios: [],
    count: 7, aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-nano-banana-2.1', ...overrides,
  };
  let tree, nodes, generations = 0;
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
      config, activeRequests: 0, templates: [], onGenerate: () => { generations++; },
      onChange: update => { config = typeof update === 'function' ? update(config) : update; },
    } });
  };
  const dropdown = label => nodes.find(n => n.type === 'Dropdown' && n.props.label === label)?.props;
  const label = name => nodes.find(n => n.props['aria-label'] === name);
  const prompt = () => nodes.find(n => n.type === 'textarea' && n.props.onKeyDown);
  render();
  return {
    render, dropdown, label, prompt,
    get text() { return text(tree); },
    get enhance() { return label('Enhance prompt'); },
    get config() { return config; }, get generations() { return generations; },
    get generate() { return nodes.find(n => n.type === 'button' && n.props.onClick?.name === 'handleGenerate'); },
    select(name, value) { dropdown(name).onSelect(value); render(); },
    title: name => nodes.find(n => n.props.title === name),
    button: name => nodes.find(n => n.type === 'button' && text(n).trim().startsWith(name)),
    input: type => nodes.find(n => n.type === 'input' && n.props.accept?.startsWith(type) && !n.props['aria-label']),
    drop: files => nodes.find(n => n.type === 'div' && n.props.onDrop).props.onDrop({ preventDefault() {}, stopPropagation() {}, dataTransfer: { files, getData: () => '' } }),
    tile: badge => nodes.find(n => n.type === 'div' && n.props.onClick && text(n).trim() === badge),
    type(value) {
      Object.assign(field, { value, selectionStart: value.length });
      prompt().props.onChange({ target: field });
      render();
    },
  };
}

test('switching to Muse resets incompatible model settings and exposes only its five actions, ratios and 4–30s durations', () => {
  const view = mount({ videoModel: 'happy-wan', videoOperation: 'edit', videoAspectRatio: 'adaptive', videoDuration: -1,
    audioEnabled: false, videoQuality: '1080p', happyWanOptions: { tier: 'prime' }, videoPromptExpansionMode: 'quality' });
  view.select('Model', 'muse-video-2');
  const { videoProvider, videoOperation, videoQuality, videoDuration, audioEnabled, videoPromptExpansionMode, happyWanOptions } = view.config;
  assert.deepEqual([videoProvider, videoOperation, videoQuality, videoDuration, audioEnabled, videoPromptExpansionMode, happyWanOptions],
    ['fal', 'generate', '720p', 5, true, 'disabled', undefined]);
  assert.equal(view.dropdown(action).value, 'text_to_video');
  assert.deepEqual(view.dropdown(action).options.map(o => o.label), ['Text to Video', 'Image to Video', 'Reference to Video', 'Video to Video', 'Continue Video']);
  assert.deepEqual(view.dropdown('Duration').options.map(o => o.value), Array.from({ length: 27 }, (_, i) => String(i + 4)));
  for (const label of ['Action', 'Audio', 'Quality', 'Tier', 'Draft preview', 'Output format', 'MAGI-2 action']) assert.equal(view.dropdown(label), undefined);
  assert.match(view.text, /720p.*Synchronized sound/);
  assert.match(text(view.generate), /\$0\.40 · 1 video/, 'image batch count does not multiply video price');
  assert.equal(view.label('Add reference images').props.disabled, true);
  assert.equal(view.label('Add mixed media'), undefined);
  const fixed = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
  for (const mode of ['image_to_video', 'reference_to_video', 'video_to_video', 'continue_video', 'text_to_video']) {
    view.select('Ratio', '9:16');
    view.select(action, mode);
    const ratios = ['text_to_video', 'reference_to_video'].includes(mode) ? fixed : ['adaptive', ...fixed];
    assert.deepEqual(view.dropdown('Ratio').options.map(o => o.value), ratios);
    assert.equal(view.config.videoAspectRatio, ratios[0]);
    assert.equal(view.config.videoOperation, 'generate');
    assert.equal(view.generate.props.disabled, !['text_to_video', 'reference_to_video'].includes(mode));
  }
  view.select('Duration', '30');
  assert.match(text(view.generate), /\$2\.40/);
  view.select('Model', 'magi-2');
  assert.equal(view.config.museVideo2Mode, undefined);
  assert.equal(view.button('Brainstorm'), undefined);
  assert.equal(view.dropdown('MAGI-2 action').value, 'text_only');
});

test('model switching keeps media in order; changing action exposes incompatible media for removal rather than dropping it', () => {
  const view = mount({ videoModel: 'seedance-2.5', referenceImages: [{ ...image('start'), isLastFrame: true }],
    referenceVideos: [{ ...video('source', 60), isContinuation: true }], referenceAudios: [sound] });
  view.select('Model', 'muse-video-2');
  assert.equal(view.config.museVideo2Mode, 'continue_video');
  assert.equal(view.config.referenceImages[0].isLastFrame, false);
  assert.equal(view.config.referenceVideos[0].isContinuation, false);
  assert.equal(view.input('video/').props.multiple, false);
  assert.match(text(view.generate), /\$2\.80/);
  const help = text(view.label('Generation messages'));
  assert.match(help, /last 30/i);
  assert.match(help, /previous video/i);
  assert.ok(view.tile('Previous video'));
  assert.equal(view.tile('@Video1'), undefined);
  view.type('Carry on from @prev');
  view.prompt().props.onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} });
  assert.equal(view.config.prompt, 'Carry on from the previous video ');
  view.render();
  view.select(action, 'reference_to_video');
  assert.equal(view.label('Add video input'), undefined);
  assert.equal(view.generate.props.disabled, true);
  assert.equal(view.config.referenceVideos[0].id, 'source');
  view.tile('Extra video').props.onClick({ stopPropagation() {}, currentTarget: { getBoundingClientRect: () => ({ top: 250, left: 100, width: 48 }) } });
  view.render();
  assert.equal(view.title('Continue'), undefined);
  view.title('Remove').props.onClick();
  view.render();
  assert.equal(view.generate.props.disabled, false);
  assert.equal(view.config.referenceAudios[0].id, 'track');
  assert.equal(view.config.referenceImages[0].id, 'start');
  assert.match(text(view.generate), /\$0\.40/);
});

test('mixed picker preserves per-kind order and inserts native Muse mentions by keyboard and mouse', async t => {
  const view = mount({ museVideo2Mode: 'video_to_video' });
  const picker = view.label('Add mixed media').props;
  assert.match(picker.accept, /image\/\*.*audio\/\*.*video\/mp4/);
  const target = { value: 'picked', files: [
    new File(['one'], 'a.mp4'), new File(['x'], 'a.png', { type: 'image/png' }),
    new File(['two'], 'b.webm'), new File(['y'], 'a.wav', { type: 'audio/wav' }),
  ] };
  await picker.onChange({ target });
  view.render();
  for (const clip of view.config.referenceAudios) t.after(() => URL.revokeObjectURL(clip.url));
  assert.equal(target.value, '');
  assert.deepEqual(view.config.referenceVideos.map(v => v.url), ['https://example.test/one', 'https://example.test/two']);
  assert.equal(view.config.referenceVideos[1].mimeType, 'video/webm');
  assert.match(text(view.label('Add reference images')), /1\/20/);
  assert.match(text(view.label('Add video input')), /2\/5/);
  assert.match(text(view.label('Add audio input')), /1\/5/);
  assert.match(text(view.generate), /\$1\.36/);
  for (const badge of ['@Image1', '@Video1', '@Video2', '@Audio1']) assert.ok(view.tile(badge), badge);
  view.type('Follow @vid');
  const key = key => view.prompt().props.onKeyDown({ key, nativeEvent: {}, preventDefault() {} });
  key('ArrowDown');
  view.render();
  key('Enter');
  assert.equal(view.config.prompt, 'Follow @Video2 ');
  view.type(`${view.config.prompt}and @im`);
  view.button('@Image1').props.onMouseDown({ preventDefault() {} });
  view.type(`${view.config.prompt}with @aud`);
  key('Tab');
  assert.equal(view.config.prompt, 'Follow @Video2 and @Image1 with @Audio1 ');
  assert.equal(view.generations, 0);
});

test('rejects an over-capacity mixed drop before any upload and does not invent prices for unknown source lengths', async () => {
  const view = mount({ museVideo2Mode: 'continue_video' });
  let uploads = 0;
  globalThis.museUI.upload = async () => { uploads++; };
  await view.drop([new File(['x'], 'one.png'), new File(['v'], 'one.mov'), new File(['w'], 'two.mp4')]);
  view.render();
  assert.equal(uploads, 0);
  assert.equal(view.config.referenceImages.length, 0);
  assert.match(text(view.label('Generation messages')), /Remove attachments or choose another action/);
  const unknown = mount({ museVideo2Mode: 'video_to_video', referenceVideos: [video('unmeasured')] });
  assert.match(text(unknown.generate), /Price unavailable/);
  const tooLong = mount({ museVideo2Mode: 'video_to_video', referenceVideos: [video('first', 16), video('second', 15)] });
  assert.equal(tooLong.generate.props.disabled, true);
  assert.match(text(tooLong.label('Generation messages')), /30 seconds/);
});

test('a fast drop cannot jump ahead of an earlier video selection and silently reassign @Video1', async () => {
  const view = mount({ museVideo2Mode: 'video_to_video', prompt: 'Follow @Video1 into @Video2' });
  const gate = Promise.withResolvers();
  globalThis.museUI.upload = () => gate.promise;
  const first = view.input('video/').props.onChange({ target: { files: [new File(['a'], 'first.mp4')] } });
  view.render();
  globalThis.museUI.upload = async () => 'https://example.test/second';
  const second = view.drop([new File(['b'], 'second.mp4')]);
  await setImmediate();
  gate.resolve('https://example.test/first');
  await Promise.all([first, second]);
  view.render();
  assert.deepEqual(view.config.referenceVideos.map(v => v.url), ['https://example.test/first', 'https://example.test/second']);
  assert.equal(view.generate.props.disabled, false);
});

test('Clear and action changes retire pending uploads, while ordinary prompt edits survive', async () => {
  for (const change of ['clear', 'switch', 'edit']) {
    const view = mount({ museVideo2Mode: 'video_to_video', referenceVideos: [video('source', 5)] });
    const gate = Promise.withResolvers();
    globalThis.museUI.upload = () => gate.promise;
    const pending = view.input('video/').props.onChange({ target: { files: [new File(['x'], 'clip.mp4')] } });
    view.render();
    assert.equal(view.generate.props.disabled, true);
    assert.equal(view.enhance.props.disabled, true);
    assert.equal(view.button('Brainstorm').props.disabled, true);
    if (change === 'clear') view.title('Clear prompt and media').props.onClick();
    if (change === 'switch') view.select(action, 'continue_video');
    if (change === 'edit') view.type('Updated during upload');
    view.render();
    gate.resolve('https://example.test/clip.mp4');
    await pending;
    view.render();
    assert.equal(view.config.referenceVideos.length, { clear: 0, switch: 1, edit: 2 }[change]);
    assert.equal(view.config.prompt, { clear: '', switch: 'Quiet harbour', edit: 'Updated during upload' }[change]);
    assert.equal(view.generations, 0);
  }
});

test('Enhance uses the active mode and ratio, rejects late responses, and requires Revert after a context change', async () => {
  const view = mount({ museVideo2Mode: 'image_to_video', referenceImages: [image('opening')], videoAspectRatio: 'adaptive' });
  assert.match(text(view.label('Generation messages')), /first frame.*9,964/i);
  assert.equal(view.input('image/').props.multiple, false);
  assert.equal(view.label('Add audio input'), undefined);
  let request;
  globalThis.museUI.enhance = async (...args) => { request = args; return 'A slow pan'; };
  await view.enhance.props.onClick();
  view.render();
  assert.deepEqual(request[11], { mode: 'image_to_video', aspectRatio: 'adaptive' });
  assert.equal(view.config.prompt, 'A slow pan');
  assert.equal(view.generate.props.disabled, false);
  view.select(action, 'reference_to_video');
  assert.equal(view.generate.props.disabled, true);
  view.button('Revert').props.onClick();
  view.render();
  assert.equal(view.config.prompt, 'Quiet harbour');
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  globalThis.museUI.enhance = () => { started.resolve(); return gate.promise; };
  const pending = view.enhance.props.onClick();
  await started.promise;
  view.select(action, 'image_to_video');
  gate.resolve('Stale idea');
  await pending;
  assert.equal(view.config.prompt, 'Quiet harbour');
  assert.equal(view.generations, 0);
});

test('Brainstorm accepts a blank brief, inserts only the chosen editable prompt and never submits a video', async () => {
  const view = mount({ prompt: '', promptPreparation: { action: 'enhance', model: 'gemini-4-hydrogen' } });
  assert.equal(view.generate.props.disabled, true);
  assert.equal(view.button('Brainstorm').props.disabled, false);
  await view.button('Brainstorm').props.onClick();
  view.render();
  await view.button('Get 3 ideas').props.onClick();
  view.render();
  assert.equal(view.config.prompt, '');
  view.button('Use idea 2').props.onClick();
  view.render();
  assert.equal(view.prompt().props.value, 'A bell rings');
  assert.equal(view.config.promptPreparation, undefined);
  view.type('A bell rings twice');
  assert.equal(view.config.prompt, 'A bell rings twice');
  assert.equal(view.generations, 0);
  await view.generate.props.onClick();
  assert.equal(view.generations, 1);
});
