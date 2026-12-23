import type { SupabaseClient } from '@supabase/supabase-js';
import type { VercelResponse } from '@vercel/node';

export interface VideoRow { id: string; status: string; task_id: string | null; metadata: Record<string, any> | null }

/** Filters travel in the request URL. Metadata with long prompts would exceed its length limit,
 * so that is matched by the fields a lease, submission or result save changes. */
const MAX_FILTER_LENGTH = 4000;
const SNAPSHOT_FIELDS = ['submissionHeartbeatAt', 'falSubmissionStartedAt', 'h3SubmissionStartedAt', 'falQueueEndpoint', 'videoUsageLogId'];
interface Filterable { eq(column: string, value: unknown): this; is(column: string, value: null): this }
const matchSnapshot = <Query extends Filterable>(query: Query, owner: string, { id, status, task_id, metadata }: VideoRow): Query => {
  const exact = JSON.stringify(metadata), snapshot: [string, unknown][] = [['task_id', task_id]];
  if (encodeURIComponent(exact).length <= MAX_FILTER_LENGTH) snapshot.push(['metadata', metadata && exact]);
  else snapshot.push(['metadata->generationCost->>source', metadata?.generationCost?.source],
    ...SNAPSHOT_FIELDS.map((field): [string, unknown] => [`metadata->>${field}`, metadata?.[field]]));
  return snapshot.reduce((filtered, [column, value]) => value == null ? filtered.is(column, null) : filtered.eq(column, value),
    query.eq('id', id).eq('user_id', owner).eq('type', 'video').eq('status', status));
};

/** Compare-and-set a video row as it is now and merge `patch` into its metadata, but only while
 * `allowed` accepts it. Another save in between repeats it, so no edit is lost or reverted. */
export async function updateVideo(db: Pick<SupabaseClient, 'from'>, owner: string, id: string, values: Partial<Pick<VideoRow, 'status' | 'task_id'>>,
  patch: Record<string, unknown>, allowed: (row: VideoRow) => boolean): Promise<{ saved?: VideoRow; error?: unknown }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error: readError } = await db.from('generations').select('id,status,task_id,metadata').eq('id', id).eq('user_id', owner).eq('type', 'video').maybeSingle();
    if (readError) return { error: readError };
    if (!row || !allowed(row)) return {};
    const next = { ...values, metadata: { ...row.metadata, ...patch } };
    const { data, error } = await matchSnapshot(db.from('generations').update(next), owner, row).select('id').maybeSingle();
    if (error) return { error };
    if (data) return { saved: { ...row, ...next } };
  }
  return {};
}

/** Only a pending row without a task or an earlier submission may reach a provider. */
export const isSubmittable = (row: VideoRow): boolean => row.status === 'pending' && !row.task_id
  && !row.metadata?.falSubmissionStartedAt && !row.metadata?.h3SubmissionStartedAt;

/** A lost submit response must not turn a second POST into a second charge.
 * Keep provider identity even if the browser closes before receiving the ID. */
export async function claimVideo(db: SupabaseClient, res: VercelResponse, id: string, owner: string, routing: Record<string, string>): Promise<boolean> {
  const { data: row, error } = await db.from('generations').select('id,metadata,status,task_id').eq('id', id).eq('user_id', owner).eq('type', 'video').maybeSingle();
  if (error) { res.status(503).json({ error: 'Could not read the saved video. No provider request was sent.' }); return false; }
  if (!row || !isSubmittable(row)) { res.status(409).json({ code: 'GENERATION_SUBMITTING', error: 'Check the existing video task before submitting again.' }); return false; }
  if ((row.metadata?.generationProvider && row.metadata.generationProvider !== routing.generationProvider) || (row.metadata?.videoModel && row.metadata.videoModel !== routing.videoModel)) {
    res.status(409).json({error:'The saved video belongs to a different model or provider. No provider request was sent.'}); return false;
  }
  const claim = await updateVideo(db, owner, id, { status: 'processing' }, routing, isSubmittable);
  if (claim.saved) return true;
  res.status(claim.error ? 503 : 409).json(claim.error ? {error:'Could not claim the saved video. No provider request was sent.'} : {code:'GENERATION_SUBMITTING',error:'The saved video changed. Check its task history before submitting again.'});
  return false;
}

/** A definite 4xx rejection can settle the claimed row; a timeout cannot. */
export async function rejectVideoClaim(db: SupabaseClient, generationId: string | undefined, owner: string, httpStatus: number): Promise<void> {
  if (!generationId || httpStatus < 400 || httpStatus >= 500 || httpStatus === 408) return;
  try {
    const row = await db.from('generations').select('task_id').eq('id', generationId).eq('user_id', owner).eq('status', 'processing').maybeSingle();
    if (row.error || !row.data || row.data.task_id) return;
    const change = db.from('generations').update({ status: 'failed' }).eq('id', generationId).eq('user_id', owner).eq('type', 'video').eq('status', 'processing');
    await (row.data.task_id == null ? change.is('task_id', null) : change.eq('task_id', ''));
  } catch { /* Bookkeeping must not hide the original provider rejection. */ }
}
