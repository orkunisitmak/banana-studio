import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Runs the real script as Windows with a synthetic archive and stops at the extraction command.
const preload = `
import fs from 'node:fs';
import child from 'node:child_process';
import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
const archive = Buffer.from('synthetic archive');
const release = { url: 'https://nodejs.org/dist/synthetic.zip', archiveSha256: createHash('sha256').update(archive).digest('hex') };
Object.defineProperty(process, 'platform', { value: 'win32' });
Object.defineProperty(process, 'arch', { value: 'x64' });
const read = fs.readFileSync;
fs.readFileSync = (file, ...rest) => String(file).endsWith('node-runtime.json') ? JSON.stringify({ version: '0', releases: { 'win32-x64': release } }) : read(file, ...rest);
globalThis.fetch = async () => new Response(archive);
child.execFileSync = command => { console.log('extracts with ' + command); process.exitCode = 0; throw Object.assign(new Error('stop'), { stack: 'stop' }); };
syncBuiltinESMExports();`;

test('the Windows runtime is unpacked with the system tar, never with one found in PATH', () => {
  const script = fileURLToPath(new URL('../scripts/fetch-node-runtime.mjs', import.meta.url));
  const { stdout, stderr } = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, script],
    { encoding: 'utf8', env: { ...process.env, SystemRoot: path.join('C:', 'Windows') } });
  assert.equal(stdout.trim(), `extracts with ${path.join('C:', 'Windows', 'System32', 'tar.exe')}`, stderr);
});
