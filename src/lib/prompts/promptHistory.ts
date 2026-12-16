import type { GeneratedMedia } from '../../types.js';

import { prepareEditableImagePrompt } from '../references/dynamicReferences.js';
import { EPISODE_THUMBNAIL_SCOPE } from '../youtube/youtubeEditorial.js';
import { SUNBURST_RENDERING_RULE } from '../images/sunburstPromptGuide.js';
import { applyBrainstormTextPolicy } from './brainstormText.js';

const hasProductionEnvelope = (text: string): boolean => text.startsWith(`${SUNBURST_RENDERING_RULE}\n\n`)
  || /^(?:REFERENCE-BASED GENERATION\n|REFERENCE ROLES(?: \([^\n]*\))?\n|LOCAL IMAGE EDIT\n|WHOLE IMAGE EDIT\nSOURCE: IMAGE \d+ |YOUTUBE THUMBNAIL DIRECTION\n|CREATIVE BRIEF\n)/.test(text);

const productionBody = /(?:^|\n\n)(CREATIVE BRIEF|REQUESTED EDIT)\n/;
const referenceSection = /\n\n(?:REQUIRED YOUTUBE PERSON WARDROBE\nApplies to |IDENTITY SEPARATION\n(?:main person|second person|person \d+) \(label )/;
const preservationSection = '\n\nSOURCE PRESERVATION\nChange only what the user requested. Do not change anything else.';
const scopeFooter = "\nThe user's original edit request defines the permitted changes. Prompt expansion cannot authorize extra retouching or face reconstruction.";

/** Only unwrap an app-generated provider envelope. Keep the prepared creative
 * brief and its constraints, never substitute the original pre-Brainstorm brief. */
const editableProductionPrompt = (prompt: string): string => {
  const text = prompt.replace(/\r\n/g, '\n');
  if (!hasProductionEnvelope(text)) return prompt;
  let prepared = text;
  let edit = false;
  // Older re-creations may have nested the same envelope. Peel every known layer.
  for (let depth = 0; depth < 8; depth++) {
    const match = productionBody.exec(prepared);
    if (!match) break;
    edit ||= match[1] === 'REQUESTED EDIT';
    prepared = prepared.slice(match.index + match[0].length);
    if (!hasProductionEnvelope(prepared)) break;
  }
  if (prepared === text) return prompt;
  // The submitted edit includes constraints for the old input and selected
  // region. Keep only the prepared request when restoring an editable draft.
  if (edit) {
    const preservation = prepared.indexOf(preservationSection);
    if (preservation >= 0) prepared = prepared.slice(0, preservation);
  }
  const references = prepared.search(referenceSection);
  if (references >= 0) prepared = prepared.slice(0, references);
  if (edit && prepared.endsWith(scopeFooter)) {
    const scope = prepared.lastIndexOf('\n\nUSER EDIT SCOPE\n');
    if (scope >= 0) prepared = prepared.slice(0, scope);
  }
  return prepared.trimEnd();
};

type RecreateMedia = Pick<GeneratedMedia, 'mediaType' | 'prompt' | 'imageGenerationPrompt'> & Partial<Pick<GeneratedMedia, 'referenceImages' | 'originalPrompt' | 'imageGenerationReferenceIds'>>;
export const getRecreatePrompt = (media: RecreateMedia): string => {
  if (media.mediaType === 'video') return media.prompt;
  const saved = media.imageGenerationPrompt?.trim() ? media.imageGenerationPrompt : undefined;
  const references = media.referenceImages || [];
  const ids = saved && media.imageGenerationReferenceIds;
  // Provider indices may exclude an archived episode cover. A missing saved
  // photo keeps its slot and becomes an unresolved stable ID, never a new person.
  const inputs = ids && (ids.length !== references.length || ids.some((id, index) => id !== references[index].id))
    ? ids.map(id => references.find(ref => ref.id === id) || { id, data: '', mimeType: 'image/png' })
    : references;
  return prepareEditableImagePrompt(editableProductionPrompt(saved ?? media.prompt), inputs);
};

export const getRecreateOriginalPrompt = (media: RecreateMedia): string | undefined => {
  const original = getOriginalImagePrompt(media.prompt, media.originalPrompt);
  return original == null || media.mediaType === 'video' ? original : prepareEditableImagePrompt(original, media.referenceImages || []);
};

export const THUMBNAIL_SOURCE_BRIEF_HEADER = 'SOURCE BRIEF — REQUIRED CONSTRAINTS';
export const COMPACT_SOURCE_BRIEF_FOOTER = 'Follow these source requirements over conflicting scene details. Preserve exact copy, counts and exclusions.';
export const COMPACT_THUMBNAIL_SOURCE_BRIEF_FOOTER = `${COMPACT_SOURCE_BRIEF_FOOTER} The required new-person-wardrobe rule still takes precedence.`;
const SOURCE_BRIEF_RULES = 'Use the concept above within this source brief. Preserve its explicit person counts, roles, exact text, exclusions and single-scene or repeated-appearance requirements even if the concept omits them. Do not add background people when the brief permits only one person. This brief takes precedence over conflicting creative details; ';
export const SOURCE_BRIEF_FOOTER = `${SOURCE_BRIEF_RULES}include every required scene or experience in the complete concept.`;
export const THUMBNAIL_SOURCE_BRIEF_FOOTER = `${SOURCE_BRIEF_RULES}the required new-person-wardrobe rule still takes precedence over copied clothing instructions.`;
export const EPISODE_SOURCE_BRIEF_FOOTER = `${THUMBNAIL_SOURCE_BRIEF_FOOTER}\n${EPISODE_THUMBNAIL_SCOPE}`;
const LEGACY_SOURCE_BRIEF_FOOTER = `${SOURCE_BRIEF_RULES}the app's selected canvas and required new-person-wardrobe rule still take precedence over copied size or clothing instructions.`;

const sourceHeader = `\n\n${THUMBNAIL_SOURCE_BRIEF_HEADER}\n`;
const sourceFooters = [COMPACT_THUMBNAIL_SOURCE_BRIEF_FOOTER, COMPACT_SOURCE_BRIEF_FOOTER, EPISODE_SOURCE_BRIEF_FOOTER,
  SOURCE_BRIEF_FOOTER, THUMBNAIL_SOURCE_BRIEF_FOOTER, LEGACY_SOURCE_BRIEF_FOOTER].map(footer => `\n\n${footer}`);
const noTextEnding = `\n\n${applyBrainstormTextPolicy('', true)}`;

// The no-text policy is appended after the source envelope at dispatch.
const sourceEnd = (text: string, end: number): number => {
  for (const footer of sourceFooters) {
    if (text.endsWith(footer, end)) return end - footer.length;
  }
  return -1;
};

/** Prefer the saved draft (including an empty one). Older Brainstorm prompts
 * embedded their source instead of saving originalPrompt. Recover only known
 * app wrappers; never infer an original from arbitrary generated prose. */
export const getOriginalImagePrompt = (prompt: string, originalPrompt?: string): string | undefined => {
  if (typeof originalPrompt === 'string') return originalPrompt;
  if (!prompt.includes('\n')) return undefined;
  const text = prompt.replace(/\r\n/g, '\n').trimEnd();
  const end = text.endsWith(noTextEnding) ? text.length - noTextEnding.length : text.length;
  let stop = sourceEnd(text, end);
  if (stop >= 0) {
    const start = text.lastIndexOf(sourceHeader, stop);
    if (start < 0) return undefined;
    // In old nested concepts, each extra trailing footer must have its own
    // outer header. Revert should never restore a dangling application footer.
    let outer = start;
    while (outer > 0) {
      // A re-used no-text idea may still have its own policy here, or just
      // the line breaks left when dispatch moved that policy to the end.
      let innerEnd = stop;
      while (text.endsWith('\n\n', innerEnd)) innerEnd -= 2;
      if (text.endsWith(noTextEnding, innerEnd)) innerEnd -= noTextEnding.length;
      const inner = sourceEnd(text, innerEnd);
      if (inner < 0) break;
      outer = text.lastIndexOf(sourceHeader, outer - 1);
      if (outer < 0) break;
      stop = inner;
    }
    const brief = text.slice(start + sourceHeader.length, stop);
    return brief.trim() ? brief : undefined;
  }
  const editFooter = '\nDo not change anything else.';
  if (!text.endsWith(editFooter, end)) return undefined;
  const editHeader = '\n\nRequested edit: ';
  const editStart = text.lastIndexOf(editHeader, end);
  if (editStart < 0) return undefined;
  // Area edits insert a face-preservation rule before the ordinary edit footer.
  const brief = text.slice(editStart + editHeader.length, end - editFooter.length).replace(
    /\nThe user's requested edit defines the permitted changes; prompt expansion must not add retouching\.\nFor every face not explicitly targeted by the user's requested edit,[^\n]*; preserve all other faces\.$/, '');
  return brief.trim() ? brief : undefined;
};

/** Re-brainstorming a prepared image keeps its selected composition and source
 * constraints, but must not nest application-owned source headers/footers. */
export const flattenPreparedImageBrief = (prompt: string, depth = 0): string => {
  if (depth >= 8 || !prompt.includes(THUMBNAIL_SOURCE_BRIEF_HEADER)) return prompt;
  const text = prompt.replace(/\r\n/g, '\n').trimEnd();
  const start = text.indexOf(sourceHeader);
  if (start < 0) return prompt;
  const end = text.endsWith(noTextEnding) ? text.length - noTextEnding.length : text.length;
  const stop = sourceEnd(text, end);
  if (stop < 0) return prompt;
  const scene = flattenPreparedImageBrief(text.slice(0, start), depth + 1);
  const source = flattenPreparedImageBrief(text.slice(start + sourceHeader.length, stop), depth + 1);
  const flat = !scene ? source : !source || scene === source ? scene : `${scene}\n\n${source}`;
  return flat + text.slice(end);
};
