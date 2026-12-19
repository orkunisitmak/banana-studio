import { createHash } from 'node:crypto';
import { BACKGROUND_REMOVAL_USAGE_MODEL } from '../../src/lib/images/backgroundRemoval.js';

export const backgroundRemovalUsageLogId = (userId: string, taskId: string): string => {
  const bytes = createHash('sha256').update(`banana:fal:background-removal-usage:v1:${userId}:${taskId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const recordBackgroundRemovalUsage = async (
  db: any,
  input: { userId: string; taskId: string },
): Promise<{ usageLogId: string; recorded: boolean }> => {
  const usageLogId = backgroundRemovalUsageLogId(input.userId, input.taskId);
  try {
    const result = await db.from('usage_logs').upsert({
      id: usageLogId,
      user_id: input.userId,
      action: 'generate',
      model: BACKGROUND_REMOVAL_USAGE_MODEL,
      prompt: 'Background removal',
      image_count: 1,
      estimated_cost: null,
    }, { onConflict: 'id', ignoreDuplicates: true });
    return { usageLogId, recorded: !result?.error };
  } catch {
    console.warn('Accepted background removal billing will need reconciliation');
    return { usageLogId, recorded: false };
  }
};
