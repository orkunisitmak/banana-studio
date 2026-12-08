import type { ComfyWorkflow } from './catalog.ts';

/** Base prompts for the local diffusion models. Small open models follow short,
 * concrete English descriptions best, so the app adds the model's quality cues
 * and negative prompt itself and the text model writes only the scene. */

const SDXL_QUALITY = 'highly detailed, sharp focus, balanced composition, natural lighting, high quality';
const SDXL_EDIT = 'seamless, matching the surrounding lighting, perspective, colors and texture';
const SDXL_NEGATIVE = 'lowres, worst quality, low quality, blurry, out of focus, jpeg artifacts, noisy, oversaturated, watermark, signature, username, logo, '
  + 'deformed, disfigured, bad anatomy, bad proportions, bad hands, extra fingers, missing fingers, fused fingers, extra limbs, '
  + 'mutated, cloned face, duplicate, cropped, out of frame, ugly';
const SDXL_EDIT_NEGATIVE = 'visible seams, hard edges, mismatched lighting, color mismatch, pasted look, border, frame';

/** Wan 2.2's reference negative prompt, in the language it was trained with. */
export const WAN_NEGATIVE = '色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，'
  + '多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走';

const join = (...parts: string[]) => parts.map(part => part.trim().replace(/[\s,.;]+$/, '')).filter(Boolean).join(', ');

/** FLUX schnell runs without classifier-free guidance, so it ignores a negative
 * prompt and reads plain sentences; it gets only the edit cue. */
export const localPositivePrompt = (workflow: ComfyWorkflow, prompt: string, edit = false): string => {
  if (workflow === 'wan22-5b') return prompt;
  if (workflow === 'flux-schnell') return edit ? `${prompt.trim().replace(/[.\s]+$/, '')}. Blend it seamlessly with the surrounding image.` : prompt;
  return join(prompt, edit ? SDXL_EDIT : '', SDXL_QUALITY);
};

export const localNegativePrompt = (workflow: ComfyWorkflow, edit = false): string =>
  workflow === 'wan22-5b' ? WAN_NEGATIVE : workflow === 'flux-schnell' ? '' : edit ? join(SDXL_NEGATIVE, SDXL_EDIT_NEGATIVE) : SDXL_NEGATIVE;

const LOCAL_IMAGE_FORM = `The image model runs on this computer (Stable Diffusion XL or FLUX). It reads about 60 English words and cannot follow long briefs, reference images, identities, numbered inputs or exact layouts.
Write ONE short English prompt of 25–60 words:
1. Open with the main subject and what it is doing, in one plain sentence.
2. Then add the setting, the framing (close-up, wide shot, overhead), the light and the colour palette.
3. End with the medium or style (photograph, 35mm film photo, 3D render, watercolor, flat vector illustration) only when the user asked for or implied one.
Use concrete, visible nouns and adjectives. Put the most important element first. Do not use negations ("no cars"); omit unwanted things instead. Do not add quality words such as "masterpiece", "8k" or "best quality"; the app adds them.
These models draw lettering poorly: keep requested visible text to at most three short words in quotes, and otherwise do not ask for text, logos or captions.
Never mention people from reference photos by name or label, image numbers, @ tags, aspect ratios, resolutions, model names or settings.`;

const LOCAL_EDIT_FORM = `The user selected an area of an existing image. The local model repaints only that area, guided by this text.
Write ONE short English description (8–30 words) of what should appear inside the selected area, as if describing that part of a photo: the object, its material, colour and light so it matches the surroundings. Do not describe the rest of the image, give instructions ("replace", "change", "remove") or mention the selection.
To remove something, describe what should be there instead (for example "empty wooden table surface" or "clear blue sky").`;

export const buildLocalImagePromptGuide = (task: 'enhance' | 'brainstorm' | 'variation', count = 1, edit = false): string => {
  if (task === 'brainstorm') return `Prepare exactly ${count} different image prompts for a local image model.
${LOCAL_IMAGE_FORM}
Each prompt is a complete, independent image. Keep the user's subject and requirements, and vary the composition, viewpoint, setting, light or style where the brief leaves room. A different colour alone is not a new idea.
Return only a valid JSON array of exactly ${count} nonempty strings, no commentary.`;
  return `${task === 'variation' ? 'Write one different execution of the same concept' : 'Rewrite the user\'s draft'} as a prompt for a local image model. Keep the user's subject, medium and requirements; add only details that make the picture clearer.
${edit ? LOCAL_EDIT_FORM : LOCAL_IMAGE_FORM}
Return only the finished prompt, without quotes or commentary.`;
};

export const buildLocalVideoPromptGuide = (duration: number, hasStartFrame: boolean): string => `Rewrite the user's draft as a prompt for Wan 2.2, a video model running on this computer that makes a ${duration}-second clip.
${hasStartFrame ? 'The clip starts from the attached first frame. Do not redescribe its contents in detail; describe what moves and how the camera moves from that frame.' : 'No image is attached; describe the opening shot and then the motion.'}
Write ONE English paragraph of 40–90 words in this order:
1. Subject and setting in one sentence.
2. The motion: one main action that fits ${duration} seconds, with concrete verbs (walks slowly toward the camera, hair moves in the wind, steam rises).
3. The camera: one movement (static shot, slow push-in, pan left, tracking shot, orbit) and the framing.
4. Light, colour and atmosphere, and the style (realistic footage, anime, 3D animation) when relevant.
Keep a single continuous shot with no cuts. Avoid dialogue, on-screen text, many people, fast complex choreography and several separate events; the model handles one clear action best. Do not mention durations, frame rates, resolutions, model names or @ tags.
Return only the finished prompt, without quotes or commentary.`;
