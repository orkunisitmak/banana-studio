import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount, services } from './helpers/galleryHarness.mjs';

const { AdminPanel } = await load(`export { AdminPanel } from './src/components/AdminPanel';`);
const dialog = node => node.type === 'dialog' ? { showModal() {}, close() {}, querySelector: () => null } : null;

const openAccess = async (...emails) => {
  const calls = { asked: [], removed: [], added: [], answer: true };
  services.getAuthorizedEmails = async () => emails.map((email, i) => ({ id: `id-${i}`, email, is_active: true, created_at: '2026-01-01T00:00:00Z' }));
  services.getSession = async () => ({ user: { id: 'admin', email: 'Owner@example.com' } });
  services.removeAuthorizedEmail = async id => { calls.removed.push(id); };
  services.addAuthorizedEmail = async email => { calls.added.push(email); };
  window.confirm = message => { calls.asked.push(message); return calls.answer; };
  const panel = mount(AdminPanel, { activeTab: 'access', onTabChange() {}, onClose() {}, onViewUserGallery() {} }, dialog);
  await panel.act();
  return { panel, calls };
};

test('admins cannot remove their own access, even when they are the only one listed', async () => {
  for (const emails of [['owner@example.com'], ['ayse@example.com', 'owner@example.com']]) {
    const { panel } = await openAccess(...emails);
    const own = panel.button('You cannot remove your own access (owner@example.com)');
    assert.equal(own?.props.disabled, true, emails.join());
    assert.equal(own.props.title, 'You cannot remove your own access');
  }
});

test('removing someone else names the address first, and only a yes removes it', async () => {
  const { panel, calls } = await openAccess('ayse@example.com', 'owner@example.com');
  const remove = () => panel.act(() => panel.button('Remove access for ayse@example.com').props.onClick());
  calls.answer = false;
  await remove();
  assert.match(calls.asked[0], /ayse@example\.com/);
  assert.deepEqual(calls.removed, []);
  calls.answer = true;
  await remove();
  assert.deepEqual(calls.removed, ['id-0']);
  assert.equal(panel.button('Remove access for ayse@example.com'), undefined);
});

test('adding an invalid email says so instead of doing nothing', async () => {
  const { panel, calls } = await openAccess('owner@example.com');
  const type = value => panel.act(() => panel.label('Email to authorize').props.onChange({ target: { value } }));
  for (const value of ['ayse.example.com', 'ayse@']) {
    await type(value);
    await panel.act(() => panel.button('Add').props.onClick());
    assert.match(panel.text(panel.find(node => node.props?.role === 'alert')), /Enter a valid email address/, value);
  }
  assert.deepEqual(calls.added, []);
  await type(' Ayse@example.com ');
  await panel.act(() => panel.button('Add').props.onClick());
  assert.deepEqual(calls.added, ['ayse@example.com']);
});
