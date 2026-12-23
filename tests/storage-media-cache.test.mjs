import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';

const bundle = await build({
  stdin: {
    contents: `export { clearLocalMediaCache, getImages, getImagesForUser, getImageById,
      refreshMediaAccessUrl, saveImage, uploadBase64ToPublicUrl, uploadVideoBlobToPublicUrl,
      deleteImage, deleteImages, DeleteNotQueuedError } from './src/services/storageService';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs',
  plugins: [{ name: 'media-fixture', setup(builder) {
    const seams = {
      './authService': `export const supabase = globalThis.client, SUPABASE_URL = globalThis.origin;
        export const getCurrentUserId = async () => globalThis.state.viewer;`,
      'tus-js-client': `export class Upload {
        constructor(blob, options) { this.options = options; }
        async findPreviousUploads() { await globalThis.state.beforeVideoStart?.(); return []; }
        start() {
          globalThis.state.writes.push(this.options.metadata.objectName);
          globalThis.state.afterVideoStart?.();
          this.options.onSuccess();
        }
      }`,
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
    calls: [], writes: [], opens: [], removed: [], deletes: [], storage: new Map(), failPageAt: Infinity, failSign: false };
  const bucket = {
    async upload(path) { state.writes.push(path); return { error: null }; },
    async remove(paths) {
      state.removed.push(...paths);
      await state.beforeRemove?.();
      return { error: null };
    },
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
      if (reply.data?.[0].error) return { data: null, error: { statusCode: 404, message: 'Object not found' } };
      return { data: reply.data?.[0], error: reply.error };
    },
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: state.sessionOwner ?? state.viewer }, access_token: 'synthetic' } } }) },
    storage: { from: () => bucket },
    from: table => new WorkspaceQuery(async plan => {
      assert.equal(table, 'generations');
      if (plan.operation === 'upsert') {
        Object.assign(rows.find(row => row.id === plan.value.id), plan.value);
        await state.afterUpsert?.();
        return { error: null };
      }
      const matches = rows.filter(row => plan.filters.every(filter => filter.operator === 'lte' || row[filter.column] === filter.value));
      if (plan.operation === 'delete') {
        state.deletes.push(...matches.map(row => `${row.user_id}/${row.id}`));
        await state.beforeDelete?.();
        if (state.deleteError) return { error: { message: 'Delete failed' } };
        rows = rows.filter(row => !matches.includes(row));
        return { error: null };
      }
      if (plan.single) return { data: matches[0] || null, error: null };
      const last = /id\.gt\."(.*)"$/.exec(plan.or || '')?.[1];
      const start = matches.findIndex(row => row.id === last) + 1;
      await state.beforePage?.(start);
      if (start >= state.failPageAt) return { data: null, error: { message: 'Interrupted read' } };
      return { data: matches.slice(start, start + Math.min(state.cap, plan.limit)), error: null };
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
          getAllKeys: () => deferred([...state.local.keys()]), get: key => deferred(structuredClone(state.local.get(key))),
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
    localStorage: {
      getItem: key => state.storage.get(key) ?? null,
      setItem: (key, value) => state.storage.set(key, value),
      removeItem: key => state.storage.delete(key),
    },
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

test('a missing poster being renewed independently cannot hide the remaining gallery', async () => {
  const { state, api } = fixture([card('a'), card('b')]);
  state.missing.add('artist/a_thumb.png');
  const sent = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.beforeReply = () => { sent.resolve(); return release.promise; };
  const missing = assert.rejects(api.refreshMediaAccessUrl(mediaUrl('artist/a_thumb.png'), false), error => error.missing);
  await sent.promise;
  state.beforeReply = () => release.resolve();
  const gallery = await api.getImagesForUser('artist');
  await missing;
  assert.deepEqual(Array.from(gallery, item => item.id), ['a', 'b']);
  assert.equal(gallery[0].thumbnailUrl, undefined);
  assert.match(gallery[1].thumbnailUrl, /artist\/b_thumb.png\?token=/);
});

test('a renewed private poster survives later pages, including old video rows without a thumbnail path', async () => {
  const poster = 'artist/custom-poster.jpg';
  const first = { ...card('a'), type: 'video', thumbnail_path: null, thumbnail_url: mediaUrl(poster) };
  const second = { ...card('b'), thumbnail_path: null, thumbnail_url: mediaUrl('artist/custom.png') };
  const { state, api } = fixture([first, second]);
  state.cap = 1;
  let renewed;
  state.beforePage = async start => {
    if (start !== 1) return;
    state.now++;
    renewed = await api.refreshMediaAccessUrl(first.thumbnail_url, false);
  };
  const pages = [];
  const gallery = await api.getImages(items => pages.push(items));
  assert.notEqual(pages[0][0].thumbnailUrl, renewed);
  assert.equal(gallery[0].thumbnailUrl, renewed);
  assert.equal(gallery[0].thumbnailPath, poster);
  assert.equal(gallery[1].thumbnailPath, 'artist/custom.png');
  await api.deleteImage(gallery[0], 'artist');
  assert.deepEqual(state.removed, ['artist/a.png', poster]);
});

test('a late detail read can fill an earlier page’s missing poster before pagination finishes', async () => {
  const { state, api } = fixture([card('a'), card('b')]);
  state.cap = 1;
  state.missing.add('artist/a_thumb.png');
  let details;
  state.beforePage = async start => {
    if (start !== 2) return;
    state.missing.clear();
    details = await api.getImageById('a');
  };
  const pages = [];
  const gallery = await api.getImages(items => pages.push(items));
  assert.equal(pages[0][0].thumbnailUrl, undefined);
  assert.match(details.thumbnailUrl, /artist\/a_thumb.png\?token=/);
  assert.equal(gallery[0].thumbnailUrl, details.thumbnailUrl);
  assert.equal(state.calls.flatMap(call => call.paths).filter(path => path === 'artist/a_thumb.png').length, 2);
});

test('local details renew durable private references without persisting the bearer URL', async () => {
  const { state, api } = fixture([]);
  const url = mediaUrl('artist/input.png');
  state.local.set('draft', { id: 'draft', syncStatus: 'local-only', url: 'blob:draft', referenceImages: [{ id: 'input', data: url }] });
  const draft = await api.getImageById('draft');
  assert.match(draft.referenceImages[0].data, /input.png\?token=artist-/);
  assert.equal(state.local.get('draft').referenceImages[0].data, url);
});

test('save completion cannot erase a same-id draft or return a previous login’s signed URL after a switch', async () => {
  const { state, api } = fixture();
  state.afterUpsert = () => {
    state.viewer = 'visitor';
    state.local.set('a', { id: 'a', prompt: 'Visitor draft' });
  };
  const saved = await api.saveImage({ id: 'a', url: 'https://provider.invalid/output.png', referenceImages: [] }, 'artist');
  assert.equal(saved, undefined);
  assert.equal(state.local.get('a').prompt, 'Visitor draft');
  assert.ok(!state.opens.includes('NanoGenDB:visitor'));
});

test('a batch prepared by another account fails before storage, database, retry queue or local changes', async () => {
  const { state, api } = fixture();
  state.viewer = 'visitor';
  state.local.set('a', { id: 'a', prompt: 'Visitor draft' });
  const result = await api.deleteImages([{ id: 'a' }], 'artist');
  assert.deepEqual(Array.from(result.notQueued, item => item.id), ['a']);
  assert.equal(result.queued.length, 0);
  assert.deepEqual(state.removed, []);
  assert.deepEqual(state.deletes, []);
  assert.equal(state.storage.size, 0);
  assert.equal(state.local.get('a').prompt, 'Visitor draft');
});

test('switching accounts during storage removal leaves the next owner’s row and local draft intact', async () => {
  const { state, api } = fixture([card('a'), { ...card('a'), user_id: 'visitor', storage_path: 'visitor/a.png' }]);
  state.beforeRemove = async () => {
    state.viewer = 'visitor';
    state.local.set('a', { id: 'a', prompt: 'Visitor draft' });
    await api.getImageById('a');
  };
  await assert.rejects(api.deleteImage({ id: 'a' }, 'artist'), api.DeleteNotQueuedError);
  assert.deepEqual(state.deletes, []);
  assert.equal(state.local.get('a').prompt, 'Visitor draft');
  assert.equal(state.storage.size, 0);
});

test('a late failed delete cannot queue or erase anything in a new login, even for the same user', async () => {
  const { state, api } = fixture();
  state.deleteError = true;
  state.beforeDelete = async () => {
    await api.clearLocalMediaCache('artist');
    state.local.set('a', { id: 'a', prompt: 'New draft' });
    await api.getImageById('a');
  };
  await assert.rejects(api.deleteImage({ id: 'a' }, 'artist'), api.DeleteNotQueuedError);
  assert.deepEqual(state.deletes, ['artist/a']);
  assert.equal(state.storage.size, 0);
  assert.equal(state.local.get('a').prompt, 'New draft');
});

test('an unavailable retry queue restores the local draft instead of promising an automatic deletion', async () => {
  const { state, api } = fixture();
  state.deleteError = true;
  state.storage.set = () => { throw new Error('Storage disabled'); };
  state.local.set('a', { id: 'a', prompt: 'Local draft' });
  const result = await api.deleteImages([{ id: 'a' }], 'artist');
  assert.deepEqual(Array.from(result.notQueued, item => item.id), ['a']);
  assert.equal(result.queued.length, 0);
  assert.equal(state.local.get('a').prompt, 'Local draft');
});

test('a deleted object cannot be reauthorized by a late signing response', async () => {
  const { state, api } = fixture();
  const sent = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.beforeReply = () => { sent.resolve(); return release.promise; };
  const old = assert.rejects(api.refreshMediaAccessUrl(mediaUrl('artist/a.png'), false), /authorized/);
  await sent.promise;
  await api.deleteImage({ id: 'a' }, 'artist');
  release.resolve();
  await old;
  assert.deepEqual(state.removed, ['artist/a.png', 'artist/a_thumb.png']);
});

test('clip uploads require the initiating user and matching resumable session; signing stops on switch', async () => {
  const { state, api } = fixture();
  const clip = new Blob(['clip'], { type: 'video/mp4' });
  const upload = () => api.uploadVideoBlobToPublicUrl(clip, clip.type, 'ref', 'mp4', { expectedUserId: 'artist' });
  state.viewer = 'visitor';
  state.desktop = true;
  assert.equal(await upload(), null);
  state.desktop = false;
  assert.equal(await upload(), null);
  state.viewer = 'artist';
  state.sessionOwner = 'visitor';
  assert.equal(await upload(), null);
  assert.deepEqual(state.writes, []);
  state.sessionOwner = 'artist';
  state.beforeVideoStart = () => api.clearLocalMediaCache('artist');
  assert.equal(await upload(), null);
  assert.deepEqual(state.writes, []);
  state.beforeVideoStart = undefined;
  state.afterVideoStart = () => { state.viewer = 'visitor'; };
  assert.equal(await upload(), null);
  assert.equal(state.writes.length, 1);
  assert.deepEqual(state.calls, []);
  state.viewer = 'artist';
  state.afterVideoStart = undefined;
  assert.match(await upload(), /sign\/media\/artist\/ref_.*-3600$/);
});
