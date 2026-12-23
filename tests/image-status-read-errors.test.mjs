import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const stubs = {
  authService: 'export const supabase = {}; export const getSession = async () => ({ access_token: "test", user: { id: "owner" }, expires_at: 9999999999 });',
  storageService: 'export const getImageById = (...args) => globalThis.__readImage(...args); export const uploadBase64ToPublicUrl = 0, refreshMediaAccessUrl = 0;',
  providerRouting: 'export const selectProvider = 0;',
};
const bundle = await build({ entryPoints: ['src/services/openaiImageService.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'offline', setup(b) {
    b.onResolve({ filter: /\/(authService|storageService|providerRouting)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: stubs[args.path] }));
  } }] });
const { resumeOpenAIImage } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const resume = async (t, error) => {
  let reads = 0;
  t.mock.method(globalThis, 'setTimeout', fn => { queueMicrotask(fn); });
  globalThis.__readImage = async id => {
    if (++reads === 2) throw error;
    return { id, status: reads > 2 ? 'completed' : 'processing', url: reads > 2 ? 'https://x/out.png' : '' };
  };
  return resumeOpenAIImage({ id: 'job', createdAt: Date.now(), imageQueue: { version: 1 } }, undefined, undefined, 'owner');
};

test('a database error while checking a paid image does not end its card', async t => {
  // supabase-js puts no HTTP status on these errors.
  for (const error of [{ message: 'upstream connect error' }, { message: '<html>520</html>' }, { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.', details: null, hint: null }]) {
    assert.equal((await resume(t, error)).status, 'completed', error.message);
  }
});

test('a lost session still ends the check', async t => {
  for (const error of [new Error('Session changed. Sign in again to continue.'), Object.assign(new Error('No access'), { status: 403 })]) {
    await assert.rejects(resume(t, error), error);
  }
});
