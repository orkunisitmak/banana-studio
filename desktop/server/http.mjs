import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { timingSafeEqual } from 'node:crypto';
import { LOCAL_AUTH } from './context.mjs';

const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.gif':'image/gif','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4'};
const MEDIA_CSP = "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Saved people allow 20 MiB of JSON photos; a single saved reference
// allows 20 MiB of image bytes before base64 and the query envelope.
const LOCAL_QUERY_LIMIT = 4 * Math.ceil(20 * 1024 * 1024 / 3) + 64 * 1024;
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&timingSafeEqual(left,right);};
const json=(res,status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
const body=async(req,limit)=>{
  if(Number(req.headers['content-length'])>limit)throw new Error('LIMIT');
  const parts=[];let bytes=0;
  // Leaving a default async iterator early destroys the socket before we can send 413.
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    bytes+=chunk.length;
    if(bytes>limit)throw new Error('LIMIT');
    parts.push(chunk);
  }
  return Buffer.concat(parts,bytes);
};
const serveFile=(req,res,file,media=false)=>{
  let fd;
  try {
    let stat;
    try {
      stat=fs.lstatSync(file);
      if(stat.isFile()&&req.method!=='HEAD'&&stat.size) {
        // An upsert can replace the path while a stream is opening. Use the
        // same descriptor for the advertised byte range and the actual read.
        fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
        stat=fs.fstatSync(fd);
      }
    } catch {return json(res,404,{error:'File not found.'});}
    if(!stat.isFile())return json(res,404,{error:'File not found.'});
    const extension=path.extname(file).toLowerCase();
    if(media)res.setHeader('Content-Security-Policy',MEDIA_CSP);
    const safeMedia=/^\.(png|jpe?g|gif|svg|webp|avif|mp4|webm|mov|mp3|wav|m4a)$/.test(extension);
    res.setHeader('Content-Type',media&&!safeMedia?'application/octet-stream':MIME[extension]||'application/octet-stream');
    if(media&&!safeMedia)res.setHeader('Content-Disposition','attachment');
    res.setHeader('Accept-Ranges','bytes');
    const range=req.headers.range?.match(/^bytes=(\d*)-(\d*)$/i);let start=0,end=stat.size-1;
    if(req.headers.range&&!range){res.setHeader('Content-Range',`bytes */${stat.size}`);res.statusCode=416;return res.end();}
    if(range){if(!range[1]){start=Math.max(0,stat.size-Number(range[2]));}else{start=Number(range[1]);end=range[2]?Math.min(Number(range[2]),end):end;}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end){res.statusCode=416;res.setHeader('Content-Range',`bytes */${stat.size}`);return res.end();}res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${stat.size}`);}
    res.setHeader('Content-Length',Math.max(0,end-start+1));
    if(req.method==='HEAD'||!stat.size)return res.end();
    const reader=fs.createReadStream(file,{fd,start,end});
    fd=undefined; // The stream now closes it on completion, error or cancellation.
    pipeline(reader,res,error=>{if(error)res.destroy();});
  } finally {
    if(fd!==undefined)fs.closeSync(fd);
  }
};

export async function startLocalServer({ workspace, root, bootstrap, routes={}, onWake=()=>{} }) {
  if(!/^[a-f0-9]{64}$/.test(bootstrap))throw new Error('A native launch credential is required.');
  const cookieName='banana_'+bootstrap.slice(0,12);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: https:; font-src 'self'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    res.status=function(status){this.statusCode=status;return this;};res.json=function(value){json(this,this.statusCode||200,value);return this;};
    try {
      if(req.headers.host!==new URL(workspace.origin).host)return json(res,403,{error:'Invalid local host.'});
      const url=new URL(req.url,workspace.origin);
      if(req.headers.origin&&req.headers.origin!==workspace.origin)return json(res,403,{error:'Cross-origin requests are not allowed.'});
      if(url.pathname==='/local/bootstrap'&&req.method==='GET'){
        if(!equal(req.headers['x-banana-bootstrap'],bootstrap))return json(res,401,{error:'Native launch required.'});
        res.setHeader('Set-Cookie',`${cookieName}=${bootstrap}; HttpOnly; SameSite=Strict; Path=/`);res.statusCode=303;res.setHeader('Location','/');return res.end();
      }
      const cookie=String(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='))?.slice(cookieName.length+1);
      if(!equal(cookie,bootstrap))return json(res,401,{error:'Open this workspace in Banana Studio.'});
      req[LOCAL_AUTH]=true;
      if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==workspace.origin)return json(res,403,{error:'Local request origin required.'});
      if(url.pathname==='/api/workspace-config'&&req.method==='GET')return json(res,200,{mode:'local',...workspace.identity});
      if(url.pathname==='/local/query'&&req.method==='POST'){
        if(!String(req.headers['content-type']).startsWith('application/json'))return json(res,415,{error:'JSON is required.'});
        const plan=JSON.parse((await body(req,LOCAL_QUERY_LIMIT)).toString());
        return json(res,200,workspace.materialize(workspace.execute(plan,false)));
      }
      if(url.pathname==='/local/upload'&&req.method==='POST'){
        const key=decodeURIComponent(String(req.headers['x-media-path']||''));workspace.mediaPath(key);
        const contentType=String(req.headers['content-type']||'').trim()||undefined;
        const bytes=await body(req,512*1024*1024);return json(res,200,await workspace.upload(key,bytes,{upsert:req.headers['x-upsert']==='true',contentType}));
      }
      const media=url.pathname.match(/^\/storage\/v1\/object\/authenticated\/media\/(.+)$/);
      if(media&&['GET','HEAD'].includes(req.method))return serveFile(req,res,workspace.mediaPath(decodeURIComponent(media[1])),true);
      if(url.pathname==='/local/health'&&req.method==='GET')return json(res,200,{ready:true});
      if(url.pathname.startsWith('/api/')) {
        const routeKey=url.pathname.slice(5);const route=Object.hasOwn(routes,routeKey)&&typeof routes[routeKey]==='function'?routes[routeKey]:null;if(!route)return json(res,404,{error:'This feature is not available in local mode.'});
        req.query=Object.fromEntries(url.searchParams);req.body=undefined;
        if(req.method==='POST')req.body=JSON.parse((await body(req,16*1024*1024)).toString()||'{}');
        await route(req,res);onWake();return;
      }
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed.'});
      const relative=decodeURIComponent(url.pathname);if(relative.includes('\0')||relative.includes('\\')||relative.split('/').some(p=>p==='..'||p.startsWith('.')))return json(res,404,{error:'File not found.'});
      const file=path.resolve(root,'.'+relative);if(!file.startsWith(path.resolve(root)+path.sep)&&file!==path.resolve(root))return json(res,404,{error:'File not found.'});
      return serveFile(req,res,relative==='/'?path.join(root,'index.html'):file);
    } catch(error) {
      const oversized=error.message==='LIMIT';
      if(oversized)req.resume();
      if(!res.headersSent)json(res,oversized?413:400,{error:oversized?'The file exceeds the local upload limit.':'The local request could not be completed.'});
      else res.end();
    }
  });
  server.requestTimeout=600_000;server.headersTimeout=20_000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  workspace.origin=`http://127.0.0.1:${server.address().port}`;
  return { server,origin:workspace.origin,close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}) };
}
