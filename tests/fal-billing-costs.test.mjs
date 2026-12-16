import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const compiled = await build({
  entryPoints: ['api/_lib/falBillingCosts.ts'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { fetchFalRequestCosts } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const model = 'fal-ai/nano-banana-pro';
const filters = { endpointIds: [model] };
const first = { request_id: 'image', endpoint_id: model, cost_total: 0 };
const second = { request_id: 'edit', endpoint_id: model, cost_total: 0.25 };

async function lookup(initial, remaining, options, nextCursor = 'more') {
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      const cursor = new URL(url).searchParams.get('cursor');
      if (cursor === null) return Response.json({ billing_events: initial, has_more: true, next_cursor: nextCursor });
      assert.equal(cursor, nextCursor);
      return Response.json({ billing_events: remaining, has_more: false, next_cursor: null });
    };
    return await fetchFalRequestCosts(['image', 'edit'], 'synthetic', options);
  } finally {
    globalThis.fetch = oldFetch;
  }
}

test('an unidentified second charge invalidates the filtered read, even after a zero charge', async () => {
  for (const endpoint_id of [undefined, null, '', ' \t', 3, [model], {}, `${model} `, 'fal-ai//edit', `${model},other/model`]) {
    const extra = { request_id: 'image', endpoint_id, cost_total: 0.5 };
    await assert.rejects(lookup([first, second], [extra], filters), /invalid endpoint/);
  }
});

test('a malformed request ID cannot be treated as an unrelated charge', async () => {
  for (const request_id of ['', '  \n', 'edit ', 'edit,image']) {
    await assert.rejects(lookup([second], [{ ...second, request_id }], filters), /invalid event/);
  }
});

test('a blank continuation cursor cannot complete a partial billing read', async () => {
  await assert.rejects(lookup([second], [], filters, ' \t'), /incomplete pagination/);
});

test('filtered reads total all matching pages, keep real zero, and ignore unrelated rows', async () => {
  const result = await lookup([first, second], [
    { ...second, cost_total: 0.125 },
    { ...first, endpoint_id: 'other/vendor/v1.2/edit', cost_total: 9 },
    { request_id: 'unrelated', cost_total: 12 },
  ], filters);
  assert.deepEqual(result, new Map([['image', 0], ['edit', 0.375]]));
});

test('request-only reads do not require endpoint metadata', async () => {
  const result = await lookup([second], [
    { request_id: 'edit', cost_total: 0.5 },
    { request_id: 'image', endpoint_id: null, cost_total: 0 },
  ]);
  assert.deepEqual(result, new Map([['edit', 0.75], ['image', 0]]));
});
