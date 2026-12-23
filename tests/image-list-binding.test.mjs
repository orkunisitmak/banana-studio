import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const load = async file => {
  const out = await build({ entryPoints: [fileURLToPath(new URL(file, import.meta.url))], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const { prepareEditableImagePrompt } = await load('../src/lib/references/dynamicReferences.ts');
const { resolveStableImageReferences } = await load('../src/lib/references/referenceTokens.ts');
const refs = ['a', 'b', 'c', 'd'].map(id => ({ id, data: '', mimeType: 'image/png' }));
const T = id => `@REFERENCE[${id}]`;

test('every image number in a list is bound, including Oxford commas, "or" and "through"', () => {
  assert.equal(prepareEditableImagePrompt('images 1, 2, and 3', refs), `${T('a')} and ${T('b')} and ${T('c')}`);
  assert.equal(prepareEditableImagePrompt('images 1, 2, or 3', refs), `${T('a')} or ${T('b')} or ${T('c')}`);
  assert.equal(prepareEditableImagePrompt('images 1 through 3', refs), `${T('a')} and ${T('b')} and ${T('c')}`);
  assert.equal(prepareEditableImagePrompt('make images 1 and 2 16:9', refs), `make ${T('a')} and ${T('b')} 16:9`);
});

test('ranges expand inside longer lists and mixed conjunctions keep their meaning', () => {
  assert.equal(prepareEditableImagePrompt('images 1 through 3 and 4', refs), `${T('a')} and ${T('b')} and ${T('c')} and ${T('d')}`);
  assert.equal(prepareEditableImagePrompt('images 1 or 2 and 3', refs), `${T('a')} or ${T('b')} and ${T('c')}`);
  assert.equal(prepareEditableImagePrompt('from images 1 to 3 to image 4', refs), `from ${T('a')} and ${T('b')} and ${T('c')} to ${T('d')}`);
  assert.equal(prepareEditableImagePrompt('images 1, 2, or 3 and 4', refs), `${T('a')} or ${T('b')} or ${T('c')} and ${T('d')}`);
  assert.equal(prepareEditableImagePrompt('images 1 and 2 or 2 and 3', refs), `${T('a')} and ${T('b')} or ${T('b')} and ${T('c')}`);
  assert.equal(prepareEditableImagePrompt('images 1 or 2, 3', refs), `${T('a')} or ${T('b')} or ${T('c')}`);
});

test('a donor list before "to image N" binds every donor and keeps the destination', () => {
  assert.equal(prepareEditableImagePrompt('from images 2 and 3 to image 1', refs), `from ${T('b')} and ${T('c')} to ${T('a')}`);
  assert.equal(prepareEditableImagePrompt('from images 2-3 to image 1', refs), `from ${T('b')} and ${T('c')} to ${T('a')}`);
  assert.equal(prepareEditableImagePrompt('from image 2 to image 1', refs), `from ${T('b')} to ${T('a')}`);
});

test('a count or measure after one image is not another reference', () => {
  for (const rest of [', 3 people walk', ' and 2 dogs on the sofa', ', 3 kişi yürüsün', ', 3 inşaat işçisi', ', 2-3 people', ' - 2 women talking', ', 3-person band', ', 2.5 meters tall', ' to 50% opacity', ', 2,5 metre uzunluğunda', ' and 2,5 cm wide']) {
    assert.equal(prepareEditableImagePrompt(`Use image 1${rest}`, refs), `Use ${T('a')}${rest}`);
  }
  assert.equal(prepareEditableImagePrompt('Use image 1, 2, 3 people', refs), `Use ${T('a')} and ${T('b')}, 3 people`);
});

test('a singular list still binds its numbers', () => {
  assert.equal(prepareEditableImagePrompt('combine image 1 and 2 into one', refs), `combine ${T('a')} and ${T('b')} into one`);
  assert.equal(prepareEditableImagePrompt('blend image 1, 2 and 3.', refs), `blend ${T('a')} and ${T('b')} and ${T('c')}.`);
  assert.equal(prepareEditableImagePrompt('image 1, image 2 and image 3', refs), `${T('a')} and ${T('b')} and ${T('c')}`);
  for (const list of ['image 1,2,3', 'image 1, 2,3', 'image 1, 2, 3']) for (const rest of ['', ' kullan', ' in one scene']) {
    assert.equal(prepareEditableImagePrompt(list + rest, refs), `${T('a')} and ${T('b')} and ${T('c')}${rest}`);
  }
  for (const rest of [' have the same light', ' both face left', ' look alike', ' are twins', ' kullan', ' birlikte dursun', ' birleştir']) {
    assert.equal(prepareEditableImagePrompt(`image 1 and 2${rest}`, refs), `${T('a')} and ${T('b')}${rest}`);
    assert.equal(prepareEditableImagePrompt(`image 1, 2${rest}`, refs), `${T('a')} and ${T('b')}${rest}`);
  }
  assert.equal(prepareEditableImagePrompt('image 1,2,3 people', refs), `${T('a')} and ${T('b')},3 people`);
});

test('bound lists follow their images after a reference is inserted', () => {
  const stored = prepareEditableImagePrompt('Combine images 1, 2, and 3', refs);
  assert.equal(resolveStableImageReferences(stored, [{ id: 'z' }, ...refs]), 'Combine image 2 and image 3 and image 4');
});
