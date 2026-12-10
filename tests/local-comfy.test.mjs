import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalWorkspace } from '../desktop/server/store.mjs';
import { setWorkspace, LOCAL_AUTH } from '../desktop/server/context.mjs';
import { recommendComfyModels, localVideoFrames, localDiffusionPrompt, COMFY_CATALOG } from '../src/lib/localModels/catalog.ts';
import { getLocalVideoConfigError, selectLocalVideo } from '../src/lib/video/localVideo.ts';
import { MODEL_ROUTES, resolveProvider } from '../src/lib/providers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const contextUrl = pathToFileURL(path.join(root, 'desktop/server/context.mjs')).href;
const machine = extra => ({ platform: 'win32', arch: 'x64', cpuModel: 'CPU', cpuCores: 8, ramGb: 32, gpus: [], ...extra });
const nvidia = vramGb => [{ name: 'NVIDIA GeForce RTX', vendor: 'nvidia', vramGb }];

test('image and video recommendations follow graphics memory', () => {
  assert.deepEqual(pick(recommendComfyModels(machine({ gpus: nvidia(8) }))), { image: 'sdxl', video: 'wan22-5b' });
  assert.deepEqual(pick(recommendComfyModels(machine({ gpus: nvidia(16) }))), { image: 'flux-schnell', video: 'wan22-5b' });
  assert.deepEqual(pick(recommendComfyModels(machine({ gpus: nvidia(6), ramGb: 16 }))), { image: 'sdxl', video: null });
  assert.deepEqual(pick(recommendComfyModels(machine({ ramGb: 32 }))), { image: 'sdxl', video: null }, 'CPU only: images run slowly, video is not offered');
  assert.deepEqual(pick(recommendComfyModels(machine({ platform: 'darwin', arch: 'arm64', ramGb: 32 }))), { image: 'flux-schnell', video: 'wan22-5b' });
  const fits = Object.fromEntries(recommendComfyModels(machine({ gpus: nvidia(8) })).models.map(model => [model.id, model.fit]));
  assert.equal(fits['flux-schnell'], 'slow');
  for (const model of COMFY_CATALOG) for (const file of model.files) assert.match(file.url, /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/main\/.+\.safetensors$/);
});
const pick = ({ image, video }) => ({ image, video });

test('local models route only to this computer', () => {
  assert.deepEqual(MODEL_ROUTES['local-image'], ['comfyui']);
  assert.deepEqual(MODEL_ROUTES['local-video'], ['comfyui']);
  assert.throws(() => resolveProvider('local-image', 'auto', { fal: true, local: true }), /Start ComfyUI.*No API key/);
  assert.equal(resolveProvider('local-video', undefined, { comfyui: true }), 'comfyui');
});

test('workflows are built from fixed catalog files and short prompts', async () => {
  const { buildImageGraph, buildVideoGraph } = await loadModule('api/_lib/comfyui.ts');
  const sdxl = buildImageGraph({ workflow: 'sdxl', prompt: 'A red fox in snow @IMAGE_1', aspectRatio: '16:9' });
  assert.equal(sdxl.ckpt.inputs.ckpt_name, 'sd_xl_base_1.0.safetensors');
  assert.deepEqual([sdxl.latent.inputs.width, sdxl.latent.inputs.height], [1344, 768]);
  assert.match(sdxl.positive.inputs.text, /^A red fox in snow, highly detailed, sharp focus/, 'SDXL gets its quality cues after the scene');
  assert.match(sdxl.negative.inputs.text, /bad hands/);
  const sdxlEdit = buildImageGraph({ workflow: 'sdxl', prompt: 'a red scarf', aspectRatio: '1:1', init: { image: 'edit.png', width: 1024, height: 1024 } });
  assert.match(sdxlEdit.positive.inputs.text, /^a red scarf, seamless, matching the surrounding lighting/);
  assert.match(sdxlEdit.negative.inputs.text, /visible seams/);
  const flux = buildImageGraph({ workflow: 'flux-schnell', prompt: 'x', aspectRatio: '1:1', init: { image: 'edit.png', width: 1024, height: 768 } });
  assert.equal(flux.sampler.inputs.steps, 4);
  assert.deepEqual([flux.shrunk.inputs.mask, flux.masked.inputs.mask], [['source', 1], ['softMask', 0]], 'transparent pixels become the inpaint mask, softened inward');
  assert.equal(flux.latent, undefined);
  assert.equal(flux.negative.inputs.text, '', 'FLUX schnell runs without guidance, so it has no negative prompt');
  const video = buildVideoGraph({ prompt: 'waves', width: 832, height: 480, frames: localVideoFrames(3), fps: 24, startImage: 'frame.png' });
  assert.equal(video.latent.inputs.length, 73);
  assert.deepEqual(video.latent.inputs.start_image, ['start', 0]);
  assert.equal(video.save.class_type, 'SaveVideo');
  assert.match(video.negative.inputs.text, /^色调艳丽/, 'Wan uses its reference negative prompt');
  assert.equal(video.positive.inputs.text, 'waves');
  assert.equal(localVideoFrames(5) % 4, 1);
  assert.ok(localDiffusionPrompt('word. '.repeat(1000)).length <= 1500);
});

test('local video drafts accept only what Wan 2.2 5B supports', () => {
  const base = { prompt: 'waves', referenceImages: [], referenceVideos: [], referenceAudios: [], videoAspectRatio: '16:9', videoQuality: '480p', videoDuration: 3, videoOperation: 'generate' };
  assert.equal(getLocalVideoConfigError(base), null);
  assert.match(getLocalVideoConfigError({ ...base, videoQuality: '1080p' }), /480p or 720p/);
  assert.match(getLocalVideoConfigError({ ...base, videoDuration: 8 }), /2–5/);
  assert.match(getLocalVideoConfigError({ ...base, referenceImages: [{}, {}] }), /one image/);
  const switched = selectLocalVideo({ ...base, mode: 'video', videoModel: 'happy-wan', videoAspectRatio: 'adaptive', videoQuality: '1080p', videoDuration: 10, referenceImages: [{ id: 'a' }, { id: 'b' }] });
  assert.deepEqual([switched.videoAspectRatio, switched.videoQuality, switched.videoDuration, switched.referenceImages.length], ['16:9', '480p', 3, 1]);
});

async function loadModule(entry) {
  const replacements = { auth: 'auth.mjs', providerMedia: 'providerMedia.mjs', rasterCodec: 'rasterCodec.mjs' };
  const result = await build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external',
    plugins: [{ name: 'local-workspace', setup(b) {
      b.onResolve({ filter: /context\.mjs$/ }, () => ({ path: contextUrl, external: true }));
      b.onResolve({ filter: /(auth|providerMedia)\.(js|ts)$/ }, args => {
        if (args.importer.includes(`${path.sep}desktop${path.sep}server${path.sep}`)) return undefined;
        return { path: path.join(root, 'desktop/server', replacements[path.basename(args.path).replace(/\.(js|ts)$/, '')]) };
      });
    } }] });
  // Written inside the repository so bare packages such as sharp resolve from node_modules.
  const file = path.join(root, 'node_modules', '.cache', `local-comfy-${process.pid}-${++bundles}.mjs`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, result.outputFiles[0].text);
  try { return await import(pathToFileURL(file).href); } finally { fs.rmSync(file, { force: true }); }
}
let bundles = 0;
function workspace(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-local-comfy-'));
  const store = new LocalWorkspace(directory);
  store.origin = 'http://127.0.0.1:4321';
  setWorkspace(store);
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  return store;
}
const response = () => {
  const res = { statusCode: 200, body: undefined, headers: {} };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  return res;
};
function comfyEnv(t, env) {
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
}

test('a local video is queued in ComfyUI, then saved into this workspace', async t => {
  const store = workspace(t);
  comfyEnv(t, { BANANA_RUNTIME: 'local', LOCAL_COMFY_ORIGIN: 'http://127.0.0.1:8188', LOCAL_VIDEO_WORKFLOW: 'wan22-5b' });
  const { default: route } = await loadModule('desktop/server/localVideo.mjs');
  const originalFetch = globalThis.fetch;
  const calls = [];
  let finished = false;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url); calls.push(href);
    assert.ok(href.startsWith('http://127.0.0.1:8188/'), href);
    if (href.endsWith('/upload/image')) return Response.json({ name: 'frame.png', subfolder: '', type: 'input' });
    if (href.endsWith('/prompt')) { const body = JSON.parse(init.body); assert.deepEqual(body.prompt.latent.inputs.start_image, ['start', 0]); return Response.json({ prompt_id: 'p-1' }); }
    if (href.includes('/history/p-1')) return Response.json(finished ? { 'p-1': { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: 'clip.mp4', subfolder: 'banana-studio', type: 'output' }] } } } } : {});
    if (href.endsWith('/queue')) return Response.json({ queue_running: [[0, 'p-1']], queue_pending: [] });
    if (href.includes('/view?')) return new Response(Buffer.from('fake-mp4-bytes'));
    throw new Error('unexpected ' + href);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  await store.upload(`${store.user.id}/refs/frame.png`, Buffer.from('png'));
  const request = extra => ({ method: 'POST', headers: {}, query: {}, [LOCAL_AUTH]: true, ...extra });
  let res = response();
  await route(request({ body: { videoModel: 'local-video', prompt: 'waves', aspectRatio: '16:9', quality: '480p', duration: 3, startImageUrl: store.mediaUrl(`${store.user.id}/refs/frame.png`) } }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.taskId, 'bs_local_p-1');

  res = response();
  await route(request({ method: 'GET', query: { taskId: 'bs_local_p-1' } }), res);
  assert.equal(res.body.status, 'RUNNING');
  finished = true;
  res = response();
  await route(request({ method: 'GET', query: { taskId: 'bs_local_p-1' } }), res);
  assert.equal(res.body.status, 'SUCCEEDED');
  assert.match(res.body.output[0], /\/storage\/v1\/object\/authenticated\/media\/.+\/local-video\/p-1\.mp4$/);
  assert.equal(fs.readFileSync(store.mediaPath(`${store.user.id}/local-video/p-1.mp4`), 'utf8'), 'fake-mp4-bytes');

  res = response();
  await route(request({ method: 'GET', query: { taskId: 'bs_local_unknown' } }), res);
  assert.equal(res.statusCode, 404, 'only tasks this workspace queued can be read');
});

test('a local area edit sends an enlarged crop with a transparent selection, then stitches it back', async t => {
  workspace(t);
  comfyEnv(t, { BANANA_RUNTIME: 'local', LOCAL_COMFY_ORIGIN: 'http://127.0.0.1:8000', LOCAL_IMAGE_WORKFLOW: 'sdxl' });
  const { requestComfyImage, localEditCanvas, localEditCrop } = await loadModule('api/_lib/comfyImage.ts');
  const { default: sharp } = await import('sharp');
  const source = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();
  const output = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 200, g: 0, b: 0 } } }).png().toBuffer();
  const originalFetch = globalThis.fetch;
  let uploaded, graph;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.endsWith('/upload/image')) { uploaded = Buffer.from(await init.body.get('image').arrayBuffer()); return Response.json({ name: 'edit.png', subfolder: '' }); }
    if (href.endsWith('/prompt')) { graph = JSON.parse(init.body).prompt; return Response.json({ prompt_id: 'img-1' }); }
    if (href.includes('/history/img-1')) return Response.json({ 'img-1': { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } } });
    if (href.includes('/view?')) return new Response(output);
    throw new Error('unexpected ' + href);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const region = { tool: 'rectangle', x: 0.5, y: 0, width: 0.5, height: 1 };
  const result = await requestComfyImage({ prompt: 'make it red', aspect_ratio: '1:1', images: [{ image_url: 'data:image/png;base64,' + source.toString('base64') }], local_edit: { index: 0, region } }, null, AbortSignal.timeout(5000));
  const body = await result.json();

  // The selection (x 100–200) plus 50 px of context, enlarged 4× for detail.
  assert.deepEqual(localEditCrop({ left: 100, top: 0, width: 100, height: 100 }, 200, 100), { left: 50, top: 0, width: 150, height: 100 });
  const sent = await sharp(uploaded).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  assert.deepEqual([sent.info.width, sent.info.height], [600, 400]);
  const at = (image, x, y) => [...image.data.subarray((y * image.info.width + x) * 4, (y * image.info.width + x) * 4 + 4)];
  assert.deepEqual(at(sent, 100, 200), [10, 20, 30, 255], 'context stays opaque');
  assert.deepEqual(at(sent, 500, 200), [10, 20, 30, 0], 'the selection is transparent but keeps its colour after enlarging');
  assert.equal(graph.source.inputs.image, 'edit.png');
  assert.deepEqual(graph.sampler.inputs.model, ['blend', 0], 'Differential Diffusion blends the soft mask edge');
  assert.deepEqual([graph.shrunk.inputs.expand, graph.maskBlur.inputs.blur_radius, graph.masked.inputs.mask], [-24, 31, ['softMask', 0]], 'changes fade out before the selection edge');

  // The generated crop is scaled back into the untouched source canvas.
  const returned = await sharp(Buffer.from(body.data[0].b64_json, 'base64')).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  assert.deepEqual([returned.info.width, returned.info.height], [200, 100]);
  assert.deepEqual(at(returned, 20, 50), [10, 20, 30, 255], 'outside the crop is the source');
  assert.deepEqual(at(returned, 150, 50), [200, 0, 0, 255], 'the crop holds the generated pixels');
  assert.deepEqual(localEditCanvas(4000, 3000), { width: 1184, height: 888 });
  assert.deepEqual(localEditCanvas(100, 100), { width: 400, height: 400 }, 'small crops are enlarged at most 4×');
});

test('the prompt director writes for the active model profile and checks the answer', async () => {
  const { buildImageDirectorGuide, buildVideoDirectorGuide, cleanDirectorPrompt, reviewDirectorPrompt } = await import('../src/lib/localModels/director.ts');
  const { BUILTIN_PROFILES, heuristicProfile } = await import('../src/lib/localModels/profiles.ts');
  const { localPositivePrompt, localNegativePrompt } = await import('../src/lib/localModels/prompts.ts');
  const sdxl = BUILTIN_PROFILES.sdxl, anime = heuristicProfile({ repo: 'someone/Illustrious-XL-v2', file: 'model.safetensors', tags: [] });
  assert.match(buildImageDirectorGuide('enhance', sdxl), /prompt director for Stable Diffusion XL[\s\S]*decide everything they left open[\s\S]*45–75 words[\s\S]*light and colour/);
  assert.match(buildImageDirectorGuide('enhance', sdxl, 1, true), /inside the selected area/);
  assert.match(buildImageDirectorGuide('brainstorm', sdxl, 4), /JSON array of exactly 4/);
  assert.match(buildImageDirectorGuide('enhance', anime), /comma-separated tags[\s\S]*"no humans"[\s\S]*the app adds them/);
  assert.doesNotMatch(buildImageDirectorGuide('enhance', anime), /girl in a cafe|long hair/, 'no sample scene for a small model to copy');
  assert.match(buildVideoDirectorGuide(BUILTIN_PROFILES['wan22-5b'], 3, true), /3-second clip[\s\S]*first frame/);

  assert.equal(cleanDirectorPrompt('Here is your prompt:\n"A fox in snow."'), 'A fox in snow.');
  assert.equal(cleanDirectorPrompt('**Prompt:** a fox'), 'a fox');
  const scene = 'A red fox stands alert in fresh powder snow at dawn, its thick russet coat dusted with frost and its breath visible in the cold air. Behind it the quiet edge of a pine forest fades into mist. Wide shot from a low angle, shallow depth of field. Soft golden light from the left, pale blue and orange palette, calm and still mood, photograph.';
  assert.equal(reviewDirectorPrompt(scene, sdxl), null);
  assert.match(reviewDirectorPrompt('word '.repeat(120), sdxl), /120 words/);
  assert.match(reviewDirectorPrompt('Karlı bir ormanda duran kırmızı bir tilki, şafak ışığı, geniş çekim, yumuşak altın ışık, sakin orman kenarı', sdxl), /English/);
  assert.match(reviewDirectorPrompt('A fox like @IMAGE_1 in snow', sdxl), /reference/);
  assert.equal(reviewDirectorPrompt('A hand-painted wooden sign that says "Günaydın İstanbul" hangs above a small corner cafe door in the early morning. Bistro chairs, potted geraniums and a chalkboard menu line the cobbled pavement. Medium shot at eye level. Warm sunlight from the right, cream and terracotta palette, quiet cheerful mood, photograph.', sdxl), null, 'quoted visible text may keep its language');
  assert.match(reviewDirectorPrompt('A girl with long hair sits in a cafe and drinks a cup of coffee while looking out of the window at the rain', anime), /sentences/);
  assert.equal(reviewDirectorPrompt('1girl, solo, long hair, brown hair, brown eyes, gentle smile, blush, white sweater, knit sweater, long sleeves, sitting, holding cup, looking outside, cafe, indoors, window, rain, raindrops on glass, wooden table, potted plant, upper body, from side, depth of field, soft lighting, window light, warm colors, cozy, calm', anime), null);

  assert.equal(localPositivePrompt(BUILTIN_PROFILES['flux-schnell'], 'A fox.'), 'A fox.');
  assert.equal(localPositivePrompt(BUILTIN_PROFILES['wan22-5b'], 'waves'), 'waves');
  assert.equal(localNegativePrompt(BUILTIN_PROFILES['flux-schnell']), '');
  const tagged = localPositivePrompt({ ...anime, triggers: ['ohwx'] }, '1girl, solo');
  assert.equal(tagged, 'ohwx, masterpiece, best quality, very aesthetic, absurdres, 1girl, solo', 'trigger words and quality tags come first');
  assert.equal(localPositivePrompt(anime, 'masterpiece, best quality, 1girl'), 'masterpiece, best quality, 1girl', 'cues the director already wrote are not doubled');
});

test('the director restates the draft in English first and keeps its subject', async () => {
  const { buildSceneBriefGuide, parseSceneBrief, sceneBriefBlock, keepsSubject, reviewDirectorPrompt, fitDirectorPrompt } = await import('../src/lib/localModels/director.ts');
  const { heuristicProfile, BUILTIN_PROFILES } = await import('../src/lib/localModels/profiles.ts');
  const anime = heuristicProfile({ repo: 'someone/Illustrious-XL-v2', file: 'model.safetensors', tags: [] });
  assert.match(buildSceneBriefGuide('image'), /"english"[\s\S]*"subject"[\s\S]*"text"/);
  const draft = 'üzerinde "AÇIK" yazan eski bir dükkan tabelası';
  const brief = parseSceneBrief('```json\n{"english":"An old shop sign that says OPEN","subject":"sign","details":["old","shop"],"text":"AÇIK"}\n```', draft);
  assert.deepEqual(brief, { english: 'An old shop sign that says OPEN', subject: 'sign', details: ['old', 'shop'], text: 'AÇIK' });
  assert.match(sceneBriefBlock(brief), /Main subject: sign[\s\S]*Visible text, exactly: "AÇIK"/);
  assert.doesNotMatch(sceneBriefBlock(brief), /dükkan/, 'step two sees only the English scene');
  assert.equal(parseSceneBrief('{"english":"Eski bir dükkan tabelası","subject":"tabela","details":[],"text":""}', draft), null, 'a brief still in Turkish is rejected');
  assert.equal(parseSceneBrief('not json'), null);
  const copied = parseSceneBrief('{"english":"A cat drinks coffee in a cafe","subject":"cat","details":[],"text":"kedi kafede kahve içiyor"}', 'kedi kafede kahve içiyor');
  assert.equal(copied.text, '', 'the whole draft is not visible text');

  assert.equal(keepsSubject('1girl, solo, red umbrella, rain', 'woman', 'tags'), true);
  assert.equal(keepsSubject('Two dragons fly over mountains', 'dragon', 'natural'), true);
  assert.equal(keepsSubject('1girl, flying, wings, sunset', 'dragon', 'tags'), false);
  assert.match(reviewDirectorPrompt('1girl, flying, wings, mountains, sunset, wide shot, serene, clear sky', anime, false, 'dragon'), /lost the main subject/);
  assert.match(reviewDirectorPrompt('cat, 1girl, coffee, cafe, warm light, cozy, indoors, soft colors', anime, false, 'cat'), /adds people/);
  assert.equal(reviewDirectorPrompt('1girl, solo, woman, long black hair, brown eyes, calm expression, red umbrella, beige trench coat, boots, walking, holding umbrella, city street, night, rain, wet pavement, reflections, street lamps, shop signs, cobblestones, cowboy shot, from side, depth of field, neon lights, rim light, dark blue palette, moody, quiet', anime, false, 'woman'), null);
  assert.match(reviewDirectorPrompt('A dragon flies over the mountains at sunset in warm light.', BUILTIN_PROFILES.sdxl, false, 'cat'), /lost the main subject "cat"/);

  assert.equal(fitDirectorPrompt('cat, 1cat, Cat, none, 1, warm  light, 2girls', anime), 'cat, warm light, 2girls', 'junk, duplicates and animal count prefixes are dropped');
  assert.equal(fitDirectorPrompt(Array.from({ length: 90 }, (_, i) => `tag${i}`).join(', '), anime).split(', ').length, anime.length[1]);
  assert.equal(fitDirectorPrompt('A cat, sitting.', BUILTIN_PROFILES.sdxl), 'A cat, sitting.', 'sentence prompts are left alone');
});

test('the director writes full prompts and real variations', async () => {
  const { buildImageDirectorGuide, reviewDirectorPrompt, sameAsOriginal, VARIATION_PROBLEM } = await import('../src/lib/localModels/director.ts');
  const { heuristicProfile, BUILTIN_PROFILES } = await import('../src/lib/localModels/profiles.ts');
  const anime = heuristicProfile({ repo: 'cagliostrolab/animagine-xl-4.0', file: 'a.safetensors', tags: [] });
  assert.deepEqual(anime.length, [28, 45]);
  assert.match(buildImageDirectorGuide('enhance', anime), /Fill every group[\s\S]*hair colour[\s\S]*clothing[\s\S]*framing and camera[\s\S]*light and colour/);
  const thin = '1girl, solo, wet hair, barefoot, walking, sea, fog, morning light, anime style';
  assert.match(reviewDirectorPrompt(thin, anime, false, 'girl'), /only 9 tags, too few/, 'the nine-tag Enhance result is sent back');
  assert.match(reviewDirectorPrompt('A fox stands in the snow at dawn, soft light.', BUILTIN_PROFILES.sdxl), /too thin/);
  assert.equal(sameAsOriginal(`girl, ${thin}`, thin), true, 'the variation the user got was the same prompt');
  assert.equal(sameAsOriginal('1girl, solo, long silver hair, white sundress, sitting on a rock, from below, sunset, orange sky, waves, rim light, calm', thin), false);
  assert.match(VARIATION_PROBLEM, /clearly change the composition/);
});

test('Re-create loads the prompt that was actually used, without the provider envelope', async () => {
  const { getRecreatePrompt } = await loadModule('src/lib/prompts/promptHistory.ts');
  const tags = '1girl, solo, wet hair, barefoot, walking, sea, fog, morning light, anime style';
  const rule = 'TONE AND TEXTURE\nFollow the requested medium and lighting.';
  const once = `${rule}\n\nCREATIVE BRIEF\n${tags}`;
  assert.equal(getRecreatePrompt({ mediaType: 'image', prompt: tags, imageGenerationPrompt: once }), tags);
  assert.equal(getRecreatePrompt({ mediaType: 'image', prompt: tags, imageGenerationPrompt: `${rule}\n\nCREATIVE BRIEF\n${once}` }), tags, 'a nested envelope from an earlier re-create is peeled too');
  assert.equal(getRecreatePrompt({ mediaType: 'image', prompt: tags, imageGenerationPrompt: tags }), tags);
  const route = fs.readFileSync(path.join(root, 'api/openai-image-generate.ts'), 'utf8');
  assert.match(route, /imageGenerationPrompt: provider === 'comfyui' \? body\.prompt : generationPrompt/, 'local images store the prompt ComfyUI received');
});

test('model profiles come from names, tags and model cards within safe bounds', async () => {
  const { BUILTIN_PROFILES, cardText, heuristicProfile, mergeCardProfile, sanitizeProfile } = await import('../src/lib/localModels/profiles.ts');
  const pony = heuristicProfile({ repo: 'a/pony-realism-v2', file: 'x.safetensors', tags: [] });
  assert.equal(pony.style, 'tags');
  assert.match(pony.prefix, /^score_9/);
  const lightning = heuristicProfile({ repo: 'RunDiffusion/Juggernaut-XL-Lightning', file: 'x.safetensors', tags: ['sdxl-lightning'] });
  assert.deepEqual([lightning.steps, lightning.cfg, lightning.sampler, lightning.scheduler], [6, 1.5, 'euler', 'sgm_uniform'], 'distilled models sample in few steps');
  assert.equal(lightning.style, 'natural');
  assert.equal(lightning.source, 'defaults');

  const merged = mergeCardProfile(BUILTIN_PROFILES.sdxl, { style: 'tags', steps: 30, cfg: 5, sampler: 'euler_ancestral', scheduler: 'normal', positivePrefix: 'masterpiece, high score',
    negative: 'lowres, bad hands', triggerWords: ['ohwx', 'a long sentence that is not a trigger word at all'], strengths: 'Anime characters with clean line art.' });
  assert.deepEqual([merged.style, merged.steps, merged.cfg, merged.sampler, merged.prefix, merged.suffix, merged.source], ['tags', 30, 5, 'euler_ancestral', 'masterpiece, high score', '', 'card']);
  assert.deepEqual(merged.triggers, ['ohwx']);
  assert.deepEqual(merged.length, [28, 45]);
  assert.equal(mergeCardProfile(BUILTIN_PROFILES.sdxl, { style: '', steps: 0, cfg: 0, sampler: '', scheduler: '', positivePrefix: '', negative: '', triggerWords: [], strengths: '' }).source, 'builtin', 'an empty reading keeps the profile');

  const unsafe = sanitizeProfile({ family: 'sdxl', sampler: 'evil"; rm', scheduler: 'karras', steps: 500, cfg: -3, negative: 'a\nb<script>', label: 'x' });
  assert.deepEqual([unsafe.sampler, unsafe.scheduler, unsafe.steps, unsafe.cfg], ['dpmpp_2m', 'karras', 25, 6], 'unknown samplers and out-of-range values fall back');
  assert.equal(unsafe.negative, 'a b script');
  assert.equal(sanitizeProfile({ family: 'not-a-family' }).family, 'sdxl');
  const card = cardText('---\nlicense: x\n---\n# Model\n![img](a.png) <b>Use</b> [link](https://x.y) steps 30');
  assert.equal(card, '# Model\n Use link steps 30');
});

test('custom checkpoints and profiles drive the image graph, never a path', async () => {
  const { buildImageGraph, isCheckpointName } = await loadModule('api/_lib/comfyui.ts');
  const { heuristicProfile } = await import('../src/lib/localModels/profiles.ts');
  const profile = heuristicProfile({ repo: 'a/Juggernaut-XL-Lightning', file: 'j.safetensors', tags: [] });
  const graph = buildImageGraph({ workflow: 'sdxl', prompt: 'a fox', aspectRatio: '1:1', checkpoint: 'Juggernaut_XL_Lightning.safetensors', profile });
  assert.equal(graph.ckpt.inputs.ckpt_name, 'Juggernaut_XL_Lightning.safetensors');
  assert.deepEqual([graph.sampler.inputs.steps, graph.sampler.inputs.cfg, graph.sampler.inputs.sampler_name], [6, 1.5, 'euler']);
  assert.equal(buildImageGraph({ workflow: 'sdxl', prompt: 'a', aspectRatio: '1:1', checkpoint: '../../evil.safetensors' }).ckpt.inputs.ckpt_name, 'sd_xl_base_1.0.safetensors');
  for (const name of ['../x.safetensors', 'a/b.safetensors', 'x.ckpt', '.hidden.safetensors', 'x.safetensors\n']) assert.equal(isCheckpointName(name), false, name);
  assert.equal(isCheckpointName('RealVisXL_V5.0_fp16 (1).safetensors'), true);
});

test('English drafts skip the translation step; Turkish ones keep it', async () => {
  const { looksEnglish } = await import('../src/lib/localModels/director.ts');
  for (const draft of ['A woman in a red coat walking through a snowy market at dusk', '1girl, solo, wet hair, barefoot, walking, sea, fog', 'cinematic portrait of an old fisherman with a pipe'])
    assert.ok(looksEnglish(draft), draft);
  for (const draft of ['Gölde yürüyen ıslak saçlı bir kız', 'kedi bahcede uyuyor gunes batarken', 'bir kedi', 'Ein Mädchen läuft über den Markt']) assert.ok(!looksEnglish(draft), draft);
});
