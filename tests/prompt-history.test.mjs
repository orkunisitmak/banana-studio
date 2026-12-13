import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({ stdin: { contents: `
  export * from './src/lib/prompts/promptHistory.ts';
  export { applyBrainstormTextPolicy } from './src/lib/prompts/brainstormText.ts';
  export { describeEditRegion } from './src/lib/images/imageEditRegion.ts';
  export { assembleSunburstBrainstormIdea, moveEditSourceFirst, prepareSunburstGeneration,
    prepareNanoBanana3Generation, preserveSunburstEditBrief, preserveSunburstSourceBrief } from './src/lib/images/imagePrompting.ts';
  export { NANO_BANANA_3_MODEL } from './src/lib/images/nanoBanana3.ts';
`, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'esm' });
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const settings = { imageModel: 'gpt-image-2.6-sunburst', aspectRatio: '1:1', resolution: '1K' };
const area = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

test('new-image Re-create removes the actual rendering preamble even after repeated saves, without changing literal copy', () => {
  const draft = 'A painted harbor. Print "IMAGE 2" on the pier.';
  const first = api.prepareSunburstGeneration(draft, [], settings).prompt;
  const nested = api.prepareSunburstGeneration(first, [], settings).prompt;
  const media = { mediaType: 'image', prompt: 'Gallery title', originalPrompt: 'A pier.' };
  for (const imageGenerationPrompt of [first, nested]) {
    assert.equal(api.getRecreatePrompt({ ...media, imageGenerationPrompt }), draft);
  }
  const custom = 'TONE AND TEXTURE\nOrange paint.\n\nCREATIVE BRIEF\nKeep both headings.';
  assert.equal(api.getRecreatePrompt({ ...media, imageGenerationPrompt: custom }), custom);
  const nano = api.prepareNanoBanana3Generation(draft, [{ id: 'example' }], { ...settings, imageModel: api.NANO_BANANA_3_MODEL, nanoBanana3Options: { mode: 'generate' } });
  assert.equal(api.getRecreatePrompt({ ...media, referenceImages: nano.referenceImages, imageGenerationPrompt: nano.prompt }), draft);
});

test('whole-image and area Re-create recover ordered reference tags without carrying over the old edit scope or selected geometry', () => {
  const draft = 'Apply the pattern from @REFERENCE[fabric] to @REFERENCE[chair]. Keep "image 1".\n\nUSER EDIT SCOPE\nLeave the frame untouched.';
  const originalPrompt = 'Use @REF_IMAGE_1 as the pattern.';
  const options = { ...settings, imageOperation: 'edit', originalPrompt };
  for (const selection of [{ editScope: 'image' }, { editRegion: area }, { editRegion: { ...area, expandsCanvas: true } }]) {
    const refs = [{ id: 'fabric' }, { id: 'chair', ...selection }];
    const compiled = api.prepareSunburstGeneration(draft, refs, options);
    const sent = api.moveEditSourceFirst(compiled.prompt, compiled.referenceImages, 1);
    const suffix = selection.editRegion ? `\n\n${api.describeEditRegion(selection.editRegion, 1024, 1024)}\n\nMARKUP\nOutline on image 1.` : '';
    const saved = { mediaType: 'image', prompt: 'Gallery title', originalPrompt, referenceImages: refs,
      imageGenerationReferenceIds: sent.referenceImages.map(ref => ref.id), imageGenerationPrompt: (sent.prompt + suffix).replaceAll('\n', '\r\n') };
    const restored = api.getRecreatePrompt(saved);
    assert.equal(restored, draft);
    assert.equal(api.getRecreateOriginalPrompt(saved), 'Use @REFERENCE[fabric] as the pattern.');
    assert.equal(api.prepareSunburstGeneration(restored, refs, options).prompt, compiled.prompt);
  }
});

test('Revert distinguishes the original request from appended edit instructions and respects an explicitly blank draft', () => {
  const brief = 'Recolor the vase.\nPreserve all other faces.';
  for (const selection of [{ editScope: 'image' }, { editRegion: area }]) {
    const expanded = api.preserveSunburstEditBrief('Use a jade glaze.', brief, [{ id: 'vase', ...selection }], settings);
    assert.equal(api.getOriginalImagePrompt(expanded), brief);
    assert.equal(api.getOriginalImagePrompt(api.applyBrainstormTextPolicy(expanded, true)), brief);
    assert.equal(api.getOriginalImagePrompt(expanded, ''), '');
  }
});

test('no-text Brainstorm preserves both compositions on reuse but does not return nested footers on Revert', () => {
  const original = 'A single train.';
  const idea = api.assembleSunburstBrainstormIdea('In snow.', original, []);
  const nested = api.preserveSunburstSourceBrief('Wide shot.', idea, []);
  assert.equal(api.getOriginalImagePrompt(nested), original);
  const prompt = api.applyBrainstormTextPolicy(nested, true).replaceAll('\n', '\r\n');
  assert.equal(api.getOriginalImagePrompt(prompt), original);
  assert.equal(api.flattenPreparedImageBrief(prompt), api.applyBrainstormTextPolicy('Wide shot.\n\nIn snow.\n\nA single train.', true));
  const edited = `${idea}\n\nKeep this caption.`;
  assert.equal(api.getOriginalImagePrompt(edited), undefined);
  assert.equal(api.flattenPreparedImageBrief(edited), edited);
});

test('Revert removes inner source wrappers before and after dispatch moves a no-text policy', () => {
  const original = 'Kadrajda tek bir tren olsun.';
  const idea = api.applyBrainstormTextPolicy(api.assembleSunburstBrainstormIdea('Karlı dağlar.', original, []), true);
  const reused = api.preserveSunburstSourceBrief('Geniş açı.', idea, []);
  const flat = api.applyBrainstormTextPolicy(`Geniş açı.\n\nKarlı dağlar.\n\n${original}`, true);
  for (const prompt of [reused, api.applyBrainstormTextPolicy(reused, true)]) {
    assert.equal(api.getOriginalImagePrompt(prompt), original);
    assert.equal(api.flattenPreparedImageBrief(prompt), flat);
  }
});
