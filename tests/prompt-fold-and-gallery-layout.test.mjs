import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount, services } from './helpers/galleryHarness.mjs';

const { Gallery, SharedFolder, compactPrice, useComposerFold } = await load(`
  export { Gallery } from './src/components/Gallery';
  export { SharedFolder } from './src/components/SharedFolder';
  export { compactPrice } from './src/components/PromptComposerUI';
  export { useComposerFold } from './src/components/useComposerDock';
`);

function browser(t, { compact = false, blocked = false } = {}) {
  const saved = new Map();
  const listeners = new Set();
  const media = { get matches() { return compact; }, addEventListener: (_, run) => listeners.add(run), removeEventListener: (_, run) => listeners.delete(run) };
  window.matchMedia = () => media;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(key) { if (blocked) throw new Error('blocked'); return saved.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw new Error('blocked'); saved.set(key, value); },
  } });
  t.after(() => {
    delete window.matchMedia;
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage;
  });
  return { resize(next) { compact = next; listeners.forEach(run => run()); } };
}
const fold = () => {
  let api;
  const app = mount(() => { api = useComposerFold(); return null; });
  return { get expanded() { return api.composer.expanded; }, run(action) { action(api); app.render(); }, get api() { return api; } };
};

test('the price is one short amount that never reads as free', () => {
  assert.equal(compactPrice(.989), '~$0.99');
  assert.equal(compactPrice(1.2), '~$1.20');
  assert.equal(compactPrice(.004), '<$0.01');
  assert.equal(compactPrice(.1, .25), '~$0.10–$0.25');
  assert.equal(compactPrice(.101, .104), '~$0.10');
  assert.equal(compactPrice(.004, .02), '<$0.01–$0.02');
  for (const unknown of [null, undefined, NaN, 0]) assert.equal(compactPrice(unknown), 'Price unknown');
});

test('a folded prompt box stays folded after a reload, and nothing but the user folds it on a large screen', t => {
  browser(t);
  const first = fold();
  assert.equal(first.expanded, true);
  first.run(api => api.foldOnSmallScreen());
  assert.equal(first.expanded, true, 'an accepted generation or navigation leaves it open');
  first.run(api => api.setExpanded(false));
  assert.equal(first.expanded, false);
  const reloaded = fold();
  assert.equal(reloaded.expanded, false);
  reloaded.run(api => api.openComposer());
  assert.equal(reloaded.expanded, true);
  assert.equal(fold().expanded, false, 'opening it for one action is not the saved choice');
  reloaded.run(api => api.setExpanded(false));
  reloaded.run(api => api.setExpanded(true));
  assert.equal(fold().expanded, true);
});

test('small screens start folded, fold by themselves and leave the saved choice alone', t => {
  const screen = browser(t, { compact: true });
  const box = fold();
  assert.equal(box.expanded, false);
  box.run(api => api.setExpanded(true));
  const submitted = box.api.composer;
  box.run(api => api.setExpanded(false));
  box.run(api => api.setExpanded(true));
  box.run(api => api.foldOnSmallScreen(submitted));
  assert.equal(box.expanded, true, 'an older submission cannot fold a box opened again since');
  box.run(api => api.foldOnSmallScreen(api.composer));
  assert.equal(box.expanded, false);
  box.run(() => screen.resize(false));
  assert.equal(box.expanded, true, 'a wide window returns to the saved choice');
});

test('folding works without browser storage', t => {
  browser(t, { blocked: true });
  const box = fold();
  box.run(api => api.setExpanded(false));
  assert.equal(box.expanded, false);
});

const item = (id, extra) => ({ id, url: `https://x.test/${id}.png`, prompt: id, mediaType: 'image', createdAt: 1, aspectRatio: '16:9', resolution: '2K', status: 'completed', referenceImages: [], folderId: null, ...extra });
async function openGallery(props) {
  services.getFolders = async () => [];
  const app = mount(Gallery, { images: [
    item('wide'), item('tall', { aspectRatio: '9:16' }), item('measured', { aspectRatio: '1:1', imageOutputSize: '2560x1440' }),
    item('pending', { url: '', isLoading: true, status: 'pending' }), item('clip', { mediaType: 'video', videoAspectRatio: '9:16', url: 'https://x.test/clip.mp4' }),
  ], currentFolderId: null, selectedImageId: null, isHistoryOpen: false, onFolderSelect() {}, onImageSelect() {}, ...props });
  await app.act();
  return Object.assign(app, {
    layout: () => app.find(node => /^pr-(mosaic|natural)$/.test(node.props?.className)).props.className,
    style: id => app.find(node => node.props?.['data-gallery-media-id'] === id).props.style,
  });
}

test('the gallery opens with every card in the proportions of its file', async t => {
  browser(t);
  for (const props of [{}, { isReadOnly: true }]) {
    const app = await openGallery(props);
    assert.equal(app.layout(), 'pr-natural');
    for (const id of ['wide', 'measured', 'pending']) assert.equal(app.style(id).aspectRatio, 16 / 9, id);
    for (const id of ['tall', 'clip']) assert.equal(app.style(id).aspectRatio, 9 / 16, id);
    assert.deepEqual(app.style('wide'), app.style('pending'), 'a finished image takes the place of its running card');
    assert.equal(app.component('LazyImage').props.fit, 'contain');
  }
});

test('Mosaic is remembered after a reload until Original ratios is chosen again', async t => {
  browser(t);
  const choose = async (app, name) => {
    await app.act(() => app.button('Grid density').props.onClick({ stopPropagation() {} }));
    await app.act(() => app.button(name).props.onClick());
  };
  const first = await openGallery();
  await choose(first, 'Mosaic');
  assert.equal(first.layout(), 'pr-mosaic');
  const reloaded = await openGallery();
  assert.equal(reloaded.layout(), 'pr-mosaic');
  await choose(reloaded, 'Original ratios');
  assert.equal((await openGallery()).layout(), 'pr-natural');
});

test('a shared card takes the shape of its loaded image', async t => {
  const { fetch } = globalThis;
  window.location.hash = `#${'s'.repeat(43)}`;
  globalThis.fetch = async () => Response.json({ name: 'Album', images: [{ id: 'a', url: 'https://x.test/a.png' }], nextOffset: null });
  t.after(() => { globalThis.fetch = fetch; delete window.location.hash; });
  const app = mount(SharedFolder);
  for (let i = 0; i < 5; i++) await app.act();
  const card = () => app.label('Open image 1').props.style.aspectRatio;
  assert.equal(card(), 16 / 9);
  await app.act(() => app.find(node => node.type === 'img').props.onLoad({ currentTarget: { naturalWidth: 900, naturalHeight: 1600 } }));
  assert.equal(card(), 9 / 16);
});
