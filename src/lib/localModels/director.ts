import type { DiffusionProfile } from './profiles.ts';

/** The prompt director: the local text model writes every prompt for the
 * local image and video models. Each guide is built from the active model's
 * profile (sentences or tags, length, what the model is good at), and each
 * answer is checked and rewritten once when it misses the brief's form. */

export type DirectorTask = 'enhance' | 'brainstorm' | 'variation';

const ROLE = (profile: DiffusionProfile, kind: 'image' | 'video') =>
  `You are the prompt director for ${profile.label}, a ${kind} model running on this computer. You turn the user's idea, in any language, into the exact prompt this model understands best.
About this model: ${profile.notes}`;

const SHARED_RULES = `Never mention people from reference photos by name or label, image numbers, @ tags, aspect ratios, resolutions, model names or settings.
Do not use negations ("no cars"); leave unwanted things out instead.`;

/* A short draft is a starting point, not the whole picture: the director keeps
 * every stated requirement and decides everything left open, so the image
 * model gets a specific scene instead of a few generic words. */
const DIRECTING = `Direct the picture like an art director. Keep everything the user asked for, unchanged. Then decide everything they left open so the picture is specific: the subject's look, clothing and expression, the exact place and the objects around, time of day and weather, the framing and camera angle, the light, the colour palette and the mood. Choose details that fit the user's idea and support one clear image; never change or contradict what the user said.`;

const naturalForm = (profile: DiffusionProfile) => `${DIRECTING}
Write ONE English paragraph of ${profile.length[0]}–${profile.length[1]} words, in this order:
1. The main subject and what it is doing, in one plain sentence. The first words weigh most.
2. The subject's appearance: two or three concrete visible details (hair, face, clothing, material, texture, colour).
3. The setting: the place and two or three specific things in the background or foreground.
4. The framing and camera: shot size and angle (close-up, medium shot, wide shot, low angle, overhead), and depth of field when it helps.
5. The light and colour: where the light comes from, its quality and the palette (soft morning light from the left, warm amber and teal).
6. The mood in a few words, then the medium or style (photograph, 35mm film photo, 3D render, watercolor, anime illustration) when the user asked for or implied one.
Use concrete, visible nouns and adjectives instead of vague praise ("beautiful", "amazing"). Do not add quality or resolution words; the app adds the ones this model needs.
${profile.family === 'flux-schnell' ? 'Short visible text is possible: put at most a few words in quotes.' : 'This model draws lettering poorly: keep requested visible text to at most three short words in quotes, and otherwise do not ask for text, logos or captions.'}`;

/* Small models copy example tags into unrelated scenes, so the tag form names
 * what to cover and gives only the counting conventions, never sample scenes. */
const tagForm = (profile: DiffusionProfile) => `This model reads comma-separated tags in the style of anime image boards, not sentences.
${DIRECTING}
Write ONE line of ${profile.length[0]}–${profile.length[1]} short lowercase English tags separated by commas, in these groups and this order. Fill every group; where the user said nothing, choose tags that fit their scene:
1. who and how many (see the counting rules below) and the main subject: 2–3 tags
2. the subject's look: hair colour and length, eye colour, face and expression, body details: 5–7 tags
3. clothing and accessories, with colours: 3–5 tags
4. action, pose and where they look: 2–4 tags
5. place and background: the location, specific objects, weather and time of day: 5–8 tags
6. framing and camera: shot size, angle, depth of field: 2–3 tags
7. light and colour: light direction and quality, colour palette: 3–5 tags
8. mood and atmosphere, then the art style when the user asked for one: 2–3 tags
Use the tag vocabulary of anime image boards: framing tags such as full body, upper body, cowboy shot, from side, from below, looking at viewer, depth of field; light tags such as backlighting, rim light, sunlight, light rays, soft lighting.
The main subject's own English name (for an animal, creature or object) must be one of the first three tags.
Only when the scene has people, count them: one woman is "1girl", one man is "1boy", two women "2girls"; add "solo" for a single person; children of unstated gender stay plain, as in "two children". When the scene has no people, write "no humans" and never 1girl or 1boy.
Each tag is one to three words. Never write sentences, category names or labels such as "hair:"; never invent characters the user did not ask for. Do not write quality tags; the app adds them.`;

const editForm = (profile: DiffusionProfile) => profile.style === 'tags'
  ? `The user selected an area of an existing image. The model repaints only that area.
Write 5–20 tags for what should appear inside the selected area only: the object, its material, colour and light. Do not describe the rest of the image. To remove something, tag what should be there instead (for example "empty table, wooden surface").`
  : `The user selected an area of an existing image. The model repaints only that area, guided by this text.
Write ONE English description of 8–30 words of what should appear inside the selected area, as if describing that part of a photo: the object, its material, colour and light so it matches the surroundings. Do not describe the rest of the image, give instructions ("replace", "change", "remove") or mention the selection.
To remove something, describe what should be there instead (for example "empty wooden table surface" or "clear blue sky").`;

export function buildImageDirectorGuide(task: DirectorTask, profile: DiffusionProfile, count = 1, edit = false): string {
  const form = edit ? editForm(profile) : profile.style === 'tags' ? tagForm(profile) : naturalForm(profile);
  if (task === 'brainstorm') return `${ROLE(profile, 'image')}
Prepare exactly ${count} different prompts for this model.
${form}
${SHARED_RULES}
Each prompt is a complete, independent image. Keep the user's subject and requirements, and vary the composition, viewpoint, setting, light or style where the brief leaves room. A different colour alone is not a new idea.
Return only a valid JSON array of exactly ${count} nonempty strings, no commentary.`;
  return `${ROLE(profile, 'image')}
${task === 'variation' ? 'Write one clearly different execution of the same concept: change the composition, viewpoint or setting, keep the subject and the user\'s requirements.' : 'Turn the user\'s draft into a complete, detailed prompt for this model. Keep the user\'s subject, medium and requirements, and fill in the rest.'}
${form}
${SHARED_RULES}
Return only the finished prompt, without quotes, labels or commentary.`;
}

export const buildVideoDirectorGuide = (profile: DiffusionProfile, duration: number, hasStartFrame: boolean): string => `${ROLE(profile, 'video')}
Rewrite the user's draft as a prompt for a ${duration}-second clip.
${hasStartFrame ? 'The clip starts from the attached first frame. Do not redescribe its contents in detail; describe what moves and how the camera moves from that frame.' : 'No image is attached; describe the opening shot and then the motion.'}
Write ONE English paragraph of ${profile.length[0]}–${profile.length[1]} words in this order:
1. Subject and setting in one sentence.
2. The motion: one main action that fits ${duration} seconds, with concrete verbs (walks slowly toward the camera, hair moves in the wind, steam rises).
3. The camera: one movement (static shot, slow push-in, pan left, tracking shot, orbit) and the framing.
4. Light, colour and atmosphere, and the style (realistic footage, anime, 3D animation) when relevant.
Keep a single continuous shot with no cuts. Avoid dialogue, on-screen text, many people, fast complex choreography and several separate events; the model handles one clear action best. Do not mention durations, frame rates, resolutions, model names or @ tags.
Return only the finished prompt, without quotes, labels or commentary.`;

/* Step one: understand the draft. The text model restates the user's idea in
 * English as a short scene brief, so step two writes for the image model
 * without having to translate, and the main subject can be checked. */
export interface SceneBrief { english: string; subject: string; details: string[]; text: string }

export const buildSceneBriefGuide = (kind: 'image' | 'video', edit = false): string => `Translate and restate the user's draft for a ${kind}${edit ? ' edit of a selected area' : ''}. The draft may be in Turkish or any other language; every value you write must be in English, except "text".
Return only this JSON object, adding nothing the user did not say or clearly imply:
{"english": "a faithful English translation of the whole draft",
 "subject": "ONE English noun for the main subject${edit ? ' that should appear in the selected area' : ''}, for example dragon, woman, cat, sign, mountains",
 "details": ["each requirement as a short English phrase: count, appearance, clothing, action, place, time, weather, mood, framing, style"],
 "text": "exact visible text the user wants written in the ${kind}, kept in its original language, or an empty string"}`;

/** Reads the scene brief, or null when a small model did not return one in English.
 * Visible text is kept only when it is a short part of the draft; small models
 * otherwise copy the whole draft there and the image model writes it on a sign. */
export function parseSceneBrief(answer: string, draft = ''): SceneBrief | null {
  const body = (answer.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? answer).trim();
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(body.slice(start, end + 1));
    const line = (item: unknown, limit: number) => typeof item === 'string' ? item.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
    const subject = line(value?.subject, 40).replace(/[^\p{L}\p{N} -]/gu, '').trim();
    const english = line(value?.english, 600);
    const details = Array.isArray(value?.details) ? value.details.map((item: unknown) => line(item, 120)).filter(Boolean).slice(0, 16) : [];
    if (!subject || !english || notEnglish([english, subject, ...details].join(' '))) return null;
    let text = line(value?.text, 80).replace(/^["'“”]+|["'“”]+$/g, '');
    const source = draft.toLocaleLowerCase('tr');
    if (text && draft && (!source.includes(text.toLocaleLowerCase('tr')) || text.length > draft.trim().length * 0.6)) text = '';
    return { english, subject, details, text };
  } catch { return null; }
}

/** Step two sees only the English scene; the original wording would pull it back into the draft's language. */
export const sceneBriefBlock = (brief: SceneBrief): string =>
  `SCENE (the user's idea in English; describe exactly this):\n${brief.english}\nMain subject: ${brief.subject}\n${brief.details.map(item => `- ${item}`).join('\n')}${brief.text ? `\nVisible text, exactly: "${brief.text}"` : ''}`;

const PEOPLE = /^(?:woman|women|girl|girls|man|men|boy|boys|person|people|lady|ladies|guy|child|children|kid|kids|character|human|humans|couple|family)$/i;
/** Whether the written prompt still names the main subject. Tag prompts name
 * people by count tags (1girl, 2boys), so those count as the subject too. */
export function keepsSubject(prompt: string, subject: string, style: DiffusionProfile['style']): boolean {
  const noun = subject.toLowerCase().split(/\s+/).filter(Boolean).at(-1) ?? '';
  if (noun.length < 3) return true;
  const text = prompt.toLowerCase();
  if (PEOPLE.test(noun) && (style === 'tags' ? /\b\d+(?:girl|boy|other)s?\b|\bsolo\b/.test(text) : false)) return true;
  const stem = noun.length > 4 ? noun.replace(/(?:es|s)$/, '') : noun;
  return text.includes(stem) || (PEOPLE.test(noun) && /\b(?:woman|women|girl|man|men|boy|person|people|lady|couple|child|family)\b/.test(text));
}

/** Removes code fences, quotes, labels and chat preambles a small model adds. */
export const cleanDirectorPrompt = (text: string): string => text.trim()
  .replace(/^```\w*\s*|```$/g, '')
  .replace(/^(?:sure|okay|ok|certainly|here(?:'s| is| are)?)[^\n:]{0,80}:\s*/i, '')
  .replace(/^(?:\*\*)?(?:prompt|final prompt|tags|positive prompt)(?:\*\*)?\s*:\s*(?:\*\*)?\s*/i, '')
  .replace(/^["'“”]+|["'“”]+$/g, '')
  .trim();

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Words in another script, or with Turkish letters English never uses, outside
 * quoted visible text. Loanwords such as "café" stay English. */
function notEnglish(text: string): boolean {
  const list = text.replace(/"[^"]*"|“[^”]*”/g, ' ').split(/[\s,.;:!?()]+/).filter(Boolean);
  const otherScript = list.filter(word => /[^\p{Script=Latin}\p{N}\p{P}\p{S}]/u.test(word)).length;
  const turkish = list.filter(word => /[ğışĞİŞ]/.test(word)).length;
  return otherScript > 0 || turkish > 1 || (list.length > 0 && turkish / list.length > 0.1);
}

const ENGLISH_WORDS = /\b(?:the|an?|of|with|and|in|on|at|from|wearing|holding|under|over|near|her|his|their|is|are|by)\b/gi;
const TAG_MARKERS = /\b\d+(?:girl|boy|other)s?\b|\bsolo\b|\bmasterpiece\b|\bbest quality\b/i;
/** A draft already written in English (a prose prompt with English function
 * words, or a booru tag list) needs no translation step, which saves one
 * request. Drafts in Turkish, even without Turkish letters, rarely use these words. */
export function looksEnglish(draft: string): boolean {
  const text = draft.trim();
  if (!text || notEnglish(text) || /[çöüÇÖÜ]/.test(text)) return false;
  if (text.split(/[\s,]+/).filter(Boolean).length < 4) return false;
  return (text.match(ENGLISH_WORDS)?.length ?? 0) >= 2 || TAG_MARKERS.test(text);
}

/** Checks one written prompt against the profile's form. Returns what to fix, or null. */
export function reviewDirectorPrompt(text: string, profile: DiffusionProfile, edit = false, subject = ''): string | null {
  const prompt = text.trim();
  if (!prompt) return 'The answer was empty.';
  if (/@\w|IMAGE_\d|\bimage \d\b/i.test(prompt)) return 'It mentions reference tags or image numbers. Describe what is visible instead.';
  if (notEnglish(prompt)) return 'It is not in English. Write every word in English; keep only quoted visible text in its language.';
  if (subject && !keepsSubject(prompt, subject, profile.style)) return `It lost the main subject "${subject}". Describe the user's scene, starting with the ${subject}.`;
  const noun = subject.toLowerCase().split(/\s+/).filter(Boolean).at(-1) ?? '';
  if (profile.style === 'tags' && noun && !PEOPLE.test(noun) && /\b\d+(?:girl|boy)s?\b/i.test(prompt))
    return `It adds people (1girl, 1boy) the user did not ask for. The main subject is the ${subject}; use "no humans" when nobody is in the scene.`;
  if (profile.style === 'tags' && !edit && /\b(?:hair|eyes|body|expression|clothing|accessories|action|setting|framing|lighting|art style)\s+(?:long|short|green|blue|brown|black|none|slender|happy|casual|sitting|cafe|from|pastel|anime|modern|white)/i.test(prompt))
    return 'It uses category names as tags (for example "hair long"). Write the tags themselves, such as "long hair".';
  const [min, max] = edit ? (profile.style === 'tags' ? [5, 20] : [8, 30]) : profile.length;
  if (profile.style === 'tags') {
    const tags = prompt.split(',').map(tag => tag.trim()).filter(Boolean);
    if (tags.length && tags.reduce((sum, tag) => sum + words(tag), 0) / tags.length > 4.5) return 'It is written in sentences. Write short comma-separated tags.';
    if (tags.length > max * 1.5) return `It has ${tags.length} tags. Use ${min}–${max}.`;
    if (tags.length < Math.ceil(min * 0.7)) return `It has only ${tags.length} tags, too few for a detailed picture. Write ${min}–${max}: fill every group, including look, clothing, background objects, framing, light and colour.`;
    return null;
  }
  const count = words(prompt);
  if (count > max * 1.4) return `It has ${count} words. Keep it to ${min}–${max} words; the model ignores the rest.`;
  if (count < Math.ceil(min * 0.75)) return `It has only ${count} words, too thin for a detailed picture. Write ${min}–${max} words: add the subject's look, specific background details, the framing, the light and the colour palette.`;
  return null;
}

/** A variation that keeps nearly every word of the original gives the same picture again. */
export function sameAsOriginal(prompt: string, original: string): boolean {
  const set = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2));
  const a = set(prompt), b = set(original);
  if (!a.size || !b.size) return false;
  const shared = [...a].filter(word => b.has(word)).length;
  return shared / new Set([...a, ...b]).size >= 0.7;
}
export const VARIATION_PROBLEM = 'It is almost the same as the original prompt, so it would make the same picture. Keep the subject and the user\'s requirements, but clearly change the composition, camera angle, pose, setting details, time of day or light, and describe the new version in full.';

/** Final shaping that needs no model: tag prompts are deduplicated, spaced and
 * cut to the profile's limit, since small models sometimes keep listing adjectives. */
export function fitDirectorPrompt(text: string, profile: DiffusionProfile, edit = false): string {
  if (profile.style !== 'tags') return text;
  const max = edit ? 20 : profile.length[1];
  const seen = new Set<string>();
  return text.split(',').map(tag => tag.trim().replace(/\s+/g, ' ')
    // "1cat" is not a tag the model knows; only people take count prefixes.
    .replace(/^\d+(?!(?:girl|boy|other)s?$)(?=[a-z])/i, '')).filter(tag => {
    const key = tag.toLowerCase();
    if (!tag || /^(?:\d+|none|n\/a|null|empty string)$/i.test(tag) || seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, max).join(', ');
}

/** The second request after a failed check: same guide, the answer and what to fix. */
export const directorRetryNote = (answer: string, problem: string): string =>
  `YOUR PREVIOUS ANSWER:\n${answer.slice(0, 1500)}\n\nPROBLEM: ${problem}\nWrite it again following the form exactly. Return only the corrected prompt.`;
