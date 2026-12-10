import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');

globalThis.window = globalThis;
globalThis.location = { hostname: 'localhost', origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.document = { body: {}, documentElement: { style: { setProperty() {}, removeProperty() {} } }, addEventListener() {}, removeEventListener() {}, querySelector: () => null };

const workspaceDialogBundle = await build({
  stdin: {
    contents: `
      export { __reset, __begin } from 'react';
      export { WorkspaceSettingsDialog } from './src/components/WorkspaceBar.tsx';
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
    name: 'workspace-dialog-harness',
    setup(builder) {
      builder.onResolve({ filter: /^(react|react\/jsx-runtime|lucide-react)$/ }, args => ({ path: args.path, namespace: 'harness' }));
      builder.onResolve({ filter: /\/(TextModelSettings|ProviderRoutingSettings|SpendingLimitSettings)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'harness' }));
      builder.onLoad({ filter: /.*/, namespace: 'harness' }, args => {
        if (args.path === 'react') {
          return {
            contents: `
              let states = [], idx = 0;
              export const __reset = () => { states = []; idx = 0; };
              export const __begin = () => { idx = 0; };
              export const Fragment = Symbol.for('react.fragment');
              export const createElement = (type, props, ...children) => ({ type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } });
              export const useRef = v => { const i = idx++; if (!(i in states)) states[i] = { current: v }; return states[i]; };
              export const useEffect = () => {};
              export default { Fragment, createElement, useRef, useEffect };
            `,
          };
        }
        if (args.path === 'react/jsx-runtime') {
          return {
            contents: `
              import { Fragment } from 'react';
              export { Fragment };
              export const jsx = (type, props) => ({ type, props: props || {} });
              export const jsxs = jsx;
            `,
          };
        }
        if (args.path === 'lucide-react') {
          return { contents: `export const X = () => ({ type: 'svg', props: {} });` };
        }
        return {
          contents: `
            export const TextModelSettings = () => ({ type: 'div', props: { 'data-settings': 'text' } });
            export const ProviderRoutingSettings = () => ({ type: 'div', props: { 'data-settings': 'routing' } });
            export const SpendingLimitSettings = () => ({ type: 'div', props: { 'data-settings': 'spending' } });
            export const useSpendingStatus = () => null;
          `,
        };
      });
    },
  }],
});

const workspaceMod = await import(
  `data:text/javascript;base64,${Buffer.from(workspaceDialogBundle.outputFiles[0].text).toString('base64')}`
);

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(item => walk(item, visit)); return; }
  visit(node);
  if (node.props?.children !== undefined) walk(node.props.children, visit);
}

test('WorkspaceSettingsDialog renders accessible dialog host without a stacked header', () => {
  workspaceMod.__reset();
  workspaceMod.__begin();
  let closed = false;
  const tree = workspaceMod.WorkspaceSettingsDialog({ open: true, onClose: () => { closed = true; } });
  const elements = [];
  walk(tree, node => {
    if (typeof node.type === 'function') {
      elements.push(node);
      walk(node.type(node.props), inner => elements.push(inner));
      return;
    }
    elements.push(node);
  });
  assert.equal(elements.some(n => n.type === 'header'), false);
  const dialog = elements.find(n => n.type === 'dialog');
  assert.ok(dialog);
  assert.equal(dialog.props['aria-labelledby'], 'local-ai-settings');
  const heading = elements.find(n => n.type === 'h2' && n.props.id === 'local-ai-settings');
  assert.ok(heading);
  const closeButton = elements.find(n => n.type === 'button' && n.props['aria-label'] === 'Close AI settings');
  assert.ok(closeButton);
  closeButton.props.onClick();
  assert.equal(closed, true);
});

test('App.tsx wires WorkspaceSettingsDialog and passes unified top bar props to Gallery', () => {
  const appSource = readFileSync(`${root}/src/App.tsx`, 'utf8');
  assert.equal(appSource.includes('<WorkspaceBar'), false);
  assert.ok(appSource.includes('<WorkspaceSettingsDialog open={isAiSettingsOpen}'));
  assert.ok(appSource.includes('onOpenAiSettings={() => setIsAiSettingsOpen(true)}'));
  assert.ok(appSource.includes('spendingStatus={spendingStatus}'));
});

test('Gallery.tsx renders a single responsive top header with unified workspace and user actions', () => {
  const gallerySource = readFileSync(`${root}/src/components/Gallery.tsx`, 'utf8');
  assert.ok(gallerySource.includes('Banana Studio'));
  assert.ok(gallerySource.includes('aria-label="Gallery view controls"'));
  assert.ok(gallerySource.includes('aria-label="Gallery actions"'));
  assert.ok(gallerySource.includes('aria-label="Search gallery"'));
  assert.ok(gallerySource.includes('aria-label="Notifications"'));
  assert.ok(gallerySource.includes('aria-label="Open user menu"'));
  assert.ok(gallerySource.includes('aria-label="Open Help Center"'));
  assert.ok(gallerySource.includes('AI settings'));
  assert.ok(gallerySource.includes('Provider keys'));
  assert.ok(gallerySource.includes('Workspace admin'));
  assert.ok(gallerySource.includes('Help Center'));
  assert.ok(gallerySource.includes("isLocalWorkspace() ? 'Close workspace' : 'Sign out'"));
  assert.ok(gallerySource.includes('SpendingMeter'));
});

test('the desktop workspace keeps its free local models entry points in the unified top bar', () => {
  const appSource = readFileSync(`${root}/src/App.tsx`, 'utf8');
  const gallerySource = readFileSync(`${root}/src/components/Gallery.tsx`, 'utf8');
  assert.ok(appSource.includes('{isLocalWorkspace() && <LocalModelsEntry'), 'AI settings opens the local models window');
  assert.ok(appSource.includes('{isLocalWorkspace() && <LocalModelsDialog'));
  assert.ok(appSource.includes('onOpenLocalModels={() => setIsLocalModelsOpen(true)}'));
  assert.ok(gallerySource.includes('{isLocalWorkspace() && onOpenLocalModels && <LocalDownloadsIndicator'), 'downloads stay visible in the top bar');
});
