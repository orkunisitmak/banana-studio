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
