import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

globalThis.window = globalThis; globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '11111111-1111-1111-1111-111111111111', sessionId: '22222222-2222-2222-2222-222222222222' }; globalThis.location = { hostname: 'localhost' }; globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document = { body: {}, documentElement: { style: { setProperty() {}, removeProperty() {} } }, addEventListener() {}, removeEventListener() {} };
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const nodeRoot = fileURLToPath(new URL('..', import.meta.url));
const root = nodeRoot;
const req = createRequire(nodeRoot + '/package.json');
const { build } = req('esbuild');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');

const load = async (choices = {}) => {
  const out = await build({ entryPoints: ['src/components/Controls.tsx'], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', define: { 'import.meta.url': '"file:///x/"', 'import.meta.env': '{"VITE_X":""}' },
    plugins: [{ name: 'p', setup(b) {
      b.onLoad({ filter:/ProviderRoutingSettings\.tsx$/ }, () => ({ contents: `export function useProviderWorkspace(model) { const available={fal:true,evolink:true}; const preferences={'seedance-2.5':'evolink','magi-2':'evolink','happy-wan':'fal',...${JSON.stringify(choices)}}; return {settings:{preferences,loading:false},route:{available,provider:preferences[model] === 'off' ? undefined : preferences[model] || 'fal'}}; }`, loader:'js' }));
      b.onResolve({ filter: /\/(authService|storageService)$/ }, a => ({ path: a.path, namespace: 'stub' }));
      b.onResolve({ filter: /\/ControlDropdown$/ }, () => ({ path: 'dd', namespace: 'dd' }));
      b.onLoad({ filter: /.*/, namespace: 'dd' }, () => ({ contents: 'module.exports={Dropdown:p=>{(globalThis.__dd=globalThis.__dd||{})[p.label]=p;return null}};', loader: 'js' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = new Proxy({}, { get: (_, k) => k === "__esModule" ? false : () => undefined });', loader: 'js' }));
      b.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'rd', namespace: 'rd' }));
      b.onLoad({ filter: /.*/, namespace: 'rd' }, () => ({ contents: "const r=require('/__rd__');module.exports={...r,createPortal:c=>c,flushSync:f=>f()};", loader: 'js' }));
      b.onResolve({ filter: /^__rd__|^\/__rd__$/ }, () => ({ path: req.resolve('react-dom'), external: true }));
      b.onResolve({ filter: /^[^./]/ }, a => (a.path.startsWith('node:') || a.path === 'rd' || a.path === 'dd' || a.path.includes('__rd__')) ? undefined : (() => { try { return { path: req.resolve(a.path), external: true }; } catch { return undefined; } })());
    } }] });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, p => p === '/__rd__' ? { ...req('react-dom') } : req(p));
  return mod.exports.Controls;
};

const base = { prompt: 'a', count: 1, aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-nano-banana-2.1', referenceImages: [], referenceVideos: [], referenceAudios: [], mode: 'video', videoModel: 'seedance-2.5', videoOperation: 'generate', videoAspectRatio: '16:9', videoQuality: '720p', videoDuration: 5, audioEnabled: true, videoPromptExpansionMode: 'balanced' };
const render = (Controls, config) => {
  globalThis.__dd = {};
  let next = null;
  const onChange = v => { next = typeof v === 'function' ? v(config) : v; };
  renderToStaticMarkup(React.createElement(Controls, { config, templates: [], onChange, onGenerate() {}, onSaveTemplate() {}, onUpdateTemplate() {}, onDeleteTemplate() {}, onSelectTemplate() {}, activeRequests: 0 }));
  const dd = globalThis.__dd;
  return { dd, select: (label, value) => { next = null; dd[label].onSelect(value); return next; } };
};
const invalid = (dd) => Object.entries(dd).filter(([l, p]) => ['Tier', 'Ratio', 'Quality', 'Duration', 'Added duration', 'Action', 'Muse Video 2 action', 'Model', 'Resolution', 'Aspect Ratio'].includes(l) && p.options && !p.options.some(o => o.value === p.value)).map(([l, p]) => `${l}=${p.value} not in [${p.options.map(o => o.value)}]`);

test('video model/action walks never leave a dropdown holding a value it does not offer', async () => {
  const Controls = await load();
  const seen = new Set(), bad = [];
  const walk = (config, path, depth) => {
    const { dd, select } = render(Controls, config);
    const inv = invalid(dd);
    if (inv.length) bad.push(path.join(' > ') + ' => ' + inv.join('; '));
    if (depth === 0) return;
    for (const [label, vals] of [['Model', ['seedance-2.5', 'minimax-h3', 'happy-wan', 'muse-video-2']], ['Action', ['generate', 'edit', 'extend']], ['Muse Video 2 action', ['image_to_video', 'reference_to_video', 'video_to_video', 'continue_video']], ['Ratio', ['adaptive', '21:9']], ['Quality', ['1080p', '480p']], ['Duration', ['-1', '30']]]) {
      for (const v of vals) {
        if (!dd[label] || !dd[label].options.some(o => o.value === v)) continue;
        const n = select(label, v); if (!n) continue;
        const key = JSON.stringify([n.videoModel, n.videoOperation, n.museVideo2Mode, n.videoAspectRatio, n.videoQuality, n.videoDuration]);
        if (seen.has(key)) continue; seen.add(key);
        walk(n, [...path, `${label}:${v}`], depth - 1);
      }
    }
  };
  walk(base, ['start'], 4);
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} invalid states, e.g.`);
});


test('Muse switches reset source-only framing and keep all five actions on synchronized 720p generation', async () => {
  const Controls = await load();
  const fromEdit = { ...base, videoModel: 'happy-wan', videoProvider: 'fal', videoOperation: 'edit', videoQuality: '1080p', videoDuration: -1, videoAspectRatio: 'adaptive', audioEnabled: false };
  let config = render(Controls, fromEdit).select('Model', 'muse-video-2');
  assert.equal(config.videoProvider, 'fal');
  assert.equal(config.museVideo2Mode, 'text_to_video');
  assert.equal(config.videoDuration, 5);
  const action = 'Muse Video 2 action';
  const modes = ['text_to_video', 'image_to_video', 'reference_to_video', 'video_to_video', 'continue_video'];
  const fixedRatios = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
  const durations = Array.from({ length: 27 }, (_, i) => String(i + 4));
  for (const mode of [...modes, 'text_to_video']) {
    if (config.museVideo2Mode !== mode) config = render(Controls, config).select(action, mode);
    const { dd, select } = render(Controls, config);
    const matchesSource = ['image_to_video', 'video_to_video', 'continue_video'].includes(mode);
    assert.equal(config.videoOperation, 'generate');
    assert.equal(config.videoQuality, '720p');
    assert.equal(config.audioEnabled, true);
    assert.equal(dd.Action, undefined);
    assert.equal(dd.Audio, undefined);
    assert.equal(dd.Quality, undefined);
    assert.deepEqual(dd[action].options.map(option => option.value), modes);
    assert.equal(dd[action].value, mode);
    assert.equal(dd.Ratio.value, matchesSource ? 'adaptive' : '16:9');
    assert.deepEqual(new Set(dd.Ratio.options.map(option => option.value)), new Set(matchesSource ? ['adaptive', ...fixedRatios] : fixedRatios));
    assert.deepEqual(dd.Duration.options.map(option => option.value), durations);
    const duration = matchesSource ? 30 : 4;
    config = select('Duration', String(duration));
    assert.equal(config.videoDuration, duration);
    config = render(Controls, config).select('Ratio', '21:9');
    assert.equal(config.videoAspectRatio, '21:9');
    assert.equal(config.videoDuration, duration);
  }
});

test('logical video models appear only once and controls follow the selected provider', async () => {
  const fal = await load({ 'seedance-2.5': 'fal' });
  const usa = render(fal, {...base, videoProvider:'fal'}).dd;
  assert.deepEqual(usa.Model.options.map(option => option.value).sort(), ['gemini-omni-1.2-flash', 'happy-wan', 'magi-2', 'minimax-h3', 'muse-video-2', 'seedance-2.5']);
  assert.equal(usa.Model.options.find(option => option.value === 'muse-video-2').label, 'Muse Video 2');
  assert.equal(usa.Model.options.find(option => option.value === 'seedance-2.5').label, 'Seedance 2.5 US');
  assert.equal(usa.Model.options.find(option => option.value === 'happy-wan').label, 'Happy Wan');
  assert.ok(usa['Draft preview']);
  assert.ok(usa.Quality.options.some(option=>option.value === '4K'));
  assert.ok(usa.Duration.options.some(option=>option.value === '30'));
  const evo = await load({ 'minimax-h3':'evolink', 'happy-wan':'off', 'muse-video-2':'off' });
  const recast = render(evo, {...base, videoModel:'minimax-h3',videoProvider:'evolink',h3MaxMode:'reference_to_video'}).dd;
  assert.deepEqual(recast['H3 Max action'].options.map(option=>option.value), ['text_to_video','image_to_video','reference_to_video']);
  assert.ok(!recast.Model.options.some(option=>option.value==='happy-wan'));
  assert.ok(!recast.Model.options.some(option=>option.value==='muse-video-2'));
  assert.equal(recast.Model.options.find(option => option.value === 'seedance-2.5').label, 'Seedance 2.5 Relaxed');
  const magi = render(evo,{...base, videoModel:'magi-2',videoProvider:'evolink',magi2Mode:'image_to_video',videoQuality:'1080p'}).dd;
  assert.equal(magi['MAGI-2 action'].value,'image_to_video');
  assert.deepEqual(magi.Quality.options.map(option=>option.value),['1080p']);
  const omni=render(fal,{...base,videoModel:'gemini-omni-1.2-flash',videoProvider:'fal',videoOperation:'upscale',videoDuration:-1}).dd;
  assert.equal(omni.Duration.value,'-1');
  assert.ok(omni.Action.options.some(option=>option.value==='upscale'));
  const happyWan = render(fal, { ...base, videoModel: 'happy-wan', videoProvider: 'fal', videoOperation: 'generate', videoQuality: '1080p', videoAspectRatio: 'adaptive', videoDuration: 5 }).dd;
  assert.deepEqual(happyWan.Tier.options.map(option => option.value), ['standard', 'prime']);
  assert.equal(happyWan.Tier.value, 'standard');
  assert.deepEqual(happyWan.Action.options.map(option => option.value), ['generate', 'edit', 'extend']);
  assert.deepEqual(happyWan.Ratio.options.map(option => option.value), ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
  assert.deepEqual(happyWan.Quality.options.map(option => option.value), ['480p', '720p', '1080p']);
  assert.deepEqual(happyWan.Duration.options.map(option => option.value), ['-1', ...Array.from({ length: 44 }, (_, i) => String(i + 2))]);
  assert.deepEqual(happyWan.Audio.options.map(option => option.value), ['on', 'off']);
});
