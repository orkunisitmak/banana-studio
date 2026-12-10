import type { DiffusionProfile } from './profiles.ts';
export { WAN_NEGATIVE } from './profiles.ts';

/** Base prompts for the local diffusion models. The prompt director writes
 * only the scene; the app adds each model's trigger words, quality cues and
 * negative prompt from its profile. */

const SDXL_EDIT = 'seamless, matching the surrounding lighting, perspective, colors and texture';
const SDXL_EDIT_NEGATIVE = 'visible seams, hard edges, mismatched lighting, color mismatch, pasted look, border, frame';

const join = (...parts: string[]) => parts.map(part => part.trim().replace(/[\s,.;]+$/, '')).filter(Boolean).join(', ');
/** Skips cues the director already wrote, so they are not doubled. */
const missing = (prompt: string, cue: string) => !!cue.trim() && !prompt.toLowerCase().includes(cue.trim().toLowerCase().split(',')[0].trim());

/** FLUX schnell runs without classifier-free guidance, so it ignores a negative
 * prompt and reads plain sentences; it gets only the edit cue. */
export const localPositivePrompt = (profile: DiffusionProfile, prompt: string, edit = false): string => {
  if (profile.family === 'wan22-5b') return prompt;
  if (profile.family === 'flux-schnell') return edit ? `${prompt.trim().replace(/[.\s]+$/, '')}. Blend it seamlessly with the surrounding image.` : prompt;
  const triggers = profile.triggers.filter(trigger => missing(prompt, trigger));
  return join(...triggers, missing(prompt, profile.prefix) ? profile.prefix : '', prompt, edit ? SDXL_EDIT : '', missing(prompt, profile.suffix) ? profile.suffix : '');
};

export const localNegativePrompt = (profile: DiffusionProfile, edit = false): string =>
  profile.family === 'flux-schnell' ? '' : profile.family === 'sdxl' && edit ? join(profile.negative, SDXL_EDIT_NEGATIVE) : profile.negative;
