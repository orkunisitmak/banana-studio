import { requireUser, createUserScopedClient } from './auth.mjs';
import { RUNTIMES, readLocalConfig, thinkingOnlyMessage } from './localModels.mjs';
import { comfyOrigin } from '../../api/_lib/comfyui.ts';
import { loadedTextModel, releaseComfyModels, TEXT_KEEP_ALIVE } from '../../api/_lib/localGpu.ts';
import { admitProvider } from '../../api/_lib/providerConfiguration.ts';
import { chatContent } from '../../api/_lib/textRouting.ts';
import { buildBrainstormOutputFormat, brainstormOutputInstruction, isBrainstormCount, normalizeBrainstormOutput, YOUTUBE_ANALYSIS_FORMAT } from '../../api/_lib/textOutputFormats.ts';
import { LOCAL_TEXT_MODEL_ID } from '../../src/lib/providers.ts';
import { alwaysThinks, extractJson, stripThinking } from '../../src/lib/localModels/catalog.ts';

const ACTIONS = ['enhance', 'video_enhance', 'brainstorm', 'variation'];
const DEADLINE_MS = 270_000;
/** Steady rewrites, livelier ideas. */
const TEMPERATURE = { enhance: 0.4, video_enhance: 0.4, variation: 0.85, brainstorm: 0.9 };
/** The prompt director's two steps. "brief" restates the draft in English, so
 * it is exact; "prompt" writes one prompt. Both have a hard output limit,
 * since a small model can otherwise repeat tags for minutes. */
const DIRECTOR_STEPS = { brief: { temperature: 0, limit: 600 }, prompt: { limit: 700 } };

/** Context sizes Ollama is asked for. The smallest that fits keeps the whole
 * model on the graphics card; 16K on an 8 GB card pushed a third of an 8B model
 * onto the processor. A loaded model whose context is already large enough is
 * reused as is, since changing the size reloads the model (10–20 s). */
const CONTEXTS = [4096, 8192, 16384];
export function contextFor({ system, text, images, output }, loaded = null) {
  // About three characters a token for English prompts; Turkish and JSON run denser.
  const needed = Math.ceil((system.length + text.length) / 3) + images * 1300 + (output ?? 2048) + 256;
  if (loaded && loaded >= needed && loaded <= CONTEXTS.at(-1)) return loaded;
  return CONTEXTS.find(size => size >= needed) ?? CONTEXTS.at(-1);
}
/** Thinking a model writes with no answer before it is stopped: some builds
 * ignore think:false and would think until the output limit. */
const THINKING_LIMIT = 1200;

/** One request to the local runtime. Ollama uses its native API, streamed so
 * the app can show the prompt as it is written, with the context size and JSON
 * schema set; LM Studio uses its OpenAI API. */
export async function postLocalChat(config, { system, content, schema, options = {}, onText }, signal) {
  const origin = RUNTIMES[config.runtime].origin;
  const parts = config.vision ? content : content.filter(part => part.type === 'text');
  if (config.runtime === 'ollama') {
    const images = parts.filter(part => part.type === 'image_url').map(part => part.image_url.url.split(',', 2)[1]);
    const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n\n');
    const loaded = await loadedTextModel(config.model);
    // The text model is about to load: on a shared card, an idle ComfyUI makes room first.
    if (!loaded?.onCard) await releaseComfyModels(comfyOrigin());
    const num_ctx = contextFor({ system, text, images: images.length, output: options.num_predict }, loaded?.context);
    const stop = new AbortController();
    const response = await fetch(`${origin}/api/chat`, { method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, stop.signal]), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, stream: true, keep_alive: TEXT_KEEP_ALIVE, ...(schema && { format: schema }), options: { num_ctx, ...options },
        // Thinking slows prompt writing several times over and the rules already guide the answer.
        ...(config.thinking && { think: false }),
        messages: [{ role: 'system', content: system }, { role: 'user', content: text, ...(images.length && { images }) }] }) });
    if (!response.ok) throw Object.assign(new Error('local'), { status: response.status, reason: await runtimeReason(response) });
    let answer = '', thinking = 0, last = null, buffer = '';
    const reader = response.body.getReader(), decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split('\n'); buffer = lines.pop() || '';
        if (done && buffer.trim()) lines.push(buffer);
        for (const line of lines) {
          let event; try { event = JSON.parse(line); } catch { continue; }
          if (typeof event?.error === 'string') throw Object.assign(new Error('local'), { status: 500, reason: event.error.slice(0, 200) });
          const piece = event?.message?.content;
          if (typeof piece === 'string' && piece) { answer += piece; onText?.(answer); }
          if (typeof event?.message?.thinking === 'string') thinking += event.message.thinking.length;
          if (!answer.trim() && thinking > THINKING_LIMIT) { stop.abort(); throw Object.assign(new Error('thinking'), { thinkingOnly: true }); }
          if (event?.done || event?.done_reason) last = event;
        }
        if (done) break;
      }
    } finally { void reader.cancel().catch(() => {}); }
    // Thought until the output limit and wrote nothing.
    if (!answer.trim() && thinking > 0) throw Object.assign(new Error('thinking'), { thinkingOnly: true });
    return { text: answer, complete: last?.done_reason !== 'length', usage: { promptTokens: last?.prompt_eval_count ?? null, outputTokens: last?.eval_count ?? null, context: num_ctx } };
  }
  const response = await fetch(`${origin}/v1/chat/completions`, { method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.model, stream: false, ...(Number.isFinite(options.temperature) && { temperature: options.temperature }),
      ...(Number.isFinite(options.num_predict) && { max_tokens: options.num_predict }), messages: [{ role: 'system', content: system }, { role: 'user', content: parts }],
      ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'output', strict: true, schema } } }) }) });
  if (!response.ok) throw Object.assign(new Error('local'), { status: response.status, reason: await runtimeReason(response) });
  const data = await response.json(), choice = data?.choices?.[0];
  return { text: typeof choice?.message?.content === 'string' ? choice.message.content : '', complete: choice?.finish_reason !== 'length', usage: { promptTokens: data?.usage?.prompt_tokens ?? null, outputTokens: data?.usage?.completion_tokens ?? null } };
}

/** Loads the text model ahead of use (the app calls this when the prompt box
 * is focused), so the first Enhance does not wait for the model to load. */
export async function localTextWarm(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!await requireUser(req, res)) return;
  const config = readLocalConfig();
  if (config?.runtime !== 'ollama' || alwaysThinks(config.model)) return res.status(200).json({ warm: false });
  const loaded = await loadedTextModel(config.model);
  if (loaded?.onCard) return res.status(200).json({ warm: true });
  await releaseComfyModels(comfyOrigin());
  try {
    const response = await fetch(`${RUNTIMES.ollama.origin}/api/generate`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, keep_alive: TEXT_KEEP_ALIVE, options: { num_ctx: loaded?.context ?? CONTEXTS[0] } }) });
    return res.status(200).json({ warm: response.ok });
  } catch { return res.status(200).json({ warm: false }); }
}

/** The runtime's own reason, e.g. a model whose files are missing. Short, single line, local only. */
const runtimeReason = async response => {
  try { const data = await response.json(); const text = data?.error?.message ?? data?.error; return typeof text === 'string' ? text.replace(/\s+/g, ' ').slice(0, 200) : ''; } catch { return ''; }
};

const localError = (config, error) => {
  const name = RUNTIMES[config.runtime].label;
  if (error?.thinkingOnly) return [422, thinkingOnlyMessage(config.model)];
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return [504, `${name} did not answer in time. Try a smaller model or a shorter request.`];
  if (error?.status === 404) return [404, `${name} could not find ${config.model}. Open Local models and choose an installed model.`];
  if (error?.status) return [502, `${name} could not complete the request${error.reason ? ` (${error.reason})` : ''}. Check that the model loads in ${name}; re-downloading it usually fixes missing files.`];
  return [503, `${name} is not running on this computer. Start it and try again.`];
};

export default async function localTextGenerate(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  const body = req.body;
  const parts = body?.contents?.parts, usageContext = body?.usageContext;
  if (body?.model !== LOCAL_TEXT_MODEL_ID) return res.status(400).json({ error: 'Unsupported text model' });
  if (!ACTIONS.includes(usageContext?.action) || typeof usageContext?.prompt !== 'string') return res.status(400).json({ error: 'Invalid text feature.' });
  if (body.brainstormFormat != null && (body.brainstormFormat !== 'wardrobe' || usageContext.action !== 'brainstorm')) return res.status(400).json({ error: 'Invalid Brainstorm output format.' });
  if (body.brainstormCount != null && (usageContext.action !== 'brainstorm' || !isBrainstormCount(body.brainstormCount))) return res.status(400).json({ error: 'Invalid Brainstorm idea count.' });
  if (body.outputFormat != null && (body.outputFormat !== 'youtube_analysis' || usageContext.action !== 'enhance' || body.brainstormFormat != null)) return res.status(400).json({ error: 'Invalid analysis output format.' });
  if (body.localStep != null && (!Object.hasOwn(DIRECTOR_STEPS, body.localStep) || usageContext.action === 'brainstorm' || body.outputFormat != null))
    return res.status(400).json({ error: 'Invalid local director step.' });
  const step = body.localStep ? DIRECTOR_STEPS[body.localStep] : null;
  const content = chatContent(parts);
  if (!content) return res.status(400).json({ error: 'Local models accept text and image references. YouTube footage requires native Gemini.' });
  const provider = await admitProvider(req, res, LOCAL_TEXT_MODEL_ID, body.provider);
  if (!provider) return;
  const config = readLocalConfig();
  if (provider !== 'local' || !config) return res.status(503).json({ error: 'Choose a local model in AI settings → Local models.' });
  if (config.runtime === 'ollama' && alwaysThinks(config.model)) return res.status(422).json({ error: thinkingOnlyMessage(config.model) });

  const streaming = String(req.headers?.accept || '').includes('application/x-ndjson');
  let disconnected = false, heartbeat;
  const send = event => { if (!disconnected && !res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  const close = () => { disconnected = true; clearInterval(heartbeat); };
  const fail = (status, error) => {
    if (streaming) { send({ type: 'error', error }); return res.end(); }
    return res.status(status).json({ error });
  };
  if (streaming) {
    res.statusCode = 200; res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.on('close', close); send({ type: 'status', stage: 'generating' });
    heartbeat = setInterval(() => send({ type: 'heartbeat' }), 10_000);
  }
  const wardrobe = body.brainstormFormat === 'wardrobe', analysis = body.outputFormat === 'youtube_analysis';
  const format = analysis ? YOUTUBE_ANALYSIS_FORMAT : usageContext.action === 'brainstorm' ? buildBrainstormOutputFormat(wardrobe, body.brainstormCount) : undefined;
  const system = analysis
    ? 'Prepare the requested factual episode analysis using only the verified observations. Never invent events, identities, prices, outcomes or timestamps. Return exactly the requested JSON object.'
    : 'You are the prompt director of Banana Studio. You write the prompts that image and video models on this computer receive, so follow the form in the brief exactly: its language, length, order and output shape. Understand what the user wants in any language, keep every requirement they stated, and make reasonable creative decisions without follow-up questions. Return only the finished deliverable.'
      + (usageContext.action === 'brainstorm' ? brainstormOutputInstruction(wardrobe, body.brainstormCount) : '')
      + (!config.vision && content.some(part => part.type === 'image_url') ? ' Reference images could not be shown to you; rely on the written description of each reference.' : '');
  const signal = AbortSignal.timeout(DEADLINE_MS);
  let shownAt = 0;
  const showText = text => { const now = Date.now(); if (now - shownAt >= 150) { shownAt = now; send({ type: 'text', text: stripThinking(text).slice(-2000) }); } };
  try {
    let text = '', usage = null;
    // Local requests are free, so one retry is safe when a small model breaks
    // the requested JSON shape. Paid routes never retry.
    for (let attempt = 0; attempt < (format ? 2 : 1); attempt++) {
      const result = await postLocalChat(config, { system, content, schema: format?.schema,
        options: { temperature: step?.temperature ?? TEMPERATURE[usageContext.action], ...(step && { num_predict: step.limit }) },
        // The written prompt is shown as it arrives; JSON steps are not worth showing.
        ...(streaming && body.localStep === 'prompt' && { onText: showText }) }, signal);
      usage = result.usage;
      // A director answer cut at its limit is still usable: the app checks and trims it.
      if (!result.complete && !step) return fail(502, 'The local model stopped before finishing. Try a shorter request or a larger context.');
      text = stripThinking(result.text);
      if (!format) break;
      text = extractJson(text);
      if (usageContext.action === 'brainstorm') {
        const normalized = normalizeBrainstormOutput(text, wardrobe, body.brainstormCount);
        if (normalized) { text = normalized; break; }
        text = '';
      } else {
        let value; try { value = JSON.parse(text); } catch { /* retried below */ }
        if (typeof value?.videoAvailable === 'boolean' && typeof value.brief === 'string' && typeof value.premise === 'string'
          && typeof value.limitation === 'string' && Array.isArray(value.evidence)) break;
        text = '';
      }
    }
    if (!text.trim()) return fail(502, format ? 'The local model did not return the expected format. Try again or choose a larger model.' : 'The local model returned an empty answer. Try again.');
    let usageLogged = false;
    try {
      const { error } = await createUserScopedClient(req).from('usage_logs').insert({ user_id: user.id, action: usageContext.action, model: LOCAL_TEXT_MODEL_ID,
        prompt: usageContext.prompt.slice(0, 500), image_count: 0, estimated_cost: 0 });
      usageLogged = !error;
    } catch { /* Free work: a missing usage row has no billing impact. */ }
    const result = { text, candidates: null, provider: 'local', providerModel: config.model,
      usageMetadata: { provider: 'local', textProvider: 'local', providerCost: 0, localUsage: usage, usageLogged, usageLoggingPending: false } };
    if (streaming) { send({ type: 'result', result }); return res.end(); }
    return res.status(200).json(result);
  } catch (error) {
    const [status, message] = localError(config, error);
    return fail(status, message);
  } finally { clearInterval(heartbeat); res.off?.('close', close); }
}
