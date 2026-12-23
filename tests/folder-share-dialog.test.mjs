import test from 'node:test';
import assert from 'node:assert/strict';
import { load, mount, services } from './helpers/galleryHarness.mjs';

const { FolderShareDialog } = await load(`export { FolderShareDialog } from './src/components/FolderShareDialog';`);

function open() {
  const requests = [];
  services.manageFolderShare = (id, action) => new Promise((resolve, reject) => requests.push({ id, action, resolve, reject }));
  const window = () => {
    let closed = 0;
    const app = mount(FolderShareDialog, { folder: { id: 'f1', name: 'Campaign' }, onClose: () => { closed++; } }, () => ({ showModal() {} }));
    return Object.assign(app, { closed: () => closed, dialog: () => app.find(node => node.type === 'dialog').props });
  };
  return { requests, window };
}

test('the window closes in every way while sharing is still being checked', async () => {
  const { window } = open();
  const app = window();
  await app.act();
  const close = app.button('Close sharing').props;
  assert.ok(!close.disabled);
  close.onClick();
  let prevented = false;
  app.dialog().onCancel({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'React removes the window, so the browser must not close it by itself');
  app.dialog().onClose();
  assert.equal(app.closed(), 3);
});

test('a link created after its window closed is read by the next window, even if creating fails', async () => {
  for (const settle of [request => request.resolve({ active: true }), request => request.reject(new Error('Failed'))]) {
    const { requests, window } = open();
    const first = window();
    await first.act();
    await first.act(() => requests[0].resolve({ active: false }));
    await first.act(() => first.button('Create share link').props.onClick());
    first.unmount();
    const next = window();
    await next.act();
    assert.deepEqual(requests.map(request => request.action), ['status', 'create'], 'the status before the change is not read');
    assert.match(next.text(), /Checking sharing/);
    await next.act(() => settle(requests[1]));
    await next.act();
    assert.equal(requests[2]?.action, 'status');
    await next.act(() => requests[2].resolve({ active: true, token: 'token' }));
    await next.act();
    assert.match(next.text(), /Link sharing is on/);
  }
});
