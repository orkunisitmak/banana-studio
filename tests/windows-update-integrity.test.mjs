import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
 CODE_SIGNING_EKU, DEFAULT_REPOSITORY, WINDOWS_UPDATE_MANIFEST, WINDOWS_UPDATE_SIGNATURE,
 compareVersions, derivePublicKey, parsePublicKey, sha256, signUpdateManifest,
 verifyAuthenticodeReport, verifyUpdateArchive, verifyUpdateManifest,
} from '../desktop/shared/updateManifest.mjs';
import { buildSignedWindowsUpdateManifest, normalizeAuthenticodeMetadata } from '../scripts/sign-windows-release.mjs';
import { verifyWindowsReleaseArtifacts } from '../scripts/verify-windows-release.mjs';
import {
 checkForWindowsUpdate, checkUpdatePolicy, downloadAndVerifyUpdate, evaluateUpdateMetadata, readUpdateState,
} from '../desktop/server/update-check.mjs';

const root=path.resolve(import.meta.dirname,'..');
const NOW=Date.parse('2026-12-19T12:00:00.000Z');
const PUBLISHED='2026-12-19T10:00:00.000Z';
const EXPIRES='2029-01-01T00:00:00.000Z';
const SOURCE_COMMIT='f'.repeat(40);
const SUBJECT='CN=Banana Studio Release, O=Banana Studio, C=TR';
const PUBLISHER='Banana Studio Release';
const THUMBPRINT='AB'.repeat(20);
const keys=()=>{const seed=generateKeyPairSync('ed25519').privateKey.export({format:'der',type:'pkcs8'}).subarray(-32).toString('base64');return {privateKey:seed,publicKey:derivePublicKey(seed)};};
const validReport=()=>[{
 name:'BananaStudio.exe',status:'Valid',subject:SUBJECT,publisherName:PUBLISHER,thumbprint:THUMBPRINT,eku:[CODE_SIGNING_EKU],
 timestamped:true,timestamp:'2026-12-19T11:00:00.000Z',notBefore:'2026-01-01T00:00:00.000Z',notAfter:'2028-01-01T00:00:00.000Z',
}];
const archiveFor=version=>Buffer.from(`synthetic Windows archive ${version}`);
const artifactFor=(version,archive,report=validReport())=>({
 name:`Banana-Studio-${version}-windows-x64.zip`,
 url:`https://github.com/${DEFAULT_REPOSITORY}/releases/download/v${version}/Banana-Studio-${version}-windows-x64.zip`,
 size:archive.length,
 sha256:sha256(archive),
 authenticode:normalizeAuthenticodeMetadata(report),
});
const manifestObject=({version='0.2.0',sequence=2,minimumVersion='0.1.0',publishedAt=PUBLISHED,expiresAt=EXPIRES,report=validReport(),archive=archiveFor(version)}={})=>({
 schemaVersion:1,platform:'windows-x64',version,sequence,minimumVersion,sourceCommit:SOURCE_COMMIT,
 publishedAt,expiresAt,repository:DEFAULT_REPOSITORY,releaseUrl:`https://github.com/${DEFAULT_REPOSITORY}/releases/tag/v${version}`,
 artifact:artifactFor(version,archive,report),
});
const rawSigned=(object,privateKey)=>{
 const manifestBytes=Buffer.from(JSON.stringify(object,null,2)+'\n','utf8');
 return {manifestBytes,signature:signUpdateManifest(manifestBytes,privateKey)};
};
const signedManifest=(options={},keyPair=keys())=>{
 const version=options.version||'0.2.0',archive=options.archive||archiveFor(version);
 const built=buildSignedWindowsUpdateManifest({
  version,sequence:options.sequence??2,minimumVersion:options.minimumVersion||'0.1.0',sourceCommit:SOURCE_COMMIT,
  publishedAt:options.publishedAt||PUBLISHED,expiresAt:options.expiresAt||EXPIRES,privateKey:keyPair.privateKey,publicKey:keyPair.publicKey,
  artifact:artifactFor(version,archive,options.report||validReport()),archive,
 });
 return {...built,archive,keys:keyPair};
};
const responseFor=bytes=>({ok:true,status:200,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
const fakeFetch=map=>async url=>{if(Object.hasOwn(map,url))return typeof map[url]==='function'?map[url]():map[url];throw new Error('network disabled');};

test('signed Windows update manifests verify and reject tampering, wrong keys and malformed signatures',()=>{
 const {manifestBytes,signature,manifest,archive,keys:pair}=signedManifest();
 assert.equal(verifyUpdateManifest({manifestBytes,signature,publicKey:pair.publicKey,currentVersion:'0.1.0',currentSequence:1,now:NOW}).version,'0.2.0');
 assert.deepEqual(verifyUpdateArchive({archiveBytes:archive,manifest}),{name:manifest.artifact.name,size:archive.length,sha256:manifest.artifact.sha256});
 assert.throws(()=>verifyUpdateManifest({manifestBytes:Buffer.from(manifestBytes.toString().replace('"sequence": 2','"sequence": 3')),signature:signature,publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW}),/signature verification failed/);
 assert.throws(()=>verifyUpdateManifest({manifestBytes,signature,publicKey:keys().publicKey,currentVersion:'0.1.0',now:NOW}),/signature verification failed/);
 for(const invalid of ['', 'not-base64!', signature.slice(0,-4), signature+'A'])assert.throws(()=>verifyUpdateManifest({manifestBytes,signature:invalid,publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW}),/signature verification failed/);
 assert.throws(()=>verifyUpdateManifest({manifestBytes:Buffer.concat([manifestBytes,Buffer.from(' ')]),signature,publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW}),/signature verification failed/);
 assert.throws(()=>verifyUpdateArchive({archiveBytes:Buffer.from('tampered'),manifest}),/verification failed/);
 assert.throws(()=>verifyUpdateArchive({archiveBytes:Buffer.alloc(archive.length),manifest}),/digest verification failed/);
});

test('expired, future-dated and structurally invalid update manifests are rejected',()=>{
 const pair=keys();
 const valid=manifestObject();
 assert.throws(()=>verifyUpdateManifest({...rawSigned(manifestObject({expiresAt:'2026-12-19T11:00:00.000Z'}),pair.privateKey),publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW,requireNewer:false}),/expired/);
 assert.throws(()=>verifyUpdateManifest({...rawSigned(manifestObject({publishedAt:'2026-12-20T00:00:00.000Z'}),pair.privateKey),publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW,requireNewer:false}),/not yet valid/);
 const invalidObjects=[
  {...valid,platform:'macos-arm64'},
  {...valid,releaseUrl:'https://github.com/other/repo/releases/tag/v0.2.0'},
  {...valid,artifact:{...valid.artifact,name:'other.zip'}},
  {...valid,artifact:{...valid.artifact,url:valid.artifact.url.replace('github.com','evil.example')}},
  {...valid,artifact:{...valid.artifact,size:0}},
  {...valid,artifact:{...valid.artifact,sha256:'0'.repeat(63)}},
  {...valid,artifact:{...valid.artifact,authenticode:{...valid.artifact.authenticode,thumbprint:'not-a-thumbprint'}}},
  {...valid,artifact:{...valid.artifact,authenticode:{...valid.artifact.authenticode,eku:['1.2.3.4']}}},
  {...valid,artifact:{...valid.artifact,authenticode:{...valid.artifact.authenticode,files:[{...valid.artifact.authenticode.files[0],status:'NotSigned'}]}}},
  {...valid,artifact:{...valid.artifact,authenticode:{...valid.artifact.authenticode,files:[]}}},
 ];
 for(const object of invalidObjects)assert.throws(()=>verifyUpdateManifest({...rawSigned(object,pair.privateKey),publicKey:pair.publicKey,currentVersion:'0.1.0',now:NOW,requireNewer:false}),/invalid|verification failed/);
});

test('rollback protection rejects downgraded versions, stale sequences and unsupported minimum versions',()=>{
 const {manifestBytes,signature,manifest,keys:pair}=signedManifest({version:'0.2.0',sequence:4,minimumVersion:'0.1.5'});
 assert.throws(()=>verifyUpdateManifest({manifestBytes,signature,publicKey:pair.publicKey,currentVersion:'0.2.0',currentSequence:1,now:NOW}),/rollback rejected/);
 assert.throws(()=>verifyUpdateManifest({manifestBytes,signature,publicKey:pair.publicKey,currentVersion:'0.3.0',currentSequence:1,now:NOW}),/rollback rejected/);
 assert.throws(()=>verifyUpdateManifest({manifestBytes,signature,publicKey:pair.publicKey,currentVersion:'0.1.0',currentSequence:4,now:NOW}),/rollback rejected/);
 assert.throws(()=>verifyUpdateManifest({manifestBytes,signature,publicKey:pair.publicKey,currentVersion:'0.1.0',currentSequence:0,now:NOW}),/manual update/);
 assert.throws(()=>checkUpdatePolicy(manifest,{currentVersion:'0.1.5',currentSequence:3,state:{sequence:5,version:'0.1.5'}}),/rollback rejected/);
 assert.throws(()=>checkUpdatePolicy(manifest,{currentVersion:'0.1.5',currentSequence:3,state:{sequence:0,version:'0.3.0'}}),/rollback rejected/);
 assert.equal(checkUpdatePolicy(manifest,{currentVersion:'0.1.5',currentSequence:3,state:{sequence:0,version:'0.1.5'}}).status,'update-available');
 assert.throws(()=>checkUpdatePolicy(manifest,{currentVersion:'0.1.5',currentSequence:3,state:{sequence:0,version:'0.1.5'},now:Date.parse('2030-01-01T00:00:00.000Z')}),/expired/);
 const current=signedManifest({version:'0.2.0',sequence:4,minimumVersion:'0.1.0'});
 assert.equal(evaluateUpdateMetadata({manifestBytes:current.manifestBytes,signature:current.signature,publicKey:current.keys.publicKey,currentVersion:'0.2.0',currentSequence:4,state:{sequence:4,version:'0.2.0'},now:NOW}).policy.status,'up-to-date');
 assert.equal(compareVersions('0.2.0','0.10.0'),-1);
});

test('payload downloads are hash verified before extraction, state advances only after verification and tampering is rejected',async()=>{
 const {manifest,archive,keys:pair}=signedManifest({version:'0.2.0',sequence:2});
 const dataDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-update-state-'));
 try {
  let extracted=false;
  const options={
   manifest,currentVersion:'0.1.0',currentSequence:1,state:{sequence:0,version:'0.0.0'},dataDirectory,publicKey:pair.publicKey,now:NOW,
   fetchImpl:fakeFetch({[manifest.artifact.url]:responseFor(Buffer.alloc(archive.length,0x41))}),
   extractImpl:async()=>{extracted=true;return {folder:'unexpected'};},
  };
  await assert.rejects(()=>downloadAndVerifyUpdate(options),/digest verification failed/);
  assert.equal(extracted,false,'A mismatched archive must never be extracted.');
  assert.equal(fs.existsSync(path.join(dataDirectory,'update-state.json')),false);
  const result=await downloadAndVerifyUpdate({...options,fetchImpl:fakeFetch({[manifest.artifact.url]:responseFor(archive)}),extractImpl:async({manifest:verified,dataDirectory:directory})=>{extracted=true;return {folder:path.join(directory,'verified',verified.version)};}});
  assert.equal(extracted,true);assert.equal(result.status,'downloaded');assert.equal(result.version,'0.2.0');assert.equal(result.archiveSha256,manifest.artifact.sha256);
  assert.equal(readUpdateState(dataDirectory).sequence,2);
  assert.throws(()=>checkUpdatePolicy(manifest,{currentVersion:'0.1.0',currentSequence:1,state:{...readUpdateState(dataDirectory),sequence:3}}),/rollback rejected/);
  await assert.rejects(()=>downloadAndVerifyUpdate({...options,state:readUpdateState(dataDirectory),manifest:{...manifest,version:'0.1.5',artifact:{...manifest.artifact,name:'Banana-Studio-0.1.5-windows-x64.zip',url:'https://github.com/orkunisitmak/banana-studio/releases/download/v0.1.5/Banana-Studio-0.1.5-windows-x64.zip'}},fetchImpl:fakeFetch({})}),/rollback rejected/);
 } finally {fs.rmSync(dataDirectory,{recursive:true,force:true});}
});

test('Authenticode metadata rejects unsigned, wrong publisher, wrong EKU, expired and mistimestamped files',()=>{
 const valid=validReport();
 const metadata=normalizeAuthenticodeMetadata(valid);
 assert.equal(metadata.publisher,SUBJECT);assert.equal(metadata.files[0].name,'BananaStudio.exe');
 const invalidReports=[
  [{...valid[0],status:'NotSigned'}],
  [{...valid[0],status:'HashMismatch'}],
  [{...valid[0],timestamped:false}],
  [{...valid[0],timestamp:'2025-12-31T23:59:59.000Z'}],
  [{...valid[0],timestamp:'2028-01-01T00:00:01.000Z'}],
  [{...valid[0],eku:['1.2.3.4']}],
  [{...valid[0],name:'Other.exe'}],
  [valid[0],{...valid[0],name:'BananaStudio.dll',subject:'CN=Other Publisher'}],
  [valid[0],{...valid[0],name:'BananaStudio.dll',thumbprint:'CD'.repeat(20)}],
 ];
 for(const report of invalidReports)assert.throws(()=>normalizeAuthenticodeMetadata(report),/Authenticode|publisher|signed|timestamp/);
 const manifestObjectWithInvalid=manifestObject();
 manifestObjectWithInvalid.artifact.authenticode=metadata;
 const live=[{...valid[0],thumbprint:THUMBPRINT.toLowerCase()}];
 assert.equal(verifyAuthenticodeReport(live,manifestObjectWithInvalid.artifact.authenticode),true);
 assert.throws(()=>verifyAuthenticodeReport([{...valid[0],timestamp:'2026-12-19T11:00:01.000Z'}],manifestObjectWithInvalid.artifact.authenticode),/timestamp verification failed/);
 assert.throws(()=>verifyAuthenticodeReport([{...valid[0],subject:'CN=Other'}],manifestObjectWithInvalid.artifact.authenticode),/publisher verification failed/);
 assert.throws(()=>verifyAuthenticodeReport([],manifestObjectWithInvalid.artifact.authenticode),/Authenticode verification failed/);
});

test('update checking rejects unsigned, tampered and expired metadata without downloading payloads',async()=>{
 const {manifestBytes,signature,keys:pair}=signedManifest({version:'0.2.0',sequence:2});
 const manifestUrl='https://updates.example.invalid/windows-update-manifest.json',signatureUrl=manifestUrl+'.sig';
 const check=options=>checkForWindowsUpdate({installed:{version:'0.1.0',sequence:1},state:{sequence:0,version:'0.0.0'},publicKey:pair.publicKey,manifestUrl,signatureUrl,now:NOW,...options});
 const manifestResponse=responseFor(manifestBytes),signatureResponse=responseFor(Buffer.from(signature+'\n'));
 const available=await check({fetchImpl:fakeFetch({[manifestUrl]:manifestResponse,[signatureUrl]:signatureResponse})});
 assert.equal(available.status,'update-available');assert.equal(available.version,'0.2.0');assert.equal(available.publisherName,PUBLISHER);assert.equal(available.manifest.artifact.authenticode.thumbprint,THUMBPRINT);
 await assert.rejects(()=>check({fetchImpl:fakeFetch({[manifestUrl]:responseFor(Buffer.from(manifestBytes.toString().replace('0.2.0','0.2.1'))),[signatureUrl]:signatureResponse})}),/signature verification failed/);
 await assert.rejects(()=>check({fetchImpl:fakeFetch({[manifestUrl]:manifestResponse,[signatureUrl]:responseFor(Buffer.from(''))})}),/size is invalid/);
 await assert.rejects(()=>check({fetchImpl:fakeFetch({[manifestUrl]:{ok:false,status:404},[signatureUrl]:signatureResponse})}),/could not be downloaded/);
 const expired=signedManifest({version:'0.2.0',sequence:2,expiresAt:'2026-12-19T11:00:00.000Z'});
 await assert.rejects(()=>check({publicKey:expired.keys.publicKey,fetchImpl:fakeFetch({[manifestUrl]:responseFor(expired.manifestBytes),[signatureUrl]:responseFor(Buffer.from(expired.signature))})}),/expired/);
});

test('release verification binds manifest, archive, verification record and rejects tampered artifacts',()=>{
 const {manifest,manifestBytes,signature,archive,keys:pair}=signedManifest({version:'0.2.0',sequence:2});
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'banana-windows-release-'));
 try {
  fs.writeFileSync(path.join(temporary,WINDOWS_UPDATE_MANIFEST),manifestBytes);
  fs.writeFileSync(path.join(temporary,WINDOWS_UPDATE_SIGNATURE),signature+'\n');
  fs.writeFileSync(path.join(temporary,manifest.artifact.name),archive);
  const record={version:'0.2.0',sequence:2,platform:'windows-x64',distribution:'signed-release',signatureVerified:true,authenticodeVerified:true,archive:manifest.artifact.name,sourceCommit:SOURCE_COMMIT,archiveSha256:sha256(archive),manifestSha256:sha256(manifestBytes),publisher:manifest.artifact.authenticode.publisher,publisherName:manifest.artifact.authenticode.publisherName,thumbprint:manifest.artifact.authenticode.thumbprint,timestamped:true,expiresAt:EXPIRES,minimumVersion:'0.1.0'};
  fs.writeFileSync(path.join(temporary,'verification-windows-x64.json'),JSON.stringify(record));
  const options={directory:temporary,publicKey:pair.publicKey,now:NOW,verifyLive:false};
  const verified=verifyWindowsReleaseArtifacts(options);
  assert.equal(verified.signatureVerified,true);assert.equal(verified.authenticodeVerified,true);assert.equal(verified.version,'0.2.0');
  for(const modify of [
   ()=>fs.writeFileSync(path.join(temporary,manifest.artifact.name),Buffer.from('changed')),
   ()=>fs.writeFileSync(path.join(temporary,'verification-windows-x64.json'),JSON.stringify({...record,distribution:'unsigned-community'})),
   ()=>fs.writeFileSync(path.join(temporary,WINDOWS_UPDATE_SIGNATURE),'invalid'),
  ]){
   modify();
   assert.throws(()=>verifyWindowsReleaseArtifacts(options),/verification failed/);
   fs.writeFileSync(path.join(temporary,manifest.artifact.name),archive);
   fs.writeFileSync(path.join(temporary,WINDOWS_UPDATE_SIGNATURE),signature+'\n');
   fs.writeFileSync(path.join(temporary,'verification-windows-x64.json'),JSON.stringify(record));
  }
  assert.throws(()=>verifyWindowsReleaseArtifacts({...options,now:Date.parse('2030-01-01T00:00:00.000Z')}),/expired|verification failed/);
 } finally {fs.rmSync(temporary,{recursive:true,force:true});}
});

test('release automation requires Authenticode signing, timestamps and never publishes unsigned Windows artifacts',()=>{
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/verify.yml'),'utf8');
 const packageWindows=fs.readFileSync(path.join(root,'scripts/package-windows.mjs'),'utf8');
 const signer=fs.readFileSync(path.join(root,'scripts/sign-windows-release.mjs'),'utf8');
 const docs=fs.readFileSync(path.join(root,'docs/RELEASING.md'),'utf8')+fs.readFileSync(path.join(root,'SECURITY.md'),'utf8');
 for(const required of ['WINDOWS_CERTIFICATE_PFX_BASE64','WINDOWS_CERTIFICATE_PASSWORD','UPDATE_SIGNING_PRIVATE_KEY','scripts/sign-windows-release.mjs','scripts/verify-windows-release.mjs','signed-windows-x64','release-artifacts/*/windows-update-manifest.json'])assert.ok(workflow.includes(required),`workflow must contain ${required}`);
 assert.ok(!workflow.includes('unsigned-community'));
 assert.ok(!workflow.includes('verification-windows-x64.json')||workflow.includes('release-artifacts/*/verification-windows-x64.json'));
 assert.match(workflow,/if:.*workflow_dispatch.*startsWith\(github\.ref, 'refs\/tags\/v'\)/);
 assert.ok(packageWindows.includes("distribution:'unsigned-development'")&&!packageWindows.includes('unsigned-community'));
 for(const required of ["'sign'","'/tr'","'/td'","'verify'","inspectWindowsAuthenticode","signed-release"])assert.ok(signer.includes(required),`signer must contain ${required}`);
 for(const required of ['WINDOWS_CERTIFICATE_PFX_BASE64','WINDOWS_CERTIFICATE_PASSWORD','UPDATE_SIGNING_PRIVATE_KEY','signtool','timestamp'])assert.ok(docs.includes(required),`docs must document ${required}`);
 assert.ok(fs.readFileSync(path.join(root,'SECURITY.md'),'utf8').includes('Authenticode'));
 assert.ok(fs.readFileSync(path.join(root,'docs/tr/desktop.md'),'utf8').includes('Check for Updates'));
 assert.doesNotThrow(()=>parsePublicKey(fs.readFileSync(path.join(root,'desktop/windows/Resources/UpdatePublicKey.txt'),'utf8').trim()));
 const empty=fs.mkdtempSync(path.join(os.tmpdir(),'banana-windows-empty-'));
 try {
  const broken=spawnSync(process.execPath,[path.join(root,'scripts/verify-windows-release.mjs'),empty],{encoding:'utf8'});
  assert.equal(broken.status,1);assert.match(broken.stderr,/verification failed/);
 } finally {fs.rmSync(empty,{recursive:true,force:true});}
});
