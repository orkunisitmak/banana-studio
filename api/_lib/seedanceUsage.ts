import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchFalRequestCosts } from './falBillingCosts.js';
import { recordTaskUsage, taskUsageId } from './taskUsage.js';
import { createServiceRoleClient } from './auth.js';

// The wrapped task handle (provider and logical model) is the usage key.
export const recordSeedanceUsage = (db: SupabaseClient, owner: string, taskId: string, model: string, mode: string, prompt: string,
  fal?: { requestId: string; generationId?: string }, linkUsage?: (usageLogId: string) => Promise<void>) =>
  recordTaskUsage(db, { owner, taskKey: taskId, action: 'video_generate', model: model + '-' + mode.replaceAll('_','-'), prompt, fal, linkUsage });

/** Replace the unknown cost of an accepted task with its final charge, including a real zero. */
export async function saveSeedanceCost(owner: string, taskId: string, usd: number) {
  try { await createServiceRoleClient()?.from('usage_logs').update({ estimated_cost: usd }).eq('id', taskUsageId(owner, taskId)).eq('user_id', owner).eq('action', 'video_generate'); }
  catch { /* A billing write must never hide a finished task. */ }
}
export async function seedanceActualCost(owner: string, taskId: string, requestId: string, fallbackKey: string) {
  let usd: number | undefined;
  try { usd = (await fetchFalRequestCosts([requestId], process.env.FAL_ADMIN_KEY?.trim() || fallbackKey)).get(requestId); }
  catch { /* Missing billing information must never hide a finished task or invent a charge. */ }
  if (usd !== undefined) await saveSeedanceCost(owner, taskId, usd);
  return usd;
}
