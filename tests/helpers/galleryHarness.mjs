import { readFileSync } from 'node:fs';
import { afterEach } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Runs one real component with retained hooks and effects, but without a DOM.
// Nested components stay elements in the tree; mount them separately to test them.
const root = fileURLToPath(new URL('../..', import.meta.url));
const servicesDir = `${root}/src/services`;
const require = createRequire(`${root}/package.json`);
const React = require('react');

/** Every service function calls the entry of the same name here; without one it returns undefined. */
export const services = { getImageById: async () => null, getFolders: async () => [], refreshMediaAccessUrl: async url => url };
globalThis.__galleryServices = services;

const page = () => Object.assign(new EventTarget(), { closest: () => null, matches: () => false });
globalThis.window = Object.assign(page(), { innerWidth: 1440, innerHeight: 900, location: { origin: 'http://localhost' }, __BANANA_STUDIO_CONFIG__: { mode: 'cloud' } });
globalThis.document = Object.assign(page(), { body: {}, activeElement: null, visibilityState: 'visible', querySelector: () => null });
globalThis.HTMLElement ??= class HTMLElement {};
globalThis.HTMLMediaElement ??= class HTMLMediaElement { static HAVE_CURRENT_DATA = 2; };
globalThis.requestAnimationFrame ??= () => 0;
globalThis.cancelAnimationFrame ??= () => {};
window.requestAnimationFrame = requestAnimationFrame;
window.cancelAnimationFrame = cancelAnimationFrame;
window.setTimeout = setTimeout;
window.clearTimeout = clearTimeout;

export async function load(contents) {
  const bundle = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    external: ['react', 'react-dom', 'react/jsx-runtime'], loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    plugins: [{ name: 'services', setup(builder) {
      builder.onResolve({ filter: /(^|\/)\w+Service$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'service' }));
      builder.onLoad({ filter: /.*/, namespace: 'service' }, args => ({ loader: 'js', contents:
        [...new Set([...readFileSync(`${servicesDir}/${args.path}.ts`, 'utf8').matchAll(/^export (?:async )?(?:const|let|function|class) (\w+)/gm)].map(match => match[1]))]
          .map(name => `export function ${name}(...args) { return globalThis.__galleryServices.${name}?.(...args); }`).join('\n') }));
    } }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
const mounted = [];
afterEach(() => mounted.splice(0).forEach(app => app.unmount()));
const flush = () => new Promise(resolve => setImmediate(resolve));

/** `host(node)` returns the fake DOM element for a node that has a ref, if the test needs one. */
export function mount(Component, props = {}, host = () => null) {
  const slots = [];
  let cursor = 0, effects = [], dirty = false;
  const slot = make => slots[cursor++] ??= make();
  const memo = (make, deps) => {
    const entry = slot(() => ({}));
    if (!('value' in entry) || !same(entry.deps, deps)) Object.assign(entry, { value: make(), deps });
    return entry.value;
  };
  const effect = (run, deps) => {
    const entry = slot(() => ({}));
    if (!entry.ran || !same(entry.deps, deps)) effects.push(() => { entry.cleanup?.(); Object.assign(entry, { ran: true, deps, cleanup: run() }); });
  };
  const hooks = {
    useState: initial => {
      const entry = slot(() => {
        const state = { value: typeof initial === 'function' ? initial() : initial, set: next => {
          const value = typeof next === 'function' ? next(state.value) : next;
          if (!Object.is(value, state.value)) { state.value = value; dirty = true; }
        } };
        return state;
      });
      return [entry.value, entry.set];
    },
    useRef: value => slot(() => ({ current: value })),
    useMemo: memo, useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect: effect, useLayoutEffect: effect,
    useId: () => slot(() => `id-${slots.length}`),
  };
  const walk = (node, visit) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(child => walk(child, visit)); return; }
    visit(node);
    walk(node.props?.children, visit);
  };
  const text = node => node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node === 'object' ? text(node.props?.children) : String(node);
  const app = {
    props: { ...props }, tree: null,
    render(next) {
      Object.assign(app.props, next);
      let passes = 0;
      do {
        if (++passes > 25) throw new Error('The component keeps updating itself.');
        dirty = false; cursor = 0; effects = [];
        const real = Object.fromEntries(Object.keys(hooks).map(name => [name, React[name]]));
        Object.assign(React, hooks);
        try { app.tree = Component(app.props); } finally { Object.assign(React, real); }
        walk(app.tree, node => {
          const ref = node.props?.ref;
          if (ref && typeof ref === 'object') ref.current ??= host(node);
        });
        effects.forEach(run => run());
      } while (dirty);
      return app;
    },
    /** Run an action, let settled promises continue and render the result. The action itself may still be waiting. */
    async act(action) { action?.(); app.render(); await flush(); app.render(); },
    findAll(predicate) { const found = []; walk(app.tree, node => { if (predicate(node)) found.push(node); }); return found; },
    find: predicate => app.findAll(predicate)[0],
    component: name => app.find(node => node.type?.name === name || String(node.type?._payload?._result).includes(`./${name}`) || node.type?._payload?._result && String(node.type._payload._result).includes(`${name}_exports`)),
    label: name => app.find(node => node.props?.['aria-label'] === name),
    button: name => app.find(node => node.type === 'button' && (node.props['aria-label'] === name || node.props.title === name || text(node) === name)),
    text: node => text(node ?? app.tree),
    unmount() { slots.forEach(entry => entry?.cleanup?.()); },
  };
  mounted.push(app);
  return app.render();
}

export const press = (key, extra = {}) => {
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...extra });
  window.dispatchEvent(event);
  return event;
};
