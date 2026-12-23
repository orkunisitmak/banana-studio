import { randomUUID } from 'node:crypto';
import { getWorkspace, LOCAL_AUTH } from './context.mjs';
import { requireSpendingAllowance, reservationArgs, spendingLimitReached } from '../../api/_lib/spendingLimit.ts';
export { openAIErrorMessage } from '../../api/_lib/openaiError.ts';
export const getOpenAISessionId = req => req[LOCAL_AUTH] ? getWorkspace().identity.sessionId : null;
export const startPaidRequest=(req,res,user,kind,provider,estimate)=>startOpenAIRequest(req,res,user,kind,undefined,provider,estimate);
export async function startOpenAIRequest(req,res,user,kind,generationId,_provider,estimate) {
  if(!req[LOCAL_AUTH]){res.status(401).json({error:'Native session required.'});return null;}
  // Same admission point as the hosted guard: the monthly budget is checked before any provider call.
  if(!await requireSpendingAllowance(req,res))return null;
  const id=randomUUID(),store=getWorkspace();
  const result=store.workerRpc('start_request_within_limit',{p_id:id,p_generation_id:generationId,p_kind:kind,...reservationArgs(estimate)});
  if(result.reason==='spending'){const denial=spendingLimitReached(result);res.status(denial.status).json(denial.body);return null;}
  if(!result.allowed){res.status(409).json({code:'GENERATION_EXISTS',error:'This generation already has a saved request. Recover it instead of generating again.'});return null;}
  let finished=false;return {id,async linkUsage(usageLogId){if(estimate)store.workerRpc('link_spending_usage',{p_usage_log_id:usageLogId,p_request_id:id});},async finish(outcome,providerRequestId,providerStatus){if(finished)return;store.workerRpc('finish_openai_request',{p_id:id,p_outcome:outcome,p_provider_request_id:providerRequestId,p_provider_status:providerStatus});finished=true;}};
}
