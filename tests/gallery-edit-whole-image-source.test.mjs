import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Gallery image editor > "Whole image": the job is queued ("N images added to the queue")
// but never shows up under Edit results. The whole-image source carries editScope: 'image'
// and no editRegion, so the placeholder got no imageEditSourceId and the editor's job list
// could not link it back to the image being edited.
const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + 'package.json');
const { build } = req('esbuild');
const load = async entry => {
  const out = await build({ entryPoints: [entry], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
  return mod.exports;
};
const { getGalleryEditSourceId, getGalleryEditJobs } = await load('./src/lib/gallery/galleryEditJobs.ts');
const { buildGalleryImageEditConfig } = await load('./src/components/galleryImageEdit.ts');

const source = { id: 'src-1', mediaType: 'image', url: 'https://x/src-1.png', prompt: 'a kitchen', createdAt: 1, imageModel: 'gemini-nano-banana-2.1' };
const region = { x: .1, y: .1, width: .4, height: .4 };
const canvas = { width: 1024, height: 1024 };
const donor = { id: 'gallery-donor-9', data: 'https://x/donor.png', mimeType: 'image/png' };
const editConfig = (scope, refs = []) => buildGalleryImageEditConfig(source, 'make the wall red', source.imageModel, 1, canvas, scope ? undefined : region, refs, scope);
// The queued placeholder as App.tsx builds it: linked through the config's reference images.
const placeholder = (id, config, extra) => ({ id, mediaType: 'image', url: '', prompt: config.prompt, createdAt: 2, isLoading: true,
  imageEditSourceId: getGalleryEditSourceId(config.referenceImages), referenceImages: config.referenceImages, ...extra });

test('control: an edit-area source resolves to the gallery image being edited', () => {
  assert.equal(getGalleryEditSourceId(editConfig().referenceImages), 'src-1');
});

test('a whole-image source resolves to the gallery image being edited', () => {
  const refs = editConfig('image').referenceImages;
  assert.equal(refs[0].editScope, 'image');
  assert.equal(refs[0].editRegion, undefined);
  assert.equal(getGalleryEditSourceId(refs), 'src-1');
});

test('donor references never become the edit source', () => {
  assert.equal(getGalleryEditSourceId(editConfig('image', [donor]).referenceImages), 'src-1');
  assert.equal(getGalleryEditSourceId(editConfig(undefined, [donor]).referenceImages), 'src-1');
  assert.equal(getGalleryEditSourceId([donor]), undefined);
  assert.equal(getGalleryEditSourceId([{ ...donor, isEditSource: true }]), undefined, 'a source needs an edit area or the whole-image scope');
  assert.equal(getGalleryEditSourceId([{ id: 'upload-1', data: 'data:image/png;base64,AA', mimeType: 'image/png', isEditSource: true, editScope: 'image' }]), undefined, 'only gallery images link to edit results');
});

test('the editor lists whole-image and edit-area jobs of its image', () => {
  const media = [
    source,
    placeholder('area', editConfig()),
    placeholder('whole', editConfig('image'), { createdAt: 3 }),
    placeholder('other', buildGalleryImageEditConfig({ ...source, id: 'src-2' }, 'add a plant', source.imageModel, 1, canvas, undefined, [], 'image')),
    { id: 'plain', mediaType: 'image', url: 'https://x/plain.png', prompt: 'a cat', createdAt: 4 },
  ];
  assert.deepEqual(getGalleryEditJobs('src-1', media).map(item => item.id), ['area', 'whole']);
});

test('a stored whole-image edit without the recorded link is still listed', () => {
  const stored = { id: 'whole', mediaType: 'image', url: 'https://x/whole.png', prompt: 'make the wall red', createdAt: 2, referenceImages: editConfig('image').referenceImages };
  assert.deepEqual(getGalleryEditJobs('src-1', [source, stored]).map(item => item.id), ['whole']);
});
