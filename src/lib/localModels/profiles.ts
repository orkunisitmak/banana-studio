import type { ComfyWorkflow } from './catalog.ts';

/** How one local diffusion model wants to be prompted and sampled. Built-in
 * models ship with a profile. A model installed from Hugging Face gets one
 * from its name and tags, refined by the local text model reading its model
 * card. The prompt director and the ComfyUI graph both read it. */
export type PromptStyle = 'natural' | 'tags';
export type ProfileSource = 'builtin' | 'card' | 'defaults';
export interface DiffusionProfile {
  family: ComfyWorkflow;
  label: string;
  style: PromptStyle;
  /** Words (natural style) or tags (tag style) the prompt should have. */
  length: [number, number];
  /** Added before the written prompt, such as Pony's score tags. */
  prefix: string;
  /** Quality cues added after the written prompt. */
  suffix: string;
  negative: string;
  /** Activation words from the model card, placed first. */
  triggers: string[];
  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
  /** One or two sentences for the director: what the model is good at. */
  notes: string;
  source: ProfileSource;
}

/** KSampler names ComfyUI accepts. A model card or a text model can only pick from these. */
export const SAMPLERS = ['euler', 'euler_ancestral', 'heun', 'dpm_2', 'dpm_2_ancestral', 'lms', 'dpmpp_2s_ancestral', 'dpmpp_sde', 'dpmpp_2m', 'dpmpp_2m_sde',
  'dpmpp_3m_sde', 'ddim', 'uni_pc', 'lcm', 'res_multistep'] as const;
export const SCHEDULERS = ['normal', 'karras', 'exponential', 'sgm_uniform', 'simple', 'beta'] as const;

const SDXL_QUALITY = 'highly detailed, sharp focus, balanced composition, natural lighting, high quality';
export const SDXL_NEGATIVE = 'lowres, worst quality, low quality, blurry, out of focus, jpeg artifacts, noisy, oversaturated, watermark, signature, username, logo, '
  + 'deformed, disfigured, bad anatomy, bad proportions, bad hands, extra fingers, missing fingers, fused fingers, extra limbs, '
  + 'mutated, cloned face, duplicate, cropped, out of frame, ugly';
const TAG_NEGATIVE = 'lowres, worst quality, low quality, normal quality, bad anatomy, bad hands, extra digits, fewer digits, missing fingers, '
  + 'cropped, jpeg artifacts, signature, watermark, username, text, error, blurry';
/** Wan 2.2's reference negative prompt, in the language it was trained with. */
export const WAN_NEGATIVE = '色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，'
  + '多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走';

export const BUILTIN_PROFILES: Record<ComfyWorkflow, DiffusionProfile> = {
  sdxl: { family: 'sdxl', label: 'Stable Diffusion XL', style: 'natural', length: [45, 75], prefix: '', suffix: SDXL_QUALITY, negative: SDXL_NEGATIVE, triggers: [],
    steps: 25, cfg: 6, sampler: 'dpmpp_2m', scheduler: 'karras', source: 'builtin',
    notes: 'General model. Reads about 60 words; the first words weigh most. Weak at lettering and exact counts.' },
  'flux-schnell': { family: 'flux-schnell', label: 'FLUX.1 schnell', style: 'natural', length: [50, 95], prefix: '', suffix: '', negative: '', triggers: [],
    steps: 4, cfg: 1, sampler: 'euler', scheduler: 'simple', source: 'builtin',
    notes: 'Follows full sentences closely, including spatial layout and up to a few words of visible text. Ignores negative prompts.' },
  'wan22-5b': { family: 'wan22-5b', label: 'Wan 2.2 5B', style: 'natural', length: [40, 90], prefix: '', suffix: '', negative: WAN_NEGATIVE, triggers: [],
    steps: 20, cfg: 5, sampler: 'uni_pc', scheduler: 'simple', source: 'builtin',
    notes: 'Video model. Handles one clear action and one camera move per clip.' },
};

const oneLine = (value: unknown, limit: number) => typeof value === 'string'
  ? value.replace(/[<>{}\r\n\t\0]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : '';
const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? Math.round(number * 10) / 10 : fallback;
};
const lengthFor = (style: PromptStyle, family: ComfyWorkflow): [number, number] => style === 'tags' ? [28, 45] : BUILTIN_PROFILES[family].length;

/** Accepts only known families, ComfyUI sampler names and bounded values, so a
 * stored or model-written profile can never inject arbitrary graph inputs. */
export function sanitizeProfile(value: unknown, fallback: DiffusionProfile = BUILTIN_PROFILES.sdxl): DiffusionProfile {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const family = Object.hasOwn(BUILTIN_PROFILES, raw.family as string) ? raw.family as ComfyWorkflow : fallback.family;
  const base = family === fallback.family ? fallback : BUILTIN_PROFILES[family];
  const style: PromptStyle = raw.style === 'tags' || raw.style === 'natural' ? raw.style : base.style;
  const triggers = Array.isArray(raw.triggers) ? raw.triggers.map(item => oneLine(item, 40)).filter(Boolean).slice(0, 5) : base.triggers;
  return {
    family, style, triggers,
    label: oneLine(raw.label, 80) || base.label,
    length: style === base.style ? base.length : lengthFor(style, family),
    prefix: typeof raw.prefix === 'string' ? oneLine(raw.prefix, 200) : base.prefix,
    suffix: typeof raw.suffix === 'string' ? oneLine(raw.suffix, 200) : base.suffix,
    negative: typeof raw.negative === 'string' ? oneLine(raw.negative, 700) : base.negative,
    steps: Math.round(clamp(raw.steps, 1, 60, base.steps)),
    cfg: clamp(raw.cfg, 1, 12, base.cfg),
    sampler: SAMPLERS.includes(raw.sampler as typeof SAMPLERS[number]) ? raw.sampler as string : base.sampler,
    scheduler: SCHEDULERS.includes(raw.scheduler as typeof SCHEDULERS[number]) ? raw.scheduler as string : base.scheduler,
    notes: oneLine(raw.notes, 300) || base.notes,
    source: raw.source === 'card' || raw.source === 'defaults' || raw.source === 'builtin' ? raw.source : base.source,
  };
}

export interface ModelFacts { repo: string; file: string; tags: string[] }

/** A first profile from the repository name, file name and tags. Distilled
 * models need few steps and low guidance; anime models read booru tags. */
export function heuristicProfile({ repo, file, tags }: ModelFacts): DiffusionProfile {
  // The model's own name decides; free-form tags such as "anime" are only
  // trusted when they name a base model, since general models list many styles.
  const own = `${repo} ${file}`.toLowerCase();
  const lineage = tags.filter(tag => tag.startsWith('base_model:')).join(' ').toLowerCase();
  const family = `${own} ${lineage}`;
  const name = oneLine(repo.split('/').pop()?.replace(/[-_]+/g, ' '), 80) || 'Hugging Face model';
  const profile: DiffusionProfile = { ...BUILTIN_PROFILES.sdxl, label: name, source: 'defaults' };
  if (/\bpony\b|pony[-_ ]?(diffusion|xl|realism)/.test(family)) Object.assign(profile, {
    style: 'tags', length: lengthFor('tags', 'sdxl'), prefix: 'score_9, score_8_up, score_7_up', suffix: '', negative: `score_6, score_5, score_4, ${TAG_NEGATIVE}`,
    notes: 'Pony-based model. Reads booru-style tags; score tags set the quality.' });
  else if (/illustrious|noob ?ai|animagine/.test(family) || /anime|manga|booru/.test(own)) Object.assign(profile, {
    style: 'tags', length: lengthFor('tags', 'sdxl'), prefix: 'masterpiece, best quality, very aesthetic, absurdres', suffix: '', negative: TAG_NEGATIVE,
    notes: 'Anime model. Reads booru-style tags; character, outfit, pose and framing tags steer it best.' });
  else if (/photo|realis|juggernaut|realvis|cinematic|portrait/.test(own)) Object.assign(profile, {
    suffix: 'photograph, natural skin texture, detailed, sharp focus', notes: 'Photorealistic model. Describe it like a photographer: subject, light, lens and setting.' });
  // Few-step distillations, by name first. Guidance above 2 burns their images.
  const speed = /lightning|hyper|\bdmd2?\b|\blcm\b|turbo/.test(own) ? own : `${own} ${tags.join(' ').toLowerCase()}`;
  if (/lightning|hyper[-_ ]?sd|hyper\b/.test(speed)) Object.assign(profile, { steps: 6, cfg: 1.5, sampler: 'euler', scheduler: 'sgm_uniform' });
  else if (/\bdmd2?\b/.test(speed)) Object.assign(profile, { steps: 6, cfg: 1, sampler: 'lcm', scheduler: 'sgm_uniform' });
  else if (/\blcm\b/.test(speed)) Object.assign(profile, { steps: 6, cfg: 1.5, sampler: 'lcm', scheduler: 'sgm_uniform' });
  else if (/turbo/.test(speed)) Object.assign(profile, { steps: 6, cfg: 2, sampler: 'dpmpp_sde', scheduler: 'karras' });
  return profile;
}

/** The scheduler a sampler is normally paired with, when a card names only the sampler. */
const pairedScheduler = (sampler: string) => sampler.startsWith('dpmpp') ? 'karras' : sampler === 'lcm' ? 'sgm_uniform' : sampler === 'uni_pc' || sampler === 'res_multistep' ? 'simple' : 'normal';
/** Prompt words a card shows that are not activation words. */
const COMMON_WORDS = /^(?:\d+(?:girl|boy|other)s?|solo|masterpiece|best quality|high quality|high score|great score|absurdres|very aesthetic|highres|score_\d(?:_up)?|ultra detailed|photorealistic|realistic|8k|4k|character name|from which series|.*(?:name|series|prompt)$)$/i;

/** The JSON the local text model fills in after reading a model card. An
 * empty string or 0 means the card does not say. */
export const CARD_SCHEMA = {
  type: 'object',
  properties: {
    style: { type: 'string', enum: ['natural', 'tags', ''] },
    steps: { type: 'integer' },
    cfg: { type: 'number' },
    sampler: { type: 'string', enum: [...SAMPLERS, ''] },
    scheduler: { type: 'string', enum: [...SCHEDULERS, ''] },
    positivePrefix: { type: 'string' },
    negative: { type: 'string' },
    triggerWords: { type: 'array', items: { type: 'string' } },
    strengths: { type: 'string' },
  },
  required: ['style', 'steps', 'cfg', 'sampler', 'scheduler', 'positivePrefix', 'negative', 'triggerWords', 'strengths'],
} as const;

export const CARD_INSTRUCTION = `You read model cards for Stable Diffusion XL checkpoints and extract the creator's own recommended settings for ComfyUI.
Return the JSON object only. Fill a field only when the card states it; otherwise use "" or 0 or [].
- style: "tags" when the card's example prompts are comma-separated booru tags (1girl, solo, ...), "natural" when they are sentences.
- steps, cfg: the recommended sampling steps and CFG scale. Use the middle of a stated range.
- sampler, scheduler: the recommended sampler as ComfyUI names. "DPM++ 2M Karras" is dpmpp_2m with karras; "Euler a" is euler_ancestral; "DPM++ SDE Karras" is dpmpp_sde with karras.
- positivePrefix: quality tags the card says to put at the start of every prompt (for example "score_9, score_8_up"). Not a full example prompt.
- negative: the recommended negative prompt, if any.
- triggerWords: activation words the card says every prompt needs. Not ordinary words.
- strengths: one short English sentence on what the model is best at, from the card.
Ignore marketing, licences, links and image galleries.`;

/** Readable card text for a small model: no images, HTML, links or tables. */
export const cardText = (markdown: string, limit = 9000): string => markdown
  .replace(/^---[\s\S]*?\n---\n/, '')
  .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\[([^\]]*)]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S+/g, ' ')
  .replace(/^\s*\|.*\|\s*$/gm, line => line.length > 300 ? '' : line)
  .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, limit);

/** Merges what the text model read from the card over the first profile.
 * Each value passes the same bounds as any stored profile. */
export function mergeCardProfile(base: DiffusionProfile, card: unknown, source = ''): DiffusionProfile {
  const raw = (card && typeof card === 'object' ? card : {}) as Record<string, unknown>;
  const style = raw.style === 'tags' || raw.style === 'natural' ? raw.style : base.style;
  const negative = oneLine(raw.negative, 700);
  const prefix = oneLine(raw.positivePrefix, 200);
  const strengths = oneLine(raw.strengths, 200);
  // Activation words must be written in a card that talks about triggers;
  // example-prompt words such as "1girl" or "masterpiece" are not triggers.
  const text = source.toLowerCase(), mentionsTriggers = !source || /trigger|activation|keyword/.test(text);
  const triggers = mentionsTriggers && Array.isArray(raw.triggerWords) ? raw.triggerWords.map(item => oneLine(item, 40))
    .filter(item => item && item.split(' ').length <= 3 && !COMMON_WORDS.test(item) && (!source || text.includes(item.toLowerCase()))).slice(0, 5) : [];
  const sampler = SAMPLERS.includes(raw.sampler as typeof SAMPLERS[number]) ? raw.sampler as string : '';
  // A scheduler belongs to its sampler: a lone scheduler is not mixed with a guessed sampler.
  const scheduler = sampler ? (SCHEDULERS.includes(raw.scheduler as typeof SCHEDULERS[number]) ? raw.scheduler as string : pairedScheduler(sampler)) : base.scheduler;
  const read = Number(raw.steps) > 0 || Number(raw.cfg) > 0 || !!sampler || !!negative || !!prefix || triggers.length > 0;
  return sanitizeProfile({
    ...base, style,
    length: style === base.style ? base.length : lengthFor(style, base.family),
    prefix: prefix || base.prefix,
    // A tag model's quality cues live in its prefix; natural models keep theirs.
    suffix: style === 'tags' ? '' : base.suffix,
    negative: negative || base.negative,
    triggers: triggers.length ? triggers : base.triggers,
    steps: Number(raw.steps) > 0 ? raw.steps : base.steps,
    cfg: Number(raw.cfg) > 0 ? raw.cfg : base.cfg,
    sampler: sampler || base.sampler,
    scheduler,
    notes: strengths ? `${strengths[0].toUpperCase()}${strengths.slice(1).replace(/[.\s]*$/, '.')}${style === 'tags' ? ' Reads booru-style tags.' : ''}` : base.notes,
    source: read ? 'card' : base.source,
  }, base);
}

/** Short, human summary for the settings list. */
export const describeProfile = (profile: DiffusionProfile): string =>
  `${profile.style === 'tags' ? 'Tag prompts' : 'Sentence prompts'} · ${profile.steps} steps · CFG ${profile.cfg} · ${profile.sampler}${profile.scheduler !== 'normal' ? ` ${profile.scheduler}` : ''}`
  + (profile.triggers.length ? ` · trigger: ${profile.triggers.join(', ')}` : '');
