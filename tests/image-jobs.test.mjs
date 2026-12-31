import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';

// Packages stay external as absolute URLs so the bundle can load from memory.
const compiled = await build({stdin:{contents:"export * from './api/_lib/imageJobRunner.ts';export {prepareImageJobPayload,ImageJobInputError} from './api/_lib/imageJobPayload.ts';",resolveDir:fileURLToPath(new URL('..',import.meta.url)),loader:'ts'},bundle:true,write:false,format:'esm',platform:'node',
  plugins:[{name:'packages',setup(b){b.onResolve({filter:/^[^./]/},args=>args.path.startsWith('node:')?undefined:{path:import.meta.resolve(args.path),external:true});}}]});
const {runImageJob,ImageJobWait,prepareImageJobPayload,ImageJobInputError} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('a queued image whose reference was removed fails once without dispatch; temporary storage errors stay retryable',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-jobs-')),store=new LocalWorkspace(directory),oldUrl=process.env.SUPABASE_URL,oldEnv=process.env.VERCEL_ENV;
  try{
    store.origin='http://127.0.0.1:12345';process.env.SUPABASE_URL=store.origin;delete process.env.VERCEL_ENV;
    const db=store.client(true),ledger=()=>store.db.prepare('SELECT payload FROM ledger').all().map(r=>JSON.parse(r.payload));
    const enqueue=async(id,key)=>{await store.upload(key,Buffer.from('synthetic'));store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{},p_payload:{id,model:'gpt-image-2.6-sunburst',provider:'openai',prompt:'p',displayPrompt:'p',aspectRatio:'1:1',resolution:'1K',options:{},referenceImages:[{id:'r1',data:store.mediaUrl(key),mimeType:'image/png'}],privateReferencePaths:[key],folderId:null}});};
    await enqueue('gone','refs/gone.png');fs.rmSync(store.mediaPath('refs/gone.png'));
    let closingCalls=0;
    const ordered={...db,rpc:async(name,args)=>{
      if(name==='finish_image_job'){
        closingCalls++;
        assert.deepEqual(ledger().filter(r=>r.generationId==='gone').map(r=>r.state),['rejected'],'audit must be finalized before the job can become terminal');
      }
      return db.rpc(name,args);
    }};
    await runImageJob(ordered,{id:'gone',userId:store.user.id});await runImageJob(ordered,{id:'gone',userId:store.user.id});
    assert.equal(closingCalls,1);
    assert.equal(store.job('gone').state,'failed');assert.equal(store.job('gone').dispatchedAt,undefined);
    assert.equal(store.get('generations','gone').status,'failed');assert.match(store.get('generations','gone').metadata.error,/reference is unavailable or was removed/);
    assert.deepEqual(ledger().filter(r=>r.generationId==='gone').map(r=>r.state),['rejected']);
    await enqueue('busy','refs/busy.png');
    const flaky={...db,storage:{from:()=>({createSignedUrl:async()=>({data:null,error:{statusCode:503,message:'unavailable'}})})}};
    await assert.rejects(runImageJob(flaky,{id:'busy',userId:store.user.id}),error=>error.name==='MediaAccessError'&&error.temporary===true);
    assert.equal(store.job('busy').state,'preparing');assert.equal(store.get('generations','busy').status,'pending');
  }finally{store.close();fs.rmSync(directory,{recursive:true,force:true});if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldEnv!==undefined)process.env.VERCEL_ENV=oldEnv;}
});

test('a queued image rejected before dispatch finalizes its audit before the job closes',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-jobs-')),store=new LocalWorkspace(directory),oldUrl=process.env.SUPABASE_URL,oldEnv=process.env.VERCEL_ENV,oldKey=process.env.OPENAI_API_KEY;
  const warn=console.warn;console.warn=()=>{};
  try{
    store.origin='http://127.0.0.1:12345';process.env.SUPABASE_URL=store.origin;delete process.env.VERCEL_ENV;process.env.OPENAI_API_KEY='synthetic';
    const db=store.client(true),ledger=id=>store.db.prepare('SELECT payload FROM ledger').all().map(r=>JSON.parse(r.payload)).filter(r=>r.generationId===id).map(r=>r.state);
    const enqueue=id=>store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{},p_payload:{id,model:'gpt-image-2.6-sunburst',provider:'openai',prompt:'p',displayPrompt:'p',aspectRatio:'2:1',resolution:'1K',options:{},referenceImages:[],privateReferencePaths:[],folderId:null}});
    enqueue('invalid');
    const ordered={...db,rpc:async(name,args)=>{
      if(name==='finish_image_job')assert.deepEqual(ledger('invalid'),['rejected'],'audit must be finalized before the job can become terminal');
      return db.rpc(name,args);
    }};
    await runImageJob(ordered,{id:'invalid',userId:store.user.id});
    assert.equal(store.job('invalid').state,'failed');
    // While the audit cannot be finalized, the worker reports it and the job stays redeliverable.
    enqueue('interrupted');
    const auditDown={...db,rpc:async(name,args)=>name==='finish_openai_request'?{data:null,error:{message:'connection reset'}}:db.rpc(name,args)};
    await assert.rejects(runImageJob(auditDown,{id:'interrupted',userId:store.user.id}),/finish_openai_request could not be confirmed/);
    assert.equal(store.job('interrupted').state,'preparing');
    assert.deepEqual(ledger('interrupted'),['accepted']);
    // Once audits can be written again, redelivery after the lease ends the job and rejects its new audit.
    const job=store.job('interrupted');job.claimedAt=0;store.job('interrupted',job);
    await runImageJob(db,{id:'interrupted',userId:store.user.id});
    assert.equal(store.job('interrupted').state,'failed');
    assert.equal(ledger('interrupted').at(-1),'rejected');
  }finally{console.warn=warn;store.close();fs.rmSync(directory,{recursive:true,force:true});if(oldUrl===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=oldUrl;if(oldEnv!==undefined)process.env.VERCEL_ENV=oldEnv;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});

// A synthetic workspace with a counted provider; no real key or network is used.
const withJobs = async run => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-jobs-')),store=new LocalWorkspace(directory);
  const saved={url:process.env.SUPABASE_URL,env:process.env.VERCEL_ENV,key:process.env.OPENAI_API_KEY,fetch:globalThis.fetch};
  const provider={calls:0};
  try{
    store.origin='http://127.0.0.1:12345';process.env.SUPABASE_URL=store.origin;delete process.env.VERCEL_ENV;process.env.OPENAI_API_KEY='synthetic-test-key';
    globalThis.fetch=async url=>{
      assert.match(String(url),/^https:\/\/api\.openai\.com\//);provider.calls++;
      return new Response(JSON.stringify({error:{code:'rate_limit_exceeded',message:'Synthetic refusal'}}),{status:429,headers:{'retry-after':'90','x-request-id':'req_synthetic'}});
    };
    const enqueue=id=>store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{},p_payload:{id,model:'gpt-image-2.6-sunburst',provider:'openai',prompt:'p',displayPrompt:'p',aspectRatio:'1:1',resolution:'1K',options:{},referenceImages:[],privateReferencePaths:[],folderId:null}});
    const audits=id=>store.db.prepare('SELECT payload FROM ledger').all().map(r=>JSON.parse(r.payload)).filter(r=>r.generationId===id);
    await run({store,db:store.client(true),provider,enqueue,audits});
  }finally{
    store.close();fs.rmSync(directory,{recursive:true,force:true});globalThis.fetch=saved.fetch;
    for(const [name,value] of [['SUPABASE_URL',saved.url],['VERCEL_ENV',saved.env],['OPENAI_API_KEY',saved.key]]){if(value===undefined)delete process.env[name];else process.env[name]=value;}
  }
};
const expireLease=(store,id)=>{const job=store.job(id);job.claimedAt=0;job.retryAt=0;store.job(id,job);};

const referenceJob=(id,prompt,referenceImages)=>({id,model:'gpt-image-2.6-sunburst',provider:'openai',prompt,aspectRatio:'1:1',resolution:'1K',referenceImages});

test('long Library photo IDs keep their mentions and images from acceptance through the provider request',()=>withJobs(async({store,db})=>{
  const person='11111111-1111-4111-8111-111111111111',prefix=`saved-person:${person}:saved-person:${person}:`;
  const refs=['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaabbbb']
    .map(photo=>({id:prefix+photo,mimeType:'image/png',data:`https://photos.example.test/${photo}.png`})),ids=refs.map(ref=>ref.id);
  assert.equal(ids[0].length,136);
  assert.equal(ids[0].slice(0,128),ids[1].slice(0,128),'shortened IDs would merge the two photos');
  const prompt=`A new scene with @REFERENCE[${encodeURIComponent(ids[0])}] on the left and @REFERENCE[${encodeURIComponent(ids[1])}] on the right.`;
  const {payload,metadata}=await prepareImageJobPayload(referenceJob('library',prompt,refs),db);
  store.workerRpc('enqueue_image_job',{p_id:'library',p_payload:payload,p_metadata:metadata});
  const sent=[];
  globalThis.fetch=async(_url,init)=>{
    sent.push(JSON.parse(init.body));
    return Response.json({data:[{b64_json:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='}],usage:{output_tokens:1}});
  };
  await runImageJob(db,{id:'library',userId:store.user.id});
  const row=store.get('generations','library');
  assert.equal(row.status,'completed');
  assert.deepEqual(row.metadata.imageGenerationReferenceIds,ids);
  assert.deepEqual(row.reference_images.map(ref=>ref.id),ids);
  assert.equal(sent.length,1);
  assert.match(sent[0].prompt,/image 1 on the left and image 2 on the right/);
  assert.deepEqual(sent[0].images.map(image=>image.image_url),refs.map(ref=>ref.data));
}));

test('missing, oversized and repeated reference IDs are refused before an image job exists',()=>withJobs(async({db})=>{
  const ref=id=>({id,mimeType:'image/png',data:'https://photos.example.test/photo.png'});
  for(const refs of [[ref('')],[ref(null)],[ref(3)],[ref('a'.repeat(1025))],[ref('same'),ref('same')]])
    await assert.rejects(prepareImageJobPayload(referenceJob('refused','p',refs),db),ImageJobInputError);
  await prepareImageJobPayload(referenceJob('longest','p',[ref('a'.repeat(1024))]),db);
}));

test('a pre-retirement GPT payload cannot start a new provider request or change its saved model',()=>withJobs(async({store,db,provider,enqueue})=>{
  for(const [index,model] of ['gpt-image-2.5-sunburst','gpt-image-2.6-flare'].entries()){
    const id='archived-'+index;
    enqueue(id);
    const job=store.job(id);job.payload.model=model;store.job(id,job);
    const row=store.get('generations',id);store.put('generations',id,{...row,image_model:model});
    await runImageJob(db,{id,userId:store.user.id});
    assert.equal(store.job(id).state,'failed');
    assert.equal(store.job(id).dispatchedAt,undefined);
    assert.equal(store.get('generations',id).image_model,model);
    assert.equal(provider.calls,0);
  }
}));

test('a claim lost during slow preparation is retried, not failed, and the retries are bounded',()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  enqueue('slow');
  // The lease expired before dispatch, so dispatch_image_job refuses the claim.
  const expired={...db,rpc:async(name,args)=>name==='dispatch_image_job'?{data:false,error:null}:db.rpc(name,args)};
  for(let attempt=1;attempt<=5;attempt++){
    await assert.rejects(runImageJob(expired,{id:'slow',userId:store.user.id}),error=>error instanceof ImageJobWait);
    const job=store.job('slow');
    assert.equal(job.state,'preparing');assert.equal(job.dispatchedAt,undefined);assert.equal(job.prepareAttempts,attempt);
    assert.equal(store.get('generations','slow').status,'pending');
    expireLease(store,'slow');
  }
  assert.ok(audits('slow').every(r=>r.state==='rejected'));
  await runImageJob(expired,{id:'slow',userId:store.user.id});
  assert.equal(store.job('slow').state,'failed');
  assert.equal(store.get('generations','slow').status,'failed');
  assert.match(store.get('generations','slow').metadata.error,/No generation was submitted/);
  await runImageJob(expired,{id:'slow',userId:store.user.id});
  assert.equal(audits('slow').length,5);
  assert.equal(provider.calls,0,'a lost claim must never reach the provider');
  // A dispatch proves preparation can finish, so it resets the bound.
  enqueue('reset');
  for(let attempt=1;attempt<=3;attempt++){
    await assert.rejects(runImageJob(expired,{id:'reset',userId:store.user.id}),error=>error instanceof ImageJobWait);
    expireLease(store,'reset');
  }
  assert.equal(store.workerRpc('claim_image_job',{p_id:'reset',p_claim:'claim-reset'}).action,'prepare');
  assert.equal(store.workerRpc('dispatch_image_job',{p_id:'reset',p_claim:'claim-reset',p_metadata:{}}),true);
  assert.equal(store.job('reset').prepareAttempts,0);
}));

test('a lost dispatch reply cannot overwrite the next worker’s completed claim',()=>withJobs(async({store,db,provider,enqueue})=>{
  const id='stale-dispatch',job={id,userId:store.user.id};
  enqueue(id);
  const stale={...db,rpc:(name,args)=>{
    if(name!=='dispatch_image_job')return db.rpc(name,args);
    expireLease(store,id);
    const next=store.workerRpc('claim_image_job',{p_id:id,p_claim:'next'});
    store.workerRpc('dispatch_image_job',{p_id:id,p_claim:next.claim,p_metadata:{openaiAuditId:next.audit}});
    store.workerRpc('finish_openai_request',{p_id:next.audit,p_outcome:'completed'});
    store.workerRpc('finish_image_job',{p_id:id,p_claim:next.claim,p_success:true,p_storage_path:'saved.png',p_metadata:{openaiRequestId:'next-receipt'}});
    return {error:{message:'dispatch response lost'}};
  }};
  await assert.rejects(runImageJob(stale,job),err=>err instanceof ImageJobWait);
  await runImageJob(db,job);
  const row=store.get('generations',id);
  assert.equal(row.status,'completed');
  assert.equal(row.storage_path,'saved.png');
  assert.equal(row.metadata.openaiRequestId,'next-receipt');
  assert.equal(provider.calls,0);
}));

for(const failure of ['signing','audit','finish','usage','confirmation']) test('native paid output retains its queue receipt and gallery changes despite failed '+failure,()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  const id='native-'+failure,job={id,userId:store.user.id};
  enqueue(id);
  const receipt=store.get('generations',id).metadata.imageQueue;
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  globalThis.fetch=async()=>{
    provider.calls++;
    const row=store.get('generations',id);
    store.put('generations',id,{...row,metadata:{...row.metadata,caption:'Gallery edit'}});
    return Response.json({data:[{b64_json:png}],usage:{output_tokens:1}},{headers:{'x-request-id':'native-receipt'}});
  };
  const unavailable={...db,
    storage:{from:bucket=>{
      const media=db.storage.from(bucket);
      if(failure==='confirmation')return {
        upload:async(...args)=>{await media.upload(...args);return {error:{statusCode:409,message:'Already exists'}};},
        download:async()=>({data:null,error:{statusCode:503,message:'storage offline'}}),
      };
      return failure==='signing'?{...media,createSignedUrl:async()=>({data:null,error:{message:'signing unavailable'}})}:media;
    }},
    from:table=>failure==='usage'&&table==='usage_logs'?{insert:async()=>{throw new Error('usage unavailable');}}:db.from(table),
    rpc:(name,args)=>(failure==='audit'&&name==='finish_openai_request')||(failure==='finish'&&name==='finish_image_job')
      ?{error:{message:'offline'}}:db.rpc(name,args),
  };
  if(failure==='confirmation'){
    await assert.rejects(runImageJob(unavailable,job),err=>err instanceof ImageJobWait);
    assert.equal(store.get('generations',id).status,'processing');
    assert.match(store.get('generations',id).metadata.imageOutputSha256,/^[a-f0-9]{64}$/);
    assert.equal(audits(id)[0].state,'accepted');
    store.job(id,{...store.job(id),dispatchedAt:new Date(0).toISOString()});
  }else if(failure==='audit'||failure==='finish'){
    await assert.rejects(runImageJob(unavailable,job),/could not be confirmed/);
    assert.equal(store.job(id).state,'dispatched');
    assert.equal(store.get('generations',id).status,'completed');
  }else await runImageJob(unavailable,job);
  await runImageJob(db,job);
  await runImageJob(db,job);
  const row=store.get('generations',id),key=`openai/${job.userId}/${id}.png`;
  assert.equal(store.job(id).state,'completed');
  assert.equal(row.status,'completed');
  assert.equal(row.url,'');
  assert.equal(row.storage_path,key);
  assert.deepEqual(fs.readFileSync(store.mediaPath(key)),Buffer.from(png,'base64'));
  assert.deepEqual(row.metadata.imageQueue,receipt);
  assert.equal(row.metadata.caption,'Gallery edit');
  assert.equal(row.metadata.imageStoragePath,key);
  assert.equal(row.metadata.openaiRequestId,'native-receipt');
  assert.equal(row.metadata.imageOutputSize,'1x1');
  if(failure==='usage')assert.match(row.metadata.usageLogError,/could not be recorded/);
  assert.deepEqual(audits(id).map(entry=>[entry.state,entry.providerRequestId]),[['completed','native-receipt']]);
  assert.equal(provider.calls,1);
}));

test('a committed refusal with lost replies stays queued even if its audit cannot be acknowledged',()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  const id='lost-deferral',job={id,userId:store.user.id};
  enqueue(id);
  const lost={...db,rpc:async(name,args)=>{
    if(name==='defer_refused_image_job')await db.rpc(name,args);
    else if(name!=='finish_openai_request')return db.rpc(name,args);
    return {error:{message:'response lost'}};
  }};
  await assert.rejects(runImageJob(lost,job),/finish_openai_request/);
  assert.equal(store.job(id).state,'queued');
  const row=store.get('generations',id);
  assert.equal(row.status,'pending');
  assert.equal(row.metadata.imageQueueWaitReason,'rate');
  assert.deepEqual(audits(id).map(entry=>[entry.state,entry.status]),[['rejected',429]]);
  await assert.rejects(runImageJob(db,job),err=>err instanceof ImageJobWait);
  assert.equal(provider.calls,1);
}));

test('an atomic refusal keeps its queued card when standalone audit writes are offline',()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  const id='deferred';
  enqueue(id);
  const unavailable={...db,rpc:(name,args)=>name==='finish_openai_request'?{error:{message:'offline'}}:db.rpc(name,args)};
  await assert.rejects(runImageJob(unavailable,{id,userId:store.user.id}),err=>err instanceof ImageJobWait&&err.afterSeconds===90);
  assert.equal(store.get('generations',id).status,'pending');
  assert.equal(store.job(id).state,'queued');
  assert.deepEqual(audits(id).map(entry=>[entry.state,entry.status]),[['rejected',429]]);
  assert.equal(provider.calls,1);
}));

for(const stored of [true,false]) test('interrupted storage reconciliation remains observable until its audit is saved: '+stored,()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  const id=stored?'saved-output':'missing-output',job={id,userId:store.user.id};
  enqueue(id);
  const claim=store.workerRpc('claim_image_job',{p_id:id,p_claim:'original'});
  store.workerRpc('dispatch_image_job',{p_id:id,p_claim:claim.claim,p_metadata:{openaiRequestId:'image-receipt',openaiImageOptions:{outputFormat:'gif'}}});
  store.job(id,{...store.job(id),dispatchedAt:new Date(0).toISOString()});
  const key=`openai/${job.userId}/${id}.gif`;
  if(stored)await store.upload(key,Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
  const downloads=[];
  const bucket=db.storage.from('media');
  const offline={...db,rpc:(name,args)=>name==='finish_openai_request'?{error:{message:'offline'}}:db.rpc(name,args),
    storage:{from:()=>({download:path=>{downloads.push(path);return bucket.download(path);}})}};
  await assert.rejects(runImageJob(offline,job),/finish_openai_request/);
  assert.equal(store.job(id).state,'dispatched');
  assert.equal(store.get('generations',id).status,'processing');
  if(stored)assert.deepEqual(downloads,[key]);
  await runImageJob(db,job);
  await runImageJob(db,job);
  const expected=stored?'completed':'failed',row=store.get('generations',id);
  assert.equal(store.job(id).state,expected);
  assert.equal(row.status,expected);
  if(stored){assert.equal(row.storage_path,key);assert.equal(row.metadata.imageOutputSize,'1x1');}
  assert.deepEqual(audits(id).map(entry=>[entry.state,entry.providerRequestId]),[[expected,'image-receipt']]);
  assert.equal(provider.calls,0);
}));

test('a 429 whose deferral was not saved is requeued instead of failed; other dispatched jobs are only observed',()=>withJobs(async({store,db,provider,enqueue,audits})=>{
  enqueue('limited');
  const lost={...db,rpc:async(name,args)=>name==='defer_refused_image_job'?{data:null,error:{message:'connection reset'}}:db.rpc(name,args)};
  await assert.rejects(runImageJob(lost,{id:'limited',userId:store.user.id}),error=>error instanceof ImageJobWait&&error.afterSeconds===90);
  assert.equal(provider.calls,1);
  assert.ok(store.job('limited').dispatchedAt);
  assert.deepEqual(audits('limited').map(r=>[r.state,r.status]),[['rejected',429]]);
  expireLease(store,'limited');
  // Redelivery requeues the refused dispatch rather than waiting to fail it.
  await assert.rejects(runImageJob(db,{id:'limited',userId:store.user.id}),error=>error instanceof ImageJobWait&&error.afterSeconds===60);
  const job=store.job('limited');
  assert.equal(job.state,'queued');assert.equal(job.dispatchedAt,null);assert.equal(job.claim,null);
  assert.equal(store.get('generations','limited').status,'pending');
  assert.equal(provider.calls,1,'requeueing must not call the provider');
  expireLease(store,'limited');
  assert.equal(store.workerRpc('claim_image_job',{p_id:'limited',p_claim:'claim-again'}).action,'prepare');

  // Any other audit outcome means the provider may have billed: observe only.
  for(const [id,outcome,status] of [['accepted','accepted',undefined],['failed','failed',429],['plain-reject','rejected',null]]){
    enqueue(id);
    const claim=store.workerRpc('claim_image_job',{p_id:id,p_claim:'claim-'+id});
    assert.equal(store.workerRpc('dispatch_image_job',{p_id:id,p_claim:'claim-'+id,p_metadata:{}}),true);
    if(outcome!=='accepted')store.workerRpc('finish_openai_request',{p_id:claim.audit,p_outcome:outcome,p_provider_status:status});
    assert.equal(store.workerRpc('claim_image_job',{p_id:id,p_claim:'other-'+id}).action,'observe');
    assert.ok(store.job(id).dispatchedAt);
  }
}));

for (const mode of ['text-to-image','edit','layerize']) test('durable Seedream ' + mode + ' preserves the accepted task on redelivery', () => withJobs(async ({store,db}) => {
  const id = 'seedream-' + mode, task = 'req-' + mode;
  const images = mode === 'text-to-image' ? [] : (mode === 'edit' ? ['source','donor'] : ['source']).map(id => ({id,data:'https://refs.example.invalid/' + id + '.png',mimeType:'image/png'}));
  const prompt = mode === 'layerize' ? '' : mode === 'edit' ? 'Copy @REFERENCE[donor] onto @REFERENCE[source].' : 'Illustrate a valley.';
  const oldKey=process.env.FAL_KEY,oldAdmin=process.env.FAL_ADMIN_KEY;
  process.env.FAL_KEY='offline';delete process.env.FAL_ADMIN_KEY;
  const seedreamOptions={mode,numImages:2};
  store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{seedreamOptions},p_payload:{id,model:'seedream-5.5',provider:'fal',seedreamOptions,displayPrompt:prompt,prompt,aspectRatio:'1:1',resolution:'1K',referenceImages:images,privateReferencePaths:images.map(()=>null)}});
  let submissions=0,reads=0;
  const sample={url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='};
  globalThis.fetch=async (url,init)=>{
    if (init?.method==='POST') {
      submissions++;
      assert.equal(url,'https://queue.fal.run/bytedance/seedream/v5.5/'+mode);
      const input=JSON.parse(init.body);
      if(mode==='edit'){ assert.deepEqual(input.image_urls,images.map(ref=>ref.data));assert.equal(input.prompt,'Copy image 2 onto image 1.'); }
      if(mode==='layerize'){assert.equal(input.image_url,images[0].data);assert.equal(input.prompt,'');}
      return Response.json({request_id:task});
    }
    assert.match(url,new RegExp('/bytedance/seedream/requests/'+task+'(?:/status)?$'));
    if(url.endsWith('/status')) return Response.json({status:++reads===1?'IN_QUEUE':'COMPLETED'});
    return Response.json({images:[sample,sample],...(mode==='layerize'?{layers:[0,1].map(z_index=>({z_index,image:sample}))}:{})});
  };
  try {
    const job={id,userId:store.user.id};
    await assert.rejects(runImageJob(db,job),err=>err instanceof ImageJobWait);
    assert.equal(store.get('generations',id).task_id,task);
    await runImageJob(db,job); await runImageJob(db,job);
    const row=store.get('generations',id);
    assert.equal(submissions,1);assert.equal(row.status,'completed');assert.equal(row.metadata.generationProvider,'fal');
    assert.equal(row.metadata.seedreamResult.images.length,2);assert.doesNotMatch(JSON.stringify(row.metadata.seedreamResult),/data:image|token=/);
    assert.ok(fs.existsSync(store.mediaPath(row.storage_path)));
    if(mode==='layerize')assert.equal(row.metadata.seedreamResult.layers[1].image.url,row.metadata.seedreamResult.images[1].url);
  } finally {for (const [k,v] of [['FAL_KEY',oldKey],['FAL_ADMIN_KEY',oldAdmin]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
}));

const withFal = async (t, respond) => {
  const saved={FAL_KEY:process.env.FAL_KEY,FAL_ADMIN_KEY:process.env.FAL_ADMIN_KEY,FAL_ENABLED:process.env.FAL_ENABLED};
  t.after(()=>{for(const [name,value] of Object.entries(saved)){if(value===undefined)delete process.env[name];else process.env[name]=value;}});
  process.env.FAL_KEY='offline';delete process.env.FAL_ADMIN_KEY;delete process.env.FAL_ENABLED;
  t.mock.method(console,'warn',()=>{});
  globalThis.fetch=respond;
};
const flat = async (width,height) => (await import('sharp')).default({create:{width,height,channels:3,background:'#a33'}}).png().toBuffer();

test('a Nano Banana 3 area edit asks for the source canvas; an output that cannot be merged ends the job once',t=>withJobs(async({store,db})=>{
  const sent=[];
  let output=await flat(64,36);
  await withFal(t,async(url,init)=>{
    if(init?.method==='POST'){sent.push(JSON.parse(init.body));return Response.json({request_id:'edit-'+sent.length});}
    if(String(url).endsWith('/status'))return Response.json({status:'COMPLETED'});
    return Response.json({images:[{url:'data:image/png;base64,'+output.toString('base64')}]});
  });
  const key=store.user.id+'/source.png';
  await store.upload(key,await flat(64,36));
  const edit=async id=>{
    const nanoBanana3Options={mode:'edit',aspectRatio:'1:1',resolution:'1K'};
    const ref={id:'r1',data:store.mediaUrl(key),mimeType:'image/png',isEditSource:true,editRegion:{x:.25,y:.25,width:.5,height:.5}};
    store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{nanoBanana3Options},p_payload:{id,model:'gemini-nano-banana-3',provider:'fal',nanoBanana3Options,imageOperation:'edit',prompt:'Make the sign blue',displayPrompt:'Make the sign blue',aspectRatio:'16:9',resolution:'1K',referenceImages:[ref],privateReferencePaths:[key]}});
    for(let delivery=0;delivery<2;delivery++)await runImageJob(db,{id,userId:store.user.id});
    return store.get('generations',id);
  };
  assert.equal((await edit('merged')).status,'completed');
  output=await flat(64,64);
  const failed=await edit('wrong-canvas');
  assert.equal(failed.status,'failed');
  assert.match(failed.metadata.error,/different canvas size/);
  assert.equal(store.job('wrong-canvas').state,'failed');
  assert.deepEqual(sent.map(input=>input.aspect_ratio),['auto','auto']);
  assert.equal(store.all('usage_logs').length,2);
}));

test('a discarded protected edit on the native route says why',t=>withJobs(async({store,db})=>{
  // The hosted route forwards HTTPS references only.
  store.origin=process.env.SUPABASE_URL='https://workspace.example.invalid';
  const output=await flat(512,512);
  await withFal(t,async()=>Response.json({images:[{url:'data:image/png;base64,'+output.toString('base64')}]},{headers:{'x-fal-request-id':'fal-1'}}));
  const key=store.user.id+'/source.png';
  await store.upload(key,await flat(1280,720));
  const ref={id:'r1',data:store.mediaUrl(key),mimeType:'image/png',isEditSource:true,editRegion:{x:.25,y:.25,width:.5,height:.5}};
  store.workerRpc('enqueue_image_job',{p_id:'native',p_metadata:{},p_payload:{id:'native',model:'gpt-image-2.6-sunburst',provider:'fal',imageOperation:'edit',prompt:'Make the sign blue',displayPrompt:'Make the sign blue',aspectRatio:'16:9',resolution:'1K',options:{},referenceImages:[ref],privateReferencePaths:[key]}});
  await runImageJob(db,{id:'native',userId:store.user.id});
  assert.match(store.get('generations','native').metadata.error,/different canvas size.*not saved/);
}));

test('Seedream Layerize resolves its image mention before the request',t=>withJobs(async({store,db})=>{
  let input;
  await withFal(t,async(_url,init)=>init?.method==='POST'?(input=JSON.parse(init.body),Response.json({request_id:'layers'})):Response.json({status:'IN_PROGRESS'}));
  const seedreamOptions={mode:'layerize'},ref={id:'abc',data:'https://refs.example.invalid/a.png',mimeType:'image/png'};
  store.workerRpc('enqueue_image_job',{p_id:'layers',p_metadata:{seedreamOptions},p_payload:{id:'layers',model:'seedream-5.5',provider:'fal',seedreamOptions,prompt:'Separate the car in @REFERENCE[abc]',displayPrompt:'x',aspectRatio:'1:1',resolution:'1K',referenceImages:[ref],privateReferencePaths:[null]}});
  await assert.rejects(runImageJob(db,{id:'layers',userId:store.user.id}),ImageJobWait);
  assert.equal(input.prompt,'Separate the car in image 1');
  assert.equal(store.get('generations','layers').metadata.imageGenerationPrompt,input.prompt);
}));

for(const model of ['seedream-5.5','gemini-nano-banana-3']) test(model+' recovers a paid task when both binding acknowledgements are lost',()=>withJobs(async({store,db,audits})=>{
  const id='lost-binding',job={id,userId:store.user.id},task='accepted-image';
  const options=model==='seedream-5.5'?{seedreamOptions:{mode:'text-to-image'}}:{nanoBanana3Options:{mode:'generate'}};
  store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:options,p_payload:{id,model,provider:'fal',...options,prompt:'A meadow',displayPrompt:'A meadow',aspectRatio:'1:1',resolution:'1K',referenceImages:[],privateReferencePaths:[]}});
  const execute=store.execute.bind(store);
  store.execute=(plan,trusted)=>{
    const result=execute(plan,trusted);
    if(plan.table==='generations'&&plan.operation==='update'&&plan.value.task_id===task)return {data:null,error:{message:'response lost'}};
    return result;
  };
  const saved={FAL_KEY:process.env.FAL_KEY,FAL_ADMIN_KEY:process.env.FAL_ADMIN_KEY,FAL_ENABLED:process.env.FAL_ENABLED};
  process.env.FAL_KEY='offline';delete process.env.FAL_ADMIN_KEY;delete process.env.FAL_ENABLED;
  let submissions=0,polls=0;
  globalThis.fetch=async(url,init)=>{
    if(init?.method==='POST'){submissions++;return Response.json({request_id:task});}
    assert.ok(String(url).includes('/requests/'+task));
    if(String(url).endsWith('/status'))return Response.json({status:++polls===1?'IN_PROGRESS':'COMPLETED'});
    return Response.json({images:[{url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='}]});
  };
  try{
    await assert.rejects(runImageJob(db,job),err=>err instanceof ImageJobWait);
    assert.equal(store.job(id).state,'dispatched');
    assert.equal(store.get('generations',id).task_id,task);
    await runImageJob(db,job);
    await runImageJob(db,job);
    const row=store.get('generations',id);
    assert.equal(row.status,'completed');
    assert.equal(row.metadata.falRequestId,task);
    assert.ok(fs.existsSync(store.mediaPath(row.storage_path)));
    assert.deepEqual(audits(id).map(entry=>[entry.state,entry.providerRequestId]),[['completed',task]]);
    assert.equal(submissions,1);
  }finally{for(const [name,value] of Object.entries(saved)){if(value===undefined)delete process.env[name];else process.env[name]=value;}}
}));

test('unusable completed Seedream results end the saved job without resubmission; CDN failures remain retryable',()=>withJobs(async({store,db,audits})=>{
  const key=process.env.FAL_KEY;process.env.FAL_KEY='offline';
  try {
    for (const failure of ['malformed','oversize']) {
      const id='unusable-'+failure,task='paid-'+failure,seedreamOptions={mode:'text-to-image'};
      store.workerRpc('enqueue_image_job',{p_id:id,p_metadata:{seedreamOptions},p_payload:{id,model:'seedream-5.5',provider:'fal',seedreamOptions,prompt:'Paint a tree.',displayPrompt:'Paint a tree.',aspectRatio:'1:1',resolution:'1K',referenceImages:[],privateReferencePaths:[]}});
      let submissions=0, attempts=0, requests=0;
      globalThis.fetch=async(url,init)=>{
        requests++;
        if(init?.method==='POST'){submissions++;return Response.json({request_id:task});}
        if(String(url).endsWith('/status'))return Response.json({status:'COMPLETED'});
        if(String(url).endsWith('/'+task))return Response.json({images:[{url:'https://fal.media/result.png'}]});
        assert.equal(String(url),'https://fal.media/result.png');
        if (++attempts === 1) return new Response('temporarily unavailable',{status:503});
        return new Response('not-an-image',{headers:failure==='oversize'?{'Content-Length':String(48*1024*1024+1)}:{}});
      };
      const job={id,userId:store.user.id};
      await assert.rejects(runImageJob(db,job),/Could not retrieve/);
      assert.equal(store.get('generations',id).status,'processing');
      await runImageJob(db,job);
      const row=store.get('generations',id),before=requests;
      assert.equal(row.status,'failed');assert.equal(row.task_id,task);assert.match(row.metadata.error,failure==='oversize'?/storage limit/:/expected raster/);
      assert.deepEqual(audits(id).map(({state,providerRequestId})=>[state,providerRequestId]),[['failed',task]]);
      await runImageJob(db,job);assert.equal(requests,before);assert.equal(submissions,1);
    }
  } finally {if(key===undefined)delete process.env.FAL_KEY;else process.env.FAL_KEY=key;}
}));
