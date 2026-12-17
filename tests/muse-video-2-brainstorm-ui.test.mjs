import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: `export { MuseVideo2Brainstorm } from './src/components/MuseVideo2Brainstorm';
      export { configureTextModelPreferences } from './src/lib/prompts/textModels';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'lucide-react'],
  plugins: [{ name: 'isolated-text-requests', setup(builder) {
    builder.onLoad({ filter: /[\\/]services[\\/]geminiService\.ts$/ }, () => ({
      contents: 'export const brainstormMuseVideo2 = (config, options) => fixture.write(config, options);',
    }));
    builder.onLoad({ filter: /[\\/]services[\\/]providerRouting\.ts$/ }, () => ({
      contents: 'export const selectProvider = model => fixture.route(model);',
    }));
  } }],
});
const load = new Function('module', 'require', 'fixture', 'document', bundle.outputFiles[0].text);
const ideas = ['A wide establishing shot.', 'Pan past @Image1.\nShe says “Günaydın.”', 'A close-up at sunset.'];
const config = {
  mode: 'video', videoModel: 'muse-video-2', videoProvider: 'fal', museVideo2Mode: 'reference_to_video',
  videoOperation: 'generate', videoDuration: 8, videoAspectRatio: '9:16', videoQuality: '720p', prompt: '',
  referenceImages: [{ id: 'portrait', data: 'https://example.test/portrait.png' }], referenceVideos: [], referenceAudios: [],
};
const preferences = { model: 'gpt-6.3-astra', thinkingLevel: 'LOW', reasoningEffort: 'medium', featureModels: { brainstorm: 'gemini-4-neon' } };
const text = node => Array.isArray(node) ? node.map(text).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : node?.props ? text(node.props.children) : '';

// Each mount has its own module, settings loader, hook slots and dialog; no global DOM or network.
function mount(t, { route = () => 'fal', generate = () => ideas, settings = async () => preferences } = {}) {
  const slots = [], selected = [], requests = [];
  let cursor, effects, dirty, tree, nodes;
  const hooks = {
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const slot = slots[cursor++] ??= { value: initial };
      return [slot.value, value => { if (!Object.is(slot.value, value)) { slot.value = value; dirty = true; } }];
    },
    useLayoutEffect(run, deps) {
      const index = cursor++, previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: run() }; });
      }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const modules = {
    react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'react-dom': { createPortal: node => node }, 'lucide-react': { Lightbulb: 'i', Loader2: 'i', X: 'i' },
  };
  const module = { exports: {} };
  load(module, name => modules[name], {
    route, write(draft, options) { requests.push({ draft, options }); return generate(); },
  }, { body: {} });
  const { MuseVideo2Brainstorm, configureTextModelPreferences } = module.exports;
  const stop = configureTextModelPreferences(settings);
  t.after(() => { slots.forEach(slot => slot.cleanup?.()); stop(); });
  const props = { config, disabled: false, onSelect: prompt => selected.push(prompt) };
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    nodes.push(node);
    if (node.type === 'dialog') node.props.ref.current = dialog;
    visit(node.props.children);
  };
  const render = changes => {
    Object.assign(props, changes);
    do {
      cursor = 0; effects = []; nodes = []; dirty = false;
      tree = MuseVideo2Brainstorm(props);
      visit(tree);
      effects.forEach(run => run());
    } while (dirty);
    return text(tree);
  };
  const button = label => {
    render();
    const match = nodes.find(node => node.type === 'button' && text(node).trim().startsWith(label));
    assert.ok(match && !match.props.disabled, `Expected enabled button: ${label}`);
    return match.props.onClick;
  };
  return { render, button, dialog, selected, requests, alert: () => { render(); return text(nodes.find(node => node.props.role === 'alert')); } };
}

test('Brainstorm previews the selected model, charges only on request and inserts only the chosen editable idea', async t => {
  const ui = mount(t);
  await ui.button('Brainstorm')();
  const preview = ui.render();
  assert.ok(ui.dialog.open);
  assert.match(preview, /Reference to Video · 8s · 9:16/);
  assert.match(preview, /Gemini 4 Neon.*Text charges.*No video starts automatically/);
  assert.equal(ui.requests.length, 0);
  const submit = ui.button('Get 3 ideas');
  await Promise.all([submit(), submit()]);
  assert.equal(ui.requests.length, 1);
  const [{ draft, options }] = ui.requests;
  assert.equal(draft, config);
  assert.equal(options.model, preferences.featureModels.brainstorm);
  assert.equal(options.thinkingLevel, 'LOW');
  assert.equal(options.reasoningEffort, 'medium');
  assert.deepEqual(ui.selected, []);
  assert.ok(ui.render().includes(ideas[1]));
  ui.button('Use idea 2')();
  ui.render();
  assert.deepEqual(ui.selected, [ideas[1]]);
  assert.equal(ui.dialog.open, false);
});

test('changing the draft invalidates an in-flight result even after reopening the chooser', async t => {
  const started = Promise.withResolvers(), reply = Promise.withResolvers();
  const ui = mount(t, { generate: () => { started.resolve(); return reply.promise; } });
  await ui.button('Brainstorm')();
  const pending = ui.button('Get 3 ideas')();
  await started.promise;
  assert.match(ui.render(), /Writing prompt ideas/);
  ui.render({ config: { ...config, videoDuration: 12 } });
  assert.ok(ui.requests[0].options.signal.aborted);
  assert.equal(ui.dialog.open, false);
  await ui.button('Brainstorm')();
  reply.resolve(ideas);
  await pending;
  assert.match(ui.render(), /12s/);
  assert.doesNotMatch(ui.render(), /Use idea/);
  assert.deepEqual(ui.selected, []);
});

test('a blocked Brainstorm model reports its route error without requesting text', async t => {
  const ui = mount(t, { route: model => { throw new Error(`${model} is turned off.`); } });
  await ui.button('Brainstorm')();
  assert.equal(ui.alert(), 'gemini-4-neon is turned off.');
  assert.doesNotMatch(ui.render(), /Get 3 ideas/);
  assert.equal(ui.requests.length, 0);
});

test('a text request error leaves the draft alone and does not retry without a click', async t => {
  const ui = mount(t, { generate: () => { throw new Error('Text service unavailable'); } });
  await ui.button('Brainstorm')();
  await ui.button('Get 3 ideas')();
  assert.equal(ui.alert(), 'Text service unavailable');
  ui.button('Close')();
  assert.equal(ui.requests.length, 1);
  assert.deepEqual(ui.selected, []);
});

test('cancelling while preferences load prevents submission and ignores a late error', async t => {
  const settings = Promise.withResolvers();
  const ui = mount(t, { settings: () => settings.promise });
  const opening = ui.button('Brainstorm')();
  ui.button('Cancel')();
  settings.reject(new Error('Stale settings error'));
  await opening;
  assert.equal(ui.alert(), '');
  assert.equal(ui.dialog.open, false);
  assert.equal(ui.requests.length, 0);
});
