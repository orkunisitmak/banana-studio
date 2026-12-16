import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';

// Run the real deleteImage, deleteImages, handleDelete and handleDeleteMultiple sources;
// the pending-deletion queue and retry are the real code over a fake localStorage; only Supabase, IndexedDB opening and the UI are faked.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const slice = (src, from, to) => { const i = src.indexOf(from); return src.slice(i, src.indexOf(to, i)); };
const storage = read('../src/services/storageService.ts');
const app = read('../src/App.tsx');
const code = transformSync(`module.exports = env => { const { supabase, bindMediaSession, MEDIA_BUCKET_NAME, STORE_NAME, openDB, getOriginalStoragePath, getThumbnailStoragePath, PENDING_DELETIONS_KEY, localStorage, invalidateMediaPath,
  generatedMedia, setGeneratedMedia, toast, deletedMediaIdsRef, describeMediaCount, userId, workspaceActive } = env;
let mediaSessionUserId = userId, mediaSessionVersion = 0;
const changeAccount = owner => { mediaSessionUserId = owner; mediaSessionVersion++; };
const getSession = async () => ({ user: { id: mediaSessionUserId } });
${slice(storage, 'const extractStoragePathFromUrl', 'const persistMediaReference')}
${slice(storage, 'const extraOutputPaths', '// Pending rows record identity')}
${slice(storage, 'const deleteImagesFromIndexedDb', 'const clearImagesFromIndexedDb')}
${slice(storage, '// --- Pending Deletions Queue ---', '// --- Helper: Create Thumbnail ---')}
${slice(storage, '/** The delete never ran', 'export const toggleFavorite').replaceAll('export ', '')}
const workspaceStorage = { DeleteNotQueuedError, deleteImage, deleteImages };
${slice(app, '/** The workspace session check failed.', 'export default function App')}
const handlers = () => {
${slice(app, '  const assertWorkspaceSession', '  const saveImage')}
${slice(app, '  const deleteImage = withWorkspaceSession', '  const deleteFolder')}
${slice(app, '  const deleteImages = withWorkspaceSession', '  const syncLocalImages')}
${slice(app, '  // Put items whose delete never ran', '  const handleToggleFavorite')}
return { handleDelete, handleDeleteMultiple };
};
return { deleteImage, deleteImages, retryPendingDeletions, ...handlers(), DeleteNotQueuedError, changeAccount }; };`, { loader: 'ts', format: 'cjs' }).code;

const items = ['a', 'b', 'c'].map((id, index) => ({ id, mediaType: 'image', createdAt: 3 - index }));
// dbErrors: id -> message returned by Supabase, or an Error instance to make the call throw.
// sessionErrorCalls: which deleteImage calls fail while looking up the session.
// signedOutCalls: which deleteImage calls (0-based, in call order) find no session.
const setup = ({ signedOutCalls = [], sessionErrorCalls = [], dbErrors = {}, indexedDbBroken = false, switchAt } = {}) => {
  const mod = { exports: {} }; new Function('module', code)(mod);
  const log = { toasts: [], idbDeleted: [], removed: [], deleted: [], invalidated: [] };
  const switchIf = stage => {
    if (stage !== switchAt) return;
    env.mediaSessionUserId = 'other';
    actions.changeAccount('other');
  };
  const serverRows = new Set(['a', 'b', 'c']);
  const storageData = new Map();
  const localStorage = { getItem: key => storageData.get(key) ?? null, setItem: (key, value) => storageData.set(key, value), removeItem: key => storageData.delete(key) };
  let list = items.slice(), calls = 0;
  const supabase = {
    storage: { from: () => ({ remove: async paths => { log.removed.push(...paths); switchIf('remove'); } }) },
    from: table => new WorkspaceQuery(async plan => {
      assert.equal(table, 'generations');
      assert.equal(plan.operation, 'delete');
      const id = plan.filters.find(filter => filter.column === 'id')?.value;
      const owner = plan.filters.find(filter => filter.column === 'user_id')?.value;
      log.deleted.push([id, owner]);
      switchIf('delete');
      if (owner !== undefined && owner !== 'u1') return { error: null };
      const failure = dbErrors[id];
      if (failure instanceof Error) throw failure;
      if (!failure) serverRows.delete(id);
      return { error: failure ? { message: failure } : null };
    }, table),
  };
  const store = { delete: id => log.idbDeleted.push(id) };
  const env = {
    supabase, userId: 'u1', workspaceActive: { current: true }, invalidateMediaPath: path => log.invalidated.push(path),
    bindMediaSession: async () => {
      const call = calls++;
      if (sessionErrorCalls.includes(call)) throw new Error('auth service down');
      switchIf('bind');
      return signedOutCalls.includes(call) ? null : env.mediaSessionUserId;
    }, MEDIA_BUCKET_NAME: 'media', STORE_NAME: 'media',
    openDB: async () => {
      if (indexedDbBroken) throw new Error('IndexedDB unavailable');
      return { transaction: () => { const tx = { objectStore: () => store }; setTimeout(() => tx.oncomplete()); return tx; } };
    },
    getOriginalStoragePath: id => `${id}.png`, getThumbnailStoragePath: id => `${id}-thumb.png`,
    PENDING_DELETIONS_KEY: 'pending', localStorage, mediaSessionUserId: 'u1',
    generatedMedia: items, setGeneratedMedia: update => { list = update(list); },
    toast: { success: (t, m) => log.toasts.push(`success:${t}:${m}`), error: (t, m) => log.toasts.push(`error:${t}:${m}`) },
    deletedMediaIdsRef: { current: new Set() },
    describeMediaCount: (ids, media) => { const n = media.filter(m => new Set(ids).has(m.id)).length; return `${n} image${n === 1 ? '' : 's'}`; },
  };
  const actions = mod.exports(env);
  return { ...actions, log, env, dbErrors, serverRows, pending: (owner = 'u1') => JSON.parse(localStorage.getItem(`pending:${owner}`) ?? '[]'), list: () => list.map(m => m.id), marked: () => [...env.deletedMediaIdsRef.current].sort() };
};
const quiet = async fn => { const original = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = original; } };
const ids = list => list.map(m => m.id);

test('deleteImage queues a returned DB error, clears the local copy, then rejects', async () => {
  const t = setup({ dbErrors: { a: 'permission denied' } });
  await assert.rejects(quiet(() => t.deleteImage(items[0])), err => /permission denied/.test(err.message) && !(err instanceof t.DeleteNotQueuedError));
  assert.deepEqual(t.pending(), ['a']);
  assert.deepEqual(t.log.idbDeleted, ['a']);
});

test('deleteImage queues a thrown DB error, clears the local copy, then rejects with it', async () => {
  const boom = new Error('network down');
  const t = setup({ dbErrors: { a: boom } });
  await assert.rejects(quiet(() => t.deleteImage(items[0])), err => err === boom);
  assert.deepEqual(t.pending(), ['a']);
  assert.deepEqual(t.log.idbDeleted, ['a']);
});

test('deleteImage with no session rejects as not queued and queues nothing', async () => {
  const t = setup({ signedOutCalls: [0] });
  await assert.rejects(t.deleteImage(items[0]), err => err instanceof t.DeleteNotQueuedError);
  assert.deepEqual(t.pending(), []);
});

test('deleteImage resolves when the server delete worked but the local cleanup failed', async () => {
  const t = setup({ indexedDbBroken: true });
  await quiet(() => t.deleteImage(items[0]));
  assert.deepEqual(t.pending(), []);
});

test('a local cleanup failure does not hide a DB error', async () => {
  const t = setup({ indexedDbBroken: true, dbErrors: { a: 'boom' } });
  await assert.rejects(quiet(() => t.deleteImage(items[0])), /boom/);
  assert.deepEqual(t.pending(), ['a']);
});

test('deleteImages splits failures into not queued and queued, and ignores local cleanup failures', async () => {
  const t = setup({ signedOutCalls: [0], dbErrors: { b: 'boom' }, indexedDbBroken: true });
  const result = await quiet(() => t.deleteImages(items));
  assert.deepEqual([ids(result.notQueued), ids(result.queued)], [['a'], ['b']]);
  assert.deepEqual(t.pending(), ['b']);
});

test('a signed-out batch restores every item, clears its mark, and says it was not deleted', async () => {
  const t = setup({ signedOutCalls: [0, 1] });
  await quiet(() => t.handleDeleteMultiple(['a', 'b']));
  assert.deepEqual(t.list(), ['a', 'b', 'c']);
  assert.deepEqual(t.marked(), []);
  assert.deepEqual(t.log.toasts, ['error:Delete Failed:2 images could not be deleted and are back in your library. Try again.']);
});

test('a batch of queued DB failures stays off the list and promises the retry', async () => {
  const t = setup({ dbErrors: { a: 'boom', b: 'boom' } });
  await quiet(() => t.handleDeleteMultiple(['a', 'b']));
  assert.deepEqual(t.list(), ['c']);
  assert.deepEqual(t.marked(), ['a', 'b']);
  assert.deepEqual(t.log.toasts, ['error:Delete Failed:2 images could not be fully deleted. They will be retried automatically.']);
});

test('a mixed batch restores only the not-queued item and words each group correctly', async () => {
  const t = setup({ signedOutCalls: [0], dbErrors: { b: 'boom' } });
  await quiet(() => t.handleDeleteMultiple(['a', 'b', 'c']));
  assert.deepEqual(t.list(), ['a']);
  assert.deepEqual(t.marked(), ['b', 'c']);
  assert.deepEqual(t.log.toasts, ['error:Delete Failed:1 image could not be deleted and is back in your library. Try again. 1 image could not be fully deleted. It will be retried automatically.']);
});

test('a batch where every delete works, even with broken local storage, reports success', async () => {
  const t = setup({ indexedDbBroken: true });
  await quiet(() => t.handleDeleteMultiple(['a', 'b']));
  assert.deepEqual(t.list(), ['c']);
  assert.deepEqual(t.log.toasts, ['success:Deleted:2 images removed.']);
});

test('single delete with no session puts the item back where it was', async () => {
  const t = setup({ signedOutCalls: [0] });
  await quiet(() => t.handleDelete(items[1]));
  assert.deepEqual(t.list(), ['a', 'b', 'c']);
  assert.deepEqual(t.marked(), []);
  assert.deepEqual(t.log.toasts, ['error:Delete Failed:The image could not be deleted and is back in your library. Try again.']);
});

test('single delete with a queued DB failure stays off the list and promises the retry', async () => {
  const t = setup({ dbErrors: { b: 'boom' } });
  await quiet(() => t.handleDelete(items[1]));
  assert.deepEqual(t.list(), ['a', 'c']);
  assert.deepEqual(t.log.toasts, ['error:Delete Failed:Could not fully delete the image. It will be retried automatically.']);
});

test('a queued id leaves the queue and the server row goes once a later retry works', async () => {
  const t = setup({ dbErrors: { a: 'boom' } });
  await quiet(() => assert.rejects(t.deleteImage(items[0])));
  assert.deepEqual(t.pending(), ['a']);
  assert.ok(t.serverRows.has('a'));
  await quiet(() => t.retryPendingDeletions(t.env.mediaSessionUserId));
  assert.deepEqual(t.pending(), ['a']); // still failing: stays queued
  delete t.dbErrors.a;
  await t.retryPendingDeletions('other');
  assert.deepEqual(t.pending(), ['a']);
  assert.ok(t.serverRows.has('a'));
  await t.retryPendingDeletions(t.env.mediaSessionUserId);
  assert.deepEqual(t.pending(), []);
  assert.ok(!t.serverRows.has('a'));
});

test('deleting the same id twice does not duplicate the queue entry', async () => {
  const t = setup({ dbErrors: { a: 'boom' } });
  await quiet(() => assert.rejects(t.deleteImage(items[0])));
  await quiet(() => assert.rejects(t.deleteImage(items[0])));
  assert.deepEqual(t.pending(), ['a']);
});

test('deleting a queued id again after the database recovers succeeds and dequeues it', async () => {
  const t = setup({ dbErrors: { a: 'boom' } });
  await quiet(() => assert.rejects(t.deleteImage(items[0])));
  delete t.dbErrors.a;
  await t.deleteImage(items[0]);
  assert.deepEqual(t.pending(), []);
  assert.ok(!t.serverRows.has('a'));
});

test('deleting an id that is already gone resolves and queues nothing', async () => {
  const t = setup();
  await t.deleteImage(items[0]);
  await t.deleteImage(items[0]);
  assert.deepEqual(t.pending(), []);
});

test('deleteImage rejects as not queued when the session lookup throws', async () => {
  const t = setup({ sessionErrorCalls: [0] });
  await assert.rejects(t.deleteImage(items[0]), err => err instanceof t.DeleteNotQueuedError && /auth service down/.test(err.message));
  assert.deepEqual(t.pending(), []);
});

test('a batch whose session lookup throws is restored, not reported as queued', async () => {
  const t = setup({ sessionErrorCalls: [0, 1] });
  const result = await quiet(() => t.deleteImages(items.slice(0, 2)));
  assert.deepEqual([ids(result.notQueued), ids(result.queued)], [['a', 'b'], []]);
});

test('a switch between the workspace check and storage binding cannot delete under the new owner', async () => {
  for (const batch of [false, true]) {
    const t = setup({ switchAt: 'bind' });
    await quiet(() => batch ? t.handleDeleteMultiple(['a', 'b']) : t.handleDelete(items[0]));
    assert.deepEqual(t.log.removed, []);
    assert.deepEqual(t.log.deleted, []);
    assert.deepEqual(t.log.idbDeleted, []);
    assert.deepEqual(t.marked(), []);
    assert.deepEqual(t.list(), ['a', 'b', 'c']);
  }
});

test('switching during storage removal leaves the new account’s cache and rows untouched', async () => {
  const t = setup({ switchAt: 'remove' });
  await quiet(() => t.handleDelete(items[0]));
  assert.deepEqual(t.log.deleted, []);
  assert.deepEqual(t.log.idbDeleted, []);
  assert.deepEqual(t.log.invalidated, []);
  assert.deepEqual(t.pending('other'), []);
  assert.deepEqual(t.list(), ['a', 'b', 'c']);
});

test('a late database response cannot queue a retry or delete from the next account', async () => {
  for (const failed of [true, false]) {
    const t = setup({ switchAt: 'delete', dbErrors: failed ? { a: 'offline' } : {} });
    await quiet(() => t.handleDeleteMultiple(['a']));
    assert.deepEqual(t.log.deleted, [['a', 'u1']]);
    assert.deepEqual(t.pending('other'), []);
    assert.deepEqual(t.log.idbDeleted, []);
    assert.deepEqual(t.list(), failed ? ['a', 'b', 'c'] : ['b', 'c']);
  }
});

test('failed deletion keeps older pages behind the restored items and does not mark unseen rows', async () => {
  const t = setup({ signedOutCalls: [0] });
  const deletion = quiet(() => t.handleDeleteMultiple(['b', 'older']));
  t.env.setGeneratedMedia(current => [{ id: 'new', createdAt: 4 }, ...current, { id: 'older', createdAt: 0 }]);
  await deletion;
  assert.deepEqual(t.list(), ['new', 'a', 'b', 'c', 'older']);
  assert.deepEqual(t.marked(), []);
});
