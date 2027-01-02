import { isProviderChoice, upgradeModelId, upgradeProviderPreferences } from '../../src/lib/providers.ts';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WorkspaceQuery } from '../shared/query.mjs';

const TABLES = new Set(['generations','folders','templates','reference_images','saved_people','usage_logs','usage_cost_checks','provider_tasks','profiles','authorized_emails']);
const INTERNAL = new Set(['usage_cost_checks','provider_tasks','profiles','authorized_emails']);
// Mirrors public.record_usage_costs: the waits after each missing charge.
const COST_RETRY_MS = [10*60_000,3_600_000,6*3_600_000,86_400_000,3*86_400_000];
const ACTIVE_JOBS = "FROM jobs WHERE json_extract(payload,'$.state') NOT IN ('completed','failed') AND json_extract(payload,'$.userId')=?";
const fail = (message, code = 'LOCAL_VALIDATION') => ({ data: null, error: { message, code } });
const textModels = new Set(['claude-opus-5.5','gemini-4-hydrogen','gemini-4-neon','gpt-6.2-sol','gpt-6.3-astra']);
const textFeatures = new Set(['enhance','video_enhance','variation','brainstorm']);
// Mirrors public.get_spending_status: conservative per-unit reserves for
// usage_logs rows without a usable cost (highest listed per-image price, or
// $1.00 fallback). Stored estimated_cost stays untouched.
export const UNKNOWN_COST_FALLBACK_USD = 1.00;
export const UNKNOWN_COST_RESERVE_USD = Object.freeze({
  'gemini-3.1-flash-image-preview': 0.162,
  'seedream-5.5': 0.17,
  'gemini-3-pro-image-preview': 0.30,
  'gemini-nano-banana-2.1': 0.30,
  'gemini-nano-banana-3': 0.50,
  'gpt-image-2-beta': 0.84,
  'gpt-image-2.5-sunburst': 1.00,
  'gpt-image-2.6-sunburst': 1.00,
  'gpt-image-2.6-flare': 1.00,
});
const unknownCostReserve = row => {
  const unit = typeof row.model === 'string' && Object.hasOwn(UNKNOWN_COST_RESERVE_USD, row.model)
    ? UNKNOWN_COST_RESERVE_USD[row.model] : UNKNOWN_COST_FALLBACK_USD;
  const raw = row.image_count == null || row.image_count === '' ? 1 : Number(row.image_count);
  const count = Number.isFinite(raw) ? Math.max(1, Math.trunc(raw)) : 1;
  return unit * count;
};
const clone = value => JSON.parse(JSON.stringify(value));
const ownField = (row, field) => {
  if (typeof field !== 'string' || !/^[a-z_][a-z0-9_]*(?:->>?[a-z0-9_]+)*$/i.test(field)) throw new Error('Invalid field.');
  const parts = field.split(/->>?/); return parts.reduce((v,p) => v == null ? null : Object.hasOwn(v,p) ? v[p] : null, row);
};
const localMediaKey = value => {
  // Most strings in a result are IDs, prompts or inline photos, not URLs.
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (!['127.0.0.1','localhost'].includes(url.hostname)) return null;
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated|sign|public)\/media\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch { return null; }
};
const mediaUrlFor = (origin, key) => `${origin}/storage/v1/object/authenticated/media/${key.split('/').map(encodeURIComponent).join('/')}`;
// A jsonb snapshot from a read has the current loopback port, while the stored
// metadata can predate a restart. Compare the same local objects by key.
const canonical = value => {
  if (typeof value === 'string') {
    const key = localMediaKey(value);
    return key ? mediaUrlFor('http://127.0.0.1', key) : value;
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
};
const equal = (x, value) => {
  if (!x || typeof x !== 'object' || typeof value !== 'string') return x === value;
  try { return JSON.stringify(canonical(x)) === JSON.stringify(canonical(JSON.parse(value))); } catch { return false; }
};
const wildcard = pattern => new RegExp('^' + String(pattern).replace(/\\([\\%_])|([%_])|([.*+?^${}()|[\]\\])/g, (_,escaped,wild,special) => escaped ? escaped.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') : wild === '%' ? '.*' : wild === '_' ? '.' : '\\'+special) + '$', 'i');
const filter = (row, { column, operator, value }) => {
  const x = ownField(row,column);
  if (operator?.startsWith('not.')) return !filter(row,{ column, operator:operator.slice(4), value });
  switch(operator) {
    case 'eq': return equal(x, value);
    case 'neq': return x !== value;
    case 'is': return value === null ? x == null : x === value;
    case 'gt': return x > value; case 'gte': return x >= value;
    case 'lt': return x < value; case 'lte': return x <= value;
    case 'in': if (value instanceof Set) return value.has(x); if (!Array.isArray(value)) throw new Error('Invalid list.'); return value.includes(x);
    case 'ilike': case 'like': return wildcard(value).test(String(x ?? ''));
    case 'contains': return Array.isArray(x) && Array.isArray(value) && value.every(v=>x.includes(v));
    default: throw new Error('Unsupported filter.');
  }
};
const unquote = value => value.startsWith('"') ? value.slice(1,-1).replace(/\\(.)/g,'$1') : value;
// Gallery history reads: newest first for one owner, optionally below the last row of the previous page.
const galleryPage = (plan, filters, order) => {
  if (plan.count || order.length!==2 || order[0].column!=='created_at' || order[0].ascending!==false || order[1].column!=='id' || order[1].ascending===false) return null;
  const cursor = plan.or ? /^created_at\.lt\.(\d+),id\.gt\.("(?:\\.|[^"\\])*")$/.exec(plan.or) : null;
  const owner = filters.find(f => f.column==='user_id' && f.operator==='eq' && typeof f.value==='string');
  const newest = cursor && filters.find(f => f.column==='created_at' && f.operator==='lte' && f.value===Number(cursor[1]));
  if ((plan.or && !newest) || filters.length !== (owner ? 1 : 0) + (newest ? 1 : 0)) return null;
  return { owner: owner?.value ?? null, createdAt: newest ? newest.value : null, id: newest ? unquote(cursor[2]) : null };
};
// Match the gallery's named-person facets, excluding non-identity reference roles.
const searchPeople = references => [...new Set((Array.isArray(references) ? references : [])
  .filter(ref => ref && !ref.isFirstFrame && !ref.isLastFrame && !ref.isDraftImage && !ref.isVideoContext
    && ((Number.isInteger(ref.personId) && ref.personId > 0 && ref.personId <= 9999) || ref.isSubjectImage || ref.isSecondPerson))
  .map(ref => typeof ref.personName === 'string' ? ref.personName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 40) : '')
  .filter(Boolean))];
const project = (row, columns = '*') => {
  if (columns === '*') return row;
  if (typeof columns !== 'string' || columns.length > 4000) throw new Error('Invalid selection.');
  return Object.fromEntries(columns.split(',').map(s=>s.trim()).filter(Boolean).map(field=>{
    const [alias, source] = field.includes(':') ? field.split(':') : [field,field];
    if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) throw new Error('Invalid column.');
    return [alias, ownField(row,source)];
  }));
};

export class LocalWorkspace {
  #readRecord;
  #writeRecord;
  #idleVersion;
  #waitingUploads=new Set();

  constructor(directory) {
    fs.mkdirSync(directory,{ recursive:true, mode:0o700 }); fs.chmodSync(directory,0o700);
    this.directory=fs.realpathSync(directory);
    this.mediaRoot=path.join(this.directory,'media'); fs.mkdirSync(this.mediaRoot,{recursive:true,mode:0o700});
    if (fs.lstatSync(this.mediaRoot).isSymbolicLink()) throw new Error('Media symlinks are not allowed.');
    fs.chmodSync(this.mediaRoot,0o700);
    this.db=new DatabaseSync(path.join(directory,'workspace.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS records (collection TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(collection,id)); CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY,payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY,payload TEXT NOT NULL);');
    this.#readRecord=this.db.prepare('SELECT payload FROM records WHERE collection=? AND id=?');
    this.#writeRecord=this.db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)');
    const identity=this.setting('identity') || { userId:randomUUID(), sessionId:randomUUID() };this.setting('identity',identity);this.identity=identity;
    const routes = this.setting('providerRoutes');
    if (routes && (Object.hasOwn(routes,'gpt-image-2.5-sunburst') || Object.hasOwn(routes,'seedance-2.0') || Object.keys(routes).some(id => upgradeModelId(id) !== id))) this.setting('providerRoutes',upgradeProviderPreferences(routes));
    this.user={id:identity.userId,email:'local@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z'};
    this.put('profiles',this.user.id,{...this.user,display_name:'My workspace',role:'admin'});
    this.put('authorized_emails','local',{id:'local',email:this.user.email,is_active:true});
    for(const file of ['workspace.sqlite','workspace.sqlite-wal','workspace.sqlite-shm']) { const p=path.join(directory,file);if(fs.existsSync(p))fs.chmodSync(p,0o600); }
    this.origin='http://127.0.0.1';
  }
  setting(key,value) { if(value!==undefined)this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key,JSON.stringify(value));const row=this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);return row?JSON.parse(row.value):null; }
  all(table) { return Array.from(this.db.prepare('SELECT payload FROM records WHERE collection=?').iterate(table), r=>JSON.parse(r.payload)); }
  get(table,id) { const row=this.#readRecord.get(table,id); return row?JSON.parse(row.payload):null; }
  put(table,id,value) { this.#writeRecord.run(table,String(id),JSON.stringify(value)); }
  #mediaLocation(key) {
    if(!this.db.isOpen)throw new Error('Local workspace is closed.');
    if(typeof key!=='string'||key.length>800||!key||key.includes('\\')||key.includes('\0'))throw new Error('Invalid media path.');
    const parts=key.split('/');
    if(parts.some(p=>!p||p.startsWith('.')))throw new Error('Invalid media path.');
    if(process.platform==='win32'&&parts.some(p=>/[<>:"|?*]/.test(p)||/[. ]$/.test(p)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw new Error('Invalid Windows media path.');
    const file=path.resolve(this.mediaRoot,key);if(!file.startsWith(this.mediaRoot+path.sep))throw new Error('Invalid media path.');
    return {file,parts};
  }
  // One synchronous batch can pass a set of folders it has already checked, so
  // files that share a folder do not repeat its lstat (about 0.1 ms on Windows).
  #mediaEntry(key,checkedFolders) {
    const {file,parts}=this.#mediaLocation(key);
    let current=this.mediaRoot;
    // lstat also catches dangling links, which existsSync silently skips.
    for (let i=0;;i++) {
      if(i===parts.length||!checkedFolders?.has(current)) {
        const stat=fs.lstatSync(current,{throwIfNoEntry:false});
        if(stat?.isSymbolicLink())throw new Error('Media symlinks are not allowed.');
        if(!stat||i===parts.length)return {file,stat};
        checkedFolders?.add(current);
      }
      current=path.join(current,parts[i]);
    }
  }
  mediaPath(key) { return this.#mediaEntry(key).file; }
  mediaKey(value) { return localMediaKey(value); }
  // A URL opens nothing by itself: every read of the file goes through mediaPath, which
  // checks for links. Gallery pages build hundreds of URLs, so this stays off the disk.
  mediaUrl(key) { this.#mediaLocation(key);return mediaUrlFor(this.origin,key); }
  #hasMedia(key,checkedFolders) { return this.#mediaEntry(key,checkedFolders).stat?.isFile() ?? false; }
  #haveMedia(keys) { const checkedFolders=new Set();return keys.map(key=>this.#hasMedia(key,checkedFolders)); }
  #cancelWaitingUploads(file) {
    for(const upload of this.#waitingUploads) {
      if(file!==undefined&&upload.target!==file)continue;
      this.#waitingUploads.delete(upload);
      upload.discard();
    }
  }
  #removeMedia(keys) {
    const files=keys.map(key=>{
      const {file,stat}=this.#mediaEntry(key);
      if(stat&&!stat.isFile())throw new Error('Invalid media file.');
      return file;
    });
    for(const file of files) {
      fs.rmSync(file,{force:true});
      this.#cancelWaitingUploads(file);
    }
  }
  materialize(value) { if(typeof value==='string'){const key=this.mediaKey(value);return key?this.mediaUrl(key):value;}if(Array.isArray(value))return value.map(v=>this.materialize(v));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,this.materialize(v)]));return value; }
  async upload(key,bytes,options={}) {
    const target=this.mediaPath(key);fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
    if(fs.existsSync(target)&&!options.upsert)return fail('Media already exists.','23505');
    const temp=target+'.'+randomUUID()+'.tmp';
    const discard=()=>{try{fs.rmSync(temp,{force:true});}catch{/* Preserve the original write or rename error. */}};
    try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});}
    catch(error){if(error.code!=='EEXIST')discard();throw error;}
    // Windows cannot replace a file while another handle has it open (the gallery streaming it, an antivirus scan).
    // Retry briefly, as those handles close, and never leave the temporary copy behind.
    // Each check and rename runs without yielding, so an upload that created the file meanwhile is never overwritten.
    for(let attempt=1;;attempt++) {
      if(attempt>1&&!options.upsert&&fs.existsSync(target)){discard();return fail('Media already exists.','23505');}
      try{fs.renameSync(temp,target);break;}
      catch(error) {
        if(attempt>=10||!['EPERM','EACCES','EBUSY'].includes(error.code)){discard();throw error;}
        // Removal or shutdown during the wait must not leave a temp file or
        // let a delayed rename recreate a deleted object.
        const pending={target,discard};
        this.#waitingUploads.add(pending);
        await new Promise(resolve=>setTimeout(resolve,attempt*50));
        if(!this.#waitingUploads.delete(pending))return {data:null,error:{statusCode:409,message:'Local media upload cancelled.'}};
      }
    }
    return {data:{path:key},error:null};
  }
  storage() { return { upload:async(key,data,options)=>this.upload(key,Buffer.isBuffer(data)?data:Buffer.from(await data.arrayBuffer()),options),
    download:async key=>{
      try {
        const {file,stat}=this.#mediaEntry(key);
        if(stat?.isFile())return {data:new Blob([fs.readFileSync(file)]),error:null};
      } catch(error) {
        // Strict archive recovery treats 404 as definitive absence. A busy
        // file or an I/O error must leave the paid job observable for retry.
        if(error.code&&error.code!=='ENOENT')return {data:null,error:{statusCode:503,message:'Local media could not be read.'}};
      }
      return {data:null,error:{statusCode:404,message:'Local media not found.'}};
    },
    createSignedUrl:async key=>this.#hasMedia(key)?{data:{signedUrl:mediaUrlFor(this.origin,key)},error:null}:{data:null,error:{statusCode:404,message:'Local media not found.'}},
    createSignedUrls:async keys=>({data:this.#haveMedia(keys).map((exists,i)=>
      ({path:keys[i],signedUrl:exists?mediaUrlFor(this.origin,keys[i]):'',error:exists?null:'Not found'})),error:null}),
    remove:async keys=>{this.#removeMedia(keys);return {data:keys,error:null};} }; }
  client(trusted = true) { const send=async (plan,signal)=>{signal?.throwIfAborted();return this.materialize(this.execute(plan,trusted));};return { from:table=>new WorkspaceQuery(send,table),rpc:(rpc,args)=>new WorkspaceQuery(send,undefined,rpc,args),storage:{from:bucket=>{if(bucket!=='media')throw new Error('Unknown media bucket.');return this.storage();}} }; }
  #transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result=run();
      this.db.exec('COMMIT');
      return result;
    } catch(error) {
      if(this.db.isTransaction)this.db.exec('ROLLBACK');
      throw error;
    }
  }
  execute(plan,trusted=false) {
    try {
      if(!plan||typeof plan!=='object'||Array.isArray(plan))throw new Error('Invalid workspace operation.');
      if(plan.rpc)return {data:this.rpc(plan.rpc,plan.args||{},trusted),error:null};
      if(plan.storage){if(!Array.isArray(plan.paths)||plan.paths.length>1000)throw new Error('Invalid media request.');if(plan.storage==='stat')return {data:this.#haveMedia(plan.paths).map(exists=>({exists})),error:null};if(plan.storage==='remove'){this.#removeMedia(plan.paths);return {data:[],error:null};}throw new Error('Invalid media operation.');}
      const { table, operation='select', filters=[], order=[] }=plan;
      if(!TABLES.has(table)||!['select','insert','upsert','update','delete'].includes(operation)||(!trusted&&INTERNAL.has(table)&&operation!=='select'))throw new Error('Unsupported workspace operation.');
      if(!Array.isArray(filters)||filters.length>30||!Array.isArray(order)||order.length>10)throw new Error('Invalid filters.');
      const from=plan.range?.[0]??0,to=plan.range?.[1];
      if(!Number.isSafeInteger(from)||from<0||(to!=null&&(!Number.isSafeInteger(to)||to<from)))throw new Error('Invalid range.');
      const limit=plan.limit??(to!=null?to-from+1:10000);
      if(!Number.isSafeInteger(limit)||limit<0||limit>10000)throw new Error('Invalid limit.');
      const run=()=>this.#query(plan,operation,filters,order,from,limit);
      return operation==='select'?run():this.#transaction(run);
    } catch(error) {
      if(error.code==='PGRST116')return fail('The requested row was not found or is ambiguous.',error.code);
      return fail(error.code==='23505'?'Row already exists.':'Local workspace operation could not be completed.',error.code||'LOCAL_VALIDATION');
    }
  }
  #query(plan,operation,filters,order,from,limit) {
    const {table}=plan;
    const returning=operation==='select'||plan.returning||plan.single||plan.columns!=null;
    let columns=plan.columns,rows;
    if(operation==='insert'||operation==='upsert') {
      const values=Array.isArray(plan.value)?plan.value:[plan.value];
      if(values.length>1000)throw new Error('Too many rows.');
      const written=new Map();
      for(const value of values){
        if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid row.');
        const cloned=clone(value);
        const taskKey=table==='provider_tasks'&&cloned.id==null;
        const rawId=cloned.id??(taskKey?`${cloned.provider}:${cloned.task_id}`:table==='usage_cost_checks'?cloned.usage_log_id:randomUUID()),rowId=String(rawId);
        if(taskKey ? typeof cloned.task_id!=='string'||cloned.task_id.length>200 : rowId.length>200)throw new Error('Invalid row ID.');
        const old=written.get(rowId)??this.get(table,rowId);
        if(old&&operation==='insert')throw Object.assign(new Error('Row already exists.'),{code:'23505'});
        if(old&&plan.ignoreDuplicates===true)continue;
        written.set(rowId,{created_at:Date.now(),user_id:this.user.id,...old,...cloned,id:rawId});
      }
      rows=[...written.values()];
      for(const row of rows)this.put(table,row.id,row);
    } else {
      if(operation!=='select'&&!filters.length)throw new Error('A mutation needs an explicit filter.');
      const gallery=operation==='select'?galleryPage(plan,filters,order):null;
      if(operation==='select'&&!limit&&!plan.count)rows=[];
      else if(gallery) {
        // Gallery pages: sort only keys, not the potentially large photos in
        // every payload. The open cursor keeps the reads on one snapshot.
        const {owner,createdAt,id:after}=gallery;
        const page=this.db.prepare(`SELECT id FROM records WHERE collection=?
          AND (? IS NULL OR json_extract(payload,'$.user_id')=?)
          AND (? IS NULL OR json_extract(payload,'$.created_at')<? OR (json_extract(payload,'$.created_at')=? AND id>?))
          ORDER BY json_extract(payload,'$.created_at') DESC,id LIMIT ? OFFSET ?`);
        // Project each record before reading the next one so a page of
        // summaries never retains a page of embedded reference photos.
        rows=Array.from(page.iterate(table,owner,owner,createdAt,createdAt,createdAt,after,limit,from),({id})=>plan.head?null:project(this.get(table,id),columns));
        columns='*';
        order=[];
        from=0;
      } else rows=this.#matchingRows(table,filters,plan.or,operation==='delete'&&!returning);
      if(operation==='update') {
        if(!plan.value||typeof plan.value!=='object'||Array.isArray(plan.value))throw new Error('Invalid update.');
        const patch=clone(plan.value);
        for(const [index,row] of rows.entries()) {
          if(Object.hasOwn(patch,'id')&&patch.id!==row.id)throw new Error('Row IDs cannot change.');
          rows[index]={...row,...patch};
          this.put(table,row.id,rows[index]);
        }
      } else if(operation==='delete') {
        const remove=this.db.prepare('DELETE FROM records WHERE collection=? AND id=?');
        for(const row of rows)remove.run(table,String(row.id));
      }
    }
    const count=rows.length;
    const result={data:null,error:null,...(plan.count?{count}:{})};
    // As in PostgREST, only .select() requests the mutated records. In
    // particular, a bulk delete must not send all removed photos back.
    if(!returning)return result;
    if(order.length)rows.sort((a,b)=>{for(const item of order){const x=ownField(a,item.column),y=ownField(b,item.column);if(x!==y)return (x<y?-1:1)*(item.ascending===false?-1:1);}return 0;});
    if(from||limit<count)rows=rows.slice(from,from+limit);
    if(plan.single&&(rows.length>1||(plan.single===true&&!rows.length)))throw Object.assign(new Error('Invalid cardinality.'),{code:'PGRST116'});
    if(!plan.head) {
      if(columns!==undefined&&columns!=='*')rows=rows.map(row=>project(row,columns));
      result.data=plan.single?(rows[0]??null):rows;
    }
    return result;
  }
  #matchingRows(table,filters,or,idsOnly) {
    let ors;
    if(or) {
      if(typeof or!=='string'||or.length>2000)throw new Error('Invalid filter.');
      // As in PostgREST, a quoted value may contain commas and dots.
      ors=(or.match(/(?:"(?:\\.|[^"\\])*"|[^",])+/g)??[]).map(v=>{const [column,operator,...value]=v.split('.');const raw=value.join('.');return {column,operator,value:raw==='true'?true:raw==='false'?false:unquote(raw)};});
    }
    // Narrow by the existing composite key first. Still apply every predicate
    // (including owner, status and metadata snapshots) to the stored row.
    const byId=filters.find(f=>f.column==='id'&&f.operator==='eq');
    const byIds=filters.find(f=>f.column==='id'&&f.operator==='in'&&Array.isArray(f.value));
    const checks=byIds?filters.map(f=>f===byIds?{...f,value:new Set(f.value)}:f):filters;
    const matches=row=>checks.every(f=>filter(row,f))&&(!ors||ors.some(f=>filter(row,f)));
    if(byId) {
      const row=this.get(table,String(byId.value));
      return row&&matches(row)?[row]:[];
    }
    const records=byIds
      ?this.db.prepare('SELECT payload FROM records WHERE collection=? AND id IN (SELECT CAST(value AS TEXT) FROM json_each(?))').iterate(table,JSON.stringify(byIds.value))
      :this.db.prepare('SELECT payload FROM records WHERE collection=?').iterate(table);
    const rows=[];
    for(const {payload} of records) {
      const row=JSON.parse(payload);
      if(matches(row))rows.push(idsOnly?{id:row.id}:row);
    }
    return rows;
  }
  rpc(name,args,trusted) {
    if(name==='get_provider_preferences'){
      if(args.p_expected_user_id != null && args.p_expected_user_id !== this.user.id) throw new Error('Workspace changed.');
      const preferences = this.setting('providerRoutes')||{};
      return args.p_include_policy === true ? {preferences,personal:preferences,policy:{},canManage:false} : preferences;
    }
    if(name==='save_provider_preference'){
      if(args.p_expected_user_id !== this.user.id || !isProviderChoice(args.p_model,args.p_provider)) throw new Error('Unsupported provider choice.');
      const routes = this.setting('providerRoutes')||{};
      if (!args.p_if_missing || !Object.hasOwn(routes,args.p_model)) this.setting('providerRoutes',{...routes,[args.p_model]:args.p_provider});
      return true;
    }
    if(name==='get_text_model_preferences'||name==='save_text_model_preferences') {
      const previous = this.setting('textPreferences') || {model:'claude-opus-5.5',thinkingLevel:'MEDIUM',reasoningEffort:'medium'};
      let prefs = {...previous,model:upgradeModelId(previous.model),featureModels:previous.featureModels || {}};
      if(name.startsWith('save')){
        if(args.p_expected_user_id !== this.user.id || args.p_scope !== 'me') throw new Error('Unsupported workspace scope.');
        const featureModels = args.p_feature_models === undefined ? prefs.featureModels : args.p_feature_models;
        if (!textModels.has(args.p_model) || !['LOW','MEDIUM','HIGH'].includes(args.p_gemini_thinking)
          || !['low','medium','high','xhigh','max'].includes(args.p_openai_reasoning) || !featureModels || typeof featureModels !== 'object'
          || Array.isArray(featureModels) || Object.entries(featureModels).some(([feature,id]) => !textFeatures.has(feature) || !textModels.has(id))) throw new Error('Invalid text preferences.');
        prefs = {model:args.p_model,thinkingLevel:args.p_gemini_thinking,reasoningEffort:args.p_openai_reasoning,featureModels};
        this.setting('textPreferences',prefs);
      }
      return {...prefs,source:'personal',canSaveAll:false,revision:1};
    }
    // A local workspace has one person, so its monthly budget applies to them
    // directly; unlike the hosted workspace there is no admin exemption.
    if(name==='get_spending_status')return this.spendingStatus();
    if(name==='set_spending_limit'){
      const limit=args.p_limit_usd==null?null:Number(args.p_limit_usd);
      if(args.p_scope!=='workspace'||!['limit','none'].includes(args.p_mode)||(args.p_mode==='limit'&&(limit==null||!Number.isFinite(limit)||limit<0||limit>1000000)))throw new Error('Invalid spending limit.');
      this.setting('spendingLimit',{monthlyLimitUsd:args.p_mode==='limit'?limit:null});return this.spendingStatus();
    }
    if(name==='get_gallery_search_people') {
      const page=this.db.prepare(`SELECT id,payload FROM records WHERE collection='generations'
        AND id>? AND json_extract(payload,'$.user_id')=? ORDER BY id LIMIT ?`);
      const limit=Math.max(1,Math.min(500,args.p_limit??500));
      return Array.from(page.iterate(args.p_after_id??'',args.p_owner_id??this.user.id,limit),
        ({id,payload})=>({id,people:searchPeople(JSON.parse(payload).reference_images)}));
    }
    if(!trusted)throw new Error('This operation belongs to the local worker.');
    return this.workerRpc(name,args);
  }
  spendingStatus(now=new Date()) {
    const periodStart=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1);
    const time=value=>typeof value==='number'?value:Date.parse(value);
    // Same rule as the hosted workspace: a missing or unusable cost (null,
    // NaN, Infinity, text) stays untouched in usage_logs and is counted here at
    // a conservative per-unit reserve rather than as free or an instant lockout.
    let spent=0,unknownCostRequests=0;
    for(const {payload} of this.db.prepare("SELECT payload FROM records WHERE collection='usage_logs'").iterate()){
      const row=JSON.parse(payload);
      if(!(time(row.created_at)>=periodStart))continue;
      const cost=row.estimated_cost==null||row.estimated_cost===''?NaN:Number(row.estimated_cost);
      if(Number.isFinite(cost))spent+=Math.max(0,cost);
      else { unknownCostRequests++; spent+=this.#linkedEstimate(row.id)??unknownCostReserve(row); }
    }
    if(Number.isFinite(spent))spent=Number(spent.toFixed(6));
    const held=this.#openReservations(now).map(r=>r.estimated_cost??unknownCostReserve({model:r.model,image_count:r.units}));
    const reservedUsd=Number(held.reduce((sum,usd)=>sum+usd,0).toFixed(6));
    const limit=this.setting('spendingLimit')?.monthlyLimitUsd??null;
    return {userId:this.user.id,limitUsd:limit,spentUsd:spent,unknownCostRequests,reservedUsd,reservedRequests:held.length,source:limit==null?'none':'workspace',workspaceLimitUsd:limit,periodStart:new Date(periodStart).toISOString(),blocked:limit!=null&&Number((spent+reservedUsd).toFixed(6))>=limit};
  }
  // Mirrors private.spending_reservations: a held estimate counts only while its
  // own job or request is open and its usage record does not exist yet.
  #openReservations(now) {
    const open=this.db.prepare(`SELECT r.payload FROM jobs j JOIN records r ON r.collection='spending_reservations' AND r.id='job:'||j.id
      WHERE json_extract(j.payload,'$.state')='dispatched' OR (json_extract(j.payload,'$.state') IN ('queued','preparing')
        AND EXISTS(SELECT 1 FROM records g WHERE g.collection='generations' AND g.id=j.id))
      UNION ALL SELECT r.payload FROM ledger l JOIN records r ON r.collection='spending_reservations' AND r.id='request:'||l.id
      WHERE json_extract(l.payload,'$.state')='accepted' AND json_extract(l.payload,'$.at')>?`);
    return open.all(now.getTime()-600_000).map(row=>JSON.parse(row.payload)).filter(r=>!r.usage_log_id||!this.get('usage_logs',r.usage_log_id));
  }
  #linkedEstimate(usageLogId) {
    const row=this.db.prepare(`SELECT json_extract(payload,'$.estimated_cost') AS usd FROM records
      WHERE collection='spending_reservations' AND json_extract(payload,'$.usage_log_id')=?`).get(String(usageLogId));
    return row?.usd??null;
  }
  // As private.spending_denial: a known price must fit in what is left.
  #spendingDenial(estimate) {
    const status=this.spendingStatus();
    if(status.limitUsd==null||(!status.blocked&&Number((status.spentUsd+status.reservedUsd+(estimate??0)).toFixed(6))<=status.limitUsd))return null;
    return {...status,requestUsd:estimate??null};
  }
  #reserve(key,model,a) {
    this.put('spending_reservations',key,{model,units:a.p_units??1,estimated_cost:a.p_estimated_cost??null,created_at:Date.now()});
  }
  job(id,value) {
    if(value!==undefined) {
      this.db.prepare('INSERT OR REPLACE INTO jobs VALUES (?,?)').run(id,JSON.stringify(value));
      this.#idleVersion=undefined;
      return value;
    }
    const row=this.db.prepare('SELECT payload FROM jobs WHERE id=?').get(id);
    return row?JSON.parse(row.payload):null;
  }
  pendingJobs() {
    // The worker wakes every five seconds even in an idle workspace. Local
    // writes invalidate this hint above; data_version covers other connections.
    const version=this.db.prepare('PRAGMA data_version').get().data_version;
    if(version===this.#idleVersion)return [];
    const active=this.db.prepare(`SELECT payload ${ACTIVE_JOBS}`);
    const jobs=Array.from(active.iterate(this.user.id),row=>JSON.parse(row.payload));
    if(!jobs.length)this.#idleVersion=version;
    return jobs;
  }
  #jobGeneration(job) {
    const row=this.get('generations',job.id);
    return row?.user_id===job.userId?row:null;
  }
  workerRpc(name,a) { return this.#transaction(()=>this.workerOperation(name,a)); }
  workerOperation(name,a) {
    if(name==='start_request_within_limit') {
      const denial=this.#spendingDenial(a.p_estimated_cost);
      if(denial)return {...denial,allowed:false,reason:'spending'};
      const result=this.workerOperation('start_openai_request',a);
      if(a.p_model&&result.allowed)this.#reserve(`request:${a.p_id}`,a.p_model,a);
      return result;
    }
    if(name==='enqueue_image_job_within_limit') {
      const denial=this.job(a.p_id)?null:this.#spendingDenial(a.p_estimated_cost);
      if(denial)return {...denial,error:'limit'};
      const result=this.workerOperation('enqueue_image_job',a);
      if(result.created)this.#reserve(`job:${a.p_id}`,a.p_payload.model,a);
      return result;
    }
    if(name==='link_spending_usage') {
      const key=a.p_request_id?`request:${a.p_request_id}`:`job:${a.p_job_id}`,held=this.get('spending_reservations',key);
      if(held&&!held.usage_log_id)this.put('spending_reservations',key,{...held,usage_log_id:a.p_usage_log_id});
      return true;
    }
    if(name==='start_openai_request') {
      if(a.p_kind==='image'&&a.p_generation_id) {
        const pending=this.db.prepare(`SELECT 1 FROM ledger WHERE json_extract(payload,'$.generationId')=?
          AND json_extract(payload,'$.kind')='image' AND json_extract(payload,'$.state') IS NOT 'rejected' LIMIT 1`);
        if(pending.get(a.p_generation_id)||this.job(a.p_generation_id)?.dispatchedAt)return {allowed:false,reason:'duplicate'};
      }
      this.db.prepare('INSERT INTO ledger VALUES (?,?)').run(a.p_id,JSON.stringify({id:a.p_id,kind:a.p_kind,generationId:a.p_generation_id,state:'accepted',at:Date.now()}));
      return {allowed:true};
    }
    if(name==='finish_openai_request') { const r=this.db.prepare('SELECT payload FROM ledger WHERE id=?').get(a.p_id),entry=r&&JSON.parse(r.payload);if(entry?.state==='accepted')this.db.prepare('UPDATE ledger SET payload=? WHERE id=?').run(JSON.stringify({...entry,state:a.p_outcome,providerRequestId:a.p_provider_request_id,status:a.p_provider_status}),a.p_id);return true; }
    if(name==='record_usage_costs') {
      let recorded=0;
      for(const check of this.all('usage_cost_checks')) {
        if(!check.next_check_at||!a.p_request_ids.includes(check.request_id))continue;
        const usd=a.p_costs?.[check.request_id],attempts=(check.attempts||0)+1,wait=COST_RETRY_MS[attempts-1];
        if(typeof usd==='number'&&usd>=0) {
          const log=this.get('usage_logs',check.usage_log_id),row=check.generation_id&&this.get('generations',check.generation_id);
          if(log)this.put('usage_logs',log.id,{...log,estimated_cost:usd});
          if(row)this.put('generations',row.id,{...row,metadata:{...row.metadata,generationCost:{usd,source:'provider_actual'}}});
          this.put('usage_cost_checks',check.id,{...check,attempts,next_check_at:null,outcome:'recorded'});recorded++;
        } else this.put('usage_cost_checks',check.id,{...check,attempts,next_check_at:wait?new Date(Date.now()+wait).toISOString():null,outcome:wait?null:'unavailable'});
      }
      return recorded;
    }
    if(name==='enqueue_image_job') {
      if(a.p_user_id!=null&&a.p_user_id!==this.user.id)return {error:'session'};
      const existing=this.job(a.p_id);
      if(existing)return existing.userId===this.user.id?{state:existing.state,created:false}:{error:'conflict'};
      if(this.db.prepare(`SELECT 1 ${ACTIVE_JOBS} LIMIT 1 OFFSET 99`).get(this.user.id))return {error:'full'};
      if(this.get('generations',a.p_id))return {error:'exists'};
      const model = a.p_payload.model;
      if (typeof model === 'string' && model.startsWith('gpt-image-') && !isProviderChoice(model,'auto')) throw new Error('Unsupported image model.');
      const job={id:a.p_id,userId:this.user.id,payload:a.p_payload,metadata:a.p_metadata,state:'queued',at:Date.now()};
      this.job(a.p_id,job);this.put('generations',a.p_id,{id:a.p_id,user_id:this.user.id,prompt:a.p_payload.displayPrompt,url:'',type:'image',aspect_ratio:a.p_payload.aspectRatio,resolution:a.p_payload.resolution,image_model:a.p_payload.model,folder_id:a.p_payload.folderId,reference_images:a.p_payload.referenceImages,created_at:job.at,status:'pending',is_favorite:false,metadata:{...a.p_metadata,imageQueue:{version:1,queuedAt:job.at},imageStage:'queued',imageJobState:'queued'}});
      return {state:'queued',created:true};
    }
    if(name==='image_job_outbox')return this.pendingJobs().map(j=>({id:j.id,user_id:j.userId}));
    if(name==='mark_image_job_published')return true;
    const job=this.job(a.p_id);
    if(!job||job.userId!==this.user.id||(a.p_user_id!=null&&a.p_user_id!==job.userId))return name==='claim_image_job'?{action:'stop'}:false;
    if(name==='claim_image_job') {
      if(['completed','failed'].includes(job.state))return {action:'stop'};
      const audit=job.audit&&this.db.prepare('SELECT payload FROM ledger WHERE id=?').get(job.audit),entry=audit&&JSON.parse(audit.payload);
      const row=this.#jobGeneration(job);
      if(job.dispatchedAt) {
        // Same as the database: only a provider 429 whose deferral was lost is
        // requeued. Any other dispatch is observed and never submitted again.
        if(entry?.state==='rejected'&&entry.status===429&&row?.status!=='completed') {
          job.dispatchedAt=null;job.state='queued';job.claim=null;job.audit=null;job.retryAt=Date.now()+60_000;this.job(job.id,job);
          if(row)this.put('generations',job.id,{...row,status:'pending',metadata:{...row.metadata,error:undefined,imageStage:'queued',imageJobState:'queued'}});
          return {action:'wait',retryAfter:60};
        }
        return {action:'observe',claim:job.claim,audit:job.audit,dispatchedAt:job.dispatchedAt};
      }
      // As in SQL (after observe): a removed generation is never sent to the provider.
      if(!row){job.state='failed';this.job(job.id,job);return {action:'stop'};}
      if(job.state==='preparing'&&job.claimedAt>Date.now()-120_000)return {action:'wait',retryAfter:5};
      if(job.retryAt>Date.now())return {action:'wait',retryAfter:Math.ceil((job.retryAt-Date.now())/1000)};
      // As claim_image_job in Postgres: a stale preparation's audit is rejected before re-claiming.
      if(job.state==='preparing'&&job.audit)this.workerOperation('finish_openai_request',{p_id:job.audit,p_outcome:'rejected'});
      if((job.prepareAttempts||0)>=5) {
        job.state='failed';this.job(job.id,job);
        if(row.status!=='completed')this.put('generations',job.id,{...row,status:'failed',metadata:{...row.metadata,error:'Preparing this image did not finish after several attempts. No generation was submitted. Try again, or use fewer or smaller references.',imageJobState:'failed'}});
        return {action:'stop'};
      }
      job.prepareAttempts=(job.prepareAttempts||0)+1;job.claim=a.p_claim;job.claimedAt=Date.now();job.audit=randomUUID();job.state='preparing';this.db.prepare('INSERT INTO ledger VALUES (?,?)').run(job.audit,JSON.stringify({id:job.audit,generationId:job.id,kind:'image',state:'accepted',at:Date.now()}));this.job(job.id,job);return {action:'prepare',payload:this.materialize(job.payload),audit:job.audit,claim:job.claim};
    }
    if(name==='dispatch_image_job') {
      if(job.claim!==a.p_claim||job.dispatchedAt||job.state!=='preparing'||!(job.claimedAt>Date.now()-120_000))return false;
      const row=this.#jobGeneration(job);
      if(!row)return false;
      job.dispatchedAt=new Date().toISOString();job.state='dispatched';job.prepareAttempts=0;this.job(job.id,job);
      this.put('generations',job.id,{...row,status:'processing',metadata:{...row.metadata,...a.p_metadata,imageJobState:'dispatched'}});
      return true;
    }
    if(name==='defer_refused_image_job') {
      const waitReason=a.p_wait_reason,retryAfter=a.p_retry_after;
      if(!['rate','quota'].includes(waitReason)||!Number.isInteger(retryAfter)||retryAfter<1||retryAfter>86400||(waitReason==='quota'&&retryAfter<3600))return false;
      if(job.claim!==a.p_claim||job.state!=='dispatched'||!job.audit)return false;
      const auditRow=this.db.prepare('SELECT payload FROM ledger WHERE id=?').get(job.audit),entry=auditRow&&JSON.parse(auditRow.payload);
      if(!entry||entry.generationId!==job.id||entry.state!=='accepted')return false;
      const retryAt=Date.now()+retryAfter*1000;
      this.db.prepare('UPDATE ledger SET payload=? WHERE id=?').run(JSON.stringify({...entry,state:'rejected',status:429,providerRequestId:a.p_request_id||null}),job.audit);
      job.dispatchedAt=null;job.claim=null;job.audit=null;job.state='queued';job.retryAt=retryAt;this.job(job.id,job);
      const row=this.#jobGeneration(job);
      if(row&&row.status!=='completed'){const {error:_ignored,...restMeta}=row.metadata||{};this.put('generations',job.id,{...row,status:'pending',metadata:{...restMeta,imageStage:'queued',imageJobState:'queued',imageQueueWaitReason:waitReason,imageRateLimitRetryAt:retryAt}});}
      return true;
    }
    if(name==='finish_image_job') {
      // As in SQL: a finished job never changes again, and a failure never downgrades a completed row.
      if(job.claim!==a.p_claim||['completed','failed'].includes(job.state))return false;
      job.state=a.p_success?'completed':'failed';this.job(job.id,job);
      const row=this.#jobGeneration(job);
      if(row&&(a.p_success||row.status!=='completed'))this.put('generations',job.id,{...row,status:job.state,storage_path:a.p_storage_path||row.storage_path,metadata:{...row.metadata,...a.p_metadata,...(a.p_error?{error:a.p_error}:{}),imageJobState:job.state}});
      return true;
    }
    throw new Error('Unsupported local worker operation.');
  }
  close(){this.#cancelWaitingUploads();this.db.close();}
}
