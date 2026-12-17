import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Render the real composer, as gallery-icon-button-names.test.mjs does.
const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');
async function load(entry) {
  const out = await build({
    entryPoints: ['.' + entry], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [root + '/node_modules'], logLevel: 'silent',
    external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
  return mod.exports;
}
globalThis.window = globalThis; globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.sessionStorage = globalThis.localStorage;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '00000000-0000-0000-0000-000000000000', sessionId: '00000000-0000-0000-0000-000000000000' };
globalThis.document = { body: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const { renderToStaticMarkup } = req('react-dom/server');
const React = req('react');
req('react-dom').createPortal = node => node;
const { Controls } = await load('/src/components/Controls.tsx');

const noop = () => {};
const config = { prompt: '', count: 1, aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-3-pro-image-preview', referenceImages: [], referenceVideos: [], referenceAudios: [],
  mode: 'image', videoModel: 'minimax-h3', videoOperation: 'generate', videoAspectRatio: '16:9', videoQuality: '720p', videoDuration: 5, audioEnabled: true, videoPromptExpansionMode: 'balanced' };
const handle = (html, label) => html.match(new RegExp(`<button\\b[^>]*aria-label="${label}"[^>]*>`))?.[0];

// aria-valuenow, aria-valuemin and aria-valuemax are not supported on a button, so browsers
// drop them. A focusable separator (the window splitter pattern) carries the height instead.
test('the composer prompt resize handle is a separator with the prompt height as its value', () => {
  const html = renderToStaticMarkup(React.createElement(Controls, { config, onChange: noop, onGenerate: noop, activeRequests: 0,
    templates: [], onSaveTemplate: noop, onUpdateTemplate: noop, onDeleteTemplate: noop, onSelectTemplate: noop }));
  const tag = handle(html, 'Resize prompt field');
  assert.ok(tag, 'composer resize handle not found');
  assert.match(tag, /role="separator"/, tag);
  assert.match(tag, /aria-valuemin="96"/, tag);
  assert.match(tag, /aria-valuemax="600"/, tag);
  assert.match(tag, /aria-valuenow="\d+"/, tag);
});

// The editor shows its prompt only after an area is selected, so its handle is checked at the source level (CRLF tolerant).
test('the Gallery image editor prompt resize handle is a separator with the prompt height as its value', () => {
  const src = fs.readFileSync(new URL('../src/components/GalleryImageEditor.tsx', import.meta.url), 'utf8');
  const tag = src.match(/<button\b[^\r\n]*aria-label="Resize edit prompt field"[^\r\n]*/)?.[0];
  assert.ok(tag, 'editor resize handle not found');
  assert.match(tag, /role="separator"/, tag);
  assert.match(tag, /aria-valuemin=\{96\}/, tag);
  assert.match(tag, /aria-valuemax=\{600\}/, tag);
  assert.match(tag, /aria-valuenow=\{Math\.round\(promptHeight\)\}/, tag);
});
