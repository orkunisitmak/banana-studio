import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Real api/evolink-generate.ts and api/evolink-status.ts and real providerTasks.ts over an in-memory provider_tasks table; only auth and the database client are faked.
const stubs = {
  guard: 'export const startPaidRequest=async()=>({finish:async()=>{}});',
  auth: `export const applyCors=()=>{};export const requireUser=async()=>({id:"u1"});
export const createServiceRoleClient=()=>({from:()=>globalThis.__table});
export const createUserScopedClient=()=>({from:()=>({select:column=>globalThis.__table.select(column,"u1")})});`,
};
const load = async entry => {
  const out = await build({
    entryPoints: [entry], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /providerConfiguration\.js$/ }, () => ({ path: 'admission', namespace: 'video-provider' }));
    b.onLoad({ filter: /.*/, namespace: 'video-provider' }, () => ({ contents: 'export const admitProvider=async (_req,_res,_model,provider)=>provider;export const providerKey=()=>"testing";' }));
      b.onResolve({ filter: /(^|\/)auth\.js$/ }, () => ({ path: 'auth', namespace: 'stub' }));
      b.onResolve({ filter: /(^|\/)openaiGuard\.js$/ }, () => ({ path: 'guard', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
      b.onResolve({ filter: /^[^./]/ }, a => (a.path.startsWith('node:') ? undefined : { path: import.meta.resolve(a.path), external: true }));
    } }],
  });
  return (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
};
const post = await load('api/evolink-generate.ts');
const poll = await load('api/evolink-status.ts');

const response = () => { const res = { headers:{}, statusCode: 0, status(c) { res.statusCode = c; return res; }, json(b) { res.body = b; return res; }, end() { return res; }, setHeader(name,value) { res.headers[name] = value; } }; return res; };
const reply = body => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
test.beforeEach(t => {
  t.mock.method(globalThis, 'setTimeout', fn => queueMicrotask(fn));
});

// failures happen before commit; lostReply happens after commit. Only the
// service-role confirmation read can fail here; polling still goes through RLS.
const run = async ({ failures = 0, throws = false, lostReply, readFailure, rows = [], statusReply = reply({status:'processing',progress:10}) }) => {
  let attempts = 0, submissions = 0, polls = 0;
  globalThis.__table = {
    select(column, owner) {
      const filters = [];
      return {
        limit: async () => ({ error: null }),
        eq(key, value) { filters.push([key, value]); return this; },
        async maybeSingle() {
          if (!owner && readFailure === 'throw') throw new Error('private read details');
          const row = rows.find(r => (!owner || r.user_id === owner) && filters.every(([key, value]) => r[key] === value));
          const error = !owner && readFailure === 'error' ? { message: 'private read details' } : null;
          return { data: row ? { [column]: row[column] } : null, error };
        },
      };
    },
    async insert(row) {
      attempts++;
      if (rows.some(r => r.provider === row.provider && r.task_id === row.task_id)) return { error: { code: '23505' } };
      if (attempts <= failures) {
        if (throws) throw new Error('db down');
        return { error: { code: '500' } };
      }
      rows.push(row);
      if (lostReply === 'throw') throw new Error('timeout');
      return { error: lostReply === 'error' ? { code: '504' } : null };
    },
  };
  const saved = { fetch: globalThis.fetch, key: process.env.EVOLINK_API_KEY };
  process.env.EVOLINK_API_KEY = 'k';
  globalThis.fetch = async (_url, init) => {
    if (init?.method === 'POST') {
      submissions++;
      return reply({id:'evo-r1'});
    }
    polls++;
    return statusReply;
  };
  try {
    const submit = response();
    await post({ method: 'POST', headers: {}, body: { mode: 'text_only', prompt: 'hi', duration: 5, quality: '720p', videoModel: 'seedance-2.5' } }, submit);
    const id = submit.body?.taskId;
    const status = response();
    if (id) await poll({ method: 'GET', headers: {}, query: { taskId: id } }, status);
    assert.equal(submissions, 1, 'registry recovery must not replay a paid submission');
    return { submit, status, attempts, polls };
  } finally { delete globalThis.__table; globalThis.fetch = saved.fetch; if (saved.key === undefined) delete process.env.EVOLINK_API_KEY; else process.env.EVOLINK_API_KEY = saved.key; }
};

test('a registry insert that fails once is retried, the submit succeeds and the id polls', async () => {
  const { submit, status, attempts } = await run({ failures: 1 });
  assert.equal(submit.statusCode, 200);
  assert.equal(attempts, 2);
  assert.notEqual(status.statusCode, 404);
  assert.equal(status.statusCode, 200);
});

test('a registry insert that throws is retried the same way', async () => {
  const { submit, status } = await run({ failures: 2, throws: true });
  assert.equal(submit.statusCode, 200);
  assert.equal(status.statusCode, 200);
});

test('a registry that never recovers still answers with the error after three tries', async () => {
  const { submit, status, attempts, polls } = await run({ failures: 99 });
  assert.equal(submit.statusCode, 500);
  assert.match(submit.body.error, /could not be recorded/);
  assert.equal(submit.body.taskId, 'evo-r1');
  assert.equal(attempts, 3);
  assert.equal(status.statusCode, 404);
  assert.equal(polls, 0);
});

for (const lostReply of ['throw', 'error']) {
  test(`a committed final insert is recovered after a lost reply (${lostReply})`, async () => {
    const { submit, status, attempts, polls } = await run({ failures: 2, lostReply });
    assert.equal(attempts, 3);
    assert.equal(submit.statusCode, 200);
    assert.equal(submit.body.taskId, 'evo-r1');
    assert.equal(status.statusCode, 200);
    assert.equal(polls, 1);
  });
}

for (const readFailure of ['throw', 'error']) {
  test(`a failed ownership read cannot confirm a saved task (${readFailure})`, async () => {
    const { submit, status, attempts, polls } = await run({ failures: 2, lostReply: 'throw', readFailure });
    assert.equal(attempts, 3);
    assert.equal(submit.statusCode, 500);
    assert.match(submit.body.error, /could not be recorded/);
    assert.doesNotMatch(JSON.stringify(submit.body), /private read details/);
    assert.equal(submit.body.taskId, 'evo-r1');
    assert.equal(status.statusCode, 200, 'the saved owner can still poll through RLS');
    assert.equal(polls, 1);
  });
}

test('a retry duplicate needs a clean read even when the error includes matching data', async () => {
  const { submit, attempts } = await run({ lostReply: 'throw', readFailure: 'error' });
  assert.equal(attempts, 3);
  assert.equal(submit.statusCode, 500);
  assert.match(submit.body.error, /could not be recorded/);
});

test('an insert that saved the row before timing out counts as registered when the retry meets a duplicate', async () => {
  const { submit, status, attempts } = await run({ lostReply: 'throw' });
  assert.equal(submit.statusCode, 200);
  assert.equal(attempts, 2);
  assert.equal(status.statusCode, 200);
});

test('a duplicate that belongs to another user is not counted as registered', async () => {
  const taken = { provider: 'evolink', task_id: 'evo-r1', user_id: 'someone-else' };
  const { submit, status, attempts, polls } = await run({ rows: [taken] });
  assert.equal(submit.statusCode, 500);
  assert.match(submit.body.error, /could not be recorded/);
  assert.doesNotMatch(JSON.stringify(submit.body), /someone-else/);
  assert.equal(attempts, 3);
  assert.equal(status.statusCode, 404, 'the other user\'s task cannot be polled');
  assert.equal(polls, 0);
});

test('another provider or task for the same user cannot confirm the failed insert', async () => {
  const rows = [
    { provider: 'fal', task_id: 'evo-r1', user_id: 'u1' },
    { provider: 'evolink', task_id: 'other-task', user_id: 'u1' },
  ];
  const { submit, status, attempts, polls } = await run({ failures: 3, rows });
  assert.equal(attempts, 3);
  assert.equal(submit.statusCode, 500);
  assert.match(submit.body.error, /could not be recorded/);
  assert.equal(status.statusCode, 404);
  assert.equal(polls, 0);
});

test('a row this user already had before the submit counts as registered and polls', async () => {
  const mine = { provider: 'evolink', task_id: 'evo-r1', user_id: 'u1' };
  const { submit, status, attempts } = await run({ failures: 0, rows: [mine] });
  assert.equal(submit.statusCode, 200);
  assert.equal(attempts, 2);
  assert.equal(status.statusCode, 200);
});

test('EvoLink recovery deduplicates output copies and distinguishes render time from footage and reserved credits', async () => {
  const url = 'https://media.example.com/result.mp4';
  const {status} = await run({ failures:0, statusReply:reply({status:'success',results:[url],outputs:[{video_url:url}],duration:90,video_duration:8,usage:{credits_reserved:11,cost:{usd:0.32}}}) });
  assert.equal(status.statusCode,200); assert.deepEqual(status.body.output,[url]);
  assert.equal(status.body.actualCostUsd,0.32); assert.equal(status.body.usage.credits_reserved,11); assert.equal(status.body.duration,8);
  const missing = await run({failures:0,statusReply:reply({status:'completed',results:[url],duration:90})});
  assert.equal(missing.status.body.duration,undefined); assert.equal(missing.status.body.actualCostUsd,undefined);
});

test('EvoLink 429 keeps the accepted task and propagates the polling delay', async () => {
  const {status} = await run({ failures:0, statusReply:new Response('retry later', {status:429,headers:{'retry-after':'12'}}) });
  assert.equal(status.statusCode,429); assert.equal(status.body.retryable,true); assert.equal(status.headers['Retry-After'],'12');
});
