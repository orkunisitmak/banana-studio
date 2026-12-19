import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const fixture = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-projects-'));
  return {
    root,
    store: new LocalWorkspace(path.join(root, 'data')),
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); },
  };
};

const projectRow = owner => ({
  id: 'project-local',
  user_id: owner,
  name: '24 saat terk edilmiş otelde',
  data: {
    brief: { topic: 'Abandoned hotel', emotion: 'Unease', details: 'Red corridor light', linkedPeople: [], linkedReferences: [] },
    concepts: [{ id: 'concept-1', title: 'Closer face', composition: 'Corridor', references: '', imageIds: ['img-1'], createdAt: 2, updatedAt: 2 }],
    branches: [{ id: 'branch-1', conceptId: 'concept-1', label: 'Darker corridor', note: 'Corridor works', sourceImageId: 'img-1', resultImageId: 'img-2', createdAt: 3, updatedAt: 3 }],
    finalImageId: 'img-2',
    finalNote: 'Corridor mood',
    finalDecidedAt: 4,
    finalHistory: [{ id: 'final-1', imageId: 'img-2', note: 'Corridor mood', decidedAt: 4 }],
  },
  created_at: 1,
  updated_at: 4,
});

test('local workspace persists projects across reopen without duplicating media', async () => {
  const f = fixture();
  try {
    const owner = f.store.user.id;
    const db = f.store.client(false);
    const row = projectRow(owner);
    const inserted = await db.from('projects').upsert(row, { onConflict: 'id' });
    assert.equal(inserted.error, null);

    let selected = await db.from('projects').select('*').eq('user_id', owner);
    assert.equal(selected.error, null);
    assert.deepEqual(selected.data.map(item => item.id), ['project-local']);
    assert.deepEqual(selected.data[0].data.branches, row.data.branches);
    assert.deepEqual(selected.data[0].data.finalHistory, row.data.finalHistory);

    f.store.close();
    f.store = new LocalWorkspace(path.join(f.root, 'data'));
    selected = await f.store.client().from('projects').select('*').eq('user_id', owner);
    assert.deepEqual(selected.data[0].data.brief.topic, 'Abandoned hotel');
    assert.equal(selected.data[0].data.finalImageId, 'img-2');

    const updated = {
      ...row,
      name: 'Updated project',
      data: { ...row.data, finalImageId: 'img-3', finalHistory: [...row.data.finalHistory, { id: 'final-2', imageId: 'img-3', note: 'Moved final', decidedAt: 9 }] },
      updated_at: 9,
    };
    assert.equal((await f.store.client().from('projects').upsert(updated, { onConflict: 'id' })).error, null);
    selected = await f.store.client().from('projects').select('*').eq('user_id', owner);
    assert.equal(selected.data.length, 1);
    assert.equal(selected.data[0].name, 'Updated project');
    assert.equal(selected.data[0].data.finalHistory.length, 2);
    assert.equal(f.store.db.prepare('SELECT count(*) AS count FROM jobs').get().count, 0);
    assert.equal(f.store.all('usage_logs').length, 0);

    assert.equal((await f.store.client().from('projects').delete().eq('id', 'project-local').eq('user_id', owner)).error, null);
    selected = await f.store.client().from('projects').select('*').eq('user_id', owner);
    assert.deepEqual(selected.data, []);
  } finally {
    f.store.close();
    f.cleanup();
  }
});

test('projects in one local workspace are not visible from another workspace', async () => {
  const first = fixture();
  const second = fixture();
  try {
    assert.equal((await first.store.client().from('projects').upsert(projectRow(first.store.user.id), { onConflict: 'id' })).error, null);
    const firstRows = await first.store.client().from('projects').select('*').eq('user_id', first.store.user.id);
    const secondRows = await second.store.client().from('projects').select('*').eq('user_id', second.store.user.id);
    assert.equal(firstRows.data.length, 1);
    assert.deepEqual(secondRows.data, []);
    assert.equal(first.store.get('projects', 'project-local').data.branches[0].label, 'Darker corridor');
  } finally {
    first.store.close();
    second.store.close();
    first.cleanup();
    second.cleanup();
  }
});
