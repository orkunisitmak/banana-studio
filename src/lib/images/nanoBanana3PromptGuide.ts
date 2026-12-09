import type { BrainstormCategory, ReferenceImage } from '../../types.js';
import { getPersonGroups, getPersonId } from '../references/personReferences.js';
import { buildEditableReferenceGuidance } from '../references/dynamicReferences.js';
import { getStableImageTag } from '../references/referenceTokens.js';
import { NANO_BANANA_3_MODE_LABELS, normalizeNanoBanana3Options, type NanoBanana3Options } from './nanoBanana3.js';

/** Reviewed against the official Google Nano Banana 3 prompting & image guide:
 * https://ai.google.dev/gemini-api/docs/image-generation
 * https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-3 */
export const NANO_BANANA_3_GUIDE_VERSION = '2026-12-08';
export const NANO_BANANA_3_GUIDE_URL = 'https://ai.google.dev/gemini-api/docs/image-generation';

export const NANO_BANANA_3_PROMPT_GUIDE = `NANO BANANA 3 PROMPTING PRINCIPLES (${NANO_BANANA_3_GUIDE_VERSION})
Write coherent, descriptive narrative paragraphs rather than disconnected tag lists or quality buzzwords. Describe the complete scene clearly: subject, action, setting, context/intent, materials, lighting direction, color palette, and composition.
Use positive semantic framing — describe what IS present instead of negative lists (for example, describe an empty quiet street rather than "no cars"), while still honoring explicit user exclusions such as no-text requests.
For photographs, use natural photographic language (shot scale, camera angle, lens perspective, lighting setup, depth of field, organic texture) without artificial HDR or excessive sharpening. For illustration, 3D, or graphic design, name the exact medium and rendering treatment.
Put exact visible copy in quotation marks with typography weight, placement, and physical integration. Do not write API settings (aspect ratio, resolution tiers like 1K/2K/4K/8K, thinking level, file format, seed) inside the prompt text.`;

export const NANO_BANANA_3_REFERENCE_CAPACITY_RULE = `NANO BANANA 3 REFERENCE FIDELITY
Nano Banana 3 supports up to 14 reference images in a turn (preserving up to 4 distinct characters and up to 10 objects). Keep each attached identity group strictly separate with its @ label; never merge or average faces. Use each reference only for its brief-assigned role (identity, object, clothing, environment, or thumbnail design language).`;

export const NANO_BANANA_3_TRANSPARENT_RULE = `NATIVE ALPHA TRANSPARENCY
Transparent PNG background output is enabled. Describe ONLY the isolated subject (and partial transparency such as glass, smoke, mist, water, or soft drop shadow when appropriate) or write "isolated on a transparent background".
CRITICAL: NEVER write "checkerboard", "checkered grid", "white background", "black background", "green screen", or any solid backdrop in the prompt — those cause painted squares or colored halos around edges.`;

export function buildNanoBanana3ModeGuidance(
  rawOptions: Partial<NanoBanana3Options> | undefined,
  hasReferences: boolean,
  hasEditRegion: boolean,
): string {
  const options = normalizeNanoBanana3Options(rawOptions);
  const resHint = options.resolution === '8K' || options.resolution === '4K'
    ? `Target resolution is high density (${options.resolution}): include meaningful fine structural, material, and environmental detail rather than generic filler.`
    : '';

  switch (options.mode) {
    case 'generate':
      return [
        options.background === 'transparent' ? NANO_BANANA_3_TRANSPARENT_RULE : '',
        hasReferences
          ? 'Reference-guided generation is active (routing via /edit with references). Build a fresh composition directed by the brief and bind every @ identity and object tag accurately.'
          : 'Describe the complete image in vivid, spatial, narrative order (foreground focal point, subject/action, midground/background, lighting, and atmosphere).',
        resHint,
      ].filter(Boolean).join('\n\n');

    case 'edit':
      return [
        hasEditRegion
          ? 'HARD-MASK LOCAL EDIT: A lossless binary PNG mask locks everything outside the selected Edit area. Describe ONLY what changes inside the masked region, explicitly matching the existing lighting, perspective, shadows, color temperature, texture, and camera grain of the source image. Do not redesign, crop, or retouch outside areas.'
          : 'WHOLE-IMAGE / SEMANTIC EDIT: Explicitly identify the source image, state the exact modification, addition, removal, or restyle, and clearly state which elements, identities, lighting, and camera framing remain untouched. If video or PDF sources are attached, specify how to ground the edited image in their facts.',
        options.background === 'transparent' ? NANO_BANANA_3_TRANSPARENT_RULE : '',
        resHint,
      ].filter(Boolean).join('\n\n');

    case 'svg-layering':
      return [
        'LAYERED VECTOR SVG DESIGN: Specify distinct semantic vector layers/groups (background layer, midground shapes, main foreground subject, highlights, and typography), flat/gradient color fills, clean stroke geometry, and any live editable quoted `<text>` wording with exact placement and font style. Keep composition crisp and vector-native; single-turn output without web search.',
        resHint,
      ].filter(Boolean).join('\n\n');

    case 'layer-decomposition':
      return [
        'IMAGE LAYER DECOMPOSITION: Describe clearly how to decompose the single source image into ordered spatially aligned layers (Layer 0 = cleanly inpainted background behind removed subjects; Layers 1..N = transparent RGBA foreground groups in depth/semantic order).',
        'CRITICAL SPATIAL LOCK: Instruct that foreground elements MUST remain in their exact original pixel positions, scale, rotation, and crop — never re-center, enlarge, or redesign subjects. Note omitting text from raster layers if editable typography will be overlaid separately.',
        options.layers.filter(s => s.trim()).length >= 3
          ? `User-specified layer targets (${options.layers.filter(s => s.trim()).length}): ${options.layers.filter(s => s.trim()).join(' | ')}`
          : `Target layer count: ${options.numLayers}.`,
      ].filter(Boolean).join('\n\n');

    case 'segment':
      return [
        `OBJECT SEGMENTATION / CUTOUT (${options.placement === 'centered' ? 'centered standalone cutout with even margins' : 'original canvas-aligned position for exact recompositing'}): Identify the exact target object(s) clearly by appearance and location, emphasizing crisp edge fidelity (hair, fur, foliage, semi-transparent glass).`,
        options.useMarkedSecondImage
          ? 'A marked overlay reference image highlights the target region(s); instruct extraction specifically of those marked elements cleanly without transferring the markup strokes.'
          : options.objects.filter(s => s.trim()).length
            ? `Explicit target objects: ${options.objects.filter(s => s.trim()).join(', ')}.`
            : 'Describe the exact target object(s) to isolate onto transparent RGBA.',
      ].filter(Boolean).join('\n\n');

    case 'dense-perception': {
      const taskNote = options.perceptionTask === 'instance_segmentation'
        ? `INSTANCE SEGMENTATION${options.perceptionTarget.trim() ? ` (target: ${options.perceptionTarget.trim()})` : ''}: Specify exact object categories or granularity to segment into clean flat-color per-instance masks.`
        : options.perceptionTask === 'metric_depth'
          ? 'METRIC DEPTH MAP: Write a brief steering instruction only where helpful (for example, whether transparent glass/water surfaces should be measured at their surface or seen through to objects behind).'
          : 'SURFACE NORMALS MAP: Write a brief steering instruction if needed (for example, whether printed graphics/logos/creases should be treated as flat micro-geometry or smooth macro-surfaces).';
      return `DENSE VISUAL PERCEPTION STEERING:\n${taskNote}\nKeep instructions concise and strictly geometry/segmentation-focused.`;
    }

    case 'video-to-image':
      return [
        'VIDEO-TO-IMAGE SYNTHESIS: Write a cohesive scene prompt describing how to synthesize one rich still image (keyframe, YouTube thumbnail, poster, or infographic) grounded directly in the attached video timeline/events plus any attached identity or object references.',
        resHint,
      ].filter(Boolean).join('\n\n');
  }
}

export function buildNanoBanana3SpecializedGuidance(
  task: 'enhance' | 'brainstorm' | 'variation',
  references: ReferenceImage[],
  rawOptions: Partial<NanoBanana3Options> | undefined,
  count: number,
  category?: BrainstormCategory,
): string {
  const options = normalizeNanoBanana3Options(rawOptions);
  const modeLabel = NANO_BANANA_3_MODE_LABELS[options.mode];
  const hasEditRegion = references.some(ref => ref.editRegion != null);
  const groups = getPersonGroups(references);

  return [
    `Prepare ${task === 'brainstorm' ? `${count} distinct, independently usable prompts` : task === 'variation' ? 'one creative variation prompt' : 'one refined prompt'} for Nano Banana 3 (${modeLabel} · ${NANO_BANANA_3_ENDPOINTS_LABEL(options.mode)}).`,
    NANO_BANANA_3_PROMPT_GUIDE,
    buildNanoBanana3ModeGuidance(options, references.length > 0, hasEditRegion),
    category && category !== 'simple' && category !== 'custom'
      ? `Intended use context: ${category.replace(/_/g, ' ')}.`
      : '',
    references.length > 0
      ? [
          NANO_BANANA_3_REFERENCE_CAPACITY_RULE,
          ...groups.map(group => `${group.tag} (${JSON.stringify(group.label)}): ${group.images.map(ref => `image ${references.indexOf(ref) + 1}`).join(', ')} show the SAME SINGLE person.`),
          ...references.flatMap((ref, idx) => getPersonId(ref) != null ? [] : [`image ${idx + 1} / ${getStableImageTag(ref.id)}: visual source/reference.`]),
          buildEditableReferenceGuidance(references),
        ].filter(Boolean).join('\n')
      : 'No reference images are attached; do not invent image reference labels.',
    'Do not write API parameters (aspect_ratio, resolution, output_format, thinking_level, num_images, seed) inside the prompt text.',
    task === 'brainstorm'
      ? `Return only a valid JSON array of exactly ${count} nonempty prompt strings. No titles or commentary outside the array.`
      : 'Return only the finished prompt string, without commentary or markdown fences.',
  ].filter(Boolean).join('\n\n');
}

function NANO_BANANA_3_ENDPOINTS_LABEL(mode: NanoBanana3Options['mode']): string {
  return mode === 'generate' ? 'Text-to-Image / Multi-Ref' : NANO_BANANA_3_MODE_LABELS[mode];
}
