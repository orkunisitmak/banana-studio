import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { WorkspaceQuery } from '../desktop/shared/query.mjs';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const bundle = await build({ stdin: { contents: "export { savePerson } from './src/services/storageService';", resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');" }, plugins: [{ name: 'person-save', setup(b) {
    b.onResolve({ filter: /\/authService$|^tus-js-client$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'tus-js-client' ? 'export class Upload {}' :
      "export const supabase={from:table=>globalThis.__personSave.from(table)}; export const getCurrentUserId=async()=>globalThis.__personSave.owner,SUPABASE_URL='https://storage.invalid';" }));
  } }] });
const { savePerson } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-person-'));
  const store = new LocalWorkspace(root);
  t.after(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const f = globalThis.__personSave = { store, owner: store.user.id, loseAnswer: false,
    from: table => new WorkspaceQuery(async plan => {
      const result = store.execute(plan, true);
      if (!f.loseAnswer) return result;
      f.loseAnswer = false;
      return { data: null, error: { message: 'TypeError: Failed to fetch' } };
    }, table) };
  return f;
}
const person = (name, data = 'data:image/png;base64,AAAA') => ({ id: 'person', name, photos: [{ id: 'photo', data, mimeType: 'image/png' }], isMe: false, createdAt: 1, updatedAt: 0 });

test('saving a person again after a lost answer keeps one row with the latest edits', async t => {
  const f = workspace(t);
  f.loseAnswer = true;
  await assert.rejects(savePerson(person('Ada'), true), /could not be saved/);
  const saved = await savePerson(person('Ada Lovelace'), true);
  assert.equal(saved.name, 'Ada Lovelace');
  assert.deepEqual(f.store.all('saved_people').map(row => [row.id, row.name, row.updated_at]), [['person', 'Ada Lovelace', saved.updatedAt]]);
  // An ID that belongs to someone else stays a failure.
  f.store.put('saved_people', 'person', { ...f.store.get('saved_people', 'person'), user_id: 'other' });
  await assert.rejects(savePerson(person('Mine'), true), /could not be saved/);
  assert.equal(f.store.get('saved_people', 'person').name, 'Ada Lovelace');
});

test('a large transparent photo keeps its transparency when it is compressed', async t => {
  workspace(t);
  const previous = { Image: globalThis.Image, document: globalThis.document };
  t.after(() => Object.assign(globalThis, previous));
  globalThis.Image = class { width = 1; height = 1; set src(_value) { queueMicrotask(() => this.onload()); } };
  globalThis.document = { createElement: () => ({ toDataURL: type => `data:${type};base64,${type.slice(6)}`,
    getContext: () => ({ drawImage() {}, getImageData: () => ({ data: Uint8ClampedArray.of(0, 0, 0, 0) }) }) }) };
  const saved = await savePerson(person('Logo', `data:image/png;base64,${'A'.repeat(1_500_000)}`), true);
  assert.deepEqual(saved.photos, [{ id: 'photo', data: 'data:image/webp;base64,webp', mimeType: 'image/webp' }]);
});
