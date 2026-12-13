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
  return { local, cookie, userId: workspace.user.id, file: workspace.mediaPath('clip.mp4'), url: workspace.mediaUrl('clip.mp4') };
}

test('local video GET and HEAD preserve full and single-range headers and bodies', async t => {
  const { cookie, url, file } = await fixture(t);
  for (const [range, contentRange, bytes] of [
    [null, null, '0123456789'],
    ['bytes=2-4', 'bytes 2-4/10', '234'],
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

test('abandoning a video range closes the file without reading to EOF', { timeout: 5000 }, async t => {
  const { local, cookie, file, url } = await fixture(t);
  fs.truncateSync(file, 1024 * 1024);
  let reader;
  local.server.prependOnceListener('request', (_req, res) => {
    res.once('pipe', source => {
      reader = source;
      // Hold the real file open while the client receives headers, independent of disk speed.
      source.once('open', () => {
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

test('oversized declared and chunked requests receive 413 before the client finishes sending', async t => {
  const { local, cookie } = await fixture(t);
  const limit = 20 * 1024 * 1024 + 64 * 1024;
  for (const declared of [true, false]) {
    const headers = { Cookie: cookie, Origin: local.origin, 'Content-Type': 'application/json' };
    if (declared) headers['Content-Length'] = limit + 1;
    const request = http.request(`${local.origin}/local/query`, {
      method: 'POST', headers, agent: false, signal: AbortSignal.timeout(5000),
    });
    try {
      // Deliberately withhold end(): destroying an unfinished request resets the socket.
      if (declared) request.flushHeaders();
      else {
        const block = Buffer.alloc(64 * 1024, ' ');
        for (let bytes = 0; bytes < limit; bytes += block.length) request.write(block);
        request.write(' ');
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
