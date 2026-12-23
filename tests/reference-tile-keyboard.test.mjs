import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Render the real composer with reference tiles. An open actions menu is seeded through its state,
// as template-menu-a11y.test.mjs seeds the Templates menu.
const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
const seed = { name: 'seed', setup(b) {
  b.onLoad({ filter: /components[\\/]Controls\.tsx$/ }, args => {
    const src = fs.readFileSync(args.path, 'utf8');
    const popover = /(const \[activeRefPopover, setActiveRefPopover\] = useState<[^\r\n]*?>\()null\)/;
    assert.match(src, popover, 'reference actions state not found');
    return { contents: src.replace(popover, '$1globalThis.__REF_POPOVER ?? null)'), loader: 'tsx' };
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
const tiles = [[imageConfig, 'Reference 1 — click for actions', 'image', 'r1'], [videoConfig, 'Reference video — click for actions', 'video', 'v1'], [videoConfig, 'voice.mp3 — click for actions', 'audio', 'a1']];

// Render once, recording the props of every element, every state update and every layout effect (effects do not run).
function render(config, popover = null) {
  globalThis.__REF_POPOVER = popover;
  const runtimes = ['react/jsx-runtime', 'react/jsx-dev-runtime'].map(name => req(name));
  const real = runtimes.map(rt => ({ jsx: rt.jsx, jsxs: rt.jsxs, jsxDEV: rt.jsxDEV }));
  const realUseState = React.useState, realUseLayoutEffect = React.useLayoutEffect;
  const elements = [], updates = [], layoutEffects = [];
  runtimes.forEach(rt => ['jsx', 'jsxs', 'jsxDEV'].forEach(k => { const orig = rt[k]; if (orig) rt[k] = (type, props, ...rest) => { if (typeof type === 'string') elements.push({ type, props }); return orig(type, props, ...rest); }; }));
  React.useState = init => { const [value] = realUseState(init); return [value, update => updates.push(update)]; };
  React.useLayoutEffect = effect => { layoutEffects.push(effect); };
  let html;
  try {
    html = renderToStaticMarkup(React.createElement(Controls, { config, onChange: noop, onGenerate: noop, activeRequests: 0,
      templates: [], onSaveTemplate: noop, onUpdateTemplate: noop, onDeleteTemplate: noop, onSelectTemplate: noop }));
  } finally {
    React.useState = realUseState; React.useLayoutEffect = realUseLayoutEffect;
    runtimes.forEach((rt, i) => Object.assign(rt, real[i]));
    delete globalThis.__REF_POPOVER;
  }
  return { html, updates, layoutEffects, menu: elements.find(e => e.props.role === 'menu')?.props, tile: title => elements.find(e => (e.props.title || '').startsWith(title))?.props };
}
const tag = (html, title) => html.match(new RegExp(`<div[^>]*title="${title}[^"]*"[^>]*>`))?.[0];
const keydown = (key, extra = {}) => ({ key, repeat: false, metaKey: false, ctrlKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra });

test('reference image, video and audio tiles are focusable buttons that announce their actions menu', () => {
  for (const [config, title] of [...tiles, [imageConfig, 'Reference 2 — click for actions']]) {
    const tile = tag(render(config).html, title);
    assert.ok(tile, `${title}: tile not rendered`);
    for (const attr of [/role="button"/, /tabindex="0"/, /aria-haspopup="menu"/, /aria-expanded="false"/]) assert.match(tile, attr);
  }
});

test('Enter and Space on a focused tile open its actions; a held key and other keys do not', () => {
  for (const [config, title, kind, id] of tiles) {
    const { updates, tile } = render(config);
    const props = tile(title);
    assert.equal(typeof props?.onKeyDown, 'function', `${kind} tile has no key handler`);
    let clicks = 0;
    const currentTarget = { click: () => { clicks++; props.onClick({ currentTarget }); } };
    const press = (key, extra) => { clicks = 0; updates.length = 0; const event = keydown(key, { currentTarget, ...extra }); props.onKeyDown(event); return event.defaultPrevented; };
    for (const key of ['Enter', ' ']) {
      assert.equal(press(key), true, `${kind} tile did not consume ${JSON.stringify(key)}`);
      assert.equal(clicks, 1);
      assert.deepEqual(updates, [{ kind, id }]);
      assert.equal(press(key, { repeat: true }), true, 'a held key scrolls the page');
      assert.equal(clicks, 0, 'a held key opened the actions again');
    }
    for (const key of ['a', 'Escape', 'ArrowDown']) {
      assert.equal(press(key), false);
      assert.equal(clicks, 0);
    }
  }
});

test('a focused tile leaves combinations with Ctrl, Cmd or Alt alone, so the composer can generate on Ctrl/Cmd+Enter', () => {
  // The composer's own handler skips events that are already prevented.
  for (const [config, title, kind] of tiles) for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) for (const key of ['Enter', ' ']) {
    const { updates, tile } = render(config);
    const event = keydown(key, { [modifier]: true, currentTarget: { click: () => assert.fail(`${kind} tile opened its actions`) } });
    tile(title).onKeyDown(event);
    assert.equal(event.defaultPrevented, false, `${kind} tile took ${modifier} + ${JSON.stringify(key)}`);
    assert.deepEqual(updates, []);
  }
});

test('an open menu focuses its first available action and gives focus back to its tile when it closes', () => {
  for (const [config, title, kind, id] of tiles) {
    const { html, menu, tile, layoutEffects } = render(config, { kind, id });
    assert.match(tag(html, title), /aria-expanded="true"/, `${kind} tile`);
    assert.match(tag(html, 'Reference 2 — click for actions'), /aria-expanded="false"/);
    assert.ok(menu, `${kind} actions menu not rendered`);
    const focusEffects = layoutEffects.filter(effect => effect.toString().includes('button:not(:disabled)'));
    assert.equal(focusEffects.length, 1, 'no layout effect focuses the first action');
    const focused = [];
    menu.ref.current = { querySelector: selector => ({ focus: () => focused.push(selector) }) };
    tile(title).onClick({ currentTarget: { focus: () => focused.push('tile') } });
    const close = focusEffects[0]();
    assert.deepEqual(focused, ['button:not(:disabled)'], `${kind} actions`);
    close();
    assert.deepEqual(focused, ['button:not(:disabled)', 'tile'], `${kind} actions did not return focus`);
  }
});

test('Escape and Tab close the menu', () => {
  for (const key of ['Escape', 'Tab']) {
    const { menu, updates } = render(imageConfig, { kind: 'image', id: 'r1' });
    const event = keydown(key);
    menu.onKeyDown(event);
    assert.equal(event.defaultPrevented, true, `${key} moves focus on its own`);
    assert.deepEqual(updates, [null], `${key} did not close the menu`);
  }
});
