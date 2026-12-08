import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;
const GB = 1024 ** 3;

async function loadHub() {
  const result = await build({ entryPoints: [path.join(root, 'desktop/server/huggingFace.mjs')], bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external',
    plugins: [{ name: 'local-workspace', setup(b) {
      b.onResolve({ filter: /context\.mjs$/ }, () => ({ path: contextUrl, external: true }));
      b.onResolve({ filter: /\/auth\.(js|ts)$/ }, args => args.importer.includes(`${path.sep}desktop${path.sep}server${path.sep}`) ? undefined : { path: path.join(root, 'desktop/server/auth.mjs') });
    } }] });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-local-hub-'));
  const store = new LocalWorkspace(directory);
  setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  return store;
}
const response = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  return res;
};
const call = async (route, method, extra) => { const res = response(); await route({ method, headers: {}, [LOCAL_AUTH]: true, ...extra }, res); return res; };

test('Hugging Face files are read as Ollama quantizations and SDXL checkpoints only', async () => {
  const { ggufQuants, rateQuants, sdxlCheckpoints } = await loadHub();
  const file = (name, gb) => ({ type: 'file', path: name, size: gb * GB });
  const quants = ggufQuants([file('M-Q4_K_M.gguf', 5), file('M-Q8_0.gguf', 8.5), file('M-UD-Q4_K_XL.gguf', 5.2), file('mmproj-F16.gguf', 1),
    file('M-Q4_K_M-00001-of-00002.gguf', 3), file('BF16/M-BF16.gguf', 16), file('README.md', 0.1), file('M-BF16.gguf', 16)]);
  assert.deepEqual(quants.map(item => item.quant), ['Q4_K_M', 'UD-Q4_K_XL', 'Q8_0', 'BF16'], 'projector, split and nested files are skipped');
  const rated = rateQuants(quants, { fastGb: 7.5, maxGb: 15 });
  assert.equal(rated.suggested, 'Q4_K_M', 'Q4_K_M unless a clearly larger quantization runs at full speed');
  assert.equal(rateQuants(quants, { fastGb: 12, maxGb: 30 }).suggested, 'Q8_0', 'then the largest that runs at full speed');
  assert.deepEqual(rated.quants.map(item => item.fit), ['fast', 'fast', 'slow', 'too-large']);
  assert.equal(rateQuants(quants, { fastGb: 2, maxGb: 12 }).suggested, 'Q4_K_M', 'otherwise the smallest slow one');

  const files = sdxlCheckpoints([file('Juggernaut_XL_v9.safetensors', 7.1), file('Juggernaut_XL_v9_fp16.safetensors', 6.5), file('sd_xl_refiner.safetensors', 6),
    file('lora.safetensors', 0.2), file('Model-NSFW.safetensors', 6.5), file('unet/diffusion_pytorch_model.safetensors', 5), file('model.ckpt', 6.9), file('huge.safetensors', 13)]);
  assert.deepEqual(files.map(item => item.file), ['Juggernaut_XL_v9_fp16.safetensors', 'Juggernaut_XL_v9.safetensors']);
});

test('search lists only public, installable models and install checks every choice again', async t => {
  workspace(t);
  const { localHubRoute, clearHubCache } = await loadHub();
  clearHubCache();
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const target = String(url);
    requested.push(target);
    if (target.startsWith('https://huggingface.co/api/models?')) return Response.json([
      { id: 'good/Model-GGUF', gated: false, downloads: 10, likes: 2, tags: ['gguf', 'license:apache-2.0'], pipeline_tag: 'text-generation' },
      { id: 'locked/Model-GGUF', gated: 'manual', tags: ['gguf'] },
      { id: 'adult/Model-GGUF', gated: false, tags: ['gguf', 'not-for-all-audiences'] },
      { id: 'embed/Model-GGUF', gated: false, tags: ['gguf'], pipeline_tag: 'feature-extraction' },
    ]);
    if (target === 'https://huggingface.co/api/models/good/Model-GGUF/tree/main') return Response.json([
      { type: 'file', path: 'Model-Q4_K_M.gguf', size: 3 * GB }, { type: 'file', path: 'mmproj-Model-F16.gguf', size: GB }]);
    if (target.endsWith('/api/version')) return Response.json({ version: '0.12.0' });
    throw new Error(`unexpected ${target}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  let res = await call(localHubRoute, 'GET', { query: { kind: 'text', q: 'model<script>' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.results.map(item => [item.repo, item.vision, item.quants.map(quant => quant.quant), item.license]), [['good/Model-GGUF', true, ['Q4_K_M'], 'apache-2.0']]);
  assert.ok(requested.every(url => url.startsWith('https://huggingface.co/')), 'search reaches only Hugging Face');
  assert.ok(!requested.some(url => url.includes('locked') || url.includes('adult')), 'gated and adult repositories are not even opened');
  assert.match(requested[0], /search=model\+script/, 'the query is reduced to safe characters');

  res = await call(localHubRoute, 'POST', { body: { action: 'install-text', repo: '../etc', quant: 'Q4_K_M' } });
  assert.equal(res.statusCode, 400);
  res = await call(localHubRoute, 'POST', { body: { action: 'install-text', repo: 'good/Model-GGUF', quant: 'Q2_K' } });
  assert.equal(res.statusCode, 404, 'only a quantization that exists in the repository');
  res = await call(localHubRoute, 'POST', { body: { action: 'install-image', repo: 'good/Model-GGUF', file: '../../x.safetensors' } });
  assert.equal(res.statusCode, 400);
});

test('an installed checkpoint is profiled from its model card and used for local images', async t => {
  const store = workspace(t);
  const { localHubRoute, clearHubCache } = await loadHub();
  clearHubCache();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-hub-comfy-'));
  const checkpoints = path.join(directory, 'checkpoints');
  fs.mkdirSync(checkpoints);
  store.setting('localModels', { runtime: 'ollama', model: 'qwen3.5:4b', vision: true });
  const repo = 'RunDiffusion/Juggernaut-XL-Lightning', file = 'Juggernaut_RunDiffusionPhoto2_Lightning_4Steps.safetensors';
  const originalFetch = globalThis.fetch;
  let cardRequest;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.startsWith('http://127.0.0.1:8000')) throw new Error('offline');
    if (target.endsWith('/system_stats')) return Response.json({ system: { comfyui_version: '0.47.0' }, devices: [] });
    if (target.endsWith('/models/checkpoints')) return Response.json(fs.readdirSync(checkpoints));
    if (target.includes('8188/models/')) return Response.json([]);
    if (target.endsWith('/internal/folder_paths')) return Response.json({ checkpoints: [[checkpoints, 'checkpoints']] });
    if (target === `https://huggingface.co/api/models/${repo}/tree/main`) return Response.json([{ type: 'file', path: file, size: 3.2 * GB }, { type: 'file', path: 'README.md', size: 100 }]);
    if (target === `https://huggingface.co/api/models/${repo}`) return Response.json({ id: repo, gated: false, tags: ['sdxl-lightning', 'license:openrail++'] });
    if (target === `https://huggingface.co/${repo}/raw/main/README.md`) return new Response(`# Juggernaut Lightning\n${'Use 5 steps, CFG 2, DPM++ SDE Karras. '.repeat(5)}`);
    if (target === `https://huggingface.co/${repo}/resolve/main/${file}`) return new Response('weights');
    if (target === 'http://127.0.0.1:11434/api/chat') {
      cardRequest = JSON.parse(init.body);
      return Response.json({ done_reason: 'stop', message: { content: JSON.stringify({ style: 'natural', steps: 5, cfg: 2, sampler: 'dpmpp_sde', scheduler: 'karras',
        positivePrefix: '', negative: '', triggerWords: [], strengths: 'Fast photoreal portraits.' }) } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const env = ['LOCAL_COMFY_ORIGIN', 'LOCAL_IMAGE_WORKFLOW', 'LOCAL_IMAGE_CHECKPOINT', 'LOCAL_IMAGE_PROFILE', 'LOCAL_VIDEO_WORKFLOW'];
  t.after(() => { globalThis.fetch = originalFetch; fs.rmSync(directory, { recursive: true, force: true }); for (const name of env) delete process.env[name]; });

  const res = await call(localHubRoute, 'POST', { body: { action: 'install-image', repo, file } });
  assert.equal(res.statusCode, 202, 'the download continues in the background');
  let saved;
  for (let i = 0; i < 200 && !(saved = store.setting('localCustomModels')?.[0]); i++) await new Promise(resolve => setTimeout(resolve, 10));
  for (let i = 0; i < 200 && !store.setting('localComfy')?.image; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fs.readFileSync(path.join(checkpoints, file), 'utf8'), 'weights');
  assert.deepEqual([saved.id, saved.family, saved.filename], [`hf:${repo}/${file}`, 'sdxl', file]);
  assert.deepEqual([saved.profile.source, saved.profile.steps, saved.profile.cfg, saved.profile.sampler, saved.profile.scheduler], ['card', 5, 2, 'dpmpp_sde', 'karras'],
    'the card overrides the name-based guess');
  assert.equal(cardRequest.think, undefined, 'models without thinking get no think flag');
  assert.equal(cardRequest.options.temperature, 0);
  assert.ok(cardRequest.format?.properties?.sampler, 'the card is read into a fixed JSON schema');
  assert.equal(store.setting('localComfy').image, saved.id, 'the first image model is selected');
  assert.equal(process.env.LOCAL_IMAGE_WORKFLOW, 'sdxl');
  assert.equal(process.env.LOCAL_IMAGE_CHECKPOINT, file);
  assert.equal(JSON.parse(process.env.LOCAL_IMAGE_PROFILE).steps, 5);
});
