import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import postgres from 'postgres';

async function checkImageLookup(sql, migration) {
 const expectLookup=async()=>{
  const [lookup]=await sql`
   SELECT 1 FROM pg_index
   WHERE indrelid='private.openai_requests'::regclass
     AND indexrelid=to_regclass('private.openai_requests_image_user_generation')
     AND indisvalid AND NOT indisunique AND indnkeyatts=2
     AND pg_get_indexdef(indexrelid,1,false)='user_id'
     AND pg_get_indexdef(indexrelid,2,false)='generation_id'
     AND pg_get_expr(indpred,indrelid)='(kind = ''image''::text)'`;
  assert.ok(lookup,'Expected a nonunique image request lookup on fresh or uncovered installs');
 };
 const indexes=async()=>{
  const [row]=await sql`SELECT array_agg(indexrelid ORDER BY indexrelid) AS ids
   FROM pg_index WHERE indrelid='private.openai_requests'::regclass`;
  return row.ids;
 };
 const expectUnchanged=async()=>{
  const before=await indexes();
  await sql.unsafe(migration);
  assert.deepEqual(await indexes(),before,'Migration duplicated or replaced an existing request index');
 };

 await expectLookup();
 await expectUnchanged();
 await sql`ALTER INDEX private.openai_requests_image_user_generation RENAME TO existing_image_lookup`;
 await expectUnchanged();

 // A conflicting name must fail even with a usable index under another name.
 await sql`CREATE INDEX openai_requests_image_user_generation ON private.openai_requests(user_id) INCLUDE (generation_id)`;
 await assert.rejects(async()=>sql.unsafe(migration),{code:'42P07'});
 await sql`ROLLBACK`;
 await sql`ALTER INDEX private.openai_requests_image_user_generation RENAME TO included_generation`;
 await sql`DROP INDEX private.existing_image_lookup`;
 await sql`CREATE INDEX full_request_lookup ON private.openai_requests(user_id,generation_id)`;
 await expectUnchanged();

 await sql`DROP INDEX private.full_request_lookup`;
 await sql`CREATE INDEX text_request_lookup ON private.openai_requests(user_id,generation_id) WHERE kind='text'`;
 await sql`CREATE TEMP TABLE openai_requests (LIKE private.openai_requests)`;
 await sql`CREATE INDEX openai_requests_image_user_generation ON openai_requests(user_id,generation_id) WHERE kind='image'`;
 await sql.unsafe(migration);
 await expectLookup();
}

// Twelve real connections submit at once; only what fits may be admitted.
async function checkConcurrentLimit(sql, connect) {
 const actor='00000000-0000-4000-8000-000000000008',session='00000000-0000-4000-8000-0000000000a8';
 await sql`INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(${actor},'parallel@example.invalid',now())`;
 await sql`INSERT INTO public.authorized_emails(email) VALUES('parallel@example.invalid')`;
 await sql`INSERT INTO auth.sessions(id,user_id) VALUES(${session},${actor})`;
 await sql`INSERT INTO public.user_spending_limits(user_id,monthly_limit_usd) VALUES(${actor},1)`;
 const pool=connect(12);
 try {
  const payload={model:'seedream-5.5',provider:'fal',displayPrompt:'p',aspectRatio:'1:1',resolution:'1K'};
  const results=await Promise.all(Array.from({length:12},(_,index)=>index%2
   ?pool`SELECT public.enqueue_image_job_within_limit(${actor},${session},${'parallel-'+index},${pool.json(payload)},'{}',0.25,1) AS r`
   :pool`SELECT public.start_request_within_limit(gen_random_uuid(),${actor},${session},'image',NULL,'minimax-h3',0.25,1) AS r`));
  assert.equal(results.filter(([{r}])=>r.created===true||r.allowed===true).length,4,'Simultaneous submissions passed the monthly limit together');
  const [{held}]=await sql`SELECT held FROM private.spending_totals(${actor})`;
  assert.equal(Number(held),1);
 } finally {await pool.end();}
}

const bin=process.env.PG_TEST_BIN;
if(!bin)throw new Error('Set PG_TEST_BIN to PostgreSQL 15+ binaries (initdb, pg_ctl). This test creates an isolated temporary database and never connects to a configured workspace.');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banana-fresh-db-'));
let started=false,sql;
try {
 execFileSync(path.join(bin,'initdb'),['-D',path.join(directory,'data'),'-A','trust','-U','postgres','--no-locale'],{stdio:'pipe'});
 execFileSync(path.join(bin,'pg_ctl'),['-D',path.join(directory,'data'),'-l',path.join(directory,'server.log'),'-o',`-F -c listen_addresses='' -k ${directory}`,'-w','start'],{stdio:'pipe'});started=true;
 sql=postgres({host:directory,username:'postgres',database:'postgres',max:1,onnotice:()=>{}});
 await sql.unsafe(fs.readFileSync(new URL('../supabase/tests/platform-shim.sql',import.meta.url),'utf8'));
 const migrations=fs.readdirSync(new URL('../supabase/migrations',import.meta.url)).filter(f=>f.endsWith('.sql')).sort();
 let imageLookup;
 for(const migration of migrations){
  const source=fs.readFileSync(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8');
  await sql.unsafe(source);
  if(migration==='20261209123000_image_request_lookup.sql')imageLookup=source;
 }
 await sql.unsafe(fs.readFileSync(new URL('../supabase/tests/fresh-install.sql',import.meta.url),'utf8'));
 await checkConcurrentLimit(sql,max=>postgres({host:directory,username:'postgres',database:'postgres',max,onnotice:()=>{}}));
 await checkImageLookup(sql,imageLookup);
 console.log('Fresh schema installed and ownership, access-list, private-storage, preference and image lookup assertions passed.');
} catch(error) {console.error('Isolated database verification failed:',error.message);process.exitCode=1;}
finally {if(sql)await sql.end();if(started)execFileSync(path.join(bin,'pg_ctl'),['-D',path.join(directory,'data'),'-m','fast','-w','stop'],{stdio:'pipe'});fs.rmSync(directory,{recursive:true,force:true});}
