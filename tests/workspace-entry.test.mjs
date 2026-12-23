import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// The real entry script; only React's renderer and the App chunk are replaced.
const f = globalThis.__entry = {};
const stubs = {
  'react-dom/client': 'export default { createRoot: () => ({ render: view => globalThis.__entry.show(view) }) };',
  './App': 'if (globalThis.__entry.chunkMissing) throw new TypeError("Failed to fetch dynamically imported module"); export default function App() {}',
};
const { outputFiles } = await build({ entryPoints: ['src/index.tsx'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.css': 'empty' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/package.json');" }, plugins: [{ name: 'entry', setup(b) {
    b.onResolve({ filter: /^(react-dom\/client|\.\/App)$/ }, args => ({ path: args.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: stubs[args.path] }));
  } }] });

const route = await build({ entryPoints: ['api/workspace-config.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node' });
const { default: workspaceConfig } = await import(`data:text/javascript;base64,${Buffer.from(route.outputFiles[0].text).toString('base64')}`);

const text = node => Array.isArray(node) ? node.map(text).join(' ') : typeof node === 'string' ? node
  : typeof node?.type === 'function' ? node.type.name === 'App' ? 'the App' : text(node.type(node.props)) : text(node?.props?.children ?? '');
let load = 0;
async function open(t, respond, chunkMissing = false) {
  const previous = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, previous));
  Object.assign(globalThis, { document: { getElementById: () => ({}) }, window: {}, fetch: async () => respond() });
  const shown = Promise.withResolvers();
  Object.assign(f, { chunkMissing, show: view => { const page = text(view); if (!page.includes('Opening')) shown.resolve(page); } });
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}#${load++}`);
  return shown.promise;
}
const config = { mode: 'cloud', supabaseUrl: 'https://example.invalid', supabasePublishableKey: ['sb', 'publishable', 'example'].join('_') };

test('only a missing or rejected configuration opens the setup page; every other failure offers a reload', async t => {
  const setup = /needs its own workspace configuration/, failed = /could not be opened.*Reload/s;
  assert.match(await open(t, () => Response.json({ code: 'not_configured', error: 'Configure it.' }, { status: 503 })), setup);
  assert.match(await open(t, () => Response.json({ ...config, supabasePublishableKey: 'not a key' })), setup);
  assert.match(await open(t, () => Response.json({ error: 'Unavailable' }, { status: 503 })), failed);
  assert.match(await open(t, () => new Response('<h1>Bad gateway</h1>', { status: 502 })), failed);
  assert.match(await open(t, () => { throw new TypeError('Failed to fetch'); }), failed);
  assert.match(await open(t, () => Response.json(config), true), failed);
  assert.equal(await open(t, () => Response.json(config)), 'the App');
});

test('the server names a missing configuration without revealing any value', t => {
  const names = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'];
  const previous = names.map(name => [name, process.env[name]]);
  t.after(() => { for (const [name, value] of previous) if (value === undefined) delete process.env[name]; else process.env[name] = value; });
  for (const name of names) delete process.env[name];
  process.env.SUPABASE_PUBLISHABLE_KEY = 'private-canary';
  const sent = {};
  const res = { setHeader() {}, status(code) { sent.status = code; return res; }, json(body) { sent.body = body; return res; } };
  workspaceConfig({ method: 'GET' }, res);
  assert.equal(sent.status, 503);
  assert.equal(sent.body.code, 'not_configured');
  assert.doesNotMatch(JSON.stringify(sent.body), /canary/);
});
