import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LocalWorkspace } from '../desktop/server/store.mjs';

// The real desktop server process and store; its routes and the image runner are replaced, and
// its wake timer runs fast.
const runner = `export class ImageJobWait extends Error {}
  export const runImageJob=async(_db,{id})=>{process.stdout.write(JSON.stringify({ran:id})+'\\n');if(id!=='next')throw new Error('Storage is unavailable');};`;
const route = `export default (_req,res)=>res.status(200).json({fal:process.env.FAL_KEY??null,openai:process.env.OPENAI_API_KEY??null});
  export const handleFalVideo=()=>{};export const admitProvider=()=>{};export const reconcileFalCosts=async()=>{};`;
const { outputFiles } = await build({ entryPoints: ['desktop/server/main.mjs'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  banner: { js: 'const setInterval=(run,ms)=>globalThis.setInterval(run,ms/100);' },
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /\/api\// }, args => ({ path: args.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: args.path.endsWith('/imageJobRunner.ts') ? runner : route }));
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') || args.kind === 'entry-point' ? undefined : { path: import.meta.resolve(args.path), external: true });
  } }] });
const bootstrap = 'a'.repeat(64);

function start(t, jobs, launch) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-queue-')), file = path.join(directory, 'server.mjs'), data = path.join(directory, 'data');
  fs.writeFileSync(file, outputFiles[0].contents);
  const store = new LocalWorkspace(data);
  for (const id of jobs) store.workerRpc('enqueue_image_job', { p_id: id, p_metadata: {}, p_payload: { id, model: 'gpt-image-2.6-sunburst', provider: 'openai', prompt: 'p', displayPrompt: 'p', aspectRatio: '1:1', resolution: '1K', referenceImages: [], privateReferencePaths: [] } });
  store.close();
  const server = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] });
  t.after(async () => {
    if (server.exitCode === null) { const closed = new Promise(resolve => server.once('close', resolve)); server.kill('SIGKILL'); await closed; }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const send = message => server.stdin.write(JSON.stringify(message) + '\n');
  send({ dataDirectory: data, webRoot: directory, bootstrap, ...launch });
  return { send, output: readline.createInterface({ input: server.stdout }) };
}

test('two image jobs that keep failing do not stop the next image from starting', { timeout: 20_000 }, async t => {
  const { output } = start(t, ['stuck-1', 'stuck-2', 'next'], {});
  const ran = [];
  for await (const line of output) {
    const { ran: id } = JSON.parse(line);
    if (id && ran.push(id) === 3) break;
  }
  assert.deepEqual(ran.sort(), ['next', 'stuck-1', 'stuck-2']);
});

test('queued images and accepted tasks wait for the first key message, and an incomplete one switches nothing off', { timeout: 20_000 }, async t => {
  const ran = [], ready = Promise.withResolvers(), started = Promise.withResolvers();
  const { send, output } = start(t, ['next'], { keysPending: true });
  output.on('line', line => {
    const event = JSON.parse(line);
    if (event.ran) { ran.push(event.ran); started.resolve(); } else ready.resolve(event.origin);
  });
  const origin = await ready.promise;
  const opened = await fetch(`${origin}/local/bootstrap`, { headers: { 'X-Banana-Bootstrap': bootstrap }, redirect: 'manual' });
  const headers = { Cookie: opened.headers.get('set-cookie').split(';')[0], Origin: origin };
  const call = async (name, method = 'GET') => (await fetch(`${origin}/api/${name}`, { method, headers })).json();
  assert.deepEqual(await call('fal-status'), { status: 'RUNNING' });
  // Every finished request wakes the queue too.
  assert.deepEqual(await call('fal-image-generate', 'POST'), { fal: null, openai: null });
  assert.deepEqual(ran, []);

  // The key store answered, although it could not read a single key.
  send({ action: 'keys', keys: {}, incomplete: true, removed: [] });
  await started.promise;
  const settles = async expected => {
    for (;;) {
      const keys = await call('fal-status');
      if (keys.fal === expected.fal && keys.openai === expected.openai) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await settles({ fal: null, openai: null });
  send({ action: 'keys', keys: { FAL_KEY: 'fal-1', OPENAI_API_KEY: 'openai-1' } });
  await settles({ fal: 'fal-1', openai: 'openai-1' });
  send({ action: 'keys', keys: { OPENAI_API_KEY: 'openai-2' }, incomplete: true, removed: [] });
  await settles({ fal: 'fal-1', openai: 'openai-2' });
  send({ action: 'keys', keys: { OPENAI_API_KEY: 'openai-3' }, incomplete: true, removed: ['FAL_KEY'] });
  await settles({ fal: null, openai: 'openai-3' });
  send({ action: 'keys', keys: { FAL_KEY: 'fal-2' } });
  await settles({ fal: 'fal-2', openai: null });
});
