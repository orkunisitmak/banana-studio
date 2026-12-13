import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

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
