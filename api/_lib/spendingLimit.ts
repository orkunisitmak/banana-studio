import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createUserScopedClient } from './auth.js';

export const SPENDING_LIMIT_CODE = 'SPENDING_LIMIT';

interface RpcError { code?: string; message?: string }
interface SpendingTotals {
  limitUsd?: number | string | null; spentUsd?: number | string; unknownCostRequests?: number | string;
  reservedUsd?: number | string; reservedRequests?: number | string; requestUsd?: number | string | null;
}
interface StatusResult { data: (SpendingTotals & { blocked?: boolean }) | null; error: RpcError | null }
export interface SpendingDenial { status: number; body: Record<string, unknown> }

/** What an image or video is expected to cost. Without a published price `usd` is empty and
 * the work is counted, while it is open, at the reserve its model has for unpriced usage. */
export interface SpendingEstimate { model: string; usd?: number | null; units?: number }
export const reservationArgs = (estimate?: SpendingEstimate) => estimate
  ? { p_model: estimate.model, p_estimated_cost: estimate.usd ?? null, p_units: estimate.units ?? 1 } : {};

const usd = (value: unknown) => `$${(Number(value) || 0).toFixed(2)}`;
const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
const generations = (value: number) => value === 1 ? '1 generation' : `${value} generations`;

// A deployment that has not applied a spending migration yet has no limit (or
// no reservations) to enforce; generation keeps working until it is updated.
const isMissingFunction = (error: RpcError | null | undefined, name: string) => !!error && (
  error.code === 'PGRST202' || error.code === '42883'
  || ((error.message || '').includes(name) && /not find|does not exist/i.test(error.message || '')));

/** The response for work that does not fit in this month's limit. */
export function spendingLimitReached(totals: SpendingTotals): SpendingDenial {
  const spentUsd = Number(totals.spentUsd) || 0, limitUsd = Number(totals.limitUsd) || 0, reservedUsd = Number(totals.reservedUsd) || 0;
  const unknownCostRequests = count(totals.unknownCostRequests), reservedRequests = count(totals.reservedRequests);
  const used = spentUsd + reservedUsd, reached = used >= limitUsd;
  const notes = [
    reached ? `Monthly spending limit reached (${usd(used)} of ${usd(limitUsd)}).`
      : `Monthly spending limit would be exceeded: ${usd(used)} of ${usd(limitUsd)} is used and this generation is estimated at ${usd(totals.requestUsd)}.`,
    unknownCostRequests > 0 && `This total includes ${generations(unknownCostRequests)} counted at an estimate.`,
    reservedRequests > 0 && `${usd(reservedUsd)} is held for ${generations(reservedRequests)} still queued or running; whatever they do not use becomes available again.`,
    reached ? 'New generations resume next month or after the limit is raised.' : 'Choose a cheaper setting or ask for a higher limit.',
  ];
  return { status: 402, body: {
    code: SPENDING_LIMIT_CODE, error: notes.filter(Boolean).join(' '), reason: 'limit',
    spentUsd, limitUsd, unknownCostRequests, reservedUsd, reservedRequests,
  } };
}

/** Null allows the request; otherwise the response that stops it. */
export function spendingDenial(result: StatusResult): SpendingDenial | null {
  if (result.error) {
    if (isMissingFunction(result.error, 'get_spending_status')) return null;
    return { status: 503, body: { error: 'Your spending limit could not be checked. Try again shortly.', retryable: true } };
  }
  return result.data?.blocked ? spendingLimitReached(result.data) : null;
}

/** Admit work through the transaction that also checks the limit and holds its cost. A database
 * without that function still gets the plain admission it already had. */
export async function rpcWithinLimit(call: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: any }>,
  limited: 'enqueue_image_job_within_limit' | 'start_request_within_limit', plain: string, args: Record<string, unknown>, reservation: Record<string, unknown>) {
  // The queue payload already names the model.
  const { p_model, ...cost } = reservation;
  const result = await call(limited, { ...args, ...(limited === 'start_request_within_limit' ? reservation : cost) });
  return isMissingFunction(result.error, limited) ? call(plain, args) : result;
}

/** Point the held estimate at the usage record about to be written. If this fails, the estimate
 * is released when the job or request closes instead. */
export async function linkSpendingUsage(db: any, usageLogId: string, work: { requestId?: string; jobId?: string }): Promise<void> {
  try {
    const { error } = await db.rpc('link_spending_usage', { p_usage_log_id: usageLogId, p_request_id: work.requestId ?? null, p_job_id: work.jobId ?? null });
    if (error && !isMissingFunction(error, 'link_spending_usage')) throw error;
  } catch { console.warn('Held spending could not be linked to its usage record', usageLogId); }
}

/**
 * Paid submissions stop once this month's spend (including open work and
 * reserves for generations without a recorded cost) reaches the caller's
 * limit. Status, polling and recovery routes stay available so work that was
 * already accepted can finish.
 */
export async function requireSpendingAllowance(req: VercelRequest, res: VercelResponse): Promise<boolean> {
  let result: StatusResult;
  try { result = await createUserScopedClient(req).rpc('get_spending_status'); }
  catch { result = { data: null, error: { message: 'unavailable' } }; }
  const denial = spendingDenial(result);
  if (denial) res.status(denial.status).json(denial.body);
  return !denial;
}
