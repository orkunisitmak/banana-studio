import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { startLocalServer } from '../desktop/server/http.mjs';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { createMediaUploader } from '../desktop/server/uploads.mjs';

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-stream-'));
  const workspace = new LocalWorkspace(path.join(root, 'data'));
  const bootstrap = randomBytes(32).toString('hex');
  const local = await startLocalServer({ workspace, root, bootstrap });
  t.after(async () => {
    await local.close();
    workspace.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const boot = await fetch(`${local.origin}/local/bootstrap`, {
    redirect: 'manual', headers: { 'X-Banana-Bootstrap': bootstrap },
  });
  assert.equal(boot.status, 303);
  const cookie = boot.headers.get('set-cookie').split(';')[0];
  assert.equal((await workspace.upload('clip.mp4', Buffer.from('0123456789'))).error, null);
  return { local, workspace, cookie, userId: workspace.user.id, file: workspace.mediaPath('clip.mp4'), url: workspace.mediaUrl('clip.mp4') };
}

test('local video GET and HEAD preserve full and single-range headers and bodies', async t => {
  const { cookie, url, file } = await fixture(t);
  for (const [range, contentRange, bytes] of [
    [null, null, '0123456789'],
    ['bytes=2-4', 'bytes 2-4/10', '234'],
    ['Bytes=4-5', 'bytes 4-5/10', '45'],
    ['bytes=6-', 'bytes 6-9/10', '6789'],
    ['bytes=-3', 'bytes 7-9/10', '789'],
    ['bytes=8-99', 'bytes 8-9/10', '89'],
  ]) {
    const headers = { Cookie: cookie };
    if (range) headers.Range = range;
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(url, { method, headers });
      assert.equal(response.status, range ? 206 : 200);
      assert.equal(response.headers.get('accept-ranges'), 'bytes');
      assert.equal(response.headers.get('content-type'), 'video/mp4');
      assert.equal(response.headers.get('content-range'), contentRange);
      assert.equal(response.headers.get('content-length'), String(bytes.length));
      assert.equal(await response.text(), method === 'HEAD' ? '' : bytes);
    }
  }
  for (const range of ['bytes=10-', 'bytes=4-2', 'bytes=-0', 'bytes=0-1,4-5']) {
    const response = await fetch(url, { headers: { Cookie: cookie, Range: range } });
    assert.equal(response.status, 416, range);
    assert.equal(response.headers.get('content-range'), 'bytes */10');
    assert.equal(await response.text(), '');
  }
  fs.truncateSync(file, 0);
  const empty = await fetch(url, { headers: { Cookie: cookie } });
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('content-length'), '0');
  assert.equal(await empty.text(), '');
});

test('an atomic replacement at playback start cannot mix the old range with new bytes', {
  skip: process.platform === 'win32' && 'Windows does not replace open files',
}, async t => {
  const { local, cookie, file, url } = await fixture(t);
  const replacement = `${file}.tmp`;
  fs.writeFileSync(replacement, 'replacement clip');
  local.server.prependOnceListener('request', (_req, res) => {
    res.once('pipe', () => fs.renameSync(replacement, file));
  });
  const response = await fetch(url, { headers: { Cookie: cookie, Range: 'bytes=-3' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 7-9/10');
  assert.equal(await response.text(), '789');
  const latest = await fetch(url, { headers: { Cookie: cookie } });
  assert.equal(await latest.text(), 'replacement clip');
});

test('abandoning a video range closes the file without reading to EOF', { timeout: 5000 }, async t => {
  const { local, cookie, file, url } = await fixture(t);
  fs.truncateSync(file, 1024 * 1024);
  let reader;
  local.server.prependOnceListener('request', (_req, res) => {
    res.once('pipe', source => {
      reader = source;
      // Hold the real file open while the client receives headers, independent of disk speed.
      queueMicrotask(() => {
        source.pause();
        res.flushHeaders();
      });
    });
  });
  const request = http.get(url, { agent: false, headers: { Cookie: cookie, Range: 'bytes=16-' } });
  try {
    const [response] = await once(request, 'response');
    assert.equal(response.statusCode, 206);
    assert.equal(typeof reader.fd, 'number');
    const closed = new Promise(resolve => reader.once('close', resolve));
    response.destroy();
    await closed;
    assert.equal(reader.fd, null);
    assert.equal(reader.readableEnded, false);
  } finally {
    request.destroy();
    reader?.destroy();
  }
});

test('local queries save a valid set of person photos larger than 16 MiB', async t => {
  const { local, cookie, userId } = await fixture(t);
  const photos = [];
  for (let i = 0; i < 16; i++) {
    // Uncompressed RGB keeps each distinct image under 1 MiB without a large fixture on disk.
    const image = await sharp({ create: {
      width: 560, height: 560, channels: 3, background: { r: i, g: 0, b: 0 },
    } }).png({ compressionLevel: 0 }).toBuffer();
    photos.push({ id: `photo-${i}`, mimeType: 'image/png', data: `data:image/png;base64,${image.toString('base64')}` });
  }
  const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', name = 'Synthetic';
  const body = JSON.stringify({
    table: 'saved_people', operation: 'insert', columns: 'id,name', single: true,
    value: { id, name, photos, user_id: userId, created_at: 1, updated_at: 1, is_me: false, is_shared: false, deleted_at: null },
  });
  assert.ok(body.length > 16 * 1024 * 1024 && body.length < 20 * 1024 * 1024);
  const response = await fetch(`${local.origin}/local/query`, {
    method: 'POST', headers: { Cookie: cookie, Origin: local.origin, 'Content-Type': 'application/json' }, body,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { id, name }, error: null });
});

test('local queries accept a saved reference whose base64 exceeds 20 MiB', async t => {
  const { local, cookie, userId } = await fixture(t);
  const image = await sharp({ create: {
    width: 2600, height: 2600, channels: 3, background: 'red',
  } }).png({ compressionLevel: 0 }).toBuffer();
  assert.ok(image.length <= 20 * 1024 * 1024);
  const id = 'large-reference';
  const body = JSON.stringify({
    table: 'reference_images', operation: 'upsert', columns: 'id', single: true,
    value: { id, user_id: userId, mime_type: 'image/png', data: `data:image/png;base64,${image.toString('base64')}` },
  });
  assert.ok(body.length > 20 * 1024 * 1024);
  const response = await fetch(`${local.origin}/local/query`, {
    method: 'POST', headers: { Cookie: cookie, Origin: local.origin, 'Content-Type': 'application/json' }, body,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { id }, error: null });
});

test('oversized declared and chunked requests receive 413 before the client finishes sending', async t => {
  const { local, cookie } = await fixture(t);
  const oversizedBytes = 27 * 1024 * 1024;
  for (const declared of [true, false]) {
    const headers = { Cookie: cookie, Origin: local.origin, 'Content-Type': 'application/json' };
    if (declared) headers['Content-Length'] = oversizedBytes;
    const request = http.request(`${local.origin}/local/query`, {
      method: 'POST', headers, agent: false, signal: AbortSignal.timeout(5000),
    });
    try {
      // Deliberately withhold end(): destroying an unfinished request resets the socket.
      if (declared) request.flushHeaders();
      else {
        const block = Buffer.alloc(64 * 1024, ' ');
        for (let bytes = 0; bytes < oversizedBytes; bytes += block.length) request.write(block);
      }
      const [response] = await once(request, 'response');
      assert.equal(response.statusCode, 413);
      let body = '';
      for await (const chunk of response) body += chunk;
      assert.match(JSON.parse(body).error, /limit/i);
    } finally {
      request.destroy();
    }
  }
});

test('a late upload cannot supply another account or evict its new reference', async t => {
  const { workspace, url } = await fixture(t);
  for (const failed of [false, true]) {
    const started = Promise.withResolvers(), held = Promise.withResolvers();
    let account = 'synthetic-a', uploads = 0;
    const prepare = createMediaUploader(workspace, {
      getKey: () => account,
      falUpload: async () => {
        if (++uploads !== 1) return 'https://example.invalid/current';
        started.resolve();
        return held.promise;
      },
    });
    const upload = () => prepare('fal', { videoUrl: url });
    const stale = assert.rejects(upload(), /No generation was submitted/);
    await started.promise;
    account = 'synthetic-b';
    const current = await upload();
    assert.equal(current.videoUrl, 'https://example.invalid/current');
    if (failed) held.reject(new Error('Synthetic failure'));
    else held.resolve('https://example.invalid/previous');
    await stale;
    assert.deepEqual(await upload(), current);
    assert.equal(uploads, 2);
  }
});

test('inherited object names are not uploadable media extensions', async t => {
  const { workspace } = await fixture(t);
  let calls = 0;
  const prepare = createMediaUploader(workspace, {
    getKey: () => 'synthetic',
    falUpload: async () => { calls++; return 'https://example.invalid/unexpected'; },
  });
  for (const key of ['file.constructor', 'file.__proto__']) {
    await workspace.upload(key, Buffer.from('not media'));
    await assert.rejects(prepare('fal', { imageUrl: workspace.mediaUrl(key) }), /format is not supported/);
  }
  assert.equal(calls, 0);
});
