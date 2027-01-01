import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount } from './helpers/galleryHarness.mjs';

const { Gallery, FolderCard, SpendingMeter } = await load(`
  export { Gallery } from './src/components/Gallery';
  export { FolderCard } from './src/components/FolderCard';
  export { SpendingMeter } from './src/components/SpendingLimitSettings';
`);

const amounts = [[.004, '<$0.01'], [.007, '<$0.01'], [.01, '$0.01'], [1.2, '$1.20']];
const noop = () => {};

test('the spending meter shows paid work under a cent, spent or held', () => {
  const meter = (spentUsd, reservedUsd = 0, limitUsd = 5) => {
    const app = mount(SpendingMeter, { status: { limitUsd, spentUsd, reservedUsd, reservedRequests: reservedUsd ? 1 : 0, unknownCostRequests: 0, blocked: false } });
    return app.text();
  };
  for (const [usd, shown] of [[0, '$0.00'], ...amounts]) {
    assert.equal(meter(usd), `${shown} of $5.00 this month`);
    assert.equal(meter(usd, 0, null), `${shown} this month`);
  }
  assert.equal(meter(1, .003), '$1.00 of $5.00 this month<$0.01 held for 1 queued or running generation.');
});

test('a folder card shows a total under a cent and no total for nothing', () => {
  const cost = usd => {
    const app = mount(FolderCard, { name: 'Covers', media: [], mediaCount: 1, childFolderCount: 0, cost: usd });
    const total = app.find(node => node.props?.className === 'pr-folder-cost');
    return total && app.text(total);
  };
  assert.equal(cost(0), undefined);
  for (const [usd, shown] of amounts) assert.equal(cost(usd), shown.startsWith('<') ? shown : `~${shown}`);
});

test('a video card shows a cost under a cent', async () => {
  for (const [usd, shown] of [[0, '$0.00'], ...amounts]) {
    const app = mount(Gallery, { images: [{ id: 'clip', url: 'https://x.test/clip.mp4', prompt: 'clip', mediaType: 'video', createdAt: 1, aspectRatio: '16:9', resolution: '1K',
      videoQuality: '720p', status: 'completed', referenceImages: [], folderId: null, generationCost: { usd } }],
    currentFolderId: null, selectedImageId: null, isHistoryOpen: false, onFolderSelect: noop, onImageSelect: noop });
    await app.act();
    assert.equal(app.text(app.find(node => node.props?.className === 'pr-tile-facts')), `720p${shown}`);
  }
});
