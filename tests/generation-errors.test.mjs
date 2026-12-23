import test from 'node:test';
import assert from 'node:assert/strict';
import { parseErrorMessage } from '../src/services/generationErrors.ts';

test('a dropped connection is a network error in every browser', () => {
  for (const message of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'The network connection was lost.']) {
    assert.equal(parseErrorMessage(new TypeError(message)).title, 'Network Error', message);
  }
  assert.equal(parseErrorMessage(new Error('Upload failed at the provider.')).title, 'Generation Failed');
});
