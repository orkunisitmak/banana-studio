import { fetchFalRequestCosts } from './falBillingCosts.js';

const FIRST_CHECK_MS = 5 * 60_000;
// fal accepts at most 50 request IDs per billing lookup.
const BATCH_SIZE = 50;

export interface FalCostCheck { usageLogId: string; userId: string; requestId: string; generationId?: string }

/** fal has rarely published a charge by the time its result arrives. Queue the
 * saved usage record so its actual cost is filled in later. `db` is the service client. */
export async function queueFalCostCheck(db: any, check: FalCostCheck): Promise<void> {
  try {
    const { error } = await db.from('usage_cost_checks').upsert({
      usage_log_id: check.usageLogId, user_id: check.userId, request_id: check.requestId,
      generation_id: check.generationId ?? null, next_check_at: new Date(Date.now() + FIRST_CHECK_MS).toISOString(),
    }, { onConflict: 'usage_log_id', ignoreDuplicates: true });
    if (error) throw error;
  } catch { console.warn('fal cost check could not be queued', check.requestId); }
}

/** One billing lookup for the oldest due records. A failed lookup also uses up
 * an attempt, so an unusable key cannot repeat the same requests forever. */
export async function reconcileFalCosts(db: any, key: string): Promise<{ checked: number; recorded: number; error?: string }> {
  const due = await db.from('usage_cost_checks').select('request_id').lte('next_check_at', new Date().toISOString())
    .order('next_check_at').limit(BATCH_SIZE);
  if (due.error) throw new Error('fal cost checks could not be read.');
  const requestIds: string[] = due.data.map((row: { request_id: string }) => row.request_id);
  if (!requestIds.length) return { checked: 0, recorded: 0 };
  let costs = new Map<string, number>(), failure: string | undefined;
  try { costs = await fetchFalRequestCosts(requestIds, key, { timeoutMs: 20_000 }); }
  catch (error) { failure = (error as Error).message; console.warn(failure); }
  const saved = await db.rpc('record_usage_costs', { p_request_ids: requestIds, p_costs: Object.fromEntries(costs) });
  if (saved.error) throw new Error('fal costs could not be saved.');
  return { checked: requestIds.length, recorded: saved.data, ...(failure ? { error: failure } : {}) };
}
