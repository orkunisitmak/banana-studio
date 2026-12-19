import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectWindowsAuthenticode } from '../shared/windowsAuthenticode.mjs';
import {
 DEFAULT_REPOSITORY, MAX_UPDATE_ARCHIVE_BYTES, WINDOWS_UPDATE_MANIFEST, WINDOWS_UPDATE_SIGNATURE,
 compareVersions, sha256, verifyAuthenticodeReport, verifyUpdateArchive, verifyUpdateManifest,
} from '../shared/updateManifest.mjs';

const fail=message=>{throw new Error(message);};
const semverPattern=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const MAX_MANIFEST_BYTES=64*1024;
const MAX_SIGNATURE_BYTES=1024;

export function readInstalledRelease(appDirectory) {
 const file=path.join(appDirectory,'release.json');
 if(!fs.existsSync(file))return {version:null,sequence:0,sourceCommit:null,distribution:null};
 let release;try{release=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return fail('Installed release metadata is invalid.');}
 if(!release||typeof release!=='object'||typeof release.version!=='string'||!semverPattern.test(release.version))fail('Installed release metadata is invalid.');
 const sequence=Number.isSafeInteger(release.updateSequence)&&release.updateSequence>=0?release.updateSequence:0;
 return {version:release.version,sequence,sourceCommit:typeof release.sourceCommit==='string'?release.sourceCommit:null,distribution:typeof release.distribution==='string'?release.distribution:null};
}

export function readUpdateState(dataDirectory) {
 const file=path.join(dataDirectory,'update-state.json');
 if(!fs.existsSync(file))return {sequence:0,version:'0.0.0',archiveSha256:null};
 let state;try{state=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return fail('Update state is invalid.');}
 if(!state||typeof state!=='object'||Array.isArray(state)||!Number.isSafeInteger(state.sequence)||state.sequence<0||typeof state.version!=='string'||!semverPattern.test(state.version))return fail('Update state is invalid.');
 if(state.archiveSha256!==null&&state.archiveSha256!==undefined&&!/^[a-f0-9]{64}$/.test(state.archiveSha256))fail('Update state is invalid.');
 return {sequence:state.sequence,version:state.version,archiveSha256:state.archiveSha256||null};
}

const writeUpdateState=(dataDirectory,state)=>{
 fs.mkdirSync(dataDirectory,{recursive:true});
 const file=path.join(dataDirectory,'update-state.json'),temporary=file+'.tmp';
 fs.writeFileSync(temporary,JSON.stringify(state,null,2)+'\n');
 fs.renameSync(temporary,file);
};

export function checkUpdatePolicy(manifest,{currentVersion,currentSequence=0,state={sequence:0,version:'0.0.0'},now=Date.now()}) {
 if(typeof currentVersion!=='string'||!semverPattern.test(currentVersion)||!Number.isSafeInteger(currentSequence)||currentSequence<0||!Number.isFinite(now))fail('Installed version metadata is invalid.');
 if(!state||!Number.isSafeInteger(state.sequence)||state.sequence<0||typeof state.version!=='string'||!semverPattern.test(state.version))return fail('Update state is invalid.');
 if(!manifest||typeof manifest.expiresAt!=='string'||!Number.isFinite(Date.parse(manifest.expiresAt))||now>Date.parse(manifest.expiresAt))return fail('Update manifest expired.');
 if(compareVersions(currentVersion,manifest.minimumVersion)<0)fail('This update requires a manual download from GitHub Releases.');
 if(compareVersions(manifest.version,currentVersion)<0||compareVersions(manifest.version,state.version)<0)fail('Update rollback rejected.');
 if(manifest.sequence<currentSequence||manifest.sequence<state.sequence)fail('Update rollback rejected.');
 if(compareVersions(manifest.version,currentVersion)===0)return {status:'up-to-date'};
 return {status:'update-available'};
}

export function evaluateUpdateMetadata({manifestBytes,signature,publicKey,currentVersion,currentSequence=0,state,now=Date.now(),repository=DEFAULT_REPOSITORY}) {
 const manifest=verifyUpdateManifest({manifestBytes,signature,publicKey,currentVersion,currentSequence,now,repository,requireNewer:false});
 const policy=checkUpdatePolicy(manifest,{currentVersion,currentSequence,state,now});
 return {manifest,policy};
}

const fetchLimited=async(fetchImpl,url,limit,{httpsOnly=true}={})=>{
 if(typeof url!=='string'||!url||(httpsOnly&&!url.startsWith('https://')))fail('Update URL is invalid.');
 let response;
 try{response=await fetchImpl(url,{redirect:'follow'});}catch{return fail('Update server could not be reached.');}
 if(!response||response.ok!==true||response.status!==200)fail('Update metadata could not be downloaded.');
 let bytes;
 try{bytes=Buffer.from(await response.arrayBuffer());}catch{return fail('Update download failed.');}
 if(bytes.length<1||bytes.length>limit)fail('Update download size is invalid.');
 return bytes;
};

const inspectScriptPath=()=>{
 const candidates=[path.join(import.meta.dirname,'windows-authenticode.ps1'),path.resolve(import.meta.dirname,'../../scripts/windows-authenticode.ps1')];
 const found=candidates.find(candidate=>fs.existsSync(candidate));
 if(!found)return fail('The Authenticode inspector is missing.');
 return found;
};
const findExecutableRoot=directory=>{
 for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
  if(entry.isSymbolicLink())continue;
  const candidate=path.join(directory,entry.name);
  if(entry.isDirectory()){const found=findExecutableRoot(candidate);if(found)return found;}
  else if(entry.name==='BananaStudio.exe')return directory;
 }
 return null;
};

export async function extractAndVerifyWindowsUpdate({archiveBytes,manifest,dataDirectory}) {
 if(process.platform!=='win32')return fail('Verified Windows updates can only be extracted on Windows.');
 const destination=path.join(dataDirectory,'updates',manifest.version);
 fs.rmSync(destination,{recursive:true,force:true});
 fs.mkdirSync(destination,{recursive:true});
 const archive=path.join(destination,'update.zip');
 fs.writeFileSync(archive,archiveBytes);
 let extracted=false,lastError;
 for(const executable of ['pwsh','powershell.exe','powershell']){
  try{
   execFileSync(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',`$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath '${archive.replace(/'/g,"''")}' -DestinationPath '${destination.replace(/'/g,"''")}' -Force`],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});
   extracted=true;break;
  }catch(error){lastError=error;}
 }
 try{
  if(!extracted)fail('The update archive could not be extracted.');
  fs.rmSync(archive,{force:true});
  const appRoot=findExecutableRoot(destination);if(!appRoot)fail('The update archive does not contain BananaStudio.exe.');
  const release=readInstalledRelease(appRoot);
  if(release.version!==manifest.version||release.sequence!==manifest.sequence||release.sourceCommit!==manifest.sourceCommit||release.distribution!=='signed-release')fail('The update payload metadata does not match the signed manifest.');
  const files=manifest.artifact.authenticode.files.map(file=>file.name);
  const report=inspectWindowsAuthenticode(appRoot,files,{scriptPath:inspectScriptPath()});
  verifyAuthenticodeReport(report,manifest.artifact.authenticode);
  return {folder:appRoot,archive};
 }catch(error){
  fs.rmSync(destination,{recursive:true,force:true});
  throw error;
 }
}

export async function downloadAndVerifyUpdate({manifest,currentVersion,currentSequence=0,state,dataDirectory,publicKey,fetchImpl=globalThis.fetch,now=Date.now(),extractImpl=extractAndVerifyWindowsUpdate}) {
 const policy=checkUpdatePolicy(manifest,{currentVersion,currentSequence,state,now});
 if(policy.status==='up-to-date')return {status:'up-to-date',version:manifest.version,sequence:manifest.sequence,expiresAt:manifest.expiresAt};
 const archiveBytes=await fetchLimited(fetchImpl,manifest.artifact.url,MAX_UPDATE_ARCHIVE_BYTES);
 verifyUpdateArchive({archiveBytes,manifest});
 if(manifest.artifact.authenticode.publisherName.length<1)fail('Update publisher verification failed.');
 const extracted=await extractImpl({archiveBytes,manifest,dataDirectory});
 writeUpdateState(dataDirectory,{sequence:manifest.sequence,version:manifest.version,archiveSha256:sha256(archiveBytes),verifiedAt:new Date(now).toISOString()});
 return {
  status:'downloaded',version:manifest.version,sequence:manifest.sequence,folder:extracted.folder,
  publisher:manifest.artifact.authenticode.publisher,publisherName:manifest.artifact.authenticode.publisherName,
  archiveSha256:sha256(archiveBytes),expiresAt:manifest.expiresAt,
 };
}

export async function checkForWindowsUpdate({installed,state,publicKey,manifestUrl,signatureUrl,fetchImpl=globalThis.fetch,now=Date.now(),repository=DEFAULT_REPOSITORY,httpsOnly=true}) {
 const manifestBytes=await fetchLimited(fetchImpl,manifestUrl,MAX_MANIFEST_BYTES,{httpsOnly});
 const signatureBytes=await fetchLimited(fetchImpl,signatureUrl,MAX_SIGNATURE_BYTES,{httpsOnly});
 const {manifest,policy}=evaluateUpdateMetadata({manifestBytes,signature:signatureBytes.toString('utf8'),publicKey,currentVersion:installed.version,currentSequence:installed.sequence,state,now,repository});
 if(policy.status==='up-to-date')return {status:'up-to-date',version:manifest.version,sequence:manifest.sequence,expiresAt:manifest.expiresAt};
 return {
  status:'update-available',manifest,version:manifest.version,sequence:manifest.sequence,
  publisher:manifest.artifact.authenticode.publisher,publisherName:manifest.artifact.authenticode.publisherName,
  expiresAt:manifest.expiresAt,releaseUrl:manifest.releaseUrl,
 };
}

export const defaultUpdateUrls=repository=>({
 manifestUrl:`https://github.com/${repository}/releases/latest/download/${WINDOWS_UPDATE_MANIFEST}`,
 signatureUrl:`https://github.com/${repository}/releases/latest/download/${WINDOWS_UPDATE_SIGNATURE}`,
});

const loadPublicKey=()=>{
 const candidates=[path.join(import.meta.dirname,'update-public-key.txt'),path.resolve(import.meta.dirname,'../../desktop/windows/Resources/UpdatePublicKey.txt')];
 const found=candidates.find(candidate=>fs.existsSync(candidate));
 if(!found)return fail('The update public key is missing.');
 return fs.readFileSync(found,'utf8').trim();
};

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
 const args=process.argv.slice(2);
 const command=args[0]==='download'?'download':'check';
 const option=name=>{const index=args.indexOf('--'+name);return index>=0&&index+1<args.length?args[index+1]:null;};
 const appDirectory=option('app-dir'),dataDirectory=option('data-dir'),manifestUrlOption=option('manifest-url'),signatureUrlOption=option('signature-url');
 const result=async()=>{
  if(!appDirectory||!dataDirectory)return fail('Use: update-check.mjs check|download --app-dir <dir> --data-dir <dir>');
  const installed=readInstalledRelease(appDirectory);
  if(!installed.version)installed.version=option('current-version');
  if(!installed.version||!semverPattern.test(installed.version))fail('The installed version could not be determined.');
  const state=readUpdateState(dataDirectory);
  const publicKey=loadPublicKey();
  const urls=defaultUpdateUrls(DEFAULT_REPOSITORY);
  const manifestUrl=manifestUrlOption||urls.manifestUrl,signatureUrl=signatureUrlOption||urls.signatureUrl;
  if(!manifestUrl.startsWith('https://')||!signatureUrl.startsWith('https://'))fail('Update URL is invalid.');
  const checked=await checkForWindowsUpdate({installed,state,publicKey,manifestUrl,signatureUrl});
  if(command==='check'||checked.status!=='update-available')return checked;
  return downloadAndVerifyUpdate({manifest:checked.manifest,currentVersion:installed.version,currentSequence:installed.sequence,state,dataDirectory,publicKey});
 };
 const classify=message=>{
  if(/signature/i.test(message))return 'signature';
  if(/expired|not yet valid/i.test(message))return 'expired';
  if(/rollback/i.test(message))return 'rollback';
  if(/digest|size/i.test(message))return 'tampered';
  if(/Authenticode|publisher/i.test(message))return 'authenticode';
  if(/manual/i.test(message))return 'manual-required';
  if(/server|download/i.test(message))return 'unavailable';
  return 'rejected';
 };
 result().then(value=>{
  if(value.status==='update-available'){const {manifest,...rest}=value;console.log(JSON.stringify(rest));}
  else console.log(JSON.stringify(value));
 }).catch(error=>{
  const message=typeof error?.message==='string'&&error.message.length<=200?error.message:'Update verification failed.';
  console.log(JSON.stringify({status:'rejected',code:classify(message),message}));
 });
}
