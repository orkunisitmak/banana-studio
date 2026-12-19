import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
const ts = req('typescript');

globalThis.window = globalThis;
globalThis.location = { hostname: 'localhost', origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '11111111-1111-1111-1111-111111111111', sessionId: '22222222-2222-2222-2222-222222222222' };
globalThis.document = { body: {}, documentElement: { style: { setProperty() {}, removeProperty() {} } }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};

const enhanceRequests = [];
let enhanceResponse = Promise.resolve('Enhanced Happy Wan prompt.');

const controlsBundle = await build({
  stdin: {
    contents: `
      export { __reset, __begin } from 'react';
      export { Controls } from './src/components/Controls.tsx';
      export { HappyWanSettings, selectHappyWan } from './src/components/HappyWanSettings.tsx';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  define: { 'import.meta.url': '"file:///x/"', 'import.meta.env': '{"VITE_X":""}' },
  plugins: [{
    name: 'happy-wan-ui-harness',
    setup(builder) {
      builder.onResolve({ filter: /^(react|react\/jsx-runtime|react-dom|lucide-react)$/ }, args => ({ path: args.path, namespace: 'harness' }));
      builder.onResolve({ filter: /\/(ProviderRoutingSettings|ControlDropdown|geminiService|storageService|authService|YouTubeChannelRef|SavedPeople|SavedReferenceImages|ImageEditArea|h3MaxReferenceMetadata)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'harness' }));
      builder.onLoad({ filter: /.*/, namespace: 'harness' }, args => {
        if (args.path === 'react') {
          return {
            contents: `
              let states = [], idx = 0;
              export const __reset = () => { states = []; idx = 0; };
              export const __begin = () => { idx = 0; };
              export const Fragment = Symbol.for('react.fragment');
              export const createElement = (type, props, ...children) => ({ type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } });
              export const useState = init => { const i = idx++; if (!(i in states)) states[i] = typeof init === 'function' ? init() : init; return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v; }]; };
              export const useRef = v => { const i = idx++; if (!(i in states)) states[i] = { current: v }; return states[i]; };
              export const useEffect = () => {};
              export const useLayoutEffect = fn => { fn?.(); };
              export const useCallback = fn => fn;
              export const useMemo = fn => fn();
              export const Component = class { constructor(props) { this.props = props; } };
              export const lazy = fn => ({ $$typeof: 'lazy', fn });
              export const Suspense = Symbol.for('react.suspense');
              export default { Fragment, createElement, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, Component, lazy, Suspense };
            `,
          };
        }
        if (args.path === 'react/jsx-runtime') {
          return {
            contents: `
              export const Fragment = Symbol.for('react.fragment');
              export const jsx = (type, props) => ({ type, props: props || {} });
              export const jsxs = jsx;
            `,
          };
        }
        if (args.path === 'react-dom') {
          return { contents: 'export const createPortal = node => node; export const flushSync = fn => fn();' };
        }
        if (args.path === 'lucide-react') {
          return { contents: 'const Icon = () => null; module.exports = new Proxy({}, { get: (_, k) => k === "__esModule" ? false : Icon });', loader: 'js' };
        }
        if (args.path === 'ControlDropdown') {
          return { contents: 'export const Dropdown = props => ({ type: "Dropdown", props });' };
        }
        if (args.path === 'ProviderRoutingSettings') {
          return {
            contents: `
              export function useProviderWorkspace(model) {
                const preferences = globalThis.__hwPrefs || { 'happy-wan': 'fal', 'gemini-omni-1.2-flash': 'fal', 'seedance-2.5': 'fal', 'minimax-h3': 'fal', 'magi-2': 'evolink', 'gemini-4-hydrogen': 'fal' };
                const available = { fal: true, evolink: true };
                const choice = preferences[model] ?? 'fal';
                const provider = choice === 'off' ? undefined : choice;
                return { settings: { preferences, personal: preferences, policy: {}, canManage: false, loading: false }, route: { model, choice, available, provider } };
              }
            `,
          };
        }
        if (args.path === 'geminiService') {
          return {
            contents: `
              export const enhancePrompt = async (...args) => globalThis.__hwEnhance('image', args);
              export const enhanceVideoPrompt = async (...args) => globalThis.__hwEnhance('video', args);
            `,
          };
        }
        if (args.path === 'storageService') {
          return { contents: 'export const compressImage = async d => d; export const refreshMediaAccessUrl = async u => u; export const estimateBase64Size = () => 10; export const saveReferenceImage = async () => null; export const getReferenceGallery = async () => []; export const deleteReferenceImage = async () => {}; export const uploadVideoBlobToPublicUrl = async () => "https://example.test/v.mp4"; export const uploadBlobToPublicUrl = async () => "https://example.test/b.bin";' };
        }
        if (args.path === 'authService') {
          return { contents: 'export const logUsage = async () => {}; export const supabase = null;' };
        }
        if (args.path === 'h3MaxReferenceMetadata') {
          return { contents: 'export const hydrateH3MaxReferenceDimensions = async c => c; export const isH3ReferenceDimensionKnown = () => true;' };
        }
        return { contents: `export const ${args.path} = () => null;` };
      });
    },
  }],
});

const { Controls, HappyWanSettings, selectHappyWan, __reset, __begin } = await import(`data:text/javascript;base64,${Buffer.from(controlsBundle.outputFiles[0].text).toString('base64')}`);

globalThis.__hwEnhance = (kind, args) => {
  enhanceRequests.push({ kind, args });
  return enhanceResponse;
};

const renderTree = node => {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node;
  if (Array.isArray(node)) return node.map(renderTree);
  if (typeof node.type === 'function') return renderTree(node.type(node.props || {}));
  if (node.props && 'children' in node.props) {
    return { ...node, props: { ...node.props, children: renderTree(node.props.children) } };
  }
  return node;
};

const collect = (node, pred, out = []) => {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach(item => collect(item, pred, out)); return out; }
  if (pred(node)) out.push(node);
  if (node.props && 'children' in node.props) collect(node.props.children, pred, out);
  return out;
};

const textOf = node => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  return node.props && 'children' in node.props ? textOf(node.props.children) : '';
};

const base = (overrides = {}) => ({
  mode: 'video',
  prompt: 'A quiet harbour at dawn.',
  count: 1,
  aspectRatio: '16:9',
  resolution: '1K',
  imageModel: 'gemini-nano-banana-2.1',
  videoModel: 'happy-wan',
  videoProvider: 'fal',
  videoOperation: 'generate',
  videoQuality: '1080p',
  videoAspectRatio: '16:9',
  videoDuration: 5,
  audioEnabled: true,
  happyWanOptions: { enableSafetyChecker: false },
  referenceImages: [],
  referenceVideos: [],
  referenceAudios: [],
  ...overrides,
});

const image = id => ({ id, data: `https://example.test/${id}.png`, mimeType: 'image/png' });
const video = (id = 'source', duration = 8) => ({ id, url: `https://example.test/${id}.mp4`, mimeType: 'video/mp4', duration });
const audio = (duration = 8) => ({ id: 'sound', url: 'https://example.test/sound.wav', mimeType: 'audio/wav', duration });

function mountControls(initial = {}, prefs) {
  __reset();
  globalThis.__hwPrefs = prefs;
  let config = base(initial);
  const onChange = update => { config = typeof update === 'function' ? update(config) : update; };
  let tree;
  const render = () => {
    __begin();
    tree = renderTree({
      type: Controls,
      props: {
        config,
        onChange,
        onGenerate() {},
        activeRequests: 0,
        templates: [],
        onSaveTemplate() {},
        onUpdateTemplate() {},
        onDeleteTemplate() {},
        onSelectTemplate() {},
      },
    });
    return tree;
  };
  render();
  return {
    get config() { return config; },
    set config(next) { config = next; },
    get tree() { return tree; },
    render,
    all: pred => collect(tree, pred),
    find: pred => collect(tree, pred)[0],
    dropdown: label => collect(tree, node => node.type === 'Dropdown' && node.props?.label === label)[0],
    label: text => collect(tree, node => node.props?.['aria-label'] === text)[0],
    generate: () => collect(tree, node => node.type === 'button' && node.props?.onClick?.name === 'handleGenerate')[0],
  };
}

function mountSettings(initial) {
  __reset();
  let config = base(initial);
  let tree;
  const render = () => {
    __begin();
    tree = renderTree({ type: HappyWanSettings, props: { config, onChange: next => { config = next; } } });
    return tree;
  };
  render();
  return {
    get config() { return config; },
    get tree() { return tree; },
    render,
    all: pred => collect(tree, pred),
    dropdown: label => collect(tree, node => node.type === 'Dropdown' && node.props?.label === label)[0],
    label: text => collect(tree, node => node.props?.['aria-label'] === text)[0],
  };
}

test('Happy Wan controls expose every action, ratio, resolution, duration, audio, safety checker, route label and cost preview', () => {
  const view = mountControls({
    videoModel: 'gemini-omni-1.2-flash', videoOperation: 'upscale', videoQuality: '4K',
    videoAspectRatio: '16:9', videoDuration: 20, audioEnabled: true,
  });
  view.dropdown('Model').props.onSelect('happy-wan');
  view.render();
  assert.equal(view.config.videoModel, 'happy-wan');
  assert.equal(view.config.videoOperation, 'generate');
  assert.equal(view.config.videoQuality, '1080p');
  assert.equal(view.config.videoAspectRatio, '16:9');
  assert.equal(view.config.videoDuration, 20);
  assert.equal(view.config.happyWanOptions.enableSafetyChecker, false);
  assert.equal(view.config.happyWanOptions.tier, 'standard');
  assert.deepEqual(view.dropdown('Action').props.options.map(o => o.value), ['generate', 'edit', 'extend']);
  assert.match(textOf(view.generate()), /\$4\.00/, '20 s at 1080p = $4.00');
  assert.match(textOf(view.label('Generation messages')), /Text to video/);
  assert.doesNotMatch(textOf(view.label('Generation messages')), /Prime ·/);

  const panel = mountSettings(view.config);
  const settingsDropdowns = panel.all(n => n.type === 'Dropdown').map(n => n.props.label);
  assert.equal(settingsDropdowns[0], 'Tier');
  assert.deepEqual(panel.dropdown('Tier').props.options, [
    { label: 'Standard', value: 'standard' },
    { label: 'Prime', value: 'prime' },
  ]);
  assert.equal(panel.dropdown('Tier').props.value, 'standard');
  panel.dropdown('Tier').props.onSelect('prime');
  panel.render();
  assert.equal(panel.config.happyWanOptions.tier, 'prime');
  assert.equal(panel.dropdown('Tier').props.value, 'prime');
  panel.dropdown('Tier').props.onSelect('standard');
  panel.render();
  assert.equal(panel.config.happyWanOptions.tier, 'standard');
  assert.deepEqual(panel.dropdown('Ratio').props.options.map(o => o.value), ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
  assert.deepEqual(panel.dropdown('Quality').props.options.map(o => o.value), ['480p', '720p', '1080p']);
  assert.deepEqual(panel.dropdown('Duration').props.options.map(o => o.value), ['-1', ...Array.from({ length: 44 }, (_, i) => String(i + 2))]);
  assert.deepEqual(panel.dropdown('Audio').props.options.map(o => o.value), ['on', 'off']);
  assert.equal(panel.all(n => n.props?.['aria-label'] === 'Safety checker').length, 0);
  // Auto duration shows Price unavailable
  panel.dropdown('Duration').props.onSelect('-1');
  const autoView = mountControls(panel.config);
  assert.equal(autoView.config.videoDuration, -1);
  assert.match(textOf(autoView.generate()), /Price unavailable/);

  // Image to video with start/end frame roles
  const i2v = mountControls({
    ...view.config, videoDuration: 8, videoQuality: '720p',
    referenceImages: [{ ...image('start'), isFirstFrame: true }],
  });
  assert.match(textOf(i2v.label('Generation messages')), /Image to video/);
  assert.match(textOf(i2v.generate()), /\$0\.80/);
  assert.equal(i2v.generate().props.disabled, false);

  // Reference to video bills output + input video seconds (5s out + 5s ref at 720p = $1.00)
  const r2v = mountControls({
    ...view.config, videoDuration: 5, videoQuality: '720p',
    referenceImages: [image('ref')], referenceVideos: [video('clip', 5)], referenceAudios: [audio(4)],
  });
  assert.match(textOf(r2v.label('Generation messages')), /Reference to video/);
  assert.match(textOf(r2v.generate()), /\$1\.00/);

  // Edit hides ratio and duration picker, shows Source length badge, requires source video, bills 2x source = $4.00
  view.dropdown('Action').props.onSelect('edit');
  view.render();
  assert.equal(view.config.videoDuration, -1);
  assert.equal(view.generate().props.disabled, true);
  const editPanel = mountSettings(view.config);
  assert.equal(editPanel.all(n => n.props?.label === 'Ratio').length, 0);
  assert.equal(editPanel.all(n => n.props?.label === 'Duration' || n.props?.label === 'Added duration').length, 0);
  assert.match(textOf(editPanel.tree), /Source length/);
  const editWithSource = mountControls({ ...view.config, videoQuality: '1080p', referenceVideos: [video('src', 10)] });
  assert.equal(editWithSource.generate().props.disabled, false);
  assert.match(textOf(editWithSource.label('Generation messages')), /Video edit/);
  assert.match(textOf(editWithSource.generate()), /\$4\.00/);

  // Extend hides ratio, labels duration as Added duration (+Ns), bills new + source = $3.00
  view.dropdown('Action').props.onSelect('extend');
  view.render();
  const extendPanel = mountSettings({ ...view.config, videoDuration: 5 });
  assert.equal(extendPanel.all(n => n.props?.label === 'Ratio').length, 0);
  const extendDuration = extendPanel.dropdown('Added duration');
  assert.equal(extendDuration.props.options[0].value, '-1');
  assert.equal(extendDuration.props.options[1].label, '+2s');
  const extendWithSource = mountControls({ ...view.config, videoDuration: 5, videoQuality: '1080p', referenceVideos: [video('src', 10)] });
  assert.equal(extendWithSource.generate().props.disabled, false);
  assert.match(textOf(extendWithSource.label('Generation messages')), /Extend/);
  assert.match(textOf(extendWithSource.generate()), /\$3\.00/);

  // Prime cost previews and hint prefix across text, edit and extend
  const primeText = mountControls({
    ...view.config, videoOperation: 'generate', videoDuration: 5, videoQuality: '1080p',
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
  });
  assert.match(textOf(primeText.generate()), /~\$1\.40/);
  assert.match(textOf(primeText.label('Generation messages')), /Prime · Text to video/);

  const primeEdit = mountControls({
    ...view.config, videoOperation: 'edit', videoDuration: -1, videoQuality: '1080p',
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
    referenceVideos: [video('src', 10)],
  });
  assert.match(textOf(primeEdit.generate()), /~\$4\.48/);
  assert.match(textOf(primeEdit.label('Generation messages')), /Prime · Video edit/);

  const primeExtend = mountControls({
    ...view.config, videoOperation: 'extend', videoDuration: 5, videoQuality: '1080p',
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
    referenceVideos: [video('src', 10)],
  });
  assert.match(textOf(primeExtend.generate()), /~\$3\.08/);
  assert.match(textOf(primeExtend.label('Generation messages')), /Prime · Extend/);
});

test('selectHappyWan is pure, trims attachments, and Controls releases every trimmed blob URL on model switch', () => {
  const originalRevoke = URL.revokeObjectURL;
  const revoked = [];
  URL.revokeObjectURL = url => revoked.push(url);
  try {
    const draft = base({
      videoModel: 'gemini-omni-1.2-flash',
      videoOperation: 'upscale',
      videoQuality: '4K',
      videoAspectRatio: 'unknown',
      videoDuration: 99,
      audioEnabled: false,
      referenceImages: Array.from({ length: 52 }, (_, i) => ({ id: `img-${i}`, data: i >= 49 ? `blob:img-${i}` : `https://example.test/img-${i}.png`, mimeType: 'image/png' })),
      referenceVideos: Array.from({ length: 12 }, (_, i) => ({ id: `vid-${i}`, url: i >= 9 ? `blob:vid-${i}` : `https://example.test/vid-${i}.mp4`, mimeType: 'video/mp4', duration: 3, isContinuation: i === 0 })),
      referenceAudios: Array.from({ length: 12 }, (_, i) => ({ id: `aud-${i}`, url: i >= 9 ? `blob:aud-${i}` : `https://example.test/aud-${i}.wav`, mimeType: 'audio/wav', duration: 3 })),
    });
    const switched = selectHappyWan(draft);
    assert.equal(switched.videoModel, 'happy-wan');
    assert.equal(switched.videoOperation, 'generate');
    assert.equal(switched.videoQuality, '1080p');
    assert.equal(switched.videoAspectRatio, 'adaptive');
    assert.equal(switched.videoDuration, 45);
    assert.equal(switched.audioEnabled, false);
    assert.equal(switched.referenceImages.length, 50);
    assert.equal(switched.referenceVideos.length, 10);
    assert.equal(switched.referenceVideos[0].isContinuation, false);
    assert.equal(switched.referenceAudios.length, 10);
    assert.equal(switched.happyWanOptions.tier, 'standard');
    assert.equal(selectHappyWan({ ...draft, happyWanOptions: { enableSafetyChecker: false, tier: 'prime' } }).happyWanOptions.tier, 'prime');
    assert.equal(selectHappyWan({ ...draft, happyWanOptions: { enableSafetyChecker: false, tier: 'invalid' } }).happyWanOptions.tier, 'standard');
    assert.deepEqual(revoked, [], 'selectHappyWan must stay pure and not revoke URLs');
    const view = mountControls(draft);
    view.dropdown('Model').props.onSelect('happy-wan');
    assert.equal(view.config.videoModel, 'happy-wan');
    assert.deepEqual(revoked.sort(), [
      'blob:aud-10', 'blob:aud-11',
      'blob:img-50', 'blob:img-51',
      'blob:vid-10', 'blob:vid-11',
    ]);
  } finally {
    URL.revokeObjectURL = originalRevoke;
  }
});

test('Happy Wan Enhance passes audio/ratio/quality context and marks subsequent changes stale', async () => {
  enhanceRequests.length = 0;
  enhanceResponse = Promise.resolve('Enhanced Happy Wan prompt.');
  const view = mountControls({
    videoModel: 'happy-wan', videoOperation: 'generate', videoQuality: '1080p',
    videoAspectRatio: '16:9', videoDuration: 10, audioEnabled: false, prompt: 'A harbour at dawn.',
  });
  await view.label('Enhance prompt').props.onClick();
  view.render();
  assert.equal(view.config.prompt, 'Enhanced Happy Wan prompt.');
  assert.equal(enhanceRequests.length, 1);
  assert.equal(enhanceRequests[0].kind, 'video');
  assert.deepEqual(enhanceRequests[0].args[10], { audioEnabled: false, aspectRatio: '16:9', quality: '1080p' });
  // Changing only the tier after Enhance must not mark the prompt stale
  view.config = { ...view.config, happyWanOptions: { ...view.config.happyWanOptions, tier: 'prime' } };
  view.render();
  assert.equal(view.generate().props.disabled, false);
  assert.equal(view.find(node => node.props?.role === 'alert' && textOf(node).includes('yeniden Enhance gerekli')), undefined);
  view.config = { ...view.config, audioEnabled: true };
  view.render();
  assert.equal(view.generate().props.disabled, true);
  const staleBanner = textOf(view.find(node => node.props?.role === 'alert' && textOf(node).includes('yeniden Enhance gerekli')));
  assert.match(staleBanner, /Happy Wan · Generate/);
  assert.doesNotMatch(staleBanner, /Prime/);
  assert.doesNotMatch(staleBanner, /→/);
  assert.doesNotMatch(staleBanner, /Text to video/);
});

// --- App lifecycle & stuck-pending watchdog tests ---
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const appAst = ts.createSourceFile('App.tsx', appSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let generateDecl, watchdogDecl;
function visitApp(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'handleGenerate') {
    generateDecl = `const ${node.getText(appAst)};`;
  }
  if (ts.isCallExpression(node) && node.expression.getText(appAst) === 'useEffect' && node.getText(appAst).includes('failStaleVideoSubmission')) {
    watchdogDecl = node.getText(appAst);
  }
  ts.forEachChild(node, visitApp);
}
visitApp(appAst);
assert.ok(generateDecl && watchdogDecl, 'App.tsx handleGenerate and watchdog exist');

const appBundle = await build({
  stdin: {
    contents: `
      import { DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, getActiveImageModel, isEnhancedPromptStale } from './src/types';
      import { videoDraftError } from './src/lib/video/videoDraftValidation';
      import { isFalSeedanceModel } from './src/lib/video/falSeedance25';
      import { DEFAULT_HAPPY_WAN_OPTIONS, getHappyWanTier, HAPPY_WAN_MODEL } from './src/lib/video/happyWan';
      import { getEvoH3DraftMode } from './src/lib/video/evoH3MaxConfig';
      import { H3_MAX_CAPABILITIES } from './src/lib/video/h3Max';
      import { getH3MaxMode } from './src/lib/video/h3MaxConfig';
      import { resolveImageDraft } from './src/lib/images/imageDraftValidation';
      import { isStuckPendingMedia, VIDEO_SUBMISSION_HEARTBEAT_INTERVAL_MS } from './src/lib/gallery/stuckPending';
      import { allowPeriodicStaleCheck } from './src/lib/gallery/videoSubmissionLease';

      class DeletedVideoError extends Error { constructor() { super('The video was deleted.'); } }

      export function mountWatchdog(items) {
        let media = [...items], tick;
        const staleCalls = [];
        const isAuthenticated = true;
        const generatedMediaRef = { get current() { return media; } };
        const checkingStaleVideosRef = { current: new Set() };
        const lastStaleVideoCheckRef = { current: new Map() };
        const setGeneratedMedia = update => { media = update(media); };
        const setInterval = cb => { tick = cb; return 1; };
        const clearInterval = () => {};
        const useEffect = effect => effect();
        const failStaleVideoSubmission = async (id, message, now) => { staleCalls.push({ id, message, now }); return true; };
        const updateImageStatus = async () => {};
        ${watchdogDecl};
        return { tick: () => tick(), staleCalls, get media() { return media; } };
      }

      export function mountApp(initialConfig, hooks = {}) {
        const config = initialConfig;
        let media = [], active = 0;
        const notices = [], events = [], statusUpdates = [];
        const userId = 'user-1';
        const currentFolderId = null;
        const supabase = null;
        const recreateLoadingRef = { current: null };
        const deletedMediaIdsRef = { current: new Set() };
        const selectProvider = async () => 'fal';
        const assertWorkspaceSession = async () => {};
        const setGeneratedMedia = update => { media = typeof update === 'function' ? update(media) : update; };
        const setActiveRequests = update => { active = typeof update === 'function' ? update(active) : update; };
        const toast = {
          info: (...args) => notices.push({ level: 'info', args }),
          warning: (...args) => notices.push({ level: 'warning', args }),
          error: (...args) => notices.push({ level: 'error', args }),
          success: (...args) => notices.push({ level: 'success', args }),
          loading: (...args) => { notices.push({ level: 'loading', args }); return 'toast-1'; },
          updateToast: () => {},
          dismissToast: () => {},
        };
        const createPendingVideo = async (...args) => { events.push('pending'); return hooks.createPendingVideo ? hooks.createPendingVideo(...args) : true; };
        const savePreparedVideoReferences = async (...args) => { events.push('prepared-refs'); return hooks.savePreparedVideoReferences ? hooks.savePreparedVideoReferences(...args) : true; };
        const createVideoTask = async (...args) => { events.push('create-task'); return hooks.createVideoTask(...args); };
        const updateVideoStatus = async (id, status, updates) => { events.push(status); statusUpdates.push({ id, status, updates }); };
        const logVideoUsage = (...args) => { events.push('usage'); hooks.logVideoUsage?.(...args); };
        const pollVideoTask = async (...args) => { events.push('poll'); return hooks.pollVideoTask(...args); };
        const persistCompletedVideo = async (...args) => { events.push('persist'); return hooks.persistCompletedVideo(...args); };
        const refreshVideoSubmission = async () => {};
        const deleteImage = async () => {};
        const saveVideoTaskId = async () => true;
        const parseErrorMessage = err => ({ title: 'Error', message: err?.message || String(err) });
        const isRecoverableVideoTaskError = () => false;
        const runImageGeneration = async () => ({ ok: true });
        ${generateDecl}
        return {
          generate: () => handleGenerate(config),
          get media() { return media; },
          get active() { return active; },
          notices,
          events,
          statusUpdates,
        };
      }
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});

const { mountApp, mountWatchdog } = await import(`data:text/javascript;base64,${Buffer.from(appBundle.outputFiles[0].text).toString('base64')}`);

test('App handleGenerate rejects incompatible Happy Wan inputs before saving a pending card', async () => {
  const app = mountApp(base({
    videoModel: 'happy-wan', videoOperation: 'edit', prompt: 'Convert scene to clay.',
    videoDuration: -1, videoQuality: '1080p', videoAspectRatio: 'adaptive',
    referenceImages: [], referenceVideos: [], referenceAudios: [],
  }));
  await app.generate();
  assert.deepEqual(app.events, []);
  assert.equal(app.media.length, 0);
  assert.equal(app.notices[0].level, 'warning');
  assert.match(app.notices[0].args[1], /source video/i);
});

test('App handleGenerate runs Happy Wan lifecycle: pending snapshot, prepared references, processing update, usage logging, polling and persistence', async () => {
  const uploadedRef = { id: 'ref-1', data: 'https://storage.test/ref-1.png', mimeType: 'image/png' };
  const uploadedVideo = { id: 'vid-1', url: 'https://storage.test/vid-1.mp4', mimeType: 'video/mp4', duration: 5 };
  const uploadedAudio = { id: 'aud-1', url: 'https://storage.test/aud-1.wav', mimeType: 'audio/wav', duration: 3 };
  const cost = { usd: 1, source: 'published_estimate' };
  let pendingSettings, usageCall;
  const app = mountApp(base({
    videoModel: 'happy-wan', videoOperation: 'generate', prompt: 'A potter shapes clay.',
    videoDuration: 5, videoQuality: '720p', videoAspectRatio: 'adaptive', audioEnabled: false,
    happyWanOptions: { enableSafetyChecker: false },
    referenceImages: [{ id: 'ref-1', data: 'data:image/png;base64,AAA', mimeType: 'image/png' }],
    referenceVideos: [{ id: 'vid-1', url: 'blob:vid-1', mimeType: 'video/mp4', duration: 5 }],
    referenceAudios: [{ id: 'aud-1', url: 'blob:aud-1', mimeType: 'audio/wav', duration: 3 }],
  }), {
    createPendingVideo: async (_id, _task, _prompt, settings) => { pendingSettings = settings; return true; },
    createVideoTask: async (_cfg, context) => {
      assert.equal(typeof context.savePreparedReferences, 'function');
      await context.savePreparedReferences({ referenceImages: [uploadedRef], referenceVideos: [uploadedVideo], referenceAudios: [uploadedAudio] });
      return {
        taskId: 'hw-task-1', provider: 'fal',
        endpoint: 'alibaba/happy-wan/reference-to-video', queueEndpoint: 'alibaba/happy-wan',
        mode: 'reference_to_video', cost,
        referenceImages: [uploadedRef], referenceVideos: [uploadedVideo], referenceAudios: [uploadedAudio],
      };
    },
    logVideoUsage: (prompt, count, cfg, mode) => { usageCall = { prompt, count, model: cfg.videoModel, mode }; },
    pollVideoTask: async (id, _p, model, endpoint, queue, provider, owner) => {
      assert.deepEqual([id, model, endpoint, queue, provider, owner], ['hw-task-1', 'happy-wan', 'alibaba/happy-wan/reference-to-video', 'alibaba/happy-wan', 'fal', 'user-1']);
      return { urls: ['https://example.test/happy-wan.mp4'], duration: 5, actualCostUsd: 1 };
    },
    persistCompletedVideo: async item => {
      assert.equal(item.videoModel, 'happy-wan');
      assert.deepEqual(item.happyWanOptions, { enableSafetyChecker: false, tier: 'standard' });
      return { publicUrl: 'https://example.test/durable-happy-wan.mp4' };
    },
  });
  await app.generate();
  assert.deepEqual(app.events, ['pending', 'create-task', 'prepared-refs', 'processing', 'usage', 'poll', 'persist', 'completed']);
  assert.deepEqual(pendingSettings.happyWanOptions, { enableSafetyChecker: false, tier: 'standard' });
  assert.equal(pendingSettings.audioEnabled, false);
  assert.equal(pendingSettings.videoPromptExpansionMode, undefined);
  assert.deepEqual(usageCall, { prompt: 'A potter shapes clay.', count: 1, model: 'happy-wan', mode: 'reference_to_video' });
  assert.equal(app.media[0].status, 'completed');
  assert.equal(app.media[0].url, 'https://example.test/durable-happy-wan.mp4');
  assert.equal(app.active, 0);
});

test('App handleGenerate persists Happy Wan Prime tier in pending snapshot, processing update and completed video', async () => {
  let pendingSettings, persistedOptions;
  const app = mountApp(base({
    videoModel: 'happy-wan', videoOperation: 'generate', prompt: 'A potter shapes clay.',
    videoDuration: 5, videoQuality: '1080p', videoAspectRatio: '16:9', audioEnabled: true,
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
  }), {
    createPendingVideo: async (_id, _task, _prompt, settings) => { pendingSettings = settings; return true; },
    createVideoTask: async () => ({
      taskId: 'hw-prime-1', provider: 'fal',
      endpoint: 'alibaba/happy-wan/prime/text-to-video', queueEndpoint: 'alibaba/happy-wan',
      mode: 'text_to_video', cost: { usd: 1.4, source: 'published_estimate' },
      referenceImages: [], referenceVideos: [], referenceAudios: [],
    }),
    pollVideoTask: async () => ({ urls: ['https://example.test/happy-wan-prime.mp4'], duration: 5, actualCostUsd: 1.4 }),
    persistCompletedVideo: async item => {
      persistedOptions = item.happyWanOptions;
      return { publicUrl: 'https://example.test/durable-happy-wan-prime.mp4' };
    },
  });
  await app.generate();
  assert.deepEqual(pendingSettings.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
  assert.deepEqual(app.statusUpdates[0].updates.metadata.happyWanOptions, { enableSafetyChecker: false, tier: 'prime' });
  assert.deepEqual(persistedOptions, { enableSafetyChecker: false, tier: 'prime' });
  assert.equal(app.media[0].falEndpoint, 'alibaba/happy-wan/prime/text-to-video');
});

test('stuck-pending watchdog protects in-flight Happy Wan submissions via videoStage or fresh heartbeat and fails expired orphans', async () => {
  const now = Date.now();
  const staleAt = now - 240_000;
  const uploading = { id: 'hw-uploading', mediaType: 'video', videoModel: 'happy-wan', status: 'pending', createdAt: staleAt, videoStage: 'sending' };
  const leased = { id: 'hw-leased', mediaType: 'video', videoModel: 'happy-wan', status: 'pending', createdAt: staleAt, submissionHeartbeatAt: now - 30_000 };
  const expiredOrphan = { id: 'hw-orphan', mediaType: 'video', videoModel: 'happy-wan', status: 'pending', createdAt: staleAt, submissionHeartbeatAt: now - 240_000 };
  const otherOrphan = { id: 'omni-orphan', mediaType: 'video', videoModel: 'gemini-omni-1.2-flash', status: 'pending', createdAt: staleAt };
  const watchdog = mountWatchdog([uploading, leased, expiredOrphan, otherOrphan]);
  watchdog.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(watchdog.staleCalls.map(c => c.id), ['hw-orphan', 'omni-orphan']);
  assert.equal(watchdog.media[0].status, 'pending');
  assert.equal(watchdog.media[1].status, 'pending');
  assert.equal(watchdog.media[2].status, 'failed');
  assert.equal(watchdog.media[3].status, 'failed');
});

test('fal Seedance 2.5 Controls hide Audio, Bitrate, Codec, Return last frame, Reference task and Seed while keeping Draft preview, Output format and US token price', () => {
  const view = mountControls({
    videoModel: 'seedance-2.5',
    videoProvider: 'fal',
    videoOperation: 'generate',
    videoQuality: '720p',
    videoDuration: 5,
    referenceImages: [image('ref')],
    falSeedanceOptions: { draft: false, outputFormat: 'mp4' },
  }, { 'seedance-2.5': 'fal', 'happy-wan': 'fal' });
  assert.ok(view.dropdown('Draft preview'));
  assert.ok(view.dropdown('Output format'));
  for (const hiddenLabel of ['Audio', 'Bitrate', 'Codec', 'Return last frame', 'Reference task']) {
    assert.equal(view.all(n => n.type === 'Dropdown' && n.props?.label === hiddenLabel).length, 0, `${hiddenLabel} removed`);
  }
  assert.equal(view.all(n => n.props?.['aria-label'] === 'Seed').length, 0);
  assert.match(textOf(view.generate()), /\$\d+\.\d{2}/);
  view.dropdown('Duration').props.onSelect('-1');
  view.render();
  assert.match(textOf(view.generate()), /\$\d+\.\d{2}–\$\d+\.\d{2}/);
});
