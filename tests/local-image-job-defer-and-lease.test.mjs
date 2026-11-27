import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalWorkspace } from '../desktop/server/store.mjs';

const withStore = run => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-lease-'));
  const store = new LocalWorkspace(path.join(root, 'data'));
  try {
    return run(store);
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
};

const enqueue = (store, id) => store.workerRpc('enqueue_image_job', {
  p_id: id,
  p_payload: { prompt: 'Synthetic', displayPrompt: 'Synthetic', referenceImages: [] },
  p_metadata: {},
});

const ledgerRow = (store, auditId) => {
  const row = store.db.prepare('SELECT payload FROM ledger WHERE id=?').get(auditId);
  return row ? JSON.parse(row.payload) : null;
};

test('defer_refused_image_job never re-queues a completed, failed, or preparing job', () => withStore(store => {
  enqueue(store, 'done-job');
  store.workerRpc('claim_image_job', { p_id: 'done-job', p_claim: 'c1' });
  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'done-job', p_claim: 'c1', p_metadata: {} }), true);
  assert.equal(store.workerRpc('finish_image_job', { p_id: 'done-job', p_claim: 'c1', p_success: true }), true);
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'done-job', p_claim: 'c1', p_retry_after: 60, p_request_id: 'req_1', p_wait_reason: 'rate',
  }), false);
  assert.equal(store.job('done-job').state, 'completed');
  assert.equal(store.get('generations', 'done-job').status, 'completed');

  enqueue(store, 'failed-job');
  store.workerRpc('claim_image_job', { p_id: 'failed-job', p_claim: 'cf' });
  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'failed-job', p_claim: 'cf', p_metadata: {} }), true);
  assert.equal(store.workerRpc('finish_image_job', { p_id: 'failed-job', p_claim: 'cf', p_success: false, p_error: 'boom' }), true);
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'failed-job', p_claim: 'cf', p_retry_after: 60, p_request_id: 'req_f', p_wait_reason: 'rate',
  }), false);
  assert.equal(store.job('failed-job').state, 'failed');

  enqueue(store, 'prep-job');
  store.workerRpc('claim_image_job', { p_id: 'prep-job', p_claim: 'c2' });
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'prep-job', p_claim: 'c2', p_retry_after: 60, p_request_id: 'req_2', p_wait_reason: 'rate',
  }), false);
  assert.equal(store.job('prep-job').state, 'preparing');
}));

test('defer_refused_image_job resets dispatched job, audit ledger, and generation row on valid 429 deferral', () => withStore(store => {
  enqueue(store, 'quota-job');
  const claim = store.workerRpc('claim_image_job', { p_id: 'quota-job', p_claim: 'c1' });
  assert.equal(claim.action, 'prepare');
  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'quota-job', p_claim: 'c1', p_metadata: {} }), true);

  // Invalid wait reasons or out-of-range retry windows are rejected.
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'quota-job', p_claim: 'c1', p_retry_after: 60, p_request_id: 'req_bad', p_wait_reason: 'quota',
  }), false);
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'quota-job', p_claim: 'c1', p_retry_after: 60, p_request_id: 'req_bad', p_wait_reason: 'other',
  }), false);
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'quota-job', p_claim: 'c1', p_retry_after: 90000, p_request_id: 'req_bad', p_wait_reason: 'rate',
  }), false);

  const before = Date.now();
  assert.equal(store.workerRpc('defer_refused_image_job', {
    p_id: 'quota-job', p_claim: 'c1', p_retry_after: 7200, p_request_id: 'req_quota', p_wait_reason: 'quota',
  }), true);

  const job = store.job('quota-job');
  assert.equal(job.state, 'queued');
  assert.equal(job.dispatchedAt, null);
  assert.equal(job.claim, null);
  assert.equal(job.audit, null);
  assert.ok(job.retryAt >= before + 7200 * 1000 - 1000, 'retryAt should honor >3600s up to 86400s');

  const audit = ledgerRow(store, claim.audit);
  assert.equal(audit.state, 'rejected');
  assert.equal(audit.status, 429);
  assert.equal(audit.providerRequestId, 'req_quota');

  const gen = store.get('generations', 'quota-job');
  assert.equal(gen.status, 'pending');
  assert.equal(gen.metadata.imageStage, 'queued');
  assert.equal(gen.metadata.imageJobState, 'queued');
  assert.equal(gen.metadata.imageQueueWaitReason, 'quota');
  assert.equal(gen.metadata.imageRateLimitRetryAt, job.retryAt);
}));

test('dispatch_image_job refuses an expired preparation lease', () => withStore(store => {
  enqueue(store, 'expired-lease');
  assert.equal(store.workerRpc('claim_image_job', { p_id: 'expired-lease', p_claim: 'c1' }).action, 'prepare');
  const job = store.job('expired-lease');
  job.claimedAt = Date.now() - 121_000;
  store.job('expired-lease', job);

  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'expired-lease', p_claim: 'c1', p_metadata: {} }), false);
  assert.equal(store.job('expired-lease').state, 'preparing');
  assert.equal(store.job('expired-lease').dispatchedAt, undefined);
}));

test('start_openai_request allows retry after a rejected audit and still blocks accepted or dispatched duplicates', () => withStore(store => {
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'r1', p_kind: 'image', p_generation_id: 'gen-retry' }), { allowed: true });
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'r1', p_outcome: 'rejected', p_provider_status: null }), true);
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'r2', p_kind: 'image', p_generation_id: 'gen-retry' }), { allowed: true });
  // While r2 is accepted, a third attempt is blocked as duplicate.
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'r3', p_kind: 'image', p_generation_id: 'gen-retry' }), { allowed: false, reason: 'duplicate' });
  // A finalized audit cannot be overwritten back to rejected to unlock a retry.
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'r2', p_outcome: 'completed', p_provider_status: 200 }), true);
  assert.equal(store.workerRpc('finish_openai_request', { p_id: 'r2', p_outcome: 'rejected', p_provider_status: null }), true);
  assert.equal(ledgerRow(store, 'r2').state, 'completed');
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'r4', p_kind: 'image', p_generation_id: 'gen-retry' }), { allowed: false, reason: 'duplicate' });
  // A dispatched job also blocks duplicate admission even if its audit was rejected.
  enqueue(store, 'dispatched-dup');
  const claim = store.workerRpc('claim_image_job', { p_id: 'dispatched-dup', p_claim: 'cd' });
  assert.equal(store.workerRpc('dispatch_image_job', { p_id: 'dispatched-dup', p_claim: 'cd', p_metadata: {} }), true);
  assert.equal(store.workerRpc('finish_openai_request', { p_id: claim.audit, p_outcome: 'rejected', p_provider_status: 429 }), true);
  assert.deepEqual(store.workerRpc('start_openai_request', { p_id: 'r5', p_kind: 'image', p_generation_id: 'dispatched-dup' }), { allowed: false, reason: 'duplicate' });
}));
