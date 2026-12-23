import { GoogleGenAI } from '@google/genai';
import type { OpenAIImageOptions } from '../../src/types.js';
import { MODEL_ROUTES, OPENROUTER_MODELS, type AIProvider } from '../../src/lib/providers.js';
import { providerImageData } from './providerMedia.js';
import { isOpenAIImageModel, NATIVE_IMAGE_JOB_MODELS } from '../../src/lib/images/openaiImage.js';
import { buildNanoBananaRequest, NANO_BANANA_21_MODEL, NANO_BANANA_PRO_MODEL, NANO_BANANA_21_ENDPOINT, NANO_BANANA_PRO_ENDPOINT } from '../../src/lib/images/nanoBanana21.js';
import { falGptImageEndpoint, falGptImageInput } from './falGptImage.js';

export const imageProviderModel = (provider: AIProvider, model: string, references: boolean): string => {
  if (provider === 'openrouter') return OPENROUTER_MODELS[model];
  if (provider !== 'fal') return model;
  if (isOpenAIImageModel(model)) return falGptImageEndpoint(references);
  const endpoint = model === NANO_BANANA_21_MODEL ? NANO_BANANA_21_ENDPOINT : model === NANO_BANANA_PRO_MODEL ? NANO_BANANA_PRO_ENDPOINT : null;
  if (!endpoint) throw new Error('Unsupported fal image model.');
  return endpoint + (references ? '/edit' : '');
};

const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;
/** The finished image, sent inline or still on fal's CDN. */
const readFalImage = async (location: string, mime: string, signal: AbortSignal): Promise<Buffer> => {
  const prefix = 'data:' + mime + ';base64,';
  if (location.startsWith(prefix) && location.length <= prefix.length + 4*Math.ceil(MAX_OUTPUT_BYTES/3)) {
    const bytes = Buffer.from(location.slice(prefix.length), 'base64');
    if (bytes.length > MAX_OUTPUT_BYTES) throw new Error('Generated image exceeds the output limit.');
    return bytes;
  }
  const url = new URL(location);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !(url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media'))) throw new Error('fal.ai returned an unsupported image location.');
  const file = await fetch(url, { redirect: 'error', signal });
  if (!file.ok || !file.body || Number(file.headers.get('content-length')) > MAX_OUTPUT_BYTES) throw new Error('Generated image download failed.');
  const reader = file.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > MAX_OUTPUT_BYTES) throw new Error('Generated image exceeds the output limit.'); chunks.push(value); } }
  finally { await reader.cancel(); }
  return Buffer.concat(chunks,total);
};

/** All destinations and fields are server-owned. One paid request, no provider retry. */
export async function requestImage(provider: AIProvider, model: string, input: Record<string, any>, db: any, key: string, auditId: string): Promise<Response> {
  if (!NATIVE_IMAGE_JOB_MODELS.includes(model) || !MODEL_ROUTES[model].includes(provider) || input.model !== model) throw new Error('Unsupported image provider route.');
  const signal = AbortSignal.timeout(250_000);
  const { resolution, aspect_ratio, ...openaiInput } = input;
  if (provider === 'openai') return fetch(`https://api.openai.com/v1/images/${input.images?.length ? 'edits' : 'generations'}`, {
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Client-Request-Id': auditId }, body: JSON.stringify(openaiInput),
  });
  if (provider === 'openrouter') {
    const endpoint = model === 'gemini-3-pro-image-preview' ? 'google-ai-studio/global' : 'google-ai-studio';
    const body = { model: OPENROUTER_MODELS[model], prompt: input.prompt, n: 1,
      resolution: input.resolution, aspect_ratio: input.aspect_ratio, output_format: 'png',
      ...(input.images?.length ? { input_references: input.images.map((image: any) => ({ type: 'image_url', image_url: { url: image.image_url } })) } : {}),
      provider: { only: [endpoint], allow_fallbacks: false },
    };
    return fetch('https://openrouter.ai/api/v1/images', { method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-OpenRouter-Title': 'Banana Studio' }, body: JSON.stringify(body) });
  }
  if (provider === 'fal') {
    const images = input.images || [];
    const body = isOpenAIImageModel(model)
      ? falGptImageInput(input.prompt,input.size,{ ...input, outputFormat: input.output_format, gifFrameCount: input.frame_count, gifFrameDurationMs: input.frame_duration_ms, complexity: input.complexity } as OpenAIImageOptions,images,input.markup?.image_url)
      : { ...buildNanoBananaRequest(model,input.prompt,{aspectRatio:input.aspect_ratio,resolution:input.resolution},images.map((image: {image_url:string}) => image.image_url)).input, sync_mode:true };
    const endpoint = imageProviderModel(provider, model, !!input.images?.length);
    const response = await fetch(`https://fal.run/${endpoint}`, {
      method: 'POST', redirect: 'error', signal, headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json', 'X-Fal-No-Retry':'1' }, body: JSON.stringify(body),
    });
    if (!response.ok) return response;
    // fal has finished and billed this request. An unusable image must reach the caller
    // as an empty result with its request ID, so the charge is still recorded.
    const value = await response.json().catch(() => null);
    const bytes = await readFalImage(String(value?.images?.[0]?.url), input.output_format === 'svg' ? 'image/svg+xml' : 'image/' + input.output_format, signal)
      .catch(error => { console.warn('fal.ai image could not be read', (error as Error).message); return null; });
    return Response.json({ data: bytes ? [{ b64_json: bytes.toString('base64') }] : [], output_format: input.output_format },
      { headers: { 'x-request-id': response.headers.get('x-fal-request-id') || response.headers.get('x-request-id') || value?.request_id || '' } });
  }
  if (provider === 'gemini' && model.startsWith('gemini-')) {
    const parts: any[] = [];
    for (const image of input.images || []) {
      const data = await providerImageData(db, image.image_url);
      const match = data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s);
      if (!match) throw new Error('This reference could not be prepared for Gemini.');
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
    parts.push({ text: input.prompt });
    const result = await new GoogleGenAI({ apiKey: key }).models.generateContent({ model, contents: { parts },
      config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: input.aspect_ratio, imageSize: input.resolution },
        abortSignal: signal, httpOptions: { timeout: 250_000 } } });
    const output = result.candidates?.[0]?.content?.parts?.find(part => part.inlineData?.data)?.inlineData;
    return Response.json({ data: output?.data ? [{ b64_json: output.data, media_type: output.mimeType }] : [], usage: result.usageMetadata, output_format: output?.mimeType?.split('/')[1] || 'png' });
  }
  throw new Error('Unsupported image provider route.');
}
