import fs from 'node:fs';
import path from 'node:path';

/** The desktop shells start this server with an empty environment (no PATH),
 * so system tools are called by absolute path, never looked up by name. */

const WINDOWS = process.platform === 'win32';
const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
const system32 = path.join(systemRoot, 'System32');
const first = (...candidates) => candidates.find(file => { try { return fs.statSync(file).isFile(); } catch { return false; } }) ?? candidates[0];

export const TOOLS = WINDOWS ? {
  nvidiaSmi: first(path.join(system32, 'nvidia-smi.exe'), 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'),
  powershell: path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  taskkill: path.join(system32, 'taskkill.exe'),
  tar: path.join(system32, 'tar.exe'),
} : {
  nvidiaSmi: first('/usr/bin/nvidia-smi', '/usr/local/bin/nvidia-smi'),
  systemProfiler: '/usr/sbin/system_profiler',
  tar: '/usr/bin/tar',
  open: '/usr/bin/open',
};

/** Variables an engine needs to run. Built from an allowlist so provider keys
 * and other server configuration never reach Ollama or ComfyUI. */
const PASS = WINDOWS
  ? ['SystemRoot', 'WINDIR', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData',
    'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'COMPUTERNAME', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'CUDA_PATH', 'OLLAMA_MODELS']
  : ['HOME', 'USER', 'TMPDIR', 'LANG', 'OLLAMA_MODELS'];
export function engineEnv(extra = {}) {
  const env = {};
  for (const name of PASS) if (process.env[name]) env[name] = process.env[name];
  if (WINDOWS) {
    env.SystemRoot ??= systemRoot;
    env.SystemDrive ??= systemRoot.slice(0, 2);
    env.ProgramFiles ??= `${env.SystemDrive}\\Program Files`;
    env.ProgramData ??= `${env.SystemDrive}\\ProgramData`;
    env.PATHEXT = '.COM;.EXE;.BAT;.CMD';
    env.PATH = [system32, systemRoot, path.join(system32, 'Wbem'), path.join(system32, 'WindowsPowerShell', 'v1.0')].join(';');
  } else env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin';
  return { ...env, ...extra };
}
