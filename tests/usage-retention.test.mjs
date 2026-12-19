import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261219120000_usage_retention.sql'), 'utf8');

test('usage retention migration adds prompt digest/redaction, bounded prompts and owner-only anonymization', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS prompt_digest text/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS prompt_redacted_at timestamptz/);
  assert.match(migration, /CHECK \(prompt IS NULL OR char_length\(prompt\) <= 500\)/);
  assert.match(migration, /CREATE TRIGGER usage_logs_prompt_digest[\s\S]*BEFORE INSERT OR UPDATE OF prompt ON public\.usage_logs/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.anonymize_my_usage_prompt\(\)[\s\S]*RETURNS integer[\s\S]*SECURITY DEFINER[\s\S]*IF auth\.uid\(\) IS NULL OR NOT public\.is_authorized\(\) THEN[\s\S]*WHERE user_id = auth\.uid\(\) AND prompt IS NOT NULL/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.anonymize_my_usage_prompt\(\) FROM PUBLIC, anon;\s*GRANT EXECUTE ON FUNCTION public\.anonymize_my_usage_prompt\(\) TO authenticated;/);
  assert.doesNotMatch(migration, /GRANT[^;]*(?:UPDATE|DELETE)[^;]*ON public\.usage_logs TO authenticated/);
});

test('scheduled purge anonymizes prompts, rolls up daily totals before deleting raw usage, and keeps referenced tasks', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.purge_usage_retention\([\s\S]*SECURITY DEFINER/);
  assert.match(migration, /p_prompt_days integer DEFAULT 30,[\s\S]*p_raw_days integer DEFAULT 400,[\s\S]*p_task_days integer DEFAULT 365/);
  assert.match(migration, /p_raw_days NOT BETWEEN p_prompt_days AND 3650/);
  assert.match(migration, /INSERT INTO private\.usage_daily_aggregates[\s\S]*ON CONFLICT \(day, action, model\) DO UPDATE/);
  assert.match(migration, /DELETE FROM public\.usage_logs u[\s\S]*USING candidates c/);
  assert.match(migration, /FROM public\.provider_tasks p[\s\S]*NOT EXISTS \([\s\S]*FROM public\.generations g[\s\S]*g\.type = 'video' AND g\.task_id = p\.task_id[\s\S]*g\.metadata->>'falRequestId' = p\.task_id/);
  assert.match(migration, /INSERT INTO private\.usage_retention_runs/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.purge_usage_retention\(integer, integer, integer, integer\) FROM PUBLIC, anon, authenticated;\s*GRANT EXECUTE ON FUNCTION public\.purge_usage_retention\(integer, integer, integer, integer\) TO service_role;/);
  assert.match(migration, /REVOKE ALL ON TABLE private\.usage_daily_aggregates FROM PUBLIC, anon, authenticated/);
});

test('Vercel runs the retention sweep on a schedule and the policy is disclosed in both languages', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const cron = vercel.crons.find(entry => entry.path === '/api/usage-retention-sweep');
  assert.ok(cron);
  assert.equal(cron.schedule, '15 3 * * *');
  assert.ok(vercel.crons.some(entry => entry.path === '/api/image-job-sweep'));
  const security = fs.readFileSync(path.join(root, 'SECURITY.md'), 'utf8');
  for (const text of ['usage_logs', '500 characters', '30 days', '400 days', '365 days', 'provider_tasks', 'anonymize']) {
    assert.ok(security.includes(text), text);
  }
  for (const [file, unit] of [['docs/en/guide.md', 'days'], ['docs/tr/guide.md', 'gün']]) {
    const guide = fs.readFileSync(path.join(root, file), 'utf8');
    for (const text of ['500', `30 ${unit}`, `400 ${unit}`, `365 ${unit}`, 'Usage data and retention']) {
      assert.ok(guide.toLowerCase().includes(text.toLowerCase()), `${file}: ${text}`);
    }
  }
});

test('retention sweep route requires the cron secret and forwards bounds to the database function', async () => {
  const state = {};
  globalThis.__usageRetentionSweep = state;
  const bundle = await build({
    entryPoints: ['api/usage-retention-sweep.ts'], absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'node',
    plugins: [{ name: 'retention-fixture', setup(builder) {
      builder.onResolve({ filter: /\/_lib\/auth\.js$/ }, () => ({ path: 'auth', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
        export const createServiceRoleClient=()=>globalThis.__usageRetentionSweep.db||null;
      ` }));
    } }],
  });
  const { default: handler } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
  const response = () => ({ code: 0, body: null, headers: {}, setHeader(key, value) { this.headers[key] = value; },
    end() { return this; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
  const previous = { secret: process.env.CRON_SECRET, env: process.env.VERCEL_ENV, prompt: process.env.USAGE_PROMPT_RETENTION_DAYS,
    raw: process.env.USAGE_RAW_RETENTION_DAYS, task: process.env.PROVIDER_TASK_RETENTION_DAYS };
  const restore = () => {
    for (const [key, value] of [['CRON_SECRET', previous.secret], ['VERCEL_ENV', previous.env],
      ['USAGE_PROMPT_RETENTION_DAYS', previous.prompt], ['USAGE_RAW_RETENTION_DAYS', previous.raw], ['PROVIDER_TASK_RETENTION_DAYS', previous.task]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  };
  try {
    delete process.env.CRON_SECRET; delete process.env.VERCEL_ENV;
    delete process.env.USAGE_PROMPT_RETENTION_DAYS; delete process.env.USAGE_RAW_RETENTION_DAYS; delete process.env.PROVIDER_TASK_RETENTION_DAYS;
    assert.equal((await handler({ method: 'GET', headers: {} }, response())).code, 401);
    process.env.CRON_SECRET = 'synthetic-cron-secret';
    const unauthorized = await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, response());
    assert.equal(unauthorized.code, 401);
    const wrongMethod = await handler({ method: 'POST', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.equal(wrongMethod.code, 405);
    process.env.VERCEL_ENV = 'preview';
    const preview = await handler({ method: 'GET', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.equal(preview.code, 503);
    delete process.env.VERCEL_ENV;
    const unavailable = await handler({ method: 'GET', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.equal(unavailable.code, 503);

    const calls = [];
    state.db = { rpc: async (name, args) => { calls.push([name, args]); return { data: { redactedPrompts: 4, deletedUsage: 0 }, error: null }; } };
    const ok = await handler({ method: 'GET', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.equal(ok.code, 200);
    assert.deepEqual(ok.body, { redactedPrompts: 4, deletedUsage: 0 });
    assert.deepEqual(calls, [['purge_usage_retention', { p_prompt_days: 30, p_raw_days: 400, p_task_days: 365, p_batch: 5000 }]]);

    process.env.USAGE_PROMPT_RETENTION_DAYS = '45';
    process.env.USAGE_RAW_RETENTION_DAYS = '30';
    process.env.PROVIDER_TASK_RETENTION_DAYS = 'not-a-number';
    await handler({ method: 'GET', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.deepEqual(calls[1], ['purge_usage_retention', { p_prompt_days: 45, p_raw_days: 45, p_task_days: 365, p_batch: 5000 }]);

    state.db = { rpc: async () => ({ data: null, error: { message: 'unavailable' } }) };
    const failed = await handler({ method: 'GET', headers: { authorization: 'Bearer synthetic-cron-secret' } }, response());
    assert.equal(failed.code, 503);
  } finally {
    restore();
    delete globalThis.__usageRetentionSweep;
  }
});

test('local workspace usage records keep a digest and anonymize only the current owner prompts', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-usage-retention-'));
  const store = new LocalWorkspace(directory);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const client = store.client(false);
  const longPrompt = 'p'.repeat(600);
  await client.from('usage_logs').insert([
    { id: 'own-long', action: 'generate', model: 'synthetic', prompt: longPrompt, image_count: 1, estimated_cost: 0.5 },
    { id: 'own-plain', action: 'enhance', model: 'synthetic-text', prompt: 'private brief', image_count: 0, estimated_cost: 0.01 },
    { id: 'own-empty', action: 'generate', model: 'synthetic', prompt: null, image_count: 1, estimated_cost: 0.2 },
    { id: 'foreign', user_id: 'another-account', action: 'generate', model: 'synthetic', prompt: 'foreign prompt', image_count: 1, estimated_cost: 0.3 },
  ]);
  const ownLong = store.get('usage_logs', 'own-long');
  assert.equal(ownLong.prompt.length, 500);
  assert.equal(ownLong.prompt_digest, createHash('sha256').update(longPrompt.slice(0, 500), 'utf8').digest('hex'));

  const first = await client.rpc('anonymize_my_usage_prompt');
  assert.equal(first.error, null);
  assert.equal(first.data, 2);
  const anonymized = store.get('usage_logs', 'own-plain');
  assert.equal(anonymized.prompt, null);
  assert.equal(anonymized.prompt_digest, createHash('sha256').update('private brief', 'utf8').digest('hex'));
  assert.ok(anonymized.prompt_redacted_at);
  assert.equal(anonymized.estimated_cost, 0.01);
  assert.equal(anonymized.model, 'synthetic-text');
  assert.equal(store.get('usage_logs', 'own-long').prompt, null);
  assert.equal(store.get('usage_logs', 'own-long').estimated_cost, 0.5);
  assert.equal(store.get('usage_logs', 'own-empty').prompt_redacted_at, undefined);
  const foreign = store.get('usage_logs', 'foreign');
  assert.equal(foreign.prompt, 'foreign prompt');
  assert.equal(foreign.prompt_redacted_at, undefined);
  assert.equal((await client.rpc('anonymize_my_usage_prompt')).data, 0);
});

test('client service reports anonymization counts and the settings control discloses retention', async () => {
  const state = { calls: [], response: { data: 3, error: null } };
  globalThis.__usageRetentionTest = state;
  const bundle = await build({
    stdin: { resolveDir: root, contents: `
      export { anonymizeMyUsagePrompts } from './src/services/usagePrivacyService.ts';
      export { UsageDataControls } from './src/components/UsageDataControls.tsx';
    ` },
    bundle: true, write: false, format: 'cjs', platform: 'node', external: ['react'],
    plugins: [{ name: 'usage-privacy-fixture', setup(builder) {
      builder.onResolve({ filter: /\/authService(\.js)?$/ }, () => ({ path: 'authService', namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
        export const supabase={rpc:async(name)=>{globalThis.__usageRetentionTest.calls.push(name);return globalThis.__usageRetentionTest.response;}};
      ` }));
    } }],
  });
  const loaded = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(loaded, loaded.exports, createRequire(import.meta.url));
  const { anonymizeMyUsagePrompts, UsageDataControls } = loaded.exports;
  try {
    assert.equal(await anonymizeMyUsagePrompts(), 3);
    assert.deepEqual(state.calls, ['anonymize_my_usage_prompt']);
    state.response = { data: null, error: { code: 'PGRST202', message: 'missing function' } };
    await assert.rejects(anonymizeMyUsagePrompts, /latest database migration/);
    state.response = { data: null, error: { code: '42501', message: 'denied' } };
    await assert.rejects(anonymizeMyUsagePrompts, /could not be anonymized/);
    state.response = { data: 'not-a-count', error: null };
    await assert.rejects(anonymizeMyUsagePrompts, /could not be confirmed/);
    const html = renderToStaticMarkup(React.createElement(UsageDataControls));
    for (const text of ['Usage data and retention', 'Anonymize my prompt excerpts', '500 characters', '30 days', '400 days', '365 days']) {
      assert.ok(html.includes(text), text);
    }
  } finally {
    delete globalThis.__usageRetentionTest;
  }
});
