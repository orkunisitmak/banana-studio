import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';

// The real storageService with an in-memory IndexedDB; only the Supabase client is faked.
const bundle = await build({ stdin: { contents: "export { saveImage, getImages, syncLocalImages, countLocalOnlyImages, clearLocalMediaCache } from './src/services/storageService';", resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');" }, plugins: [{ name: 'local-only', setup(b) {
    b.onResolve({ filter: /\/authService$|^tus-js-client$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'tus-js-client' ? 'export class Upload {}' :
      "export const supabase={from:(...a)=>globalThis.__localOnly.from(...a),storage:{from:()=>globalThis.__localOnly.bucket}}; export const getCurrentUserId=async()=>globalThis.__localOnly.lookup(),SUPABASE_URL='https://storage.invalid';" }));
  } }] });
const storage = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const answer = result => { const request = { result }; queueMicrotask(() => request.onsuccess?.()); return request; };
function memoryIndexedDB() {
  const stores = new Map();
  const db = { close() {}, objectStoreNames: { contains: name => stores.has(name) }, createObjectStore: name => stores.set(name, new Map()),
    transaction() {
      const tx = { objectStore: name => { const rows = stores.get(name); return {
        getAllKeys: () => answer([...rows.keys()]), get: key => answer(structuredClone(rows.get(key))),
        put: row => { rows.set(row.id, structuredClone(row)); return answer(row.id); }, delete: key => { rows.delete(key); return answer(); } }; } };
      setTimeout(() => tx.oncomplete?.(), 0);
      return tx;
    } };
  return { open() { const request = { result: db }; queueMicrotask(() => { request.onupgradeneeded({ target: request }); request.onsuccess(); }); return request; },
    deleteDatabase: () => { stores.clear(); return answer(); } };
}
async function setup(t) {
  const values = new Map();
  const f = globalThis.__localOnly = { rows: [], uploads: false, values, lookup: () => 'owner', upsertError: () => null,
    from: table => new WorkspaceQuery(async plan => {
      if (plan.operation !== 'upsert') return { data: plan.single ? null : [], error: null };
      const error = f.upsertError(plan.value);
      if (!error) f.rows.push(plan.value);
      return { error };
    }, table),
    bucket: { upload: async () => ({ error: f.uploads ? null : { message: 'Storage unavailable' } }),
      createSignedUrl: async path => ({ data: { signedUrl: `https://storage.invalid/storage/v1/object/sign/media/${path}?token=x` }, error: null }) } };
  const fakes = { indexedDB: memoryIndexedDB(), Image: class { set src(_value) { queueMicrotask(() => this.onerror(new Error('No canvas'))); } },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) } };
  const previous = Object.keys(fakes).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { configurable: true, value });
  for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, () => {});
  await storage.clearLocalMediaCache('owner');
  t.after(async () => {
    await storage.clearLocalMediaCache('owner');
    for (const [name, descriptor] of previous) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
  });
  return f;
}
const frame = (id, folderId = null) => ({ id, url: 'data:image/png;base64,iVBORw0KGgo=', prompt: id, createdAt: 1, mediaType: 'image',
  aspectRatio: '1:1', resolution: '1K', referenceImages: [], folderId });

test('images that exist only in this browser are counted offline, without the ones waiting to be deleted', async t => {
  const f = await setup(t);
  for (const id of ['a', 'b', 'removed']) await storage.saveImage(frame(id));
  f.values.set('nanogen_pending_deletions:owner', '["removed"]');
  f.lookup = () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await storage.countLocalOnlyImages('owner'), 2);
  await storage.syncLocalImages();
  assert.equal(await storage.countLocalOnlyImages('owner'), 2);
  Object.assign(f, { lookup: () => 'owner', uploads: true });
  await storage.syncLocalImages();
  assert.deepEqual(f.rows.map(row => row.id), ['a', 'b'], 'a deleted image is not uploaded again');
  assert.equal(await storage.countLocalOnlyImages('owner'), 0);
});

test('an image saved into a folder that was deleted elsewhere is kept at the top level', async t => {
  const f = await setup(t);
  f.uploads = true;
  f.upsertError = row => row.folder_id === 'gone' ? { code: '23503', message: 'violates foreign key constraint "generations_folder_id_fkey"' } : null;
  const saved = await storage.saveImage(frame('a', 'gone'));
  assert.ok(saved?.publicUrl);
  assert.deepEqual(f.rows.map(row => [row.id, row.folder_id]), [['a', null]]);
  assert.equal(await storage.countLocalOnlyImages('owner'), 0);
  // The row can fail for another reason on the second try; the local copy must not point at the lost folder.
  f.upsertError = row => row.folder_id === 'gone' ? { code: '23503', message: 'folder' } : { message: 'timeout' };
  await storage.saveImage(frame('b', 'gone'));
  assert.deepEqual((await storage.getImages()).map(media => [media.id, media.folderId]), [['b', null]]);
});

test('gallery refreshes reuse the object URLs of local images and sign-out releases them', async t => {
  await setup(t);
  for (const id of ['a', 'b']) await storage.saveImage(frame(id));
  const made = [], freed = [];
  t.mock.method(URL, 'createObjectURL', () => { made.push(`blob:${made.length}`); return made.at(-1); });
  t.mock.method(URL, 'revokeObjectURL', url => freed.push(url));
  const [first] = await Promise.all([storage.getImages(), storage.getImages()]);
  const later = await storage.getImages();
  assert.deepEqual(later.map(media => media.url), first.map(media => media.url));
  assert.equal(made.length, 2);
  await storage.clearLocalMediaCache('owner');
  assert.deepEqual(freed.sort(), made);
});
