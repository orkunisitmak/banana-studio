import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Real overlay components on a small in-memory React with effects, refs and a trigger that can be hidden.
const modules = {
  react: `
    let slots = new Map(), state, index, pending = [];
    export const host = {
      reset() { slots = new Map(); },
      begin(key) { if (!slots.has(key)) slots.set(key, []); state = slots.get(key); index = 0; },
      flush() { for (const run of pending.splice(0)) run(); },
      unmount(alive) { for (const [key, store] of slots) if (!alive.has(key)) { for (const slot of store) slot?.cleanup?.(); slots.delete(key); } },
    };
    export function useState(initial) {
      const store = state, i = index++;
      if (!(i in store)) store[i] = typeof initial === 'function' ? initial() : initial;
      return [store[i], next => { store[i] = typeof next === 'function' ? next(store[i]) : next; }];
    }
    export function useRef(current) { return state[index++] ??= { current }; }
    export function useEffect(run, deps) {
      const store = state, i = index++, previous = store[i];
      if (deps && previous && deps.every((v, j) => Object.is(v, previous.deps[j]))) return;
      const next = store[i] = { deps };
      pending.push(() => { previous?.cleanup?.(); next.cleanup = run(); });
    }
    export const useLayoutEffect = useEffect, useId = () => 'overlay-test';
    export default { useId, useState, useRef, useEffect, useLayoutEffect };
  `,
  'react/jsx-runtime': `export const Fragment = Symbol(), jsx = (type, props, key) => ({ type, key, props }), jsxs = jsx;`,
  'react-dom': 'export const createPortal = node => node;',
  'lucide-react': 'module.exports = new Proxy({}, { get: (_, key) => key === "__esModule" ? false : () => null });',
  storageService: 'export const uploadBlobToPublicUrl = (...args) => globalThis.__upload(...args);',
};
const out = await build({
  stdin: { contents: `export { host } from 'react'; export { Dropdown } from './src/components/ControlDropdown'; export { ToastContainer, useToast } from './src/components/Toast';
    export { NanoBanana3Settings } from './src/components/NanoBanana3Settings'; export { DEFAULT_NANO_BANANA_3_OPTIONS } from './src/lib/images/nanoBanana3';`, resolveDir: fileURLToPath(new URL('..', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  plugins: [{ name: 'overlay-host', setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => { const name = path.startsWith('.') ? path.split('/').at(-1) : path; if (Object.hasOwn(modules, name)) return { path: name, namespace: 'host' }; });
    builder.onLoad({ filter: /.*/, namespace: 'host' }, ({ path }) => ({ contents: modules[path] }));
  } }],
});
const { host, Dropdown, ToastContainer, useToast, NanoBanana3Settings, DEFAULT_NANO_BANANA_3_OPTIONS } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const resized = new Set();
globalThis.window = { innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: {}, addEventListener() {}, removeEventListener() {} };
globalThis.Node ??= class {};
globalThis.ResizeObserver = class { constructor(run) { this.run = run; } observe() { resized.add(this.run); } disconnect() { resized.delete(this.run); } };
globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {};

function mount(Component, props) {
  host.reset();
  let nodes, folded = false;
  const element = { getBoundingClientRect: () => folded ? { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } : { left: 20, top: 700, right: 140, bottom: 744, width: 120, height: 44 }, focus() {}, contains: () => false };
  const visit = (node, path, alive) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((child, i) => visit(child, `${path}/${child?.key ?? i}`, alive));
    if (typeof node.type === 'function') { const key = path + node.type.name; alive.add(key); host.begin(key); return visit(node.type(node.props), `${key}>`, alive); }
    const ref = node.props.ref;
    if (typeof ref === 'function') ref(element); else if (ref) ref.current = element;
    nodes.push(node);
    return { ...node, props: { ...node.props, children: visit(node.props.children, `${path}.`, alive) } };
  };
  const once = () => { nodes = []; const alive = new Set(); visit({ type: Component, props: typeof props === 'function' ? props() : props }, '', alive); host.unmount(alive); host.flush(); };
  const render = () => { once(); once(); };
  render();
  return { render, find: predicate => nodes.find(predicate), fold() { folded = true; for (const run of [...resized]) run(); render(); } };
}
const named = name => node => node.props['aria-label'] === name;

test('folding the prompt box closes its open menus, and a hidden control opens none', () => {
  const menu = mount(Dropdown, { label: 'Quality', value: '720p', options: [{ label: '720p', value: '720p' }], onSelect() {} });
  const trigger = () => menu.find(node => node.props['aria-haspopup'] === 'menu').props;
  trigger().onClick({ stopPropagation() {} }); menu.render();
  assert.ok(menu.find(node => node.props.role === 'menu'));
  menu.fold();
  assert.equal(menu.find(node => node.props.role === 'menu'), undefined);
  trigger().onClick({ stopPropagation() {} }); menu.render();
  assert.equal(menu.find(node => node.props.role === 'menu'), undefined);

  const params = mount(NanoBanana3Settings, { options: DEFAULT_NANO_BANANA_3_OPTIONS, referenceCount: 0, onChange() {} });
  params.find(named('Nano Banana 3 parameters')).props.onClick(); params.render();
  assert.ok(params.find(named('Nano Banana 3 Parameters')));
  params.fold();
  assert.equal(params.find(named('Nano Banana 3 Parameters')), undefined);
});

test('errors and warnings show on the page once, for their own time, and stay in the notification list', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let toast;
  const App = () => { toast = useToast(); return { type: ToastContainer, props: { toasts: toast.toasts, onDismiss: toast.dismissToast, onExpire: toast.expireToast } }; };
  const view = mount(App, {});
  const onPage = title => !!view.find(node => node.type === 'h4' && node.props.children === title);
  toast.success('Saved'); view.render(); toast.error('Delete Failed'); view.render(); toast.error('Stays', undefined, 0); view.render();
  assert.deepEqual([onPage('Saved'), onPage('Delete Failed'), onPage('Stays')], [false, true, true]);
  // The app renders again and again while a job reports progress.
  for (let i = 0; i < 7; i++) { t.mock.timers.tick(1000); view.render(); }
  assert.deepEqual([onPage('Delete Failed'), onPage('Stays')], [false, true]);
  assert.deepEqual(toast.toasts.map(item => item.title), ['Saved', 'Delete Failed', 'Stays']);
  view.find(named('Dismiss notification: Stays')).props.onClick(); t.mock.timers.tick(200); view.render();
  assert.deepEqual(toast.toasts.map(item => item.title), ['Saved', 'Delete Failed']);
});

test('a Nano Banana 3 upload keeps its file type, can be picked again, and is dropped with its draft', async () => {
  const uploads = [], changes = [];
  globalThis.__upload = (_file, type, _prefix, extension) => new Promise(resolve => uploads.push({ type, extension, resolve }));
  let draft = {};
  const view = mount(NanoBanana3Settings, () => ({ options: { ...DEFAULT_NANO_BANANA_3_OPTIONS, mode: 'video-to-image' }, draft, referenceCount: 0, onChange: patch => changes.push(patch) }));
  const pick = file => { const target = { files: [file], value: file.name }; view.find(node => node.type === 'input' && node.props.type === 'file').props.onChange({ target }); view.render(); return target; };
  const settle = async () => { await new Promise(resolve => setImmediate(resolve)); view.render(); };
  assert.equal(pick({ name: 'clip.mov', type: '', size: 10 }).value, '');
  assert.deepEqual([uploads[0].type, uploads[0].extension], ['video/quicktime', 'mov']);
  uploads[0].resolve('https://media.example/clip.mov'); await settle();
  assert.deepEqual(changes, [{ videoUrl: 'https://media.example/clip.mov' }]);

  pick({ name: 'old.webm', type: 'video/webm', size: 10 });
  assert.equal(uploads[1].extension, 'webm');
  draft = {}; view.render();
  assert.equal(view.find(named('Upload video for Video to Image')).props.disabled, false);
  uploads[1].resolve('https://media.example/old.webm'); await settle();
  assert.equal(changes.length, 1);
});

test('the second-image option can always be turned off again', () => {
  const view = mount(NanoBanana3Settings, { options: { ...DEFAULT_NANO_BANANA_3_OPTIONS, mode: 'segment', useMarkedSecondImage: true }, referenceCount: 1, onChange() {} });
  view.find(named('Nano Banana 3 parameters')).props.onClick(); view.render();
  assert.equal(view.find(node => node.type === 'input' && node.props.type === 'checkbox' && node.props.checked).props.disabled, false);
});
