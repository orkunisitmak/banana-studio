import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, createUserScopedClient, requireUser } from './_lib/auth.js';
import { getOpenAISessionId } from './_lib/openaiGuard.js';
import { ImageJobInputError, prepareImageJobPayload } from './_lib/imageJobPayload.js';
import { publishImageJob } from './_lib/imageJobQueue.js';
import { requireSpendingAllowance, reservationArgs, rpcWithinLimit, spendingLimitReached } from './_lib/spendingLimit.js';
import { estimateImageRequest } from './_lib/spendingEstimate.js';
import { admitProvider } from './_lib/providerConfiguration.js';

export const config = { maxDuration: 60 };
const accepted = (res: VercelResponse, id: string) => res.status(202).json({ id, queued:true, durable:true });
const unknownQueueState = (res: VercelResponse) => res.status(503).json({ code:'QUEUE_STATE_UNKNOWN', error:'The queue could not confirm this image. Check the gallery before submitting again.' });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res); res.setHeader('Cache-Control','no-store');
  if (req.method==='OPTIONS') return res.status(200).end();
  if (req.method!=='POST') return res.status(405).json({ error:'Method not allowed' });
  const user = await requireUser(req,res); if (!user) return;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production') return res.status(503).json({ error:'Image generation is temporarily disabled.' });
  const sessionId = getOpenAISessionId(req);
  if (!sessionId) return res.status(401).json({ error:'Refresh your session before generating.' });
  let body: any;
  try { body = typeof req.body==='string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error:'Invalid image job.' }); }
  const id = body?.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return res.status(400).json({ error:'Invalid image job ID or model.' });

  // Only a saved queue receipt counts. A gallery placeholder or a shared
  // image must not exempt a new submission from admission.
  let caller;
  try {
    caller = createUserScopedClient(req);
    const { data, error } = await caller.from('generations').select('id')
      .eq('id', id).eq('user_id', user.id).eq('type', 'image')
      .eq('metadata->imageQueue->version', 1).maybeSingle();
    if (error) return unknownQueueState(res);
    if (data) return accepted(res, id);
  } catch { return unknownQueueState(res); }

  if (!await requireSpendingAllowance(req, res)) return;
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error:'Image generation tracking is unavailable. No generation was submitted.' });
  try {
    const provider = await admitProvider(req, res, body.model, body.provider);
    if (!provider) return;
    const { payload, metadata } = await prepareImageJobPayload({ ...body, provider },caller);
    let result;
    try {
      // Checks the limit and holds this image's cost in the same transaction that queues it.
      result = await rpcWithinLimit((name, args) => db.rpc(name, args), 'enqueue_image_job_within_limit', 'enqueue_image_job',
        { p_user_id:user.id, p_session_id:sessionId, p_id:id, p_payload:payload, p_metadata:metadata }, reservationArgs(estimateImageRequest(payload)));
    } catch { return unknownQueueState(res); }
    const { data, error } = result;
    // A rejected insert saved nothing: the folder is gone (foreign key) or the job is over the size limit.
    if (error?.code === '23503') return res.status(400).json({ error:'The selected folder no longer exists. Choose another folder. No generation was submitted.' });
    if (error?.code === 'P0001') return res.status(400).json({ error:'This image job is too large to save. Shorten the prompt or remove a reference. No generation was submitted.' });
    if (error || !data) return unknownQueueState(res);
    if (data.error === 'limit') {
      const denial = spendingLimitReached(data);
      return res.status(denial.status).json(denial.body);
    }
    if (data.error) return res.status(data.error==='session'?403:data.error==='full'?429:409).json({ error:data.error==='full'?'The saved image queue is full. Wait for existing jobs to finish.':'This generation could not be queued.', ...(data.error==='exists'?{code:'GENERATION_EXISTS'}:{}) });
    // Concurrent requests can both miss the read. Only the insert wakes the
    // worker; the hosted outbox and desktop pending scan recover missed sends.
    if (data.created === true) {
      try { await publishImageJob(db,{ id, userId:user.id }); }
      catch { console.warn('Image job saved; publication will be reconciled',id); }
    }
    return accepted(res, id);
  } catch (error) {
    return res.status(error instanceof ImageJobInputError?400:503).json({ error:error instanceof ImageJobInputError?error.message:'Image queue preparation is unavailable. No provider request was sent.' });
  }
}
