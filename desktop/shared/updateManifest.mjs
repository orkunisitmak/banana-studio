import { createHash, createPrivateKey, createPublicKey, sign as signBytes, verify as verifyBytes } from 'node:crypto';

export const WINDOWS_UPDATE_PLATFORM='windows-x64';
export const CODE_SIGNING_EKU='1.3.6.1.5.5.7.3.3';
export const DEFAULT_REPOSITORY='orkunisitmak/banana-studio';
export const WINDOWS_UPDATE_MANIFEST='windows-update-manifest.json';
export const WINDOWS_UPDATE_SIGNATURE='windows-update-manifest.json.sig';
export const MAX_UPDATE_MANIFEST_BYTES=65536;
export const MAX_UPDATE_ARCHIVE_BYTES=512*1024*1024;

const fail=message=>{throw new Error(message);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const semverPattern=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;
const base64=(text,length,message)=>{
 if(typeof text!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(text))return fail(message);
 const bytes=Buffer.from(text,'base64');
 if(bytes.length!==length||bytes.toString('base64')!==text)return fail(message);
 return bytes;
};
const publicKeyObject=publicKey=>{
 const bytes=base64(publicKey,32,'Update public key is invalid.');
 try{return createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),bytes]),format:'der',type:'spki'});}
 catch{return fail('Update public key is invalid.');}
};
const privateKeyObject=privateKey=>{
 const seed=base64(privateKey,32,'Update signing key is invalid.');
 return createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'});
};
export const parsePublicKey=publicKey=>publicKeyObject(publicKey);
export const derivePublicKey=privateKey=>{
 const publicKey=createPublicKey(privateKeyObject(privateKey)).export({format:'der',type:'spki'}).subarray(-32).toString('base64');
 return publicKey;
};
export const signUpdateManifest=(manifestBytes,privateKey)=>{
 if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length<2||manifestBytes.length>MAX_UPDATE_MANIFEST_BYTES)fail('Update manifest signing failed.');
 try{return signBytes(null,manifestBytes,privateKeyObject(privateKey)).toString('base64');}
 catch{return fail('Update manifest signing failed.');}
};
const signatureBytes=signature=>{
 const text=Buffer.isBuffer(signature)?signature.toString('utf8'):signature;
 if(typeof text!=='string')return fail('Update signature verification failed.');
 return base64(text.trim(),64,'Update signature verification failed.');
};
const isText=value=>typeof value==='string'&&value.length>0&&value.length<=512&&!/[\r\n\0]/.test(value);
const isIsoTime=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/.test(value))return false;
 return Number.isFinite(Date.parse(value));
};
const parseVersion=version=>{
 if(typeof version!=='string')return null;
 const match=version.match(semverPattern);if(!match)return null;
 return {parts:[Number(match[1]),Number(match[2]),Number(match[3])],prerelease:match[4]||''};
};
export const compareVersions=(left,right)=>{
 const a=parseVersion(left),b=parseVersion(right);
 if(!a||!b)fail('Update version is invalid.');
 for(let i=0;i<3;i++)if(a.parts[i]!==b.parts[i])return a.parts[i]<b.parts[i]?-1:1;
 if(a.prerelease===b.prerelease)return 0;
 if(!a.prerelease)return 1;
 if(!b.prerelease)return -1;
 return a.prerelease<b.prerelease?-1:1;
};
export const normalizeThumbprint=value=>typeof value==='string'&&/^[0-9A-Fa-f\s]+$/.test(value)?value.replace(/\s+/g,'').toUpperCase():'';
const isThumbprint=value=>/^[0-9A-F]{40}$/.test(normalizeThumbprint(value));
const exactKeys=(value,keys,message)=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return fail(message);
 const actual=Object.keys(value);if(actual.length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))return fail(message);
};
const ekuList=value=>Array.isArray(value)?value.filter(item=>typeof item==='string').map(item=>item.trim().toUpperCase()):[];

const validateManifestShape=(manifest,{platform,repository,now})=>{
 exactKeys(manifest,['schemaVersion','platform','version','sequence','minimumVersion','sourceCommit','publishedAt','expiresAt','repository','releaseUrl','artifact'],'Update manifest structure is invalid.');
 if(manifest.schemaVersion!==1||manifest.platform!==platform||!parseVersion(manifest.version)||!parseVersion(manifest.minimumVersion))fail('Update manifest structure is invalid.');
 if(!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1)return fail('Update manifest structure is invalid.');
 if(!/^[a-f0-9]{40}$/.test(manifest.sourceCommit)||manifest.repository!==repository||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))fail('Update manifest structure is invalid.');
 if(compareVersions(manifest.minimumVersion,manifest.version)>0)fail('Update manifest structure is invalid.');
 if(manifest.releaseUrl!==`https://github.com/${repository}/releases/tag/v${manifest.version}`)return fail('Update manifest structure is invalid.');
 if(!isIsoTime(manifest.publishedAt)||!isIsoTime(manifest.expiresAt))fail('Update manifest structure is invalid.');
 const published=Date.parse(manifest.publishedAt),expires=Date.parse(manifest.expiresAt);
 if(expires<=published)return fail('Update manifest structure is invalid.');
 if(now>expires)return fail('Update manifest expired.');
 if(now<published-5*60*1000)return fail('Update manifest is not yet valid.');
 const artifact=manifest.artifact;
 exactKeys(artifact,['name','url','size','sha256','authenticode'],'Update manifest structure is invalid.');
 const archiveName=`Banana-Studio-${manifest.version}-windows-x64.zip`;
 if(artifact.name!==archiveName||artifact.url!==`https://github.com/${repository}/releases/download/v${manifest.version}/${archiveName}`)return fail('Update manifest structure is invalid.');
 if(!Number.isSafeInteger(artifact.size)||artifact.size<1||artifact.size>MAX_UPDATE_ARCHIVE_BYTES||!/^[a-f0-9]{64}$/.test(artifact.sha256))fail('Update manifest structure is invalid.');
 const authenticode=artifact.authenticode;
 exactKeys(authenticode,['publisher','publisherName','thumbprint','eku','files'],'Update manifest structure is invalid.');
 if(!isText(authenticode.publisher)||!isText(authenticode.publisherName)||!isThumbprint(authenticode.thumbprint)||!ekuList(authenticode.eku).includes(CODE_SIGNING_EKU))fail('Update manifest Authenticode metadata is invalid.');
 if(!Array.isArray(authenticode.files)||authenticode.files.length<1||authenticode.files.length>64)return fail('Update manifest Authenticode metadata is invalid.');
 const names=new Set();
 for(const file of authenticode.files){
  exactKeys(file,['name','status','subject','publisherName','thumbprint','eku','timestamped','timestamp','notBefore','notAfter'],'Update manifest Authenticode metadata is invalid.');
  if(!isText(file.name)||!/^(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(file.name)||names.has(file.name.toLowerCase()))return fail('Update manifest Authenticode metadata is invalid.');
  names.add(file.name.toLowerCase());
  if(file.status!=='Valid'||file.subject!==authenticode.publisher||file.publisherName!==authenticode.publisherName||normalizeThumbprint(file.thumbprint)!==normalizeThumbprint(authenticode.thumbprint))fail('Update manifest Authenticode metadata is invalid.');
  if(!ekuList(file.eku).includes(CODE_SIGNING_EKU)||file.timestamped!==true||!isIsoTime(file.notBefore)||!isIsoTime(file.notAfter)||!isIsoTime(file.timestamp))fail('Update manifest Authenticode metadata is invalid.');
  const notBefore=Date.parse(file.notBefore),notAfter=Date.parse(file.notAfter),timestamp=Date.parse(file.timestamp);
  if(notAfter<=notBefore||timestamp<notBefore||timestamp>notAfter)return fail('Update manifest Authenticode timestamp is invalid.');
 }
 if(!names.has('bananastudio.exe'))fail('Update manifest Authenticode metadata is invalid.');
};

export function verifyUpdateManifest({manifestBytes,signature,publicKey,currentVersion,currentSequence=0,now=Date.now(),platform=WINDOWS_UPDATE_PLATFORM,repository=DEFAULT_REPOSITORY,requireNewer=true}) {
 if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length<2||manifestBytes.length>MAX_UPDATE_MANIFEST_BYTES)return fail('Update manifest verification failed.');
 if(!parseVersion(currentVersion)||!Number.isSafeInteger(currentSequence)||currentSequence<0||!Number.isFinite(now))return fail('Update manifest verification failed.');
 const signatureRaw=signatureBytes(signature);
 let key;try{key=publicKeyObject(publicKey);}catch{return fail('Update manifest verification failed.');}
 if(!verifyBytes(null,manifestBytes,key,signatureRaw))return fail('Update manifest signature verification failed.');
 let manifest;try{manifest=JSON.parse(manifestBytes.toString('utf8'));}catch{return fail('Update manifest verification failed.');}
 validateManifestShape(manifest,{platform,repository,now});
 if(requireNewer){
  if(compareVersions(manifest.version,currentVersion)<=0)return fail('Update manifest rollback rejected.');
  if(manifest.sequence<=currentSequence)return fail('Update manifest rollback rejected.');
  if(compareVersions(currentVersion,manifest.minimumVersion)<0)return fail('Update manifest requires a manual update.');
 }
 return manifest;
}

export function verifyUpdateArchive({archiveBytes,manifest}) {
 if(!Buffer.isBuffer(archiveBytes)||!manifest||typeof manifest!=='object')return fail('Update archive verification failed.');
 const artifact=manifest.artifact;
 if(!artifact||typeof artifact!=='object')return fail('Update archive verification failed.');
 if(archiveBytes.length!==artifact.size)return fail('Update archive size verification failed.');
 if(digest(archiveBytes)!==artifact.sha256)return fail('Update archive digest verification failed.');
 return {name:artifact.name,size:archiveBytes.length,sha256:artifact.sha256};
}

export function verifyAuthenticodeReport(report,expected) {
 if(!Array.isArray(report)||!expected||typeof expected!=='object'||!Array.isArray(expected.files))return fail('Update Authenticode verification failed.');
 const reported=new Map();
 for(const entry of report){
  if(!entry||typeof entry!=='object'||!isText(entry.name)||reported.has(entry.name.toLowerCase()))return fail('Update Authenticode verification failed.');
  reported.set(entry.name.toLowerCase(),entry);
 }
 if(reported.size!==expected.files.length)return fail('Update Authenticode verification failed.');
 for(const file of expected.files){
  const entry=reported.get(file.name.toLowerCase());
  if(!entry)return fail('Update Authenticode verification failed.');
  if(entry.status!=='Valid'||entry.subject!==expected.publisher||entry.publisherName!==expected.publisherName||normalizeThumbprint(entry.thumbprint)!==normalizeThumbprint(expected.thumbprint))fail('Update Authenticode publisher verification failed.');
  if(!ekuList(entry.eku).includes(CODE_SIGNING_EKU)||entry.timestamped!==true||!isIsoTime(entry.timestamp)||!isIsoTime(entry.notBefore)||!isIsoTime(entry.notAfter))fail('Update Authenticode timestamp verification failed.');
  if(entry.subject!==file.subject||entry.publisherName!==file.publisherName||normalizeThumbprint(entry.thumbprint)!==normalizeThumbprint(file.thumbprint))fail('Update Authenticode publisher verification failed.');
  const notBefore=Date.parse(entry.notBefore),notAfter=Date.parse(entry.notAfter),timestamp=Date.parse(entry.timestamp);
  const expectedTimestamp=Date.parse(file.timestamp);
  if(notAfter<=notBefore||timestamp<notBefore||timestamp>notAfter||timestamp!==expectedTimestamp)fail('Update Authenticode timestamp verification failed.');
 }
 return true;
}

export const sha256 = bytes => digest(bytes);
