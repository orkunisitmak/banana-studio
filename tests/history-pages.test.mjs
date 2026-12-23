import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount } from './helpers/galleryHarness.mjs';

const { HistoryPanel } = await load(`export { HistoryPanel } from './src/components/HistoryPanel';`);
const images = Array.from({ length: 3000 }, (_, i) => ({ id: `${i}`, url: `https://x.test/${i}.png`, prompt: `Prompt ${i}`, mediaType: 'image', createdAt: 1, aspectRatio: '1:1', resolution: '1K', referenceImages: [] }));

test('History shows one page, adds more on scroll or on request, and starts over when reopened', async () => {
  const focused = [];
  const list = { children: images.map((_, i) => Object.assign(new HTMLElement(), { focus: () => focused.push(i) })) };
  const panel = mount(HistoryPanel, { images, isOpen: true, onSelect() {}, onClose() {} }, () => list);
  const rows = () => panel.findAll(node => node.type === 'li');
  const scroll = scrollTop => panel.act(() => panel.find(node => node.props?.onScroll).props.onScroll({ currentTarget: { scrollHeight: 10_000, clientHeight: 800, scrollTop } }));
  assert.equal(rows().length, 48);
  assert.deepEqual([rows()[47].props['aria-posinset'], rows()[47].props['aria-setsize']], [48, 3000], 'a screen reader knows how many there are');
  await scroll(1000);
  assert.equal(rows().length, 48);
  await scroll(9000);
  assert.equal(rows().length, 96);
  assert.deepEqual(focused, [], 'scrolling does not move the focus');
  await panel.act(() => panel.button('Show more (2,904)').props.onClick());
  assert.equal(rows().length, 144);
  assert.deepEqual(focused, [96], 'reading continues with the first added item');
  panel.render({ isOpen: false });
  panel.render({ isOpen: true });
  assert.equal(rows().length, 48);
});
