import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalWorkspace } from './store.mjs';
import { setWorkspace } from './context.mjs';
import { startLocalServer } from './http.mjs';
import { setQueueWake } from './queue.mjs';
import { createMediaUploader } from './uploads.mjs';
import { runImageJob, ImageJobWait } from '../../api/_lib/imageJobRunner.ts';
import { reconcileFalCosts } from '../../api/_lib/falCostChecks.ts';
import openaiText from '../../api/openai-text-generate.ts';
import openrouterText from '../../api/openrouter-text-generate.ts';
import anthropicText from '../../api/anthropic-text-generate.ts';
import geminiGenerate from '../../api/gemini-generate.ts';
import geminiStatus from '../../api/gemini-status.ts';
import openaiImage from '../../api/openai-image-generate.ts';
import openaiEnqueue from '../../api/openai-image-enqueue.ts';
import openaiRecover from '../../api/openai-image-recover.ts';
import falImage from '../../api/fal-image-generate.ts';
import falStatus from '../../api/fal-status.ts';
import { handleFalVideo } from '../../api/fal-h3-video.ts';
import falScale from '../../api/fal-video-scale.ts';
import evolinkGenerate from '../../api/evolink-generate.ts';
import evolinkStatus from '../../api/evolink-status.ts';
import youtube from '../../api/youtube.ts';
import youtubeStatus from '../../api/youtube-status.ts';
import seedanceVideo from '../../api/seedance-video.ts';
import { admitProvider } from '../../api/_lib/providerConfiguration.ts';
import { seedanceProviderError } from '../../src/lib/video/seedanceProviders.ts';

const KEY_NAMES=new Set(['OPENAI_API_KEY','OPENROUTER_API_KEY','ANTHROPIC_API_KEY','GEMINI_API_KEY','YOUTUBE_API_KEY','FAL_KEY','EVOLINK_API_KEY']);
const io=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
const first=await new Promise(resolve=>io.once('line',resolve));
let launch;try{launch=JSON.parse(first);}catch{process.exit(1);}
if(!launch||typeof launch.dataDirectory!=='string'||!path.isAbsolute(launch.dataDirectory))process.exit(1);
// An incomplete list (some saved keys could not be read) only adds or changes keys; "removed" names those the user deleted.
const updateKeys=({keys,incomplete,removed})=>{for(const name of KEY_NAMES){
  const value=keys?.[name];
  if(typeof value==='string'&&value.length<4096&&value.trim())process.env[name]=value.trim();
  else if(!incomplete||removed?.includes(name))delete process.env[name];
}};
process.env.BANANA_RUNTIME='local';
updateKeys(launch);
// The Mac app starts the workspace first and sends the keys when the Keychain answers, which can take minutes.
let vaultPending=launch.keysPending===true;
const workspace=new LocalWorkspace(launch.dataDirectory);setWorkspace(workspace);
const active=new Set();let closing=false;
const wake=()=>{
  // Without its key a queued image would fail for good instead of waiting.
  if(closing||vaultPending||active.size>=2)return;
  for(const job of workspace.pendingJobs()){
    if(active.size>=2)break;if(active.has(job.id)||job.retryAt>Date.now())continue;active.add(job.id);
    runImageJob(workspace.client(true),{id:job.id,userId:job.userId}).catch(error=>{
      // Every failure waits before its next run, or two failing jobs would take both slots
      // on every wake and later images would never start. The dispatch marker is durable: a
      // subsequent run only reconciles and cannot submit the same paid generation twice.
      const latest=workspace.job(job.id);
      if(latest){latest.retryAt=Date.now()+(error instanceof ImageJobWait?error.afterSeconds:60)*1000;workspace.job(job.id,latest);}
    }).finally(()=>active.delete(job.id));
  }
};
setQueueWake(wake);
const routes = {
 'openai-text-generate':openaiText, 'openrouter-text-generate':openrouterText, 'anthropic-text-generate':anthropicText,
 'gemini-generate':geminiGenerate, 'gemini-status':geminiStatus, 'fal-status':falStatus,
 'openai-image-generate':openaiImage, 'openai-image-enqueue':openaiEnqueue, 'openai-image-recover':openaiRecover,
 'fal-image-generate':falImage, 'evolink-status':evolinkStatus, 'youtube':youtube, 'youtube-status':youtubeStatus,
};
const prepareMedia=createMediaUploader(workspace);
// Local references must reach only the provider selected for this model. Read
// settings before *uploading* any bytes, not just before the paid submission.
// Status/recovery GETs use their original task and need no new admission.
function videoRoute(handler, { models, defaultModel, fixedProvider, uploadProvider, seedance = false }) {
 return async (req,res) => {
  if (req.method === 'POST') {
   const model = models ? req.body?.videoModel ?? defaultModel : defaultModel;
   if (models && !models.includes(model)) return res.status(400).json({error:'Unsupported video model for this route.'});
   const provider = await admitProvider(req,res,model,fixedProvider ?? req.body?.provider);
   if (!provider) return;
   if (seedance) {
    const error = seedanceProviderError(provider,req.body);
    if (error) return res.status(400).json({error});
   }
   try { req.body = await prepareMedia(uploadProvider || provider,seedance ? {...req.body,provider} : req.body); }
   catch (error) { return res.status(400).json({error:error.message}); }
  }
  return handler(req,res);
 };
}
const seedanceModels = ['seedance-2.5'];
routes['seedance-video'] = videoRoute(seedanceVideo,{models:seedanceModels,seedance:true});
const prepareFalVideo = body => prepareMedia('fal',body);
routes['fal-h3-video'] = (req,res) => handleFalVideo(req,res,prepareFalVideo);
routes['evolink-generate'] = videoRoute(evolinkGenerate,{models:[...seedanceModels,'minimax-h3','magi-2'],defaultModel:'seedance-2.5',fixedProvider:'evolink'});
// The scaler is a fal preprocessing step for EvoLink Seedance 2.5 edits.
routes['fal-video-scale'] = videoRoute(falScale,{defaultModel:'seedance-2.5',fixedProvider:'evolink',uploadProvider:'fal'});
// Nor can an accepted task be checked yet. An error would end its polling or mark it failed, so it stays running.
for(const name of ['fal-status','evolink-status','fal-h3-video','seedance-video']) {
 const route=routes[name];
 routes[name]=(req,res)=>vaultPending&&req.method==='GET'?res.status(200).json({status:'RUNNING'}):route(req,res);
}
const root=launch.webRoot || path.join(path.dirname(fileURLToPath(import.meta.url)),'web');
const http=await startLocalServer({workspace,root,bootstrap:launch.bootstrap,routes,onWake:wake});
process.env.SUPABASE_URL=http.origin;
process.stdout.write(JSON.stringify({event:'ready',origin:http.origin})+'\n');
const timer=setInterval(wake,5_000);wake();
// The hosted workspace does this from its Cron. Unread costs stay unknown.
const costTimer=setInterval(()=>{if(process.env.FAL_KEY)reconcileFalCosts(workspace.client(true),process.env.FAL_KEY).catch(()=>{});},60_000);
io.on('line',line=>{try{
  const message=JSON.parse(line);
  if(message.action==='keys'){updateKeys(message);if(vaultPending){vaultPending=false;wake();}}
  if(message.action==='shutdown')void shutdown();
}catch{ /* Do not log configuration or credentials. */ }});
const shutdown=async()=>{if(closing)return;closing=true;clearInterval(timer);clearInterval(costTimer);await http.close();workspace.close();process.exit(0);};
io.on('close',()=>void shutdown());process.on('SIGTERM',()=>void shutdown());process.on('SIGINT',()=>void shutdown());
