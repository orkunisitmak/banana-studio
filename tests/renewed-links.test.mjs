import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount } from './helpers/galleryHarness.mjs';

// Private links are signed again every few minutes. What is already on screen must not notice.
const { Gallery, useGalleryImageSource, OriginalImage, CompareStage, ImageEditCanvas } = await load(`
  export { Gallery } from './src/components/Gallery';
  export { useGalleryImageSource } from './src/components/useGalleryImageSource';
  export { OriginalImage, CompareStage } from './src/components/ImageComparisonStage';
  export { ImageEditCanvas } from './src/components/ImageEditCanvas';`);
const link = (name, token) => `https://x.test/storage/v1/object/sign/media/${name}?token=${token}`;
const media = { id: 'a', url: link('a.mp4', 1), prompt: 'A', mediaType: 'video', videoModel: 'seedance-2.5', createdAt: 1, aspectRatio: '1:1', resolution: '1K', status: 'completed', referenceImages: [], folderId: null };
const noop = () => {};
const gallery = (images, selectedImageId = null) => mount(Gallery, { images, selectedImageId, currentFolderId: null, isHistoryOpen: false, onFolderSelect: noop, onImageSelect: noop });
class Observer {
  static all = [];
  constructor(callback, options) { Object.assign(this, { callback, options }); }
  observe() { Observer.all.push(this); }
  disconnect() { Observer.all.splice(Observer.all.indexOf(this), 1); }
  static report(isIntersecting) { for (const { callback } of [...Observer.all]) callback([{ isIntersecting }]); }
}
globalThis.IntersectionObserver = Observer;
globalThis.ResizeObserver = Observer;

test('a playing video keeps its link, and resumes where it was when that link fails', async () => {
  const { type, props } = gallery([media], 'a').component('CustomVideoPlayer');
  let failures = 0, plays = 0;
  const video = { currentTime: 0, duration: 60, paused: true, play: async () => { plays++; video.paused = false; }, addEventListener: noop, removeEventListener: noop };
  const player = mount(type, { ...props, onError: () => { failures++; } }, node => node.type === 'video' ? video : null);
  const element = () => player.find(node => node.type === 'video').props;
  await player.act(() => { element().onLoadedMetadata({ currentTarget: video }); element().onPlay(); });
  Object.assign(video, { currentTime: 8.5, paused: false });
  await player.act(() => element().onTimeUpdate({ currentTarget: video }));
  player.render({ src: link('a.mp4', 2) });
  assert.match(element().src, /token=1/);
  assert.ok(player.button('Pause video'), 'it is still playing');
  await player.act(() => element().onError({ currentTarget: video }));
  assert.match(element().src, /token=2/);
  // A new source starts paused at the beginning.
  Object.assign(video, { currentTime: 0, paused: true });
  await player.act(() => element().onLoadedMetadata({ currentTarget: video }));
  assert.deepEqual([video.currentTime, plays, failures], [8.5, 1, 0]);
  await player.act(() => element().onError({ currentTarget: video }));
  assert.equal(failures, 1, 'without a newer link the video is unavailable');
});

test('a gallery video is released far outside the view, and loads again with the newest link', async () => {
  const { type, props } = gallery([media]).component('LazyVideoPreview');
  const video = { readyState: 0, load: noop, addEventListener: noop, removeEventListener: noop };
  const tile = mount(type, props, node => node.type === 'video' ? video : { closest: () => null });
  const source = () => tile.find(node => node.type === 'video')?.props.src;
  assert.equal(source(), undefined);
  await tile.act(() => Observer.report(true));
  assert.match(source(), /token=1/);
  tile.render({ src: link('a.mp4', 2) });
  assert.match(source(), /token=1/);
  await tile.act(() => Observer.report(false));
  assert.equal(source(), undefined);
  await tile.act(() => Observer.report(true));
  assert.match(source(), /token=2/);
});

test('a loaded card image does not reload, and only its newest link can make it broken', async () => {
  const { type, props } = gallery([{ ...media, mediaType: 'image', url: link('a.png', 1), thumbnailUrl: link('a_thumb.png', 1) }]).component('LazyImage');
  let broken = 0;
  const card = mount(type, { ...props, onError: () => { broken++; } }, () => ({}));
  const image = () => card.find(node => node.type === 'img').props;
  await card.act(() => Observer.report(true));
  await card.act(() => image().onLoad({ currentTarget: {} }));
  card.render({ src: link('a.png', 2), thumbSrc: link('a_thumb.png', 2) });
  assert.equal(image().src, link('a_thumb.png', 1));
  assert.match(image().className, /opacity-100/);
  for (const next of [link('a_thumb.png', 2), link('a.png', 2)]) {
    await card.act(() => image().onError());
    assert.equal(image().src, next);
  }
  assert.equal(broken, 0);
  await card.act(() => image().onError());
  assert.equal(broken, 1);
});

test('an open image is not read again after a renewal, unless its read failed', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => { requests.push(url); return requests.length === 1 ? new Response(new Blob(['image'])) : new Response('expired', { status: 400 }); });
  const viewer = mount(({ src, preview }) => ({ props: { source: useGalleryImageSource(src, preview) } }), { src: link('a.png', 1), preview: link('a_thumb.png', 1) });
  const source = () => viewer.tree.props.source;
  await viewer.act(); await viewer.act();
  source().onLoad(); viewer.render();
  const { url } = source();
  viewer.render({ src: link('a.png', 2), preview: link('a_thumb.png', 2) });
  assert.deepEqual([source().url, source().loading, requests.length], [url, false, 1]);
  viewer.render({ src: link('b.png', 1), preview: undefined });
  await viewer.act(); await viewer.act();
  assert.equal(source().failed, true);
  viewer.render({ src: link('b.png', 2) });
  await viewer.act();
  assert.equal(requests.at(-1), link('b.png', 2));
});

test('comparison keeps its images through a renewal and moves to the new link when the old one fails', async () => {
  const image = { ...media, mediaType: 'image', url: link('a.png', 1) };
  const stageKeys = token => mount(CompareStage, { media: [{ ...image, url: link('a.png', token) }], ratio: 1, viewport: { zoom: 1, x: 0, y: 0 }, setViewport: noop, onDimensions: noop },
    () => ({ getBoundingClientRect: () => ({ width: 1, height: 1 }), addEventListener: noop, removeEventListener: noop })).find(node => node.type === OriginalImage).key;
  assert.equal(stageKeys(1), stageKeys(2), 'a renewal does not remount the image');
  const original = mount(OriginalImage, { media: image, active: true, viewport: { zoom: 2, x: 0, y: 0 }, onDimensions: noop, refreshSource: noop });
  const shown = () => original.find(node => node.type === 'img').props;
  await original.act(() => shown().onLoad({ currentTarget: {} }));
  original.render({ media: { ...image, url: link('a.png', 2) } });
  assert.deepEqual([shown().src, shown().style.opacity], [link('a.png', 1), 1]);
  await original.act(() => shown().onError());
  assert.equal(shown().src, link('a.png', 2));
  await original.act(() => shown().onError());
  assert.match(original.text(), /Image unavailable/);
});

test('mask undo survives a renewed link, and holding an arrow key is one step', async () => {
  const picture = { naturalWidth: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) };
  const canvas = mount(ImageEditCanvas, { source: { id: 'a', data: link('a.png', 1) }, onChange: region => { canvas.props.region = region; } }, () => picture);
  const undo = () => canvas.label('Undo selection').props;
  const key = (name, repeat = false) => canvas.act(() => canvas.label('Edit mask canvas').props.onKeyDown({ key: name, repeat, preventDefault: noop, stopPropagation: noop }));
  const loaded = () => canvas.act(() => canvas.find(node => node.type === 'img').props.onLoad({ currentTarget: { naturalWidth: 100, naturalHeight: 100 } }));
  await loaded();
  await key('Enter');
  const { x } = canvas.props.region.layers[0];
  await key('ArrowRight');
  for (let i = 0; i < 30; i++) await key('ArrowRight', true);
  assert.ok(canvas.props.region.layers[0].x > x + .3);
  canvas.render({ source: { id: 'a', data: link('a.png', 2) } });
  await loaded();
  assert.equal(undo().disabled, false);
  await canvas.act(() => undo().onClick());
  assert.equal(canvas.props.region.layers[0].x, x);
  canvas.render({ source: { id: 'a', data: link('replacement.png', 1) } });
  assert.equal(undo().disabled, true, 'another file starts without old steps');
});
