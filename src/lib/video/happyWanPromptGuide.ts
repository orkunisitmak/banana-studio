import type { HappyWanMode } from './happyWan.js';

export interface HappyWanGuideContext {
  duration: number;
  aspectRatio?: string;
  audioEnabled?: boolean;
  images?: number;
  videos?: number;
  audios?: number;
  hasStartFrame?: boolean;
  hasEndFrame?: boolean;
}

const referenceSummary = (images: number, videos: number, audios: number, sourceVideo: boolean): string => {
  const parts: string[] = [];
  if (sourceVideo) {
    const extraVideos = Math.max(0, videos - 1);
    parts.push('Video 1 (source video)');
    if (extraVideos === 1) parts.push('Video 2 (extra reference video)');
    else if (extraVideos > 1) parts.push(`Video 2–Video ${videos} (${extraVideos} extra reference videos)`);
  } else if (videos === 1) {
    parts.push('Video 1 (1 reference video)');
  } else if (videos > 1) {
    parts.push(`Video 1–Video ${videos} (${videos} reference videos)`);
  }
  if (images === 1) parts.push('Image 1 (1 reference image)');
  else if (images > 1) parts.push(`Image 1–Image ${images} (${images} reference images)`);
  if (audios === 1) parts.push('Audio 1 (1 reference audio clip)');
  else if (audios > 1) parts.push(`Audio 1–Audio ${audios} (${audios} reference audio clips)`);
  return parts.length ? parts.join(', ') : 'none';
};

const timingInstructions = (mode: HappyWanMode, duration: number): string => {
  if (mode === 'edit') {
    return 'Output duration and existing shot timing follow Video 1 (the source video). Do not state a target length or aspect ratio; use optional time ranges (for example 4-6s) only when targeting a specific moment inside Video 1.';
  }
  const label = mode === 'extend' ? 'added extension segment' : 'clip';
  if (duration === -1) {
    return `Duration is set to Auto (the model chooses the length of the ${label} from the prompt and media). Do not print second-by-second timecodes that presume a fixed length; if the action spans multiple shots, use numbered shots (Shot 1, Shot 2, ...).`;
  }
  if (duration <= 6) {
    return `The ${label} is ${duration} seconds long. Keep it a single continuous shot without a multi-beat timecoded sheet; focus on one clear action, one camera move, and concrete physical detail.`;
  }
  return `The ${label} is ${duration} seconds long. Structure the action as contiguous timecoded beats (for example 0-6s:, 6-13s:, ..., ending exactly at ${duration}s) with no gaps or overlaps, giving each beat one camera setup and one principal action.`;
};

const aspectInstructions = (mode: HappyWanMode, aspectRatio?: string): string => {
  if (mode === 'edit' || mode === 'extend') {
    return 'Framing and aspect ratio follow Video 1; do not request a different aspect ratio.';
  }
  if (!aspectRatio || aspectRatio === 'adaptive') {
    return 'Aspect ratio is adaptive (follows the supplied input media when present, or the scene naturally).';
  }
  return `Compose framing and blocking for the selected ${aspectRatio} aspect ratio.`;
};

const modeInstructions = (mode: HappyWanMode, context: HappyWanGuideContext): string => {
  const images = Math.max(0, Math.floor(context.images ?? 0));
  const videos = Math.max(0, Math.floor(context.videos ?? 0));
  const audios = Math.max(0, Math.floor(context.audios ?? 0));

  if (mode === 'text_to_video') {
    return [
      'MODE: Text to video. No media is attached, so every character, wardrobe detail, prop, setting, lighting cue, lens feel, and motion must be established concretely in words.',
      'Follow the official Happy Wan brief structure when the clip has multiple shots or characters:',
      '1) One-sentence premise stating format, genre, and total length (omit length when Auto).',
      '2) Characters: NAME in capitals with concrete, repeatable appearance, wardrobe, and props.',
      '3) Look: format/stock or medium, lighting direction, palette, and real textures (no vague hype adjectives like "cinematic" or "epic").',
      '4) Camera: lens feel, movement energy, and focus behavior.',
      '5) Action beats (contiguous timecoded ranges covering the exact duration, or numbered shots for Auto, or one continuous shot for <=6s).',
      '6) Sound line (when audio is on).',
      '7) Closing constraints: explicit cut policy ("Use hard cuts only between shots, no morphing or dissolves." or "One single continuous take, absolutely no cuts."), identity lock ("Keep every character identical in every shot."), and exclusions ("No subtitles, no captions, no on-screen text, no logos, no watermarks.") only when the draft does not ask for on-screen text.',
    ].join('\n');
  }

  if (mode === 'image_to_video') {
    const hasStart = context.hasStartFrame ?? true;
    const hasEnd = context.hasEndFrame ?? false;
    const frameRole = hasStart && hasEnd
      ? 'Both a first frame and a last frame are supplied. Treat both frames as exact visual ground truth: describe the physical motion, camera path, and lighting transition that carry the scene smoothly from the first frame to the last frame without morphing or teleporting.'
      : hasEnd && !hasStart
        ? 'Only a last frame is supplied. Treat that frame as the exact visual ground truth where the shot finishes: describe the build-up, motion, and camera trajectory that arrive cleanly at the last frame.'
        : 'A first frame is supplied. Treat that frame as exact visual ground truth at time zero: describe what moves, how the camera travels, and how the scene unfolds from the first frame without re-describing static details the still already establishes.';
    return [
      `MODE: Image to video. ${frameRole}`,
      'Name key elements from the supplied frame(s) only to lock continuity (face, wardrobe, props, lighting, style); do not overwrite or contradict what the still shows. Default to one continuous take unless the draft explicitly requests cuts.',
    ].join('\n');
  }

  if (mode === 'reference_to_video') {
    const allowedCounts = referenceSummary(images, videos, audios, false);
    return [
      `MODE: Reference to video. Attached references in list order: ${allowedCounts}.`,
      'Cite every supplied reference using exact 1-based modality labels (Image 1, Image 2, Video 1, Audio 1, etc.) and state each reference’s job clearly once (character identity, wardrobe, prop, location, art style, motion/camera trajectory, voice timbre, or music/score).',
      `Never cite any index beyond the attached counts (${images} image(s), ${videos} video(s), ${audios} audio clip(s)). Do not invent unattached references.`,
      'If a character’s voice comes from a reference clip, state "Voice timbre references Audio N" once. Follow the same premise -> Characters/References -> Look -> Camera -> Beats -> Sound -> closing constraints structure as appropriate for the clip length.',
    ].join('\n');
  }

  if (mode === 'edit') {
    const totalVideos = Math.max(1, videos);
    const allowedCounts = referenceSummary(images, totalVideos, audios, true);
    return [
      `MODE: Video edit. Attached media: ${allowedCounts}. Video 1 is always the source clip being edited; extra reference videos start at Video 2.`,
      'Write a precise editing instruction on Video 1: state clearly what to add, remove, replace, restyle, relight, or change (including optional time ranges like 4-6s for temporal edits), and explicitly state what must stay unchanged (subject motion, timing, camera framing, character identity, background, or voice timbre).',
      `Cite attached references by number only within the supplied counts (${images} image(s), ${totalVideos} video(s) including Video 1, ${audios} audio clip(s)). Do not include output duration or aspect ratio instructions.`,
    ].join('\n');
  }

  const totalVideos = Math.max(1, videos);
  const allowedCounts = referenceSummary(images, totalVideos, audios, true);
  return [
    `MODE: Extend video. Attached media: ${allowedCounts}. Video 1 is always the source clip being continued; extra reference videos start at Video 2.`,
    'Begin the prompt with "Extend Video 1:" and describe only the newly generated continuation starting seamlessly from the final frame of Video 1. The output is only the new segment, never a replay of Video 1.',
    'Restate essential continuity anchors (character appearance, wardrobe, setting, lighting, camera momentum, and ambient sound) so the join is seamless. Cite any additional references only within the supplied counts.',
  ].join('\n');
};

const audioInstructions = (audioEnabled: boolean): string => {
  if (!audioEnabled) {
    return 'AUDIO: Off. Do not include a Sound line, music, ambience, sound effects, voiceover, or spoken dialogue directions.';
  }
  return [
    'AUDIO: On (generated with the picture in 30+ languages and dialects).',
    '- Include a concise "Sound:" line covering concrete ambient textures, action-linked foley, and either specific music instrumentation or explicitly "no music".',
    '- Write requested spoken lines as NAME (delivery): "exact line", keeping the dialogue verbatim in its original language. Never invent dialogue that the draft did not ask for; if no speech is wanted, state "No dialogue."',
  ].join('\n');
};

/** System-side instructions for the text model that rewrites a draft into a Happy Wan prompt (Enhance). */
export function buildHappyWanPromptGuide(mode: HappyWanMode, context: HappyWanGuideContext): string {
  const audioEnabled = context.audioEnabled !== false;
  return [
    'Rewrite the user’s draft into a generation-ready plain-text prompt for Happy Wan (Alibaba Wan 4.0) on fal.',
    '',
    modeInstructions(mode, context),
    '',
    `TIMING: ${timingInstructions(mode, context.duration)}`,
    `ASPECT RATIO: ${aspectInstructions(mode, context.aspectRatio)}`,
    audioInstructions(audioEnabled),
    '',
    'OUTPUT RULES:',
    '- Preserve the user’s subject, intent, visual style, requested exclusions, and exact spoken or on-screen text in its original language. Never force photorealism onto stylized drafts or inputs.',
    '- Only add "No subtitles, no captions, no on-screen text, no logos, no watermarks." when the draft does not ask for readable on-screen text.',
    '- Return only the final plain-text prompt, at most 20,000 characters. No markdown headings, bullet lists, code fences, commentary, editor @ tags, URLs, or API parameter names.',
  ].join('\n');
}

/** Short, copyable examples for the Help Center, one or more per mode. */
export const HAPPY_WAN_PROMPT_EXAMPLES: readonly { mode: HappyWanMode; title: string; prompt: string }[] = [
  {
    mode: 'text_to_video',
    title: 'Single-shot tabletop macro (5s)',
    prompt: 'A 5-second tabletop commercial shot of a ceramic pour-over dripper in a sunlit Kyoto cafe. Look: 35mm macro lens, soft morning window light from camera left, fine steam, warm walnut and matte stoneware, natural film grain. Camera: slow controlled push-in from medium close-up to tight detail as a gooseneck kettle pours a thin ribbon of hot water in a spiral over fresh coffee grounds, dark bloom rising and amber coffee dripping into a glass carafe. Sound: steady water pour, soft hiss of blooming grounds, quiet wooden room tone, no music. No dialogue. One single continuous take, absolutely no cuts. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'text_to_video',
    title: 'Multi-shot harbour drama (18s)',
    prompt: 'An 18-second short-drama sequence on a foggy fishing pier at dawn. Characters: TOMAS, a weathered fisherman in his fifties with a grey knit cap and salt-stained yellow oilskin coat; ELENA, his daughter in her twenties in a dark wool peacoat holding a folded yellow telegram. Look: 35mm cinema, pale blue fog, wet timber planks, sodium harbour lamps, natural skin textures. Camera: intimate handheld 35mm and 85mm lenses with deliberate focus pulls. 0-6s: Wide shot along the wet pier as Tomas coils heavy rope beside a trawler while Elena walks toward him through the mist. 6-12s: Tight over-the-shoulder two-shot as she holds out the telegram. ELENA (quiet, steady): "The buyer signed this morning." 12-18s: Slow push-in on Tomas as he looks from the paper out to the empty harbour, then nods once and folds it into his pocket. Sound: gentle hull creaks, gulls in the distance, damp footsteps on wood, harbour bell, no music. Use hard cuts only between shots, no morphing or dissolves. Keep every character identical in every shot. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'image_to_video',
    title: 'Animate from a first frame (8s)',
    prompt: 'Begin from the first frame and hold the exact character, jacket, bicycle, and wet neon alley unchanged. Look: preserve the existing 35mm rain-soaked night look, magenta and cyan puddle reflections, and shallow depth of field. Camera: smooth Steadicam tracking backward ahead of the rider as she kicks up the kickstand, pushes off through the puddle, and pedals toward the lens, droplets spraying off the front tyre and neon light sliding across her visor. Sound: rubber tyres on wet asphalt, metallic kickstand click, steady rain on awning canvas, distant city hum, no music. No dialogue. One single continuous take, absolutely no cuts. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'image_to_video',
    title: 'First-to-last frame transition (10s)',
    prompt: 'One continuous 10-second move from the first frame to the last frame with the camera locked in place on the workshop bench. Preserve the exact brass watch case, tools, wood grain, and warm overhead lamp across the whole shot. 0-5s: A watchmaker’s gloved hands enter from screen right, lower the balance wheel into the movement with fine tweezers, and seat the tiny screw. 5-10s: The hands lift away, snap the crystal bezel cleanly onto the case, and withdraw so the assembled watch rests in the exact position and light of the last frame. Sound: faint metallic clicks, soft breath, quiet workshop room tone, no music. No dialogue. One single continuous take, absolutely no cuts. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'reference_to_video',
    title: 'Character, wardrobe, location & voice (12s)',
    prompt: 'A 12-second editorial fashion scene. Image 1 is the model’s face and hair; Image 2 is the tailored olive trench coat she wears; Image 3 is the brutalist concrete courtyard location; Audio 1 is her voice timbre. Look: large-format digital cinema, crisp overcast daylight, cool concrete against warm olive fabric, subtle film grain. Camera: smooth tracking shot moving alongside her, then circling to a close-up. 0-6s: Full-body tracking shot as the woman from Image 1 crosses the wet concrete plaza of Image 3 wearing the unbuttoned coat from Image 2, hem lifting in a breeze. 6-12s: Medium close-up as she stops beside a pillar, glances over her shoulder, and speaks in the voice timbre of Audio 1. MODEL (calm, understated): "Autumn starts when the rain hits stone." Sound: heels on damp concrete, soft wind across the courtyard, quiet acoustic bass note, no extra crowd noise. Use hard cuts only between shots, no morphing or dissolves. Keep every character and garment identical to Image 1 and Image 2. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'edit',
    title: 'Targeted wardrobe & weather edit',
    prompt: 'Edit Video 1: replace the runner’s grey hoodie with the red quilted vest from Image 1 and shift the bright afternoon street to light evening snowfall with wet dark pavement and warm streetlamp reflections. Keep the runner’s face, stride rhythm, camera tracking speed, passing pedestrians, and surrounding buildings from Video 1 completely unchanged. Sound: keep the original footstep cadence and breathing while softening the street ambience into muffled winter air, no music. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
  {
    mode: 'extend',
    title: 'Seamless continuation into new room (10s)',
    prompt: 'Extend Video 1: continue seamlessly for 10 seconds from the final frame as the detective in the charcoal overcoat pushes open the heavy oak door and steps inside the darkened archive room. Camera: keep the exact handheld over-the-shoulder momentum from Video 1, gliding past his shoulder into the room as his flashlight beam sweeps tall wooden shelves and stops on an open ledger on the desk. 0-5s: He crosses the threshold, door creaking half-shut behind him, dust motes flaring in the torch beam. 5-10s: Camera pushes past him toward the desk as he leans in and turns one yellowed page with a gloved thumb. Sound: heavy door latch, muffled rain outside fading behind the wall, floorboards creaking under boots, crisp paper rustle, no music. No dialogue. One single continuous take, absolutely no cuts. Keep the detective’s face, coat, lighting, and film grain identical to Video 1. No subtitles, no captions, no on-screen text, no logos, no watermarks.',
  },
];
