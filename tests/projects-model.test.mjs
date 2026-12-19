import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundle = await build({
  stdin: { contents: "export * from './src/lib/projects/projectModel';", resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const model = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('project brief and concept cards normalize and survive roundtrip', () => {
  let project = model.createProject({ name: '  24 saat terk edilmiş otelde  ', brief: { topic: 'Abandoned hotel', emotion: 'Unease' } }, 100);
  assert.equal(project.name, '24 saat terk edilmiş otelde');
  project = model.updateProjectBrief(project, { details: 'Keep the red hallway light', topic: 'Hotel at night' }, 101);
  project = model.toggleProjectBriefLink(project, 'linkedPeople', { id: 'person-1', name: 'Ece' }, 102);
  project = model.toggleProjectBriefLink(project, 'linkedReferences', { id: 'ref-1', name: 'Lobby photo' }, 103);
  project = model.addConceptCard(project, { title: 'Closer face', composition: 'Close-up in corridor', references: 'Lobby photo' }, 104);
  project = model.updateConceptCard(project, project.concepts[0].id, { title: 'Closer face in corridor' }, 105);
  project = model.linkImagesToConcept(project, project.concepts[0].id, ['img-1', 'img-2', 'img-1'], 106);
  const restored = model.normalizeProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restored, project);
  assert.deepEqual(restored.brief.linkedPeople, [{ id: 'person-1', name: 'Ece' }]);
  assert.deepEqual(restored.concepts[0].imageIds, ['img-1', 'img-2']);
  assert.equal(restored.concepts[0].title, 'Closer face in corridor');
});

test('named branches stay isolated when one branch is edited', () => {
  let project = model.createProject({ name: 'Hotel' }, 1);
  project = model.addConceptCard(project, { title: 'Corridor' }, 2);
  const conceptId = project.concepts[0].id;
  project = model.addBranch(project, { conceptId, label: 'Daha karanlık koridor', note: 'Koridor iyi, yüz küçük kaldı', sourceImageId: 'img-source', resultImageId: 'img-dark' }, 3);
  project = model.addBranch(project, { conceptId, label: 'Daha yakın yüz', note: 'Yüz daha belirgin', sourceImageId: 'img-source', resultImageId: 'img-close' }, 4);
  const [first, second] = project.branches;
  const beforeSecond = JSON.parse(JSON.stringify(second));
  const beforeSource = project.branches[0].sourceImageId;

  project = model.updateBranch(project, first.id, { note: 'Corridor works, face stayed small', label: 'Dark corridor v2' }, 5);
  assert.equal(project.branches[0].label, 'Dark corridor v2');
  assert.equal(project.branches[0].note, 'Corridor works, face stayed small');
  assert.equal(project.branches[0].sourceImageId, 'img-source');
  assert.equal(project.branches[0].resultImageId, 'img-dark');
  assert.deepEqual(project.branches[1], beforeSecond);
  assert.equal(project.branches[0].sourceImageId, beforeSource);
  assert.equal(project.branches.length, 2);

  assert.throws(() => model.addBranch(project, { label: '', sourceImageId: 'a', resultImageId: 'b' }), /needs a name/);
  assert.throws(() => model.addBranch(project, { label: 'Same image', sourceImageId: 'a', resultImageId: 'a' }), /different image/);
  assert.throws(() => model.updateBranch(project, second.id, { resultImageId: 'img-source' }), /different image/);
  assert.deepEqual(project.branches[1], beforeSecond);
});

test('final changes accumulate history and keep earlier decisions', () => {
  let project = model.createProject({ name: 'Hotel' }, 1);
  project = model.setProjectFinal(project, { imageId: 'img-a', note: 'Koridor iyi' }, 10);
  project = model.setProjectFinal(project, { imageId: 'img-b', note: 'Yüz daha iyi' }, 20);
  assert.equal(project.finalImageId, 'img-b');
  assert.equal(project.finalNote, 'Yüz daha iyi');
  assert.equal(project.finalDecidedAt, 20);
  assert.deepEqual(project.finalHistory.map(entry => ({ imageId: entry.imageId, note: entry.note, decidedAt: entry.decidedAt })), [
    { imageId: 'img-a', note: 'Koridor iyi', decidedAt: 10 },
    { imageId: 'img-b', note: 'Yüz daha iyi', decidedAt: 20 },
  ]);
  const unchanged = model.setProjectFinal(project, { imageId: 'img-b', note: 'Yüz daha iyi' }, 30);
  assert.equal(unchanged, project);
  project = model.setProjectFinal(project, { imageId: 'img-a', note: 'Eski karara dönüldü' }, 40);
  assert.equal(project.finalImageId, 'img-a');
  assert.equal(project.finalHistory.length, 3);
  assert.equal(project.finalHistory[0].note, 'Koridor iyi');
  assert.equal(project.finalHistory[1].imageId, 'img-b');
  assert.equal(project.finalHistory[2].imageId, 'img-a');
  assert.throws(() => model.setProjectFinal(project, { imageId: '   ' }), /Choose an image/);
});

test('removing a concept card clears only its branch links and image ids stay unique', () => {
  let project = model.createProject({ name: 'Hotel' }, 1);
  project = model.addConceptCard(project, { title: 'First' }, 2);
  project = model.addConceptCard(project, { title: 'Second' }, 3);
  const [firstCard, secondCard] = project.concepts;
  project = model.linkImagesToConcept(project, firstCard.id, ['img-1'], 4);
  project = model.linkImagesToConcept(project, secondCard.id, ['img-2'], 5);
  project = model.addBranch(project, { conceptId: firstCard.id, label: 'Branch', sourceImageId: 'img-1', resultImageId: 'img-3' }, 6);
  project = model.addBranch(project, { conceptId: secondCard.id, label: 'Other', sourceImageId: 'img-2', resultImageId: 'img-4' }, 7);
  assert.deepEqual(model.getProjectImageIds(project).sort(), ['img-1', 'img-2', 'img-3', 'img-4']);

  project = model.removeConceptCard(project, firstCard.id, 8);
  assert.deepEqual(project.concepts.map(card => card.id), [secondCard.id]);
  assert.equal(project.branches[0].conceptId, null);
  assert.equal(project.branches[1].conceptId, secondCard.id);
  assert.equal(project.branches[1].label, 'Other');

  project = model.unlinkImageFromConcept(project, secondCard.id, 'img-2', 9);
  assert.deepEqual(project.concepts[0].imageIds, []);
});
