import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findAgyExecutable, isAntigravityCliAvailable } from '../../api/_lib/antigravityDetection.ts';

export { findAgyExecutable, isAntigravityCliAvailable };

export const ANTIGRAVITY_ENV_ALLOWLIST = Object.freeze({
  default: ['PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'SHELL'],
  win32: [
    'PATH', 'PATHEXT', 'SystemRoot', 'WINDIR', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOME',
    'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'LOCALAPPDATA', 'APPDATA', 'SystemDrive',
    'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS',
  ],
});

const SECRET_NAME = /(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i;
const TEMP_PREFIX = 'banana-antigravity-';
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 240_000;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export function buildAntigravityEnv(source = process.env, platform = process.platform) {
  const canonical = new Map();
  for (const name of [...ANTIGRAVITY_ENV_ALLOWLIST.default, ...(platform === 'win32' ? ANTIGRAVITY_ENV_ALLOWLIST.win32 : [])]) {
    if (SECRET_NAME.test(name)) continue;
    const key = platform === 'win32' ? name.toLowerCase() : name;
    if (!canonical.has(key)) canonical.set(key, name);
  }
  const env = {};
  for (const [name, value] of Object.entries(source || {})) {
    if (typeof value !== 'string' || !value) continue;
    const target = canonical.get(platform === 'win32' ? name.toLowerCase() : name);
    if (target) env[target] = value;
  }
  return env;
}

const quoteCommandArg = value => {
  const text = String(value);
  if (!/[\s"&|<>^()%!]/.test(text)) return text;
  return `"${text.replaceAll('"', '""').replaceAll('%', '%%')}"`;
};

function spawnAgy(executable, args, options, platform) {
  if (platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable)) {
    const comspec = options.env.ComSpec || process.env.ComSpec || 'cmd.exe';
    const command = [executable, ...args].map(quoteCommandArg).join(' ');
    return spawn(comspec, ['/d', '/s', '/c', `"${command}"`], {
      ...options, env: options.env, windowsVerbatimArguments: true, windowsHide: true,
    });
  }
  return spawn(executable, args, { ...options, windowsHide: true });
}

const createTempWorkspace = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  try { fs.chmodSync(root, 0o700); } catch { /* Windows mode bits. */ }
  const geminiDir = path.join(root, 'gemini');
  const workDir = path.join(root, 'workspace');
  fs.mkdirSync(geminiDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
  return { root, geminiDir, workDir };
};

const cleanupTempWorkspace = async root => {
  let lastError;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 });
      if (!fs.existsSync(root)) return;
    } catch (error) {
      lastError = error;
    }
    await delay(50 * (attempt + 1));
  }
  if (fs.existsSync(root)) throw lastError || new Error('Antigravity temporary directory could not be removed.');
};

const parseImageBlock = block => {
  if (!block || typeof block !== 'object' || block.type !== 'image') return null;
  const mimeType = typeof block.mimeType === 'string' ? block.mimeType.toLowerCase() : typeof block.mime_type === 'string' ? block.mime_type.toLowerCase() : '';
  const data = typeof block.data === 'string' ? block.data : typeof block.base64 === 'string' ? block.base64 : '';
  if (!/^image\/(?:png|jpeg|jpg|webp)$/.test(mimeType) || !data || data.length > 4 * Math.ceil(MAX_MEDIA_BYTES / 3)) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) return null;
  return { bytes, mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType };
};

export const parseDataUrlImage = (value, { limit = MAX_MEDIA_BYTES } = {}) => {
  if (typeof value !== 'string') throw new Error('Invalid reference image.');
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(value.trim());
  if (!match) throw new Error('Antigravity image inputs must be PNG, JPEG or WebP data URLs.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > limit) throw new Error('Antigravity image input exceeds the size limit.');
  return { bytes, mimeType: match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase(), data: bytes.toString('base64') };
};

const imageFormat = bytes => {
  if (bytes.length >= 8 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return { format: 'png', mimeType: 'image/png' };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { format: 'jpg', mimeType: 'image/jpeg' };
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return { format: 'webp', mimeType: 'image/webp' };
  return null;
};

const collectContent = (content, state, collectText) => {
  if (!content) return;
  if (Array.isArray(content)) {
    for (const item of content) collectContent(item, state, collectText);
    return;
  }
  if (typeof content !== 'object') return;
  if (content.type === 'text' && typeof content.text === 'string') {
    if (collectText) state.text.push(content.text);
    return;
  }
  const image = parseImageBlock(content);
  if (image) {
    state.images.push(image);
    return;
  }
  if (content.content !== undefined) collectContent(content.content, state, collectText);
  if (Array.isArray(content.items)) collectContent(content.items, state, collectText);
  if (content.resource && typeof content.resource === 'object') {
    if (typeof content.resource.blob === 'string') {
      const image = parseImageBlock({ type: 'image', data: content.resource.blob, mimeType: content.resource.mimeType });
      if (image) state.images.push(image);
    }
    collectContent(content.resource.content, state, collectText);
  }
};

const collectUpdate = (update, state) => {
  if (!update || typeof update !== 'object') return;
  if (Array.isArray(update)) {
    for (const item of update) collectUpdate(item, state);
    return;
  }
  const kind = update.sessionUpdate;
  if (kind === 'agent_message_chunk' || kind === 'agent_message') {
    collectContent(update.content, state, true);
    return;
  }
  if (kind === 'tool_call' || kind === 'tool_call_update') {
    collectContent(update.content, state, false);
    collectContent(update.rawOutput, state, false);
  }
};

const choosePermissionOption = params => {
  const options = Array.isArray(params?.options) ? params.options : [];
  const allow = options.find(option => option?.kind === 'allow_once')
    || options.find(option => option?.kind === 'allow_always' && option?.optionId)
    || options.find(option => option?.kind !== 'reject_once' && option?.kind !== 'reject_always' && option?.optionId);
  if (!allow?.optionId) return { outcome: { outcome: 'cancelled' } };
  return { outcome: { outcome: 'selected', optionId: allow.optionId } };
};

const normalizeAcpError = error => {
  const message = String(error?.message || error || 'Antigravity CLI request failed').slice(0, 1000);
  let normalized;
  if (/(?:sign[\s-]?in|login|log in|authenticate|authentication|not authenticated|credential|authorization required|auth required)/i.test(message)) {
    normalized = new Error('Sign in to the Antigravity CLI (agy) with your Google account, then try again.');
  } else {
    normalized = new Error(message);
  }
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') normalized.name = error.name;
  return normalized;
};

const readImageFiles = workDir => {
  const found = [];
  const walk = (directory, depth) => {
    if (depth > 4) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name === 'gemini' || entry.name === '.git') continue;
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !/\.(?:png|jpe?g|webp)$/i.test(entry.name)) continue;
      const resolved = path.resolve(full);
      if (!resolved.startsWith(path.resolve(workDir) + path.sep)) continue;
      found.push({ path: resolved, name: entry.name, mtime: fs.statSync(resolved).mtimeMs });
    }
  };
  walk(workDir, 0);
  return found.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
};

const readOutputFile = file => {
  const resolved = path.resolve(file);
  const stat = fs.lstatSync(resolved);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_MEDIA_BYTES) throw new Error('Antigravity CLI output image is invalid.');
  const bytes = fs.readFileSync(resolved);
  if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) throw new Error('Antigravity CLI output image is invalid.');
  return bytes;
};

export async function runAntigravityAcp({
  model, promptText, promptImages = [], collect = state => ({ text: state.text }),
  executable, env = process.env, platform = process.platform, signal, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const parentEnv = env || process.env;
  const resolvedExecutable = executable || findAgyExecutable(parentEnv, platform);
  if (!resolvedExecutable) throw new Error('Antigravity CLI (agy) was not found. Install it, sign in with your Google account, and make sure agy is on PATH.');
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : Object.assign(new Error('Antigravity request was cancelled.'), { name: 'AbortError' });
  const childEnv = buildAntigravityEnv(parentEnv, platform);
  const workspace = createTempWorkspace();
  const state = { text: [], images: [] };
  const args = ['acp', '--gemini-dir', workspace.geminiDir, '--sandbox'];
  let child;
  let sessionId;
  let terminated = false;
  let failure;
  let stderr = '';
  let stdoutBuffer = '';
  const pending = new Map();
  let nextId = 0;
  let exitResolved = false;
  let resolveExit;
  const exitPromise = new Promise(resolve => { resolveExit = resolve; });

  const writeMessage = message => {
    if (!child || !child.stdin || child.stdin.destroyed || child.stdin.writableEnded) throw new Error('Antigravity CLI connection closed before the request finished.');
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };

  const rejectPending = error => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  const fail = error => {
    const normalized = normalizeAcpError(error);
    if (!failure) failure = normalized;
    rejectPending(normalized);
    return normalized;
  };

  const request = (method, params, timeout = timeoutMs) => new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      const error = Object.assign(new Error(`Antigravity CLI timed out after ${Math.max(1, Math.round(timeout / 1000))} seconds. No automatic retry was sent.`), { name: 'TimeoutError' });
      fail(error);
      reject(error);
      void terminate();
    }, timeout);
    pending.set(id, { resolve, reject, timer, method });
    try {
      writeMessage({ jsonrpc: '2.0', id, method, params });
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(fail(error));
    }
  });

  const handleIncoming = message => {
    if (!message || typeof message !== 'object') return;
    if (message.id != null && typeof message.method === 'string') {
      if (message.method === 'session/request_permission') {
        try { writeMessage({ jsonrpc: '2.0', id: message.id, result: choosePermissionOption(message.params) }); }
        catch (error) { fail(error); }
        return;
      }
      try {
        writeMessage({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'This Agent Client Protocol method is not available in Banana Studio.' } });
      } catch (error) { fail(error); }
      return;
    }
    if (message.id != null && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) {
        const error = new Error(typeof message.error.message === 'string' && message.error.message.trim() ? message.error.message : 'Antigravity CLI request failed.');
        if (typeof message.error.code === 'number') error.code = message.error.code;
        if (message.error.data !== undefined) error.data = message.error.data;
        entry.reject(fail(error));
      } else {
        entry.resolve(message.result ?? {});
      }
      return;
    }
    if (typeof message.method === 'string') {
      if (message.method === 'session/update') {
        if (message.params?.sessionId && sessionId && message.params.sessionId !== sessionId) return;
        collectUpdate(message.params?.update, state);
      }
    }
  };

  const terminate = async () => {
    if (terminated || !child) return;
    terminated = true;
    try { if (child.stdin && !child.stdin.writableEnded) child.stdin.end(); } catch { /* already closed */ }
    if (exitResolved || child.exitCode !== null || child.signalCode !== null) return;
    await Promise.race([exitPromise, delay(300)]);
    if (exitResolved || child.exitCode !== null || child.signalCode !== null) return;
    if (platform === 'win32') {
      try {
        const killer = spawn(childEnv.ComSpec || process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `taskkill /pid ${child.pid} /t /f`], { env: childEnv, windowsHide: true, stdio: 'ignore' });
        await Promise.race([new Promise(resolve => killer.once('exit', resolve)), delay(1500)]);
      } catch { /* fall back to direct kill */ }
    }
    if (!exitResolved && child.exitCode === null && child.signalCode === null) {
      try { child.kill('SIGTERM'); } catch { /* already exited */ }
      await Promise.race([exitPromise, delay(1000)]);
    }
    if (!exitResolved && child.exitCode === null && child.signalCode === null) {
      try { child.kill('SIGKILL'); } catch { /* already exited */ }
      await Promise.race([exitPromise, delay(1000)]);
    }
  };

  let abortHandler;
  let overallTimer;
  try {
    child = spawnAgy(resolvedExecutable, args, {
      cwd: workspace.workDir,
      env: childEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    }, platform);
    child.once('error', error => {
      const normalized = fail(new Error(`Antigravity CLI could not start: ${error.message}`));
      rejectPending(normalized);
      resolveExit();
    });
    child.once('exit', (code, signalName) => {
      exitResolved = true;
      resolveExit();
      if (failure || terminated || !pending.size) return;
      const error = new Error(`Antigravity CLI exited before completing the request${code != null ? ` (exit ${code})` : signalName ? ` (${signalName})` : ''}.${stderr.trim() ? ` ${stderr.trim().slice(0, 300)}` : ''}`);
      fail(error);
      rejectPending(failure);
    });
    child.stdout.on('data', chunk => {
      stdoutBuffer += chunk.toString('utf8');
      if (stdoutBuffer.length > 8 * 1024 * 1024) {
        fail(new Error('Antigravity CLI returned an oversized protocol message.'));
        void terminate();
        return;
      }
      let newline;
      while ((newline = stdoutBuffer.indexOf('\n')) >= 0) {
        const line = stdoutBuffer.slice(0, newline).replace(/\r$/, '').trim();
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        handleIncoming(message);
      }
    });
    child.stderr.on('data', chunk => {
      if (stderr.length >= 4096) return;
      stderr += chunk.toString('utf8').slice(0, 4096 - stderr.length);
    });
    child.stdin.on('error', error => { fail(new Error(`Antigravity CLI input failed: ${error.message}`)); });

    overallTimer = setTimeout(() => {
      const error = Object.assign(new Error(`Antigravity CLI timed out after ${Math.max(1, Math.round(timeoutMs / 1000))} seconds. No automatic retry was sent.`), { name: 'TimeoutError' });
      fail(error);
      void terminate();
    }, timeoutMs);
    if (signal) {
      abortHandler = () => {
        const reason = signal.reason instanceof Error ? signal.reason : Object.assign(new Error('Antigravity request was cancelled.'), { name: 'AbortError' });
        fail(reason);
        if (sessionId) {
          try { writeMessage({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }); } catch { /* exiting */ }
        }
        void terminate();
      };
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    const init = await request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'Banana Studio', version: '0.1.11' },
    });
    if (!init || typeof init !== 'object') throw new Error('Antigravity CLI returned an invalid initialize response.');
    const created = await request('session/new', { cwd: workspace.workDir, mcpServers: [], model });
    sessionId = typeof created?.sessionId === 'string' ? created.sessionId : '';
    if (!sessionId) throw new Error('Antigravity CLI did not create a session.');
    const promptBlocks = [{ type: 'text', text: promptText }, ...promptImages.map(image => ({ type: 'image', data: image.data, mimeType: image.mimeType }))];
    await request('session/prompt', { sessionId, prompt: promptBlocks });
    if (failure) throw failure;
    return await collect({ text: state.text.join(''), images: state.images, workDir: workspace.workDir, geminiDir: workspace.geminiDir });
  } catch (error) {
    throw failure || normalizeAcpError(error);
  } finally {
    clearTimeout(overallTimer);
    if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
    rejectPending(failure || Object.assign(new Error('Antigravity request ended.'), { name: 'AbortError' }));
    try { await terminate(); } catch { /* cleanup continues */ }
    try { await cleanupTempWorkspace(workspace.root); }
    catch (error) { if (!failure) throw error; }
  }
}

const parsePromptImage = entry => {
  const dataUrl = typeof entry === 'string' ? entry : entry?.dataUrl;
  const parsed = parseDataUrlImage(dataUrl);
  return { ...parsed, label: typeof entry === 'object' && typeof entry?.label === 'string' ? entry.label : '' };
};

export async function runAntigravityText({
  model, messages, prompt, images = [], responseFormat, systemInstruction,
  executable, env, platform, signal, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!['gemini-4-hydrogen', 'gemini-4-neon'].includes(model)) throw new Error('Unsupported Antigravity text model.');
  const label = model === 'gemini-4-hydrogen' ? 'Gemini 4 Hydrogen' : 'Gemini 4 Neon';
  const textSections = [`Use the ${model} model (${label}) to complete the task. Return only the final answer with no commentary about tools or internal reasoning.`];
  const promptImages = [];
  if (typeof systemInstruction === 'string' && systemInstruction.trim()) textSections.push(`SYSTEM INSTRUCTIONS:\n${systemInstruction.trim()}`);
  if (Array.isArray(messages) && messages.length) {
    for (const message of messages) {
      const role = message?.role === 'system' ? 'SYSTEM INSTRUCTIONS' : message?.role === 'assistant' ? 'ASSISTANT' : 'USER';
      if (typeof message?.content === 'string') {
        if (message.content.trim()) textSections.push(`${role}:\n${message.content}`);
        continue;
      }
      if (!Array.isArray(message?.content)) continue;
      for (const part of message.content) {
        if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) textSections.push(`${role}:\n${part.text}`);
        else if (part?.type === 'image_url' && typeof part.image_url?.url === 'string') {
          promptImages.push(parsePromptImage(part.image_url.url));
          textSections.push(`[Attached image ${promptImages.length}]`);
        }
      }
    }
  } else if (typeof prompt === 'string' && prompt.trim()) {
    textSections.push(`USER:\n${prompt}`);
  }
  for (const image of images) promptImages.push(parsePromptImage(image));
  if (responseFormat?.type === 'json_schema' && responseFormat.json_schema?.schema) {
    textSections.push(`RETURN FORMAT\nReturn only valid JSON matching this schema:\n${JSON.stringify(responseFormat.json_schema.schema)}`);
  } else if (responseFormat?.type === 'json_object') {
    textSections.push('RETURN FORMAT\nReturn only a valid JSON object.');
  }
  if (!textSections.length) throw new Error('Antigravity text request has no content.');
  const result = await runAntigravityAcp({
    model,
    promptText: textSections.join('\n\n'),
    promptImages,
    executable, env, platform, signal, timeoutMs,
    collect: state => ({ text: state.text.trim() }),
  });
  if (!result.text) throw new Error('Antigravity CLI returned an empty response.');
  return { text: result.text };
}

export async function runAntigravityImage({
  model = 'gemini-nano-banana-3', mode = 'generate', prompt, images = [], maskDataUrl,
  aspectRatio = 'auto', resolution = '2K', outputFormat = 'png', thinkingLevel = 'medium', systemPrompt = '',
  executable, env, platform, signal, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (model !== 'gemini-nano-banana-3') throw new Error('Unsupported Antigravity image model.');
  if (mode !== 'generate' && mode !== 'edit') throw new Error('Gemini plan (Antigravity) supports only Nano Banana 3 Generate and Edit.');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('A prompt is required for Nano Banana 3.');
  const promptImages = images.map(parsePromptImage);
  if (maskDataUrl) promptImages.push({ ...parsePromptImage(maskDataUrl), label: 'binary edit mask' });
  if (mode === 'edit' && !promptImages.filter(image => image.label !== 'binary edit mask').length) {
    throw new Error('Nano Banana 3 Edit requires at least one image.');
  }
  const extension = outputFormat === 'jpeg' ? 'jpg' : outputFormat === 'webp' ? 'webp' : 'png';
  const sections = [
    `Use the ${model} model (Nano Banana 3) to ${mode === 'edit' ? 'edit the attached image(s)' : 'generate one image'}.`,
    `Output settings: mode=${mode}; aspect ratio=${aspectRatio}; resolution=${resolution}; format=${outputFormat}; thinking=${thinkingLevel}.`,
  ];
  if (promptImages.length) {
    sections.push(`Attached images in order:\n${promptImages.map((image, index) => `${index + 1}. ${image.label || (index === promptImages.length - 1 && maskDataUrl ? 'binary edit mask' : `reference image ${index + 1}`)}`).join('\n')}`);
  }
  if (maskDataUrl) sections.push('The attached binary mask marks the protected edit region in white. Change only the white masked area and keep everything outside the mask pixel-identical to the source image.');
  if (typeof systemPrompt === 'string' && systemPrompt.trim()) sections.push(`SYSTEM INSTRUCTIONS:\n${systemPrompt.trim()}`);
  sections.push(`Save the single final image as banana-output.${extension} in the current workspace directory, or return it as one image content block. Do not create multiple output images.\n\nREQUEST:\n${prompt.trim()}`);
  return runAntigravityAcp({
    model,
    promptText: sections.join('\n\n'),
    promptImages,
    executable, env, platform, signal, timeoutMs,
    collect: ({ images: inlineImages, workDir }) => {
      const files = readImageFiles(workDir);
      const preferred = files.find(file => /^banana-output\.(?:png|jpe?g|webp)$/i.test(file.name));
      let bytes;
      if (preferred) bytes = readOutputFile(preferred.path);
      else if (inlineImages.length === 1) bytes = inlineImages[0].bytes;
      else if (inlineImages.length > 1) throw new Error('Antigravity CLI returned multiple images. Nano Banana 3 accepts 1 image per call.');
      else {
        const output = files.find(file => /\.(?:png|jpe?g|webp)$/i.test(file.name));
        if (!output) throw new Error('Antigravity CLI returned no image. Try again or check Antigravity CLI sign-in.');
        bytes = readOutputFile(output.path);
      }
      const detected = imageFormat(bytes);
      if (!detected) throw new Error('Antigravity CLI returned an unrecognized image format.');
      return { bytes, mimeType: detected.mimeType, format: detected.format };
    },
  });
}
