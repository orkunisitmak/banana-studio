import assert from 'node:assert/strict';
import test from 'node:test';
import { groupBrainstormImages } from '../src/components/galleryOrdering.ts';

const series = 'brainstorm-abcdef01-0000-4000-8000-000000000001';

test('without a batch the result is independent but reuses the original media', () => {
  const media = Object.freeze([{ id: 'cover' }, { id: `${series}-4`, mediaType: 'video' }]);
  const result = groupBrainstormImages(media);
  assert.notEqual(result, media);
  assert.equal(result[0], media[0]);
  assert.equal(result[1], media[1]);
});

test('interleaved batches anchor once, sort numerically across case variants and preserve ties', () => {
  const otherSeries = 'brainstorm-abcdef02-0000-4000-8000-000000000002';
  const cover = { id: 'cover' };
  const ten = { id: `${series}-10`, mediaType: 'image' };
  const two = { id: `${series.toUpperCase()}-2` };
  const tied = { id: `${series}-2` };
  const six = { id: `${otherSeries}-6` };
  const zero = { id: `${otherSeries}-0` };
  const video = { id: `${series}-1`, mediaType: 'video' };
  const padded = { id: `${series}-01` };
  const unsafe = { id: `${series}-9007199254740992` };
  const media = Object.freeze([cover, ten, video, six, padded, two, zero, unsafe, tied].map(Object.freeze));
  const result = groupBrainstormImages(media);
  const expected = [cover, two, tied, ten, video, zero, six, padded, unsafe];
  assert.equal(result.length, expected.length);
  expected.forEach((item, index) => assert.equal(result[index], item));
});
