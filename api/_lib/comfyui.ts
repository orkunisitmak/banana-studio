import { randomInt } from 'node:crypto';
import { comfyModel, localDiffusionPrompt, LOCAL_IMAGE_SIZES, type ComfyWorkflow } from '../../src/lib/localModels/catalog.js';
import { localNegativePrompt, localPositivePrompt } from '../../src/lib/localModels/prompts.js';
import { releaseTextModel } from './localGpu.js';
import { BUILTIN_PROFILES, sanitizeProfile, type DiffusionProfile } from '../../src/lib/localModels/profiles.js';

/** ComfyUI on this computer: the manual/portable install (8188) or ComfyUI
 * Desktop (8000). A saved setting can only pick one of these loopback origins. */
export const COMFY_ORIGINS = ['http://127.0.0.1:8188', 'http://127.0.0.1:8000'] as const;
export const comfyOrigin = (value = process.env.LOCAL_COMFY_ORIGIN): string | null =>
  process.env.BANANA_RUNTIME === 'local' && COMFY_ORIGINS.includes(value as typeof COMFY_ORIGINS[number]) ? value as string : null;
export const comfyWorkflow = (kind: 'image' | 'video'): ComfyWorkflow | null => {
  const id = kind === 'image' ? process.env.LOCAL_IMAGE_WORKFLOW : process.env.LOCAL_VIDEO_WORKFLOW;
  return comfyModel(id)?.kind === kind ? id as ComfyWorkflow : null;
};
/** A checkpoint file name in ComfyUI's checkpoints folder: no folders, only safetensors. */
export const isCheckpointName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && /^[\w.()+\- ]+\.safetensors$/.test(value) && !value.startsWith('.');
/** The selected local image model: a catalog model, or a Hugging Face
 * checkpoint of a supported family with the profile read from its card. */
export function comfyImageTarget(): { workflow: ComfyWorkflow; checkpoint: string; profile: DiffusionProfile } | null {
  const workflow = comfyWorkflow('image');
  if (!workflow) return null;
  const custom = isCheckpointName(process.env.LOCAL_IMAGE_CHECKPOINT) ? process.env.LOCAL_IMAGE_CHECKPOINT : null;
  let profile = BUILTIN_PROFILES[workflow];
  if (custom && process.env.LOCAL_IMAGE_PROFILE) {
    try { profile = sanitizeProfile({ ...JSON.parse(process.env.LOCAL_IMAGE_PROFILE), family: workflow }, BUILTIN_PROFILES[workflow]); } catch { /* Built-in profile. */ }
  }
  return { workflow, checkpoint: custom ?? comfyModel(workflow)!.files[0].filename, profile };
}

type Node = { class_type: string; inputs: Record<string, unknown> };
export type ComfyGraph = Record<string, Node>;
export interface ComfyFileRef { filename: string; subfolder: string; type: string }

export class ComfyError extends Error {
  readonly status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

const request = async (origin: string, path: string, init: RequestInit & { timeout?: number } = {}) => {
  const { timeout = 15_000, ...rest } = init;
  try {
    return await fetch(origin + path, { redirect: 'error', ...rest, signal: rest.signal ?? AbortSignal.timeout(timeout) });
  } catch (error) {
    if ((error as Error)?.name === 'TimeoutError' || (error as Error)?.name === 'AbortError') throw error;
    throw new ComfyError('ComfyUI is not running on this computer. Start ComfyUI and try again.', 503);
  }
};

export async function uploadComfyImage(origin: string, png: Buffer, name: string): Promise<string> {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), name);
  form.append('overwrite', 'true');
  form.append('type', 'input');
  const response = await request(origin, '/upload/image', { method: 'POST', body: form, timeout: 60_000 });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.name !== 'string') throw new ComfyError('ComfyUI did not accept the source image.');
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

/** Queue a workflow. ComfyUI validates the whole graph first, so a missing
 * model file or node is reported here before any work starts. */
export async function queueComfyPrompt(origin: string, graph: ComfyGraph): Promise<string> {
  // A card too small for both: the text model leaves before the image model loads.
  await releaseTextModel();
  const response = await request(origin, '/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: graph, client_id: 'banana-studio' }) });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.prompt_id !== 'string') {
    const details = JSON.stringify(data?.node_errors ?? data?.error ?? '');
    if (/value_not_in_list|not in list/i.test(details)) throw new ComfyError('A model file is missing in ComfyUI. Open AI settings → Local models and download it again.', 409);
    if (/class_type|not found|does not exist/i.test(details)) throw new ComfyError('ComfyUI is missing a required node. Update ComfyUI to the latest version.', 409);
    throw new ComfyError('ComfyUI rejected the workflow. Update ComfyUI and check its console for details.', 502);
  }
  return data.prompt_id;
}

export type ComfyState = { state: 'pending' | 'running' } | { state: 'failed'; error: string } | { state: 'done'; files: ComfyFileRef[] };

export async function readComfyPrompt(origin: string, id: string): Promise<ComfyState> {
  if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new ComfyError('Invalid ComfyUI task.', 400);
  const history = await (await request(origin, `/history/${id}`)).json().catch(() => null);
  const entry = history?.[id];
  if (entry) {
    if (entry.status?.status_str === 'error') {
      const message = entry.status?.messages?.find?.((item: unknown[]) => item?.[0] === 'execution_error')?.[1]?.exception_message;
      const text = typeof message === 'string' ? message : '';
      return { state: 'failed', error: /out of memory|OOM|allocate/i.test(text)
        ? 'ComfyUI ran out of graphics memory. Choose a smaller size or a lighter model.'
        : `ComfyUI could not finish${text ? `: ${text.slice(0, 200)}` : '.'}` };
    }
    const files: ComfyFileRef[] = [];
    for (const output of Object.values(entry.outputs ?? {}) as Record<string, unknown>[]) {
      for (const value of Object.values(output)) {
        if (!Array.isArray(value)) continue;
        for (const file of value) if (typeof file?.filename === 'string' && file.type === 'output') files.push({ filename: file.filename, subfolder: String(file.subfolder ?? ''), type: 'output' });
      }
    }
    if (entry.status?.completed !== false && files.length) return { state: 'done', files };
    if (entry.status?.completed) return { state: 'failed', error: 'ComfyUI finished without an output file.' };
  }
  const queue = await (await request(origin, '/queue')).json().catch(() => null);
  const running = Array.isArray(queue?.queue_running) && queue.queue_running.some((item: unknown[]) => item?.[1] === id);
  const pending = Array.isArray(queue?.queue_pending) && queue.queue_pending.some((item: unknown[]) => item?.[1] === id);
  if (running) return { state: 'running' };
  if (pending) return { state: 'pending' };
  // Neither queued nor in history: ComfyUI restarted and forgot the task.
  return entry ? { state: 'running' } : { state: 'failed', error: 'ComfyUI no longer has this task. It may have been restarted. Generate again.' };
}

export async function readComfyFile(origin: string, file: ComfyFileRef, limit: number): Promise<Buffer> {
  const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder, type: file.type });
  const response = await request(origin, `/view?${query}`, { timeout: 120_000 });
  if (!response.ok || !response.body) throw new ComfyError('The ComfyUI output could not be read.');
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) throw new ComfyError('The ComfyUI output exceeds the size limit.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks, total);
}

const seed = () => randomInt(0, 2 ** 47);

export interface ImageGraphInput { workflow: ComfyWorkflow; prompt: string; aspectRatio: string; init?: { image: string; width: number; height: number; shrink?: number; blur?: number };
  checkpoint?: string; profile?: DiffusionProfile }
export function buildImageGraph({ workflow, prompt, aspectRatio, init, checkpoint, profile = BUILTIN_PROFILES[workflow] }: ImageGraphInput): ComfyGraph {
  const spec = comfyModel(workflow);
  if (spec?.kind !== 'image') throw new ComfyError('Unsupported local image model.', 400);
  const flux = workflow === 'flux-schnell';
  const [width, height] = init ? [init.width, init.height] : LOCAL_IMAGE_SIZES[aspectRatio] ?? LOCAL_IMAGE_SIZES['1:1'];
  const graph: ComfyGraph = {
    ckpt: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: isCheckpointName(checkpoint) ? checkpoint : spec.files[0].filename } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: localPositivePrompt(profile, localDiffusionPrompt(prompt), !!init), clip: ['ckpt', 1] } },
    negative: { class_type: 'CLIPTextEncode', inputs: { text: localNegativePrompt(profile, !!init), clip: ['ckpt', 1] } },
  };
  let latent: [string, number];
  if (init) {
    // Transparent pixels in the uploaded source become the inpaint mask. It is
    // shrunk and blurred so changes fade out before the selection edge, and
    // Differential Diffusion turns that gradient into a gradual change: new
    // content blends in instead of sitting in a box.
    const shrink = Math.max(0, Math.min(64, Math.round(init.shrink ?? 0))), blur = Math.max(1, Math.min(31, Math.round(init.blur ?? 1)));
    graph.source = { class_type: 'LoadImage', inputs: { image: init.image } };
    graph.shrunk = { class_type: 'GrowMask', inputs: { mask: ['source', 1], expand: -shrink, tapered_corners: true } };
    graph.maskImage = { class_type: 'MaskToImage', inputs: { mask: ['shrunk', 0] } };
    graph.maskBlur = { class_type: 'ImageBlur', inputs: { image: ['maskImage', 0], blur_radius: blur, sigma: Math.max(0.1, Math.min(10, Math.round(blur / 3 * 10) / 10)) } };
    graph.softMask = { class_type: 'ImageToMask', inputs: { image: ['maskBlur', 0], channel: 'red' } };
    graph.blend = { class_type: 'DifferentialDiffusion', inputs: { model: ['ckpt', 0] } };
    graph.encoded = { class_type: 'VAEEncode', inputs: { pixels: ['source', 0], vae: ['ckpt', 2] } };
    graph.masked = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['encoded', 0], mask: ['softMask', 0] } };
    latent = ['masked', 0];
  } else {
    graph.latent = { class_type: flux ? 'EmptySD3LatentImage' : 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } };
    latent = ['latent', 0];
  }
  graph.sampler = { class_type: 'KSampler', inputs: { model: init ? ['blend', 0] : ['ckpt', 0], positive: ['positive', 0], negative: ['negative', 0], latent_image: latent, seed: seed(),
    steps: profile.steps, cfg: profile.cfg, sampler_name: profile.sampler, scheduler: profile.scheduler,
    denoise: init ? 0.9 : 1 } };
  graph.decoded = { class_type: 'VAEDecode', inputs: { samples: ['sampler', 0], vae: ['ckpt', 2] } };
  graph.save = { class_type: 'SaveImage', inputs: { images: ['decoded', 0], filename_prefix: 'banana-studio/image' } };
  return graph;
}

export interface VideoGraphInput { prompt: string; width: number; height: number; frames: number; fps: number; startImage?: string }
export function buildVideoGraph({ prompt, width, height, frames, fps, startImage }: VideoGraphInput): ComfyGraph {
  const spec = comfyModel('wan22-5b')!;
  const file = (folder: string) => spec.files.find(item => item.folder === folder)!.filename;
  return {
    unet: { class_type: 'UNETLoader', inputs: { unet_name: file('diffusion_models'), weight_dtype: 'default' } },
    clip: { class_type: 'CLIPLoader', inputs: { clip_name: file('text_encoders'), type: 'wan', device: 'default' } },
    vae: { class_type: 'VAELoader', inputs: { vae_name: file('vae') } },
    sampling: { class_type: 'ModelSamplingSD3', inputs: { model: ['unet', 0], shift: 8 } },
    positive: { class_type: 'CLIPTextEncode', inputs: { text: localDiffusionPrompt(prompt), clip: ['clip', 0] } },
    negative: { class_type: 'CLIPTextEncode', inputs: { text: localNegativePrompt(BUILTIN_PROFILES['wan22-5b']), clip: ['clip', 0] } },
    ...(startImage ? { start: { class_type: 'LoadImage', inputs: { image: startImage } } } : {}),
    latent: { class_type: 'Wan22ImageToVideoLatent', inputs: { vae: ['vae', 0], width, height, length: frames, batch_size: 1, ...(startImage ? { start_image: ['start', 0] } : {}) } },
    sampler: { class_type: 'KSampler', inputs: { model: ['sampling', 0], positive: ['positive', 0], negative: ['negative', 0], latent_image: ['latent', 0],
      seed: seed(), steps: 20, cfg: 5, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1 } },
    decoded: { class_type: 'VAEDecode', inputs: { samples: ['sampler', 0], vae: ['vae', 0] } },
    video: { class_type: 'CreateVideo', inputs: { images: ['decoded', 0], fps } },
    save: { class_type: 'SaveVideo', inputs: { video: ['video', 0], filename_prefix: 'banana-studio/video', format: 'mp4', codec: 'h264' } },
  };
}

/** Wait for a short image job; the image job queue owns the overall deadline. */
export async function waitForComfyFile(origin: string, id: string, signal: AbortSignal): Promise<ComfyFileRef> {
  for (;;) {
    signal.throwIfAborted();
    const state = await readComfyPrompt(origin, id);
    if (state.state === 'done') return state.files[0];
    if (state.state === 'failed') throw new ComfyError(state.error);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
