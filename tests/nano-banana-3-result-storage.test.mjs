import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../api/_lib/nanoBanana3ResultStorage.ts', import.meta.url))],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const {
  archiveNanoBanana3Result,
  readArchivedNanoBanana3Result,
  NanoBanana3ArchiveRejected,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const svgClean = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#111"/></svg>').toString('base64');
const svgUnsafe = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
const url = 'https://workspace.example.invalid';
process.env.SUPABASE_URL = url;
delete process.env.FAL_ADMIN_KEY;

const owner = '11111111-1111-4111-8111-111111111111';
const task = 'nb3-task-1';
const endpoint = mode => (mode === 'generate' ? 'google/nano-banana-3' : `google/nano-banana-3/${mode}`);

// usage_logs as the server uses it: insert once per ID, then complete that row.
const usageTable = usage => {
  const filters = [];
  let patch;
  const query = {
    async upsert(row) { if (!usage.some(saved => saved.id === row.id)) usage.push({ ...row }); return {}; },
    update(values) { patch = values; return query; },
    eq(key, value) { filters.push(row => row[key] === value); return query; },
    is(key, value) { return query.eq(key, value); },
    then(resolve) { for (const row of usage) if (filters.every(matches => matches(row))) Object.assign(row, patch); return Promise.resolve({}).then(resolve); },
  };
  return query;
};

function fixture(mode, extraMetadata = {}) {
  const row = {
    id: 'nb3-row',
    user_id: owner,
    task_id: task,
    image_model: 'gemini-nano-banana-3',
    created_at: 100,
    status: 'processing',
    prompt: 'Test NB3 prompt',
    metadata: { falEndpoint: endpoint(mode), falRequestId: task, nanoBanana3Options: { mode }, originalPrompt: 'Keep prompt', ...extraMetadata },
  };
  const uploads = new Map();
  const contentTypes = new Map();
  const writes = [];
  const removals = [];
  const usage = [];
  let signatures = 0;

  const db = {
    storage: {
      from: () => ({
        async upload(path, bytes, options) {
          uploads.set(path, Buffer.from(bytes));
          contentTypes.set(path, options.contentType);
          return {};
        },
        async download(path) {
          const buf = uploads.get(path);
          if (!buf) return { data: null, error: { message: 'missing' } };
          return { data: new Blob([buf]) };
        },
        async remove(paths) {
          removals.push(...paths);
          for (const p of paths) uploads.delete(p);
          return {};
        },
        async createSignedUrls(paths) {
          ++signatures;
          return { data: paths.map(path => ({ path, signedUrl: `${url}/storage/v1/object/sign/media/${path}?token=${signatures}` })) };
        },
      }),
    },
    from(table) {
      if (table === 'usage_logs') return usageTable(usage);
      if (table === 'usage_cost_checks') return { upsert: async () => ({}) };
      const filters = {};
      let update;
      return {
        select() { return this; },
        eq(k, v) { filters[k] = v; return this; },
        neq() { return this; },
        async maybeSingle() {
          assert.equal(filters.user_id, owner);
          assert.equal(filters.task_id, task);
          assert.equal(filters['metadata->>falEndpoint'], endpoint(mode));
          if (!update) return { data: row };
          if (row.status === 'completed') return { data: null };
          writes.push(update);
          Object.assign(row, update);
          return { data: { id: row.id } };
        },
        update(values) { update = values; return this; },
      };
    },
  };
  return { db, row, uploads, contentTypes, writes, removals, usage };
}

test('archives generate, layer-decomposition, segment, dense-perception, and svg-layering results cleanly', async () => {
  for (const [mode, payload] of [
    ['generate', { images: [{ url: png }, { url: png }] }],
    ['layer-decomposition', { layers: [{ url: png }, { url: png }, { url: png }], description: '3 layers' }],
    ['segment', { images: [{ url: png }], description: 'Cutout' }],
    ['dense-perception', { image: { url: png }, task: 'metric_depth', description: 'Depth map' }],
    ['svg-layering', { svg: { url: svgClean }, preview_image: { url: png } }],
  ]) {
    const { db, row, uploads, contentTypes, writes, usage } = fixture(mode);
    assert.equal(await readArchivedNanoBanana3Result(db, owner, task, endpoint(mode)), null);
    const signed = await archiveNanoBanana3Result(db, owner, task, endpoint(mode), payload);
    assert.equal(writes.length, 1);
    assert.equal(row.status, 'completed');
    assert.equal(row.metadata.originalPrompt, 'Keep prompt');
    assert.doesNotMatch(JSON.stringify(row), /base64|token=|\/object\/sign\//);
    assert.equal(usage.length, 1);
    assert.equal(usage[0].user_id, owner);
    assert.equal(usage[0].model, 'gemini-nano-banana-3');
    assert.equal(usage[0].image_count, signed.images.length);
    assert.equal(signed.mode, mode);
    if (mode === 'svg-layering') {
      assert.ok(signed.svg?.url.includes('vector.svg'));
      assert.equal([...contentTypes.values()].includes('image/svg+xml'), true);
      assert.equal(uploads.size, 2);
    }
    const resumed = await readArchivedNanoBanana3Result(db, owner, task, endpoint(mode));
    assert.equal(writes.length, 1);
    assert.notEqual(resumed.images[0].url, signed.images[0].url);
  }
});

test('rejects unsafe SVG payloads, untrusted URLs, and non-PNG foreground layers', async () => {
  for (const [mode, payload] of [
    ['svg-layering', { svg: { url: svgUnsafe }, preview_image: { url: png } }],
    ['generate', { images: [{ url: 'https://127.0.0.1/private.png' }] }],
    ['layer-decomposition', { layers: [{ url: png }, { url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==' }] }],
  ]) {
    const { db, row, writes } = fixture(mode);
    await assert.rejects(archiveNanoBanana3Result(db, owner, task, endpoint(mode), payload), NanoBanana3ArchiveRejected);
    assert.equal(writes.length, 0);
    assert.equal(row.status, 'processing');
  }
});

test('reconciles FAL_ADMIN_KEY cost into generation metadata and usage_logs', async t => {
  process.env.FAL_ADMIN_KEY = 'billing-test-only';
  t.after(() => { delete process.env.FAL_ADMIN_KEY; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    billing_events: [{ request_id: task, endpoint_id: endpoint('generate'), cost_total: 0.059 }],
    has_more: false,
    next_cursor: null,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  const { db, row, usage } = fixture('generate');
  await archiveNanoBanana3Result(db, owner, task, endpoint('generate'), { images: [{ url: png }] });
  assert.deepEqual(row.metadata.generationCost, { usd: 0.059, source: 'provider_actual' });
  assert.equal(usage[0].estimated_cost, 0.059);
});

test('a paid protected edit that cannot be merged ends with its reason and one usage row', async () => {
  const { default: sharp } = await import('sharp');
  const flat = (width, height) => sharp({ create: { width, height, channels: 3, background: '#a33' } }).png().toBuffer();
  const path = `${owner}/source.png`, source = await flat(16, 9);
  const protection = { mode: 'region', sourceUrl: `${url}/storage/v1/object/authenticated/media/${path}`,
    sourceSha256: createHash('sha256').update(source).digest('hex'), region: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } };
  for (const [output, reason] of [[await flat(8, 8), /different canvas size/], [Buffer.from('not an image'), /could not be opened/]]) {
    const { db, row, uploads, writes, usage } = fixture('edit', { imageEditProtection: protection });
    uploads.set(path, source);
    const payload = { images: [{ url: 'data:image/png;base64,' + output.toString('base64') }] };
    for (let delivery = 0; delivery < 2; delivery++) {
      await assert.rejects(archiveNanoBanana3Result(db, owner, task, endpoint('edit'), payload),
        error => error instanceof NanoBanana3ArchiveRejected && reason.test(error.message));
    }
    assert.equal(writes.length, 0);
    assert.equal(row.status, 'processing');
    assert.deepEqual(usage.map(entry => [entry.user_id, entry.estimated_cost]), [[owner, null]]);
  }
  // Storage without an answer is not a missing source: that archive can be retried.
  for (const [reply, terminal] of [[new Response('{}', { status: 503 }), false], [new Response('{"statusCode":"404"}', { status: 400 }), true]]) {
    const { db } = fixture('edit', { imageEditProtection: protection });
    const bucket = db.storage.from();
    db.storage.from = () => ({ ...bucket, download: async () => ({ data: null, error: { message: '{}', originalError: reply } }) });
    await assert.rejects(archiveNanoBanana3Result(db, owner, task, endpoint('edit'), { images: [{ url: png }] }),
      error => (error instanceof NanoBanana3ArchiveRejected) === terminal);
  }
});

test('protected region edit composites pixels outside the mask from the verified source image', async () => {
  const { default: sharp } = await import('sharp');
  // Blue 8x8 source image, Red 8x8 model output
  const sourceBytes = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 10, g: 20, b: 220, alpha: 1 } } }).png().toBuffer();
  const outputBytes = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 220, g: 30, b: 20, alpha: 1 } } }).png().toBuffer();
  const sourceSha = createHash('sha256').update(sourceBytes).digest('hex');
  const sourceStoragePath = `${owner}/source.png`;
  const sourceUrl = `${url}/storage/v1/object/authenticated/media/${sourceStoragePath}`;

  const { db, row, uploads } = fixture('edit', {
    imageEditProtection: {
      mode: 'region',
      sourceUrl,
      sourceSha256: sourceSha,
      region: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    },
  });
  uploads.set(sourceStoragePath, sourceBytes);

  const outputDataUri = `data:image/png;base64,${outputBytes.toString('base64')}`;
  await archiveNanoBanana3Result(db, owner, task, endpoint('edit'), { images: [{ url: outputDataUri }] });
  assert.equal(row.metadata.imageEditProtection.preservedOutsideRegion, true);

  const savedKey = [...uploads.keys()].find(key => key.includes('/nano-banana-3/'));
  const decoded = await sharp(uploads.get(savedKey)).raw().toBuffer({ resolveWithObject: true });
  // Outer corner (0,0) must match original blue
  assert.equal(decoded.data[0], 10);
  assert.equal(decoded.data[2], 220);
  // Center (4,4) must match edited red
  const centerIdx = (4 * 8 + 4) * decoded.info.channels;
  assert.equal(decoded.data[centerIdx], 220);
  assert.equal(decoded.data[centerIdx + 2], 20);
});
