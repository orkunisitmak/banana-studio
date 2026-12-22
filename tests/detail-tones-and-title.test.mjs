import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bundle = await build({
  stdin: { contents: `export { pickTones } from './src/lib/images/imageTones.ts'; export { readReferencePrompt } from './src/lib/references/dynamicReferences.ts';`, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { pickTones, readReferencePrompt } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const pixels = (...groups) => groups.flatMap(([color, count]) => Array.from({ length: count }, () => [...color, 255]).flat());

test('the color strip shows the colors in the image, dark to light', () => {
  assert.deepEqual(pickTones(pixels([[240, 200, 40], 10], [[10, 10, 10], 80], [[200, 40, 30], 10])),
    ['rgb(10 10 10)', 'rgb(200 40 30)', 'rgb(240 200 40)']);
  assert.deepEqual(pickTones(pixels([[90, 90, 90], 50])), ['rgb(90 90 90)'], 'one flat color is not padded with invented ones');
  assert.deepEqual(pickTones([1, 2, 3, 0]), [], 'transparent pixels have no color');
});

test('saved prompts name their references instead of showing internal IDs', () => {
  const references = [{ id: 'balokmvfr', data: '/a.png' }];
  assert.equal(readReferencePrompt('@REFERENCE[balokmvfr] görseldeki küpeleri sil', references), 'Reference 1 görseldeki küpeleri sil');
  assert.equal(readReferencePrompt('Use @REFERENCE[gone] here', references), 'Use Reference here');
  assert.equal(readReferencePrompt('Mail me @ noon', []), 'Mail me @ noon');
});
