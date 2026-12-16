import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL_ROUTES, PROVIDER_LABELS, resolveProvider } from '../src/lib/providers.ts';
import { resizePixels } from '../src/lib/images/resizePixels.ts';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { createMediaUploader } from '../desktop/server/uploads.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const seedanceCompiled = await build({
  stdin: {
    contents: `
      export { openRouterSeedanceInput, seedanceProviderError } from './src/lib/video/seedanceProviders.ts';
      export { buildFalSeedanceInput } from './src/lib/video/falSeedance25.ts';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const { openRouterSeedanceInput, seedanceProviderError, buildFalSeedanceInput } = await import(`data:text/javascript;base64,${Buffer.from(seedanceCompiled.outputFiles[0].text).toString('base64')}`);
const compiled = await build({entryPoints:[fileURLToPath(new URL('../src/lib/images/imageEditPixels.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {compositeEditPixels} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const costCompiled = await build({entryPoints:[fileURLToPath(new URL('../src/lib/images/imageCostPreview.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {getImageCostPreview} = await import('data:text/javascript;base64,'+Buffer.from(costCompiled.outputFiles[0].text).toString('base64'));

test('every key combination selects only a configured route for the same model',()=>{
  const providers=Object.keys(PROVIDER_LABELS);
  for(let mask=0;mask<2**providers.length;mask++){
    const available=Object.fromEntries(providers.map((provider,index)=>[provider,!!(mask&(1<<index))]));
    for(const [model,routes] of Object.entries(MODEL_ROUTES)){
      const expected=routes.find(provider=>available[provider]);
      if(expected)assert.equal(resolveProvider(model,'auto',available),expected);
      else assert.throws(()=>resolveProvider(model,'auto',available),model === 'codex-text' ? /codex login/ : /key/);
      for(const provider of providers){
        if(routes.includes(provider)&&available[provider])assert.equal(resolveProvider(model,provider,available),provider);
        else assert.throws(()=>resolveProvider(model,provider,available));
      }
    }
  }
  for (const provider of ['auto', 'openai', 'fal', 'openrouter', 'codex']) {
    assert.throws(() => resolveProvider('gpt-image-2.5-sunburst', provider, {openai:true,fal:true,openrouter:true,codex:true}), /Unsupported/);
    assert.throws(() => resolveProvider('seedance-2.0', provider, {openai:true,fal:true,openrouter:true,evolink:true}), /Unsupported/);
  }
  assert.deepEqual(MODEL_ROUTES['gpt-image-2.6-sunburst'], ['fal','openai']);
  assert.deepEqual(MODEL_ROUTES['gemini-nano-banana-3'], ['fal','antigravity']);
  assert.equal(MODEL_ROUTES['gemini-4-hydrogen'].at(-1), 'antigravity');
  assert.equal(MODEL_ROUTES['gemini-4-neon'].at(-1), 'antigravity');
  assert.deepEqual(MODEL_ROUTES['gpt-6.3-astra'], ['fal','evolink','openai','openrouter']);
  assert.deepEqual(MODEL_ROUTES['happy-wan'], ['fal']);
  assert.throws(()=>resolveProvider('__proto__','auto',{fal:true}),/Unsupported/);
  for (const [model,routes] of Object.entries(MODEL_ROUTES)) {
    assert.equal(routes[0],model === 'codex-text' ? 'codex' : model === 'magi-2' ? 'evolink' : 'fal');
    assert.throws(()=>resolveProvider(model,'off',Object.fromEntries(routes.map(route=>[route,true]))),/turned off/);
    if(routes.length>1)assert.throws(()=>resolveProvider(model,undefined,{[routes[1]]:true}),/Auto/, 'default is pinned; only explicit Auto may choose another provider');
  }
});
const request=(extra={})=>({videoModel:'seedance-2.5',mode:'image_to_video',prompt:'Move from @IMAGE_1 to @IMAGE_2.',duration:8,quality:'720p',aspectRatio:'adaptive',generateAudio:true,imageUrls:['https://example.invalid/first.png','https://example.invalid/last.png'],...extra});
test('first and last frames remain distinct in both video providers; reference mode remains separate',()=>{
  const body=request(),fal=buildFalSeedanceInput(body),router=openRouterSeedanceInput({...body,aspectRatio:'16:9'});
  assert.equal(seedanceProviderError('fal',body),undefined);assert.equal(seedanceProviderError('openrouter',{...body,aspectRatio:'16:9'}),undefined);
  assert.equal(fal.endpoint,'bytedance/seedance-2.5/us/image-to-video');
  assert.equal(fal.input.image_url,body.imageUrls[0]);assert.equal(fal.input.end_image_url,body.imageUrls[1]);assert.equal(fal.input.aspect_ratio,'auto');assert.equal(fal.input.duration,'8');
  assert.deepEqual(router.frame_images.map(image=>image.frame_type),['first_frame','last_frame']);assert.equal(router.input_references,undefined);assert.equal(router.provider.allow_fallbacks,false);
  const reference=openRouterSeedanceInput(request({mode:'reference_to_video',aspectRatio:'16:9'}));assert.equal(reference.frame_images,undefined);assert.equal(reference.input_references.length,2);
});
test('provider-specific unsupported operations and values fail before submission',()=>{
  for(const extra of [{quality:'1080p'},{duration:-1},{mode:'video_edit',videoUrls:['https://example.invalid/source.mp4']},{audioUrls:['https://example.invalid/audio.mp3']},{mode:'reference_to_video',aspectRatio:'adaptive'}])assert.ok(seedanceProviderError('openrouter',request(extra)));
  assert.equal(seedanceProviderError('fal',request({duration:-1,quality:'1080p'})),undefined);
  assert.ok(seedanceProviderError('fal',request({imageUrls:Array(3).fill('https://example.invalid/x')})));
  assert.ok(seedanceProviderError('fal',request({duration:31})));
  const edit=buildFalSeedanceInput(request({mode:'video_edit',videoUrls:['https://example.invalid/source.mp4'],prompt:'Edit @VIDEO_1 using @IMAGE_1 and @AUDIO_1.'}));
  assert.equal(edit.input.task,'editing');assert.equal(edit.input.duration,'auto');assert.equal(edit.input.aspect_ratio,'auto');assert.match(edit.input.prompt,/@Video1.*@Image1.*@Audio1/);
});
test('resizing a generated tier cannot change any source pixel outside selected layers',()=>{
  const source=new Uint8Array(12*12*4);for(let i=0;i<source.length;i++)source[i]=i%256;
  const small=new Uint8Array(6*6*4).fill(210),resized=resizePixels(small,6,6,12,12);
  const region={x:.25,y:.25,width:.5,height:.5};
  const result=compositeEditPixels(source,resized,12,12,region);
  for(let y=0;y<12;y++)for(let x=0;x<12;x++)if(x<3||x>=9||y<3||y>=9){const i=(y*12+x)*4;assert.deepEqual(Array.from(result.slice(i,i+4)),Array.from(source.slice(i,i+4)));}
  assert.equal(result[(6*12+6)*4],210);
});
test('native route preferences survive restart and cannot select a foreign model/provider pair',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-routing-'));let store=new LocalWorkspace(directory);
  try{
    const save = (p_model,p_provider,p_expected_user_id = store.user.id) => store.rpc('save_provider_preference',{p_expected_user_id,p_model,p_provider},false);
    assert.equal(save('seedance-2.5','off'),true);
    const detail = store.rpc('get_provider_preferences',{p_include_policy:true},false);
    assert.deepEqual(detail,{preferences:{'seedance-2.5':'off'},personal:{'seedance-2.5':'off'},policy:{},canManage:false});
    assert.equal(save('happy-wan','fal'),true);
    assert.equal(save('happy-wan','auto'),true);
    assert.equal(save('happy-wan','off'),true);
    assert.throws(()=>save('happy-wan','antigravity'));
    assert.throws(()=>save('gpt-image-2.6-sunburst','antigravity'));
    assert.throws(()=>save('happy-wan','evolink'));
    assert.throws(()=>store.rpc('save_workspace_provider_policy',{p_expected_user_id:store.user.id,p_model:'minimax-h3',p_provider:'off'},false));
    assert.throws(()=>save('minimax-h3','openrouter'));
    assert.throws(()=>save('gpt-image-2.5-sunburst','openai'));
    assert.throws(()=>save('__proto__','off'));
    assert.throws(()=>save('seedance-2.5','fal','wrong-account'));
    store.setting('providerRoutes',{...store.rpc('get_provider_preferences',{},false),'anthropic/claude-opus-5.5':'anthropic','gemini-3.8-flash':'gemini','gpt-image-2.5-sunburst':'codex','seedance-2.0':'fal'});
    store.close();store=new LocalWorkspace(directory);
    assert.deepEqual(store.rpc('get_provider_preferences',{},false),{'seedance-2.5':'off','happy-wan':'off','claude-opus-5.5':'anthropic','gemini-4-hydrogen':'gemini'});
    assert.equal(save('gemini-nano-banana-3','antigravity'),true);
    assert.equal(save('gemini-4-hydrogen','antigravity'),true);
    assert.equal(save('gemini-4-neon','antigravity'),true);
    store.close();store=new LocalWorkspace(directory);
    assert.equal(store.rpc('get_provider_preferences',{},false)['gemini-nano-banana-3'],'antigravity');
    assert.equal(store.rpc('get_provider_preferences',{},false)['gemini-4-neon'],'antigravity');
  }finally{store.close();fs.rmSync(directory,{recursive:true,force:true});}
});
test('desktop text preferences normalize existing pins and preserve feature overrides on legacy saves',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-text-routes-')),store=new LocalWorkspace(directory);
  try {
    store.setting('textPreferences',{model:'gpt-6.1-sol',thinkingLevel:'HIGH',reasoningEffort:'high'});
    assert.equal(store.rpc('get_text_model_preferences',{},false).model,'gpt-6.2-sol');
    const args={p_expected_user_id:store.user.id,p_scope:'me',p_model:'gpt-6.2-sol',p_gemini_thinking:'HIGH',p_openai_reasoning:'high'};
    const save = extras => store.rpc('save_text_model_preferences',{...args,...extras},false);
    const featureModels={brainstorm:'gemini-4-hydrogen'};
    assert.deepEqual(save({p_feature_models:featureModels}).featureModels,featureModels);
    assert.deepEqual(save({}).featureModels,featureModels);
    assert.equal(save({p_model:'gemini-4-neon',p_feature_models:{enhance:'gemini-4-neon'}}).model,'gemini-4-neon');
    assert.throws(()=>save({p_feature_models:{variation:'minimax-h3'}}));
    assert.throws(()=>save({p_expected_user_id:'wrong-account'}));
    assert.deepEqual(save({p_feature_models:{}}).featureModels,{});
  } finally {store.close();fs.rmSync(directory,{recursive:true,force:true});}
});
test('desktop keeps Astra overrides and routes separate from shared text settings across saves and restart',()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-astra-'));
  let store=new LocalWorkspace(directory);
  try {
    const readText=()=>store.rpc('get_text_model_preferences',{},false);
    const initial=readText();
    assert.equal(initial.model,'claude-opus-5.5');
    assert.equal(initial.thinkingLevel,'MEDIUM');
    assert.equal(initial.reasoningEffort,'medium');
    assert.deepEqual(initial.featureModels,{});

    const p_expected_user_id=store.user.id;
    const pin=(p_model,p_provider)=>store.rpc('save_provider_preference',{p_expected_user_id,p_model,p_provider},false);
    pin('gpt-6.2-sol','openai');
    pin('gpt-6.3-astra','openrouter');
    assert.throws(()=>pin('gpt-6.3-astra','anthropic'),/Unsupported provider choice/);

    const shared={p_expected_user_id,p_scope:'me',p_model:'gpt-6.2-sol',p_gemini_thinking:'LOW',p_openai_reasoning:'xhigh'};
    const featureModels={enhance:'gpt-6.3-astra',brainstorm:'gemini-4-neon'};
    const expected={...initial,model:'gpt-6.2-sol',thinkingLevel:'LOW',reasoningEffort:'xhigh',featureModels};
    assert.deepEqual(store.rpc('save_text_model_preferences',{...shared,p_feature_models:featureModels},false),expected);
    assert.deepEqual(store.rpc('save_text_model_preferences',shared,false),expected);
    store.close();store=new LocalWorkspace(directory);
    assert.deepEqual(readText(),expected);
    assert.deepEqual(store.rpc('get_provider_preferences',{},false),{'gpt-6.2-sol':'openai','gpt-6.3-astra':'openrouter'});
  } finally {store.close();fs.rmSync(directory,{recursive:true,force:true});}
});
test('OpenRouter local frame uploads use bytes without requiring an EvoLink or fal.ai key',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-router-upload-')),store=new LocalWorkspace(directory);
  try{
    store.origin='http://127.0.0.1:12345';await store.upload('refs/frame.png',Buffer.from('synthetic'));
    const prepare=createMediaUploader(store,{fetchImpl:()=>{throw new Error('Unexpected external upload');}});
    const result=await prepare('openrouter',{imageUrls:[store.mediaUrl('refs/frame.png')]});
    assert.equal(result.imageUrls[0],'data:image/png;base64,'+Buffer.from('synthetic').toString('base64'));
  }finally{store.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('all image cost routes reject invalid counts before showing a billable estimate',()=>{
  for(const imageModel of ['gpt-image-2.6-sunburst','gemini-nano-banana-2.1','gemini-3-pro-image-preview']) {
    for(const count of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) {
      const preview=getImageCostPreview({imageModel,count,resolution:'1K',aspectRatio:'1:1',referenceImages:[]});
      assert.equal(preview.min,null, imageModel+' '+count);
      assert.equal(preview.max,null, imageModel+' '+count);
      assert.equal(preview.basis,'unknown');
      assert.match(preview.label,/valid image count/);
    }
  }
});

test('positive image counts retain provider-specific cost previews',()=>{
  for(const imageModel of ['gpt-image-2.6-sunburst','gemini-nano-banana-2.1','gemini-3-pro-image-preview']) {
    const config={imageModel,count:2,resolution:'1K',aspectRatio:'1:1',referenceImages:[]};
    const preview=getImageCostPreview(config);
    assert.deepEqual(getImageCostPreview({...config,count:0},2),preview);
    if (imageModel === 'gpt-image-2.6-sunburst') {
      assert.equal(preview.label, '$30 / 1M output tokens');
      assert.equal(preview.min, null); assert.equal(preview.max, null);
      continue;
    }
    assert.equal(typeof preview.min,'number');
    assert.ok(preview.min>0,imageModel);
    assert.ok(preview.max>=preview.min,imageModel);
    assert.notEqual(preview.basis,'unknown');
  }
});

test('GPT preview estimates use only history from the selected provider and current model',()=>{
  const config={imageModel:'gpt-image-2.6-sunburst',count:2,resolution:'1K',aspectRatio:'1:1',referenceImages:[]};
  const sample=(id,generationProvider,usd)=>({id,generationProvider,imageModel:config.imageModel,imageRequestedSize:'1024x1024',referenceImages:[],generationCost:{usd,source:'provider_actual'}});
  const direct=sample('direct','openai',.12), fal=sample('fal','fal',.45);
  const old={...sample('archived','openai',.9),imageModel:'gpt-image-2.5-sunburst'};
  const preview=(imageProvider,history)=>getImageCostPreview({...config,imageProvider},2,history);
  assert.equal(preview('openai',[old,fal]).label,'$30 / 1M output tokens');
  assert.equal(preview('fal',[direct]).label,'Usage-based');
  assert.equal(preview('openai',[old,direct,fal]).min,.24);
  assert.equal(preview('fal',[old,direct,fal]).min,.9);
  const agyPreview = getImageCostPreview({ imageModel: 'gemini-nano-banana-3', imageProvider: 'antigravity', count: 1, resolution: '2K', aspectRatio: '16:9', referenceImages: [] });
  assert.equal(agyPreview.label, 'Gemini plan');
  assert.equal(agyPreview.min, 0);
  assert.equal(agyPreview.max, 0);
});

test('a prompt-only Seedance task uses the app mode name on every provider',()=>{
  // The client and EvoLink call this mode text_only; fal serves it at text-to-video.
  for(const provider of ['evolink','fal','openrouter']) {
    assert.equal(seedanceProviderError(provider,{videoModel:'seedance-2.5',mode:'text_only',duration:5,quality:'720p',aspectRatio:'16:9'}),undefined,provider);
  }
  assert.throws(()=>buildFalSeedanceInput({videoModel:'seedance-2.0',mode:'text_only',prompt:'A snowy forest.',duration:5,quality:'720p',aspectRatio:'16:9'}));
  assert.equal(seedanceProviderError('fal',{videoModel:'seedance-2.5',mode:'text',duration:5,quality:'720p',aspectRatio:'16:9'}),'Unsupported video operation.');
});
