import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readImageDimensions } from './imageDimensions.js';
import { providerImageData } from './providerMedia.js';

/** Nano Banana 3 and text tasks through the official Antigravity CLI (`agy acp`)
 * signed in with a Google / Gemini subscription.
 * Desktop only: the app never reads or forwards credentials; it spawns the
 * user's own `agy` binary with isolated runtime settings so global MCP servers
 * or user prompts cannot interfere. */
const TIMEOUT_MS = 240_000;
const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;
const MAX_MESSAGE_CHARS = 4_100_000;
const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
export const ANTIGRAVITY_APP_DATA_DIR = 'banana-acp';
export const ANTIGRAVITY_DEFAULT_MODEL = 'gemini-4-hydrogen';

export const antigravityHome = () => process.env.ANTIGRAVITY_HOME?.trim() || path.join(os.homedir(), '.gemini');

const candidateDirectories = () => {
  const home = os.homedir();
  return [...(process.env.PATH || '').split(path.delimiter),
    ...(process.platform === 'win32'
      ? [
          path.join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity'),
          path.join(process.env.LOCALAPPDATA || '', 'Programs', 'agy'),
          path.join(home, '.local', 'bin'),
          path.join(process.env.APPDATA || '', 'npm'),
        ]
      : [
          path.join(home, '.local/bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          path.join(home, '.npm-global/bin'),
          path.join(home, '.bun/bin'),
          path.join(home, '.volta/bin'),
        ]),
  ].filter(Boolean);
};

const isFile = (file: string) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

export const findAntigravityBinary = (): string | null => {
  const configured = process.env.AGY_BIN?.trim();
  if (configured) {
    if (!path.isAbsolute(configured)) return null;
    if (/\.(cmd|bat|ps1)$/i.test(configured)) return null;
    return isFile(configured) ? configured : null;
  }
  for (const directory of candidateDirectories()) {
    const file = path.join(directory, exe);
    if (isFile(file)) return file;
  }
  return null;
};

/** True when Antigravity stores a Google OAuth sign-in rather than a Gemini API key override. */
export const hasAntigravityLogin = (): boolean => {
  const home = antigravityHome();
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(home, 'antigravity-cli', 'settings.json'), 'utf8'));
    if (settings?.modelProvider === 'gemini') return false;
  } catch { /* No CLI settings override; inspect sign-in state markers below. */ }
  return [
    path.join(home, 'antigravity-cli', 'installation_id'),
    path.join(home, 'antigravity', 'antigravity_state.pbtxt'),
    path.join(home, 'antigravity-cli', 'conversation_summaries.db'),
  ].some(marker => fs.existsSync(marker));
};

let cached: { key: string; at: number; value: boolean } | undefined;
export const antigravityAvailable = (): boolean => {
  if (process.env.BANANA_RUNTIME !== 'local' || process.env.ANTIGRAVITY_ENABLED === 'false') return false;
  const key = `${antigravityHome()}\0${process.env.AGY_BIN || ''}`;
  if (cached && cached.key === key && Date.now() - cached.at < 15_000) return cached.value;
  const value = !!findAntigravityBinary() && hasAntigravityLogin();
  cached = { key, at: Date.now(), value };
  return value;
};

// Only what Antigravity needs to run and reach Google services. Provider API
// keys and server secrets never reach the child, so `agy` cannot silently
// switch to a keyed API such as GEMINI_API_KEY.
const ENV_ALLOWLIST = [
  'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TEMP', 'TMP',
  'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'SystemRoot', 'WINDIR', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'COMSPEC', 'PATHEXT',
];

export const antigravityEnvironment = (binary: string): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = Object.fromEntries(ENV_ALLOWLIST.filter(name => process.env[name]).map(name => [name, process.env[name]]));
  env.PATH = [...new Set([path.dirname(binary), path.dirname(process.execPath), ...candidateDirectories()])].join(path.delimiter);
  return env;
};

export const antigravityAcpArguments = (geminiDir: string, appDataDir: string = ANTIGRAVITY_APP_DATA_DIR): string[] => [
  'acp',
  '--gemini-dir', geminiDir,
  '--app-data-dir', appDataDir,
  '--include-default-customizations=false',
  '--sandbox',
];

export type AcpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface RunAntigravityAcpOptions {
  binary: string;
  geminiDir: string;
  workdir: string;
  promptBlocks: AcpContentBlock[];
  model?: string;
  thoughtLevel?: string;
  appDataDir?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const isAuthErrorMessage = (message: string): boolean =>
  /auth|login|unauthenticated|credential|sign in/i.test(message);

export const antigravityErrorMessage = (error: unknown): string => {
  if ((error as any)?.name === 'AbortError') return 'The Antigravity request was cancelled.';
  if ((error as any)?.name === 'TimeoutError') return 'Antigravity did not finish the request in time.';
  if ((error as any)?.status === 401) return 'Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.';
  if ((error as any)?.status === 404) return 'Gemini plan (Antigravity) is available only in the desktop app.';
  const raw = error instanceof Error ? error.message : String(error || 'Antigravity request failed.');
  if (/quota|rate limit|capacity|resource_exhausted|429/i.test(raw)) {
    return 'Antigravity reported a Google plan usage or rate limit. Try again later or switch provider in AI settings.';
  }
  if (isAuthErrorMessage(raw)) {
    return 'Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.';
  }
  const cleaned = raw.replaceAll(os.homedir(), '~').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 300) || 'Antigravity request failed.';
};

/** Execute a sequential JSON-RPC 2.0 ACP session against `agy acp` and wait for process teardown before resolving. */
export const runAntigravityAcp = ({
  binary,
  geminiDir,
  workdir,
  promptBlocks,
  model = ANTIGRAVITY_DEFAULT_MODEL,
  thoughtLevel = 'medium',
  appDataDir = ANTIGRAVITY_APP_DATA_DIR,
  signal,
  timeoutMs = TIMEOUT_MS,
}: RunAntigravityAcpOptions): Promise<{ sessionId: string; message: string }> => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }

  const child = spawn(binary, antigravityAcpArguments(geminiDir, appDataDir), {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: antigravityEnvironment(binary),
  });

  let sessionId = '';
  let message = '';
  let buffer = '';
  let stderr = '';
  let settled = false;
  let completed = false;
  let stopped: Error | undefined;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let forceResolveTimer: ReturnType<typeof setTimeout> | undefined;

  const send = (payload: Record<string, unknown>) => {
    if (child.stdin.writable && !child.stdin.destroyed) {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    }
  };

  const terminateChild = () => {
    try { child.stdin.end(); } catch { /* Ignore closed pipe. */ }
    if (child.exitCode === null && !child.killed) {
      try { child.kill('SIGTERM'); } catch { /* Process may have exited. */ }
      killTimer = setTimeout(() => {
        if (child.exitCode === null) {
          try { child.kill('SIGKILL'); } catch { /* Ignore exit race. */ }
        }
      }, 2_000);
    }
  };

  const cleanup = () => {
    clearTimeout(timer);
    clearTimeout(killTimer);
    clearTimeout(forceResolveTimer);
    signal?.removeEventListener('abort', abort);
  };

  const finishSuccess = () => {
    if (settled) return;
    settled = true;
    cleanup();
    resolve({ sessionId, message });
  };

  const finishError = (error: Error) => {
    if (settled) return;
    settled = true;
    cleanup();
    reject(error);
  };

  const stop = (error: Error) => {
    if (stopped || settled) return;
    clearTimeout(forceResolveTimer);
    stopped = error;
    if (sessionId) {
      try { send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }); } catch { /* Best effort. */ }
    }
    terminateChild();
    forceResolveTimer = setTimeout(() => finishError(error), 3_000);
  };

  const timer = setTimeout(
    () => stop(Object.assign(new Error('Antigravity did not finish the request in time.'), { name: 'TimeoutError' })),
    timeoutMs,
  );
  const abort = () => stop(Object.assign(new Error('The Antigravity request was cancelled.'), { name: 'AbortError' }));
  signal?.addEventListener('abort', abort, { once: true });

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    if (buffer.length > MAX_MESSAGE_CHARS * 2) {
      stop(new Error('Antigravity output exceeds the response limit.'));
      return;
    }
    for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let msg: any;
      try { msg = JSON.parse(line); } catch { continue; }

      if (stopped || completed || settled) return;
      if (msg.method === 'session/request_permission') {
        send({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
        stop(new Error('Antigravity requested a tool permission that the desktop app cannot grant.'));
        return;
      }
      if ((msg.id === 3 || msg.id === 4) && msg.error) {
        stop(new Error('Antigravity rejected the selected ' + (msg.id === 3 ? 'model' : 'thinking level') + '.'));
        return;
      }
      if (msg.method === 'session/update') {
        const update = msg.params?.update;
        if (update?.sessionUpdate === 'agent_message_chunk' && typeof update.content?.text === 'string') {
          message += update.content.text;
          if (message.length > MAX_MESSAGE_CHARS) {
            stop(new Error('Antigravity response exceeds the output limit.'));
            return;
          }
        }
        continue;
      }

      if (msg.id === 1) {
        if (msg.error) {
          stop(new Error(String(msg.error.message || 'Antigravity ACP initialization failed.')));
          return;
        }
        send({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: workdir, mcpServers: [] } });
      } else if (msg.id === 2) {
        if (msg.error) {
          const text = String(msg.error.message || 'Antigravity could not start a session.');
          stop(isAuthErrorMessage(text)
            ? Object.assign(new Error('Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.'), { status: 401 })
            : new Error(text));
          return;
        }
        const id = msg.result?.sessionId;
        if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(id)) {
          stop(new Error('Antigravity did not report a valid session.'));
          return;
        }
        sessionId = id;
        send({ jsonrpc: '2.0', id: 3, method: 'session/set_config_option', params: { sessionId, configId: 'model', value: model } });
      } else if (msg.id === 3) {
        send({ jsonrpc: '2.0', id: 4, method: 'session/set_config_option', params: { sessionId, configId: 'thought_level', value: thoughtLevel } });
      } else if (msg.id === 4) {
        send({ jsonrpc: '2.0', id: 5, method: 'session/prompt', params: { sessionId, prompt: promptBlocks } });
      } else if (msg.id === 5) {
        if (msg.error) {
          const text = String(msg.error.message || 'Antigravity reported an error.');
          stop(isAuthErrorMessage(text)
            ? Object.assign(new Error('Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.'), { status: 401 })
            : new Error(text));
          return;
        }
        if (msg.result?.stopReason !== 'end_turn') {
          stop(new Error('Antigravity stopped before completing the request.'));
          return;
        }
        completed = true;
        terminateChild();
        forceResolveTimer = setTimeout(finishSuccess, 3_000);
      }
    }
  });

  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  child.stdin.on('error', () => { /* An early exit is reported by 'close'. */ });
  child.on('error', error => finishError(error));
  child.on('close', code => {
    if (stopped) return finishError(stopped);
    if (completed) return finishSuccess();
    const detail = stderr.trim().split('\n').at(-1) || '';
    const text = `Antigravity exited with code ${code}.${detail ? ` ${detail}` : ''}`;
    finishError(isAuthErrorMessage(text)
      ? Object.assign(new Error('Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.'), { status: 401 })
      : new Error(text));
  });

  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } });
});

export const writeReference = (directory: string, value: string, index: number): string => {
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/i);
  if (!match) throw new Error('This reference could not be prepared for Antigravity.');
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const file = path.join(directory, `image-${index + 1}.${ext}`);
  fs.writeFileSync(file, Buffer.from(match[2], 'base64'), { mode: 0o600 });
  return file;
};

export const detectImageFormat = (bytes: Buffer, filePath: string): 'png' | 'jpeg' | 'webp' => {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp';
  }
  const extension = path.extname(filePath).slice(1).toLowerCase();
  if (extension === 'png') return 'png';
  if (extension === 'webp') return 'webp';
  return 'jpeg';
};

export const detectImageMediaType = (bytes: Buffer, filePath: string): 'image/png' | 'image/jpeg' | 'image/webp' =>
  `image/${detectImageFormat(bytes, filePath)}`;

const isCompleteRasterImage = (bytes: Buffer, format: 'png' | 'jpeg' | 'webp'): boolean => {
  switch (format) {
    case 'png':
      return bytes.length >= 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        && bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082';
    case 'jpeg':
      return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8
        && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
    case 'webp':
      return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF'
        && bytes.toString('ascii', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length;
  }
};

const isImageFile = (file: string) => /\.(png|jpe?g|webp)$/i.test(file);

const collectImmediateImages = (directory: string, exclude: Set<string>): string[] => {
  if (!fs.existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !isImageFile(entry.name)) continue;
    const candidate = path.join(directory, entry.name);
    let real: string;
    try { real = fs.realpathSync(candidate); } catch { continue; }
    if (!exclude.has(real)) files.push(real);
  }
  return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
};

export const findGeneratedImage = (
  tempRoot: string,
  geminiDir: string,
  workdir: string,
  sessionId: string,
  message: string,
  referencePaths: string[],
): string | null => {
  let realRoot: string;
  try { realRoot = fs.realpathSync(tempRoot); } catch { return null; }
  const exclude = new Set(referencePaths.map(file => {
    try { return fs.realpathSync(file); } catch { return path.resolve(file); }
  }));

  const normalizedMessage = message.replace(/file:\/\//gi, '');
  const pathPattern = /(?:\/|[A-Za-z]:\\)[^\s"'`<>]+\.(?:png|jpe?g|webp)/gi;
  for (const rawMatch of normalizedMessage.match(pathPattern) || []) {
    const candidate = rawMatch.replace(/[.,;:!?)]+$/, '');
    try {
      const real = fs.realpathSync(candidate);
      if (real.startsWith(realRoot + path.sep)
        && !real.includes(`${path.sep}.system_generated${path.sep}`)
        && fs.statSync(real).isFile()
        && !exclude.has(real)) {
        return real;
      }
    } catch { /* Ignore non-existent paths in prose. */ }
  }

  const brainRoot = path.join(geminiDir, ANTIGRAVITY_APP_DATA_DIR, 'brain');
  const sessionImages = collectImmediateImages(path.join(brainRoot, sessionId), exclude);
  if (sessionImages.length) return sessionImages[0];

  if (fs.existsSync(brainRoot)) {
    const subagentImages: string[] = [];
    for (const entry of fs.readdirSync(brainRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      subagentImages.push(...collectImmediateImages(path.join(brainRoot, entry.name), exclude));
    }
    if (subagentImages.length) {
      subagentImages.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      return subagentImages[0];
    }
  }

  const workdirImages = collectImmediateImages(workdir, exclude);
  return workdirImages[0] ?? null;
};

export const buildAntigravityImagePrompt = (
  { prompt, aspectRatio, resolution, size, systemPrompt }: { prompt: string; aspectRatio?: string; resolution?: string; size?: string; systemPrompt?: string },
  imagePaths: string[],
): string => {
  const specs: string[] = [];
  if (typeof size === 'string' && /^\d+x\d+$/.test(size)) {
    specs.push(`Canvas: ${size.replace('x', ' × ')} pixels, or the closest supported size with exactly the same aspect ratio.`);
  } else if (aspectRatio && aspectRatio !== 'auto') {
    specs.push(`Aspect ratio: ${aspectRatio}.`);
  } else if (aspectRatio === 'auto') {
    specs.push('Aspect ratio: auto (match the primary reference image if editing, or choose the natural framing for the scene).');
  }
  if (resolution) specs.push(`Resolution: ${resolution}.`);
  const refs = imagePaths.length
    ? [
        `Reference images attached in order (${imagePaths.length} total):`,
        ...imagePaths.map((file, index) => `Image ${index + 1}: ${file}`),
        'Pass every attached reference image path verbatim in order to the image-generator subagent and instruct it to use each image as the request describes.',
      ]
    : [];
  const trimmedSystem = systemPrompt?.trim();
  return [
    'Invoke your built-in image-generator subagent (TypeName: "image-generator") to generate exactly one image with Nano Banana 3.',
    'Do not write code, run commands, edit files, or call any external API. Wait for the image-generator subagent to finish, then reply with ONLY the exact saved image file path.',
    ...specs,
    ...(trimmedSystem ? ['System instructions:', trimmedSystem] : []),
    ...refs,
    '',
    'Image request:',
    prompt,
  ].filter(line => line !== '').join('\n');
};

export interface AntigravityImageRequest {
  db?: any;
  prompt: string;
  aspectRatio?: string;
  resolution?: string;
  size?: string;
  thinkingLevel?: string;
  systemPrompt?: string;
  references?: Array<{ url: string }>;
  imageData?: (url: string) => Promise<string>;
  signal?: AbortSignal;
}

export interface AntigravityImageResult {
  bytes: Buffer;
  format: 'png' | 'jpeg' | 'webp';
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  dimensions: string | undefined;
  requestId: string;
}

const mapThoughtLevel = (thinkingLevel?: string): string => {
  switch (String(thinkingLevel || '').toLowerCase()) {
    case 'minimal':
    case 'low':
      return 'low';
    case 'high':
      return 'high';
    default:
      return 'medium';
  }
};

/** Generate one Nano Banana 3 image via a local signed-in `agy acp` subprocess. */
export async function requestAntigravityImage({
  db,
  prompt,
  aspectRatio,
  resolution,
  size,
  thinkingLevel,
  systemPrompt,
  references = [],
  imageData,
  signal,
}: AntigravityImageRequest): Promise<AntigravityImageResult> {
  if (process.env.BANANA_RUNTIME !== 'local' || process.env.ANTIGRAVITY_ENABLED === 'false') {
    throw Object.assign(new Error('Gemini plan (Antigravity) image generation is available only in the desktop app.'), { status: 404 });
  }
  const binary = findAntigravityBinary();
  if (!binary || !hasAntigravityLogin()) {
    throw Object.assign(new Error('Install the Antigravity CLI (`agy`) and run `agy login` with your Google account.'), { status: 401 });
  }
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), `banana-agy-${randomUUID().slice(0, 8)}-`));
  const workdir = path.join(tempRoot, 'work');
  const geminiDir = path.join(tempRoot, '.gemini');
  const resolveImage = imageData ?? ((url: string) => providerImageData(db, url));
  try {
    fs.mkdirSync(workdir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(geminiDir, { recursive: true, mode: 0o700 });
    const images: string[] = [];
    for (const [index, ref] of references.entries()) {
      images.push(writeReference(workdir, await resolveImage(ref.url), index));
    }
    const { sessionId, message } = await runAntigravityAcp({
      binary,
      geminiDir,
      workdir,
      thoughtLevel: mapThoughtLevel(thinkingLevel),
      promptBlocks: [{ type: 'text', text: buildAntigravityImagePrompt({ prompt, aspectRatio, resolution, size, systemPrompt }, images) }],
      signal,
    });
    const outputFile = findGeneratedImage(tempRoot, geminiDir, workdir, sessionId, message, images);
    if (!outputFile) {
      throw Object.assign(new Error(`Antigravity finished without an image. ${message}`.trim()), { status: 502 });
    }
    if (fs.statSync(outputFile).size > MAX_OUTPUT_BYTES) throw new Error('Generated image exceeds the output limit.');
    const bytes = fs.readFileSync(outputFile);
    if (bytes.length > MAX_OUTPUT_BYTES) {
      throw new Error('Generated image exceeds the output limit.');
    }
    const format = detectImageFormat(bytes, outputFile);
    if (!isCompleteRasterImage(bytes, format)) {
      throw Object.assign(new Error('Antigravity returned an incomplete or unsupported image.'), { status: 502 });
    }
    return {
      bytes,
      format,
      contentType: `image/${format}`,
      dimensions: readImageDimensions(bytes),
      requestId: sessionId,
    };
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* Best-effort temp cleanup. */ }
  }
}
