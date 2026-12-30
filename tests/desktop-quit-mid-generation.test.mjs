import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LocalWorkspace } from '../desktop/server/store.mjs';

// The real desktop server, store and image runner, quit and reopened in the middle of a paid
// image. Only the provider is replaced: every request goes to a local stand-in that counts
// submissions. The server's timers run fast.
const root = fileURLToPath(new URL('..', import.meta.url));
const local = { auth: 'auth.mjs', openaiGuard: 'guard.mjs', imageJobQueue: 'queue.mjs', providerMedia: 'providerMedia.mjs', rasterCodec: 'rasterCodec.mjs' };
const { outputFiles } = await build({ entryPoints: ['desktop/server/main.mjs'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  banner: { js: `const setInterval=(run,ms)=>globalThis.setInterval(run,ms/100);
    const fetch=(url,options)=>String(url).startsWith('data:')?globalThis.fetch(url,options):globalThis.fetch(process.env.BANANA_TEST_PROVIDER+new URL(url).pathname,options);` },
  plugins: [{ name: 'local-workspace', setup(b) {
    // The same replacements as scripts/build-desktop.mjs.
    b.onResolve({ filter: /(auth|openaiGuard|imageJobQueue|providerMedia|rasterCodec)\.(js|ts)$/ }, args =>
      path.dirname(path.resolve(args.resolveDir, args.path)) === path.join(root, 'api', '_lib')
        ? { path: path.join(root, 'desktop/server', local[path.basename(args.path).replace(/\.(js|ts)$/, '')]) } : undefined);
    b.onResolve({ filter: /^[^./]/ }, args => args.path.startsWith('node:') || args.kind === 'entry-point' ? undefined : { path: import.meta.resolve(args.path), external: true });
  } }] });

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const BOOTSTRAP = 'a'.repeat(64);
const ID = 'image-1', TASK = 'task-1';
// BananaStudio.exe closes the server's input and kills it after this long.
const SHELL_EXIT_LIMIT_MS = 3_000;

async function openApp(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-quit-')), file = path.join(directory, 'server.mjs'), data = path.join(directory, 'data');
  fs.writeFileSync(file, outputFiles[0].contents);
  const provider = { submissions: 0, checks: 0, answersSubmissions: true, status: 'IN_PROGRESS' };
  const service = http.createServer((req, res) => {
    const reply = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    req.resume();
    if (req.method === 'POST') {
      provider.submissions++;
      if (provider.answersSubmissions) reply({ request_id: TASK });
    } else if (req.url.endsWith(`/requests/${TASK}/status`)) {
      provider.checks++;
      reply({ status: provider.status });
    } else if (req.url.endsWith(`/requests/${TASK}`)) reply({ images: [{ url: 'data:image/png;base64,' + PNG, content_type: 'image/png' }] });
    else reply({ billing_events: [], has_more: false, next_cursor: null });
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));

  let server, request;
  const stop = async end => {
    const closed = new Promise(resolve => server.once('close', resolve)), started = Date.now();
    end();
    await closed;
    request = undefined;
    return Date.now() - started;
  };
  // Only while the app is closed: the running server owns the database.
  const withStore = run => {
    const store = new LocalWorkspace(data);
    try { return run(store); } finally { store.close(); }
  };
  t.after(async () => {
    if (server?.exitCode === null && server.signalCode === null) await stop(() => server.kill('SIGKILL'));
    service.closeAllConnections();
    await new Promise(resolve => service.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return {
    provider, withStore,
    async open() {
      server = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, VERCEL_ENV: '', FAL_ENABLED: '', BANANA_TEST_PROVIDER: `http://127.0.0.1:${service.address().port}` } });
      const ready = new Promise(resolve => readline.createInterface({ input: server.stdout }).once('line', resolve));
      server.stdin.write(JSON.stringify({ dataDirectory: data, webRoot: directory, bootstrap: BOOTSTRAP, keys: { FAL_KEY: 'synthetic' } }) + '\n');
      const { origin } = JSON.parse(await ready);
      const opened = await fetch(`${origin}/local/bootstrap`, { headers: { 'X-Banana-Bootstrap': BOOTSTRAP }, redirect: 'manual' });
      const headers = { Cookie: opened.headers.get('set-cookie').split(';')[0], Origin: origin, 'Content-Type': 'application/json' };
      request = (route, body) => fetch(origin + route, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    },
    /** What both native shells do when the user quits. */
    quit: () => stop(() => server.stdin.end()),
    crash: () => stop(() => server.kill('SIGKILL')),
    enqueue: () => withStore(store => store.workerRpc('enqueue_image_job', { p_id: ID, p_metadata: {}, p_payload: {
      id: ID, model: 'seedream-5.5', provider: 'fal', prompt: 'A synthetic image', displayPrompt: 'A synthetic image', aspectRatio: '1:1', resolution: '1K',
      seedreamOptions: { mode: 'text-to-image' }, referenceImages: [], privateReferencePaths: [], folderId: null } })),
    /** Time that passes while the app is closed. */
    wait: ms => withStore(store => {
      const job = store.job(ID);
      if (job.retryAt) job.retryAt -= ms;
      if (job.claimedAt) job.claimedAt -= ms;
      if (job.dispatchedAt) job.dispatchedAt = new Date(Date.parse(job.dispatchedAt) - ms).toISOString();
      store.job(ID, job);
    }),
    /** The gallery's record of the image, as the interface reads it. */
    async image() {
      const answer = await request('/local/query', { table: 'generations', operation: 'select', columns: '*', filters: [{ column: 'id', operator: 'eq', value: ID }], single: true });
      return (await answer.json()).data;
    },
    file: async image => Buffer.from(await (await request('/storage/v1/object/authenticated/media/' + image.storage_path)).arrayBuffer()),
  };
}

// Stops with the test: a loop left running after a timeout would keep the process alive.
const until = async (check, signal) => {
  while (!await check()) {
    signal.throwIfAborted();
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};
const finished = async (app, signal) => {
  let image;
  await until(async () => !['pending', 'processing'].includes((image = await app.image()).status), signal);
  return image;
};

for (const how of ['quit', 'crash']) test(`an image the provider accepted before a ${how} is collected after reopening, without a second paid request`, { timeout: 30_000 }, async t => {
  const app = await openApp(t);
  app.enqueue();
  await app.open();
  await until(() => app.provider.checks > 0, t.signal);
  assert.equal((await app.image()).status, 'processing');
  const took = await app[how]();
  if (how === 'quit') assert.ok(took < SHELL_EXIT_LIMIT_MS, `the server took ${took} ms to exit`);

  app.provider.status = 'COMPLETED';
  app.wait(60_000);
  await app.open();
  const image = await finished(app, t.signal);
  assert.equal(image.status, 'completed', image.metadata.error);
  assert.ok((await app.file(image)).equals(Buffer.from(PNG, 'base64')));
  assert.equal(app.provider.submissions, 1);
});

test('quitting while the paid request is unanswered exits in time, and reopening reports it instead of paying again', { timeout: 30_000 }, async t => {
  const app = await openApp(t);
  app.provider.answersSubmissions = false;
  app.enqueue();
  await app.open();
  await until(() => app.provider.submissions === 1, t.signal);
  const took = await app.quit();
  assert.ok(took < SHELL_EXIT_LIMIT_MS, `the server took ${took} ms to exit`);

  // The provider may still finish it, so the image is not given up at once.
  app.provider.answersSubmissions = true;
  await app.open();
  assert.equal((await app.image()).status, 'processing');
  await app.quit();
  assert.ok(app.withStore(store => store.job(ID).retryAt > Date.now()), 'the image is checked again later');

  app.wait(10 * 60_000);
  await app.open();
  const image = await finished(app, t.signal);
  assert.equal(image.status, 'failed');
  assert.match(image.metadata.error, /generation was not repeated/);
  assert.equal(app.provider.submissions, 1);
});

test('an image still being prepared when the app closed is submitted once after reopening', { timeout: 30_000 }, async t => {
  const app = await openApp(t);
  app.provider.status = 'COMPLETED';
  app.enqueue();
  // The previous server claimed the job and stopped before the paid request.
  app.withStore(store => assert.equal(store.workerRpc('claim_image_job', { p_id: ID, p_claim: 'closed-app' }).action, 'prepare'));
  app.wait(3 * 60_000);
  await app.open();
  const image = await finished(app, t.signal);
  assert.equal(image.status, 'completed', image.metadata.error);
  assert.equal(app.provider.submissions, 1);
});
