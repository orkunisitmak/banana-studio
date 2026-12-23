import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), entryPoints: ['./api/shared-folder.ts'],
  platform: 'node', format: 'esm', bundle: true, write: false,
  plugins: [{ name: 'share-storage', setup(builder) {
    builder.onResolve({ filter: /[\\/]_lib[\\/]auth\.js$/ }, () => ({ path: 'client', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
      contents: 'export const createServiceRoleClient = () => globalThis.__shareStorageFixture();',
    }));
  } }],
});
const { default: handler } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

async function view(fields, client) {
  const res = {
    headers: {}, setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; }, json(data) { this.body = data; },
  };
  globalThis.__shareStorageFixture = client;
  try {
    await handler({ method: 'POST', body: { token: 'F'.repeat(43), ...fields } }, res);
    return res;
  } finally { delete globalThis.__shareStorageFixture; }
}

function gallery(getImages, signing) {
  return () => ({
    async rpc(_, { p_offset }) {
      return { data: { name: 'Album', images: getImages(p_offset), expiresAt: new Date(Date.now() + 30_000).toISOString() } };
    },
    storage: { from: () => ({ async createSignedUrls(paths) {
      signing?.();
      return { data: paths.map(path => ({ path, signedUrl: `https://media.example/${path}` })).reverse() };
    } }) },
  });
}

test('expiry during signing withholds the original and the folder details', async t => {
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const result = await view({ mediaId: 'poster' }, gallery(
    () => [{ id: 'poster', storagePath: 'poster.jpg' }], () => { now += 30_000; },
  ));
  assert.equal(result.code, 404);
  assert.deepEqual(result.body, { error: 'This share link is unavailable or expired.' });
});

test('Load more reaches the final legal page once, with the right thumbnail for every image', async () => {
  const client = gallery(offset => Array.from({ length: 49 }, (_, index) => ({
    id: String(offset + index), storagePath: `${offset + index}.png`, thumbnailPath: `thumb-${offset + index}.jpg`,
  })));
  const page = await view({ offset: 999_984 }, client);
  assert.equal(page.body.nextOffset, 1_000_000);
  const tail = await view({ offset: page.body.nextOffset }, client);
  assert.equal(tail.body.nextOffset, null);
  assert.deepEqual([...page.body.images, ...tail.body.images], Array.from({ length: 64 }, (_, index) => ({
    id: String(999_984 + index), url: `https://media.example/thumb-${999_984 + index}.jpg`,
  })));
});

test('invalid cloud configuration yields a sanitized temporary error', async () => {
  const res = await view({}, () => { throw new Error('internal setup details'); });
  assert.equal(res.code, 503);
  assert.match(res.body.error, /temporarily unavailable/);
  assert.doesNotMatch(JSON.stringify(res.body), /internal setup/);
});

test('an SVG is signed as a download so opening it directly never renders it as a page', async () => {
  const list = await view({}, () => ({
    async rpc() { return { data: { name: 'Album', images: [{ id: 'v', storagePath: 'v.svg' }, { id: 'g', storagePath: 'g.gif' }], expiresAt: new Date(Date.now() + 30_000).toISOString() } }; },
    storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: `https://media.example/${path}?token=t` })) }) }) },
  }));
  assert.deepEqual(list.body.images, [
    { id: 'v', url: 'https://media.example/v.svg?token=t&download=' }, { id: 'g', url: 'https://media.example/g.gif?token=t' },
  ]);
});
