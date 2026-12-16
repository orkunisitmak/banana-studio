import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + 'package.json');
const { build } = req('esbuild');

async function bundle(entry) {
  const out = await build({
    entryPoints: [entry], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node',
    external: ['react'], jsx: 'automatic',
    plugins: [{ name: 'share-fixture', setup(b) {
      b.onResolve({ filter: /[\\/]_lib[\\/]auth(\.js)?$/ }, () => ({ path: 'auth', external: true }));
    } }],
  });
  const load = new Function('module', 'exports', 'require', 'window', 'fetch', out.outputFiles[0].text);
  return ({ auth, react, window, fetch }) => {
    const mod = { exports: {} };
    load(mod, mod.exports, name => name === 'auth' ? auth : name === 'react' ? react : req(name), window, fetch);
    return mod.exports;
  };
}
const [view, manage, viewer] = await Promise.all([
  bundle('./api/shared-folder.ts'), bundle('./api/folder-share.ts'), bundle('./src/components/SharedFolder.tsx'),
]);

const future = new Date(Date.now() + 86400000).toISOString();
const dbReturning = data => ({
  rpc: async () => ({ data, error: null }),
  storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'https://s.example/' + path })), error: null }) }) },
});
const call = async (body, data, handler = view({ auth: { createServiceRoleClient: () => dbReturning(data) } }).default) => {
  const res = { code: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'POST', body }, res);
  return res;
};
const token = 'A'.repeat(43);

test('control: an expired or revoked link (no share row) says the link is unavailable or expired', async () => {
  const res = await call({ token }, null);
  assert.equal(res.code, 404);
  assert.match(res.body.error, /share link is unavailable or expired/);
});
test('control: the same live link still lists the remaining images', async () => {
  const res = await call({ token }, { name: 'Trip', expiresAt: future, images: [{ id: 'kept', storagePath: 'u/kept.png', thumbnailPath: null }] });
  assert.equal(res.code, 200);
  assert.equal(res.body.images.length, 1);
});
test('opening an image that was removed from a live shared folder does not say the link expired', async () => {
  const res = await call({ token, mediaId: 'removed' }, { name: 'Trip', expiresAt: future, images: [] });
  assert.doesNotMatch(res.body.error, /share link is unavailable or expired/, `status ${res.code}: ${res.body.error}`);
  assert.equal(res.code, 404);
  assert.match(res.body.error, /image is no longer available/);
});
test('an expired link that no longer has the image still says the link expired', async () => {
  const res = await call({ token, mediaId: 'removed' }, { name: 'Trip', expiresAt: new Date(Date.now() - 1000).toISOString(), images: [] });
  assert.match(res.body.error, /share link is unavailable or expired/);
});

test('a failed owner service setup returns a retryable error without internal details', async () => {
  const { default: handler } = manage({ auth: {
    requireUser: async () => ({ id: 'owner' }),
    createServiceRoleClient() { throw new Error('internal setup details'); },
  } });
  const res = await call({ action: 'status', folderId: 'album' }, null, handler);
  assert.equal(res.code, 503);
  assert.doesNotMatch(res.body.error, /internal setup/);
});

// Drive the actual viewer with per-mount hooks and a local response queue. Render after
// each turn so a deliberately late response can settle independently of the current link.
function mount(...responses) {
  const slots = [], requests = [];
  let cursor, effects, nodes;
  const window = {
    location: { hash: '#' + token },
    addEventListener(event, fn) { this[event] = fn; }, removeEventListener(event) { delete this[event]; },
  };
  const same = (a, b) => a && a.length === b.length && a.every((item, i) => item === b[i]);
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, fn };
      return slots[i].fn;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) effects.push(() => {
        slots[i]?.cleanup?.();
        slots[i] = { deps, cleanup: fn() };
      });
    },
  };
  const { SharedFolder } = viewer({ react, window, fetch: async (_, options) => {
    requests.push(JSON.parse(options.body));
    return responses.shift();
  } });
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    nodes.push(node);
    visit(node.props.children);
  }
  function render() {
    cursor = 0; effects = []; nodes = [];
    visit(SharedFolder());
    effects.forEach(run => run());
  }
  async function settle() { await new Promise(resolve => setImmediate(resolve)); render(); }
  render();
  return {
    requests, settle,
    changeLink(next) { window.location.hash = '#' + next; window.hashchange(); render(); },
    async click(label) {
      const button = nodes.find(n => n.type === 'button' && (n.props['aria-label'] || n.props.children) === label);
      assert.ok(button && !button.props.disabled, `Expected available action: ${label}`);
      button.props.onClick();
      await settle();
    },
    images: () => nodes.filter(n => n.type === 'img').map(n => n.props.src),
    title: () => nodes.find(n => n.type === 'h1').props.children,
    error: () => nodes.find(n => n.props.role === 'alert')?.props.children,
  };
}

const page = (ids, nextOffset = null, name = 'Trip') => Response.json({
  name, images: ids.map(id => ({ id, url: `https://s.example/${id}` })), nextOffset,
});
const apiError = async data => {
  const res = await call({ token, mediaId: 'removed' }, data);
  return Response.json(res.body, { status: res.code });
};

test('a removed card leaves its siblings available and paging does not skip the next image', async () => {
  const ui = mount(page(['removed', 'kept'], 2), await apiError({ name: 'Trip', expiresAt: future, images: [] }), page(['next']));
  await ui.settle();
  await ui.click('Open image 1');
  assert.match(ui.error(), /image is no longer available/);
  assert.deepEqual(ui.images(), ['https://s.example/kept']);
  await ui.click('Load more');
  assert.equal(ui.requests.at(-1).offset, 1);
  assert.deepEqual(ui.images(), ['https://s.example/kept', 'https://s.example/next']);
  assert.equal(ui.error(), undefined);
});

for (const action of ['Open image 1', 'Load more', 'Refresh']) {
  test(`revocation during ${action} removes previously visible folder data`, async () => {
    const ui = mount(page(['removed'], 1), await apiError(null));
    await ui.settle();
    await ui.click(action);
    assert.match(ui.error(), /share link is unavailable or expired/);
    assert.deepEqual(ui.images(), []);
    assert.equal(ui.title(), 'Shared folder');
  });
}

test('a temporary refresh failure keeps the current grid, not private proxy details, until retry', async () => {
  const ui = mount(page(['old']), Response.json({ error: 'internal details' }, { status: 503 }), page(['new']));
  await ui.settle();
  await ui.click('Refresh');
  assert.doesNotMatch(ui.error(), /internal details/);
  assert.deepEqual(ui.images(), ['https://s.example/old']);
  await ui.click('Refresh');
  assert.equal(ui.error(), undefined);
  assert.deepEqual(ui.images(), ['https://s.example/new']);
});

test('a late page from the previous link cannot restore its images or title', async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  const ui = mount(late, page(['new'], null, 'New album'));
  // Two queued hashchange events can both observe the final URL.
  ui.changeLink('B'.repeat(43));
  ui.changeLink('B'.repeat(43));
  await ui.settle();
  finish(page(['old']));
  await ui.settle();
  assert.equal(ui.title(), 'New album');
  assert.deepEqual(ui.images(), ['https://s.example/new']);
});

test('an invalid original or non-advancing page never replaces the displayed images', async () => {
  const ui = mount(page(['kept'], 1), page(['other']), page(['duplicate'], 1),
    Response.json({ name: 'Trip', images: [{ id: 'kept', url: 'javascript:void(0)' }], nextOffset: null }));
  await ui.settle();
  for (const action of ['Open image 1', 'Load more', 'Open image 1']) {
    await ui.click(action);
    assert.match(ui.error(), /temporarily unavailable/);
    assert.deepEqual(ui.images(), ['https://s.example/kept']);
  }
});
