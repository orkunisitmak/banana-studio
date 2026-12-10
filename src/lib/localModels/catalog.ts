/** Hardware-aware recommendations for free local text models. Pure logic,
 * shared by the desktop server (detection) and the settings panel. */

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
export interface LocalGpu { name: string; vendor: GpuVendor; vramGb: number | null }
export interface LocalHardware {
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  ramGb: number;
  gpus: LocalGpu[];
}
export type LocalRuntime = 'ollama' | 'lmstudio';
export interface LocalTextModelSpec {
  /** Ollama library tag; LM Studio users search for `search`. */
  tag: string;
  label: string;
  search: string;
  vision: boolean;
  downloadGb: number;
  /** Memory needed to keep weights and a working context loaded (Q4). */
  memoryGb: number;
  /** Relative directing quality, 1 (basic) to 6 (best). */
  quality: number;
  /** One line on what it is good for, shown in the download list. */
  description: string;
}

/** The text model is the prompt director: it writes every prompt for the
 * local image and video models, so instruction following matters most. */
export const LOCAL_TEXT_CATALOG: readonly LocalTextModelSpec[] = [
  { tag: 'qwen3.5:2b', label: 'Qwen3.5 2B', search: 'qwen3.5-2b', vision: true, downloadGb: 2.7, memoryGb: 4, quality: 1, description: 'Smallest useful director. Fine for short prompt touch-ups on modest hardware.' },
  { tag: 'qwen3.5:4b', label: 'Qwen3.5 4B', search: 'qwen3.5-4b', vision: true, downloadGb: 3.3, memoryGb: 5, quality: 2, description: 'Light and quick. Follows the prompt rules well and reads reference images.' },
  { tag: 'qwen3-vl:8b-instruct', label: 'Qwen3-VL 8B', search: 'qwen3-vl-8b-instruct', vision: true, downloadGb: 6.2, memoryGb: 7.5, quality: 3, description: 'Strong prompt writer with very good image understanding for edits and first frames.' },
  { tag: 'qwen3.5:9b', label: 'Qwen3.5 9B', search: 'qwen3.5-9b', vision: true, downloadGb: 6.6, memoryGb: 8.5, quality: 4, description: 'Careful, creative director. Richer Brainstorm ideas and tag prompts.' },
  { tag: 'gemma4:12b', label: 'Gemma 4 12B', search: 'gemma-4-12b', vision: true, downloadGb: 7.7, memoryGb: 10, quality: 4, description: 'Detailed, natural writing and good scene descriptions. Reads images.' },
  { tag: 'qwen3.5:27b', label: 'Qwen3.5 27B', search: 'qwen3.5-27b', vision: true, downloadGb: 17, memoryGb: 20, quality: 5, description: 'Near hosted-model quality as director. Needs a large graphics card.' },
  { tag: 'gemma4:31b', label: 'Gemma 4 31B', search: 'gemma-4-31b', vision: true, downloadGb: 19, memoryGb: 23, quality: 5, description: 'Top-tier writing and reasoning about scenes. Workstation graphics cards.' },
  { tag: 'qwen3.5:122b', label: 'Qwen3.5 122B', search: 'qwen3.5-122b', vision: true, downloadGb: 81, memoryGb: 88, quality: 6, description: 'Best local quality. Workstation-class memory only.' },
];
export const isCatalogTag = (tag: unknown): tag is string => LOCAL_TEXT_CATALOG.some(model => model.tag === tag);

export type Accelerator = 'gpu' | 'unified' | 'cpu';
export interface MemoryBudget {
  accelerator: Accelerator;
  /** Memory a model can use at full speed. */
  fastGb: number;
  /** Memory usable with partial CPU offload (slower but works). */
  maxGb: number;
  summary: string;
}

const round = (value: number) => Math.round(value * 10) / 10;

export function memoryBudget(hardware: LocalHardware): MemoryBudget {
  const ram = Math.max(0, hardware.ramGb);
  if (hardware.platform === 'darwin' && hardware.arch === 'arm64') {
    // macOS lets the GPU wire roughly two thirds of unified memory by default.
    const fast = round(ram * 0.65);
    return { accelerator: 'unified', fastGb: fast, maxGb: fast, summary: `Apple Silicon · ${ram} GB unified memory` };
  }
  const discrete = hardware.gpus
    .filter(gpu => (gpu.vendor === 'nvidia' || gpu.vendor === 'amd') && (gpu.vramGb ?? 0) >= 4)
    .sort((a, b) => (b.vramGb ?? 0) - (a.vramGb ?? 0))[0];
  if (discrete) {
    const vram = discrete.vramGb as number;
    const fast = round(vram - 0.5);
    return { accelerator: 'gpu', fastGb: fast, maxGb: round(fast + ram * 0.4), summary: `${discrete.name} · ${vram} GB VRAM · ${ram} GB RAM` };
  }
  // CPU only: models run from system memory. Keep room for the OS and app.
  const usable = round(Math.max(0, ram * 0.5));
  return { accelerator: 'cpu', fastGb: Math.min(usable, 6), maxGb: usable, summary: `No supported GPU found · ${hardware.cpuCores} CPU cores · ${ram} GB RAM` };
}

export type ModelFit = 'recommended' | 'fast' | 'slow' | 'too-large';
export interface RatedModel extends LocalTextModelSpec { fit: ModelFit }
export interface Recommendation { budget: MemoryBudget; recommended: string | null; models: RatedModel[] }

export function recommendTextModels(hardware: LocalHardware): Recommendation {
  const budget = memoryBudget(hardware);
  const rated: RatedModel[] = LOCAL_TEXT_CATALOG.map(model => ({
    ...model,
    fit: model.memoryGb <= budget.fastGb ? 'fast' : model.memoryGb <= budget.maxGb ? 'slow' : 'too-large',
  }));
  // Prefer the best model that runs at full speed and reads reference images;
  // fall back to the best text-only model, then to the smallest that still fits.
  const pick = [...rated].filter(model => model.fit === 'fast' && model.vision).sort((a, b) => b.quality - a.quality)[0]
    ?? [...rated].filter(model => model.fit === 'fast').sort((a, b) => b.quality - a.quality)[0]
    ?? [...rated].filter(model => model.fit === 'slow').sort((a, b) => a.memoryGb - b.memoryGb)[0];
  if (pick) pick.fit = 'recommended';
  return { budget, recommended: pick?.tag ?? null, models: rated };
}

/* ComfyUI image and video models. Every file comes from a fixed Hugging Face
 * URL and lands in the ComfyUI models folder that ComfyUI itself reports. */
export type ComfyFolder = 'checkpoints' | 'diffusion_models' | 'text_encoders' | 'vae';
export interface ComfyFile { folder: ComfyFolder; filename: string; url: string; gb: number }
export type ComfyWorkflow = 'sdxl' | 'flux-schnell' | 'wan22-5b';
export interface ComfyModelSpec {
  id: ComfyWorkflow;
  kind: 'image' | 'video';
  label: string;
  license: string;
  description: string;
  files: ComfyFile[];
  /** VRAM (or Apple unified memory) for comfortable speed. */
  memoryGb: number;
  /** Below this the model does not run usefully, even with offload. */
  minimumGb: number;
  quality: number;
}
const HF = 'https://huggingface.co/';
export const COMFY_CATALOG: readonly ComfyModelSpec[] = [
  { id: 'sdxl', kind: 'image', label: 'Stable Diffusion XL', license: 'CreativeML Open RAIL++-M', quality: 3, memoryGb: 8, minimumGb: 4,
    description: 'Reliable all-rounder. Text-to-image and area edits at about 1 megapixel.',
    files: [{ folder: 'checkpoints', filename: 'sd_xl_base_1.0.safetensors', url: `${HF}stabilityai/stable-diffusion-xl-base-1.0/resolve/main/sd_xl_base_1.0.safetensors`, gb: 6.9 }] },
  { id: 'flux-schnell', kind: 'image', label: 'FLUX.1 schnell', license: 'Apache 2.0', quality: 5, memoryGb: 12, minimumGb: 8,
    description: 'Sharper detail and much better prompt following, including short visible text. Four steps per image.',
    files: [{ folder: 'checkpoints', filename: 'flux1-schnell-fp8.safetensors', url: `${HF}Comfy-Org/flux1-schnell/resolve/main/flux1-schnell-fp8.safetensors`, gb: 17.2 }] },
  { id: 'wan22-5b', kind: 'video', label: 'Wan 2.2 5B', license: 'Apache 2.0', quality: 4, memoryGb: 12, minimumGb: 8,
    description: 'Text-to-video and image-to-video, 2–5 second clips at 480p or 720p, 24 fps.',
    files: [
      { folder: 'diffusion_models', filename: 'wan2.2_ti2v_5B_fp16.safetensors', url: `${HF}Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors`, gb: 10 },
      { folder: 'text_encoders', filename: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', url: `${HF}Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors`, gb: 6.7 },
      { folder: 'vae', filename: 'wan2.2_vae.safetensors', url: `${HF}Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors`, gb: 1.4 },
    ] },
];
export const comfyModel = (id: unknown): ComfyModelSpec | undefined => COMFY_CATALOG.find(model => model.id === id);

export interface RatedComfyModel extends ComfyModelSpec { fit: ModelFit }
export interface ComfyRecommendation { image: string | null; video: string | null; models: RatedComfyModel[] }

/** Diffusion needs a GPU; ComfyUI offloads weights to RAM when VRAM is short. */
export function recommendComfyModels(hardware: LocalHardware): ComfyRecommendation {
  const budget = memoryBudget(hardware);
  const rated: RatedComfyModel[] = COMFY_CATALOG.map(model => {
    let fit: ModelFit;
    if (budget.accelerator === 'cpu') fit = model.kind === 'image' && model.minimumGb <= 4 ? 'slow' : 'too-large';
    else if (budget.fastGb >= model.memoryGb - 0.5) fit = 'fast';
    else if (budget.fastGb >= model.minimumGb - 0.5 && budget.maxGb >= model.memoryGb + 8) fit = 'slow';
    else fit = budget.fastGb >= model.minimumGb - 0.5 && model.kind === 'image' ? 'slow' : 'too-large';
    return { ...model, fit };
  });
  const pick = (kind: 'image' | 'video') => {
    const choice = rated.filter(model => model.kind === kind && model.fit === 'fast').sort((a, b) => b.quality - a.quality)[0]
      ?? rated.filter(model => model.kind === kind && model.fit === 'slow').sort((a, b) => a.memoryGb - b.memoryGb)[0];
    if (choice) choice.fit = 'recommended';
    return choice?.id ?? null;
  };
  return { image: pick('image'), video: pick('video'), models: rated };
}

/** About one megapixel, multiples of 64, per supported aspect ratio. */
export const LOCAL_IMAGE_SIZES: Record<string, [number, number]> = {
  '1:1': [1024, 1024], '4:3': [1152, 896], '3:4': [896, 1152], '16:9': [1344, 768], '9:16': [768, 1344],
};
/** Wan 2.2 5B sizes (multiples of 32) for 480p and its native 720p. */
export const LOCAL_VIDEO_SIZES: Record<'480p' | '720p', Record<'16:9' | '9:16' | '1:1', [number, number]>> = {
  '480p': { '16:9': [832, 480], '9:16': [480, 832], '1:1': [640, 640] },
  '720p': { '16:9': [1280, 704], '9:16': [704, 1280], '1:1': [960, 960] },
};
export const LOCAL_VIDEO_DURATIONS = [2, 3, 4, 5] as const;
export const LOCAL_VIDEO_FPS = 24;
/** Wan needs 4n+1 frames. */
export const localVideoFrames = (seconds: number) => Math.round(seconds * LOCAL_VIDEO_FPS / 4) * 4 + 1;

/** Diffusion text encoders read a short description. Drop the reference
 * mention syntax and keep the opening of a long prepared brief. */
export const localDiffusionPrompt = (prompt: string, limit = 1500): string => {
  const clean = prompt.replace(/@(?:IMAGE|VIDEO|AUDIO|image|video|audio)_?\d+/g, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return (end > limit / 2 ? cut.slice(0, end + 1) : cut).trim();
};

export const vendorFromName = (name: string): GpuVendor => {
  const value = name.toLowerCase();
  if (/nvidia|geforce|rtx|quadro|tesla/.test(value)) return 'nvidia';
  if (/amd|radeon/.test(value)) return 'amd';
  if (/intel|iris|uhd|arc/.test(value)) return 'intel';
  if (/apple/.test(value)) return 'apple';
  return 'other';
};

/** Builds that always reason before answering and ignore Ollama's think:false.
 * Every Qwen3-VL tag without "instruct" is one (qwen3-vl:8b is the 8b-thinking
 * file), so it can spend the whole output limit thinking and write nothing. */
export const alwaysThinks = (model: string): boolean =>
  /-thinking(?:[-:]|$)/i.test(model) || (/^qwen3-vl(?::|$)/i.test(model) && !/instruct/i.test(model));
/** The same model without reasoning, when one is known. */
export function instructBuild(model: string): string | null {
  const match = model.match(/^qwen3-vl(?::(?:latest|(\d+b)(?:-a\d+b)?(?:-[\w.]+)?))?$/i);
  if (!match || /instruct/i.test(model)) return null;
  const size = (match[1] || '8b').toLowerCase();
  return size === '30b' ? 'qwen3-vl:30b-a3b-instruct' : `qwen3-vl:${size}-instruct`;
}

/** A graphics card too small to hold the text model and the image model at
 * once. They then take turns: each unloads the other before it runs, so
 * neither spills onto the processor. */
export const sharesGraphicsMemory = (hardware: LocalHardware): boolean => memoryBudget(hardware).accelerator === 'gpu' && memoryBudget(hardware).fastGb < 15.5;

/** Reasoning models wrap their scratch work in think tags; keep only the answer. */
export const stripThinking = (text: string): string => text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/** Recover a JSON value when a small model adds prose or code fences around it. */
export const extractJson = (text: string): string => {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.search(/[[{]/);
  if (start < 0) return body;
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  return end > start ? body.slice(start, end + 1) : body;
};
