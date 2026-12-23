import type { ReferenceImage } from '../../types.js';

// Apostrophes within Unicode words are not quotation delimiters, and neither is
// a suffix on a bracketed label (@[Reference 1]'deki) or an inch mark (27").
// Return a fresh pattern so callers never share the state of a global RegExp.
// The single-quoted body also accepts those word-internal apostrophes.
export const getQuotedPromptPattern = (): RegExp => /(?<!\d)"[^"\n]*"|“[^”\n]*”|(?<![\p{L}\p{M}\p{N}_\]])'(?:[^'\n]|(?<=[\p{L}\p{M}\p{N}_\]])'(?=[\p{L}\p{M}\p{N}_]))*'(?![\p{L}\p{M}\p{N}_])/gu;

// Spoken dialogue may wrap onto the next line. Only literal protection uses
// this form; reference validation keeps the single-line pattern above so an
// unmatched quote cannot hide a later line. A blank line still ends a quote.
export const getMultilineQuotedPromptPattern = (): RegExp => /(?<!\d)"(?:[^"\n]|\n(?![^\S\n]*\n))*"|“(?:[^”\n]|\n(?![^\S\n]*\n))*”|(?<![\p{L}\p{M}\p{N}_\]])'(?:[^'\n]|\n(?![^\S\n]*\n)|(?<=[\p{L}\p{M}\p{N}_\]])'(?=[\p{L}\p{M}\p{N}_]))*'(?![\p{L}\p{M}\p{N}_])/gu;

// Quoted visible copy is literal, even when it looks like a reference.
export const mapUnquotedPrompt = (prompt: string, map: (text: string) => string, quotes = getQuotedPromptPattern()): string => {
  let end = 0, result = '';
  for (const match of prompt.matchAll(quotes)) {
    result += map(prompt.slice(end, match.index)) + match[0];
    end = match.index! + match[0].length;
  }
  return result + map(prompt.slice(end));
};

export const getStableImageTag = (id: string): string => `@REFERENCE[${encodeURIComponent(id)}]`;

/** Bind positional UI mentions before references can be inserted or removed. */
export const bindImageReferences = (prompt: string, references: ReferenceImage[], tag = (ref: ReferenceImage) => getStableImageTag(ref.id)): string =>
  mapUnquotedPrompt(prompt, text => text.replace(/@REF_IMAGE_(\d+)\b/gi, (token, number) => {
    const ref = references[Number(number) - 1];
    return ref ? tag(ref) : token;
  }));

/** Resolve stable image IDs against the actual submission order, never by name. */
export const resolveStableImageReferences = (prompt: string, inputs: ReferenceImage[], label = (number: number) => `image ${number}`): string =>
  mapUnquotedPrompt(prompt, text => text.replace(/@REFERENCE\[([^\]\n]*)\]|@MISSING_IMAGE_(\d+)\b/gi, (token, encodedId) => {
    let id: string | undefined;
    try { id = encodedId == null ? undefined : decodeURIComponent(encodedId); } catch { /* invalid token stays unresolved */ }
    const index = id == null ? -1 : inputs.findIndex(ref => ref.id === id);
    if (index < 0) throw new Error('An image mentioned in the prompt is no longer attached. Remove its tag and choose the reference again from the @ menu.');
    return label(index + 1);
  }));

/** Video prompts name images by editor position; each model's own rules translate those tags. */
export const positionStableImageReferences = (prompt: string, inputs: ReferenceImage[]): string =>
  resolveStableImageReferences(prompt, inputs, number => `@REF_IMAGE_${number}`);
