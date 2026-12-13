import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const compiled = await build({
  stdin: {
    contents: `export * from './src/lib/gallery/batchDownload.ts';
      export { loadManifestMedia } from './src/lib/gallery/batchManifest.ts';`,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
});
const { collectBatchDownload, describeBatchDownloadFailure, loadManifestMedia } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const media = [
  { id: 'a', url: 'https://cdn/a', mediaType: 'image' },
  { id: 'b', url: 'https://cdn/expired', mediaType: 'image' },
  { id: 'v', url: 'https://cdn/v', mediaType: 'video' },
];
const fetcher = async url => url.endsWith('expired')
  ? new Response('{"error":"InvalidJWT"}', { status: 400 })
  : new Response(new Blob(['x'], { type: url.endsWith('/v') ? 'video/mp4' : 'image/jpeg' }));

test('one failed item no longer cancels the rest of the ZIP', async () => {
  const { files, failed } = await collectBatchDownload(['a', 'b', 'v'], media, fetcher);
  assert.deepEqual(files.map(file => file.name), ['banana-a.jpg', 'banana-v.mp4']);
  assert.equal(failed, 1);
  // The error body is never packed as a media file.
  assert.ok(files.every(file => file.blob.size === 1));
});

test('four workers bound renewal through body reads, refill after failure and keep selection order', { timeout: 1000 }, async () => {
  const ids = ['first', 'broken', 'third', 'fourth', 'fifth', 'last'];
  const rows = ids.map(id => ({ id, url: id, mediaType: 'image' })).reverse();
  const renewed = [], bodies = new Map();
  const download = collectBatchDownload(ids, rows, async url => new Response(new ReadableStream({
    start(controller) {
      bodies.set(url, controller);
      controller.enqueue(Uint8Array.of(1));
    },
  }), { headers: { 'content-type': 'image/png' } }), async url => {
    renewed.push(url);
    return url;
  });

  // Allow all ready workers to run; no stream finishes until explicitly released.
  const turn = () => new Promise(resolve => setImmediate(resolve));
  await turn();
  assert.deepEqual(renewed, ids.slice(0, 4));
  assert.deepEqual([...bodies.keys()], ids.slice(0, 4));
  bodies.get('broken').error(new Error('body interrupted'));
  await turn();
  assert.deepEqual(renewed, ids.slice(0, 5));
  assert.deepEqual([...bodies.keys()], ids.slice(0, 5));
  bodies.get('fifth').close();
  await turn();
  assert.deepEqual([...bodies.keys()], ids);
  for (const id of ['last', 'fourth', 'third', 'first']) bodies.get(id).close();

  const { files, failed } = await download;
  assert.equal(failed, 1);
  assert.deepEqual(files.map(file => file.name), [
    'banana-first.png', 'banana-third.png', 'banana-fourth.png', 'banana-fifth.png', 'banana-last.png',
  ]);
});

test('empty responses discard only the affected items, including incomplete layer and vector groups', async () => {
  const rows = [
    { id: 'empty', url: 'empty.png' },
    { id: 'layers', url: 'a.png', seedreamResult: { images: [{ url: 'a.png' }, { url: 'empty.png' }] } },
    { id: 'vector', url: 'b.png', nanoBanana3Result: { images: [{ url: 'b.png' }], svg: { url: 'empty.svg' } } },
    { id: 'no-content', url: 'missing' },
    { id: 'ok', url: 'ok.png' },
  ];
  const { files, failed } = await collectBatchDownload(rows.map(item => item.id), rows, async url => {
    if (url === 'missing') return new Response(null, { status: 204 });
    return new Response(url.startsWith('empty') ? null : 'image', {
      headers: { 'content-type': url.endsWith('.svg') ? 'image/svg+xml' : 'image/png' },
    });
  });
  assert.equal(failed, 4);
  assert.deepEqual(files.map(file => file.name), ['banana-ok.png']);
});

test('a detail read without a signed URL can reuse the displayed file but not a replaced one', async () => {
  const ids = ['same', 'changed'];
  const index = ids.map(id => ({ id, url: id, storagePath: `${id}.png`, status: 'completed' }));
  const details = await loadManifestMedia(ids, index, async id => ({
    id, url: '', storagePath: 'same.png', status: 'completed', prompt: 'full details',
  }));
  const { files, failed } = await collectBatchDownload(ids, details.map(entry => entry.media), fetcher);
  assert.deepEqual(files.map(file => file.name), ['banana-same.jpg']);
  assert.equal(failed, 1);
  assert.deepEqual([details[0].source, details[0].media.prompt], ['record', 'full details']);
});

test('archive outputs need their own links, not a separate gallery preview link', async () => {
  const image = { url: 'image.png' };
  const rows = [
    { id: 'vector', url: '', nanoBanana3Result: { mode: 'svg-layering', images: [], svg: { url: 'v.svg' } } },
    { id: 'layers', url: '', seedreamResult: { images: [image], layers: [{ image }] } },
    { id: 'broken-vector', url: 'preview', nanoBanana3Result: { mode: 'svg-layering', images: [image], svg: { url: '' } } },
    { id: 'missing-layer', url: 'preview', seedreamResult: { images: [image], layers: [{ image }, { image }] } },
    { id: 'blank', url: 'preview', seedreamResult: { images: [{ url: '' }] } },
  ];
  const requested = [];
  const { files, failed } = await collectBatchDownload(rows.map(row => row.id), rows, async url => {
    requested.push(url);
    return new Response('file', { headers: { 'content-type': url === 'v.svg' ? 'image/svg+xml' : 'image/png' } });
  });
  assert.equal(failed, 3);
  assert.deepEqual(requested.sort(), ['image.png', 'v.svg']);
  assert.deepEqual(files.map(file => file.name), [
    'banana-vector/vector.svg', 'banana-vector/manifest.json', 'banana-layers/0.png', 'banana-layers/manifest.json',
  ]);
});

test('HTTP errors release unread bodies and an expired queued video gets one new link', async () => {
  const ids = ['a', 'b', 'c', 'd', 'expired', 'missing'];
  const rows = ids.map(id => ({ id, url: id, mediaType: 'video' }));
  const cancelled = [], renewed = [];
  const { files, failed } = await collectBatchDownload(ids, rows, async url => {
    if (url === 'expired' || url === 'missing') {
      return new Response(new ReadableStream({ cancel() { cancelled.push(url); } }), { status: url === 'expired' ? 400 : 404 });
    }
    return new Response(url, { headers: { 'content-type': 'video/mp4' } });
  }, async url => { renewed.push(url); return 'fresh'; });
  assert.deepEqual(cancelled.sort(), ['expired', 'missing']);
  assert.deepEqual(renewed, ['expired']);
  assert.equal(failed, 1);
  assert.equal(files.at(-1).name, 'banana-expired.mp4');
  assert.equal(await files.at(-1).blob.text(), 'fresh');
});

test('items missing from the loaded list count as failed', async () => {
  const { files, failed } = await collectBatchDownload(['a', 'gone'], media, fetcher);
  assert.deepEqual([files.length, failed], [1, 1]);
  assert.deepEqual(await collectBatchDownload(['a'], media, async () => { throw new TypeError('Failed to fetch'); }).then(r => [r.files.length, r.failed]), [0, 1]);
});

test('a 200 JSON error page is excluded from the ZIP without dropping valid media', async () => {
  const { files, failed } = await collectBatchDownload(['a', 'b'], media, async url => url.endsWith('/expired')
    ? new Response('{"error":"expired"}', { headers: { 'content-type': 'application/problem+json' } })
    : new Response(new Blob(['image'], { type: 'image/png' })));
  assert.deepEqual(files.map(file => file.name), ['banana-a.png']);
  assert.equal(failed, 1);
});

test('legacy JSON/XML error types fail while a mislabeled PNG stays in the ZIP', async () => {
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0);
  const { files, failed } = await collectBatchDownload(['a', 'b', 'v'], media, async url => url.endsWith('/a')
    ? new Response(png, { headers: { 'content-type': 'text/plain' } })
    : new Response('error', { headers: { 'content-type': url.endsWith('/v') ? 'application/x-xml' : 'application/x-json' } }));
  assert.deepEqual(files.map(file => [file.name, file.blob.type]), [['banana-a.png', 'image/png']]);
  assert.equal(failed, 2);
});

test('the notice says how many items are missing', () => {
  assert.equal(describeBatchDownloadFailure(1, 3), '1 of 3 items could not be downloaded. The ZIP contains the other 2. Your selection is kept so you can try again.');
  assert.equal(describeBatchDownloadFailure(3, 3), 'None of the 3 selected items could be downloaded. Try again.');
  assert.equal(describeBatchDownloadFailure(1, 1), 'The selected item could not be downloaded. Try again.');
});

test('expired image URLs are renewed before the ZIP fetch, as single downloads do', async () => {
  const signed = [
    { id: 'a', url: 'https://s/a.png?token=expired', mediaType: 'image' },
    { id: 'v', url: 'https://s/v.mp4?token=current', mediaType: 'video' },
  ];
  const fetched = [], refreshed = [];
  const fetchSigned = async url => { fetched.push(url); return url.includes('token=expired')
    ? new Response('expired', { status: 400 })
    : new Response(new Blob(['x'], { type: url.includes('.mp4') ? 'video/mp4' : 'image/png' })); };
  const { files, failed } = await collectBatchDownload(['a', 'v'], signed, fetchSigned,
    async url => { refreshed.push(url); return url.replace('token=expired', 'token=renewed'); });
  assert.deepEqual(files.map(file => file.name), ['banana-a.png', 'banana-v.mp4']);
  assert.equal(failed, 0);
  assert.deepEqual(refreshed, ['https://s/a.png?token=expired']);
  assert.deepEqual(fetched.sort(), ['https://s/a.png?token=renewed', 'https://s/v.mp4?token=current']);

  // If renewal fails, the loaded URL is still tried.
  fetched.length = 0;
  const fallback = await collectBatchDownload(['a'], signed, fetchSigned, async () => { throw new Error('offline'); });
  assert.deepEqual([fetched, fallback.failed], [['https://s/a.png?token=expired'], 1]);
});

test('a renewal that never answers falls back to the loaded URL instead of blocking the ZIP', async () => {
  const signed = [
    { id: 'a', url: 'https://s/a.png?token=current', mediaType: 'image' },
    { id: 'b', url: 'https://s/b.png?token=current', mediaType: 'image' },
  ];
  const fetched = [];
  const fetchSigned = async url => { fetched.push(url); return new Response(new Blob(['x'], { type: 'image/png' })); };
  const hangingFor = [];
  const renew = url => url.includes('/a.png')
    ? new Promise(() => { hangingFor.push(url); })
    : Promise.resolve(url.replace('token=current', 'token=renewed'));
  const started = Date.now();
  const { files, failed } = await collectBatchDownload(['a', 'b'], signed, fetchSigned, renew, 20);
  assert.ok(Date.now() - started < 2_000);
  assert.deepEqual(hangingFor, ['https://s/a.png?token=current']);
  assert.deepEqual(files.map(file => file.name), ['banana-a.png', 'banana-b.png']);
  assert.equal(failed, 0);
  assert.deepEqual(fetched.sort(), ['https://s/a.png?token=current', 'https://s/b.png?token=renewed']);
});

test('the gallery batch download passes the signed URL renewer', () => {
  const gallery = readFileSync(new URL('../src/components/Gallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /collectBatchDownload\(ids, manifestMedia\.map\(entry => entry\.media\), undefined, url => refreshMediaAccessUrl\(url, false\)\)/);
});

test('a media request that never sends headers does not block the other ZIP files', { timeout: 1000 }, async () => {
  let stalledSignal;
  const fetchMedia = (url, options) => {
    if (url.endsWith('/expired')) {
      stalledSignal = options?.signal;
      return new Promise(() => {});
    }
    return fetcher(url);
  };
  const { files, failed } = await collectBatchDownload(['a', 'b', 'v'], media, fetchMedia, undefined, undefined, 20);
  assert.deepEqual(files.map(file => file.name), ['banana-a.jpg', 'banana-v.mp4']);
  assert.equal(failed, 1);
  assert.equal(stalledSignal?.aborted, true);
});


test('Seedream exports every output and layer metadata without sharing signed access URLs', async () => {
  const images = ['mock-a', 'mock-b'].map(url => ({ url }));
  const result = await collectBatchDownload(['layers'], [{id:'layers', url:'mock-a', seedreamResult:{images, layers:images.map((image,z_index)=>({image,z_index}))}}],
    async () => new Response(new Blob(['synthetic'], {type:'image/png'})));
  assert.equal(result.failed, 0);
  assert.deepEqual(result.files.map(file=>file.name), ['banana-layers/0.png','banana-layers/1.png','banana-layers/manifest.json']);
  const manifest = JSON.parse(await result.files[2].blob.text());
  assert.deepEqual(manifest.layers.map(layer=>layer.image.url), ['0.png','1.png']);
});
