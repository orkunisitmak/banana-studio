import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { getWorkspace } from './context.mjs';
import { requireUser } from './auth.mjs';
import { COMFY_CATALOG, LOCAL_TEXT_CATALOG, alwaysThinks, comfyModel, instructBuild, isCatalogTag, recommendComfyModels, recommendTextModels, sharesGraphicsMemory, vendorFromName } from '../../src/lib/localModels/catalog.ts';
import { COMFY_ORIGINS, isCheckpointName } from '../../api/_lib/comfyui.ts';
import { BUILTIN_PROFILES, describeProfile, sanitizeProfile } from '../../src/lib/localModels/profiles.ts';
import { TOOLS } from './systemTools.mjs';
import { busyJob, downloadList, finishJob, jobKey, jobs, progress, startJob } from './downloadJobs.mjs';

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
  const out = await run(TOOLS.nvidiaSmi, ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  return out.split(/\r?\n/).map(line => line.split(',').map(part => part.trim())).filter(([name, mib]) => name && Number(mib) > 0)
    .map(([name, mib]) => ({ name, vendor: 'nvidia', vramGb: Math.round(Number(mib) / 1024 * 10) / 10 }));
}
async function windowsGpus() {
  // The registry keeps the full 64-bit memory size; WMI's AdapterRAM caps at 4 GB.
  const script = "Get-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ name = $_.DriverDesc; bytes = $_.'HardwareInformation.qwMemorySize' } } | ConvertTo-Json -Compress";
  const out = await run(TOOLS.powershell, ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
  let rows; try { rows = JSON.parse(out); } catch { return []; }
  return (Array.isArray(rows) ? rows : [rows]).filter(row => typeof row?.name === 'string').map(row => {
    const vendor = vendorFromName(row.name), bytes = Number(row.bytes);
    // Integrated graphics report a small carve-out, not usable model memory.
    return { name: row.name, vendor, vramGb: vendor !== 'intel' && Number.isFinite(bytes) && bytes > 0 ? gb(bytes) : null };
  });
}
async function macGpus() {
  let data; try { data = JSON.parse(await run(TOOLS.systemProfiler, ['SPDisplaysDataType', '-json'], 8000)); } catch { return []; }
  return (data?.SPDisplaysDataType || []).map(item => {
    const name = String(item.sppci_model || item._name || 'GPU'), vram = String(item.spdisplays_vram || item.spdisplays_vram_shared || '');
    const match = vram.match(/([\d.]+)\s*(GB|MB)/i);
    const vendor = /apple/i.test(name) ? 'apple' : vendorFromName(name);
    return { name, vendor, vramGb: vendor === 'apple' || !match ? null : Number(match[1]) / (match[2].toUpperCase() === 'MB' ? 1024 : 1) };
  });
}

let hardware;
/** Whether text and image models must take turns on the graphics card (see api/_lib/localGpu.ts). */
export async function applyGpuSharing() {
  try { if (sharesGraphicsMemory(await detectHardware())) process.env.LOCAL_GPU_SHARED = '1'; else delete process.env.LOCAL_GPU_SHARED; } catch { /* Unknown hardware: no swapping. */ }
}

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
    let vision = LOCAL_TEXT_CATALOG.find(item => item.tag === model.name)?.vision ?? false, thinking = false, missing = false;
    try {
      const info = await getJson(`${RUNTIMES.ollama.origin}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model.name }) });
      if (Array.isArray(info?.capabilities)) { vision = info.capabilities.includes('vision'); thinking = info.capabilities.includes('thinking'); }
    } catch (error) {
      // Listed by /api/tags but unreadable: its files were deleted or never finished.
      missing = error?.message === '404';
    }
    return { id: model.name, sizeGb: Number.isFinite(model.size) ? gb(model.size) : null, vision, thinking, ...(missing && { missing: true }),
      ...(alwaysThinks(model.name) && { alwaysThinks: true, instead: instructBuild(model.name) }) };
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
  return validConfig(value) ? { runtime: value.runtime, model: value.model, vision: value.vision, ...(value.thinking === true && { thinking: true }) } : null;
};
/** Provider availability reads this variable, as it does provider keys. */
export function applyLocalConfig(workspace = getWorkspace()) {
  const config = readLocalConfig(workspace);
  if (config) { process.env.LOCAL_TEXT_MODEL = config.model; process.env.LOCAL_TEXT_RUNTIME = config.runtime; }
  else { delete process.env.LOCAL_TEXT_MODEL; delete process.env.LOCAL_TEXT_RUNTIME; }
  return config;
}

const json = (res, status, value) => res.status(status).json(value);
/** Shown when a model always reasons first: it is several times slower and often writes no prompt at all. */
export const thinkingOnlyMessage = model => {
  const instead = instructBuild(model);
  return `${model} always thinks before answering, so it is very slow and often writes no prompt. ${instead ? `Download ${instead} (the same model without thinking) in Local models` : 'Choose another model in Local models'}.`;
};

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
  // Hugging Face names can come back from Ollama in another case.
  const found = installed.models.find(item => item.id === model) ?? installed.models.find(item => item.id.toLowerCase() === model.toLowerCase());
  if (!found) return json(res, 404, { error: 'This model is not installed. Download it first.' });
  if (found.missing) return json(res, 409, { error: `${model} is listed by Ollama but its files are missing. Download it again.` });
  if (found.alwaysThinks) return json(res, 409, { error: thinkingOnlyMessage(found.id) });
  const config = { runtime, model: found.id, vision: !!found.vision, ...(found.thinking && { thinking: true }) };
  workspace.setting(SETTING, config); applyLocalConfig(workspace);
  return json(res, 200, { config });
}

/* ---------- Downloads: text and ComfyUI share one list ---------- */

export async function pullText(job) {
  try {
    const upstream = await fetch(`${RUNTIMES.ollama.origin}/api/pull`, { method: 'POST', redirect: 'error', signal: job.controller.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: job.id, stream: true }) });
    if (!upstream.ok || !upstream.body) throw new Error('Ollama could not start the download.');
    // Ollama reports each layer separately; the job shows their sum.
    const layers = new Map(), reader = upstream.body.getReader(), decoder = new TextDecoder();
    let buffer = '', success = false;
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n'); buffer = lines.pop() || '';
      if (done && buffer.trim()) lines.push(buffer);
      for (const line of lines) {
        let event; try { event = JSON.parse(line); } catch { continue; }
        if (typeof event?.error === 'string') throw new Error(`Ollama could not download this model (${event.error.slice(0, 160)}).`);
        const status = String(event?.status || '');
        if (status === 'success') success = true;
        job.status = status.startsWith('pulling') ? 'Downloading' : status.startsWith('verifying') ? 'Verifying' : status.startsWith('writing') ? 'Finishing' : status ? status.slice(0, 60) : job.status;
        if (typeof event?.digest === 'string' && Number.isFinite(event?.total)) {
          layers.set(event.digest, { total: event.total, completed: Number.isFinite(event.completed) ? event.completed : 0 });
          job.total = [...layers.values()].reduce((sum, layer) => sum + layer.total, 0);
          progress(job, [...layers.values()].reduce((sum, layer) => sum + layer.completed, 0));
        }
      }
      if (done) break;
    }
    if (!success) throw new Error('The download did not finish. Start it again to resume.');
    finishJob(job);
    // A first text model is ready to use at once, as a first image model is.
    const workspace = getWorkspace();
    if (!readLocalConfig(workspace)) {
      const found = (await ollamaModels().catch(() => [])).find(model => model.id === job.id && !model.missing);
      if (found) { workspace.setting(SETTING, { runtime: 'ollama', model: job.id, vision: !!found.vision, ...(found.thinking && { thinking: true }) }); applyLocalConfig(workspace); }
    }
  } catch (error) { finishJob(job, error); }
}

/** Starts an Ollama download in the background. Only catalog models can be pulled. */
export async function localPullRoute(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!await requireUser(req, res)) return;
  const tag = req.body?.model;
  if (!isCatalogTag(tag)) return json(res, 400, { error: 'Only recommended models can be downloaded from here.' });
  try { await getJson(`${RUNTIMES.ollama.origin}/api/version`); }
  catch { return json(res, 503, { error: 'Ollama is not running on this computer. Install or start Ollama, then try again.' }); }
  if (busyJob('text')) return json(res, 409, { error: 'Another text model is downloading. Wait for it or cancel it first.' });
  const spec = LOCAL_TEXT_CATALOG.find(item => item.tag === tag);
  const job = startJob('text', tag, spec?.label || tag, Math.round((spec?.downloadGb || 0) * 1024 ** 3));
  void pullText(job);
  return json(res, 202, { downloads: downloadList() });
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
export const hasFiles = (spec, installed) => spec.files.every(file => installed[file.folder]?.some(name => name === file.filename || name.endsWith(`/${file.filename}`) || name.endsWith(`\\${file.filename}`)));

/* Image models installed from Hugging Face. Each keeps the profile read from
 * its model card; ComfyUI loads it through the workflow of its family. */
const CUSTOM_SETTING = 'localCustomModels';
export const CUSTOM_ID = /^hf:[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,96}\/[\w.()+\- ]{1,200}$/;
const validCustom = item => item && typeof item === 'object' && typeof item.id === 'string' && CUSTOM_ID.test(item.id) && item.kind === 'image'
  && comfyModel(item.family)?.kind === 'image' && isCheckpointName(item.filename) && typeof item.repo === 'string' && typeof item.label === 'string';
export const readCustomModels = (workspace = getWorkspace()) => {
  const value = workspace.setting(CUSTOM_SETTING);
  return (Array.isArray(value) ? value : []).filter(validCustom).slice(0, 100).map(item => ({
    id: item.id, kind: 'image', family: item.family, repo: item.repo.slice(0, 200), filename: item.filename, label: item.label.slice(0, 120),
    gb: Number.isFinite(item.gb) ? item.gb : null, license: typeof item.license === 'string' ? item.license.slice(0, 60) : '',
    profile: sanitizeProfile({ ...item.profile, family: item.family }, BUILTIN_PROFILES[item.family]),
  }));
};
export const customModel = (id, workspace = getWorkspace()) => typeof id === 'string' ? readCustomModels(workspace).find(item => item.id === id) : undefined;
export function saveCustomModel(entry, workspace = getWorkspace()) {
  const list = readCustomModels(workspace).filter(item => item.id !== entry.id);
  workspace.setting(CUSTOM_SETTING, [...list, entry].filter(validCustom));
  applyComfyConfig(workspace);
}
const customFiles = item => ({ id: item.id, kind: item.kind, label: item.label, files: [{ folder: 'checkpoints', filename: item.filename, gb: item.gb ?? 0 }] });

export const readComfyConfig = (workspace = getWorkspace()) => {
  const value = workspace.setting(COMFY_SETTING) || {};
  return {
    origin: COMFY_ORIGINS.includes(value.origin) ? value.origin : null,
    image: comfyModel(value.image)?.kind === 'image' || customModel(value.image, workspace) ? value.image : null,
    video: comfyModel(value.video)?.kind === 'video' ? value.video : null,
  };
};
/** Availability and the ComfyUI routes read these, as provider keys are read. */
export function applyComfyConfig(workspace = getWorkspace()) {
  const config = readComfyConfig(workspace);
  const set = (name, value) => { if (value) process.env[name] = value; else delete process.env[name]; };
  set('LOCAL_COMFY_ORIGIN', config.origin && (config.image || config.video) ? config.origin : null);
  const custom = customModel(config.image, workspace);
  set('LOCAL_IMAGE_WORKFLOW', custom ? custom.family : config.image);
  set('LOCAL_IMAGE_CHECKPOINT', custom?.filename);
  set('LOCAL_IMAGE_PROFILE', custom && JSON.stringify(custom.profile));
  set('LOCAL_VIDEO_WORKFLOW', config.video);
  return config;
}

const comfyDownloads = () => Object.fromEntries(downloadList().filter(job => job.type === 'comfy').map(job => [job.id, job]));

export async function comfyFolder(origin, folder) {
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

export async function downloadModel(job, spec, origin) {
  try {
    const comfy = await probeComfy();
    let done = 0;
    for (const file of spec.files) {
      if (hasFiles({ files: [file] }, comfy.installed)) { done += file.gb * 1024 ** 3; progress(job, done); continue; }
      const directory = await comfyFolder(origin, file.folder);
      const free = fs.statfsSync(directory);
      if (free.bavail * free.bsize < file.gb * 1024 ** 3 * 1.05) throw new Error(`Not enough free disk space for ${file.filename} (${file.gb} GB).`);
      const target = path.join(directory, file.filename), part = `${target}.part`;
      job.status = file.filename;
      const response = await fetch(file.url, { redirect: 'follow', signal: AbortSignal.any([job.controller.signal, AbortSignal.timeout(6 * 3600_000)]) });
      if (!response.ok || !response.body) throw new Error(`Hugging Face refused ${file.filename} (${response.status}).`);
      const base = done;
      const counter = new TransformStream({ transform(chunk, controller) { done += chunk.length; progress(job, done); controller.enqueue(chunk); } });
      try {
        await pipeline(Readable.fromWeb(response.body.pipeThrough(counter)), fs.createWriteStream(part, { mode: 0o644 }), { signal: job.controller.signal });
        fs.renameSync(part, target);
      } catch (error) { fs.rmSync(part, { force: true }); throw error; }
      done = base + fs.statSync(target).size; progress(job, done);
    }
    // A Hugging Face model is saved with the profile read from its card first.
    if (spec.afterDownload) { job.status = 'Reading the model card'; await spec.afterDownload(); }
    finishJob(job);
    // Like a downloaded text model, a first image or video model is ready to use at once.
    const workspace = getWorkspace(), current = readComfyConfig(workspace);
    if (!current[spec.kind]) { workspace.setting(COMFY_SETTING, { ...current, origin, [spec.kind]: spec.id }); applyComfyConfig(workspace); }
  } catch (error) { finishJob(job, error); }
}

/** Every folder ComfyUI reads for a kind, including legacy aliases such as unet. */
async function comfyFolders(origin, folder) {
  const data = await getJson(`${origin}/internal/folder_paths`);
  const flat = value => typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(flat) : [];
  const names = folder === 'diffusion_models' ? ['diffusion_models', 'unet'] : folder === 'text_encoders' ? ['text_encoders', 'clip'] : [folder];
  return [...new Set(names.flatMap(name => flat(data?.[name])))].filter(item => path.isAbsolute(item) && !/[\\/]output[\\/]/i.test(item));
}

/** Removes only the listed files of a catalog model, never other files. */
async function deleteComfyModel(spec, origin, workspace = getWorkspace()) {
  const shared = new Set([...COMFY_CATALOG, ...readCustomModels(workspace).map(customFiles)].filter(other => other.id !== spec.id).flatMap(other => other.files.map(file => file.filename)));
  // ComfyUI keeps loaded weights open; ask it to let go first.
  await fetch(`${origin}/free`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  let removed = 0;
  for (const file of spec.files) {
    if (shared.has(file.filename)) continue;
    for (const directory of await comfyFolders(origin, file.folder)) {
      const target = path.join(directory, file.filename);
      if (path.dirname(target) !== path.resolve(directory) || !fs.existsSync(target)) continue;
      try { fs.rmSync(target); removed++; }
      catch (error) {
        if (error?.code === 'EBUSY' || error?.code === 'EPERM') throw new Error('ComfyUI is still using this model. Restart ComfyUI, then delete it again.');
        throw error;
      }
    }
  }
  return removed;
}

/** The profiles the prompt director writes for: the selected image and video models. */
export function activeProfiles(workspace = getWorkspace()) {
  const config = readComfyConfig(workspace), custom = customModel(config.image, workspace);
  const image = custom ? custom.profile : config.image ? BUILTIN_PROFILES[config.image] : null;
  return { image: image && { ...image, label: custom?.label ?? image.label }, video: config.video ? BUILTIN_PROFILES[config.video] : null };
}

export async function localComfyRoute(req, res) {
  if (!await requireUser(req, res)) return;
  const workspace = getWorkspace();
  if (req.method === 'GET' && req.query?.profiles === '1') return json(res, 200, { profiles: activeProfiles(workspace) });
  if (req.method === 'GET') {
    const [machine, comfy] = await Promise.all([detectHardware(), probeComfy()]);
    const recommendation = recommendComfyModels(machine);
    const models = recommendation.models.map(model => ({ ...model, installed: comfy.running && hasFiles(model, comfy.installed) }));
    let diskFreeGb = null;
    if (comfy.running) try { diskFreeGb = freeGb(await comfyFolder(comfy.origin, 'checkpoints')); } catch { /* Older ComfyUI: no folder report. */ }
    const sdxlFit = recommendation.models.find(model => model.id === 'sdxl')?.fit ?? 'slow';
    const custom = readCustomModels(workspace).map(item => ({ ...item, fit: sdxlFit === 'recommended' ? 'fast' : sdxlFit, summary: describeProfile(item.profile),
      installed: comfy.running && hasFiles(customFiles(item), comfy.installed) }));
    return json(res, 200, { comfy, recommendation: { ...recommendation, models }, custom, config: readComfyConfig(workspace), downloads: comfyDownloads(), diskFreeGb });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  const { action, model: id, kind } = req.body || {};
  const comfy = await probeComfy();
  if (action === 'download') {
    const spec = comfyModel(id);
    if (!spec) return json(res, 400, { error: 'Only listed models can be downloaded from here.' });
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI first. Banana Studio saves models into the folders ComfyUI reports.' });
    if (busyJob('comfy')) return json(res, 409, { error: 'Another image or video model is downloading. Wait for it or cancel it first.' });
    const job = startJob('comfy', spec.id, spec.label, Math.round(spec.files.reduce((sum, file) => sum + file.gb, 0) * 1024 ** 3));
    void downloadModel(job, spec, comfy.origin);
    return json(res, 202, { downloads: comfyDownloads() });
  }
  if (action === 'select') {
    if (kind !== 'image' && kind !== 'video') return json(res, 400, { error: 'Choose image or video.' });
    const current = readComfyConfig(workspace);
    if (id == null) { workspace.setting(COMFY_SETTING, { ...current, [kind]: null }); return json(res, 200, { config: applyComfyConfig(workspace) }); }
    const custom = customModel(id, workspace), spec = custom ? customFiles(custom) : comfyModel(id);
    if (spec?.kind !== kind) return json(res, 400, { error: 'This model does not match the selected kind.' });
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI and try again.' });
    if (!hasFiles(spec, comfy.installed)) return json(res, 404, { error: `${spec.label} is not installed in ComfyUI. Download it first.` });
    workspace.setting(COMFY_SETTING, { ...current, origin: comfy.origin, [kind]: spec.id });
    return json(res, 200, { config: applyComfyConfig(workspace) });
  }
  return json(res, 400, { error: 'Unknown action.' });
}

/** One list of downloads for the whole app, with cancel, and removal of
 * installed models so disk space can be reclaimed from the same screen. */
export async function localDownloadsRoute(req, res) {
  if (!await requireUser(req, res)) return;
  if (req.method === 'GET') return json(res, 200, { downloads: downloadList() });
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  const { action, key, type, model } = req.body || {};
  if (action === 'cancel' || action === 'dismiss') {
    const job = typeof key === 'string' ? jobs.get(key) : undefined;
    if (!job) return json(res, 404, { error: 'This download is no longer listed.' });
    if (action === 'cancel' && job.state === 'downloading') job.controller.abort();
    if (action === 'dismiss' && job.state !== 'downloading') jobs.delete(job.key);
    return json(res, 200, { downloads: downloadList() });
  }
  if (action !== 'delete') return json(res, 400, { error: 'Unknown action.' });
  const workspace = getWorkspace();
  if (type === 'text') {
    if (typeof model !== 'string' || !model || model.length > 200 || /[\r\n\0]/.test(model)) return json(res, 400, { error: 'Choose a model.' });
    if (jobs.get(jobKey('text', model))?.state === 'downloading') return json(res, 409, { error: 'Cancel the download first.' });
    let installed;
    try { installed = await ollamaModels(); } catch { return json(res, 503, { error: 'Ollama is not running on this computer. Start it and try again.' }); }
    if (!installed.some(item => item.id === model)) return json(res, 404, { error: 'This model is not installed in Ollama.' });
    const response = await fetch(`${RUNTIMES.ollama.origin}/api/delete`, { method: 'DELETE', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!response?.ok) return json(res, 502, { error: 'Ollama could not delete this model.' });
    const config = readLocalConfig(workspace);
    if (config?.runtime === 'ollama' && config.model === model) { workspace.setting(SETTING, {}); applyLocalConfig(workspace); }
    jobs.delete(jobKey('text', model));
    return json(res, 200, { deleted: model });
  }
  if (type === 'comfy' && customModel(model, workspace)) {
    const custom = customModel(model, workspace), spec = customFiles(custom);
    if (jobs.get(jobKey('comfy', spec.id))?.state === 'downloading') return json(res, 409, { error: 'Cancel the download first.' });
    const comfy = await probeComfy();
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI and try again.' });
    const current = readComfyConfig(workspace);
    if (current.image === spec.id) workspace.setting(COMFY_SETTING, { ...current, image: null });
    // A file another listed model also uses stays; only this entry goes.
    try { await deleteComfyModel(spec, comfy.origin, workspace); } catch (error) { return json(res, 409, { error: error?.message || 'The model files could not be deleted.' }); }
    workspace.setting(CUSTOM_SETTING, readCustomModels(workspace).filter(item => item.id !== spec.id));
    applyComfyConfig(workspace);
    jobs.delete(jobKey('comfy', spec.id));
    return json(res, 200, { deleted: spec.id });
  }
  if (type === 'comfy') {
    const spec = comfyModel(model);
    if (!spec) return json(res, 400, { error: 'Only listed models can be deleted from here.' });
    if (jobs.get(jobKey('comfy', spec.id))?.state === 'downloading') return json(res, 409, { error: 'Cancel the download first.' });
    const comfy = await probeComfy();
    if (!comfy.running) return json(res, 503, { error: 'Start ComfyUI and try again.' });
    const current = readComfyConfig(workspace);
    if (current[spec.kind] === spec.id) { workspace.setting(COMFY_SETTING, { ...current, [spec.kind]: null }); applyComfyConfig(workspace); }
    let removed;
    try { removed = await deleteComfyModel(spec, comfy.origin); } catch (error) { return json(res, 409, { error: error?.message || 'The model files could not be deleted.' }); }
    if (!removed) return json(res, 404, { error: `${spec.label} is not installed in ComfyUI.` });
    jobs.delete(jobKey('comfy', spec.id));
    return json(res, 200, { deleted: spec.id });
  }
  return json(res, 400, { error: 'Choose a text or ComfyUI model.' });
}
