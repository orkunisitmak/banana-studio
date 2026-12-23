import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const start = source.indexOf('  const handleUseAsReference = async');
const end = source.indexOf('  // --- Template Handlers ---', start);
assert.ok(start >= 0 && end > start);
const compiled = transformSync(`module.exports = env => {
  const { flushSync, setConfig, setReferenceReads, toast, getReferenceImageLimit, FileReader, console, workspaceStorage, recreateLoadIdRef, galleryVideoDuration } = env;
  ${source.slice(start, end)}
  return handleUseAsReference;
};`, { loader: 'ts', format: 'cjs' }).code;

const base = 'https://project.example/storage/v1/object/sign/media/user/a.png';
const stale = `${base}?token=expired`, fresh = `${base}?token=renewed`;

const createHandler = (t, { failRefresh = false, onRead, galleryVideoDuration } = {}) => {
  const fetched = [], toasts = [], added = [];
  let reads = 0;
  const recreateLoadIdRef = { current: 0 };
  t.mock.method(globalThis, 'fetch', async url => {
    fetched.push(String(url));
    return String(url) === fresh
      ? new Response(new Blob(['png'], { type: 'image/png' }))
      : new Response('expired', { status: 400 });
  });
  class FileReader {
    readAsDataURL() {
      this.result = 'data:image/png;base64,eA==';
      if (onRead) onRead(this);
      else this.onloadend();
    }
  }
  const module = { exports: {} };
  new Function('module', compiled)(module);
  const handler = module.exports({
    recreateLoadIdRef, galleryVideoDuration,
    flushSync: fn => fn(), setReferenceReads: update => { reads = update(reads); },
    setConfig: update => {
      const next = update({ referenceImages: [], mode: 'image' });
      added.push(...next.referenceImages, ...(next.referenceVideos || []));
    },
    toast: {
      success: (...a) => toasts.push(['success', ...a]),
      warning: (...a) => toasts.push(['warning', ...a]),
      error: (...a) => toasts.push(['error', ...a]),
    },
    getReferenceImageLimit: () => 14,
    FileReader,
    console: { error() {} },
    workspaceStorage: {
      refreshMediaAccessUrl: async url => {
        if (failRefresh) throw new Error('Signed URL renewal temporarily failed');
        return url.replace('token=expired', 'token=renewed');
      },
    },
  });
  return { handler, fetched, toasts, added, recreateLoadIdRef, reads: () => reads };
};
const until = async ready => { while (!ready()) await new Promise(resolve => setImmediate(resolve)); };

test('Generate stays on hold until the reference is in the draft, and a failed read releases it', async t => {
  let pending;
  const { handler, added, reads } = createHandler(t, { onRead: reader => { pending = reader; } });
  const adding = handler({ id: 'a', mediaType: 'image', url: stale });
  await until(() => pending);
  assert.deepEqual([reads(), added.length], [1, 0]);
  pending.onloadend();
  await adding;
  assert.deepEqual([reads(), added.length], [0, 1]);

  const failed = createHandler(t, { failRefresh: true });
  await failed.handler({ id: 'a', mediaType: 'image', url: stale });
  assert.equal(failed.reads(), 0);
});

test('Use as reference renews an expired signed link before downloading it', async t => {
  const { handler, fetched, toasts, added } = createHandler(t);
  await handler({ id: 'a', mediaType: 'image', url: stale });
  assert.deepEqual(fetched, [fresh]);
  assert.equal(added.length, 1);
  assert.deepEqual(toasts, [['success', 'Reference Added', 'Image added as reference.']]);
});

test('a cleared or replaced draft ignores a late gallery image decode', async t => {
  let pending;
  const { handler, recreateLoadIdRef, added, toasts } = createHandler(t, { onRead: reader => { pending = reader; } });
  const adding = handler({ id: 'a', mediaType: 'image', url: stale });
  await until(() => pending);
  recreateLoadIdRef.current++;
  pending.onloadend();
  await adding;
  assert.deepEqual(added, []);
  assert.deepEqual(toasts, []);
});

test('a late gallery duration probe cannot switch a newer image draft to video', async t => {
  const { handler, recreateLoadIdRef, added, toasts } = createHandler(t, {
    galleryVideoDuration: async () => { recreateLoadIdRef.current++; return 4; },
  });
  await handler({ id: 'v', mediaType: 'video', url: 'https://example.invalid/v.mp4' });
  assert.deepEqual(added, []);
  assert.deepEqual(toasts, []);
});

test('Use as reference still reports a failed download when the link cannot be renewed', async t => {
  const { handler, fetched, toasts, added } = createHandler(t, { failRefresh: true });
  await handler({ id: 'a', mediaType: 'image', url: stale });
  assert.deepEqual(fetched, [stale]);
  assert.equal(added.length, 0);
  assert.deepEqual(toasts, [['error', 'Reference Failed', 'Could not add image as reference.']]);
});
