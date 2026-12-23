import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { load, mount, services } from './helpers/galleryHarness.mjs';

createRequire(import.meta.url)('react').useImperativeHandle = (ref, create) => { ref.current = create(); };
globalThis.FileReader = class { readAsDataURL(file) { this.result = `data:${file.type};base64,cGhvdG8=`; queueMicrotask(() => this.onload()); } };
const { SavedPeople } = await load(`export { SavedPeople } from './src/components/SavedPeople';`);

test('a person saved from dropped photos while the list loads stays in the list', async () => {
  const lists = [];
  services.getSavedPeople = () => new Promise((resolve, reject) => lists.push({ resolve, reject }));
  services.getSavedPeopleCovers = async () => ({});
  services.savePerson = async person => ({ ...person, updatedAt: 5 });
  const drop = { current: null };
  const people = mount(SavedPeople, { references: [], gallery: [], fileDropRef: drop, onAdd() {}, onSaved() {} });
  const names = () => people.findAll(node => node.props?.savedId).map(node => node.props.name);
  const saveDropped = async name => {
    await people.act(() => { void drop.current([new File(['photo'], 'photo.png', { type: 'image/png' })]); });
    await people.act(() => people.label('Saved person name').props.onChange({ target: { value: name } }));
    await people.act(() => people.button('Save person').props.onClick());
  };
  const summary = (id, name) => ({ id, name, isMe: false, isShared: false, canEdit: true, createdAt: 1, updatedAt: 1 });

  await saveDropped('Ayşe');
  await people.act(() => lists[0].reject(new Error('Offline')));
  assert.deepEqual(names(), ['Ayşe'], 'a failed load keeps the saved person');

  await people.act(() => people.button('Retry').props.onClick());
  await saveDropped('Berk');
  // This answer was read before Berk was saved, and Ayşe was removed elsewhere.
  await people.act(() => lists[1].resolve([summary('cem', 'Cem')]));
  assert.deepEqual(names(), ['Berk', 'Cem']);
});
