import { createTaskDeadline } from '../../src/lib/shared/asyncTask.ts';
import { applyCors, createUserScopedClient, requireUser } from './auth.mjs';
import { startPaidRequest } from './guard.mjs';
import { buildGeminiChat } from '../../api/_lib/geminiTextChat.ts';
import { isBrainstormCount, normalizeBrainstormOutput } from '../../api/_lib/textOutputFormats.ts';
import { runAntigravityText } from './antigravity.mjs';

const ACTIONS = ['enhance', 'video_enhance', 'brainstorm', 'variation'];
const ALLOWED_MODELS = ['gemini-4-hydrogen', 'gemini-4-neon'];
const CONFIG_KEYS = ['systemInstruction', 'responseMimeType', 'responseSchema', 'responseJsonSchema', 'maxOutputTokens', 'seed', 'stopSequences', 'thinkingConfig', 'responseModalities'];

export default async function handler(req, res) {
  applyCors(res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const started = Date.now();
  const auth = createTaskDeadline(15_000);
  const user = await requireUser(req, res, auth.signal).finally(() => auth.dispose());
  if (!user) return;
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
  const model = body?.model;
  if (!ALLOWED_MODELS.includes(model)) return res.status(400).json({ error: 'Unsupported Gemini text model' });
  if (body?.provider != null && body.provider !== 'antigravity') return res.status(409).json({ error: 'This route only accepts Gemini plan (Antigravity).' });
  const usageContext = body?.usageContext;
  if (!ACTIONS.includes(usageContext?.action) || typeof usageContext?.prompt !== 'string') return res.status(400).json({ error: 'Invalid text feature.' });
  if (body?.brainstormFormat != null && (body.brainstormFormat !== 'wardrobe' || usageContext.action !== 'brainstorm')) return res.status(400).json({ error: 'Invalid Brainstorm output format.' });
  if (body?.brainstormCount != null && (usageContext.action !== 'brainstorm' || !isBrainstormCount(body.brainstormCount))) return res.status(400).json({ error: 'Invalid Brainstorm idea count.' });
  if (body?.contents == null) return res.status(400).json({ error: 'contents is required' });
  if (body?.config != null && (typeof body.config !== 'object' || Array.isArray(body.config))) return res.status(400).json({ error: 'Invalid generation config' });
  const safeConfig = {};
  for (const [key, value] of Object.entries(body?.config || {})) {
    if (!CONFIG_KEYS.includes(key)) return res.status(400).json({ error: `Unsupported generation config field: ${key}` });
    if (key === 'thinkingConfig' && (!value || typeof value !== 'object' || Array.isArray(value)
      || 'thinkingBudget' in value || ('thinkingLevel' in value && !['LOW', 'MEDIUM', 'HIGH', 'XHIGH'].includes(String(value.thinkingLevel))))) {
      return res.status(400).json({ error: 'Unsupported thinking configuration.' });
    }
    if (key === 'responseModalities' && (!Array.isArray(value) || value.length !== 1 || value[0] !== 'TEXT')) {
      return res.status(400).json({ error: 'Gemini text models generate text only.' });
    }
    safeConfig[key] = value;
  }
  const brainstorm = usageContext.action === 'brainstorm';
  const wardrobe = body?.brainstormFormat === 'wardrobe';
  let chat;
  try { chat = buildGeminiChat(body.contents, safeConfig, brainstorm, wardrobe, body?.brainstormCount); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid chat input.' }); }
  const guard = await startPaidRequest(req, res, user, 'text', 'antigravity');
  if (!guard) return;
  const streaming = String(req.headers?.accept || req.headers?.Accept || '').includes('application/x-ndjson');
  const controller = new AbortController();
  let heartbeat;
  let disconnected = false;
  let outcome = 'failed';
  let providerRequestId;
  const send = event => { if (!disconnected && !res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  const fail = async (status, error) => {
    await guard.finish('failed', providerRequestId, status);
    if (streaming) { send({ type: 'error', error }); return res.end(); }
    return res.status(status).json({ error });
  };
  const close = () => { disconnected = true; clearInterval(heartbeat); controller.abort(); };
  if (streaming) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('X-Accel-Buffering', 'no');
    res.on?.('close', close);
    send({ type: 'status', stage: 'generating' });
    heartbeat = setInterval(() => send({ type: 'heartbeat' }), 10_000);
  } else res.on?.('close', close);
  try {
    const result = await runAntigravityText({
      model,
      messages: chat.messages,
      responseFormat: chat.responseFormat,
      signal: controller.signal,
      timeoutMs: 240_000,
    });
    providerRequestId = guard.id;
    let text = result.text;
    if (brainstorm) {
      const normalized = normalizeBrainstormOutput(text, wardrobe, body?.brainstormCount);
      if (!normalized) return fail(502, 'Model fikirleri beklenen biçimde döndürmedi. Yeniden dene.');
      text = normalized;
    }
    let usageLogged = false;
    let usageLoggingPending = false;
    try {
      const { error } = await createUserScopedClient(req).from('usage_logs').insert({
        user_id: user.id, action: usageContext.action, model,
        prompt: usageContext.prompt.slice(0, 500), image_count: 0, estimated_cost: 0,
      });
      usageLogged = !error;
    } catch { usageLoggingPending = true; }
    const response = {
      text, candidates: null,
      usageMetadata: {
        textProvider: 'antigravity', providerCost: 0,
        antigravityUsage: { model, provider: 'antigravity', costUsd: 0 },
        usageLogged, usageLoggingPending,
      },
      requestId: guard.id,
    };
    outcome = 'completed';
    await guard.finish('completed', providerRequestId, 200);
    console.info(`[antigravity-text-generate] action=${usageContext.action} model=${model} stage=completed ms=${Date.now() - started}`);
    if (streaming) { send({ type: 'result', result: response }); return res.end(); }
    return res.status(200).json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Antigravity request failed.';
    const status = error?.name === 'TimeoutError' ? 504
      : /not found|Sign in to the Antigravity CLI/i.test(message) ? 503 : 502;
    console.warn(`[antigravity-text-generate] action=${usageContext.action} model=${model} status=${status} ms=${Date.now() - started}`);
    return fail(status, message);
  } finally {
    clearInterval(heartbeat);
    res.off?.('close', close);
    await guard.finish(outcome, providerRequestId, outcome === 'completed' ? 200 : undefined);
  }
}
