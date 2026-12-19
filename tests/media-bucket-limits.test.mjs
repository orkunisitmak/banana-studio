import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrationFile = 'supabase/migrations/20261219120000_media_bucket_limits.sql';

const limitsBuild = await build({
  entryPoints: [path.join(root, 'src/lib/references/mediaUploadLimits.ts')],
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const limits = await import(`data:text/javascript;base64,${Buffer.from(limitsBuild.outputFiles[0].text).toString('base64')}`);

const serviceStubs = {
  './authService': `export const SUPABASE_URL='https://project.supabase.co';
    export const getCurrentUserId=async()=>globalThis.__limits.viewer;
    export const supabase={
      auth:{getSession:async()=>({data:{session:globalThis.__limits.noSession?null:{user:{id:globalThis.__limits.viewer},access_token:'token'}}})},
      rpc:async(name,args)=>{globalThis.__limits.rpcCalls.push({name,args});return globalThis.__limits.rpcError?{data:null,error:globalThis.__limits.rpcError}:{data:globalThis.__limits.quota,error:null};},
      storage:{from:()=>({
        upload:async(path,blob,options)=>{globalThis.__limits.writes.push({path,size:blob.size,contentType:options.contentType});return globalThis.__limits.uploadError?{error:globalThis.__limits.uploadError}:{error:null};},
        createSignedUrl:async path=>({data:{signedUrl:'https://project.supabase.co/storage/v1/object/sign/media/'+path},error:null}),
      })}
    };`,
  '../lib/config/runtimeConfig': 'export const isLocalWorkspace=()=>false;',
  'tus-js-client': `export class Upload {
    constructor(blob,options){this.blob=blob;this.options=options;}
    async findPreviousUploads(){return [];}
    start(){globalThis.__limits.writes.push({path:this.options.metadata.objectName,size:this.blob.size,contentType:this.options.metadata.contentType});this.options.onSuccess();}
  }`,
  '@supabase/supabase-js': 'export const isAuthSessionMissingError=e=>e?.name==="AuthSessionMissingError";',
};
const serviceBuild = await build({
  entryPoints: [path.join(root, 'src/services/storageService.ts')],
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'stubs',
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(serviceStubs, args.path) ? { path: args.path, namespace: 'stub' } : undefined);
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: serviceStubs[args.path], loader: 'js' }));
    },
  }],
});
const storage = await import(`data:text/javascript;base64,${Buffer.from(serviceBuild.outputFiles[0].text).toString('base64')}`);

function serviceFixture(overrides = {}) {
  globalThis.__limits = {
    viewer: 'artist',
    noSession: false,
    rpcCalls: [],
    writes: [],
    quota: { usedBytes: 0, limitBytes: 1000, source: 'workspace', blocked: false },
    rpcError: null,
    uploadError: null,
    ...overrides,
  };
  return globalThis.__limits;
}

test('media bucket migration sets the 500 MB MIME allowlist, quota policy, and server triggers', () => {
  const sql = fs.readFileSync(path.join(root, migrationFile), 'utf8');
  const latest = fs.readdirSync(path.join(root, 'supabase/migrations')).filter(name => name.endsWith('.sql')).sort().at(-1);
  assert.equal(latest, path.basename(migrationFile));

  const bucket = sql.match(/UPDATE storage\.buckets([\s\S]*?)WHERE id = 'media';/);
  assert.ok(bucket, 'bucket UPDATE missing');
  assert.match(bucket[0], /public = false/);
  assert.equal(Number(bucket[0].match(/file_size_limit = (\d+)/)?.[1]), limits.MAX_MEDIA_UPLOAD_BYTES);
  const mimeBlock = bucket[0].match(/allowed_mime_types = ARRAY\[([\s\S]*?)\]/);
  assert.ok(mimeBlock, 'allowed_mime_types missing');
  const sqlMimes = [...mimeBlock[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual([...sqlMimes].sort(), [...limits.ALLOWED_MEDIA_MIME_TYPES].sort());
  for (const supported of ['image/png', 'video/mp4', 'video/quicktime', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'application/pdf', 'image/svg+xml', 'application/octet-stream']) {
    assert.ok(sqlMimes.includes(supported), supported);
  }
  for (const rejected of ['text/html', 'application/x-msdownload', 'video/x-msvideo', 'application/zip']) {
    assert.ok(!sqlMimes.includes(rejected), rejected);
  }

  assert.equal(Number(sql.match(/INSERT INTO public\.storage_policy\(default_quota_bytes\) VALUES \((\d+)\)/)?.[1]), limits.DEFAULT_STORAGE_QUOTA_BYTES);
  const quotaCaps = [...sql.matchAll(/(?:default_quota_bytes|quota_bytes) <= (\d+)/g)].map(match => Number(match[1]));
  assert.deepEqual(quotaCaps, [limits.MAX_STORAGE_QUOTA_BYTES, limits.MAX_STORAGE_QUOTA_BYTES]);
  assert.match(sql, /ALTER TABLE public\.storage_policy ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /ALTER TABLE public\.user_storage_quotas ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /REVOKE ALL ON public\.storage_policy, public\.user_storage_quotas FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /ALTER TABLE private\.media_storage_usage ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /CREATE TRIGGER enforce_media_object_limits\s+BEFORE INSERT OR UPDATE OR DELETE ON storage\.objects/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION private\.reserve_media_storage[\s\S]*?SECURITY DEFINER SET search_path = ''/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION private\.enforce_media_object_limits[\s\S]*?SECURITY DEFINER SET search_path = ''/);
  assert.match(sql, /CREATE FUNCTION public\.get_storage_quota_status[\s\S]*?SECURITY DEFINER SET search_path = ''/);
  assert.match(sql, /CREATE FUNCTION public\.set_storage_quota[\s\S]*?SECURITY DEFINER SET search_path = ''/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.get_storage_quota_status[\s\S]*?FROM PUBLIC, anon;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.get_storage_quota_status[\s\S]*?TO authenticated, service_role;/);
  assert.match(sql, /INSERT INTO private\.media_storage_usage[\s\S]*?FROM storage\.objects/);
});

test('upload limits validate supported media categories, size boundaries, and quota status', () => {
  assert.equal(limits.normalizeMediaMimeType(' Video/MP4; codecs=avc1 '), 'video/mp4');
  assert.equal(limits.isAllowedMediaMimeType('image/png'), true);
  assert.equal(limits.isAllowedMediaMimeType('video/quicktime'), true);
  assert.equal(limits.isAllowedMediaMimeType('audio/flac'), true);
  assert.equal(limits.isAllowedMediaMimeType('application/pdf'), true);
  assert.equal(limits.isAllowedMediaMimeType('text/html'), false);
  assert.equal(limits.isAllowedMediaMimeType('application/x-msdownload'), false);
  assert.equal(limits.mediaUploadValidationError(limits.MAX_MEDIA_UPLOAD_BYTES, 'video/mp4', 'Video'), null);
  assert.equal(limits.mediaUploadValidationError(limits.MAX_MEDIA_UPLOAD_BYTES + 1, 'video/mp4', 'Video'), 'Video is larger than the 500 MB limit.');
  assert.equal(limits.mediaUploadValidationError(10, 'text/html'), 'This file type is not supported.');

  assert.equal(limits.formatStorageBytes(0), '0 B');
  assert.equal(limits.formatStorageBytes(500 * 1024 * 1024), '500 MB');
  assert.equal(limits.formatStorageBytes(20 * 1024 ** 3), '20 GB');
  assert.deepEqual(['', '20', '1.5', '1.5 GB', '0', '1,024 GB', '1025', '12,5', 'abc', '-1'].map(limits.parseStorageQuotaGiBInput), [
    null, 20 * 1024 ** 3, Math.round(1.5 * 1024 ** 3), Math.round(1.5 * 1024 ** 3), 0, 1024 ** 4, undefined, undefined, undefined, undefined,
  ]);

  const normalized = limits.normalizeStorageQuotaStatus({
    userId: 'u1', usedBytes: '900', limitBytes: '1000', workspaceLimitBytes: '1000', source: 'bogus', blocked: false,
  });
  assert.deepEqual([normalized.usedBytes, normalized.limitBytes, normalized.source, normalized.remainingBytes, normalized.blocked], [900, 1000, 'none', 100, false]);
  assert.equal(limits.normalizeStorageQuotaStatus({ usedBytes: 1000, limitBytes: 1000 }).blocked, true);
  assert.equal(limits.normalizeStorageQuotaStatus({ usedBytes: 1000, limitBytes: null }).blocked, false);
  assert.equal(limits.storageQuotaShare({ usedBytes: 25, limitBytes: 100 }), 0.25);
  assert.equal(limits.storageQuotaShare({ usedBytes: 25, limitBytes: null }), null);

  assert.equal(limits.storageQuotaUploadError({ usedBytes: 900, limitBytes: 1000 }, 100), null);
  assert.match(limits.storageQuotaUploadError({ usedBytes: 900, limitBytes: 1000 }, 101), /Storage quota exceeded \(1001 B would exceed 1000 B; 900 B used\)/);
  assert.equal(limits.storageQuotaUploadError({ usedBytes: 900, limitBytes: null }, 101), null);

  assert.match(limits.storageUploadErrorMessage('Storage quota exceeded: 1 of 2 bytes used'), /Storage quota exceeded/);
  assert.equal(limits.storageUploadErrorMessage('This media file type is not allowed: text/html'), 'This file type is not supported.');
  assert.equal(limits.storageUploadErrorMessage('The media file exceeds the 524288000 byte storage limit.'), 'This file is larger than the 500 MB limit.');
  assert.equal(limits.storageUploadErrorMessage('network down'), null);
});

test('client uploads keep image, video, audio and PDF workflows while rejecting unsafe types and quota overflow', async () => {
  const fixture = serviceFixture();
  const image = await storage.uploadBlobToPublicUrl({ size: 10, type: 'image/png' }, 'image/png', 'ref');
  const audio = await storage.uploadBlobToPublicUrl({ size: 20, type: 'audio/mpeg' }, 'audio/mpeg', 'audio');
  const pdf = await storage.uploadBlobToPublicUrl({ size: 30, type: 'application/pdf' }, 'application/pdf', 'pdf');
  const video = await storage.uploadVideoBlobToPublicUrl({ size: 40, type: 'video/mp4' }, 'video/mp4', 'ref', 'mp4');
  assert.match(image, /sign\/media\/artist\//);
  assert.match(audio, /sign\/media\/artist\//);
  assert.match(pdf, /sign\/media\/artist\//);
  assert.match(video, /sign\/media\/artist\//);
  assert.deepEqual(fixture.writes.map(write => write.contentType), ['image/png', 'audio/mpeg', 'application/pdf', 'video/mp4']);
  assert.deepEqual(fixture.rpcCalls.map(call => call.name), ['get_storage_quota_status', 'get_storage_quota_status', 'get_storage_quota_status', 'get_storage_quota_status']);

  const rejectsWith = async (code, promise, pattern) => {
    await assert.rejects(promise, error => error instanceof storage.MediaUploadError && error.code === code && pattern.test(error.message));
  };
  let writes = fixture.writes.length;
  await rejectsWith('UNSUPPORTED_TYPE', storage.uploadBlobToPublicUrl({ size: 5, type: 'text/html' }, 'text/html', 'bad'), /file type is not supported/);
  await rejectsWith('TOO_LARGE', storage.uploadBlobToPublicUrl({ size: limits.MAX_MEDIA_UPLOAD_BYTES + 1, type: 'video/mp4' }, 'video/mp4', 'big'), /larger than the 500 MB limit/);
  await rejectsWith('TOO_LARGE', storage.uploadVideoBlobToPublicUrl({ size: limits.MAX_MEDIA_UPLOAD_BYTES + 1, type: 'video/mp4' }, 'video/mp4'), /Video is larger than the 500 MB limit/);
  assert.equal(fixture.writes.length, writes);

  serviceFixture({ quota: { usedBytes: 990, limitBytes: 1000, source: 'workspace', blocked: false } });
  await assert.rejects(
    storage.uploadBase64ToPublicUrl(Buffer.alloc(12, 1).toString('base64'), 'image/png', 'ref', 'artist'),
    error => error instanceof storage.MediaUploadError && error.code === 'STORAGE_QUOTA' && /would exceed/.test(error.message),
  );
  assert.equal(globalThis.__limits.writes.length, 0);

  serviceFixture({ quota: { usedBytes: 990, limitBytes: 1000, source: 'workspace', blocked: false } });
  assert.match(await storage.uploadBlobToPublicUrl({ size: 10, type: 'image/png' }, 'image/png', 'ref'), /sign\/media\/artist\//);
  assert.equal(globalThis.__limits.writes.length, 1);

  serviceFixture({ rpcError: { code: 'PGRST202', message: 'Could not find the function public.get_storage_quota_status' } });
  assert.match(await storage.uploadBlobToPublicUrl({ size: 10, type: 'image/png' }, 'image/png', 'ref'), /sign\/media\/artist\//);
  assert.equal(globalThis.__limits.writes.length, 1);

  serviceFixture({ uploadError: { message: 'Storage quota exceeded: 10 of 10 bytes used' } });
  await rejectsWith('STORAGE_QUOTA', storage.uploadBlobToPublicUrl({ size: 1, type: 'image/png' }, 'image/png', 'ref'), /Storage quota exceeded/);
  serviceFixture({ uploadError: { message: 'This media file type is not allowed: text/html' } });
  await rejectsWith('UNSUPPORTED_TYPE', storage.uploadBlobToPublicUrl({ size: 1, type: 'image/png' }, 'image/png', 'ref'), /file type is not supported/);
});

test('desktop workspace enforces the same MIME, size, and cumulative quota rules', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-media-limits-'));
  const store = new LocalWorkspace(path.join(directory, 'data'));
  if (store.db.isOpen === undefined) Object.defineProperty(store.db, 'isOpen', { value: true, writable: true, configurable: true });
  try {
    const client = store.client(false);
    const initial = (await client.rpc('get_storage_quota_status')).data;
    assert.equal(initial.limitBytes, limits.DEFAULT_STORAGE_QUOTA_BYTES);
    assert.equal(initial.usedBytes, 0);
    assert.equal(initial.blocked, false);

    assert.equal((await store.upload('refs/a.png', Buffer.from('12345'), { contentType: 'image/png' })).error, null);
    const limited = (await client.rpc('set_storage_quota', { p_scope: 'workspace', p_mode: 'limit', p_limit_bytes: 5 })).data;
    assert.deepEqual([limited.usedBytes, limited.limitBytes, limited.blocked], [5, 5, true]);

    const over = await store.upload('refs/b.png', Buffer.from('x'), { contentType: 'image/png' });
    assert.equal(over.error.code, '54000');
    assert.match(over.error.message, /Storage quota exceeded/);
    assert.equal(fs.existsSync(store.mediaPath('refs/b.png')), false);

    const disallowed = await store.upload('refs/page.html', Buffer.from('x'), { contentType: 'text/html' });
    assert.equal(disallowed.error.code, '54000');
    assert.match(disallowed.error.message, /not supported/);
    assert.equal(fs.existsSync(store.mediaPath('refs/page.html')), false);

    assert.match((await store.upload('refs/a.png', Buffer.from('123456'), { contentType: 'image/png', upsert: true })).error.message, /Storage quota exceeded/);
    assert.equal((await store.upload('refs/a.png', Buffer.from('123'), { contentType: 'image/png', upsert: true })).error, null);
    await store.storage().remove(['refs/a.png']);
    assert.equal((await store.upload('refs/b.png', Buffer.from('12345'), { contentType: 'image/png' })).error, null);

    const unlimited = (await client.rpc('set_storage_quota', { p_scope: 'workspace', p_mode: 'none', p_limit_bytes: null })).data;
    assert.deepEqual([unlimited.limitBytes, unlimited.blocked], [null, false]);
    assert.equal((await store.upload('refs/c.wav', Buffer.from('1234567890'), { contentType: 'audio/wav' })).error, null);
    assert.ok((await client.rpc('set_storage_quota', { p_scope: 'workspace', p_mode: 'limit', p_limit_bytes: -1 })).error);
    assert.ok((await client.rpc('set_storage_quota', { p_scope: 'account', p_mode: 'exempt' })).error);
  } finally {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
