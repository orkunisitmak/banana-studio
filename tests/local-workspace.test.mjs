import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { createMediaUploader } from '../desktop/server/uploads.mjs';
import { startLocalServer } from '../desktop/server/http.mjs';

const fixture=()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'banana-test-'));return {root,store:new LocalWorkspace(path.join(root,'data')),cleanup(){fs.rmSync(root,{recursive:true,force:true});}};};
test('local records, folders and references persist independently; filters and projections work',async()=>{
  const f=fixture();try {
    const db=f.store.client();const {error}=await db.from('generations').insert([{id:'a',prompt:'One',status:'completed',created_at:1,reference_images:[{personName:'Alex'}]},{id:'b',prompt:'Two',status:'pending',created_at:2}]);assert.equal(error,null);
    let r=await db.from('generations').select('id,prompt').eq('status','completed').single();assert.deepEqual(r.data,{id:'a',prompt:'One'});
    r=await db.from('generations').select('id').order('created_at',{ascending:false}).range(0,0);assert.deepEqual(r.data,[{id:'b'}]);
    assert.equal((await db.from('generations').insert({id:'a'})).error.code,'23505');
    assert.equal((await db.from('generations').update({prompt:'Changed'}).eq('id','a')).error,null);
    const identity=f.store.identity;f.store.close();f.store=new LocalWorkspace(path.join(f.root,'data'));assert.deepEqual(f.store.identity,identity);assert.equal(f.store.get('generations','a').prompt,'Changed');
    if(process.platform!=='win32')assert.equal((fs.statSync(path.join(f.root,'data/workspace.sqlite')).mode&0o777),0o600);
    assert.ok(f.store.execute({table:'profiles',operation:'update',filters:[{column:'id',operator:'eq',value:identity.userId}],value:{role:'other'}},false).error);
    assert.ok(f.store.execute({rpc:'dispatch_image_job',args:{}},false).error);
    assert.ok(f.store.execute({table:'generations',operation:'delete'},false).error);
  } finally {f.store.close();f.cleanup();}
});
test('media paths reject traversal and symlinks; access URLs follow the new local port',async()=>{
  const f=fixture();try {
    for(const value of ['../secret','a/../secret','/absolute','a\\secret','a//b','.hidden',''])assert.throws(()=>f.store.mediaPath(value));
    if(process.platform==='win32')for(const value of ['CON.png','refs/aux','refs/photo.png:secret','refs/photo.','refs/photo '])assert.throws(()=>f.store.mediaPath(value));
    fs.symlinkSync(f.root,path.join(f.store.mediaRoot,'escape'),process.platform==='win32'?'junction':'dir');assert.throws(()=>f.store.mediaPath('escape/file'));
    assert.equal((await f.store.upload('refs/sample.png',Buffer.from('synthetic'))).error,null);
    assert.equal((await f.store.upload('refs/sample.png',Buffer.from('duplicate'))).error.code,'23505');
    f.store.origin='http://127.0.0.1:12345';const old=f.store.mediaUrl('refs/sample.png');f.store.origin='http://127.0.0.1:54321';assert.equal(f.store.materialize({reference:old}).reference,'http://127.0.0.1:54321/storage/v1/object/authenticated/media/refs/sample.png');
    assert.equal(f.store.mediaKey('https://example.com/storage/v1/object/authenticated/media/secret'),null);
  } finally{f.store.close();f.cleanup();}
});
test('a failed temporary write preserves the original media and removes partial bytes', async t => {
  const f=fixture();
  try {
    await f.store.upload('refs/item.png',Buffer.from('first'));
    const file=f.store.mediaPath('refs/item.png'),write=fs.writeFileSync;
    t.mock.method(fs,'writeFileSync',(target,bytes,options)=>{
      write(target,bytes.subarray(0,1),options);
      throw Object.assign(new Error('Synthetic disk full.'),{code:'ENOSPC'});
    },{times:1});
    await assert.rejects(f.store.upload('refs/item.png',Buffer.from('second'),{upsert:true}),{code:'ENOSPC'});
    assert.equal(fs.readFileSync(file,'utf8'),'first');
    assert.deepEqual(fs.readdirSync(path.dirname(file)),['item.png']);
  } finally { f.store.close();f.cleanup(); }
});

test('archive recovery can retry an unreadable file without mistaking it for a missing output', async t => {
  const f=fixture();
  try {
    const storage=f.store.storage(),key=`openai/${f.store.user.id}/saved.png`;
    await f.store.upload(key,Buffer.from('saved bytes'));
    t.mock.method(fs,'readFileSync',()=>{
      throw Object.assign(new Error('Synthetic busy disk.'),{code:'EBUSY'});
    },{times:1});
    assert.equal((await storage.download(key)).error?.statusCode,503);
    assert.equal(await (await storage.download(key)).data.text(),'saved bytes');
    assert.equal((await storage.download('missing.png')).error?.statusCode,404);
  } finally { f.store.close();f.cleanup(); }
});

test('signing requires a regular file and a bad remove batch leaves valid files intact', async () => {
  const f=fixture();
  try {
    const key='refs/item.png',storage=f.store.storage();
    await f.store.upload(key,Buffer.from('keep'));
    assert.deepEqual(f.store.execute({storage:'stat',paths:['refs',key,'missing']}).data,
      [{exists:false},{exists:true},{exists:false}]);
    assert.equal((await storage.createSignedUrl('refs')).error?.statusCode,404);
    const signed=await storage.createSignedUrls(['refs',key]);
    assert.equal(signed.data[0].signedUrl,'');
    assert.equal(signed.data[1].signedUrl,f.store.mediaUrl(key));
    assert.ok(f.store.execute({storage:'remove',paths:[key,'../invalid']}).error);
    await assert.rejects(storage.remove([key,'refs']));
    assert.equal(fs.readFileSync(f.store.mediaPath(key),'utf8'),'keep');
    await storage.remove([key,key]);
    assert.equal((await storage.createSignedUrl(key)).error?.statusCode,404);
  } finally { f.store.close();f.cleanup(); }
});

test('provider uploads reuse unchanged bytes but not replacements with the same size and mtime or a different account', async () => {
  const f=fixture();
  try {
    const key='refs/image.png',url=f.store.mediaUrl(key),file=f.store.mediaPath(key);
    let account='synthetic-a',calls=0;
    const prepare=createMediaUploader(f.store,{getKey:()=>account,falUpload:async image=>{
      const text=await image.text();
      return `https://example.invalid/${text}-${++calls}`;
    }});
    const replace=async text=>{
      await f.store.upload(key,Buffer.from(text),{upsert:true});
      fs.utimesSync(file,1000,1000);
    };
    const upload=async()=> (await prepare('fal',{imageUrls:[url,url]})).imageUrls;
    await replace('one');
    assert.deepEqual(await upload(),Array(2).fill('https://example.invalid/one-1'));
    assert.deepEqual(await upload(),Array(2).fill('https://example.invalid/one-1'));
    await replace('two');
    assert.deepEqual(await upload(),Array(2).fill('https://example.invalid/two-2'));
    account='synthetic-b';
    assert.deepEqual(await upload(),Array(2).fill('https://example.invalid/two-3'));
  } finally { f.store.close();f.cleanup(); }
});

test('replacing media that is open elsewhere waits for it and leaves no temporary copy',async()=>{
  const f=fixture();try {
    assert.equal((await f.store.upload('refs/open.png',Buffer.from('first'))).error,null);
    const file=f.store.mediaPath('refs/open.png');let handle=fs.openSync(file,'r');setTimeout(()=>fs.closeSync(handle),150);
    assert.equal((await f.store.upload('refs/open.png',Buffer.from('second'),{upsert:true})).error,null);
    assert.equal(fs.readFileSync(file,'utf8'),'second');
    assert.deepEqual(fs.readdirSync(path.dirname(file)),['open.png']);
  } finally{f.store.close();f.cleanup();}
});
test('on Windows, media that stays open keeps its bytes and the failed replacement leaves no temporary copy',{skip:process.platform!=='win32'&&'POSIX replaces open files'},async()=>{
  const f=fixture();try {
    assert.equal((await f.store.upload('refs/open.png',Buffer.from('first'))).error,null);
    const file=f.store.mediaPath('refs/open.png'),handle=fs.openSync(file,'r');
    try{await assert.rejects(f.store.upload('refs/open.png',Buffer.from('second'),{upsert:true}),{code:'EPERM'});}finally{fs.closeSync(handle);}
    assert.equal(fs.readFileSync(file,'utf8'),'first');
    assert.deepEqual(fs.readdirSync(path.dirname(file)),['open.png']);
  } finally{f.store.close();f.cleanup();}
});
test('an upload waiting to rename never overwrites media another upload created meanwhile',async()=>{
  const f=fixture(),rename=fs.renameSync;let busy=true;
  fs.renameSync=(from,to)=>{if(busy&&to.endsWith('race.png')){busy=false;throw Object.assign(new Error('Synthetic busy file.'),{code:'EBUSY'});}return rename(from,to);};
  try {
    const waiting=f.store.upload('refs/race.png',Buffer.from('waiting'));
    assert.equal((await f.store.upload('refs/race.png',Buffer.from('winner'))).error,null);
    assert.equal((await waiting).error.code,'23505');
    const file=f.store.mediaPath('refs/race.png');assert.equal(fs.readFileSync(file,'utf8'),'winner');
    assert.deepEqual(fs.readdirSync(path.dirname(file)),['race.png']);
  } finally{fs.renameSync=rename;f.store.close();f.cleanup();}
});
for(const action of ['remove','close'])test(`a pending media replacement cannot outlive ${action}`,async t=>{
  const f=fixture();
  try {
    const key='refs/waiting.png',file=f.store.mediaPath(key);
    await f.store.upload(key,Buffer.from('original'));
    t.mock.method(fs,'renameSync',()=>{
      throw Object.assign(new Error('Synthetic busy file.'),{code:'EBUSY'});
    },{times:1});
    const replacement=f.store.upload(key,Buffer.from('replacement'),{upsert:true});
    if(action==='remove')await f.store.storage().remove([key]);
    else f.store.close();
    assert.deepEqual(fs.readdirSync(path.dirname(file)),action==='remove'?[]:['waiting.png']);
    assert.ok((await replacement).error);
    if(action==='remove')assert.equal(fs.existsSync(file),false);
    else assert.equal(fs.readFileSync(file,'utf8'),'original');
  } finally { if(f.store.db.isOpen)f.store.close();f.cleanup(); }
});

test('Library people, references and templates survive restart with current local preview URLs',async()=>{
 const f=fixture();try{
  f.store.origin='http://127.0.0.1:12001';
  await f.store.upload('refs/library.png',Buffer.from('synthetic-preview'));
  const image=f.store.mediaUrl('refs/library.png');const db=f.store.client();
  assert.equal((await db.from('reference_images').insert({id:'reference',name:'Reference',url:image})).error,null);
  assert.equal((await db.from('saved_people').insert({id:'person',name:'Person',photos:[{url:image}],updated_at:1})).error,null);
  assert.equal((await db.from('templates').insert({id:'template',name:'Template',config:{prompt:'Example @[Reference 1]',referenceImages:[{data:image}]}})).error,null);
  f.store.close();f.store=new LocalWorkspace(path.join(f.root,'data'));f.store.origin='http://127.0.0.1:12002';
  const client=f.store.client();
  assert.equal((await client.from('reference_images').select('*').eq('id','reference').single()).data.url,'http://127.0.0.1:12002/storage/v1/object/authenticated/media/refs/library.png');
  assert.equal((await client.from('saved_people').select('id,cover:photos->0').single()).data.cover.url,f.store.mediaUrl('refs/library.png'));
  assert.equal((await client.from('templates').select('*').single()).data.config.referenceImages[0].data,f.store.mediaUrl('refs/library.png'));
 }finally{f.store.close();f.cleanup();}
});
test('a durable dispatch survives restart and can only be observed, never submitted again',()=>{
  const f=fixture();try {
    const args={p_id:'job-1',p_payload:{prompt:'Synthetic test',displayPrompt:'Synthetic test',referenceImages:[]},p_metadata:{}};
    assert.equal(f.store.workerRpc('enqueue_image_job',args).state,'queued');
    let claim=f.store.workerRpc('claim_image_job',{p_id:'job-1',p_claim:'claim-1'});assert.equal(claim.action,'prepare');
    assert.equal(f.store.workerRpc('dispatch_image_job',{p_id:'job-1',p_claim:'claim-1'}),true);
    f.store.close();f.store=new LocalWorkspace(path.join(f.root,'data'));
    claim=f.store.workerRpc('claim_image_job',{p_id:'job-1',p_claim:'claim-2'});assert.equal(claim.action,'observe');assert.equal(claim.claim,'claim-1');
    assert.equal(f.store.workerRpc('dispatch_image_job',{p_id:'job-1',p_claim:'claim-2'}),false);
    assert.equal(f.store.workerRpc('finish_image_job',{p_id:'job-1',p_claim:'claim-1',p_success:true}),true);
    assert.equal(f.store.workerRpc('claim_image_job',{p_id:'job-1',p_claim:'claim-3'}).action,'stop');
  }finally{f.store.close();f.cleanup();}
});
test('loopback server requires native bootstrap, cookie, exact host and mutation origin',async()=>{
  const f=fixture();let local;try{
    const root=path.join(f.root,'web');fs.mkdirSync(root);fs.writeFileSync(path.join(root,'index.html'),'<html>Synthetic</html>');
    const bootstrap=randomBytes(32).toString('hex');local=await startLocalServer({workspace:f.store,root,bootstrap});
    const base=local.origin;
    assert.equal((await fetch(base+'/api/workspace-config')).status,401);
    assert.equal((await fetch(base+'/local/bootstrap',{redirect:'manual'})).status,401);
    const r=await fetch(base+'/local/bootstrap',{redirect:'manual',headers:{'X-Banana-Bootstrap':bootstrap}});assert.equal(r.status,303);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
    const headers={Cookie:cookie.split(';')[0]};const config=await (await fetch(base+'/api/workspace-config',{headers})).json();assert.equal(config.mode,'local');assert.equal(config.userId,f.store.user.id);assert.ok(!JSON.stringify(config).includes(bootstrap));
    const badHost=await new Promise((resolve,reject)=>{const request=http.get(base+'/',{headers:{...headers,Host:'attacker.example'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);});assert.equal(badHost,403);
    assert.equal((await fetch(base+'/local/query',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await fetch(base+'/local/query',{method:'POST',headers:{...headers,Origin:'https://attacker.example','Content-Type':'application/json'},body:'{}'})).status,403);
    const response=await fetch(base+'/local/query',{method:'POST',headers:{...headers,Origin:base,'Content-Type':'application/json'},body:JSON.stringify({table:'folders',operation:'insert',value:{id:'folder',name:'Example'}})});assert.equal(response.status,200);assert.equal((await response.json()).error,null);
    const page=await fetch(base+'/',{headers});assert.match(page.headers.get('content-security-policy'),/script-src 'self'/);assert.ok(!(await page.text()).includes(bootstrap));
    assert.match(page.headers.get('content-security-policy'),/(?:^|;\s*)connect-src [^;]*\bblob:/);
    await f.store.upload('example.mp4',Buffer.from('0123456789'));const part=await fetch(f.store.mediaUrl('example.mp4'),{headers:{...headers,Range:'bytes=2-4'}});assert.equal(part.status,206);assert.equal(await part.text(),'234');
    for (const [name, type, disposition] of [['sample.svg','image/svg+xml',null],['sample.gif','image/gif',null],['sample.html','application/octet-stream','attachment']]) {
      await f.store.upload(name,Buffer.from('local header fixture'));
      const media=await fetch(f.store.mediaUrl(name),{method:'HEAD',headers});
      assert.equal(media.status,200);assert.equal(media.headers.get('content-type'),type);
      assert.equal(media.headers.get('content-disposition'),disposition);
      assert.equal(media.headers.get('x-content-type-options'),'nosniff');
      assert.match(media.headers.get('content-security-policy'),/(?:^|;\s*)sandbox(?:;|$)/);
      assert.match(media.headers.get('content-security-policy'),/(?:^|;\s*)default-src 'none'(?:;|$)/);
    }
  }finally{if(local)await local.close();f.store.close();f.cleanup();}
});
test('JSON metadata compare-and-swap matches by value like PostgREST jsonb and rejects stale snapshots',async()=>{
  const f=fixture();try{
    const db=f.store.client(true),metadata={falEndpoint:'minimax/h3-max/text-to-video',nested:{b:2,a:[1,{y:1,x:0}]}};
    await db.from('generations').insert({id:'g',type:'video',status:'processing',task_id:'t',metadata});
    const saved=await db.from('generations').update({status:'failed',metadata:{...metadata,error:'x'}}).eq('id','g').eq('status','processing').eq('metadata',JSON.stringify(metadata)).select('id').maybeSingle();
    assert.deepEqual(saved.data,{id:'g'});assert.equal(f.store.get('generations','g').status,'failed');
    assert.equal((await db.from('generations').update({status:'processing'}).eq('id','g').eq('metadata',JSON.stringify(metadata)).select('id').maybeSingle()).data,null);
    assert.equal((await db.from('generations').select('id').eq('metadata',JSON.stringify({error:'x',nested:{a:[1,{x:0,y:1}],b:2},falEndpoint:metadata.falEndpoint}))).data.length,1);
    assert.equal((await db.from('generations').select('id').eq('metadata','{not json')).data.length,0);
    assert.equal((await db.from('generations').select('id').eq('status','"failed"')).data.length,0);
  } finally{f.store.close();f.cleanup();}
});
test('video metadata claims survive a loopback port change without accepting a stale reference', async () => {
  const f=fixture();
  try {
    f.store.origin='http://127.0.0.1:12001';
    const metadata={referenceVideos:[{url:f.store.mediaUrl('refs/one.mp4')}]};
    await f.store.client().from('generations').insert({id:'video',status:'pending',metadata});
    f.store.close();
    f.store=new LocalWorkspace(path.join(f.root,'data'));
    f.store.origin='http://127.0.0.1:12002';
    const db=f.store.client();
    const snapshot=(await db.from('generations').select('metadata').eq('id','video').single()).data.metadata;
    assert.equal(snapshot.referenceVideos[0].url,f.store.mediaUrl('refs/one.mp4'));
    const claim=next=>db.from('generations').update({metadata:next}).eq('id','video')
      .eq('metadata',JSON.stringify(snapshot)).select('id').maybeSingle();
    const newer={referenceVideos:[{url:f.store.mediaUrl('refs/two.mp4')}]};
    assert.deepEqual(await claim(newer),{data:{id:'video'},error:null});
    assert.deepEqual(await claim(metadata),{data:null,error:null});
    assert.deepEqual(f.store.get('generations','video').metadata,newer);
  } finally { f.store.close();f.cleanup(); }
});

test('gallery pages use the selected owner, stable ties and the right cursor for people', async () => {
  const f=fixture();
  try {
    const db=f.store.client(),owner=f.store.user.id;
    await db.from('generations').insert([
      {id:'z',created_at:4},{id:'a',created_at:2,user_id:'other'},
      {id:'c',created_at:2},{id:'b',created_at:2,reference_images:[{personName:'Sam',personId:1}]},
    ]);
    const page=(from,to)=>db.from('generations').select('id').order('created_at',{ascending:false})
      .order('id').range(from,to).eq('user_id',owner);
    assert.deepEqual((await page(0,1)).data,[{id:'z'},{id:'b'}]);
    assert.deepEqual((await page(2,3)).data,[{id:'c'}]);
    assert.deepEqual((await page(3,4)).data,[]);
    // The next page starts below a row that may be gone. An extra filter takes the general path.
    await db.from('generations').insert([{id:'d, "x".(1)',created_at:2},{id:'e',created_at:1}]);
    const below=(id,extra=query=>query)=>extra(db.from('generations').select('id').order('created_at',{ascending:false})
      .order('id').limit(9).eq('user_id',owner).lte('created_at',2)).or(`created_at.lt.2,id.gt."${id.replaceAll('"','\\"')}"`);
    for(const extra of [undefined,query=>query.neq('id','missing')]) {
      assert.deepEqual((await below('bb',extra)).data,[{id:'c'},{id:'d, "x".(1)'},{id:'e'}]);
      assert.deepEqual((await below('d, "x".(1)',extra)).data,[{id:'e'}]);
    }
    await db.from('generations').delete().in('id',['d, "x".(1)','e']);
    const people=after=>db.rpc('get_gallery_search_people',{p_owner_id:owner,p_limit:2,p_after_id:after});
    assert.deepEqual((await people(null)).data,[{id:'b',people:['Sam']},{id:'c',people:[]}]);
    assert.deepEqual((await people('c')).data,[{id:'z',people:[]}]);
    assert.deepEqual((await people('z')).data,[]);
  } finally { f.store.close();f.cleanup(); }
});

test('gallery pages read through the newest-first index, also in a workspace from an older version',async()=>{
  const f=fixture();try {
    const db=f.store.client();
    // Equal creation times cross the page boundary; another owner stays out and a row without a date comes last.
    await db.from('generations').insert([...Array.from({length:9},(_,i)=>({id:'row-'+i,created_at:100-Math.floor(i/4)})),
      {id:'other',user_id:'someone-else',created_at:999},{id:'undated',created_at:null}]);
    f.store.db.exec('DROP INDEX records_newest');
    f.store.close();f.store=new LocalWorkspace(path.join(f.root,'data'));
    const page=(last,count=3)=>{
      let query=f.store.client().from('generations').select('id,created_at').eq('user_id',f.store.user.id);
      if(last)query=query.lte('created_at',last.created_at).or(`created_at.lt.${last.created_at},id.gt."${last.id}"`);
      return query.order('created_at',{ascending:false}).order('id',{ascending:true}).limit(count);
    };
    const prepare=f.store.db.prepare.bind(f.store.db),statements=[];
    f.store.db.prepare=sql=>{if(sql.includes('ORDER BY'))statements.push(sql);return prepare(sql);};
    const first=(await page()).data,second=(await page(first.at(-1))).data,third=(await page(second.at(-1))).data;
    assert.deepEqual([...first,...second,...third].map(row=>row.id),Array.from({length:9},(_,i)=>'row-'+i));
    assert.deepEqual((await page(null,20)).data.map(row=>row.id),[...Array.from({length:9},(_,i)=>'row-'+i),'undated']);
    assert.equal(statements.length,4);
    for(const sql of statements){
      const plan=prepare('EXPLAIN QUERY PLAN '+sql).all(...Array(sql.split('?').length-1).fill(1)).map(step=>step.detail).join('; ');
      assert.match(plan,/INDEX records_newest/);assert.doesNotMatch(plan,/TEMP B-TREE/);
    }
  } finally{f.store.close();f.cleanup();}
});

test('a workspace whose gallery index cannot be built still opens and lists its gallery',async()=>{
  const f=fixture();try {
    f.store.db.exec('DROP INDEX records_newest');
    let config={};for(let i=0;i<1100;i++)config={config};
    f.store.put('templates','deep',{id:'deep',config});
    await f.store.client().from('generations').insert([{id:'older',created_at:1},{id:'newer',created_at:2}]);
    f.store.close();f.store=new LocalWorkspace(path.join(f.root,'data'));
    const {data}=await f.store.client().from('generations').select('id').eq('user_id',f.store.user.id).order('created_at',{ascending:false}).order('id',{ascending:true}).limit(5);
    assert.deepEqual(data.map(row=>row.id),['newer','older']);
  } finally{f.store.close();f.cleanup();}
});

test('idle workers see a new job on the same or another connection and ignore terminal jobs', () => {
  const f=fixture(),other=new LocalWorkspace(path.join(f.root,'data'));
  try {
    assert.deepEqual(f.store.pendingJobs(),[]);
    const enqueue=(store,id)=>store.workerRpc('enqueue_image_job',{p_id:id,p_payload:{id},p_metadata:{}});
    assert.equal(enqueue(other,'remote').state,'queued');
    assert.deepEqual(f.store.pendingJobs().map(job=>job.id),['remote']);
    f.store.workerRpc('claim_image_job',{p_id:'remote',p_claim:'claim'});
    f.store.workerRpc('finish_image_job',{p_id:'remote',p_claim:'claim',p_success:false});
    assert.deepEqual(f.store.pendingJobs(),[]);
    assert.equal(enqueue(f.store,'here').state,'queued');
    assert.deepEqual(f.store.pendingJobs().map(job=>job.id),['here']);
  } finally { other.close();f.store.close();f.cleanup(); }
});

test('a queued job cannot dispatch or write its recovered archive into a different owner’s row',()=>{
  const f=fixture();
  try {
    const store=f.store;
    for(const id of ['before','after']) {
      const args={p_id:id,p_claim:'claim'};
      store.workerRpc('enqueue_image_job',{p_id:id,p_payload:{id},p_metadata:{}});
      assert.equal(store.workerRpc('claim_image_job',{...args,p_user_id:'other'}).action,'stop');
      assert.equal(store.workerRpc('claim_image_job',args).action,'prepare');
      if(id==='after')assert.equal(store.workerRpc('dispatch_image_job',args),true);
      const replacement={id,user_id:'other',status:'pending',metadata:{prompt:'private'}};
      store.put('generations',id,replacement);
      if(id==='before')assert.equal(store.workerRpc('dispatch_image_job',args),false);
      else store.workerRpc('finish_image_job',{...args,p_success:true,p_storage_path:'original/output.png'});
      assert.deepEqual(store.get('generations',id),replacement);
    }
  } finally { f.store.close();f.cleanup(); }
});

test('like SQL, a removed generation is never dispatched and a finished job never changes again',()=>{
  const f=fixture();try {
    const enqueue=id=>f.store.workerRpc('enqueue_image_job',{p_id:id,p_payload:{prompt:'Synthetic test',displayPrompt:'Synthetic test',referenceImages:[]},p_metadata:{}});
    const remove=id=>f.store.execute({table:'generations',operation:'delete',filters:[{column:'id',operator:'eq',value:id}]},false);
    // Removed before the claim: the claim stops and fails the job.
    enqueue('before');remove('before');
    assert.equal(f.store.workerRpc('claim_image_job',{p_id:'before',p_claim:'c1'}).action,'stop');
    assert.equal(f.store.job('before').state,'failed');
    // Removed between claim and dispatch: the dispatch guard refuses it.
    enqueue('between');
    assert.equal(f.store.workerRpc('claim_image_job',{p_id:'between',p_claim:'c2'}).action,'prepare');
    remove('between');
    assert.equal(f.store.workerRpc('dispatch_image_job',{p_id:'between',p_claim:'c2'}),false);
    // Removed after dispatch: the job is still observed, as in SQL.
    enqueue('after');f.store.workerRpc('claim_image_job',{p_id:'after',p_claim:'c3'});
    assert.equal(f.store.workerRpc('dispatch_image_job',{p_id:'after',p_claim:'c3'}),true);
    remove('after');
    assert.equal(f.store.workerRpc('claim_image_job',{p_id:'after',p_claim:'c4'}).action,'observe');
    // A failure never downgrades a completed row, even while the job is not terminal yet.
    enqueue('row');f.store.workerRpc('claim_image_job',{p_id:'row',p_claim:'c5'});f.store.workerRpc('dispatch_image_job',{p_id:'row',p_claim:'c5'});
    f.store.execute({table:'generations',operation:'update',value:{status:'completed',storage_path:'u/row.png'},filters:[{column:'id',operator:'eq',value:'row'}]},false);
    const completed=structuredClone(f.store.get('generations','row'));
    assert.equal(f.store.workerRpc('finish_image_job',{p_id:'row',p_claim:'c5',p_success:false,p_error:'late failure'}),true);
    // The whole row is kept: status, storage path and metadata (no late error).
    assert.deepEqual(f.store.get('generations','row'),completed);
    // A finished job never changes again.
    assert.equal(f.store.workerRpc('finish_image_job',{p_id:'row',p_claim:'c5',p_success:true}),false);
    assert.equal(f.store.job('row').state,'failed');
  }finally{f.store.close();f.cleanup();}
});

test('re-claiming an expired image preparation rejects its previous audit, as Postgres does', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-reclaim-')), store = new LocalWorkspace(directory);
  try {
    const audits = () => store.db.prepare('SELECT payload FROM ledger').all().map(row => JSON.parse(row.payload)).filter(row => row.generationId === 'job').map(row => row.state);
    store.workerRpc('enqueue_image_job', { p_id: 'job', p_metadata: {}, p_payload: { id: 'job' } });
    store.workerRpc('claim_image_job', { p_id: 'job', p_claim: 'first' });
    assert.equal(store.workerRpc('claim_image_job', { p_id: 'job', p_claim: 'early' }).action, 'wait');
    const job = store.job('job'); job.claimedAt = 0; store.job('job', job);
    assert.equal(store.workerRpc('claim_image_job', { p_id: 'job', p_claim: 'second' }).action, 'prepare');
    assert.deepEqual(audits(), ['rejected', 'accepted']);
  } finally { store.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});
