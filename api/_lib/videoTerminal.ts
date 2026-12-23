import type { VercelResponse } from '@vercel/node';
import type { prepareTaskRegistry } from './providerTasks.js';
import { updateVideo } from './videoClaim.js';

/** Only provider-confirmed terminal states reach this helper. Optional bookkeeping
 * must not hide the provider error, erase a completion or overwrite newer metadata. */
export async function persistFalFailure(registry: typeof prepareTaskRegistry, owner: string, taskId: string, state: string, error: string, actualCostUsd: number | undefined, legacyH3 = false): Promise<void> {
  try {
    const silent = { status: () => silent, json: () => silent } as unknown as VercelResponse;
    const db = await registry(silent);
    if (!db) return;
    const {data: row} = await db.from('generations').select('id').eq('task_id', taskId).eq('user_id', owner).eq('type', 'video').maybeSingle();
    if (!row) return;
    const prefix = legacyH3 ? 'h3' : 'fal';
    await updateVideo(db, owner, row.id, {status:'failed'}, { error, [prefix+'TerminalState']:state, [prefix+'TerminalDetectedAt']:new Date().toISOString(),
      ...(actualCostUsd !== undefined ? {generationCost:{usd:actualCostUsd,source:'provider_actual'}} : {}) },
      fresh => fresh.task_id === taskId && fresh.status !== 'completed');
  } catch { console.warn('Confirmed video failure could not be saved', taskId); }
}
