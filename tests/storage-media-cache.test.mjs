import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';

const bundle = await build({
  stdin: {
    contents: `export { clearLocalMediaCache, getImages, getImagesForUser, getImageById,
      refreshMediaAccessUrl, saveImage, uploadBase64ToPublicUrl } from './src/services/storageService';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs',
  plugins: [{ name: 'media-fixture', setup(builder) {
    const seams = {
      './authService': `export const supabase = globalThis.client, SUPABASE_URL = globalThis.origin;
        export const getCurrentUserId = async () => globalThis.state.viewer;`,
      'tus-js-client': 'export class Upload {}',
      '@supabase/supabase-js': 'export const isAuthSessionMissingError = e => e?.name === "AuthSessionMissingError";',
      '../lib/config/runtimeConfig': 'export const isLocalWorkspace = () => globalThis.state.desktop;',
    };
    builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(seams, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: seams[args.path] }));
  } }],
});

const origin = 'https://workspace.invalid';
const mediaUrl = path => `${origin}/storage/v1/object/authenticated/media/${path}`;
const card = id => ({ id, user_id: 'artist', prompt: id, created_at: 100, status: 'completed', type: 'image',
  storage_path: `artist/${id}.png`, thumbnail_path: `artist/${id}_thumb.png` });

function fixture(rows = [card('a')]) {
  const state = { viewer: 'artist', now: 10_000, cap: 250, desktop: false, missing: new Set(), local: new Map(),
    calls: [], writes: [], opens: [], failPageAt: Infinity, failSign: false };
  const bucket = {
    async upload(path) { state.writes.push(path); return { error: null }; },
    async createSignedUrls(paths, ttl) {
      state.calls.push({ paths: [...paths], ttl });
      if (state.failSign) return { data: null, error: { message: 'Service unavailable' } };
      const data = paths.map(path => state.missing.has(path) ? { path, signedUrl: '', error: 'Not found' } : {
        path, error: null, signedUrl: state.desktop ? mediaUrl(path) : `${origin}/storage/v1/object/sign/media/${path}?token=${state.viewer}-${state.now}-${ttl}`,
      });
      await state.beforeReply?.();
      return { data, error: null };
    },
    async createSignedUrl(path, ttl) {
      const reply = await bucket.createSignedUrls([path], ttl);
      return { data: reply.data?.[0], error: reply.error };
    },
  };
  const client = {
    storage: { from: () => bucket },
    from: table => new WorkspaceQuery(async plan => {
      assert.equal(table, 'generations');
      if (plan.operation === 'upsert') {
        Object.assign(rows.find(row => row.id === plan.value.id), plan.value);
        return { error: null };
      }
      const matches = rows.filter(row => plan.filters.every(filter => row[filter.column] === filter.value));
      if (plan.single) return { data: matches[0] || null, error: null };
      const [start, end] = plan.range;
      if (start >= state.failPageAt) return { data: null, error: { message: 'Interrupted read' } };
      return { data: matches.slice(start, Math.min(start + state.cap, end + 1)), error: null };
    }, table),
  };
  function deferred(result) {
    const request = { result };
    queueMicrotask(() => request.onsuccess());
    return request;
  }
  const indexedDB = {
    open(name) {
      state.opens.push(name);
      return deferred({ close() {}, transaction() {
        const tx = { objectStore: () => ({
          getAllKeys: () => deferred([...state.local.keys()]), get: key => deferred(state.local.get(key)),
          delete: key => state.local.delete(key),
        }) };
        queueMicrotask(() => tx.oncomplete?.());
        return tx;
      } });
    },
    deleteDatabase: () => deferred(undefined),
  };
  const module = { exports: {} };
  runInNewContext(bundle.outputFiles[0].text, {
    module, exports: module.exports, client, origin, state, indexedDB, URL, Blob, atob,
    fetch: async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) }),
    Date: class extends Date { static now() { return state.now; } },
    localStorage: { getItem: () => null, removeItem() {} },
  });
  return { state, api: module.exports };
}

test('short desktop pages deliver complete, stable snapshots without repeatedly looking up absent files', async () => {
  const rows = Array.from({ length: 5 }, (_, index) => card(`tile-${index}`));
  const { state, api } = fixture(rows);
  state.desktop = true;
  state.cap = 2;
  state.missing.add(rows[0].thumbnail_path);
  const pages = [];
  const history = await api.getImages(items => pages.push(items));
  assert.deepEqual(pages.map(items => items.length), [2, 4, 5]);
  assert.deepEqual(Array.from(history, item => item.url), rows.map(row => mediaUrl(row.storage_path)));
  assert.equal(history[0].thumbnailUrl, undefined);
  assert.deepEqual(state.calls.flatMap(call => call.paths), rows.flatMap(row => [row.storage_path, row.thumbnail_path]));
  state.missing.clear();
  assert.equal((await api.getImageById(rows[0].id)).thumbnailUrl, mediaUrl(rows[0].thumbnail_path));
});

test('a page error preserves earlier cards and reports incomplete history', async () => {
  const { state, api } = fixture([card('visible'), card('unavailable')]);
  state.cap = state.failPageAt = 1;
  const errors = [];
  const history = await api.getImages(undefined, error => errors.push(error.message));
  assert.deepEqual(Array.from(history, item => item.id), ['visible']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /could not be loaded/);
});

test('concurrent gallery reads share bounded signing requests and can retry after failure', async () => {
  const rows = Array.from({ length: 53 }, (_, index) => card(`work-${index}`));
  const { state, api } = fixture(rows);
  const [left, right] = await Promise.all([api.getImagesForUser('artist'), api.getImagesForUser('artist')]);
  assert.equal(left.length, rows.length);
  assert.deepEqual(left, right);
  assert.deepEqual(state.calls.map(call => call.paths.length), [100, 6]);
  state.now += 10 * 60_000;
  state.failSign = true;
  await assert.rejects(api.getImagesForUser('artist'), /authorized/);
  state.failSign = false;
  const recovered = await api.getImagesForUser('artist');
  assert.equal(recovered.length, rows.length);
  assert.notEqual(recovered.at(-1).url, left.at(-1).url);
});

test('slow signing and background pagination do not extend the lifetime of early gallery links', async () => {
  const { state, api } = fixture([card('a'), card('b')]);
  state.cap = 1;
  state.beforeReply = () => { state.now += 60_000; };
  const pages = [];
  const history = await api.getImages(items => {
    pages.push(items);
    if (pages.length === 1) state.now += 9 * 60_000;
  });
  assert.equal(history.length, 2);
  assert.notEqual(history[0].url, pages[0][0].url);
  assert.equal(history[0].url, pages[1][0].url);
});

test('a signing response from a previous login cannot replace a fresh link for the same account', async () => {
  const { state, api } = fixture();
  const sent = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.beforeReply = () => { sent.resolve(); return release.promise; };
  const previous = api.getImageById('a');
  await sent.promise;
  state.beforeReply = undefined;
  await api.clearLocalMediaCache('artist');
  state.now++;
  const restored = await api.getImageById('a');
  release.resolve();
  assert.equal(await previous, null);
  assert.equal((await api.getImageById('a')).url, restored.url);
  assert.match(restored.url, /artist-10001-900$/);
});

test('explicit renewal stays fresh and provider access never becomes a gallery token', async () => {
  const { state, api } = fixture();
  const url = mediaUrl('artist/a.png');
  const [gallery, retry, provider] = await Promise.all([false, false, true, true].map(mode => api.refreshMediaAccessUrl(url, mode)));
  assert.equal(gallery, retry);
  assert.match(provider, /-3600$/);
  assert.equal(state.calls.length, 2);
  assert.equal((await api.getImageById('a')).url, gallery);
  state.now++;
  assert.notEqual(await api.refreshMediaAccessUrl(url, false), gallery);
  state.beforeReply = () => { state.viewer = 'viewer'; };
  await assert.rejects(api.refreshMediaAccessUrl(url), /authorized/);
  assert.equal(await api.refreshMediaAccessUrl('https://cdn.invalid/asset'), 'https://cdn.invalid/asset');
});

test('a replacement upload does not wait for or cache a renewal of the previous object', { timeout: 2000 }, async () => {
  const { state, api } = fixture();
  const sent = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.beforeReply = () => { sent.resolve(); return release.promise; };
  const old = assert.rejects(api.refreshMediaAccessUrl(mediaUrl('artist/a.png'), false), /authorized/);
  await sent.promise;
  state.beforeReply = undefined;
  state.now++;
  const saved = await api.saveImage({ id: 'a', url: 'https://provider.invalid/new.png', referenceImages: [] });
  release.resolve();
  await old;
  assert.match(saved.publicUrl, /artist-10001-900$/);
  assert.equal((await api.getImageById('a')).url, saved.publicUrl);
});

test('a missing remote card for another user never resolves to a same-id local draft', async () => {
  const { state, api } = fixture([]);
  state.local.set('draft', { id: 'draft', prompt: 'My draft' });
  assert.equal(await api.getImageById('draft', 'other'), null);
  assert.deepEqual(state.opens, []);
  assert.equal((await api.getImageById('draft')).prompt, 'My draft');
});

test('an account switch before reference upload blocks both the write and signing', async () => {
  const { state, api } = fixture();
  const preparedFor = state.viewer;
  state.viewer = 'visitor';
  assert.equal(await api.uploadBase64ToPublicUrl('eg==', 'image/png', 'ref', preparedFor), null);
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.calls, []);
  assert.match(await api.uploadBase64ToPublicUrl('eg==', 'image/png', 'ref', state.viewer), /sign\/media\/visitor\//);
  assert.equal(state.writes.length, 1);
});
