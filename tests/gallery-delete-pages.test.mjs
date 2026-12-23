import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';
import { LocalWorkspace } from '../desktop/server/store.mjs';

// The real storageService over the real desktop store. The hosted variant adds what the
// store does not have: the API's silent row cap and folder_id ... ON DELETE SET NULL.
const bundle = await build({ stdin: { contents: "export { deleteFolder, deleteImages, getImages, FolderDeleteError } from './src/services/storageService';", resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');" }, plugins: [{ name: 'delete-pages', setup(b) {
    b.onResolve({ filter: /\/authService$|^tus-js-client$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'tus-js-client' ? 'export class Upload {}' :
      "export const supabase={from:(...a)=>globalThis.__deletePages.client.from(...a),storage:{from:()=>globalThis.__deletePages.bucket}}; export const getCurrentUserId=async()=>globalThis.__deletePages.owner,SUPABASE_URL='https://storage.invalid';" }));
  } }] });
const storage = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

function workspace(t, hosted) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-pages-'));
  const store = new LocalWorkspace(root);
  const run = plan => { const result = store.execute(plan, true); assert.equal(result.error, null); return result; };
  const f = globalThis.__deletePages = { owner: store.user.id, removed: [], fail: () => false,
    bucket: { remove: async paths => { f.removed.push(...paths); return { error: null }; } },
    client: { from: table => new WorkspaceQuery(async plan => {
      if (f.fail(plan)) return { data: null, error: { message: 'timeout' } };
      if (!hosted) return run(plan);
      if (plan.operation === 'select') return run({ ...plan, limit: Math.min(1000, plan.limit ?? (plan.range ? plan.range[1] - plan.range[0] + 1 : 1000)) });
      const result = run(plan);
      if (plan.operation === 'delete' && table === 'folders') run({ table: 'generations', operation: 'update',
        filters: [{ column: 'folder_id', operator: 'eq', value: plan.filters.find(filter => filter.column === 'id').value }], value: { folder_id: null } });
      return result;
    }, table) },
    add(table, rows) { for (let i = 0; i < rows.length; i += 1000) run({ table, operation: 'insert', value: rows.slice(i, i + 1000) }); },
    ids: table => store.all(table).map(row => row.id).sort(),
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
  for (const method of ['warn', 'error']) t.mock.method(console, method, () => {}); // IndexedDB is an optional cache here.
  t.after(() => {
    store.close(); fs.rmSync(root, { recursive: true, force: true });
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage;
  });
  return f;
}
const item = (id, folder_id, created_at = 1) => ({ id, folder_id, created_at, type: 'image', status: 'completed', prompt: id,
  url: `https://cdn.invalid/${created_at}.png`, thumbnail_url: 'https://cdn.invalid/small.png' });
const items = (count, folder) => Array.from({ length: count }, (_, i) => item(`${folder}-${String(i).padStart(5, '0')}`, folder));

for (const hosted of [true, false]) {
  const where = hosted ? 'hosted' : 'desktop';
  for (const sizes of [[1000], [1001], [1000, 1001, 499]]) test(`${where}: deleting a folder tree with ${sizes.join(' + ')} items leaves none behind`, async t => {
    const f = workspace(t, hosted);
    const tree = ['z-trip', 'z-day', 'z-hour'].slice(0, sizes.length);
    // The tree sorts after more folders than one answer can hold.
    f.add('folders', Array.from({ length: 1100 }, (_, i) => ({ id: `a-${i}`, name: 'other', parent_id: null })));
    f.add('folders', tree.map((id, i) => ({ id, name: id, parent_id: tree[i - 1] ?? null })));
    f.add('generations', [...sizes.flatMap((count, i) => items(count, tree[i])), item('at-root', null)]);
    let marked;
    const result = await storage.deleteFolder('z-trip', ids => { marked = ids.length; });
    const total = sizes.reduce((sum, count) => sum + count);
    assert.equal(result.mediaIds.length, total);
    assert.equal(marked, total);
    assert.deepEqual(result.folderIds.sort(), [...tree].sort());
    assert.deepEqual(f.ids('generations'), ['at-root']);
    assert.equal(f.ids('folders').length, 1100);
  });

  test(`${where}: a delete batch that fails in the middle keeps the folder and names what is left`, async t => {
    const f = workspace(t, hosted);
    f.add('folders', [{ id: 'trip', name: 'trip', parent_id: null }]);
    f.add('generations', items(1050, 'trip'));
    let batches = 0;
    f.fail = plan => plan.table === 'generations' && plan.operation === 'delete' && ++batches === 4;
    const error = await storage.deleteFolder('trip').then(() => null, reason => reason);
    assert.ok(error instanceof storage.FolderDeleteError);
    assert.deepEqual([...error.keptMediaIds].sort(), f.ids('generations'));
    assert.equal(error.keptMediaIds.length, 750);
    assert.deepEqual(f.ids('folders'), ['trip']);
  });

  test(`${where}: cards deleted while older pages load hide nothing, and equal creation times neither repeat nor vanish`, async t => {
    const f = workspace(t, hosted);
    // Every page boundary falls inside a run of equal times; captured frames can carry filter syntax in their ID.
    f.add('generations', Array.from({ length: 640 }, (_, i) => item(`Gün, "${i % 7}" (son).${String(i).padStart(4, '0')}`, null, 9 - Math.floor(i / 320))));
    let deletion, pages = 0;
    const loaded = await storage.getImages(page => {
      if (++pages === 1) deletion = storage.deleteImages(page.slice(0, 40).map(({ id }) => ({ id, mediaType: 'image' })));
      return deletion;
    });
    await deletion;
    const shown = loaded.map(media => media.id);
    assert.equal(new Set(shown).size, shown.length);
    const left = f.ids('generations');
    assert.equal(left.length, 600);
    assert.deepEqual(left.filter(id => !shown.includes(id)), []);
    assert.deepEqual(loaded.map(media => media.createdAt), loaded.map(media => media.createdAt).sort((a, b) => b - a));
  });
}
