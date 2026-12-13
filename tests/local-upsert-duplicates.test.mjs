import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const withStore = async run => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-upsert-'));
  const store = new LocalWorkspace(path.join(root, 'data'));
  try {
    return await run(store, store.client(true));
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
};

test('upsert with ignoreDuplicates: true keeps existing rows and skips intra-batch duplicates', () =>
  withStore(async (store, db) => {
    assert.equal((await db.from('usage_logs').insert({ id: 'u1', estimated_cost: 0.42, created_at: 1000 })).error, null);

    const res = await db.from('usage_logs').upsert(
      [
        { id: 'u1', estimated_cost: 0.10 },
        { id: 'u2', estimated_cost: 0.25, created_at: 2000 },
        { id: 'u2', estimated_cost: 0.99 },
      ],
      { onConflict: 'id', ignoreDuplicates: true },
    ).select('*');

    assert.equal(res.error, null);
    assert.deepEqual(store.get('usage_logs', 'u1').estimated_cost, 0.42);
    assert.deepEqual(store.get('usage_logs', 'u1').created_at, 1000);
    assert.deepEqual(store.get('usage_logs', 'u2').estimated_cost, 0.25);
    assert.deepEqual(res.data.map(row => row.id), ['u2']);
  }));

test('upsert without ignoreDuplicates preserves existing created_at when omitted from the update', () =>
  withStore(async (store, db) => {
    assert.equal((await db.from('generations').insert({ id: 'g1', prompt: 'old', created_at: 1000 })).error, null);
    const res = await db.from('generations').upsert({ id: 'g1', prompt: 'new' }, { onConflict: 'id' });
    assert.equal(res.error, null);
    const saved = store.get('generations', 'g1');
    assert.equal(saved.prompt, 'new');
    assert.equal(saved.created_at, 1000);
  }));

test('batch insert rejects intra-batch duplicate IDs with 23505 without writing partial rows', () =>
  withStore(async (store, db) => {
    const res = await db.from('folders').insert([
      { id: 'f1', name: 'First' },
      { id: 'f1', name: 'Second' },
    ]);
    assert.equal(res.error?.code, '23505');
    assert.equal(store.get('folders', 'f1'), null);
  }));

test('reused WorkspaceQuery resets ignoreDuplicates on subsequent upsert without it', () =>
  withStore(async (store, db) => {
    assert.equal((await db.from('generations').insert({ id: 'g2', prompt: 'v1', created_at: 1000 })).error, null);
    const query = db.from('generations');
    assert.equal((await query.upsert({ id: 'g2', prompt: 'skipped' }, { onConflict: 'id', ignoreDuplicates: true })).error, null);
    assert.equal(store.get('generations', 'g2').prompt, 'v1');
    assert.equal((await query.upsert({ id: 'g2', prompt: 'v2' }, { onConflict: 'id' })).error, null);
    assert.equal(store.get('generations', 'g2').prompt, 'v2');
    assert.equal(store.get('generations', 'g2').created_at, 1000);
  }));

test('a failed returning query rolls back inserts, updates and deletes, including a singular response mismatch', () =>
  withStore(async (store, db) => {
    const rows = [{ id: 'a', name: 'First' }, { id: 'b', name: 'Second' }];
    const badSelection = await db.from('folders').insert(rows).select('id,bad column');
    assert.ok(badSelection.error);
    assert.deepEqual(store.all('folders'), []);

    assert.equal((await db.from('folders').insert(rows)).error, null);
    const updated = await db.from('folders').update({ name: 'Renamed' }).in('id', ['a', 'b']).select('id').single();
    assert.equal(updated.error?.code, 'PGRST116');
    const removed = await db.from('folders').delete().in('id', ['a', 'b']).select('id').maybeSingle();
    assert.equal(removed.error?.code, 'PGRST116');
    assert.deepEqual((await db.from('folders').select('id,name').order('id')).data, rows);
  }));

test('changing a row ID cannot overwrite another record or leave a second copy', () =>
  withStore(async (store, db) => {
    await db.from('folders').insert([{ id: 'a', name: 'First' }, { id: 'b', name: 'Second' }]);
    for (const id of ['b', 'new']) {
      const result = await db.from('folders').update({ id, name: 'Changed' }).eq('id', 'a');
      assert.ok(result.error);
    }
    assert.equal(store.get('folders', 'a').name, 'First');
    assert.equal(store.get('folders', 'b').name, 'Second');
    assert.equal(store.get('folders', 'new'), null);
  }));

test('batch deletion honors owner and ID predicates, deduplicates IDs and does not echo removed media', () =>
  withStore(async (store, db) => {
    await db.from('generations').insert([
      { id: 'keep', user_id: 'other' }, { id: 'drop', reference_images: [{ data: 'inline photo' }] },
      { id: 'also-keep' },
    ]);
    await db.from('folders').insert({ id: 'drop', name: 'Not a generation' });
    const removed = await db.from('generations').delete().eq('user_id', store.user.id).in('id', ['keep', 'drop', 'drop']);
    assert.deepEqual(removed, { data: null, error: null });
    assert.deepEqual((await db.from('generations').select('id').order('id')).data, [{ id: 'also-keep' }, { id: 'keep' }]);
    assert.equal(store.get('folders', 'drop').name, 'Not a generation');
  }));

test('provider tracking accepts a full-length task ID without counting the local provider prefix', () =>
  withStore(async (_store, db) => {
    const task = 'x'.repeat(200);
    const registry = () => db.from('provider_tasks');
    for (const provider of ['fal', 'evolink']) {
      const { error } = await registry().insert({ provider, task_id: task });
      assert.equal(error, null);
      assert.equal((await registry().insert({ provider, task_id: task })).error?.code, '23505');
      assert.deepEqual((await registry().select('provider').eq('provider', provider).eq('task_id', task).single()).data, { provider });
    }
    assert.ok((await registry().insert({ provider: 'fal', task_id: task + 'x' })).error);
  }));
