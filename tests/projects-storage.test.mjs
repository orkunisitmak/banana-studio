import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const state = {
  user: 'u1',
  rows: new Map(),
  calls: [],
  tables: [],
  saveError: null,
  loadError: null,
  deleteError: null,
  fetchCalls: 0,
};

const clone = value => JSON.parse(JSON.stringify(value));
const matches = (row, filters) => filters.every(([column, value]) => row[column] === value);
const execute = plan => {
  state.calls.push(clone(plan));
  if (plan.table !== 'projects') {
    state.tables.push(plan.table);
    throw new Error(`Unexpected table ${plan.table}`);
  }
  if (plan.op === 'select') {
    if (state.loadError) return { data: null, error: { message: state.loadError } };
    return { data: Array.from(state.rows.values()).filter(row => matches(row, plan.filters)).map(clone), error: null };
  }
  if (plan.op === 'upsert') {
    if (state.saveError) return { data: null, error: { message: state.saveError } };
    const row = clone(plan.value);
    assert.equal(row.user_id, state.user);
    const previous = state.rows.get(row.id);
    state.rows.set(row.id, previous ? { ...row, created_at: previous.created_at } : row);
    return { data: null, error: null };
  }
  if (plan.op === 'delete') {
    if (state.deleteError) return { data: null, error: { message: state.deleteError } };
    for (const [id, row] of state.rows) if (matches(row, plan.filters)) state.rows.delete(id);
    return { data: null, error: null };
  }
  throw new Error(`Unexpected operation ${plan.op}`);
};

const client = {
  from(table) {
    const plan = { table, op: 'select', filters: [], value: null };
    const query = {
      select() { return query; },
      upsert(value, options) { plan.op = 'upsert'; plan.value = value; plan.onConflict = options?.onConflict; return query; },
      delete() { plan.op = 'delete'; return query; },
      eq(column, value) { plan.filters.push([column, value]); return query; },
      order() { return query; },
      limit() { return query; },
      then(resolve, reject) {
        try {
          return Promise.resolve(execute(plan)).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).then(resolve, reject);
        }
      },
    };
    return query;
  },
  storage: { from() { throw new Error('Projects must not touch media storage.'); } },
};

globalThis.__projectClient = client;
globalThis.__projectState = state;
globalThis.window = { location: { origin: 'https://app.example' } };
globalThis.fetch = async () => {
  state.fetchCalls += 1;
  throw new Error('Projects must not make network requests.');
};

const stubs = {
  authService: `export const supabase=globalThis.__projectClient;export const getCurrentUserId=async()=>globalThis.__projectState.user;export const SUPABASE_URL='https://example.invalid';`,
  'supabase-js': 'export const isAuthSessionMissingError=error=>error?.name==="AuthSessionMissingError";',
  runtimeConfig: 'export const isLocalWorkspace=()=>false;export const getWorkspaceConfig=()=>({mode:"cloud"});export const getCloudPublicConfig=()=>({supabaseUrl:"https://example.invalid",supabasePublishableKey:"k"});',
  browserClient: 'export const createLocalWorkspaceClient=()=>({});',
  'tus-js-client': 'export class Upload{}',
};
const compiled = await build({
  entryPoints: ['src/services/storageService.ts'],
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: /^(\.\/authService|@supabase\/supabase-js|.*\/runtimeConfig|.*\/browserClient|tus-js-client)$/ }, args => ({
        path: Object.keys(stubs).find(key => args.path.endsWith(key)), namespace: 'stub',
      }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, args => ({ path: import.meta.resolve(args.path), external: true }));
    },
  }],
});
const storage = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

const reset = () => {
  state.user = 'u1';
  state.rows.clear();
  state.calls = [];
  state.tables = [];
  state.saveError = null;
  state.loadError = null;
  state.deleteError = null;
  state.fetchCalls = 0;
};

const sampleProject = () => ({
  id: 'project-1',
  name: '24 saat terk edilmiş otelde',
  brief: {
    topic: 'Abandoned hotel', emotion: 'Tense curiosity', details: 'Keep the red corridor light',
    linkedPeople: [{ id: 'person-1', name: 'Ece' }], linkedReferences: [{ id: 'ref-1', name: 'Lobby' }],
  },
  concepts: [{ id: 'concept-1', title: 'Closer face', composition: 'Corridor close-up', references: 'Lobby', imageIds: ['img-1'], createdAt: 2, updatedAt: 3 }],
  branches: [{ id: 'branch-1', conceptId: 'concept-1', label: 'Darker corridor', note: 'Corridor works, face stayed small', sourceImageId: 'img-1', resultImageId: 'img-2', createdAt: 4, updatedAt: 5 }],
  finalImageId: 'img-2',
  finalNote: 'Corridor mood is right',
  finalDecidedAt: 6,
  finalHistory: [
    { id: 'final-1', imageId: 'img-1', note: 'First try', decidedAt: 5 },
    { id: 'final-2', imageId: 'img-2', note: 'Corridor mood is right', decidedAt: 6 },
  ],
  createdAt: 1,
  updatedAt: 6,
});

test('projects persist and reopen with brief, concepts, branches and final history', async () => {
  reset();
  const project = sampleProject();
  const saved = await storage.saveProject(project);
  assert.deepEqual(saved, project);
  const reloaded = await storage.getProjects();
  assert.deepEqual(reloaded, [project]);
  assert.equal(state.fetchCalls, 0);
  assert.deepEqual(state.tables, []);
  assert.equal(state.calls[0].op, 'upsert');
  assert.equal(state.calls[0].onConflict, 'id');
  assert.equal(state.calls[0].value.user_id, 'u1');
  assert.deepEqual(state.calls[0].value.data.branches, project.branches);
  assert.deepEqual(state.calls[0].value.data.finalHistory, project.finalHistory);
});

test('updates overwrite only the saved project row and reload returns latest values', async () => {
  reset();
  const project = sampleProject();
  await storage.saveProject(project);
  const updated = {
    ...project,
    name: 'Otel — final seçildi',
    branches: [...project.branches, {
      id: 'branch-2', conceptId: 'concept-1', label: 'Closer face', note: 'Face is clearer', sourceImageId: 'img-1', resultImageId: 'img-3', createdAt: 7, updatedAt: 7,
    }],
    updatedAt: 8,
  };
  await storage.saveProject(updated);
  const upsert = state.calls.at(-1);
  assert.deepEqual(await storage.getProjects(), [updated]);
  assert.equal(state.rows.size, 1);
  assert.equal(upsert.value.created_at, project.createdAt);
});

test('save, load and delete errors propagate instead of reporting success', async () => {
  reset();
  const project = sampleProject();
  state.saveError = 'RLS denied';
  await assert.rejects(storage.saveProject(project), /Project could not be saved: RLS denied/);
  assert.equal(state.rows.size, 0);

  state.saveError = null;
  await storage.saveProject(project);
  state.loadError = 'connection reset';
  await assert.rejects(storage.getProjects(), /Projects could not be loaded: connection reset/);
  state.loadError = null;

  state.deleteError = 'delete denied';
  await assert.rejects(storage.deleteProject(project.id), /Project could not be deleted: delete denied/);
  assert.equal(state.rows.has(project.id), true);
  state.deleteError = null;
  await storage.deleteProject(project.id);
  assert.equal(state.rows.has(project.id), false);
});

test('project reads, writes and deletes stay scoped to the signed-in owner', async () => {
  reset();
  state.rows.set('other-project', {
    id: 'other-project', user_id: 'u2', name: 'Other user project', data: {}, created_at: 1, updated_at: 1,
  });
  await storage.saveProject(sampleProject());
  const loaded = await storage.getProjects();
  assert.deepEqual(loaded.map(project => project.id), ['project-1']);
  const selectCall = state.calls.find(call => call.op === 'select');
  assert.deepEqual(selectCall.filters, [['user_id', 'u1']]);
  assert.equal(state.calls.find(call => call.op === 'upsert').value.user_id, 'u1');
  await storage.deleteProject('project-1');
  const deleteCall = state.calls.find(call => call.op === 'delete');
  assert.deepEqual(deleteCall.filters, [['id', 'project-1'], ['user_id', 'u1']]);
  assert.equal(state.rows.has('other-project'), true);

  state.user = null;
  state.calls = [];
  assert.deepEqual(await storage.getProjects(), []);
  assert.equal(state.calls.length, 0);
  await assert.rejects(storage.saveProject(sampleProject()), /Sign in to save a project/);
  assert.equal(state.calls.length, 0);
  await assert.rejects(storage.deleteProject('project-1'), /Not authenticated/);
  assert.equal(state.calls.length, 0);
  assert.equal(state.fetchCalls, 0);
});

test('project creation and linking code never calls a generation provider', () => {
  const dialog = readFileSync(new URL('../src/components/ProjectDialog.tsx', import.meta.url), 'utf8');
  const model = readFileSync(new URL('../src/lib/projects/projectModel.ts', import.meta.url), 'utf8');
  for (const source of [dialog, model]) {
    assert.doesNotMatch(source, /\bfetch\s*\(/);
    assert.doesNotMatch(source, /\/api\//);
    assert.doesNotMatch(source, /generate(Image|Video|Text)|runImageGeneration|falImage|geminiService|openaiImage/);
  }
  const imports = dialog.match(/from '\.\.\/services\/[^']+'/g) || [];
  assert.deepEqual(imports, ["from '../services/storageService'"]);
  const schema = readFileSync(new URL('../supabase/migrations/20261219120000_projects.sql', import.meta.url), 'utf8');
  assert.match(schema, /ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /owner_read ON public\.projects/);
  assert.match(schema, /owner_insert ON public\.projects/);
  assert.doesNotMatch(schema, /folder_share|share/i);
});
