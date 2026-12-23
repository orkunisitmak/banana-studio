import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { queueFalCostCheck } from './falCostChecks.js';

/** One usage row per owner and accepted task, however often the submission or its delivery
 * repeats. IDs are stored: keep this namespace and every caller's task key unchanged. */
export function taskUsageId(owner: string, taskKey: string): string {
  const bytes = createHash('sha256').update('banana:video-usage:v1:' + owner + ':' + taskKey).digest().subarray(0, 16);
  bytes[6] = bytes[6] & 0x0f | 0x50;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  const hex = bytes.toString('hex');
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
}

interface AcceptedTask {
  owner: string; taskKey: string; action: 'generate' | 'video_generate'; model: string; prompt: string;
  imageCount?: number; cost?: number | null;
  /** fal publishes the charge later; its billing check fills in the row. */
  fal?: { requestId: string; generationId?: string };
  /** Hands the estimate held for this work over to the usage row. */
  linkUsage?: (usageLogId: string) => Promise<void>;
}
/** Record a paid task at acceptance. True once its row exists, so nobody else has to log it. */
export async function recordTaskUsage(db: SupabaseClient, { owner, taskKey, action, model, prompt, imageCount = 1, cost, fal, linkUsage }: AcceptedTask): Promise<boolean> {
  const id = taskUsageId(owner, taskKey);
  await linkUsage?.(id);
  try {
    const { error } = await db.from('usage_logs').upsert({ id, user_id: owner, action, model, prompt: prompt.slice(0,500), image_count: imageCount, estimated_cost: cost ?? null }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  } catch { console.warn('Accepted task usage could not be saved', taskKey); return false; }
  if (fal) await queueFalCostCheck(db, { usageLogId: id, userId: owner, ...fal });
  return true;
}

export async function isUsageRecorded(db: SupabaseClient, owner: string, id: unknown): Promise<boolean> {
  if (typeof id !== 'string') return false;
  try { return !!(await db.from('usage_logs').select('id').eq('id', id).eq('user_id', owner).maybeSingle()).data; }
  catch { return false; }
}

/** fal confirmed that a task failed or was cancelled, so its unknown cost no longer counts at the
 * reserve. A charge fal still publishes replaces this zero; one already saved stays. */
export async function clearFailedTaskCost(db: SupabaseClient, owner: string, taskKey: string): Promise<void> {
  try {
    const { error } = await db.from('usage_logs').update({ estimated_cost: 0 }).eq('id', taskUsageId(owner, taskKey)).eq('user_id', owner).is('estimated_cost', null);
    if (error) throw error;
  } catch { console.warn('Failed task usage could not be updated', taskKey); }
}

/** Complete an image task's row with what was delivered. The billing check may already have
 * saved the real charge, so an estimate only replaces an unknown cost. */
export async function completeImageUsage(db: SupabaseClient, owner: string, taskKey: string, imageCount: number, cost: { actual?: number; estimate?: number | null }): Promise<void> {
  const update = (values: Record<string, number>) => db.from('usage_logs').update(values).eq('id', taskUsageId(owner, taskKey)).eq('user_id', owner);
  try {
    const { error } = await update({ image_count: imageCount, ...(cost.actual != null ? { estimated_cost: cost.actual } : {}) });
    if (error) throw error;
    if (cost.actual == null && cost.estimate != null) {
      const estimated = await update({ estimated_cost: cost.estimate }).is('estimated_cost', null);
      if (estimated.error) throw estimated.error;
    }
  } catch { console.warn('Completed image usage could not be updated', taskKey); }
}
