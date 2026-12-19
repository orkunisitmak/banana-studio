import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCloudPublicConfig, buildMediaStorageUrl, matchMediaStoragePath, resolveAssetUrl } from '../src/lib/config/publicConfig.ts';
import { assertPublicEnvironment } from '../scripts/buildSecurity.ts';
const publicKey='sb_'+'publishable_'+'example'.repeat(4);
const config=(extra={})=>({mode:'cloud',supabaseUrl:'https://example.invalid',supabasePublishableKey:publicKey,...extra});
test('public configuration allowlists fields and rejects private credentials',()=>{
 const secret='sk-'+'synthetic'.repeat(6);
 assert.deepEqual(validateCloudPublicConfig(config({OPENAI_API_KEY:secret,serviceRoleKey:secret})),config());
 for(const value of [secret,'sb_'+'secret_'+'example'.repeat(5),'','not a key'])assert.throws(()=>validateCloudPublicConfig(config({supabasePublishableKey:value})));
 const token=role=>['header',Buffer.from(JSON.stringify({role})).toString('base64url'),'signature'].join('.');
 assert.equal(validateCloudPublicConfig(config({supabasePublishableKey:token('anon')})).supabasePublishableKey,token('anon'));
 assert.throws(()=>validateCloudPublicConfig(config({supabasePublishableKey:token('service_role')})));
});
test('cloud setup requires secure, credential-free origins and never supplies a fallback',()=>{
 for(const value of [undefined,{},config({mode:'other'}),config({supabaseUrl:'http://example.invalid'}),config({supabaseUrl:'https://user:password@example.invalid'}),config({supabaseUrl:'https://example.invalid/path'}),config({supabaseUrl:'https://example.invalid?token=example'})])assert.throws(()=>validateCloudPublicConfig(value));
 assert.equal(validateCloudPublicConfig(config({supabaseUrl:'http://127.0.0.1:54321'})).supabaseUrl,'http://127.0.0.1:54321');
});
test('optional asset base URLs are trimmed, empty values are ignored and defaults stay unchanged',()=>{
 assert.equal(validateCloudPublicConfig(config()).baseUrl,undefined);
 assert.equal(validateCloudPublicConfig(config({baseUrl:null})).baseUrl,undefined);
 assert.equal(validateCloudPublicConfig(config({baseUrl:{image:'',text:'   '}})).baseUrl,undefined);
 assert.deepEqual(validateCloudPublicConfig(config({baseUrl:{image:'  https://cdn.example.com/assets///  ',text:''}})),config({baseUrl:{image:'https://cdn.example.com/assets'}}));
 assert.deepEqual(validateCloudPublicConfig(config({baseUrl:{image:'',text:'http://localhost:9000/text'}})).baseUrl,{text:'http://localhost:9000/text'});
 assert.deepEqual(validateCloudPublicConfig(config({baseUrl:{image:'https://cdn.example.com',text:'https://text.example.com/t'}})).baseUrl,{image:'https://cdn.example.com',text:'https://text.example.com/t'});
});
test('asset base URLs reject unsafe schemes, credentials, queries, fragments and malformed values',()=>{
 const invalid=['javascript:alert(1)','data:text/plain,hello','file:///tmp/assets','ftp://cdn.example.com','http://cdn.example.com','https://user:password@cdn.example.com','https://cdn.example.com?token=example','https://cdn.example.com/#fragment','not a url','//cdn.example.com'];
 for(const value of invalid)assert.throws(()=>validateCloudPublicConfig(config({baseUrl:{image:value}})),value);
 for(const value of [123,{},[],true])assert.throws(()=>validateCloudPublicConfig(config({baseUrl:{text:value}})));
 for(const value of ['https://cdn.example.com',[],123])assert.throws(()=>validateCloudPublicConfig(config({baseUrl:value})));
});
test('asset URL helpers preserve defaults, validate paths and parse configured base URLs',()=>{
 const project='https://project.supabase.co';
 assert.equal(buildMediaStorageUrl('user/a b.png',project),'https://project.supabase.co/storage/v1/object/authenticated/media/user/a%20b.png');
 assert.equal(buildMediaStorageUrl('user/a b.png',project,'https://cdn.example.com/assets'),'https://cdn.example.com/assets/user/a%20b.png');
 for(const path of ['','../secret.png','user/../secret.png','user//a.png','user/./a.png'])assert.throws(()=>buildMediaStorageUrl(path,project));
 assert.deepEqual(matchMediaStoragePath('https://project.supabase.co/storage/v1/object/sign/media/user/a%20b.png?token=x',project),{matched:true,path:'user/a b.png'});
 assert.deepEqual(matchMediaStoragePath('https://project.supabase.co/storage/v1/object/authenticated/media/user/a.png',project),{matched:true,path:'user/a.png'});
 assert.deepEqual(matchMediaStoragePath('https://cdn.example.com/assets/user/a%20b.png?token=x',project,'https://cdn.example.com/assets'),{matched:true,path:'user/a b.png'});
 assert.deepEqual(matchMediaStoragePath('https://cdn.example.com/assets/%2e%2e/secret.png',project,'https://cdn.example.com/assets'),{matched:false});
 assert.deepEqual(matchMediaStoragePath('https://cdn.example.com/assets/user%2f..%2fsecret.png',project,'https://cdn.example.com/assets'),{matched:true,path:null});
 assert.deepEqual(matchMediaStoragePath('https://cdn.example.com/assets/user/../secret.png',project,'https://cdn.example.com/assets'),{matched:true,path:'secret.png'});
 assert.deepEqual(matchMediaStoragePath('https://other.example.com/storage/v1/object/authenticated/media/user/a.png',project),{matched:false});
 assert.deepEqual(matchMediaStoragePath('https://cdn.example.com/other/user/a.png',project,'https://cdn.example.com/assets'),{matched:false});
 assert.deepEqual(matchMediaStoragePath('https://user:pass@project.supabase.co/storage/v1/object/authenticated/media/user/a.png',project),{matched:false});
});
test('client asset URL resolution uses configured base URLs and preserves fallbacks',()=>{
 const previous=globalThis.window;
 try{
  assert.equal(resolveAssetUrl('image','user/a.png','https://fallback.example/base'),'https://fallback.example/base/user/a.png');
  globalThis.window={__BANANA_STUDIO_CONFIG__:{mode:'cloud',baseUrl:{image:'https://cdn.example.com/assets',text:'https://text.example.com/t'}}};
  assert.equal(resolveAssetUrl('image','user/a.png','https://fallback.example/base'),'https://cdn.example.com/assets/user/a.png');
  assert.equal(resolveAssetUrl('text','user/note.txt','https://fallback.example/base'),'https://text.example.com/t/user/note.txt');
  assert.throws(()=>resolveAssetUrl('image','../secret.png','https://fallback.example/base'));
 }finally{
  if(previous===undefined)delete globalThis.window;
  else globalThis.window=previous;
 }
});
test('browser build refuses credential environment variables without echoing their contents',()=>{
 const canary='private-canary-'+Math.random().toString(36).slice(2);
 assert.throws(()=>assertPublicEnvironment({VITE_PROVIDER_KEY:canary}),error=>!error.message.includes(canary));
 assert.doesNotThrow(()=>assertPublicEnvironment({OPENAI_API_KEY:canary,VITE_APP_TITLE:'Banana Studio'}));
});

test('the browser secret guard ignores kebab-case names that contain "sk-"', () => {
  const name = ['task', 'list', 'item', 'checkbox', 'container', 'wrapper', 'large'].join('-');
  assert.doesNotThrow(() => assertPublicEnvironment({ VITE_THEME: name }));
  assert.doesNotThrow(() => assertPublicEnvironment({ VITE_THEME: 'dark-sk-' + 'A'.repeat(30) }));
  assert.throws(() => assertPublicEnvironment({ VITE_THEME: ['sk', 'proj', 'A'.repeat(40)].join('-') }));
  // Other key shapes keep matching even when glued to a word character.
  assert.throws(() => assertPublicEnvironment({ VITE_THEME: 'x' + 'AIza' + 'A'.repeat(40) }));
  assert.throws(() => assertPublicEnvironment({ VITE_THEME: 'x' + 'sb_secret_' + 'A'.repeat(24) }));
});
