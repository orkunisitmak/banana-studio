import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const AGY_COMMAND = 'agy';
export const isAntigravityDesktopRuntime = () => process.env.BANANA_RUNTIME === 'local';

const windowsExtensions = (env: NodeJS.ProcessEnv): string[] => {
  const extensions = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map(ext => ext.trim().toLowerCase()).filter(Boolean);
  return [...new Set(['.exe', '.cmd', '.bat', '.com', ...extensions])];
};

const candidateNames = (platform: string, env: NodeJS.ProcessEnv): string[] => {
  if (platform !== 'win32') return [AGY_COMMAND];
  const extensions = windowsExtensions(env);
  return [AGY_COMMAND, ...extensions.map(ext => AGY_COMMAND + ext)];
};

const isFile = (candidate: string, platform: string): boolean => {
  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return false;
    if (platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export function findAgyExecutable(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string | null {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const pathEntries = (env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').map(entry => entry.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const extraEntries = platform === 'win32'
    ? [
        env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin') : '',
        env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Antigravity', 'bin') : '',
        env.APPDATA ? path.join(env.APPDATA, 'Antigravity', 'bin') : '',
      ]
    : [
        path.join(home, '.local', 'bin'),
        path.join(home, '.antigravity', 'bin'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
      ];
  const directories = [...new Set([...pathEntries, ...extraEntries.filter(Boolean)])];
  const names = candidateNames(platform, env);
  for (const directory of directories) {
    for (const name of names) {
      const candidate = path.join(directory, name);
      if (isFile(candidate, platform)) return candidate;
    }
  }
  return null;
}

export function isAntigravityCliAvailable(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): boolean {
  return findAgyExecutable(env, platform) !== null;
}
