import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { getWorkspace } from './context.mjs';
import { requireUser } from './auth.mjs';
import { detectHardware } from './localModels.mjs';
import { TOOLS, engineEnv } from './systemTools.mjs';
import { busyJob, downloadList, finishJob, jobKey, jobs, progress, startJob } from './downloadJobs.mjs';

/** The engines behind the free local models. Banana Studio can install them
 * into its own data folder from their official releases, start and stop them,
 * or use a copy that is already installed on this computer. */

const SETTING = 'localRuntimes';
const WINDOWS = process.platform === 'win32', MAC = process.platform === 'darwin';
const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
const COMFY_PORTS = { managed: 8188, desktop: 8000 };
const GB = 1024 ** 3;

/** Fixed official release URLs; nothing here comes from a request. */
const RELEASES = {
  ollama: WINDOWS && process.arch === 'x64' ? { url: 'https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip', gb: 1.7 }
    : MAC ? { url: 'https://github.com/ollama/ollama/releases/latest/download/ollama-darwin.tgz', gb: 0.2 } : null,
  comfyui: WINDOWS && process.arch === 'x64' ? { url: 'https://github.com/comfyanonymous/ComfyUI/releases/latest/download/ComfyUI_windows_portable_nvidia.7z', gb: 2.1, needs: 'nvidia' } : null,
};
export const LABELS = { ollama: 'Ollama', comfyui: 'ComfyUI' };

const root = () => path.join(getWorkspace().directory, 'runtimes');
const exists = file => { try { return fs.statSync(file).isFile(); } catch { return false; } };
const readSettings = () => { const value = getWorkspace().setting(SETTING); return value && typeof value === 'object' ? value : {}; };
const saveSettings = (id, patch) => { const all = readSettings(); getWorkspace().setting(SETTING, { ...all, [id]: { ...all[id], ...patch } }); };

/* ---------- Finding installed copies ---------- */

const ollamaExe = name => WINDOWS ? `${name}.exe` : name;
/** Search a few levels deep, so a changed archive layout still works. */
function findFile(directory, test, depth = 3) {
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return null; }
  for (const entry of entries) if (entry.isFile() && test(path.join(directory, entry.name))) return path.join(directory, entry.name);
  if (depth > 0) for (const entry of entries) if (entry.isDirectory()) { const found = findFile(path.join(directory, entry.name), test, depth - 1); if (found) return found; }
  return null;
}
/** A ComfyUI portable folder: its own Python next to ComfyUI/main.py. */
export const isComfyFolder = folder => typeof folder === 'string' && path.isAbsolute(folder)
  && exists(path.join(folder, 'python_embeded', WINDOWS ? 'python.exe' : 'python')) && exists(path.join(folder, 'ComfyUI', 'main.py'));

function managedPath(id) {
  const directory = path.join(root(), id);
  if (id === 'ollama') return findFile(directory, file => path.basename(file) === ollamaExe('ollama'));
  const python = findFile(directory, file => path.basename(file) === (WINDOWS ? 'python.exe' : 'python') && path.basename(path.dirname(file)) === 'python_embeded');
  return python && isComfyFolder(path.dirname(path.dirname(python))) ? path.dirname(path.dirname(python)) : null;
}
function systemPath(id) {
  const local = process.env.LOCALAPPDATA;
  const candidates = id === 'ollama'
    ? [WINDOWS && local && path.join(local, 'Programs', 'Ollama', 'ollama.exe'), MAC && '/Applications/Ollama.app/Contents/Resources/ollama', !WINDOWS && '/usr/local/bin/ollama', !WINDOWS && '/opt/homebrew/bin/ollama']
    : [WINDOWS && local && path.join(local, 'Programs', '@comfyorgcomfyui-electron', 'ComfyUI.exe'), WINDOWS && local && path.join(local, 'Programs', 'ComfyUI', 'ComfyUI.exe'), MAC && '/Applications/ComfyUI.app'];
  return candidates.find(item => item && (item.endsWith('.app') ? fs.existsSync(item) : exists(item))) || null;
}
/** A ComfyUI portable folder people often unpack into their own folders. */
function findPortable() {
  if (!WINDOWS) return null;
  const home = process.env.USERPROFILE || os.homedir(), drive = (process.env.SystemDrive || 'C:') + path.sep;
  for (const base of [home, path.join(home, 'Desktop'), path.join(home, 'Downloads'), path.join(home, 'Documents'), drive]) {
    let entries;
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory() || !/comfy/i.test(entry.name)) continue;
      const folder = path.join(base, entry.name);
      if (isComfyFolder(folder)) return folder;
      // One level more, for an archive unpacked into a folder of the same name.
      try { for (const inner of fs.readdirSync(folder, { withFileTypes: true })) if (inner.isDirectory() && isComfyFolder(path.join(folder, inner.name))) return path.join(folder, inner.name); } catch { /* Unreadable. */ }
    }
  }
  return null;
}

/** Where this engine would start from, in order of preference. */
function locate(id) {
  const saved = readSettings()[id] || {};
  if (id === 'comfyui' && saved.source === 'folder' && isComfyFolder(saved.path)) return { source: 'folder', path: saved.path };
  const managed = managedPath(id);
  if (managed) return { source: 'managed', path: managed };
  const system = systemPath(id);
  if (system) return { source: id === 'comfyui' ? 'desktop' : 'system', path: system };
  const portable = id === 'comfyui' ? findPortable() : null;
  return portable ? { source: 'folder', path: portable } : null;
}

/* ---------- Running ---------- */

const ping = async url => { try { return (await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };
const comfyRunning = async () => (await Promise.all([ping(`http://127.0.0.1:${COMFY_PORTS.managed}/system_stats`), ping(`http://127.0.0.1:${COMFY_PORTS.desktop}/system_stats`)])).some(Boolean);
const isRunning = id => id === 'ollama' ? ping(`${OLLAMA_ORIGIN}/api/version`) : comfyRunning();

/** Processes this server started. Others are left alone. */
const children = new Map();
const state = { ollama: { phase: 'idle', error: '', log: [] }, comfyui: { phase: 'idle', error: '', log: [] } };
const remember = (id, chunk) => {
  // Drop terminal colour codes; keep plain text for error messages.
  const lines = String(chunk).replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).filter(line => line.trim());
  state[id].log.push(...lines.map(line => line.slice(0, 300)));
  if (state[id].log.length > 60) state[id].log.splice(0, state[id].log.length - 60);
};
/** Only lines that explain a failure, never routine startup output. */
const errorLines = id => state[id].log.filter(line => /error|exception|traceback|out of memory|failed|cannot|not found|denied/i.test(line) && !/\bINFO\b/.test(line)).slice(-3).join('\n');
const explain = (title, id) => [title, errorLines(id)].filter(Boolean).join('\n');

function killTree(child) {
  if (!child?.pid) return;
  // Synchronous, so it also works while this server exits. /T includes Ollama's model runners.
  if (WINDOWS) { try { execFileSync(TOOLS.taskkill, ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 }); } catch { /* Already gone. */ } }
  else try { child.kill('SIGTERM'); } catch { /* Already gone. */ }
}

async function waitUntilRunning(id, child, seconds) {
  for (let elapsed = 0; elapsed < seconds; elapsed += 1) {
    if (await isRunning(id)) return true;
    if (child && child.exitCode !== null) return false;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return isRunning(id);
}

export async function startRuntime(id) {
  if (state[id].phase === 'starting') return;
  if (await isRunning(id)) { state[id].phase = 'idle'; return; }
  const found = locate(id);
  if (!found) throw new Error(`${LABELS[id]} is not installed yet.`);
  state[id] = { phase: 'starting', error: '', log: [] };
  let child = null;
  try {
    if (found.source === 'desktop') {
      // ComfyUI Desktop is its own app with its own window.
      child = MAC ? spawn(TOOLS.open, ['-a', found.path], { stdio: 'ignore', env: engineEnv() }) : spawn(found.path, [], { detached: true, stdio: 'ignore', windowsHide: false, env: engineEnv() });
      child.unref(); child = null;
    } else {
      const command = id === 'ollama' ? [found.path, ['serve'], path.dirname(found.path)]
        : [path.join(found.path, 'python_embeded', WINDOWS ? 'python.exe' : 'python'), ['-s', path.join('ComfyUI', 'main.py'), ...(WINDOWS ? ['--windows-standalone-build'] : []), '--listen', '127.0.0.1', '--port', String(COMFY_PORTS.managed), '--disable-auto-launch'], found.path];
      child = spawn(command[0], command[1], { cwd: command[2], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        // An allowlisted environment: provider keys stay in this server.
        env: engineEnv(id === 'ollama' ? { OLLAMA_HOST: '127.0.0.1:11434' } : { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }) });
      children.set(id, child);
      child.stdout.on('data', chunk => remember(id, chunk));
      child.stderr.on('data', chunk => remember(id, chunk));
      child.on('error', error => remember(id, error.message));
      child.on('exit', () => {
        if (children.get(id) !== child) return;
        children.delete(id);
        if (state[id].phase !== 'stopping') { state[id].phase = 'crashed'; state[id].error = explain(`${LABELS[id]} closed. Press Try again to restart it.`, id); }
        else state[id].phase = 'idle';
      });
    }
    // ComfyUI loads PyTorch on first start, which can take a few minutes.
    if (!await waitUntilRunning(id, child, id === 'ollama' ? 30 : 240)) {
      killTree(child); children.delete(id);
      throw new Error(explain(`${LABELS[id]} did not start. Press Try again; if it keeps failing, restart this computer or reinstall the engine.`, id));
    }
    state[id].phase = 'idle';
  } catch (error) {
    state[id].phase = 'failed'; state[id].error = String(error?.message || error).slice(0, 600);
    throw error;
  }
}

export function stopRuntime(id) {
  const child = children.get(id);
  if (!child) return false;
  state[id].phase = 'stopping';
  killTree(child);
  return true;
}
export const stopAllRuntimes = () => { for (const id of children.keys()) stopRuntime(id); };

/** Engines set to start with Banana Studio, started in the background. */
export function autoStartRuntimes() {
  const settings = readSettings();
  for (const id of Object.keys(LABELS)) if (settings[id]?.autoStart && locate(id)) startRuntime(id).catch(() => {});
}

/* ---------- Installing ---------- */

const run = (file, args, signal) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, signal, maxBuffer: 4 * 1024 * 1024, timeout: 3600_000 }, error => error ? reject(error) : resolve());
});

async function install(job, id) {
  const release = RELEASES[id], base = root();
  const archive = path.join(base, `.${id}-download${path.extname(new URL(release.url).pathname)}`);
  const unpack = path.join(base, `.${id}-unpack`), target = path.join(base, id);
  try {
    fs.mkdirSync(base, { recursive: true });
    const free = fs.statfsSync(base);
    if (free.bavail * free.bsize < release.gb * GB * 4) throw new Error(`Not enough free disk space. ${LABELS[id]} needs about ${Math.ceil(release.gb * 4)} GB while installing.`);
    job.status = 'Downloading';
    const response = await fetch(release.url, { redirect: 'follow', signal: AbortSignal.any([job.controller.signal, AbortSignal.timeout(6 * 3600_000)]) });
    if (!response.ok || !response.body) throw new Error(`The ${LABELS[id]} download was refused (${response.status}).`);
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > 0) job.total = length;
    let done = 0;
    const counter = new TransformStream({ transform(chunk, controller) { done += chunk.length; progress(job, done); controller.enqueue(chunk); } });
    await pipeline(Readable.fromWeb(response.body.pipeThrough(counter)), fs.createWriteStream(archive), { signal: job.controller.signal });
    job.status = 'Unpacking (this takes a few minutes)'; job.bytesPerSecond = 0;
    fs.rmSync(unpack, { recursive: true, force: true }); fs.mkdirSync(unpack, { recursive: true });
    await run(TOOLS.tar, ['-xf', archive, '-C', unpack], job.controller.signal);
    stopRuntime(id);
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(unpack, target);
    if (!managedPath(id)) throw new Error(`The ${LABELS[id]} download did not contain the expected files.`);
    if (!WINDOWS) { const exe = managedPath(id); if (id === 'ollama' && exe) fs.chmodSync(exe, 0o755); }
    saveSettings(id, { autoStart: true, ...(id === 'comfyui' ? { source: 'managed', path: null } : {}) });
    finishJob(job);
    startRuntime(id).catch(() => {});
  } catch (error) {
    fs.rmSync(unpack, { recursive: true, force: true });
    finishJob(job, error);
  } finally { fs.rmSync(archive, { force: true }); }
}

/* ---------- Status and route ---------- */

async function runtimeStatus(id, machine) {
  const found = locate(id), running = await isRunning(id), current = state[id], saved = readSettings()[id] || {};
  const release = RELEASES[id];
  const installJob = jobs.get(jobKey('runtime', id));
  const nvidia = machine.gpus.some(gpu => gpu.vendor === 'nvidia');
  const canInstall = !!release && (release.needs !== 'nvidia' || nvidia);
  const status = installJob?.state === 'downloading' ? 'installing' : current.phase === 'starting' ? 'starting'
    : running ? 'running' : current.phase === 'crashed' || current.phase === 'failed' ? 'failed' : found ? 'stopped' : 'not-installed';
  return {
    id, label: LABELS[id], status, error: status === 'failed' ? current.error : '',
    source: found?.source ?? null, managedByApp: children.has(id), external: running && !children.has(id) && current.phase !== 'starting',
    canInstall, installGb: release?.gb ?? null, autoStart: !!saved.autoStart,
    folder: found?.source === 'folder' ? found.path : null,
    downloadPage: id === 'ollama' ? 'https://ollama.com/download' : 'https://www.comfy.org/download',
  };
}

export async function localRuntimesRoute(req, res) {
  if (!await requireUser(req, res)) return;
  if (req.method === 'GET') {
    const machine = await detectHardware();
    const [ollama, comfyui] = await Promise.all([runtimeStatus('ollama', machine), runtimeStatus('comfyui', machine)]);
    return res.status(200).json({ platform: process.platform, runtimes: { ollama, comfyui }, downloads: downloadList() });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { action, runtime: id, value } = req.body || {};
  if (!Object.hasOwn(LABELS, id)) return res.status(400).json({ error: 'Choose Ollama or ComfyUI.' });
  if (action === 'install') {
    const machine = await detectHardware();
    if (!(await runtimeStatus(id, machine)).canInstall) return res.status(400).json({ error: `${LABELS[id]} cannot be installed automatically on this computer. Use its download page instead.` });
    if (busyJob('runtime')) return res.status(409).json({ error: 'Another engine is installing. Wait for it or cancel it first.' });
    const job = startJob('runtime', id, LABELS[id], Math.round(RELEASES[id].gb * GB));
    void install(job, id);
    return res.status(202).json({ downloads: downloadList() });
  }
  if (action === 'start') {
    if (!locate(id)) return res.status(404).json({ error: `${LABELS[id]} is not installed yet.` });
    saveSettings(id, { autoStart: true });
    startRuntime(id).catch(() => {});
    return res.status(202).json({ ok: true });
  }
  if (action === 'stop') {
    saveSettings(id, { autoStart: false });
    if (!stopRuntime(id)) return res.status(409).json({ error: `${LABELS[id]} was started outside Banana Studio. Close it from its own window or tray icon.` });
    return res.status(200).json({ ok: true });
  }
  if (action === 'autostart') { saveSettings(id, { autoStart: value === true }); return res.status(200).json({ ok: true }); }
  if (action === 'folder' && id === 'comfyui') {
    if (value == null || value === '') { saveSettings(id, { source: null, path: null }); return res.status(200).json({ ok: true }); }
    const folder = typeof value === 'string' ? path.resolve(value.trim().replace(/^"|"$/g, '')) : '';
    if (!isComfyFolder(folder)) return res.status(400).json({ error: 'This folder is not a ComfyUI portable folder. Choose the folder that contains python_embeded and ComfyUI.' });
    saveSettings(id, { source: 'folder', path: folder, autoStart: true });
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}

export const _test = { locate, managedPath, findFile, root, state, homedir: os.homedir };
