import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { auditDistribution } from './audit-distribution.mjs';
import { inspectWindowsAuthenticode } from './windows-authenticode.mjs';
import {
 CODE_SIGNING_EKU, DEFAULT_REPOSITORY, WINDOWS_UPDATE_MANIFEST, WINDOWS_UPDATE_SIGNATURE,
 derivePublicKey, normalizeThumbprint, signUpdateManifest, verifyAuthenticodeReport,
 verifyUpdateManifest, sha256,
} from '../desktop/shared/updateManifest.mjs';

const root=path.resolve(import.meta.dirname,'..');
const fail=message=>{throw new Error(message);};
const iso=time=>new Date(time).toISOString();
const shellArgs=(command,args)=>execFileSync(command,args,{encoding:'utf8',maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe'],windowsHide:true});

export function normalizeAuthenticodeMetadata(report) {
 if(!Array.isArray(report)||report.length<1)return fail('Windows Authenticode verification failed.');
 const expectedEntries=report.map(entry=>{
  if(!entry||typeof entry!=='object'||typeof entry.name!=='string'||typeof entry.subject!=='string'||typeof entry.publisherName!=='string'||typeof entry.thumbprint!=='string')return fail('Windows Authenticode verification failed.');
  if(!entry.timestamped||typeof entry.timestamp!=='string'||typeof entry.notBefore!=='string'||typeof entry.notAfter!=='string')return fail('Windows Authenticode verification failed.');
  return {name:entry.name,status:entry.status,subject:entry.subject,publisherName:entry.publisherName,thumbprint:entry.thumbprint,eku:entry.eku,timestamped:entry.timestamped,timestamp:entry.timestamp,notBefore:entry.notBefore,notAfter:entry.notAfter};
 });
 const primary=expectedEntries.find(entry=>entry.name==='BananaStudio.exe');
 if(!primary)return fail('The signed release does not contain a signed BananaStudio.exe.');
 const thumbprint=normalizeThumbprint(primary.thumbprint);
 const expected={publisher:primary.subject,publisherName:primary.publisherName,thumbprint,eku:[CODE_SIGNING_EKU],files:expectedEntries.map(entry=>({name:entry.name,subject:entry.subject,publisherName:entry.publisherName,thumbprint:entry.thumbprint,eku:entry.eku,timestamped:entry.timestamped,timestamp:entry.timestamp,notBefore:entry.notBefore,notAfter:entry.notAfter}))};
 if(expectedEntries.some(entry=>entry.subject!==primary.subject||entry.publisherName!==primary.publisherName||normalizeThumbprint(entry.thumbprint)!==thumbprint))fail('Windows Authenticode publisher mismatch.');
 verifyAuthenticodeReport(report,expected);
 return {
  publisher:primary.subject,
  publisherName:primary.publisherName,
  thumbprint,
  eku:[CODE_SIGNING_EKU],
  files:expectedEntries.map(entry=>({
   name:entry.name,status:'Valid',subject:entry.subject,publisherName:entry.publisherName,
   thumbprint:normalizeThumbprint(entry.thumbprint),eku:entry.eku,timestamped:true,
   timestamp:iso(Date.parse(entry.timestamp)),notBefore:iso(Date.parse(entry.notBefore)),notAfter:iso(Date.parse(entry.notAfter)),
  })),
 };
}

export function buildSignedWindowsUpdateManifest({version,sequence,minimumVersion,sourceCommit,repository=DEFAULT_REPOSITORY,publishedAt,expiresAt,artifact,privateKey,publicKey}) {
 if(!artifact||typeof artifact!=='object')return fail('Update manifest signing failed.');
 const manifest={
  schemaVersion:1,
  platform:'windows-x64',
  version,
  sequence,
  minimumVersion,
  sourceCommit,
  publishedAt,
  expiresAt,
  repository,
  releaseUrl:`https://github.com/${repository}/releases/tag/v${version}`,
  artifact,
 };
 const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n','utf8');
 const signature=signUpdateManifest(manifestBytes,privateKey);
 verifyUpdateManifest({manifestBytes,signature,publicKey,currentVersion:'0.0.0',currentSequence:0,now:Date.parse(publishedAt),requireNewer:false,repository});
 return {manifest,manifestBytes,signature};
}

const findSigntool=()=>{
 if(process.env.WINDOWS_SIGNTOOL){if(fs.existsSync(process.env.WINDOWS_SIGNTOOL))return process.env.WINDOWS_SIGNTOOL;fail('Windows signtool was not found.');}
 const candidates=[];
 const kits=path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Windows Kits','10','bin');
 if(fs.existsSync(kits)){
  for(const version of fs.readdirSync(kits).sort().reverse()){
   const candidate=path.join(kits,version,'x64','signtool.exe');
   if(fs.existsSync(candidate))candidates.push(candidate);
  }
 }
 if(candidates.length)return candidates[0];
 try{const located=execFileSync('where',['signtool.exe'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).split(/\r?\n/).find(line=>line.trim());if(located&&fs.existsSync(located.trim()))return located.trim();}catch{}
 return fail('Windows signtool was not found.');
};
const timedShell=(args)=>{for(const executable of ['pwsh','powershell.exe','powershell'])try{return shellArgs(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',...args]);}catch(error){if(executable==='powershell')throw error;}return fail('PowerShell could not complete the Windows release step.');};
const compressArchive=(source,destination)=>{
 const sourceEscaped=source.replace(/'/g,"''"),destinationEscaped=destination.replace(/'/g,"''");
 timedShell(['-Command',`$ErrorActionPreference='Stop'; if(Test-Path -LiteralPath '${destinationEscaped}'){Remove-Item -LiteralPath '${destinationEscaped}' -Force}; Compress-Archive -LiteralPath '${sourceEscaped}' -DestinationPath '${destinationEscaped}' -CompressionLevel Optimal`]);
};

export function signWindowsRelease(app,{sequence,privateKey,pfxBase64,pfxPassword,timestampUrl='http://timestamp.digicert.com',minimumVersion='0.1.0',validityDays=90,now=Date.now(),repository=DEFAULT_REPOSITORY,trackedPublicKey,sourceCommit,signtool}={}) {
 if(process.platform!=='win32'||process.arch!=='x64')fail('Sign Windows releases on Windows x64.');
 if(!app||!fs.existsSync(app)||!fs.statSync(app).isDirectory())fail('Pass the prepared Windows application directory.');
 if(!Number.isSafeInteger(sequence)||sequence<1)fail('BANANA_UPDATE_SEQUENCE must be a positive integer.');
 if(!/^\d+$/.test(String(validityDays))||validityDays<1||validityDays>365)fail('Update manifest validity must be between 1 and 365 days.');
 if(!privateKey||!pfxBase64||typeof pfxPassword!=='string')fail('Windows signing secrets are missing.');
 if(!/^https?:\/\/[^\s]+$/.test(timestampUrl))fail('WINDOWS_TIMESTAMP_URL must be an HTTP or HTTPS URL.');
 const resolvedApp=path.resolve(app);
 const trackedKey=trackedPublicKey||fs.readFileSync(path.join(root,'desktop/windows/Resources/UpdatePublicKey.txt'),'utf8').trim();
 if(derivePublicKey(privateKey)!==trackedKey)return fail('UPDATE_SIGNING_PRIVATE_KEY does not match the tracked update public key.');
 const release=JSON.parse(fs.readFileSync(path.join(resolvedApp,'release.json'),'utf8'));
 const expectedCommit=sourceCommit||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
 if(release.distribution!=='unsigned-development'||release.platform!=='windows-x64'||release.sourceCommit!==expectedCommit||release.version!==JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version)fail('The prepared Windows application does not match this clean source commit.');
 let pfxDirectory,pfxFile;
 try {
  const pfxText=pfxBase64.replace(/\s+/g,'');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(pfxText))fail('WINDOWS_CERTIFICATE_PFX_BASE64 is invalid.');
  const pfxBytes=Buffer.from(pfxText,'base64');
  if(pfxBytes.length<32||pfxBytes.length>1024*1024||pfxBytes.toString('base64')!==pfxText)fail('WINDOWS_CERTIFICATE_PFX_BASE64 is invalid.');
  pfxDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-windows-sign-'));
  pfxFile=path.join(pfxDirectory,'signing.pfx');
  fs.writeFileSync(pfxFile,pfxBytes,{mode:0o600});
  const signerTool=signtool||findSigntool();
  const files=fs.readdirSync(resolvedApp,{withFileTypes:true}).filter(entry=>entry.isFile()&&/^BananaStudio.*\.(?:exe|dll)$/i.test(entry.name)).map(entry=>entry.name).sort();
  if(!files.includes('BananaStudio.exe'))fail('The prepared application does not contain BananaStudio.exe.');
  for(const name of files){
   const file=path.join(resolvedApp,name);
   try{execFileSync(signerTool,['sign','/fd','sha256','/f',pfxFile,'/p',pfxPassword,'/tr',timestampUrl,'/td','sha256',file],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});}
   catch{return fail('Windows Authenticode signing failed.');}
   try{execFileSync(signerTool,['verify','/pa','/all',file],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});}
   catch{return fail('Windows Authenticode verification failed.');}
  }
  const report=inspectWindowsAuthenticode(resolvedApp,files);
  const authenticode=normalizeAuthenticodeMetadata(report);
  const version=release.version;
  const archiveName=`Banana-Studio-${version}-windows-x64.zip`;
  const directory=path.join(root,'release-artifacts',version);
  fs.mkdirSync(directory,{recursive:true});
  const archive=path.join(directory,archiveName);
  const updatedRelease={...release,distribution:'signed-release',updateSequence:sequence,authenticode:{publisher:authenticode.publisher,publisherName:authenticode.publisherName,thumbprint:authenticode.thumbprint,timestamped:true}};
  fs.writeFileSync(path.join(resolvedApp,'release.json'),JSON.stringify(updatedRelease,null,2)+'\n');
  const audit=auditDistribution(resolvedApp);if(!audit.ok)fail('Distribution audit rejected the signed Windows package.');
  compressArchive(resolvedApp,archive);
  const archiveBytes=fs.readFileSync(archive);
  const publishedAt=iso(now),expiresAt=iso(now+validityDays*24*60*60*1000);
  const {manifest,manifestBytes,signature}=buildSignedWindowsUpdateManifest({
   version,sequence,minimumVersion,sourceCommit:expectedCommit,repository,publishedAt,expiresAt,privateKey,publicKey:trackedKey,
   artifact:{name:archiveName,url:`https://github.com/${repository}/releases/download/v${version}/${archiveName}`,size:archiveBytes.length,sha256:sha256(archiveBytes),authenticode},
  });
  const manifestPath=path.join(directory,WINDOWS_UPDATE_MANIFEST),signaturePath=path.join(directory,WINDOWS_UPDATE_SIGNATURE);
  fs.writeFileSync(manifestPath,manifestBytes);fs.writeFileSync(signaturePath,signature+'\n');
  const record={version,sequence,platform:'windows-x64',distribution:'signed-release',signatureVerified:true,authenticodeVerified:true,archive:archiveName,sourceCommit:expectedCommit,archiveSha256:sha256(archiveBytes),manifestSha256:sha256(manifestBytes),publisher:authenticode.publisher,publisherName:authenticode.publisherName,thumbprint:authenticode.thumbprint,timestamped:true,expiresAt,minimumVersion};
  fs.writeFileSync(path.join(directory,'verification-windows-x64.json'),JSON.stringify(record,null,2)+'\n');
  return {archive,manifest:manifestPath,signature:signaturePath,record:path.join(directory,'verification-windows-x64.json'),manifestData:manifest};
 } finally {
  if(pfxFile){try{fs.rmSync(pfxFile,{force:true});}catch{}}
  if(pfxDirectory){try{fs.rmSync(pfxDirectory,{recursive:true,force:true});}catch{}}
 }
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
 try {
  const app=process.argv[2];if(!app)fail('Use: node scripts/sign-windows-release.mjs <prepared-app-directory>');
  const sequence=Number(process.env.BANANA_UPDATE_SEQUENCE);
  const result=signWindowsRelease(app,{
   sequence,
   privateKey:process.env.UPDATE_SIGNING_PRIVATE_KEY,
   pfxBase64:process.env.WINDOWS_CERTIFICATE_PFX_BASE64,
   pfxPassword:process.env.WINDOWS_CERTIFICATE_PASSWORD,
   timestampUrl:process.env.WINDOWS_TIMESTAMP_URL||'http://timestamp.digicert.com',
   minimumVersion:process.env.BANANA_MINIMUM_VERSION||'0.1.0',
   validityDays:Number(process.env.BANANA_UPDATE_MANIFEST_DAYS||90),
  });
  console.log(JSON.stringify({archive:result.archive,manifest:result.manifest,signature:result.signature,record:result.record},null,2));
 } catch(error) {
  // Never print certificate passwords, PFX data, signing keys or untrusted manifest contents.
  console.error(error.message?.startsWith('Use:')?error.message:'Windows release signing failed. No release was published.');
  process.exitCode=1;
 }
}
