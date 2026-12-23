import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount, press, services } from './helpers/galleryHarness.mjs';

const { Gallery } = await load(`export { Gallery } from './src/components/Gallery';`);
const item = (i, extra = {}) => ({ id: `img-${i}`, url: `https://x.test/img-${i}.png?token=1`, prompt: `Prompt ${i}`, mediaType: 'image',
  createdAt: 100 - i, aspectRatio: '1:1', resolution: '2K', status: 'completed', referenceImages: [], folderId: null, ...extra });
const items = count => Array.from({ length: count }, (_, i) => item(i));
const renewed = images => images.map(image => ({ ...image, url: image.url.replace(/token=(\d+)/, (_, n) => `token=${Number(n) + 1}`) }));
const folders = [{ id: 'f1', name: 'Campaign', createdAt: 2, parentId: null }, { id: 'f2', name: 'Alt', createdAt: 1, parentId: null }];

async function open(props = {}) {
  services.getFolders = async () => folders;
  services.getImageById = async id => app.props.images.find(image => image.id === id) || null;
  const app = mount(Gallery, { images: items(6), currentFolderId: null, selectedImageId: null, isHistoryOpen: false,
    onFolderSelect() {}, onImageSelect: id => { app.props.selectedImageId = id; }, onEditGenerate: async () => [], ...props });
  await app.act();
  return Object.assign(app, {
    card: id => app.find(node => node.props?.['data-gallery-media-id'] === id),
    click: (id, shiftKey = false) => app.act(() => app.card(id).props.onClick({ shiftKey })),
    press: name => app.act(() => app.button(name).props.onClick({ stopPropagation() {} })),
    selected: () => app.findAll(node => node.props?.['data-gallery-media-id'] && node.props['aria-pressed']).map(node => node.props['data-gallery-media-id']),
  });
}
const confirmWith = (t, answer) => {
  const asked = [];
  globalThis.confirm = text => { asked.push(text); return answer.value; };
  t.after(() => { delete globalThis.confirm; });
  return asked;
};

test('a card is broken only while its failed link is current, and Remove asks before deleting', async t => {
  const answer = { value: false }, asked = confirmWith(t, answer), deleted = [];
  const app = await open({ images: items(1), onDelete: media => deleted.push(media.id) });
  const fail = () => app.act(() => app.component('LazyImage').props.onError());
  await fail();
  assert.match(app.text(app.card('img-0')), /Broken image/);
  app.render({ images: renewed(app.props.images) });
  assert.doesNotMatch(app.text(app.card('img-0')), /Broken image/, 'a renewed link is tried again');
  await fail();
  assert.match(app.text(app.card('img-0')), /Broken image/, 'a missing file is broken with the new link too');
  await app.press('Delete broken media');
  assert.deepEqual([asked, deleted], [['Delete 1 image?'], []]);
  answer.value = true;
  await app.press('Delete broken media');
  assert.deepEqual(deleted, ['img-0']);
});

test('a Shift range skips running generations in both directions and never starts from an earlier selection', async () => {
  for (const [from, to] of [['img-1', 'img-4'], ['img-4', 'img-1']]) {
    const app = await open({ images: items(6).map((image, i) => i === 2 ? { ...image, url: '', isLoading: true, status: 'processing' } : image) });
    await app.click(from, true);
    await app.click(to, true);
    assert.deepEqual(app.selected(), ['img-1', 'img-3', 'img-4']);
    assert.ok(app.label('Exit selection mode, 3 selected'));
    await app.press('Exit selection mode');
    await app.press('Select gallery items');
    await app.click('img-5', true);
    assert.deepEqual(app.selected(), ['img-5']);
  }
});

test('a finished delete deselects only what it deleted', async t => {
  confirmWith(t, { value: true });
  let finish;
  const app = await open({ onDeleteMultiple: () => new Promise(resolve => { finish = resolve; }) });
  await app.press('Select gallery items');
  await app.click('img-0');
  await app.press('Delete selected media');
  await app.click('img-3');
  await app.click('img-4');
  await app.act(finish);
  assert.deepEqual(app.selected(), ['img-3', 'img-4']);
});

test('deleting a folder with unknown contents warns that they are deleted too', async t => {
  const asked = confirmWith(t, { value: false });
  for (const [props, warning] of [[{ isGalleryIndexLoading: true }, ' This also deletes everything inside it.'], [{ galleryLoadError: 'Failed' }, ' This also deletes everything inside it.'], [{}, '']]) {
    const app = await open(props);
    await app.press('Delete folder and contents');
    assert.equal(asked.pop(), `Delete “Campaign” permanently?${warning} This cannot be undone.`);
    const { type, props: cardProps } = app.component('FolderCard');
    assert.equal(/Empty/.test(mount(type, cardProps).text()), !warning, 'an unknown folder is not called empty');
  }
});

test('Search, arrow keys and the background leave an open edit in place', async () => {
  const app = await open({ selectedImageId: 'img-1' });
  const editor = () => app.component('GalleryImageEditor');
  await app.act(() => editor().props.onStart());
  const viewer = () => app.label('Media details').props;
  await app.press('Search gallery');
  assert.equal(editor().props.isEditing, true, 'the editor stays mounted behind Search');
  assert.equal(viewer().inert, true);
  await app.act(() => app.component('GallerySearchDialog').props.onClose());
  assert.equal(viewer().inert, false);
  await app.act(() => { press('ArrowRight'); press('ArrowLeft'); });
  await app.act(() => app.find(node => node.props?.['data-gallery-viewer']).props.onClick());
  assert.equal(app.props.selectedImageId, 'img-1');
  await app.act(() => press('Escape'));
  assert.equal(app.props.selectedImageId, 'img-1');
  assert.equal(editor().props.isEditing, false, 'Escape leaves the editor first, as it does inside it');
  await app.act(() => press('ArrowRight'));
  assert.equal(app.props.selectedImageId, 'img-2');
});

test('un-favoriting the open item keeps its place among the Favorites', async () => {
  const app = await open({ images: items(4).map(image => ({ ...image, isFavorite: true })) });
  await app.press('Toggle favorites');
  app.render({ selectedImageId: 'img-1' });
  app.render({ images: app.props.images.map(image => image.id === 'img-1' ? { ...image, isFavorite: false } : image) });
  assert.match(app.text(), /2 \/ 4/);
  await app.act(() => press('ArrowRight'));
  assert.equal(app.props.selectedImageId, 'img-2');
  assert.match(app.text(), /2 \/ 3/);
});

test('the grid cannot be reached behind the viewer', async () => {
  const app = await open({ selectedImageId: 'img-1' });
  const body = () => app.find(node => node.props?.className === 'pr-gallery-body').props.inert;
  assert.equal(body(), true);
  app.render({ selectedImageId: null });
  assert.equal(body(), false);
});

test('failed details are reported and retried, and prompts never show internal IDs', async t => {
  const references = [{ id: 'ref 1', data: 'https://x.test/ref.png', mimeType: 'image/png' }];
  const app = await open({ images: [item(0, { prompt: 'A portrait of @REFERENCE[ref%201]' })] });
  assert.doesNotMatch(app.card('img-0').props['aria-label'], /@REFERENCE/);
  services.getImageById = async () => null;
  app.render({ selectedImageId: 'img-0' });
  await app.act();
  assert.match(app.text(), /Full details unavailable/);
  assert.doesNotMatch(app.text(), /References \(1\)/);
  services.getImageById = async () => ({ ...app.props.images[0], referenceImages: references });
  await app.press('Retry');
  assert.doesNotMatch(app.text(), /Full details unavailable/);
  assert.match(app.text(), /References \(1\)/);
  const copied = [], { clipboard } = navigator;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied.push(text); } } });
  t.after(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard }));
  await app.press('Copy prompt');
  assert.deepEqual(copied, ['A portrait of Reference 1']);
});

test('a folder is renamed once, trimmed, and another open rename form is left alone', async () => {
  const saves = [];
  services.renameFolder = (id, name) => new Promise((resolve, reject) => saves.push({ id, name, resolve, reject }));
  const app = await open();
  const input = () => app.label('Folder name')?.props;
  const start = index => app.act(() => app.findAll(node => node.props?.title === 'Rename')[index].props.onClick({ stopPropagation() {} }));
  const type = value => app.act(() => input().onChange({ target: { value } }));
  const key = name => app.act(() => input().onKeyDown({ key: name, nativeEvent: {}, preventDefault() {} }));
  await start(0);
  await type('  New name ');
  await key('Enter');
  await key('Enter');
  assert.deepEqual(saves.map(({ id, name }) => [id, name]), [['f1', 'New name']]);
  await start(0);
  await type('Typed for Alt');
  await app.act(() => saves[0].resolve());
  assert.equal(input().value, 'Typed for Alt');
  assert.ok(app.find(node => node.props?.['aria-label'] === 'Open folder New name'));
  await key('Enter');
  await app.act(() => saves[1].reject(new Error('Folder could not be renamed.')));
  assert.equal(input().value, 'Typed for Alt', 'a failed rename keeps the typed name');
  assert.match(app.text(), /Folder could not be renamed\./);
  await key('Escape');
  assert.equal(input(), undefined);
});

test('only a single dragged item is offered to the prompt box', async () => {
  const app = await open();
  const drag = async id => {
    const target = { offsetWidth: 10, offsetHeight: 10 };
    document.createElement = () => ({ style: {}, remove() {} });
    document.body.appendChild = () => {};
    await app.act(() => app.card(id).props.onDragStart({ stopPropagation() {}, currentTarget: target, dataTransfer: { setData() {}, setDragImage() {} } }));
    return app.find(node => node.type === 'span' && /^Dragging/.test(app.text(node)));
  };
  assert.match(app.text(await drag('img-0')), /prompt box/);
  await app.press('Select gallery items');
  await app.click('img-0');
  await app.click('img-1');
  assert.equal(app.text(await drag('img-0')), 'Dragging 2 items. Drop on a folder.');
});
