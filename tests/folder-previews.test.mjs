import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFolderPreviewIndex, selectFolderPreviewTiles } from '../src/components/folderPreviews.ts';

const folders = [
  { id: 'work' }, { id: 'drafts', parentId: 'work' }, { id: 'exports', parentId: 'work' },
  { id: 'stills', parentId: 'drafts' }, { id: 'archive', parentId: 'unavailable' },
];

test('covers prefer direct media, then order ties across branches by the original gallery order', () => {
  const index = buildFolderPreviewIndex(folders, [
    { id: 'still', folderId: 'stills', createdAt: 4, url: 'still.jpg' },
    { id: 'poster', folderId: 'work', createdAt: 1, url: '', thumbnailUrl: 'poster.jpg' },
    { id: 'final', folderId: 'exports', createdAt: 4, url: 'final.jpg' },
    { id: 'clip', folderId: 'work', createdAt: 2, mediaType: 'video', thumbnailUrl: 'clip.jpg', url: 'clip.mp4' },
    { id: 'draft', folderId: 'drafts', createdAt: 4, url: 'draft.jpg' },
    { id: 'latest', folderId: 'stills', createdAt: 5, url: 'latest.jpg' },
    { id: 'unrelated', folderId: 'archive', createdAt: 8, url: 'unrelated.jpg' },
  ]);
  assert.deepEqual(index.get('work').map(item => item.id), ['clip', 'poster', 'latest', 'still', 'final', 'draft']);
  assert.deepEqual(index.get('exports').map(item => item.id), ['final']);
  assert.deepEqual(index.get('drafts').map(item => item.id), ['draft', 'latest', 'still']);
  const failed = new Set(['image:clip.jpg', 'image:poster.jpg', 'image:latest.jpg']);
  assert.deepEqual(selectFolderPreviewTiles(index.get('work'), failed)[0].source, { kind: 'video', src: 'clip.mp4' });
  failed.add('video:clip.mp4');
  assert.deepEqual(selectFolderPreviewTiles(index.get('work'), failed).map(tile => tile.id), ['still', 'final', 'draft']);
});

test('only the first newest usable row for a media ID contributes, even if it moved outside a folder', () => {
  const chosen = { id: 'revision', folderId: 'exports', createdAt: 6, url: 'new.jpg' };
  const peer = { id: 'peer', folderId: 'drafts', createdAt: 6, url: 'peer.jpg' };
  const newer = { ...chosen, folderId: 'work', createdAt: 7 };
  const index = buildFolderPreviewIndex(folders, [
    { ...chosen, folderId: 'work', createdAt: 1 }, peer, chosen,
    { ...chosen, folderId: 'archive' }, { ...newer, isLoading: true }, { ...newer, status: 'pending' },
    { ...newer, error: 'failed' }, { ...newer, url: ' ', thumbnailUrl: '' },
    { ...chosen, id: 'moved' }, { ...newer, id: 'moved', folderId: null },
    { ...chosen, id: 'removed' }, { ...newer, id: 'removed', folderId: 'unavailable' },
  ]);
  assert.deepEqual(index.get('work'), [peer, chosen]);
  assert.deepEqual(index.get('archive'), []);
  assert.equal(index.get('unavailable'), undefined);
});

test('a refreshed cover drops moved descendants when stored timestamps are numeric strings', () => {
  const old = { id: 'moved', folderId: 'stills', createdAt: '9', url: 'old.jpg' };
  const before = buildFolderPreviewIndex(folders, [old]);
  assert.deepEqual(before.get('work'), [old]);
  const moved = { ...old, folderId: null, createdAt: '10' };
  const added = { id: 'added', folderId: 'exports', createdAt: '11', url: 'new.jpg' };
  const after = buildFolderPreviewIndex(folders, [added, old, moved]);
  assert.deepEqual(after.get('work'), [added]);
  assert.deepEqual(after.get('stills'), []);
  assert.deepEqual(after.get('work'), [added]);
});

test('a long folder loop terminates without duplicate candidates or leaking direct-first order between covers', () => {
  const count = 12_000;
  const loop = Array.from({ length: count }, (_, i) => ({ id: `f${i}`, parentId: `f${(i + 1) % count}` }));
  const first = { id: 'start', folderId: 'f0', createdAt: 1, url: 'start.png' };
  const second = { id: 'next', folderId: 'f1', createdAt: 2, url: 'next.png' };
  const index = buildFolderPreviewIndex(loop, [first, second]);
  assert.deepEqual(index.get('f0'), [first, second]);
  assert.deepEqual(index.get('f1'), [second, first]);
});
