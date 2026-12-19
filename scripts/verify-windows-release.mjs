import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectWindowsAuthenticode } from './windows-authenticode.mjs';
import {
 DEFAULT_REPOSITORY, WINDOWS_UPDATE_MANIFEST, WINDOWS_UPDATE_SIGNATURE, MAX_UPDATE_ARCHIVE_BYTES,
 normalizeThumbprint, sha256, verifyAuthenticodeReport, verifyUpdateArchive, verifyUpdateManifest,
} from '../desktop/shared/updateManifest.mjs';

const root=path.resolve(import.meta.dirname,'..');
const fail=()=>{throw new Error('Release verification failed.');};
const readFile=(file,limit)=>{
 const stat=fs.lstatSync(file);
 if(!stat.isFile()||stat.size<1||stat.size>limit)fail();
 return fs.readFileSync(file);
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

export function verifyWindowsReleaseArtifacts({directory,publicKey,now=Date.now(),verifyLive=process.platform==='win32',repository=DEFAULT_REPOSITORY}) {
 if(!directory||!publicKey)return fail();
 const recordPath=path.join(directory,'verification-windows-x64.json');
 const manifestPath=path.join(directory,WINDOWS_UPDATE_MANIFEST);
 const signaturePath=path.join(directory,WINDOWS_UPDATE_SIGNATURE);
 let record;try{record=JSON.parse(readFile(recordPath,256*1024).toString('utf8'));}catch{return fail();}
 const fields=['version','sequence','platform','distribution','signatureVerified','authenticodeVerified','archive','sourceCommit','archiveSha256','manifestSha256','publisher','publisherName','thumbprint','timestamped','expiresAt','minimumVersion'];
 if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||fields.some(name=>!Object.hasOwn(record,name)))fail();
 if(record.platform!=='windows-x64'||record.distribution!=='signed-release'||record.signatureVerified!==true||record.authenticodeVerified!==true||record.timestamped!==true)fail();
 if(!/^[a-f0-9]{64}$/.test(record.archiveSha256)||!/^[a-f0-9]{64}$/.test(record.manifestSha256)||!/^[a-f0-9]{40}$/.test(record.sourceCommit))fail();
 const manifestBytes=readFile(manifestPath,64*1024);
 const signature=readFile(signaturePath,1024).toString('utf8').trim();
 const manifest=verifyUpdateManifest({manifestBytes,signature,publicKey,currentVersion:'0.0.0',currentSequence:0,now,requireNewer:false,repository});
 if(manifest.version!==record.version||manifest.sequence!==record.sequence||manifest.sourceCommit!==record.sourceCommit||manifest.expiresAt!==record.expiresAt||manifest.minimumVersion!==record.minimumVersion)fail();
 if(sha256(manifestBytes)!==record.manifestSha256)fail();
 const archivePath=path.join(directory,manifest.artifact.name);
 if(path.basename(archivePath)!==manifest.artifact.name||!fs.existsSync(archivePath))fail();
 const archiveBytes=readFile(archivePath,MAX_UPDATE_ARCHIVE_BYTES);
 const archive=verifyUpdateArchive({archiveBytes,manifest});
 if(archive.sha256!==record.archiveSha256||manifest.artifact.authenticode.publisher!==record.publisher||manifest.artifact.authenticode.publisherName!==record.publisherName||normalizeThumbprint(manifest.artifact.authenticode.thumbprint)!==normalizeThumbprint(record.thumbprint))fail();
 if(verifyLive){
  let temporary;
  try {
   temporary=fs.mkdtempSync(path.join(os.tmpdir(),'banana-windows-verify-'));
   let extracted=false,lastError;
   for(const executable of ['pwsh','powershell.exe','powershell']){
    try{execFileSync(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',`$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath '${archivePath.replace(/'/g,"''")}' -DestinationPath '${temporary.replace(/'/g,"''")}' -Force`],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});extracted=true;break;}
    catch(error){lastError=error;}
   }
   if(!extracted)return fail();
   const appRoot=findExecutableRoot(temporary);if(!appRoot)fail();
   const files=manifest.artifact.authenticode.files.map(file=>file.name);
   const report=inspectWindowsAuthenticode(appRoot,files);
   verifyAuthenticodeReport(report,manifest.artifact.authenticode);
  } finally {if(temporary)fs.rmSync(temporary,{recursive:true,force:true});}
 }
 return {version:manifest.version,sequence:manifest.sequence,platform:'windows-x64',sourceCommit:manifest.sourceCommit,archive:manifest.artifact.name,manifest:WINDOWS_UPDATE_MANIFEST,signature:WINDOWS_UPDATE_SIGNATURE,signatureVerified:true,authenticodeVerified:true,liveAuthenticodeVerified:verifyLive,archiveSha256:archive.sha256,manifestSha256:sha256(manifestBytes),publisher:manifest.artifact.authenticode.publisher,publisherName:manifest.artifact.authenticode.publisherName,thumbprint:manifest.artifact.authenticode.thumbprint,expiresAt:manifest.expiresAt};
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
 try {
  const directory=process.argv[2];if(!directory)fail();
  const publicKey=fs.readFileSync(path.join(root,'desktop/windows/Resources/UpdatePublicKey.txt'),'utf8').trim();
  const report=verifyWindowsReleaseArtifacts({directory:path.resolve(directory),publicKey});
  console.log(JSON.stringify(report,null,2));
 } catch {
  // Do not print file contents, private paths or untrusted metadata on failure.
  console.error('Windows release verification failed. No files were changed or published.');
  process.exitCode=1;
 }
}
