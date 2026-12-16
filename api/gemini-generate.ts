import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from '@google/genai';
import { applyCors, requireUser } from './_lib/auth.js';
import { startOpenAIRequest, startPaidRequest } from './_lib/openaiGuard.js';
import { createTaskDeadline, waitForTask } from '../src/lib/shared/asyncTask.js';
import { antigravityAvailable, antigravityErrorMessage } from './_lib/antigravityImage.js';
import { generateAntigravityChat } from './_lib/antigravityText.js';
import { admitProvider } from './_lib/providerConfiguration.js';
import { PROVIDER_KEYS, type AIProvider, type KeyedProvider } from '../src/lib/providers.js';
import { HYDROGEN, NEON, isGeminiTextModel, type TextChatInput } from './_lib/textRouting.js';
import { buildGeminiChat, generateGeminiChat } from './_lib/geminiTextChat.js';
import { hasYouTubeFootage } from '../src/lib/prompts/youtubeFootage.js';
import { isBrainstormCount } from './_lib/textOutputFormats.js';

interface GeminiGenerateRequest {
  model: string;
  contents: unknown;
  config?: unknown;
  provider?: AIProvider;
  brainstormFormat?: 'wardrobe';
  brainstormCount?: number;
  usageContext?: { action?: string };
}

const ALLOWED_MODELS = [HYDROGEN, NEON, 'gemini-3-pro-image-preview', 'gemini-nano-banana-2.1'];
const HYDROGEN_CONFIG_KEYS = ['maxOutputTokens', 'stopSequences', 'responseModalities', 'responseMimeType', 'responseSchema', 'responseJsonSchema', 'systemInstruction', 'safetySettings', 'tools', 'toolConfig', 'thinkingConfig', 'mediaResolution', 'seed', 'presencePenalty', 'frequencyPenalty'];
const ALLOWED_CONFIG_KEYS = [
  'temperature', 'topP', 'topK', 'candidateCount', 'maxOutputTokens', 'stopSequences',
  'responseModalities', 'responseMimeType', 'responseSchema', 'responseJsonSchema',
  'systemInstruction', 'safetySettings', 'tools', 'toolConfig', 'thinkingConfig',
  'imageConfig', 'mediaResolution', 'speechConfig', 'seed', 'presencePenalty', 'frequencyPenalty',
];

// Vercel's serverless functions enforce a hard ~4.5 MB request body limit
// across all plans; `bodyParser.sizeLimit` is a Next.js-only knob and would
// be silently ignored here. Reference images therefore have to be downscaled
// + re-encoded as JPEG on the client (see `services/imageCompression.ts`)
// before they are bundled into a single request.
//
// `maxDuration` is set to 300 (the Pro-plan max) because brainstorm with
// several reference images can keep Gemini busy well past the default 60s.
// This call used to run directly from the browser with no Vercel timeout in
// the path, so we have to give the proxy enough room to match the previous
// behaviour without changing any of the brainstorm logic.
export const config = {
  maxDuration: 300,
};

// @google/genai puts the whole JSON response body in ApiError.message; show only the provider's sentence.
export const geminiErrorMessage = (raw: unknown): string => {
  const text = String(raw || 'Gemini request failed');
  try {
    const inner = JSON.parse(text)?.error?.message;
    if (typeof inner === 'string' && inner.trim()) return inner.trim();
  } catch { /* not a JSON body */ }
  return text;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const auth = createTaskDeadline(15_000);
  const user = await requireUser(req, res, auth.signal).finally(() => auth.dispose());
  if (!user) return;

  let body: GeminiGenerateRequest;
  try {
    body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as GeminiGenerateRequest)
        : (req.body as GeminiGenerateRequest);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  const { model, contents, config: genConfig } = body || ({} as GeminiGenerateRequest);
  if (typeof model !== 'string' || !ALLOWED_MODELS.includes(model)) {
    return res.status(400).json({ error: 'Unsupported Gemini model' });
  }
  if (contents === undefined || contents === null) {
    return res.status(400).json({ error: 'contents is required' });
  }
  if (genConfig != null && (typeof genConfig !== 'object' || Array.isArray(genConfig))) {
    return res.status(400).json({ error: 'Invalid generation config' });
  }
  const safeConfig: Record<string, unknown> = {};
  const isGeminiText = isGeminiTextModel(model);
  for (const [key, value] of Object.entries(genConfig || {})) {
    // The SDK accepts config.httpOptions.baseUrl and sends the API key to
    // that destination. Browser input must never control SDK transport.
    if (!(isGeminiText ? HYDROGEN_CONFIG_KEYS : ALLOWED_CONFIG_KEYS).includes(key)) {
      return res.status(400).json({ error: `Unsupported generation config field: ${key}` });
    }
    if (isGeminiText && key === 'responseModalities' && (!Array.isArray(value) || value.length !== 1 || value[0] !== 'TEXT')) {
      return res.status(400).json({ error: 'Gemini text models generate text only.' });
    }
    if (isGeminiText && key === 'thinkingConfig' && (!value || typeof value !== 'object' || Array.isArray(value)
      || 'thinkingBudget' in value || ('thinkingLevel' in value && !['LOW', 'MEDIUM', 'HIGH', 'XHIGH'].includes(String(value.thinkingLevel))))) {
      return res.status(400).json({ error: 'Unsupported thinking configuration.' });
    }
    safeConfig[key] = value;
  }

  const text = isGeminiText;
  const footage = model === HYDROGEN && hasYouTubeFootage(contents);
  if ((footage || !text) && body.provider != null && body.provider !== 'gemini') {
    return res.status(409).json({ error: 'This operation requires native Gemini.' });
  }
  const brainstorm = text && body.usageContext?.action === 'brainstorm';
  const wardrobe = body.brainstormFormat === 'wardrobe';
  if ((body.brainstormFormat != null && (!brainstorm || !wardrobe)) || (body.brainstormCount != null && (!brainstorm || !isBrainstormCount(body.brainstormCount)))) {
    return res.status(400).json({ error: 'Invalid brainstorm format or count.' });
  }
  const vendor = await admitProvider(req, res, model, footage || !text ? 'gemini' : body.provider, footage ? 'youtube' : undefined);
  if (!vendor) return;
  if (vendor !== 'gemini' && (!text || (vendor !== 'fal' && vendor !== 'evolink' && vendor !== 'openrouter' && vendor !== 'antigravity'))) {
    return res.status(409).json({ error: 'Unsupported Gemini route.' });
  }
  let apiKey = '';
  if (vendor === 'antigravity') {
    const unsupported = Object.keys(safeConfig).find(key => !['responseModalities', 'responseMimeType', 'responseSchema', 'responseJsonSchema', 'systemInstruction', 'thinkingConfig'].includes(key));
    if (unsupported) return res.status(400).json({ error: 'Unsupported Antigravity setting: ' + unsupported });
    if (process.env.BANANA_RUNTIME !== 'local' || !antigravityAvailable()) {
      return res.status(503).json({ error: 'Antigravity CLI (agy) is unavailable on this computer. Sign in to agy or switch provider in AI settings.' });
    }
  } else {
    apiKey = process.env[PROVIDER_KEYS[vendor as KeyedProvider]]?.trim() || '';
    if (!apiKey) return res.status(503).json({ error: `Configure the ${vendor} key before generating.` });
  }
  let chat: TextChatInput | undefined;
  if (vendor !== 'gemini') {
    try { chat = buildGeminiChat(contents, safeConfig, brainstorm, wardrobe, body.brainstormCount); }
    catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid chat input.' }); }
  }
  const guard = vendor === 'openrouter' ? await startOpenAIRequest(req, res, user, 'text', undefined, 'OpenRouter')
    : await startPaidRequest(req, res, user, text ? 'text' : 'image', vendor);
  if (!guard) return;

  const startedAt = Date.now();
  const provider = createTaskDeadline(250_000, undefined, 'Gemini yanıt süresi aşıldı. İstek otomatik olarak tekrarlanmadı. Yeniden deneyebilirsin.');
  // Negotiate the same status/result protocol as the text proxy. Heartbeats
  // prevent a long video read from becoming a silent, idle HTTP connection.
  // Existing clients continue to receive the original JSON response.
  const streaming = String(req.headers?.accept || req.headers?.Accept || '').includes('application/x-ndjson');
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let disconnected = false;
  const kind = footage ? 'video' : 'content';
  const requestedThinking = (safeConfig.thinkingConfig as any)?.thinkingLevel;
  const thinking = ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'].includes(requestedThinking) ? requestedThinking : 'default';
  const send = (event: unknown) => {
    if (!disconnected && !res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };
  const close = () => {
    disconnected = true;
    clearInterval(heartbeat);
    provider.abort(new DOMException('Client disconnected', 'AbortError'));
  };
  res.on?.('close', close);
  try {
    if (streaming) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('X-Accel-Buffering', 'no');
      send({ type: 'status', stage: 'generating' });
      heartbeat = setInterval(() => send({ type: 'heartbeat' }), 10_000);
    }
    console.info(`[gemini-generate] model=${model} kind=${kind} thinking=${thinking} stage=generating`);
    const response = vendor === 'gemini' ? await waitForTask(new GoogleGenAI({ apiKey }).models.generateContent({
      model, contents, config: { ...safeConfig, abortSignal: provider.signal, httpOptions: { timeout: 250_000 } },
    } as Parameters<GoogleGenAI['models']['generateContent']>[0]), provider.signal)
      : vendor === 'antigravity'
        ? await waitForTask(generateAntigravityChat(chat!, provider.signal, brainstorm, wardrobe, body.brainstormCount, model), provider.signal)
        : await waitForTask(generateGeminiChat(vendor, apiKey, chat!, provider.signal, brainstorm, wardrobe, body.brainstormCount, model), provider.signal);
    await guard.finish('completed');

    // Surfaced in `vercel logs` so we can see how long each Gemini call took
    // — handy when a brainstorm timeout strikes again.
    console.log(
      `[gemini-generate] model=${model} kind=${kind} thinking=${thinking} stage=completed ms=${Date.now() - startedAt} thoughts=${response.usageMetadata?.thoughtsTokenCount ?? 'unknown'} input=${response.usageMetadata?.promptTokenCount ?? 'unknown'}`,
    );

    // Hand back the bits the client actually consumes. Anything not listed here
    // stays on the server.
    const result = {
      text: response.text ?? null,
      candidates: response.candidates ?? null,
      usageMetadata: (response as any).usageMetadata ?? null,
      promptFeedback: (response as any).promptFeedback ?? null,
    };
    if (disconnected) return;
    if (streaming) {
      send({ type: 'status', stage: 'finishing' });
      send({ type: 'result', result });
      return res.end();
    }
    return res.status(200).json(result);
  } catch (error: any) {
    await guard.finish('failed', null, typeof error?.status === 'number' ? error.status : undefined);
    if (disconnected) {
      console.info(`[gemini-generate] model=${model} kind=${kind} stage=cancelled ms=${Date.now() - startedAt}`);
      return;
    }
    const rawMessage = vendor === 'antigravity' ? antigravityErrorMessage(error) : geminiErrorMessage(error?.message);
    const message = apiKey ? rawMessage.replaceAll(apiKey, '[redacted]') : rawMessage;
    const status = error?.name === 'TimeoutError' ? 504 : typeof error?.status === 'number' ? error.status : 500;
    console.error(
      `Gemini proxy error: model=${model} kind=${kind} ms=${Date.now() - startedAt} msg=${message}`,
    );
    if (streaming) { send({ type: 'error', error: message }); return res.end(); }
    return res.status(status).json({ error: message });
  } finally { provider.dispose(); clearInterval(heartbeat); res.off?.('close', close); }
}
