import { randomUUID } from 'node:crypto';
import { getWorkspace, LOCAL_AUTH } from './context.mjs';
import { requireSpendingAllowance } from '../../api/_lib/spendingLimit.ts';
export { openAIErrorMessage } from '../../api/_lib/openaiError.ts';
export const getOpenAISessionId = req => req[LOCAL_AUTH] ? getWorkspace().identity.sessionId : null;
export const startPaidRequest=(req,res,user,kind,provider,generationId)=>startOpenAIRequest(req,res,user,kind,generationId,provider);
export async function startOpenAIRequest(req,res,user,kind,generationId,provider='OpenAI') {
  if(!req[LOCAL_AUTH]){res.status(401).json({error:'Native session required.'});return null;}
  // Same admission point as the hosted guard: the monthly budget is checked before any provider call.
  if(!await requireSpendingAllowance(req,res))return null;
  const id=randomUUID(),store=getWorkspace();
  const result=store.workerRpc('start_openai_request',{p_id:id,p_generation_id:generationId,p_kind:kind,p_provider:provider});
  if(!result.allowed){
    if(result.reason==='duplicate'){res.status(409).json({code:'GENERATION_EXISTS',error:'This generation already has a saved request. Recover it instead of generating again.'});return null;}
    if(result.reason==='spending'){
      const spentUsd=Number(result.spentUsd)||0,limitUsd=Number(result.limitUsd)||0;
      res.status(402).json({code:'SPENDING_LIMIT',reason:'limit',spentUsd,limitUsd,unknownCostRequests:0,
        error:`Monthly spending limit reached ($${spentUsd.toFixed(2)} of $${limitUsd.toFixed(2)}). New generations resume next month or after the limit is raised.`});
      return null;
    }
    if(result.reason==='session'){res.status(403).json({error:'Your session is no longer authorized. Sign in again.'});return null;}
    const retryAfter=Number.isFinite(result.retry_after)&&result.retry_after>0?result.retry_after:60;
    res.setHeader('Retry-After',String(retryAfter));
    res.status(429).json({error:`${provider} request limit reached. Wait before trying again.`,
      ...(kind==='image'&&['rate','daily','monthly'].includes(result.reason)?{code:'IMAGE_CAPACITY_WAIT',providerRequestSent:false,retryAfter}:{}),
      retryAfter});
    return null;
  }
  let finished=false;return {id,async finish(outcome,providerRequestId,providerStatus){if(finished)return;store.workerRpc('finish_openai_request',{p_id:id,p_outcome:outcome,p_provider_request_id:providerRequestId,p_provider_status:providerStatus,p_provider:provider});finished=true;}};
}
