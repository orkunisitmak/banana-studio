import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findAntigravityBinary, hasAntigravityLogin, runAntigravityAcp, type AcpContentBlock } from './antigravityImage.js';
import { normalizeBrainstormOutput } from './textOutputFormats.js';
import { HYDROGEN, NEON, type TextChatInput } from './textRouting.js';

const normalizeThoughtLevel = (effort?: string): string => {
  switch (String(effort || '').toLowerCase()) {
    case 'low':
      return 'low';
    case 'xhigh':
      return 'xhigh';
    case 'high':
    case 'max':
      return 'high';
    default:
      return 'medium';
  }
};

const stripCodeFence = (raw: string): string => {
  const trimmed = raw.trim();
  if (trimmed.length < 6 || !trimmed.startsWith('```') || !trimmed.endsWith('```')) return trimmed;
  return trimmed.slice(3, -3).replace(/^json/i, '').trim();
};

const buildPromptBlocks = (input: TextChatInput): AcpContentBlock[] => {
  const blocks: AcpContentBlock[] = [];
  const systemInstructions = input.messages
    .filter(message => message.role === 'system')
    .map(message => typeof message.content === 'string'
      ? message.content.trim()
      : message.content.filter(part => part.type === 'text').map(part => part.text).join('\n').trim())
    .filter(Boolean);

  const preamble: string[] = [];
  if (systemInstructions.length) {
    preamble.push(`SYSTEM INSTRUCTIONS:\n${systemInstructions.join('\n\n')}`);
  }
  preamble.push('Respond directly in this message. Do not call tools, read or write workspace files, or run commands.');

  const format = input.responseFormat as { type?: string; json_schema?: { schema?: unknown } } | undefined;
  if (format?.type === 'json_schema' && format.json_schema?.schema) {
    preamble.push(
      'Return ONLY raw valid JSON matching the required schema below, with no markdown code fences or commentary.',
      `REQUIRED JSON SCHEMA:\n${JSON.stringify(format.json_schema.schema)}`,
    );
  } else if (format?.type === 'json_object' || format?.type === 'json_schema') {
    preamble.push('Return ONLY a raw valid JSON object, with no markdown code fences or commentary.');
  }

  blocks.push({ type: 'text', text: preamble.join('\n\n') });

  for (const message of input.messages) {
    if (message.role === 'system') continue;
    const prefix = message.role === 'assistant' ? 'Previous assistant response:\n' : '';
    if (typeof message.content === 'string') {
      if (message.content.trim()) blocks.push({ type: 'text', text: prefix + message.content });
      continue;
    }
    if (prefix) blocks.push({ type: 'text', text: prefix });
    for (const part of message.content) {
      if (part.type === 'text') {
        blocks.push({ type: 'text', text: part.text });
      } else {
        const match = part.image_url.url.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/s);
        if (!match) {
          throw Object.assign(new Error('Antigravity text mode accepts JPEG, PNG, or WebP inline images.'), { status: 400 });
        }
        blocks.push({ type: 'image', mimeType: match[1], data: match[2] });
      }
    }
  }
  return blocks;
};

/** Generate a Gemini 4 text response through the signed-in local Antigravity CLI (`agy acp`). */
export async function generateAntigravityChat(
  input: TextChatInput,
  signal: AbortSignal,
  brainstorm: boolean,
  wardrobe: boolean,
  count?: number,
  model: string = HYDROGEN,
) {
  signal?.throwIfAborted();
  if (model !== HYDROGEN && model !== NEON) {
    throw Object.assign(new Error('Antigravity text routing supports Gemini 4 Hydrogen and Gemini 4 Neon.'), { status: 400 });
  }
  if (process.env.BANANA_RUNTIME !== 'local' || process.env.ANTIGRAVITY_ENABLED === 'false') {
    throw Object.assign(new Error('Gemini plan (Antigravity) is available only in the desktop app.'), { status: 404 });
  }
  const binary = findAntigravityBinary();
  if (!binary || !hasAntigravityLogin()) {
    throw Object.assign(new Error('Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.'), { status: 401 });
  }

  const promptBlocks = buildPromptBlocks(input);
  const thoughtLevel = normalizeThoughtLevel(input.effort);

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), `banana-agy-text-${randomUUID().slice(0, 8)}-`));
  const workdir = path.join(tempRoot, 'work');
  const geminiDir = path.join(tempRoot, '.gemini');
  try {
    fs.mkdirSync(workdir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(geminiDir, { recursive: true, mode: 0o700 });
    const { message } = await runAntigravityAcp({
      binary,
      geminiDir,
      workdir,
      model,
      thoughtLevel,
      promptBlocks,
      signal,
    });
    let text = message.trim();
    if (!text) {
      throw Object.assign(new Error('The selected text model did not return a completed answer.'), { status: 502 });
    }
    if (input.responseFormat) {
      text = stripCodeFence(text);
      try {
        JSON.parse(text);
      } catch {
        throw Object.assign(new Error('The selected text model returned invalid JSON output.'), { status: 502 });
      }
    }
    if (brainstorm) {
      const normalized = normalizeBrainstormOutput(text, wardrobe, count);
      if (!normalized) {
        throw Object.assign(new Error('The selected text model returned an invalid brainstorm result.'), { status: 502 });
      }
      text = normalized;
    }
    return {
      text,
      candidates: null,
      usageMetadata: {
        textProvider: 'antigravity',
        providerCost: 0,
        promptTokenCount: undefined,
        candidatesTokenCount: undefined,
        totalTokenCount: undefined,
        thoughtsTokenCount: undefined,
      },
    };
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* Best-effort temp cleanup. */ }
  }
}
