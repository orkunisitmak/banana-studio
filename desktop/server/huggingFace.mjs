import { requireUser } from './auth.mjs';
import { getWorkspace } from './context.mjs';
import { RUNTIMES, comfyFolder, customModel, detectHardware, downloadModel, hasFiles, probeComfy, pullText, readCustomModels, readLocalConfig, saveCustomModel } from './localModels.mjs';
import { postLocalChat } from './localText.mjs';
import { busyJob, downloadList, startJob } from './downloadJobs.mjs';
import { isCheckpointName } from '../../api/_lib/comfyui.ts';
import { extractJson, memoryBudget, recommendComfyModels, stripThinking } from '../../src/lib/localModels/catalog.ts';
import { CARD_INSTRUCTION, CARD_SCHEMA, cardText, heuristicProfile, mergeCardProfile } from '../../src/lib/localModels/profiles.ts';

/* Hugging Face model browser. Lists text models (GGUF, downloaded by Ollama)
 * and Stable Diffusion XL family checkpoints (single safetensors files saved
 * into ComfyUI). Requests go only to huggingface.co; gated, adult and adapter
 * repositories are left out, and only safetensors and GGUF files install. */

const HF = 'https://huggingface.co';
export const REPO = /^[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,96}$/;
const QUANT = /^[A-Za-z0-9_.-]{1,40}$/;
const BLOCKED = new Set(['nsfw', 'not-for-all-audiences', 'lora', 'controlnet', 'ip-adapter', 't2i-adapter', 'sentence-similarity', 'feature-extraction',
  'text-to-speech', 'automatic-speech-recognition', 'text-ranking', 'embeddings']);
const json = (res, status, value) => res.status(status).json(value);
const gb = bytes => Math.round(bytes / 1024 ** 3 * 10) / 10;

const cache = new Map();
/** Hugging Face API JSON, cached for ten minutes and size-limited. */
async function hf(pathname, { text = false, limit = 4_000_000 } = {}) {
  const url = HF + pathname, hit = cache.get(url);
  if (hit && Date.now() - hit.at < 600_000) return hit.value;
  const response = await fetch(url, { headers: { Accept: text ? 'text/plain' : 'application/json' }, signal: AbortSignal.timeout(15_000) });
  if (response.status === 401 || response.status === 403) throw Object.assign(new Error('This model needs a Hugging Face account and licence approval.'), { status: 403 });
  if (response.status === 404) throw Object.assign(new Error('This model is no longer on Hugging Face.'), { status: 404 });
  if (!response.ok) throw Object.assign(new Error(`Hugging Face did not answer (${response.status}). Try again.`), { status: 502 });
  const body = await response.text();
  if (body.length > limit) throw Object.assign(new Error('Hugging Face sent an unexpectedly large answer.'), { status: 502 });
  const value = text ? body : JSON.parse(body);
  cache.set(url, { at: Date.now(), value });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return value;
}

const license = tags => (tags.find(tag => tag.startsWith('license:')) ?? '').slice(8);
const allowed = model => typeof model?.id === 'string' && REPO.test(model.id) && model.gated === false && Array.isArray(model.tags)
  && !model.tags.some(tag => BLOCKED.has(tag) || tag.startsWith('base_model:adapter:'));
const listing = (filter, query, extra = '') => `/api/models?${new URLSearchParams({ filter, sort: 'downloads', limit: '40', ...(query && { search: query }) })}${extra}`
  + '&expand[]=gated&expand[]=downloads&expand[]=likes&expand[]=tags&expand[]=pipeline_tag&expand[]=lastModified';

/* ---------- Text: GGUF files that Ollama pulls as hf.co/<repo>:<quant> ---------- */

const QUANT_IN_NAME = /[-_.]((?:UD-)?(?:IQ\d_[A-Z]+|Q\d_K(?:_[A-Z]+)?|Q\d_\d|BF16|F16|MXFP4))\.gguf$/i;
/** Root GGUF files grouped by quantization. Split files and projector files are not models. */
export function ggufQuants(files) {
  const quants = new Map();
  for (const file of files) {
    if (file?.type !== 'file' || typeof file.path !== 'string' || file.path.includes('/') || !/\.gguf$/i.test(file.path)) continue;
    if (/mmproj|-\d{5}-of-\d{5}/i.test(file.path)) continue;
    const quant = file.path.match(QUANT_IN_NAME)?.[1];
    if (quant && Number(file.size) > 0 && !quants.has(quant.toUpperCase())) quants.set(quant.toUpperCase(), { quant: quant.toUpperCase(), file: file.path, gb: gb(file.size) });
  }
  return [...quants.values()].sort((a, b) => a.gb - b.gb);
}
/** Memory to load a quantization with the director's 16K context, then the fit. */
export function rateQuants(quants, budget) {
  const rated = quants.map(item => {
    const need = Math.round((item.gb * 1.1 + 1.2) * 10) / 10;
    return { ...item, memoryGb: need, fit: need <= budget.fastGb ? 'fast' : need <= budget.maxGb ? 'slow' : 'too-large' };
  });
  // The largest quantization up to 8 bits that runs at full speed; Q4_K_M when it fits.
  const usable = rated.filter(item => item.fit === 'fast' && !/^(BF16|F16)$/.test(item.quant));
  const suggested = usable.find(item => item.quant === 'Q4_K_M' && usable.at(-1).gb < item.gb * 1.6) ?? usable.at(-1)
    ?? rated.filter(item => item.fit === 'slow').at(0);
  return { quants: rated, suggested: suggested?.quant ?? null };
}

async function textDetails(repo, budget) {
  const files = await hf(`/api/models/${repo}/tree/main`);
  const vision = Array.isArray(files) && files.some(file => /mmproj/i.test(String(file?.path)));
  const { quants, suggested } = rateQuants(ggufQuants(Array.isArray(files) ? files : []), budget);
  return { vision, quants, suggested };
}

/* ---------- Images: Stable Diffusion XL family single-file checkpoints ---------- */

const NOT_CHECKPOINT = /refiner|inpaint|vae|lora|controlnet|adapter|unet|text_?encoder|ema[-_]?only|clip/i;
/** Root safetensors files of full SDXL checkpoint size (weights, text encoders and VAE together). */
export function sdxlCheckpoints(files) {
  return files.filter(file => file?.type === 'file' && typeof file.path === 'string' && !file.path.includes('/') && isCheckpointName(file.path)
    && !NOT_CHECKPOINT.test(file.path) && !/nsfw/i.test(file.path) && Number(file.size) >= 3 * 1024 ** 3 && Number(file.size) <= 8 * 1024 ** 3)
    .map(file => ({ file: file.path, gb: gb(file.size) }))
    // Safe-for-work variants first, then half precision: same quality, smaller download.
    .sort((a, b) => Number(/sfw/i.test(b.file)) - Number(/sfw/i.test(a.file)) || Number(/fp16|half/i.test(b.file)) - Number(/fp16|half/i.test(a.file)) || a.gb - b.gb);
}
async function imageDetails(repo) {
  const files = await hf(`/api/models/${repo}/tree/main`);
  return sdxlCheckpoints(Array.isArray(files) ? files : []);
}

const summary = (model, extra) => ({ repo: model.id, name: model.id.split('/')[1], author: model.id.split('/')[0], downloads: model.downloads ?? 0, likes: model.likes ?? 0,
  license: license(model.tags), updated: model.lastModified ?? null, ...extra });

export async function searchModels(kind, query) {
  const q = typeof query === 'string' ? query.replace(/[^\w .\-/]/g, ' ').trim().slice(0, 80) : '';
  const machine = await detectHardware();
  if (kind === 'text') {
    const budget = memoryBudget(machine);
    const models = (await hf(listing('gguf', q))).filter(allowed)
      .filter(model => !model.pipeline_tag || ['text-generation', 'image-text-to-text', 'any-to-any'].includes(model.pipeline_tag)).slice(0, 14);
    const rows = await Promise.all(models.map(async model => {
      try { const details = await textDetails(model.id, budget); return details.quants.length ? summary(model, details) : null; } catch { return null; }
    }));
    return rows.filter(Boolean);
  }
  const sdxl = recommendComfyModels(machine).models.find(model => model.id === 'sdxl')?.fit ?? 'slow';
  const models = (await hf(listing('stable-diffusion-xl', q, '&pipeline_tag=text-to-image'))).filter(allowed).slice(0, 16);
  const rows = await Promise.all(models.map(async model => {
    try { const files = await imageDetails(model.id); return files.length ? summary(model, { files, family: 'sdxl', fit: sdxl === 'recommended' ? 'fast' : sdxl }) : null; } catch { return null; }
  }));
  return rows.filter(Boolean);
}

/* ---------- Install ---------- */

/** The text model reads the model card and fills in the creator's settings.
 * Without a text model, or when it fails, the name-based profile stays. */
export async function readCardProfile(facts, readme, signal = AbortSignal.timeout(180_000)) {
  const base = heuristicProfile(facts), config = readLocalConfig(), text = cardText(readme || '');
  if (!config || text.length < 80) return base;
  try {
    const result = await postLocalChat(config, { system: CARD_INSTRUCTION, content: [{ type: 'text', text: `MODEL: ${facts.repo}\nFILE: ${facts.file}\n\nMODEL CARD:\n${text}` }],
      schema: CARD_SCHEMA, options: { temperature: 0 } }, signal);
    return mergeCardProfile(base, JSON.parse(extractJson(stripThinking(result.text))), text);
  } catch { return base; }
}

async function installText(repo, quant) {
  if (!REPO.test(repo) || !QUANT.test(quant)) return [400, { error: 'Choose a model and a size.' }];
  const machine = await detectHardware();
  let details;
  try { details = await textDetails(repo, memoryBudget(machine)); } catch (error) { return [error.status ?? 502, { error: error.message }]; }
  const choice = details.quants.find(item => item.quant === quant.toUpperCase());
  if (!choice) return [404, { error: 'This size is not in the repository.' }];
  try { const response = await fetch(`${RUNTIMES.ollama.origin}/api/version`, { signal: AbortSignal.timeout(2500) }); if (!response.ok) throw new Error(); }
  catch { return [503, { error: 'Start the text engine (Ollama) first.' }]; }
  if (busyJob('text')) return [409, { error: 'Another text model is downloading. Wait for it or cancel it first.' }];
  const name = `hf.co/${repo}:${choice.quant}`;
  const job = startJob('text', name, `${repo.split('/')[1]} · ${choice.quant}`, Math.round(choice.gb * 1024 ** 3));
  void pullText(job);
  return [202, { downloads: downloadList() }];
}

async function installImage(repo, file) {
  if (!REPO.test(repo) || !isCheckpointName(file)) return [400, { error: 'Choose a model file.' }];
  let files, meta, readme = '';
  try { [files, meta] = await Promise.all([imageDetails(repo), hf(`/api/models/${repo}`)]); } catch (error) { return [error.status ?? 502, { error: error.message }]; }
  if (!allowed({ ...meta, gated: meta?.gated ?? false })) return [403, { error: 'This model cannot be installed from here.' }];
  const choice = files.find(item => item.file === file);
  if (!choice) return [404, { error: 'This file is not a supported checkpoint.' }];
  const comfy = await probeComfy();
  if (!comfy.running) return [503, { error: 'Start the image engine (ComfyUI) first. Banana Studio saves models into the folders it reports.' }];
  if (busyJob('comfy')) return [409, { error: 'Another image or video model is downloading. Wait for it or cancel it first.' }];
  try { readme = await hf(`/${repo}/raw/main/README.md`, { text: true, limit: 200_000 }); } catch { /* No card: the name-based profile is used. */ }
  const id = `hf:${repo}/${file}`, label = repo.split('/')[1].replace(/[-_]+/g, ' ');
  const tags = Array.isArray(meta?.tags) ? meta.tags.filter(tag => typeof tag === 'string') : [];
  const spec = {
    id, kind: 'image', label,
    files: [{ folder: 'checkpoints', filename: file, url: `${HF}/${repo}/resolve/main/${encodeURIComponent(file)}`, gb: choice.gb }],
    afterDownload: async () => {
      const profile = await readCardProfile({ repo, file, tags }, readme);
      saveCustomModel({ id, kind: 'image', family: 'sdxl', repo, filename: file, label, gb: choice.gb, license: license(tags), profile: { ...profile, label } });
    },
  };
  // Already in ComfyUI (for example the same file from another source): only record it.
  if (hasFiles(spec, comfy.installed)) { await spec.afterDownload(); return [200, { installed: id }]; }
  await comfyFolder(comfy.origin, 'checkpoints');
  const job = startJob('comfy', id, label, Math.round(choice.gb * 1024 ** 3));
  void downloadModel(job, spec, comfy.origin);
  return [202, { downloads: downloadList() }];
}

/** Reads the model card again, for a model installed before a text model was ready. */
async function reprofile(id) {
  const workspace = getWorkspace(), item = customModel(id, workspace);
  if (!item) return [404, { error: 'This model is not installed from Hugging Face.' }];
  if (!readLocalConfig()) return [409, { error: 'Choose a local text model first; it reads the model card.' }];
  let readme = '', tags = [];
  try { [readme, tags] = await Promise.all([hf(`/${item.repo}/raw/main/README.md`, { text: true, limit: 200_000 }), hf(`/api/models/${item.repo}`).then(meta => meta?.tags ?? [])]); }
  catch (error) { return [error.status ?? 502, { error: error.message }]; }
  const profile = await readCardProfile({ repo: item.repo, file: item.filename, tags }, readme);
  saveCustomModel({ ...item, profile: { ...profile, label: item.label } }, workspace);
  return [200, { profile }];
}

export async function localHubRoute(req, res) {
  if (!await requireUser(req, res)) return;
  try {
    if (req.method === 'GET') {
      const kind = req.query?.kind === 'image' ? 'image' : 'text';
      return json(res, 200, { kind, results: await searchModels(kind, req.query?.q), installed: readCustomModels().map(item => item.id) });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
    const { action, repo, quant, file, model } = req.body || {};
    const [status, body] = action === 'install-text' ? await installText(repo, quant)
      : action === 'install-image' ? await installImage(repo, file)
      : action === 'reprofile' ? await reprofile(model)
      : [400, { error: 'Unknown action.' }];
    return json(res, status, body);
  } catch (error) {
    return json(res, error?.status ?? 502, { error: error?.status ? error.message : 'Hugging Face could not be reached. Check the internet connection and try again.' });
  }
}

/** Tests clear the response cache between cases. */
export const clearHubCache = () => cache.clear();
