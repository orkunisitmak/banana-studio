import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Render the real composer with reference tiles. An open actions menu is seeded through its state,
// as gallery-reference-preview-a11y.test.mjs seeds the Gallery reference preview.
const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
const seed = { name: 'seed', setup(b) {
  b.onLoad({ filter: /components[\\/]Controls\.tsx$/ }, args => {
    const src = fs.readFileSync(args.path, 'utf8');
    const popover = /(const \[activeRefPopover, setActiveRefPopover\] = useState<[^\r\n]*?>\()null\)/;
    const ready = 'const [ready, setReady] = useState(false);';
    assert.match(src, popover, 'reference actions state not found');
    assert.ok(src.includes(ready), 'actions menu ready state not found');
    return { contents: src.replace(popover, '$1globalThis.__REF_POPOVER ?? null)').replace(ready, 'const [ready, setReady] = useState(globalThis.__REF_POPOVER_READY ?? false);'), loader: 'tsx' };
  });
} };
const out = await build({
  entryPoints: ['./src/components/Controls.tsx'], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [root + '/node_modules'], logLevel: 'silent', plugins: [seed],
  external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
});
globalThis.window = globalThis; globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.sessionStorage = globalThis.localStorage;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '00000000-0000-0000-0000-000000000000', sessionId: '00000000-0000-0000-0000-000000000000' };
globalThis.document = { body: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const { renderToStaticMarkup } = req('react-dom/server');
const React = req('react');
req('react-dom').createPortal = node => node;
const mod = { exports: {} };
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
const { Controls } = mod.exports;

const noop = () => {};
const image = id => ({ id, data: `data:image/png;base64,${id}`, mimeType: 'image/png' });
const imageConfig = { prompt: '', count: 1, aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-3-pro-image-preview', referenceImages: [image('r1'), image('r2')], referenceVideos: [], referenceAudios: [],
  mode: 'image', videoModel: 'seedance-2.5', videoOperation: 'generate', videoAspectRatio: '16:9', videoQuality: '720p', videoDuration: 5, audioEnabled: true, videoPromptExpansionMode: 'balanced' };
const videoConfig = { ...imageConfig, mode: 'video', referenceVideos: [{ id: 'v1', url: 'https://example.com/v1.mp4', mimeType: 'video/mp4' }],
  referenceAudios: [{ id: 'a1', url: 'https://example.com/a1.mp3', mimeType: 'audio/mpeg', name: 'voice.mp3' }] };
const rect = { left: 10, top: 300, right: 58, bottom: 348, width: 48, height: 48 };
const tiles = [[imageConfig, 'Reference 1 — click for actions', 'image', 'r1'], [videoConfig, 'Reference video — click for actions', 'video', 'v1'], [videoConfig, 'voice.mp3 — click for actions', 'audio', 'a1']];

// Render once, recording the props of every element, every state update and every effect (effects do not run).
function render(config, popover = null) {
  globalThis.__REF_POPOVER = popover;
  globalThis.__REF_POPOVER_READY = !!popover;
  const runtimes = ['react/jsx-runtime', 'react/jsx-dev-runtime'].map(name => req(name));
  const real = runtimes.map(rt => ({ jsx: rt.jsx, jsxs: rt.jsxs, jsxDEV: rt.jsxDEV }));
  const realUseState = React.useState, realUseEffect = React.useEffect, realUseLayoutEffect = React.useLayoutEffect;
  const elements = [], menus = [], updates = [], effects = [], layoutEffects = [];
  runtimes.forEach(rt => ['jsx', 'jsxs', 'jsxDEV'].forEach(k => { const orig = rt[k]; if (orig) rt[k] = (type, props, ...rest) => { if (typeof type === 'string') elements.push({ type, props }); else if (type?.name === 'RefActionPopover') menus.push({ key: rest[0], props }); return orig(type, props, ...rest); }; }));
  React.useState = init => { const [value] = realUseState(init); return [value, update => updates.push(update)]; };
  React.useEffect = effect => { effects.push(effect); };
  React.useLayoutEffect = effect => { layoutEffects.push(effect); };
  let html;
  try {
    html = renderToStaticMarkup(React.createElement(Controls, { config, onChange: noop, onGenerate: noop, activeRequests: 0,
      templates: [], onSaveTemplate: noop, onUpdateTemplate: noop, onDeleteTemplate: noop, onSelectTemplate: noop }));
  } finally {
    React.useState = realUseState; React.useEffect = realUseEffect; React.useLayoutEffect = realUseLayoutEffect;
    runtimes.forEach((rt, i) => Object.assign(rt, real[i]));
  }
  return { html, elements, menus, updates, effects, layoutEffects, tile: title => elements.find(e => (e.props.title || '').startsWith(title)) };
}
const tag = (html, title) => html.match(new RegExp(`<div[^>]*title="${title}[^"]*"[^>]*>`))?.[0];
const keydown = (el, key, extra = {}) => ({ key, type: 'keydown', target: el, currentTarget: el, repeat: false, shiftKey: false, preventDefault() { this.defaultPrevented = true; }, ...extra });

test('reference image, video and audio tiles are named focusable buttons that announce a menu', () => {
  const images = render(imageConfig).html;
  for (const n of [1, 2]) {
    const tile = tag(images, `Reference ${n} — click for actions`);
    assert.ok(tile, `reference image tile ${n} not rendered`);
    for (const attr of [/role="button"/, /tabindex="0"/, /aria-haspopup="menu"/, /aria-expanded="false"/]) assert.match(tile, attr);
    assert.match(images, new RegExp(`<img[^>]*alt="Reference ${n}"`));
  }
  const media = render(videoConfig).html;
  for (const name of ['Reference video', 'voice.mp3']) {
    const tile = tag(media, `${name} — click for actions`);
    assert.ok(tile, `${name} tile not rendered`);
    for (const attr of [/role="button"/, /tabindex="0"/, /aria-haspopup="menu"/, /aria-expanded="false"/, new RegExp(`aria-label="${name}"`)]) assert.match(tile, attr);
  }
});

test('Enter and Space on a focused tile open its actions from the keyboard; other keys, inner targets and shortcuts do not', () => {
  for (const [config, title, kind, id] of tiles) {
    const { updates, tile } = render(config);
    const props = tile(title)?.props;
    assert.equal(typeof props?.onKeyDown, 'function', `${kind} tile has no key handler`);
    const el = { getBoundingClientRect: () => rect };
    const press = event => { updates.length = 0; props.onKeyDown(event); return !!event.defaultPrevented; };
    for (const key of ['Enter', ' ']) {
      assert.equal(press(keydown(el, key)), true, `${kind} tile did not consume ${JSON.stringify(key)}`);
      assert.equal(updates.length, 1);
      assert.deepEqual(updates[0](null), { kind, id, rect, fromKeyboard: true });
    }
    assert.equal(press(keydown(el, 'a')), false); assert.deepEqual(updates, []);
    assert.equal(press(keydown(el, 'Enter', { target: {} })), false); assert.deepEqual(updates, []);
    assert.equal(press(keydown(el, ' ', { repeat: true })), true); assert.deepEqual(updates, []);
    // Ctrl/Cmd+Enter generates from anywhere in the composer, so these combinations are left to the composer shortcuts.
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      assert.equal(press(keydown(el, 'Enter', { [modifier]: true })), false, `${kind} tile took ${modifier} + Enter`);
      assert.deepEqual(updates, []);
    }
    assert.equal(press(keydown(el, 'Enter', { shiftKey: true })), true); assert.equal(updates.length, 1);
    // A click still opens the actions, without moving focus into them.
    updates.length = 0;
    props.onClick({ type: 'click', currentTarget: el });
    assert.deepEqual(updates[0](null), { kind, id, rect, fromKeyboard: false });
  }
});

test('actions opened from the keyboard focus their first available button and mark their tile expanded', () => {
  for (const [config, title, kind, id] of tiles) for (const fromKeyboard of [true, false]) {
    const { html, elements, menus, effects } = render(config, { kind, id, rect, fromKeyboard });
    assert.match(tag(html, title), /aria-expanded="true"/, `${kind} tile`);
    // A fresh menu per tile, so moving the open actions to another tile from the keyboard focuses them again.
    assert.deepEqual(menus.map(menu => menu.key), [`${kind}:${id}`], `${kind} actions are not keyed by their tile`);
    assert.match(tag(html, 'Reference 2 — click for actions'), /aria-expanded="false"/);
    const menu = elements.find(e => e.props.role === 'menu');
    assert.ok(menu, `${kind} actions menu not rendered`);
    const focusFirst = effects.filter(effect => effect.toString().includes('focusOnOpen'));
    assert.equal(focusFirst.length, 1, 'no effect focuses the first action');
    const focused = [];
    menu.props.ref.current = { querySelector: selector => ({ focus: () => focused.push(selector) }) };
    focusFirst[0]();
    assert.deepEqual(focused, fromKeyboard ? ['button:not(:disabled)'] : [], `${kind} actions, ${fromKeyboard ? 'keyboard' : 'mouse'} open`);
  }
});

test('closing actions opened from the keyboard gives focus back to their tile, unless focus moved on', () => {
  const { layoutEffects, tile } = render(imageConfig);
  const props = tile('Reference 1 — click for actions').props;
  // A layout effect, so that a dialog opened from the actions (Edit area) later returns focus to the tile too.
  const restore = layoutEffects.filter(effect => effect.toString().includes('refPopoverOpenerRef'));
  assert.equal(restore.length, 1, 'no layout effect returns focus to the tile');
  const focused = [];
  const el = { isConnected: true, getBoundingClientRect: () => rect, focus: () => focused.push('tile') };
  const reopenAndClose = () => { props.onKeyDown(keydown(el, 'Enter')); restore[0](); };
  try {
    // This render has the actions closed, as after Escape or an action: the focused action left the page with them.
    document.activeElement = document.body;
    reopenAndClose();
    assert.deepEqual(focused, ['tile']);
    restore[0]();
    assert.deepEqual(focused, ['tile'], 'focus was given back twice');
    focused.length = 0;
    document.activeElement = { tagName: 'TEXTAREA' };
    reopenAndClose();
    assert.deepEqual(focused, [], 'focus was taken from the element the user moved to');
    document.activeElement = document.body;
    el.isConnected = false;
    reopenAndClose();
    assert.deepEqual(focused, [], 'a removed tile was focused');
    el.isConnected = true;
    props.onClick({ type: 'click', currentTarget: el });
    restore[0]();
    assert.deepEqual(focused, [], 'a mouse open moved focus on close');
  } finally {
    delete document.activeElement;
  }
});
