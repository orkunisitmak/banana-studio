import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeLoadedGalleryHistory, planGalleryResume, renewGalleryLinks } from '../src/lib/gallery/galleryHistoryMerge.ts';

const startedAt = 1000;
const row = (id, createdAt, extra = {}) => ({ id, createdAt, isFavorite: false, folderId: null, ...extra });

// Mirrors App: each page callback merges the cumulative snapshot with the IDs delivered before it.
const load = (pages, edits = []) => {
  let state = [], delivered = new Set();
  pages.forEach((page, index) => {
    const before = delivered;
    delivered = new Set([...before, ...page.map(item => item.id)]);
    state = mergeLoadedGalleryHistory(state, page, startedAt, before);
    state = edits[index]?.(state) ?? state;
  });
  return state;
};

test('later history pages keep edits and deletions made to rows already shown', () => {
  const first = [row('A', 900), row('B', 800)];
  const state = load([first, [...first, row('C', 700)]], [
    current => [row('NEW', 1500), ...current.filter(item => item.id !== 'B').map(item => item.id === 'A' ? { ...item, isFavorite: true, folderId: 'f1' } : item)],
  ]);
  assert.deepEqual(state.map(item => item.id), ['NEW', 'A', 'C']);
  assert.equal(state[1].isFavorite, true);
  assert.equal(state[1].folderId, 'f1');
});

test('a single snapshot still shows every row, and a job submitted during loading keeps its newer state', () => {
  assert.deepEqual(load([[row('A', 900), row('B', 800)]]).map(item => item.id), ['A', 'B']);
  const merged = mergeLoadedGalleryHistory([row('J', 1200, { status: 'completed' })], [row('J', 1200, { status: 'processing' })], startedAt, new Set());
  assert.deepEqual(merged.map(item => item.status), ['completed']);
});

test('a later page fills the url of a row shown without one, keeping the user edits', () => {
  const merged = mergeLoadedGalleryHistory([row('A', 900, { url: '', isFavorite: true })], [row('A', 900, { url: 'https://media.example/a.png' })], startedAt, new Set(['A']));
  assert.equal(merged[0].url, 'https://media.example/a.png');
  assert.equal(merged[0].isFavorite, true);
  const kept = mergeLoadedGalleryHistory([row('A', 900, { url: 'https://media.example/current.png' })], [row('A', 900, { url: 'https://media.example/a.png' })], startedAt, new Set(['A']));
  assert.equal(kept[0].url, 'https://media.example/current.png');
});

test('a later page refreshes the signed URL of the same stored file without dropping edits', () => {
  const shown = row('A', 900, { url: 'https://media.example/a.png?token=old', storagePath: 'u1/a.png', isFavorite: true });
  const refreshed = mergeLoadedGalleryHistory([shown], [row('A', 900, { url: 'https://media.example/a.png?token=fresh', storagePath: 'u1/a.png' })], startedAt, new Set(['A']));
  assert.equal(refreshed[0].url, 'https://media.example/a.png?token=fresh');
  assert.equal(refreshed[0].isFavorite, true);
  const otherFile = mergeLoadedGalleryHistory([shown], [row('A', 900, { url: 'https://media.example/old.png?token=x', storagePath: 'u1/old.png' })], startedAt, new Set(['A']));
  assert.equal(otherFile[0].url, 'https://media.example/a.png?token=old');
});

test('private thumbnails renew independently, but a missing URL cannot import another file', () => {
  const photo = row('photo', 700, {
    storagePath: 'one.png', url: '', thumbnailPath: 'small.png', thumbnailUrl: 'old-preview', folderId: 'chosen',
  });
  const replacement = { ...photo, storagePath: 'other.png', url: 'other', thumbnailUrl: 'other-preview' };
  const visible = [photo];
  assert.equal(mergeLoadedGalleryHistory(visible, [replacement], startedAt), visible);

  const signed = { ...photo, url: 'signed', thumbnailUrl: 'signed-preview', folderId: null };
  const renewed = mergeLoadedGalleryHistory(visible, [signed], startedAt);
  assert.deepEqual(renewed, [{ ...signed, folderId: 'chosen' }]);
  const stalePreview = { ...signed, url: '', thumbnailPath: 'previous.png', thumbnailUrl: 'wrong-preview' };
  assert.equal(mergeLoadedGalleryHistory(renewed, [stalePreview], startedAt), renewed);
});

test('overlapping rows appear once and the final snapshot retains live job state and list identity', () => {
  const completed = row('job', 800, { status: 'completed', url: 'blob:local-result', syncStatus: 'local-only' });
  const processing = row('job', 800, { status: 'processing', url: '' });
  const older = row('older', 600);
  const snapshot = [processing, older, { ...older }];
  const merged = mergeLoadedGalleryHistory([completed], snapshot, startedAt, new Set(['job']));
  assert.deepEqual(merged, [completed, older]);
  const delivered = new Set(['job', 'older']);
  assert.equal(mergeLoadedGalleryHistory(merged, snapshot, startedAt, delivered), merged);
});

test('a stale duplicate before a live job cannot remove it or move it behind history', () => {
  const stale = row('job', 900, { status: 'processing' });
  const live = row('job', 1200, { status: 'completed', url: 'blob:result' });
  const other = row('other', 800);
  const current = [stale, other, live, { ...live }];
  assert.deepEqual(mergeLoadedGalleryHistory(current, [other, stale], startedAt), [live, other]);
  assert.deepEqual(mergeLoadedGalleryHistory(current, [other], startedAt), [live, other]);
});

test('links filled on a later page keep renewing only for the same private files', () => {
  const empty = row('a', 800, { url: '', folderId: 'edited' });
  const filled = { ...empty, storagePath: 'a.png', url: 'first', thumbnailPath: 't.png', thumbnailUrl: 'small' };
  const merged = mergeLoadedGalleryHistory([empty], [filled], startedAt);
  const refreshed = { ...filled, url: 'next', thumbnailUrl: 'next-small' };
  const renewed = renewGalleryLinks(merged, [refreshed]);
  assert.deepEqual(renewed, [refreshed]);
  assert.equal(renewGalleryLinks(renewed, [{ ...filled, storagePath: 'other.png' }]), renewed);
});

test('only surviving unowned jobs from the original load resume, using their latest details', () => {
  const first = row('video', 900, { status: 'pending', mediaType: 'video' });
  const gone = row('deleted', 500, { status: 'pending' });
  const finished = row('finished', 400, { status: 'processing' });
  const owned = row('active', 350, { status: 'processing' });
  const newJob = row('capture', startedAt, { status: 'pending' });
  const snapshot = [newJob, first, gone, finished, owned, { ...first }];
  const ready = { ...first, taskId: 'accepted', folderId: 'moved', status: 'processing' };
  const visible = [newJob, ready, { ...finished, status: 'completed', url: 'result' }, owned];
  const merged = mergeLoadedGalleryHistory(visible, snapshot, startedAt, new Set(snapshot.map(item => item.id)));
  const plan = planGalleryResume(snapshot, startedAt, item => ['pending', 'processing'].includes(item.status));
  const jobs = plan.select(merged, new Set(['active']));
  assert.deepEqual(jobs, [ready]);
  assert.equal(jobs[0], ready);
});

test('focus renews the same private file only, leaving local results and unchanged identities intact', () => {
  const local = row('local', 1100, { url: 'blob:local', syncStatus: 'local-only' });
  const video = row('video', 900, { storagePath: 'video.mp4', url: 'old', thumbnailPath: 'thumb.png', thumbnailUrl: 'preview', folderId: 'edited' });
  const changed = row('other', 800, { storagePath: 'replacement.png', url: '' });
  const remote = [
    row('local', 1100, { url: 'old-server-copy' }),
    { ...video, url: 'new', thumbnailPath: 'different.png', thumbnailUrl: 'wrong', folderId: null },
    { ...changed, storagePath: 'stale.png', url: 'stale' },
  ];
  const renewed = renewGalleryLinks([local, video, changed], remote);
  assert.deepEqual(renewed, [local, { ...video, url: 'new' }, changed]);
  assert.equal(renewed[0], local);
  assert.equal(renewed[2], changed);
  assert.equal(renewGalleryLinks(renewed, remote), renewed);
});
