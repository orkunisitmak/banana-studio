import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const compiled = await build({ entryPoints: [fileURLToPath(new URL('../src/lib/brainstorm/brainstormOwner.ts', import.meta.url))], bundle: true, write: false, format: 'esm', platform: 'node' });
const { updateBrainstormOwner, isBrainstormOwnerCurrent } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const config = { prompt: 'Synthetic concept', mode: 'image', imageModel: 'gpt-image-2.6-sunburst', count: 1, referenceImages: [] };

test('closing and reopening the same panel permanently invalidates a pending start', () => {
  const accepted = updateBrainstormOwner(undefined, config, 'openai', true);
  let current = updateBrainstormOwner(accepted, config, 'openai', false);
  assert.equal(isBrainstormOwnerCurrent(accepted, current, true), false);
  current = updateBrainstormOwner(current, config, 'openai', true);
  assert.equal(isBrainstormOwnerCurrent(accepted, current, true), false);
  assert.equal(isBrainstormOwnerCurrent(current, current, true), true, 'a new explicit start can use the reopened panel');
});

test('automatic dismissal after acceptance preserves the sample and its approval step', () => {
  const accepted = updateBrainstormOwner(undefined, config, 'openai', true);
  const current = updateBrainstormOwner(accepted, config, 'openai', false);
  assert.equal(isBrainstormOwnerCurrent(accepted, current, false), true);
});

test('changing and restoring a provider or draft never restores old ownership', () => {
  for (const change of ['provider', 'draft']) {
    const accepted = updateBrainstormOwner(undefined, config, 'openai', true);
    let current = updateBrainstormOwner(accepted, change === 'draft' ? { ...config, prompt: 'New brief' } : config, change === 'provider' ? 'fal' : 'openai', true);
    current = updateBrainstormOwner(current, config, 'openai', true);
    for (const starting of [true, false]) assert.equal(isBrainstormOwnerCurrent(accepted, current, starting), false);
  }
});

test('ordinary renders preserve ownership and unmount/remount invalidates it', () => {
  const accepted = updateBrainstormOwner(undefined, config, 'openai', true);
  let current = updateBrainstormOwner(accepted, config, 'openai', true);
  assert.equal(isBrainstormOwnerCurrent(accepted, current, true), true);
  current.mounted = false;
  assert.equal(isBrainstormOwnerCurrent(accepted, current, false), false);
  current = updateBrainstormOwner(current, config, 'openai', true);
  assert.equal(isBrainstormOwnerCurrent(accepted, current, false), false);
});
