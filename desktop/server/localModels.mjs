import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { getWorkspace } from './context.mjs';
import { requireUser } from './auth.mjs';
import { LOCAL_TEXT_CATALOG, comfyModel, isCatalogTag, recommendComfyModels, recommendTextModels, vendorFromName } from '../../src/lib/localModels/catalog.ts';
import { COMFY_ORIGINS } from '../../api/_lib/comfyui.ts';

/** Fixed loopback endpoints only: a saved setting can never point requests elsewhere. */
export const RUNTIMES = {
  ollama: { label: 'Ollama', origin: 'http://127.0.0.1:11434' },
  lmstudio: { label: 'LM Studio', origin: 'http://127.0.0.1:1234' },
};
const SETTING = 'localModels';

const run = (file, args, timeout = 4000) => new Promise(resolve => {
  execFile(file, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => resolve(error ? '' : String(stdout)));
});
const gb = bytes => Math.round((bytes / 1024 ** 3) * 10) / 10;

async function nvidiaGpus() {
  const out = await run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  return out.split(/\r?\n/).map(line => line.split(',').map(part => part.trim())).filter(([name, mib]) => name && Number(mib) > 0)
    .map(([name, mib]) => ({ name, vendor: 'nvidia', vramGb: Math.round(Number(mib) / 1024 * 10) / 10 }));
}
async function windowsGpus() {
  // The registry keeps the full 64-bit memory size; WMI's AdapterRAM caps at 4 GB.
  const script = "Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ name = $_.DriverDesc; bytes = $_.'HardwareInformation.qwMemorySize' } } | ConvertTo-Json -Compress";
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
  let rows; try { rows = JSON.parse(out); } catch { return []; }
  return (Array.isArray(rows) ? rows : [rows]).filter(row => typeof row?.name === 'string').map(row => {
    const vendor = vendorFromName(row.name), bytes = Number(row.bytes);
    // Integrated graphics report a small carve-out, not usable model memory.
    return { name: row.name, vendor, vramGb: vendor !== 'intel' && Number.isFinite(bytes) && bytes > 0 ? gb(bytes) : null };
  });
}
async function macGpus() {
  let data; try { data = JSON.parse(await run('system_profiler', ['SPDisplaysDataType', '-json'], 8000)); } catch { return []; }
  return (data?.SPDisplaysDataType || []).map(item => {
    const name = String(item.sppci_model || item._name || 'GPU'), vram = String(item.spdisplays_vram || item.spdisplays_vram_shared || '');
    const match = vram.match(/([\d.]+)\s*(GB|MB)/i);
    const vendor = /apple/i.test(name) ? 'apple' : vendorFromName(name);
    return { name, vendor, vramGb: vendor === 'apple' || !match ? null : Number(match[1]) / (match[2].toUpperCase() === 'MB' ? 1024 : 1) };
  });
}

let hardware;
export function detectHardware() {
  hardware ??= (async () => {
    const cpus = os.cpus();
    let gpus = await nvidiaGpus();
    if (process.platform === 'win32') {
      const others = await windowsGpus();
      gpus = [...gpus, ...others.filter(gpu => gpu.vendor !== 'nvidia' || !gpus.length)];
    } else if (process.platform === 'darwin') gpus = [...gpus, ...await macGpus()];
    return { platform: process.platform, arch: process.arch, cpuModel: cpus[0]?.model?.trim() || 'CPU', cpuCores: cpus.length, ramGb: gb(os.totalmem()), gpus };
  })();
  return hardware;
}

const getJson = async (url, init = {}) => {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(2500), ...init });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
};
async function ollamaModels() {
  const data = await getJson(`${RUNTIMES.ollama.origin}/api/tags`);
  const models = Array.isArray(data?.models) ? data.models.slice(0, 50) : [];
  return Promise.all(models.filter(model => typeof model?.name === 'string').map(async model => {
    let vision = LOCAL_TEXT_CATALOG.find(item => item.tag === model.name)?.vision ?? false, missing = false;
    try {
      const info = await getJson(`${RUNTIMES.ollama.origin}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model.name }) });
      if (Array.isArray(info?.capabilities)) vision = info.capabilities.includes('vision');
    } catch (error) {
      // Listed by /api/tags but unreadable: its files were deleted or never finished.
      missing = error?.message === '404';
    }
    return { id: model.name, sizeGb: Number.isFinite(model.size) ? gb(model.size) : null, vision, ...(missing && { missing: true }) };
  }));
}
async function lmStudioModels() {
  try {
    const data = await getJson(`${RUNTIMES.lmstudio.origin}/api/v0/models`);
    return (data?.data || []).filter(model => typeof model?.id === 'string' && model.type !== 'embeddings')
      .map(model => ({ id: model.id, sizeGb: null, vision: model.type === 'vlm', loaded: model.state === 'loaded' }));
  } catch {
    const data = await getJson(`${RUNTIMES.lmstudio.origin}/v1/models`);
    return (data?.data || []).filter(model => typeof model?.id === 'string' && !/embed/i.test(model.id)).map(model => ({ id: model.id, sizeGb: null, vision: false }));
  }
}
export async function probeRuntimes() {
  const [ollama, lmstudio] = await Promise.allSettled([ollamaModels(), lmStudioModels()]);
  return {
    ollama: { ...RUNTIMES.ollama, running: ollama.status === 'fulfilled', models: ollama.status === 'fulfilled' ? ollama.value : [] },
    lmstudio: { ...RUNTIMES.lmstudio, running: lmstudio.status === 'fulfilled', models: lmstudio.status === 'fulfilled' ? lmstudio.value : [] },
  };
}

const validConfig = value => value && Object.hasOwn(RUNTIMES, value.runtime) && typeof value.model === 'string'
  && value.model.length > 0 && value.model.length <= 200 && !/[\r\n\0]/.test(value.model) && typeof value.vision === 'boolean';
export const readLocalConfig = (workspace = getWorkspace()) => {
  const value = workspace.setting(SETTING);
  return validConfig(value) ? { runtime: value.runtime, model: value.model, vision: value.vision } : null;
};
/** Provider availability reads this variable, as it does provider keys. */
export function applyLocalConfig(workspace = getWorkspace()) {
  const config = readLocalConfig(workspace);
  if (config) process.env.LOCAL_TEXT_MODEL = config.model; else delete process.env.LOCAL_TEXT_MODEL;
  return config;
}

const json = (res, status, value) => res.status(status).json(value);

/** Free space where downloads land, so the list can say whether they fit. */
const freeGb = directory => {
  for (let current = directory; current; current = path.dirname(current) === current ? '' : path.dirname(current)) {
    try { const stat = fs.statfsSync(current); return gb(stat.bavail * stat.bsize); } catch { /* Not created yet: try its parent. */ }
  }
  return null;
};
const ollamaModelFolder = () => process.env.OLLAMA_MODELS && path.isAbsolute(process.env.OLLAMA_MODELS) ? process.env.OLLAMA_MODELS : path.join(os.homedir(), '.ollama', 'models');

export async function localSystemRoute(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (!await requireUser(req, res)) return;
  const [machine, runtimes] = await Promise.all([detectHardware(), probeRuntimes()]);
  return json(res, 200, { hardware: machine, recommendation: recommendTextModels(machine), runtimes, config: readLocalConfig(), diskFreeGb: freeGb(ollamaModelFolder()) });
}

export async function localConfigRoute(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!await requireUser(req, res)) return;
  const workspace = getWorkspace();
  if (req.body?.clear === true) { workspace.setting(SETTING, {}); applyLocalConfig(workspace); return json(res, 200, { config: null }); }
  const { runtime, model } = req.body || {};
  if (!Object.hasOwn(RUNTIMES, runtime) || typeof model !== 'string') return json(res, 400, { error: 'Choose a local runtime and model.' });
  let installed;
  try { installed = (await probeRuntimes())[runtime]; } catch { installed = null; }
  if (!installed?.running) return json(res, 503, { error: `${RUNTIMES[runtime].label} is not running on this computer. Start it and try again.` });
  const found = installed.models.find(item => item.id === model);
  if (!found) return json(res, 404, { error: 'This model is not installed. Download it first.' });
  if (found.missing) return json(res, 409, { error: `${model} is listed by Ollama but its files are missing. Download it again.` });
  const config = { runtime, model, vision: !!found.vision };
  workspace.setting(SETTING, config); applyLocalConfig(workspace);
  return json(res, 200, { config });
}

/** Streams Ollama download progress. Only catalog models can be pulled. */
export async function localPullRoute(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!await requireUser(req, res)) return;
  const tag = req.body?.model;
  if (!isCatalogTag(tag)) return json(res, 400, { error: 'Only recommended models can be downloaded from here.' });
  let upstream;
  try {
    upstream = await fetch(`${RUNTIMES.ollama.origin}/api/pull`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: tag, stream: true }) });
  } catch { return json(res, 503, { error: 'Ollama is not running on this computer. Install or start Ollama, then try again.' }); }
  if (!upstream.ok || !upstream.body) return json(res, 502, { error: 'Ollama could not start the download.' });
  res.statusCode = 200; res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  const reader = upstream.body.getReader(), decoder = new TextDecoder();
  let buffer = '', failed = false;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  res.on('close', cancel);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n'); buffer = lines.pop() || '';
      if (done && buffer.trim()) lines.push(buffer);
      for (const line of lines) {
        let event; try { event = JSON.parse(line); } catch { continue; }
        if (typeof event?.error === 'string') { failed = true; res.write(JSON.stringify({ type: 'error', error: 'Ollama could not download this model.' }) + '\n'); continue; }
        res.write(JSON.stringify({ type: 'progress', status: String(event?.status || '').slice(0, 120),
          completed: Number.isFinite(event?.completed) ? event.completed : null, total: Number.isFinite(event?.total) ? event.total : null }) + '\n');
      }
      if (done) break;
    }
    if (!failed) res.write(JSON.stringify({ type: 'done' }) + '\n');
  } catch { if (!res.writableEnded) res.write(JSON.stringify({ type: 'error', error: 'The download was interrupted.' }) + '\n'); }
  finally { res.off('close', cancel); res.end(); }
}

/* ---------- ComfyUI: local image and video ---------- */

const COMFY_SETTING = 'localComfy';
const FOLDERS = ['checkpoints', 'diffusion_models', 'text_encoders', 'vae'];

export async function probeComfy() {
  for (const origin of COMFY_ORIGINS) {
    let stats;
    try { stats = await getJson(`${origin}/system_stats`); } catch { continue; }
    if (!stats?.system) continue;
    const installed = {};
    await Promise.all(FOLDERS.map(async folder => {
      try { const list = await getJson(`${origin}/models/${folder}`); installed[folder] = Array.isArray(list) ? list.filter(item => typeof item === 'string') : []; }
      catch { installed[folder] = []; }
    }));
    const device = Array.isArray(stats.devices) ? stats.devices[0] : null;
    return { running: true, origin, version: String(stats.system.comfyui_version || ''), device: device ? { name: String(device.name || '').replace(/^cuda:\d+\s+/, '').replace(/\s*:\s*\w+$/, ''), vramGb: gb(Number(device.vram_total) || 0) } : null, installed };
  }
  return { running: false, origin: null, version: '', device: null, installed: Object.fromEntries(FOLDERS.map(folder => [folder, []])) };
}
const hasFiles = (spec, installed) => spec.files.every(file => installed[file.folder]?.some(name => name === file.filename || name.endsWith(`/${file.filename}`) || name.endsWith(`\\${file.filename}`)));

export const readComfyConfig = (workspace = getWorkspace()) => {
  const value = workspace.setting(COMFY_SETTING) || {};
  return {
    origin: COMFY_ORIGINS.includes(value.origin) ? value.origin : null,
    image: comfyModel(value.image)?.kind === 'image' ? value.image : null,
    video: comfyModel(value.video)?.kind === 'video' ? value.video : null,
  };
};
/** Availability and the ComfyUI routes read these, as provider keys are read. */
export function applyComfyConfig(workspace = getWorkspace()) {
  const config = readComfyConfig(workspace);
  const set = (name, value) => { if (value) process.env[name] = value; else delete process.env[name]; };
  set('LOCAL_COMFY_ORIGIN', config.origin && (config.image || config.video) ? config.origin : null);
  set('LOCAL_IMAGE_WORKFLOW', config.image);
  set('LOCAL_VIDEO_WORKFLOW', config.video);
  return config;
}

/** In-memory download state; a restart simply lets the person start again. */
const downloads = new Map();
const downloadState = () => Object.fromEntries([...downloads].map(([id, value]) => [id, { ...value }]));

async function comfyFolder(origin, folder) {
  const data = await getJson(`${origin}/internal/folder_paths`);
  const flat = value => typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(flat) : [];
  // Prefer the folder named after the kind (diffusion_models over its legacy unet alias).
  const paths = flat(data?.[folder]).filter(item => path.isAbsolute(item) && !/[\\/]output[\\/]/i.test(item));
  const directory = paths.find(item => path.basename(item) === folder) ?? paths[0];
  if (!directory || !path.isAbsolute(directory)) throw new Error(`ComfyUI did not report its ${folder} folder.`);
  fs.mkdirSync(directory, { recursive: true });
  if (!fs.statSync(directory).isDirectory()) throw new Error(`ComfyUI's ${folder} folder is not a directory.`);
  return directory;
}

async function downloadModel(spec, origin) {
  const state = { state: 'downloading', file: '', completed: 0, total: Math.round(spec.files.reduce((sum, file) => sum + file.gb, 0) * 1024 ** 3), error: '' };
  downloads.set(spec.id, state);
  try {
    const comfy = await probeComfy();
    let done = 0;
    for (const file of spec.files) {
      if (hasFiles({ files: [file] }, comfy.installed)) { done += file.gb * 1024 ** 3; state.completed = done; continue; }
      const directory = await comfyFolder(origin, file.folder);
      const free = fs.statfsSync(directory);
      if (free.bavail * free.bsize < file.gb * 1024 ** 3 * 1.05) throw new Error(`Not enough free disk space for ${file.filename} (${file.gb} GB).`);
      const target = path.join(directory, file.filename), part = `${target}.part`;
      state.file = file.filename;
      const response = await fetch(file.url, { redirect: 'follow', signal: AbortSignal.timeout(6 * 3600_000) });
      if (!response.ok || !response.body) throw new Error(`Hugging Face refused ${file.filename} (${response.status}).`);
      const base = done;
      const counter = new TransformStream({ transform(chunk, controller) { done += chunk.length; state.completed = Math.min(state.total, done); controller.enqueue(chunk); } });
      try {
        await pipeline(Readable.fromWeb(response.body.pipeThrough(counter)), fs.createWriteStream(part, { mode: 0o644 }));
        fs.renameSync(part, target);
      } catch (error) { fs.rmSync(part, { force: true }); throw error; }
      done = base + fs.statSync(target).size; state.completed = Math.min(state.total, done);
    }
    state.state = 'done'; state.completed = state.total; state.file = '';
    // Like a downloaded text model, a first image or video model is ready to use at once.
    const workspace = getWorkspace(), current = readComfyConfig(workspace);
    if (!current[spec.kind]) { workspace.setting(COMFY_SETTING, { ...current, origin, [spec.kind]: spec.id }); applyComfyConfig(workspace); }
  } catch (error) {
    state.state = 'failed'; state.error = error?.message || 'The download failed.';
  }
}

export async function localComfyRoute(req, res) {
  if (!await requireUser(req, res)) return;
  const workspace = getWorkspace();
  if (req.method === 'GET') {
    const [machine, comfy] = await Promise.all([detectHardware(), probeComfy()]);
    const recommendation = recommendComfyModels(machine);
    const models = recommendation.models.map(model => ({ ...model, installed: comfy.running && hasFiles(model, comfy.installed) }));
    let diskFreeGb = null;
    if (comfy.running) try { diskFreeGb = freeGb(await comfyFolder(comfy.origin, 'checkpoints')); } catch { /* Older ComfyUI: no folder report. */ }
    return json(res, 200, { comfy, recommendation: { ...recommendation, models }, config: readComfyConfig(workspace), downloads: downloadState(), diskFreeGb });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  const { action, model: id, kind } = req.body || {};
  const comfy = await probeComfy();
  if (action === 'download') {
    const spec = comfyModel(id);
    if (!spec) return json(res, 400, { error: 'Only listed models can be downloaded from here.' });
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI first. Banana Studio saves models into the folders ComfyUI reports.' });
    if ([...downloads.values()].some(item => item.state === 'downloading')) return json(res, 409, { error: 'Another model is downloading. Wait for it to finish.' });
    void downloadModel(spec, comfy.origin);
    return json(res, 202, { downloads: downloadState() });
  }
  if (action === 'select') {
    if (kind !== 'image' && kind !== 'video') return json(res, 400, { error: 'Choose image or video.' });
    const current = readComfyConfig(workspace);
    if (id == null) { workspace.setting(COMFY_SETTING, { ...current, [kind]: null }); return json(res, 200, { config: applyComfyConfig(workspace) }); }
    const spec = comfyModel(id);
    if (spec?.kind !== kind) return json(res, 400, { error: 'This model does not match the selected kind.' });
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI and try again.' });
    if (!hasFiles(spec, comfy.installed)) return json(res, 404, { error: `${spec.label} is not installed in ComfyUI. Download it first.` });
    workspace.setting(COMFY_SETTING, { ...current, origin: comfy.origin, [kind]: spec.id });
    return json(res, 200, { config: applyComfyConfig(workspace) });
  }
  return json(res, 400, { error: 'Unknown action.' });
}
