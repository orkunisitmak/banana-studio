import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const deps = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(deps + 'package.json');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const { build } = req('esbuild');

globalThis.window = globalThis;
globalThis.innerWidth = 1440;
globalThis.document = { body: { style: {} }, addEventListener() {}, removeEventListener() {} };

const [layoutOut, dialogOut] = await Promise.all([
  build({
    entryPoints: ['./src/components/youtubePreview.ts'],
    absWorkingDir: deps,
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    logLevel: 'silent',
  }),
  build({
    entryPoints: ['./src/components/YouTubePreviewDialog.tsx'],
    absWorkingDir: deps,
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'lucide-react'],
    logLevel: 'silent',
  }),
]);

const layoutMod = { exports: {} };
new Function('module', 'exports', 'require', layoutOut.outputFiles[0].text)(layoutMod, layoutMod.exports, req);
const { getPreviewLayout } = layoutMod.exports;

const dialogMod = { exports: {} };
new Function('module', 'exports', 'require', dialogOut.outputFiles[0].text)(
  dialogMod,
  dialogMod.exports,
  p => (p === 'react-dom' ? { ...req('react-dom'), createPortal: node => node } : req(p)),
);

test('getPreviewLayout returns desktop home feed dimensions by default', () => {
  const layout = getPreviewLayout('desktop', 1440);
  assert.equal(layout.columns, 3);
  assert.equal(layout.sidebar, 240);
  assert.ok(layout.thumbnailWidth > 300);
  assert.equal(layout.thumbnailHeight, (layout.thumbnailWidth * 9) / 16);
});

test('getPreviewLayout returns watch-page Up next compact thumbnail dimensions', () => {
  for (const width of [1280, 1440, 1920, 2560]) {
    const layout = getPreviewLayout('upnext', width);
    assert.equal(layout.columns, 1);
    assert.equal(layout.sidebar, 0);
    assert.equal(layout.feedWidth, 402);
    assert.equal(layout.thumbnailWidth, 168);
    assert.equal(layout.thumbnailHeight, 94.5);
  }
});

test('YouTubePreviewDialog defaults to desktop home feed and includes Up next toggle and Duration input', () => {
  const html = renderToStaticMarkup(
    React.createElement(dialogMod.exports.YouTubePreviewDialog, {
      media: { id: 'm1', url: 'https://x/m.png', mediaType: 'image', prompt: 'p', createdAt: 1 },
      initialTitle: 'My video',
      currentIndex: 0,
      totalImages: 1,
      favoritesOnly: false,
      onNavigate() {},
      onClose() {},
      refreshSource: async () => 'https://x/m.png',
    }),
  );

  assert.match(html, /data-device="desktop"/);
  assert.match(html, />Up next<\/button>/);
  assert.match(html, />Duration<input/);
  assert.match(html, /value="12:48"/);
});
