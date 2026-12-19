import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const fail=()=>{throw new Error('Windows Authenticode inspection failed.');};
const safeName=name=>typeof name==='string'&&name.length>0&&name.length<=256&&/^(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(name);

export function inspectWindowsAuthenticode(root,files,{shell,scriptPath}={}) {
 if(process.platform!=='win32'||!root||!scriptPath||!Array.isArray(files)||files.length<1||files.length>64||files.some(name=>!safeName(name)))return fail();
 if(!fs.existsSync(scriptPath))return fail();
 const resolvedRoot=path.resolve(root);
 for(const name of files){const candidate=path.resolve(resolvedRoot,...name.split('/'));if(!candidate.startsWith(resolvedRoot+path.sep)||!fs.existsSync(candidate)||!fs.statSync(candidate).isFile())fail();}
 const candidates=shell?[shell]:['pwsh','powershell.exe','powershell'];
 let lastError;
 for(const executable of candidates){
  let output;
  try{output=execFileSync(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',scriptPath,'-Root',resolvedRoot,...files],{encoding:'utf8',maxBuffer:4*1024*1024,timeout:60_000,stdio:['ignore','pipe','pipe'],windowsHide:true});}
  catch(error){lastError=error;continue;}
  let parsed;try{parsed=JSON.parse(output.trim());}catch{fail();}
  const entries=Array.isArray(parsed)?parsed:[parsed];
  if(entries.length!==files.length)fail();
  return entries.map(entry=>{
   if(!entry||typeof entry!=='object'||!safeName(entry.name))fail();
   if(typeof entry.status!=='string')fail();
   return {
    name:entry.name,
    status:entry.status,
    subject:typeof entry.subject==='string'?entry.subject:null,
    publisherName:typeof entry.publisherName==='string'?entry.publisherName:null,
    thumbprint:typeof entry.thumbprint==='string'?entry.thumbprint.replace(/\s+/g,'').toUpperCase():null,
    eku:Array.isArray(entry.eku)?entry.eku.filter(value=>typeof value==='string').map(value=>value.trim().toUpperCase()):[],
    timestamped:entry.timestamped===true,
    timestamp:typeof entry.timestamp==='string'?entry.timestamp:null,
    notBefore:typeof entry.notBefore==='string'?entry.notBefore:null,
    notAfter:typeof entry.notAfter==='string'?entry.notAfter:null,
   };
  });
 }
 throw new Error('Windows Authenticode inspection failed.',{cause:lastError});
}
