import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = {};
globalThis.__nb3Routes = fixture;
const sources = {
  auth: `export const createUserScopedClient=()=>({}); export const createServiceRoleClient=()=>({}); export const applyCors=()=>{};
    export async function requireUser(req,res){if(req.headers.authorization==='Bearer owner')return {id:'owner'};res.status(401).end();return null;}`,
  providerConfiguration: 'export const admitProvider=async()=>"fal";',
  openaiGuard: `export async function startPaidRequest(_req,res,user,kind,provider){f.events.push(['admit',user.id,kind,provider]);if(f.denied){res.status(429).end();return null;}return {finish:async outcome=>{f.events.push(['finish',outcome]);}};}`,
  providerTasks: `export async function prepareTaskRegistry(){f.events.push(['registry']);return {from:()=>({insert:async row=>{f.row=row;return {};}})};}
    export async function registerProviderTask(_db,provider,id,user){f.events.push(['register',provider,id,user]);}
    export async function requireProviderTask(_req,res,provider,id){f.events.push(['owner',provider,id]);if(f.owns)return true;res.status(404).end();return false;}`,
  nanoBanana3ResultStorage: `export class NanoBanana3ArchiveRejected extends Error {}
    export async function readArchivedNanoBanana3Result(){f.events.push(['cache']);return f.cached;}
    export async function archiveNanoBanana3Result(_db,owner,id,endpoint,result){f.events.push(['archive',owner,id,endpoint]);f.raw=result;return f.cached=f.result;}`,
};
const bundled = await build({
  stdin: { contents: `export {default as generate} from './api/fal-image-generate.ts';export {default as status} from './api/fal-status.ts';`, resolveDir: root },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'offline-nb3-routes',
    setup(b) {
      b.onResolve({ filter: /(?:^|\/)(auth|providerConfiguration|openaiGuard|providerTasks|nanoBanana3ResultStorage)\.js$/ }, ({ path }) => ({
        path: path.split('/').at(-1).slice(0, -3),
        namespace: 'fixture',
      }));
      b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
        contents: `const f=globalThis.__nb3Routes;\n${sources[path]}`,
      }));
    },
  }],
});
const api = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));

const invoke = async (handler, req, authorized = true) => {
  const res = { code: 0, setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; } };
  await handler({ ...req, headers: authorized ? { authorization: 'Bearer owner' } : {} }, res);
  return res;
};
const setup = t => {
  Object.assign(fixture, { events: [], denied: false, owns: true, raw: null, cached: null });
  const previous = process.env.FAL_KEY;
  process.env.FAL_KEY = 'offline-key';
  t.after(() => { if (previous === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = previous; });
};
const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const img = 'https://ref.test/1.png';
const vid = 'https://ref.test/clip.mp4';
const examples = {
  'google/nano-banana-3': {
    prompt: 'Mountain hut at dawn',
    aspect_ratio: '16:9',
    resolution: '2K',
    thinking_level: 'medium',
    output_format: 'png',
    background: 'auto',
    num_images: 2,
    safety_tolerance: '6',
    limit_generations: true,
    enable_web_search: false,
    enable_image_search: false,
    sync_mode: false,
  },
  'google/nano-banana-3/edit': {
    prompt: 'Change coat to cobalt',
    image_urls: [img],
    mask_image_url: 'https://ref.test/mask.png',
    resolution: '2K',
    num_images: 1,
  },
  'google/nano-banana-3/svg-layering': {
    prompt: 'Minimal flat mountain badge',
    image_urls: [img],
    resolution: '2K',
  },
  'google/nano-banana-3/layer-decomposition': {
    prompt: 'Split foreground, train, sky',
    image_url: img,
    num_layers: 4,
    resolution: '2K',
  },
  'google/nano-banana-3/segment': {
    prompt: 'Cut out objects',
    image_url: img,
    objects: ['train', 'luggage'],
    placement: 'centered',
  },
  'google/nano-banana-3/dense-perception': {
    prompt: 'Estimate surface normals',
    image_url: img,
    task: 'surface_normals',
    target: 'engine car',
  },
  'google/nano-banana-3/video-to-image': {
    prompt: 'Extract dramatic train frame',
    video_url: vid,
    image_urls: [img],
    num_images: 1,
  },
};

for (const [endpoint, input] of Object.entries(examples)) {
  test(`guarded ${endpoint} submission forwards validated inputs and creates durable row`, async t => {
    setup(t);
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      fixture.events.push(['submit', url]);
      assert.equal(options.headers.Authorization, 'Key offline-key');
      assert.deepEqual(JSON.parse(options.body), input);
      return json({ request_id: 'nb3-job' });
    });
    const res = await invoke(api.generate, {
      method: 'POST',
      body: { endpoint, input, imageModel: 'gemini-nano-banana-3', prompt: input.prompt },
    });
    assert.equal(res.code, 200);
    assert.equal(res.body.endpoint, endpoint);
    assert.equal(res.body.requestId, 'nb3-job');
    assert.equal(res.body.generationId, fixture.row.id);
    assert.equal(fixture.row.task_id, 'nb3-job');
    assert.equal(fixture.row.image_model, 'gemini-nano-banana-3');
    assert.equal(fixture.row.user_id, 'owner');
    assert.deepEqual(fixture.events, [
      ['registry'],
      ['admit', 'owner', 'image', 'fal.ai'],
      ['submit', `https://queue.fal.run/${endpoint}`],
      ['finish', 'completed'],
      ['register', 'fal', 'nb3-job', 'owner'],
    ]);
  });
}

test('NB3 route rejects unauthorized callers, unknown fields, and over-limit refs before fal dispatch', async t => {
  setup(t);
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('unreachable'); });
  assert.equal((await invoke(api.generate, { method: 'POST', body: { endpoint: 'google/nano-banana-3', input: examples['google/nano-banana-3'] } }, false)).code, 401);
  for (const [endpoint, input] of [
    ['google/nano-banana-3', { prompt: 'x', num_images: 5 }],
    ['google/nano-banana-3/edit', { prompt: 'x', image_urls: Array(15).fill(img) }],
    ['google/nano-banana-3/layer-decomposition', { prompt: 'x', image_url: img, num_layers: 7 }],
    ['google/nano-banana-3/dense-perception', { prompt: 'x', image_url: img, task: 'optical_flow' }],
    ['google/nano-banana-3/video-to-image', { prompt: 'x' }],
  ]) {
    assert.equal((await invoke(api.generate, { method: 'POST', body: { endpoint, input } })).code, 400);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('NB3 status archives COMPLETED outputs once and serves cached results on reconnect without hitting fal', async t => {
  setup(t);
  const endpoint = 'google/nano-banana-3/svg-layering';
  const req = { method: 'GET', query: { endpoint, requestId: 'nb3-paid' } };
  fixture.result = {
    mode: 'svg-layering',
    images: [{ url: 'https://signed.test/preview.png', width: 100, height: 100 }],
    svg: { url: 'https://signed.test/vector.svg', content_type: 'image/svg+xml' },
  };
  let falCalls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    falCalls++;
    if (String(url).endsWith('/status')) return json({ status: 'COMPLETED' });
    return json({ svg: { url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, preview_image: { url: 'data:image/png;base64,AA==' } });
  });
  const first = await invoke(api.status, req);
  assert.equal(first.code, 200);
  assert.equal(first.body.status, 'SUCCEEDED');
  assert.deepEqual(first.body.nanoBanana3Result, fixture.result);
  assert.equal(falCalls, 2);

  const reconnect = await invoke(api.status, req);
  assert.equal(reconnect.code, 200);
  assert.equal(reconnect.body.status, 'SUCCEEDED');
  assert.equal(falCalls, 2, 'reconnect uses archived manifest instead of re-polling fal');
});
