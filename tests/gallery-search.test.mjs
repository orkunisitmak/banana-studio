import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const compiled = await build({
  entryPoints: ['./src/components/gallerySearch.ts'],
  absWorkingDir: root,
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  logLevel: 'silent',
});
const {
  buildGallerySearchIndex,
  EMPTY_SEARCH_FILTERS,
  getSearchFacets,
  searchGallery,
} = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

const video = (id, overrides = {}) => ({
  id,
  url: `https://example.com/${id}.mp4`,
  prompt: 'A quiet harbour at dawn',
  aspectRatio: '16:9',
  resolution: '1K',
  mediaType: 'video',
  createdAt: 1000,
  referenceImages: [],
  referenceVideos: [],
  referenceAudios: [],
  status: 'completed',
  videoModel: 'happy-wan',
  ...overrides,
});

test('nested folders loaded child first support Turkish cross-field matches without leaking into Unfiled', () => {
  const folders = Array.from({ length: 300 }, (_, n) => ({
    id: `p${n}`, parentId: n ? `p${n - 1}` : 'absent', name: n ? `Level ${n}` : 'Çığ', createdAt: n,
  }));
  const index = buildGallerySearchIndex([
    ...folders.slice().reverse(),
    { id: 'one', name: 'First', parentId: 'two', createdAt: 0 },
    { id: 'two', name: 'Second', parentId: 'one', createdAt: 0 },
  ], [
    video('deep', { folderId: 'p299', providerExpandedPrompt: 'ŞAFAK' }),
    video('circle', { folderId: 'two' }),
    video('partial', { folderId: 'unloaded' }),
    video('root'),
  ]);
  const nested = searchGallery(index, 'cig 299 safak', { ...EMPTY_SEARCH_FILTERS, folder: 'p150' });
  assert.deepEqual(nested.map(row => row.path), [folders.map(folder => folder.name).join(' / ')]);
  assert.deepEqual(searchGallery(index, 'first', { ...EMPTY_SEARCH_FILTERS, type: 'video', folder: 'one' }).map(row => row.path), ['First / Second']);
  assert.deepEqual(searchGallery(index, '', { ...EMPTY_SEARCH_FILTERS, folder: '__root__' }).map(row => row.id), ['root']);
});

test('person keys fold Turkish aliases, ignore empty labels, and prefer attached names over saved names', () => {
  const ref = personName => ({ personName, personId: 2 });
  const index = buildGallerySearchIndex([], [
    video('attached', { referenceImages: [ref(' İpek '), ref('IPEK')], isFavorite: true }),
    video('stored'), video('empty'), video('toString'),
  ], { attached: ['Other'], stored: ['İpek', 'ipek'], empty: ['\t', '\u0301'] });
  assert.deepEqual(getSearchFacets(index).people, [{ value: 'ipek', label: 'İpek' }]);
  assert.deepEqual(index[0].people, ['İpek']);
  assert.deepEqual(searchGallery(index, 'ipek', { ...EMPTY_SEARCH_FILTERS, person: '  İPEK ', favorites: true }).map(row => row.id), ['attached']);
  assert.deepEqual(searchGallery(index, '', { ...EMPTY_SEARCH_FILTERS, person: '__unnamed__' }).map(row => row.id), ['empty', 'toString']);
  assert.deepEqual(searchGallery(index, 'other', EMPTY_SEARCH_FILTERS), []);
});

test('overlapping pages preserve the first selectable result and score, kind, time and key tie-breakers', () => {
  const index = buildGallerySearchIndex([
    { id: 'bay', name: 'Kıyı', createdAt: 1 },
    { id: 'bay', name: 'Obsolete', createdAt: 20 },
  ], [
    video('bay', { folderId: 'bay', createdAt: 9 }),
    video('inside', { prompt: 'Bir kıyı', createdAt: 8 }),
    video('start', { prompt: 'Kıyı şeridi', createdAt: 7 }),
    video('b', { prompt: 'Kıyı', createdAt: 2 }),
    video('a', { prompt: 'Kıyı', originalPrompt: '  ', createdAt: 2 }),
    video('a', { prompt: 'Obsolete', createdAt: 10 }),
  ]);
  assert.deepEqual(getSearchFacets(index).folders, [{ value: 'bay', label: 'Kıyı' }]);
  assert.deepEqual(searchGallery(index, ' KIYI ', EMPTY_SEARCH_FILTERS).map(row => row.key), ['folder:bay', 'video:a', 'video:b', 'video:start', 'video:inside', 'video:bay']);
  assert.deepEqual(searchGallery(index, '\n', EMPTY_SEARCH_FILTERS).map(row => row.id), ['bay', 'bay', 'inside', 'start', 'a', 'b']);
  assert.deepEqual(searchGallery(index, 'obsolete', EMPTY_SEARCH_FILTERS), []);
});

test('changing filters cannot reveal a stale generation when overlapping pages disagree on its type', () => {
  const current = video('shared', { prompt: 'İskele' });
  const stale = video('shared', { mediaType: 'image', prompt: 'Obsolete', isFavorite: true });
  const index = buildGallerySearchIndex([], [current, stale]);
  assert.deepEqual(searchGallery(index, '', { ...EMPTY_SEARCH_FILTERS, type: 'image' }), []);
  assert.deepEqual(searchGallery(index, 'obsolete', { ...EMPTY_SEARCH_FILTERS, favorites: true }), []);
  assert.deepEqual(searchGallery(index, 'iskele', EMPTY_SEARCH_FILTERS).map(row => row.media), [current]);
  const refreshed = buildGallerySearchIndex([], [stale]);
  assert.deepEqual(searchGallery(refreshed, '', { ...EMPTY_SEARCH_FILTERS, type: 'image' }).map(row => row.media), [stale]);
});

test('non-text generation metadata does not prevent searching valid prompts', () => {
  const image = (id, prompt, imageGenerationPrompt) => ({ id, mediaType: 'image', prompt, imageGenerationPrompt, createdAt: 1 });
  const index = buildGallerySearchIndex([], [
    image('legacy', 'Çiçek', { text: 'unusable' }),
    image('valid', 'Forest', 'Ağaç'),
  ]);
  assert.deepEqual(searchGallery(index, 'cicek', EMPTY_SEARCH_FILTERS).map(row => row.id), ['legacy']);
  assert.deepEqual(searchGallery(index, 'agac', EMPTY_SEARCH_FILTERS).map(row => row.id), ['valid']);
});

test('an exact date boundary is inclusive and empty video models do not advertise the default', () => {
  const day = 86_400_000;
  const index = buildGallerySearchIndex([], [
    video('boundary', { createdAt: day, videoModel: undefined }),
    video('expired', { createdAt: day - 1 }),
    video('epoch', { createdAt: '0' }),
    video('unknown', { createdAt: NaN }),
  ]);
  assert.equal(index[0].modelLabel, '');
  const result = searchGallery(index, '', { ...EMPTY_SEARCH_FILTERS, days: 1 }, day * 2);
  assert.deepEqual(result.map(row => row.id), ['boundary']);
});

test('Gallery search labels Happy Wan Prime rows, matches prime queries, and keeps a single Happy Wan model facet', () => {
  const primeOptions = video('prime-opt', {
    createdAt: 3000,
    happyWanOptions: { enableSafetyChecker: true, tier: 'prime' },
    falEndpoint: 'alibaba/happy-wan/prime/text-to-video',
  });
  const primeEndpointOnly = video('prime-ep', {
    createdAt: 2000,
    falEndpoint: 'alibaba/happy-wan/prime/edit-video',
  });
  const primeMalformedTier = video('prime-malformed', {
    createdAt: 1500,
    happyWanOptions: { enableSafetyChecker: true, tier: 'Prime' },
    falEndpoint: 'alibaba/happy-wan/prime/extend-video',
  });
  const standard = video('std', {
    createdAt: 1000,
    happyWanOptions: { enableSafetyChecker: true, tier: 'standard' },
    falEndpoint: 'alibaba/happy-wan/text-to-video',
  });

  // Prime first, then Standard
  const primeFirst = buildGallerySearchIndex([], [primeOptions, primeEndpointOnly, primeMalformedTier, standard]);
  const byId = new Map(primeFirst.map(entry => [entry.id, entry]));
  assert.equal(byId.get('prime-opt').model, 'happy-wan');
  assert.equal(byId.get('prime-opt').modelLabel, 'Happy Wan Prime');
  assert.equal(byId.get('prime-ep').model, 'happy-wan');
  assert.equal(byId.get('prime-ep').modelLabel, 'Happy Wan Prime');
  assert.equal(byId.get('prime-malformed').model, 'happy-wan');
  assert.equal(byId.get('prime-malformed').modelLabel, 'Happy Wan Prime');
  assert.equal(byId.get('std').model, 'happy-wan');
  assert.equal(byId.get('std').modelLabel, 'Happy Wan');

  const primeMatches = searchGallery(primeFirst, 'prime', EMPTY_SEARCH_FILTERS).map(e => e.id);
  assert.deepEqual(primeMatches, ['prime-opt', 'prime-ep', 'prime-malformed']);

  const fullPrimeMatches = searchGallery(primeFirst, 'happy wan prime', EMPTY_SEARCH_FILTERS).map(e => e.id);
  assert.deepEqual(fullPrimeMatches, ['prime-opt', 'prime-ep', 'prime-malformed']);

  const happyWanFiltered = searchGallery(primeFirst, '', { ...EMPTY_SEARCH_FILTERS, model: 'happy-wan' }).map(e => e.id);
  assert.deepEqual(happyWanFiltered, ['prime-opt', 'prime-ep', 'prime-malformed', 'std']);

  // Facet label stays base 'Happy Wan' whether Prime or Standard is indexed first, or only Prime exists
  assert.deepEqual(getSearchFacets(primeFirst).models, [{ value: 'happy-wan', label: 'Happy Wan' }]);
  const standardFirst = buildGallerySearchIndex([], [standard, primeOptions]);
  assert.deepEqual(getSearchFacets(standardFirst).models, [{ value: 'happy-wan', label: 'Happy Wan' }]);
  const primeOnly = buildGallerySearchIndex([], [primeOptions]);
  assert.deepEqual(getSearchFacets(primeOnly).models, [{ value: 'happy-wan', label: 'Happy Wan' }]);
});

// Exercise the dialog's own picker and key handlers without a browser or a live account.
const dialogBundle = await build({
  entryPoints: ['./src/components/GallerySearchDialog.tsx'], absWorkingDir: root,
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['react', 'react-dom', 'lucide-react'],
  plugins: [{ name: 'people', setup(b) {
    b.onResolve({ filter: /\/gallerySearchService$/ }, () => ({ path: 'people', external: true }));
  } }],
});
const require = createRequire(import.meta.url);
function mountDialog(t, images, folders = [], getGallerySearchPeople = async () => ({})) {
  const slots = [], listeners = new Map(), selected = [];
  const props = { images, folders, onClose() {}, onSelect: entry => selected.push(entry.id) };
  const document = {
    body: { children: [], style: {} },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
  };
  let cursor, nodes, effects;
  const hooks = {
    ...require('react'),
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = value;
      return [slots[i], update => { slots[i] = typeof update === 'function' ? update(slots[i]) : update; }];
    },
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useEffect(fn, deps) {
      const i = cursor++, previous = slots[i];
      if (previous && deps.every((value, j) => Object.is(value, previous.deps[j]))) return;
      effects.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
    },
  };
  const imports = { react: hooks, 'react-dom': { createPortal: node => node }, people: { getGallerySearchPeople } };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', 'document', 'window', dialogBundle.outputFiles[0].text)(
    mod, mod.exports, name => imports[name] ?? require(name), document, { innerHeight: 800 });
  t.after(() => { for (const slot of slots) slot?.cleanup?.(); });
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node?.props) { nodes.push(node); visit(node.props.children); }
  }
  function render(changes) {
    cursor = 0; nodes = []; effects = [];
    visit(mod.exports.GallerySearchDialog(Object.assign(props, changes)));
    effects.forEach(run => run());
  }
  render();
  return {
    render, selected,
    key(key) { listeners.get('keydown')({ key, target: null, preventDefault() {}, stopPropagation() {} }); render(); },
    type(value) { nodes.find(n => n.type === 'input').props.onChange({ target: { value } }); render(); },
    filter(name, value) {
      nodes.find(n => n.props['aria-label']?.startsWith(`Filter by ${name}:`)).props.onClick();
      render();
      nodes.find(n => n.props.role === 'option' && n.props.children[0].props.children === value).props.onClick();
      render();
    },
    busy() { return nodes.find(n => n.props.role === 'listbox').props['aria-busy']; },
    visibleRows() { return nodes.filter(n => n.props.role === 'option').length; },
    more() { nodes.find(n => n.type === 'button' && n.props.children[0] === 'Show more (').props.onClick(); render(); },
  };
}

test('Unfiled media and Folders replace each other instead of leaving an impossible filter', t => {
  const dialog = mountDialog(t, [video('root'), video('nested', { folderId: 'bay' })], [{ id: 'bay', name: 'Bay', createdAt: 1 }]);
  dialog.filter('type', 'Folders');
  dialog.filter('folder', 'Unfiled media');
  dialog.key('Enter');
  dialog.filter('type', 'Folders');
  dialog.filter('status', 'Any status');
  dialog.key('Enter');
  assert.deepEqual(dialog.selected, ['root', 'bay']);
});

test('a late person match cannot steal the keyboard selection or prematurely finish the search', async t => {
  let finish;
  const labels = new Promise(resolve => { finish = resolve; });
  const referenceImages = [{ personId: 1, personName: 'İpek' }];
  const dialog = mountDialog(t, [
    video('new', { createdAt: 3 }), video('first', { createdAt: 2, referenceImages }), video('chosen', { createdAt: 1, referenceImages }),
  ], [], () => labels);
  dialog.type('beril');
  assert.equal(dialog.busy(), true);
  dialog.type('ipek');
  dialog.key('ArrowDown');
  finish({ new: ['İpek', 'Beril'] });
  await new Promise(resolve => setImmediate(resolve));
  dialog.render();
  dialog.key('Enter');
  dialog.type('beril');
  assert.equal(dialog.busy(), false);
  dialog.key('Enter');
  assert.deepEqual(dialog.selected, ['chosen', 'new']);
});

test('Show more keeps the highlighted generation when pages arrive, and repeating a query starts at the top', t => {
  const rows = Array.from({ length: 75 }, (_, i) => video(String(i), { createdAt: 100 - i }));
  const dialog = mountDialog(t, rows);
  dialog.type('harbour');
  const next = rows[dialog.visibleRows()];
  dialog.more();
  dialog.render({ images: [video('newest'), ...rows] });
  dialog.key('Enter');
  dialog.type('none');
  dialog.type('harbour');
  dialog.key('Enter');
  assert.deepEqual(dialog.selected, [next.id, 'newest']);
});
