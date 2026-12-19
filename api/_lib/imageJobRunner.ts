import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { executeOpenAIImage } from '../openai-image-generate.js';
import { refreshImageJobReferences } from './imageJobPayload.js';
import { readStoredImage } from './imageStorage.js';
import { MediaAccessError } from '../../src/lib/references/mediaAccess.js';
import type { ImageJobMessage } from './imageJobQueue.js';
import { buildSeedreamRequest, isSeedreamEndpoint, SEEDREAM_MODEL } from '../../src/lib/images/seedream55.js';
import {
  buildNanoBanana3Request,
  isNanoBanana3Endpoint,
  NANO_BANANA_3_MODEL,
  normalizeNanoBanana3Options,
} from '../../src/lib/images/nanoBanana3.js';
import { getSunburstEditIntent, moveEditSourceFirst, prepareNanoBanana3Generation } from '../../src/lib/images/imagePrompting.js';
import { copyEditRegion, editRegionPixels, isValidEditRegion } from '../../src/lib/images/imageEditRegion.js';
import { buildBinaryEditMask, readEditSource } from './protectedImageEdit.js';
import { canonicalMediaUrl, completeGeneratedImage, imageSha256, signedMediaUrl } from './imageStorage.js';
import { NATIVE_IMAGE_JOB_MODELS } from '../../src/lib/images/openaiImage.js';
import { normalizeReferencePrompt } from '../../src/lib/references/personReferences.js';
import { registerProviderTask, saveGenerationTask } from './providerTasks.js';
import { providerImageUrl } from './providerMedia.js';
import { readFalImageStatus } from './falImageStatus.js';
import { readImageDimensions } from './imageDimensions.js';
import { buildImagineArtImageRequest, imagineArtUsageCost } from '../../src/lib/images/imagineArt.js';
import { downloadImagineArtImage, ImagineArtError, readImagineArtImageStatus, submitImagineArtImage, uploadImagineArtDataUrl } from './imagineArt.js';

export class ImageJobWait extends Error {
  constructor(readonly afterSeconds:number) { super('Image job is waiting for capacity'); }
}
const rpc = async (db:any,name:string,args:Record<string,unknown>) => {
  const {data,error} = await db.rpc(name,args);
  if (error) throw new Error(`Image job ${name} could not be confirmed.`);
  return data;
};
const finishAudit = (db:any,id:string) => {
  let finished=false;
  return {
    id,
    async defer(jobId:string,claim:string,seconds:number,requestId:string|null,reason:'rate'|'quota') {
      const safe = requestId && /^[a-zA-Z0-9_-]{1,128}$/.test(requestId)?requestId:null;
      const deferred=await rpc(db,'defer_refused_image_job',{p_id:jobId,p_claim:claim,p_retry_after:seconds,p_request_id:safe,p_wait_reason:reason});
      // Both the local and hosted deferral transactions already close the audit.
      if (deferred===true) finished=true;
      return deferred===true;
    },
    async finish(outcome:'completed'|'failed'|'rejected',requestId?:string|null,status?:number) {
      if (finished) return;
      const safe = requestId && /^[a-zA-Z0-9_-]{1,128}$/.test(requestId)?requestId:null;
      await rpc(db,'finish_openai_request',{p_id:id,p_outcome:outcome,p_provider_request_id:safe,p_provider_status:status||null});
      finished=true;
    },
  };
};

// A lost UPDATE response does not mean the accepted task was lost. Check
// the owner's exact binding before closing the job as untrackable.
const bindFalTask = async (db:any,job:ImageJobMessage,task:string) => {
  for (let attempt=0;attempt<2;attempt++) {
    if (await saveGenerationTask(db,job.id,job.userId,task).catch(()=>false)) return true;
  }
  const {data,error} = await db.from('generations').select('task_id').eq('id',job.id).eq('user_id',job.userId).maybeSingle();
  if (error) throw new ImageJobWait(10);
  return data?.task_id === task;
};

// A paid output can outlive a failed upload acknowledgement, audit or finish
// RPC. Keep the dispatch observable and only expose a confirmed storage path.
const checkpointImage = async (db:any,job:ImageJobMessage,audit:string,metadata:Record<string,unknown>,path?:string) => {
  const {data:row,error} = await db.from('generations').select('metadata').eq('id',job.id).eq('user_id',job.userId).maybeSingle();
  if (error || row?.metadata?.openaiAuditId !== audit) return;
  const saved = {...row.metadata,...metadata};
  if (path) {
    delete saved.error;
    delete saved.imageStage;
  }
  await db.from('generations').update({metadata:saved,...(path?{status:'completed',url:'',storage_path:path}:{})})
    .eq('id',job.id).eq('user_id',job.userId).eq('status','processing').eq('metadata->>openaiAuditId',audit);
};

/** After dispatch, only query existing task state or inspect storage. Never send another generation request. */
const observeDispatchedJob = async (db:any,job:ImageJobMessage,claim:any) => {
  const {data:row,error} = await db.from('generations').select('status,metadata,image_model,task_id,resolution,prompt').eq('id',job.id).eq('user_id',job.userId).maybeSingle();
  if (error) throw new Error('Saved image state is unavailable.');
  // The job cannot be reclaimed once closed. Record its audit first, then
  // merge only new facts so concurrent gallery changes survive reconciliation.
  const finish = async (success:boolean,receipt:{
    requestId?:string; status?:number; message?:string; metadata?:Record<string,unknown>; path?:string;
  }) => {
    if (claim.audit) await finishAudit(db,claim.audit).finish(success?'completed':'failed',receipt.requestId,receipt.status);
    await rpc(db,'finish_image_job',{
      p_id:job.id,p_claim:claim.claim,p_success:success,p_metadata:receipt.metadata||null,p_storage_path:receipt.path||null,p_error:receipt.message||null,
    });
  };
  if (row?.status==='completed') return finish(true,{requestId:row.task_id || row.metadata?.openaiRequestId,status:200});
  if ((row?.image_model === SEEDREAM_MODEL && row.task_id && isSeedreamEndpoint(row.metadata?.falEndpoint))
    || (row?.image_model === NANO_BANANA_3_MODEL && row.task_id && isNanoBanana3Endpoint(row.metadata?.falEndpoint))) {
    // A gallery row is editable. Never use the service key to read a task
    // merely because a client copied its ID into that row.
    const {data:registered,error:lookup} = await db.from('provider_tasks').select('user_id').eq('provider','fal').eq('task_id',row.task_id).maybeSingle();
    if (lookup) throw new ImageJobWait(10);
    if (!registered || registered.user_id !== job.userId) {
      return finish(false,{message:'The saved fal task could not be authorized. No new request was sent.'});
    }
    const {http,body} = await readFalImageStatus(row.metadata.falEndpoint,row.task_id,process.env.FAL_KEY,job.userId,db);
    if (http !== 200 || body.status === 'RUNNING') throw new ImageJobWait(http !== 200 ? 30 : 5);
    // The completed manifest, including storage_path, is already in the row.
    return finish(body.status === 'SUCCEEDED',{requestId:row.task_id,status:http,message:body.error});
  }
  if (row?.metadata?.generationProvider === 'imagineart' && row.task_id) {
    const apiKey = process.env.IMAGINE_API_KEY?.trim();
    const task = row.task_id;
    const elapsed = Date.now() - new Date(claim.dispatchedAt).getTime();
    if (!apiKey || process.env.IMAGINEART_ENABLED === 'false') {
      if (elapsed < 900_000) throw new ImageJobWait(30);
      return finish(false,{requestId:task,status:503,message:'The saved ImagineArt provider is unavailable. The accepted task ID was retained; no new request was sent.'});
    }
    const {data:registered,error:lookup} = await db.from('provider_tasks').select('user_id').eq('provider','imagineart').eq('task_id',task).maybeSingle();
    if (lookup) throw new ImageJobWait(10);
    if (!registered || registered.user_id !== job.userId) {
      return finish(false,{message:'The saved ImagineArt task could not be authorized. No new request was sent.'});
    }
    const report = await readImagineArtImageStatus(apiKey, task);
    if (report.http !== 200) {
      if (elapsed < 900_000) throw new ImageJobWait(report.retryAfterSeconds || 30);
      return finish(false,{requestId:task,status:report.http,message:report.body.error || 'ImagineArt could not confirm the accepted task. The task ID was retained; no new request was sent.'});
    }
    if (report.body.status === 'RUNNING') {
      if (elapsed >= 900_000) return finish(false,{requestId:task,status:200,message:'ImagineArt did not finish the accepted task in time. The task ID was retained; check provider usage before generating again.'});
      throw new ImageJobWait(5);
    }
    if (report.body.status !== 'SUCCEEDED') {
      return finish(false,{requestId:task,status:200,message:report.body.error || 'ImagineArt image generation failed. The accepted task ID was retained; no new generation was submitted.'});
    }
    let bytes: Buffer;
    try {
      bytes = await downloadImagineArtImage(report.body.output![0]);
    } catch (error) {
      if (error instanceof ImagineArtError && /storage limit|no longer available/i.test(error.message)) {
        return finish(false,{requestId:task,status:200,message:error.message});
      }
      if (elapsed < 900_000) throw new ImageJobWait(10);
      return finish(false,{requestId:task,status:502,message:'ImagineArt completed the task, but its image could not be retrieved. The task ID was retained; no new generation was submitted.'});
    }
    const formats: Array<['png' | 'jpg' | 'webp', string]> = [['png','image/png'],['jpg','image/jpeg'],['webp','image/webp']];
    const matched = formats.find(([extension]) => completeGeneratedImage(bytes, extension));
    if (!matched) return finish(false,{requestId:task,status:200,message:'ImagineArt returned an invalid or unsupported image. The task ID was retained; no new generation was submitted.'});
    const [extension, mime] = matched;
    const storagePath = `openai/${job.userId}/${job.id}.${extension}`;
    const {error:uploadError} = await db.storage.from('media').upload(storagePath, bytes, { contentType: mime, upsert: true });
    if (uploadError) throw new ImageJobWait(10);
    const usage = imagineArtUsageCost(report.body.credits, row.image_model, row.metadata?.imagineArtResolution || row.resolution);
    const existingMetadata = row.metadata || {};
    const completedAt = Date.now();
    const nextMetadata = {
      ...existingMetadata,
      error: null,
      generationProvider: 'imagineart',
      imagineArtRequestId: task,
      imagineArtCredits: report.body.credits ?? null,
      imageStoragePath: storagePath,
      imageOutputBytes: bytes.length,
      imageOutputSize: readImageDimensions(bytes) || undefined,
      imageOutputSha256: imageSha256(bytes),
      generationCompletedAt: completedAt,
      generationStartedAt: existingMetadata.generationStartedAt ?? completedAt,
      generationTime: Math.max(1, Math.round((completedAt - Number(existingMetadata.generationStartedAt ?? completedAt)) / 1000)),
      ...(usage ? { generationCost: usage } : {}),
    };
    const {data:updated,error:saveError} = await db.from('generations').update({ status:'completed', storage_path:storagePath, url:'', metadata:nextMetadata })
      .eq('id',job.id).eq('user_id',job.userId).eq('status','processing').select('id').maybeSingle();
    if (saveError) throw new ImageJobWait(10);
    if (!updated) {
      const {data:latest} = await db.from('generations').select('status').eq('id',job.id).eq('user_id',job.userId).maybeSingle();
      if (latest?.status !== 'completed') throw new ImageJobWait(5);
    } else {
      const {error:usageError} = await db.from('usage_logs').insert({
        user_id: job.userId, action: 'generate', model: row.image_model,
        prompt: String(row.prompt || existingMetadata.imageGenerationPrompt || '').slice(0, 500),
        image_count: 1, estimated_cost: usage?.usd ?? null,
      });
      if (usageError) console.warn('ImagineArt usage could not be recorded.');
    }
    return finish(true,{requestId:task,status:200});
  }
  const elapsed=Date.now()-new Date(claim.dispatchedAt).getTime();
  if (elapsed<330_000) throw new ImageJobWait(Math.max(1,Math.ceil((330_000-elapsed)/1000)));
  const storage=db.storage.from('media');
  const format=row?.metadata?.openaiImageOptions?.outputFormat;
  const preferred=format==='jpeg'?'jpg':['webp','gif','svg'].includes(format)?format:'png';
  for (const extension of new Set([preferred,'png','jpg','webp','gif','svg'])) {
    const path=`openai/${job.userId}/${job.id}.${extension}`;
    const file=await readStoredImage(storage,path,row?.metadata?.imageOutputSha256,true);
    if (file) return finish(true,{
      requestId:row?.metadata?.openaiRequestId,status:200,path,
      metadata:{error:null,imageOutputSize:file.size,imageOutputBytes:file.bytes,imageStoragePath:path,storageRecoveredAt:Date.now()},
    });
  }
  await finish(false,{
    requestId:row?.metadata?.openaiRequestId,
    message:row?.metadata?.error||'The image worker was interrupted. The saved job was retained and generation was not repeated. Check usage before creating another image.',
  });
};

export const runImageJob = async (db:any,job:ImageJobMessage) => {
  if (!job || !/^[a-zA-Z0-9_-]{1,128}$/.test(job.id) || !/^[0-9a-f-]{36}$/i.test(job.userId)) return;
  if ((process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production')) throw new ImageJobWait(60);
  const token=randomUUID();
  const claim=await rpc(db,'claim_image_job',{p_id:job.id,p_user_id:job.userId,p_claim:token});
  if (claim?.action==='stop') return;
  if (claim?.action==='wait') throw new ImageJobWait(Number(claim.retryAfter)||60);
  if (claim?.action==='observe') return observeDispatchedJob(db,job,claim);
  if (claim?.action!=='prepare' || !claim.audit || !claim.payload) throw new Error('Invalid saved image claim.');
  const guard=finishAudit(db,claim.audit);
  if (claim.payload.model !== SEEDREAM_MODEL && claim.payload.model !== NANO_BANANA_3_MODEL && !NATIVE_IMAGE_JOB_MODELS.includes(claim.payload.model)) {
    await guard.finish('rejected');
    await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_metadata:null,p_storage_path:null,
      p_error:'The saved image model is no longer supported. No generation was submitted.'});
    return;
  }
  let dispatched=false;
  let rateLimitDelay=0;
  let status=500,result:any;
  const response={setHeader(){},status(value:number){status=value;return this;},json(value:unknown){result=value;return this;},end(){}} as unknown as VercelResponse;
  try {
    let references;
    try { references=await refreshImageJobReferences(db,claim.payload); }
    catch (error) {
      // A removed reference never becomes available again; end the job instead
      // of re-admitting it on every redelivery.
      if (!(error instanceof MediaAccessError) || error.temporary) throw error;
      // Keep redelivery possible until the admission audit is finalized.
      await guard.finish('rejected');
      await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_metadata:null,p_storage_path:null,
        p_error:'A reference is unavailable or was removed. Attach that image again. No generation was submitted.'});
      return;
    }
    if (claim.payload.provider === 'imagineart') {
      const apiKey = process.env.IMAGINE_API_KEY?.trim();
      if (!apiKey || process.env.IMAGINEART_ENABLED === 'false') {
        await guard.finish('rejected');
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:'The saved ImagineArt provider is unavailable. No generation was submitted.'});
        return;
      }
      const {error:tracking} = await db.from('provider_tasks').select('task_id').limit(0);
      if (tracking) throw new Error('Private task tracking is unavailable.');
      const prompt = normalizeReferencePrompt(claim.payload.prompt, references);
      let request: { model: string; input: Record<string, unknown> };
      try {
        const urls = await Promise.all(references.map(async ref => {
          const url = await providerImageUrl(db, ref.data);
          return url.startsWith('data:') ? await uploadImagineArtDataUrl(apiKey, url) : url;
        }));
        request = buildImagineArtImageRequest({
          model: claim.payload.model, prompt, aspectRatio: claim.payload.aspectRatio, resolution: claim.payload.resolution,
          imageUrls: urls, options: claim.payload.options, seedreamOptions: claim.payload.seedreamOptions, nanoBanana3Options: claim.payload.nanoBanana3Options,
          hasEditRegion: claim.payload.referenceImages.some((ref: any) => ref.editRegion != null),
        });
      } catch (error) {
        await guard.finish('rejected');
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:(error as Error).message || 'A reference could not be prepared for ImagineArt. No generation was submitted.'});
        return;
      }
      const metadata = {
        generationProvider: 'imagineart', providerModel: request.model, imagineArtModel: request.model,
        imagineArtResolution: claim.payload.resolution, imageOperation: claim.payload.imageOperation,
        imageGenerationReferenceIds: references.map(ref => ref.id), imageGenerationPrompt: prompt, generationStartedAt: Date.now(),
      };
      dispatched = await rpc(db,'dispatch_image_job',{p_id:job.id,p_claim:token,p_metadata:metadata}) === true;
      if (!dispatched) throw new ImageJobWait(5);
      let accepted;
      try {
        accepted = await submitImagineArtImage(apiKey, request);
      } catch (error) {
        const status = error instanceof ImagineArtError ? error.status : undefined;
        await guard.finish('failed', null, status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:'Could not confirm the ImagineArt submission. Check provider usage before generating again.'});
        return;
      }
      const task = accepted.id;
      try { await registerProviderTask(db,'imagineart',task,job.userId); }
      catch (error) {
        await guard.finish('failed', task, accepted.status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:{imagineArtRequestId:task},p_error:'The accepted ImagineArt task could not be registered (' + task + '). No new request was sent.'});
        throw error;
      }
      if (!await bindFalTask(db,job,task)) {
        await guard.finish('failed', task, accepted.status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:{imagineArtRequestId:task},p_error:'Could not save the registered ImagineArt task (' + task + '). Contact an administrator before retrying.'});
        return;
      }
      return observeDispatchedJob(db,job,{claim:token,audit:claim.audit,dispatchedAt:Date.now()});
    }
    if (claim.payload.model === SEEDREAM_MODEL) {
      if (claim.payload.provider !== 'fal' || !process.env.FAL_KEY?.trim() || process.env.FAL_ENABLED === 'false') {
        await guard.finish('rejected');
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:'The saved Seedream provider is unavailable. No generation was submitted.'});
        return;
      }
      const {error:tracking} = await db.from('provider_tasks').select('task_id').limit(0);
      if (tracking) throw new Error('Private task tracking is unavailable.');
      const urls = await Promise.all(references.map(ref => providerImageUrl(db,ref.data)));
      const prompt = claim.payload.seedreamOptions?.mode === 'edit' ? normalizeReferencePrompt(claim.payload.prompt,references) : claim.payload.prompt;
      const {endpoint,input} = buildSeedreamRequest(claim.payload.seedreamOptions,prompt,urls);
      const metadata = {generationProvider:'fal',providerModel:endpoint,falEndpoint:endpoint,seedreamOptions:claim.payload.seedreamOptions, imageOperation:claim.payload.imageOperation,imageGenerationReferenceIds:references.map(ref=>ref.id),imageGenerationPrompt:prompt,generationStartedAt:Date.now()};
      dispatched = await rpc(db,'dispatch_image_job',{p_id:job.id,p_claim:token,p_metadata:metadata}) === true;
      if (!dispatched) throw new ImageJobWait(5);
      const response = await fetch('https://queue.fal.run/' + endpoint,{method:'POST',redirect:'error',headers:{Authorization:'Key ' + process.env.FAL_KEY,'Content-Type':'application/json','X-Fal-No-Retry':'1'},body:JSON.stringify(input),signal:AbortSignal.timeout(45_000)});
      const accepted = await response.json().catch(()=>null);
      if (!response.ok || typeof accepted?.request_id !== 'string' || !accepted.request_id || accepted.request_id.length > 200) {
        await guard.finish('failed',null,response.status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_metadata:null,p_storage_path:null,p_error:'Could not confirm the Seedream submission. Check provider usage before generating again.'});
        return;
      }
      const task = accepted.request_id;
      try { await registerProviderTask(db,'fal',task,job.userId); }
      catch (error) {
        // Keep the handle for support, but do not poll an unregistered task.
        await guard.finish('failed',task,response.status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:{falRequestId:task},p_error:'The accepted Seedream task could not be registered (' + task + '). No new request was sent.'});
        throw error;
      }
      if (!await bindFalTask(db,job,task)) {
        await guard.finish('failed',task,response.status);
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:{falRequestId:task},p_error:'Could not save the registered Seedream task (' + task + '). Contact an administrator before retrying.'});
        return;
      }
      return observeDispatchedJob(db,job,{claim:token,audit:claim.audit,dispatchedAt:Date.now()});
    }
    if (claim.payload.model === NANO_BANANA_3_MODEL) {
      if (claim.payload.provider !== 'fal' || !process.env.FAL_KEY?.trim() || process.env.FAL_ENABLED === 'false') {
        await guard.finish('rejected');
        await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:'The saved Nano Banana 3 provider is unavailable. No generation was submitted.'});
        return;
      }
      const {error:tracking} = await db.from('provider_tasks').select('task_id').limit(0);
      if (tracking) throw new Error('Private task tracking is unavailable.');
      const nb3Options = normalizeNanoBanana3Options(claim.payload.nanoBanana3Options, claim.payload);
      const settings = { ...claim.payload, imageModel: NANO_BANANA_3_MODEL, nanoBanana3Options: nb3Options };
      const prepared = prepareNanoBanana3Generation(claim.payload.prompt, references, settings);
      let genPrompt = prepared.prompt;
      let genRefs = prepared.referenceImages;
      let maskImageUrl: string | undefined;
      let imageEditProtection: Record<string, unknown> | undefined;
      if (nb3Options.mode === 'edit') {
        const edit = getSunburstEditIntent(claim.payload.prompt, references, settings);
        if (edit) {
          const editRef = references[edit.sourceIndex];
          if (editRef) {
            const moved = moveEditSourceFirst(genPrompt, genRefs, genRefs.indexOf(editRef));
            genPrompt = moved.prompt;
            genRefs = moved.referenceImages;
          }
          if (!edit.wholeImage) {
            if (!isValidEditRegion(editRef?.editRegion)) {
              await guard.finish('rejected');
              await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:false,p_storage_path:null,p_metadata:null,p_error:'Select a valid Edit area before generating.'});
              return;
            }
            const protectedSource = await readEditSource(db, editRef.data, job.userId);
            maskImageUrl = await buildBinaryEditMask(protectedSource, editRef.editRegion);
            imageEditProtection = {
              version: 1,
              mode: 'region',
              sourceReferenceId: editRef.id,
              sourceSha256: protectedSource.sha256,
              sourceUrl: canonicalMediaUrl(claim.payload.referenceImages[edit.sourceIndex]?.data || editRef.data),
              sourceSize: `${protectedSource.info.width}x${protectedSource.info.height}`,
              region: copyEditRegion(editRef.editRegion),
              pixelRegion: editRegionPixels(editRef.editRegion, protectedSource.info.width, protectedSource.info.height),
              preservedOutsideRegion: true,
            };
          }
        }
      }
      const urls = await Promise.all(genRefs.map(ref => providerImageUrl(db, ref.data)));
      const videoUrl = nb3Options.mode === 'edit' || nb3Options.mode === 'video-to-image'
        ? claim.payload.privateVideoPath
          ? await providerImageUrl(db, await signedMediaUrl(db.storage.from('media'), claim.payload.privateVideoPath))
          : nb3Options.videoUrl.trim() ? await providerImageUrl(db, nb3Options.videoUrl.trim()) : undefined
        : undefined;
      const pdfUrl = nb3Options.mode === 'edit'
        ? claim.payload.privatePdfPath
          ? await providerImageUrl(db, await signedMediaUrl(db.storage.from('media'), claim.payload.privatePdfPath))
          : nb3Options.pdfUrl.trim() ? await providerImageUrl(db, nb3Options.pdfUrl.trim()) : undefined
        : undefined;
      const { endpoint, input } = buildNanoBanana3Request(nb3Options, genPrompt, urls, { maskImageUrl, videoUrl, pdfUrl });
      const metadata = {
        generationProvider: 'fal',
        providerModel: endpoint,
        falEndpoint: endpoint,
        nanoBanana3Options: nb3Options,
        imageOperation: claim.payload.imageOperation,
        imageGenerationReferenceIds: genRefs.map(ref => ref.id),
        imageGenerationPrompt: genPrompt,
        ...(imageEditProtection ? { imageEditProtection } : {}),
        generationStartedAt: Date.now(),
      };
      dispatched = await rpc(db, 'dispatch_image_job', { p_id: job.id, p_claim: token, p_metadata: metadata }) === true;
      if (!dispatched) throw new ImageJobWait(5);
      const falResponse = await fetch('https://queue.fal.run/' + endpoint, {
        method: 'POST', redirect: 'error',
        headers: { Authorization: 'Key ' + process.env.FAL_KEY, 'Content-Type': 'application/json', 'X-Fal-No-Retry': '1' },
        body: JSON.stringify(input), signal: AbortSignal.timeout(45_000),
      });
      const accepted = await falResponse.json().catch(() => null);
      if (!falResponse.ok || typeof accepted?.request_id !== 'string' || !accepted.request_id || accepted.request_id.length > 200) {
        await guard.finish('failed', null, falResponse.status);
        await rpc(db, 'finish_image_job', { p_id: job.id, p_claim: token, p_success: false, p_metadata: null, p_storage_path: null, p_error: 'Could not confirm the Nano Banana 3 submission. Check provider usage before generating again.' });
        return;
      }
      const task = accepted.request_id;
      try { await registerProviderTask(db, 'fal', task, job.userId); }
      catch (error) {
        await guard.finish('failed', task, falResponse.status);
        await rpc(db, 'finish_image_job', { p_id: job.id, p_claim: token, p_success: false, p_storage_path: null, p_metadata: { falRequestId: task }, p_error: 'The accepted Nano Banana 3 task could not be registered (' + task + '). No new request was sent.' });
        throw error;
      }
      if (!await bindFalTask(db,job,task)) {
        await guard.finish('failed', task, falResponse.status);
        await rpc(db, 'finish_image_job', { p_id: job.id, p_claim: token, p_success: false, p_storage_path: null, p_metadata: { falRequestId: task }, p_error: 'Could not save the registered Nano Banana 3 task (' + task + '). Contact an administrator before retrying.' });
        return;
      }
      return observeDispatchedJob(db, job, { claim: token, audit: claim.audit, dispatchedAt: Date.now() });
    }
    await executeOpenAIImage({method:'POST',headers:{},body:{...claim.payload,referenceImages:references}} as VercelRequest,response,{
      user:{id:job.userId},db,guard,
      dispatch:async metadata => {
        const allowed=await rpc(db,'dispatch_image_job',{p_id:job.id,p_claim:token,p_metadata:metadata});
        dispatched=allowed===true;
        return dispatched;
      },
      deferRateLimit:async (seconds,requestId,reason) => {
        const deferred=await guard.defer(job.id,token,seconds,requestId,reason);
        if (deferred) rateLimitDelay=seconds;
        return deferred;
      },
    });
    if (rateLimitDelay || result?.code==='IMAGE_PROVIDER_RATE_STATE_UNKNOWN') throw new ImageJobWait(rateLimitDelay || Number(result.retryAfter) || 60);
    if (result?.code==='IMAGE_STORAGE_STATE_UNKNOWN') {
      await checkpointImage(db,job,claim.audit,result.metadata);
      throw new ImageJobWait(10);
    }
    // The lease ended before dispatch, so no provider request was sent. Leave
    // the job unfinished: claim_image_job reclaims it on redelivery and bounds
    // consecutive preparations that never reach dispatch.
    if (!dispatched && result?.code==='IMAGE_CLAIM_LOST') throw new ImageJobWait(5);
    // As above: an undispatched job stays redeliverable until its audit is final.
    if (!dispatched) await guard.finish('rejected');
    await rpc(db,'finish_image_job',{p_id:job.id,p_claim:token,p_success:status===200,
      p_metadata:result?.metadata||null,p_storage_path:result?.storagePath||null,p_error:status===200?null:result?.error||'Saved image generation failed.'});
  } catch (error) {
    // A redelivery can safely retry preparation if no dispatch was committed.
    // A committed dispatch is observed on redelivery and can never call again.
    if (!dispatched) await guard.finish('rejected').catch(()=>{});
    else if (status===200 && result?.storagePath) await checkpointImage(db,job,claim.audit,result.metadata,result.storagePath);
    throw error;
  }
};
