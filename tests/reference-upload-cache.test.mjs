import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const compiled = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/lib/references/', import.meta.url)),
    contents: 'export { createReferenceUploader } from "./referenceUploadCache"; export { MediaAccessError } from "./mediaAccess";',
    loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
});
const { createReferenceUploader, MediaAccessError } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const lifetime = 300_000;

test('concurrent reference uploads share a failure, not a failed retry', async () => {
  let uploads = 0;
  const send = createReferenceUploader(async () => {
    if (++uploads === 1) throw new Error('offline');
    return 'saved';
  });
  const submit = () => send('YWJj', 'image/png', 'ref', 'alice');
  await Promise.all(Array.from({ length: 8 }, () => assert.rejects(submit(), /offline/)));
  assert.deepEqual(await Promise.all([submit(), submit()]), ['saved', 'saved']);
  assert.equal(uploads, 2);
});

test('pending and completed uploads stay separate by account, MIME type and destination', async () => {
  let uploads = 0;
  const send = createReferenceUploader(async (data, mime, prefix, expectedUserId) => `${expectedUserId}/upload-${++uploads}`);
  const batch = () => Promise.all([
    send('YWJj', 'image/png', 'ref', 'alice'),
    send('YWJj', 'image/png', 'ref', 'bob'),
    send('YWJj', 'image/webp', 'ref', 'alice'),
    send('YWJj', 'image/png', 'edit', 'alice'),
    send('YWJj', 'image/png', 'ref', 'alice'),
  ]);
  const results = await batch();
  assert.equal(new Set(results).size, 4);
  assert.deepEqual(results.map(url => url.split('/')[0]), ['alice', 'bob', 'alice', 'alice', 'alice']);
  assert.equal(results[0], results[4]);
  assert.deepEqual(await batch(), results);
  assert.equal(uploads, 4);
});

test('desktop URLs are reauthorized after each batch and never shared across accounts', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
  globalThis.location = { origin: 'http://127.0.0.1:4100' };
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'location', previous);
    else delete globalThis.location;
  });
  let checks = 0;
  const send = createReferenceUploader(async () => assert.fail('unexpected upload'), async url => `${url}?signed=${++checks}`);
  const stored = `${globalThis.location.origin}/storage/v1/object/authenticated/media/shared/item.png`;
  const request = user => send(stored, 'image/png', 'ref', user);
  const [first, other, same] = await Promise.all([request('alice'), request('bob'), request('alice')]);
  assert.equal(first, same);
  assert.notEqual(first, other);
  assert.notEqual(await request('alice'), first);
  assert.equal(checks, 3);
});

test('unrelated completed transfers cannot displace an active reference', async () => {
  const entered = Promise.withResolvers(), held = Promise.withResolvers();
  let transfers = 0;
  const send = createReferenceUploader(async data => {
    if (data !== 'held') return data;
    entered.resolve();
    return ++transfers === 1 ? held.promise : 'unexpected-copy';
  });
  const request = data => send(data, 'image/jpeg', 'ref', 'alice');
  const original = request('held');
  await entered.promise;
  await Promise.all(Array.from({ length: 50 }, (_, i) => request(`file-${i}`)));
  const overlapping = request('held');
  held.resolve('saved');
  assert.deepEqual(await Promise.all([original, overlapping]), ['saved', 'saved']);
  assert.equal(transfers, 1);
});

test('only missing uploads are replaced and restarting the lifetime requires a successful upload', async t => {
  let now = 0, uploads = 0, status = 403;
  t.mock.method(Date, 'now', () => now);
  const send = createReferenceUploader(async (data, mime, prefix, expectedUserId) => {
    assert.equal(expectedUserId, 'alice', 'a missing object must be restored for its original owner');
    now += 2500;
    return `file-${++uploads}`;
  }, async url => {
    if (status) throw new MediaAccessError({ status });
    return `signed:${url}`;
  });
  const request = () => send('YWJj', 'image/jpeg', 'ref', 'alice');
  assert.equal(await request(), 'file-1');
  await Promise.all([assert.rejects(request(), MediaAccessError), assert.rejects(request(), MediaAccessError)]);
  status = 0;
  now += lifetime - 1;
  assert.equal(await request(), 'signed:file-1');
  status = 404;
  assert.deepEqual(await Promise.all([request(), request()]), ['file-2', 'file-2']);
  status = 0;
  now += lifetime - 1;
  assert.equal(await request(), 'signed:file-2');
  now++;
  assert.equal(await request(), 'file-3');
});

test('after sleep a new batch does not join an overdue upload or lose its own reservation', async t => {
  let now = 0, uploads = 0;
  t.mock.method(Date, 'now', () => now);
  const started = Promise.withResolvers(), old = Promise.withResolvers(), fresh = Promise.withResolvers();
  const send = createReferenceUploader(async () => {
    if (++uploads === 1) { started.resolve(); return old.promise; }
    return fresh.promise;
  });
  const request = () => send('YWJj', 'image/jpeg', 'ref', 'alice');
  const expired = assert.rejects(request(), { name: 'TimeoutError' });
  await started.promise;
  now += lifetime; // The clock advanced without any timer callbacks.
  const replacement = request();
  old.resolve('stale');
  await expired;
  const concurrent = request();
  fresh.resolve('new');
  assert.deepEqual(await Promise.all([replacement, concurrent]), ['new', 'new']);
  assert.equal(await request(), 'new');
  assert.equal(uploads, 2);
});

test('a missing-object reply received after sleep cannot start an obsolete replacement upload', async t => {
  let now = 0, uploads = 0;
  t.mock.method(Date, 'now', () => now);
  const send = createReferenceUploader(async () => `file-${++uploads}`, async () => {
    now += lifetime;
    throw new MediaAccessError({ status: 404 });
  });
  const request = () => send('YWJj', 'image/jpeg', 'ref', 'alice');
  await request();
  await assert.rejects(request(), { name: 'TimeoutError' });
  assert.equal(uploads, 1);
  assert.equal(await request(), 'file-2');
});

test('stalled authorization expires without letting a late missing response start an upload', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const started = Promise.withResolvers(), stale = Promise.withResolvers();
  let checks = 0, uploads = 0;
  const send = createReferenceUploader(async () => `file-${++uploads}`, async url => {
    started.resolve();
    return ++checks === 1 ? stale.promise : `signed:${url}`;
  });
  const request = () => send('YWJj', 'image/png', 'ref', 'alice');
  await request();
  const timedOut = assert.rejects(request(), { name: 'TimeoutError' });
  await started.promise;
  t.mock.timers.tick(lifetime);
  await timedOut;
  assert.equal(await request(), 'file-2');
  stale.reject(new MediaAccessError({ status: 404 }));
  assert.equal(await request(), 'signed:file-2');
  assert.equal(uploads, 2);
});
