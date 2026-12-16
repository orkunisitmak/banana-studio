import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Text tasks through the official Codex CLI signed in with a ChatGPT plan.
 * Desktop only: the app never reads or forwards Codex credentials; it runs
 * the user's own `codex` binary, which uses its own login. */
const TIMEOUT_MS = 240_000;
const exe = process.platform === 'win32' ? 'codex.exe' : 'codex';

const codexHome = () => process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex');

// A Finder- or Explorer-launched app has a minimal PATH; check the usual install locations too.
const candidateDirectories = () => {
  const home = os.homedir();
  return [...(process.env.PATH || '').split(path.delimiter),
    ...(process.platform === 'win32'
      ? [path.join(process.env.APPDATA || '', 'npm'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'codex')]
      : ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local/bin'), path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), path.join(home, '.volta/bin')]),
  ].filter(Boolean);
};

const isFile = (file: string) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/** `npm install -g @openai/codex` on Windows puts only codex.cmd/.ps1 shims and a Node
 * launcher in the npm directory; the native codex.exe is inside the platform package. */
export const npmCodexExecutable = (shimDirectory: string, arch: string = process.arch): string | null => {
  const [triple, platformPackage] = arch === 'arm64'
    ? ['aarch64-pc-windows-msvc', 'codex-win32-arm64'] : ['x86_64-pc-windows-msvc', 'codex-win32-x64'];
  const scope = path.join(shimDirectory, 'node_modules', '@openai');
  return [path.join(scope, 'codex', 'node_modules', '@openai', platformPackage), path.join(scope, platformPackage), path.join(scope, 'codex')]
    .map(root => path.join(root, 'vendor', triple, 'bin', 'codex.exe')).find(isFile) ?? null;
};

export const findCodexBinary = (): string | null => {
  const configured = process.env.CODEX_BIN?.trim();
  if (configured) {
    if (!path.isAbsolute(configured)) return null;
    // Windows .cmd/.bat shims cannot be started without a shell, and the prompt must never pass through one.
    // Start the executable the shim would have launched instead.
    if (/\.(cmd|bat|ps1)$/i.test(configured)) return process.platform === 'win32' ? npmCodexExecutable(path.dirname(configured)) : null;
    return fs.existsSync(configured) ? configured : null;
  }
  for (const directory of candidateDirectories()) {
    const file = path.join(directory, exe);
    if (isFile(file)) return file;
    if (process.platform === 'win32' && isFile(path.join(directory, 'codex.cmd'))) {
      const native = npmCodexExecutable(directory);
      if (native) return native;
    }
  }
  return null;
};

/** True when Codex stores a ChatGPT sign-in. Only the auth mode is inspected. */
export const hasChatGPTLogin = (): boolean => {
  try { return JSON.parse(fs.readFileSync(path.join(codexHome(), 'auth.json'), 'utf8'))?.auth_mode === 'chatgpt'; }
  catch { return false; }
};

let cached: { at: number; value: boolean } | undefined;
export const codexAvailable = (): boolean => {
  if (process.env.BANANA_RUNTIME !== 'local' || process.env.CODEX_ENABLED === 'false') return false;
  if (cached && Date.now() - cached.at < 15_000) return cached.value;
  const value = !!findCodexBinary() && hasChatGPTLogin();
  cached = { at: Date.now(), value };
  return value;
};

// Only what Codex needs to run and reach the network. Provider keys and server
// secrets in this process's environment never reach the child, so Codex cannot
// silently switch to an API key such as OPENAI_API_KEY.
const ENV_ALLOWLIST = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TEMP', 'TMP', 'CODEX_HOME',
  'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  'SystemRoot', 'WINDIR', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'COMSPEC', 'PATHEXT'];
export const codexEnvironment = (binary: string): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = Object.fromEntries(ENV_ALLOWLIST.filter(name => process.env[name]).map(name => [name, process.env[name]]));
  // npm installs `codex` as a Node script; the app's bundled Node satisfies its shebang.
  env.PATH = [...new Set([path.dirname(binary), path.dirname(process.execPath), ...candidateDirectories()])].join(path.delimiter);
  return env;
};

export const runCodex = (binary: string, args: string[], prompt: string, signal?: AbortSignal) => new Promise<{ threadId: string; message: string }>((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  // The prompt goes through stdin, never through a shell or the argument list.
  const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: codexEnvironment(binary) });
  let threadId = '', message = '', failure = '', lastError = '', buffer = '', stderr = '';
  let stopped: Error | undefined;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = (error: Error) => {
    if (stopped) return;
    stopped = error;
    child.kill('SIGTERM');
    killTimer = setTimeout(() => child.kill('SIGKILL'), 2_000);
  };
  const timer = setTimeout(() => stop(Object.assign(new Error('Codex did not finish the request in time.'), { name: 'TimeoutError' })), TIMEOUT_MS);
  const abort = () => stop(Object.assign(new Error('The Codex request was cancelled.'), { name: 'AbortError' }));
  signal?.addEventListener('abort', abort, { once: true });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 4_100_000) { stop(new Error('Codex output exceeds the response limit.')); return; }
    for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) {
      const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
      try {
        const event = JSON.parse(line);
        if (event.type === 'thread.started' && typeof event.thread_id === 'string') threadId = event.thread_id;
        if (event.type === 'item.completed' && event.item?.type === 'agent_message' && event.item.text) message = String(event.item.text);
        if (event.type === 'turn.failed') failure = String(event.error?.message || 'Codex reported an error.');
        // Codex also reports stream errors it retries ("Reconnecting... 1/5") as `error`; only a failed turn or exit ends the run.
        if (event.type === 'error') lastError = String(event.message || 'Codex reported an error.');
      } catch { /* Ignore non-JSON progress lines. */ }
    }
  });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
  const cleanup = () => { clearTimeout(timer); clearTimeout(killTimer); signal?.removeEventListener('abort', abort); };
  child.on('error', error => { cleanup(); reject(error); });
  child.on('close', code => {
    cleanup();
    if (stopped) return reject(stopped);
    if (failure) return reject(new Error(failure));
    if (code !== 0) return reject(new Error(lastError || `Codex exited with code ${code}. ${stderr.trim().split('\n').at(-1) || ''}`.trim()));
    if (!/^[a-zA-Z0-9-]{1,128}$/.test(threadId)) return reject(new Error('Codex did not report a session.'));
    resolve({ threadId, message });
  });
  child.stdin.on('error', () => { /* An early exit is reported by 'close'. */ });
  child.stdin.end(prompt);
});

export const writeReference = (directory: string, value: string, index: number): string => {
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/);
  if (!match) throw new Error('This reference could not be prepared for Codex.');
  const file = path.join(directory, `image-${index + 1}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`);
  fs.writeFileSync(file, Buffer.from(match[2], 'base64'), { mode: 0o600 });
  return file;
};
