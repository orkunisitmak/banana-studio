import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Render the real composer with a given prompt height, seeded through its state as template-menu-a11y.test.mjs
// seeds the Templates menu. The Gallery image editor's handle is covered in gallery-image-editor-close-focus.test.mjs.
const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
const seed = { name: 'seed', setup(b) {
  b.onLoad({ filter: /components[\\/]Controls\.tsx$/ }, args => {
    const src = fs.readFileSync(args.path, 'utf8');
    const height = /(const \[promptHeight, setPromptHeight\] = useState<[^\r\n]*?>\()null\)/;
    assert.match(src, height, 'prompt height state not found');
    return { contents: src.replace(height, '$1globalThis.__PROMPT_HEIGHT)'), loader: 'tsx' };
  });
} };
const out = await build({
  entryPoints: ['./src/components/Controls.tsx'], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [root + '/node_modules'], logLevel: 'silent', plugins: [seed],
  external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
});
globalThis.window = globalThis; globalThis.innerHeight = 1000; globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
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
const config = { prompt: '', count: 1, aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-3-pro-image-preview', referenceImages: [], referenceVideos: [], referenceAudios: [],
  mode: 'image', videoModel: 'seedance-2.5', videoOperation: 'generate', videoAspectRatio: '16:9', videoQuality: '720p', videoDuration: 5, audioEnabled: true, videoPromptExpansionMode: 'balanced' };

// Render once at a prompt height (null until the field is resized), returning the props of the handle and the prompt field
// and recording state updates.
function render(height) {
  globalThis.__PROMPT_HEIGHT = height;
  const runtimes = ['react/jsx-runtime', 'react/jsx-dev-runtime'].map(name => req(name));
  const real = runtimes.map(rt => ({ jsx: rt.jsx, jsxs: rt.jsxs, jsxDEV: rt.jsxDEV }));
  const realUseState = React.useState;
  const labelled = {}, updates = [];
  runtimes.forEach(rt => ['jsx', 'jsxs', 'jsxDEV'].forEach(k => { const orig = rt[k]; if (orig) rt[k] = (type, props, ...rest) => { if (props?.['aria-label']) labelled[props['aria-label']] = { type, ...props }; return orig(type, props, ...rest); }; }));
  React.useState = init => { const [value] = realUseState(init); return [value, update => updates.push(update)]; };
  try {
    renderToStaticMarkup(React.createElement(Controls, { config, onChange: noop, onGenerate: noop, activeRequests: 0,
      templates: [], onSaveTemplate: noop, onUpdateTemplate: noop, onDeleteTemplate: noop, onSelectTemplate: noop }));
  } finally {
    React.useState = realUseState;
    runtimes.forEach((rt, i) => Object.assign(rt, real[i]));
    delete globalThis.__PROMPT_HEIGHT;
  }
  return { handle: labelled['Resize prompt field'], field: labelled['Generation prompt'], updates };
}

test('the composer prompt resize handle is a vertical slider whose value is the prompt height', () => {
  for (const [height, value] of [[136, 136], [250.6, 251]]) {
    const { handle, field } = render(height);
    assert.equal(handle?.type, 'button', 'composer resize handle not found');
    assert.equal(handle.role, 'slider');
    assert.equal(handle['aria-orientation'], 'vertical');
    assert.equal(handle['aria-valuenow'], value);
    assert.equal(field.style.height, height);
    assert.equal(handle['aria-valuemax'], field.style.maxHeight);
  }
});

test('until it is resized, the prompt field has no inline height and the slider value stays within its range', () => {
  const { handle, field } = render(null);
  assert.equal(field.style?.height, undefined);
  const now = handle['aria-valuenow'];
  assert.ok(handle['aria-valuemin'] <= now && now <= handle['aria-valuemax'], `${now} is outside the range`);
});

test('the arrow keys change the prompt height within the range the slider announces', () => {
  const press = (key, height) => {
    const { handle, field, updates } = render(height);
    field.ref.current = { offsetHeight: 200 };
    let prevented = false;
    handle.onKeyDown({ key, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, updates.length > 0, `${key} is only taken over when it resizes`);
    return updates.reduce((current, update) => update(current), height);
  };
  assert.equal(press('ArrowUp', 136), 160);
  assert.equal(press('ArrowDown', 136), 112);
  // The first step starts from the height the field has on the page.
  assert.equal(press('ArrowUp', null), 224);
  assert.equal(press('ArrowDown', null), 176);
  const { handle } = render(136);
  assert.equal(press('ArrowUp', 590), handle['aria-valuemax']);
  assert.equal(press('ArrowDown', 60), handle['aria-valuemin']);
  assert.equal(press('Tab', 136), 136);
  // On a short screen the field stops growing earlier.
  globalThis.innerHeight = 800;
  assert.equal(press('ArrowUp', 410), 420);
  globalThis.innerHeight = 1000;
});
