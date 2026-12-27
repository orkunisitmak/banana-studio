import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

async function loadDialog(overrides = {}) {
  const out = await build({
    entryPoints: ['./src/components/YouTubePreviewDialog.tsx'],
    absWorkingDir: deps,
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'lucide-react'],
    logLevel: 'silent',
    plugins: Object.keys(overrides).length
      ? [
          {
            name: 'override-state',
            setup(b) {
              b.onLoad({ filter: /YouTubePreviewDialog\.tsx$/ }, args => {
                let source = fs.readFileSync(args.path, 'utf8');
                if (overrides.device) {
                  source = source.replace(
                    "useState<PreviewDevice>(() => window.innerWidth < 768 ? 'mobile' : 'desktop')",
                    `useState<PreviewDevice>('${overrides.device}')`,
                  );
                }
                if (overrides.duration !== undefined) {
                  source = source.replace(
                    "useState('12:48')",
                    `useState(${JSON.stringify(overrides.duration)})`,
                  );
                }
                return { contents: source, loader: 'tsx' };
              });
            },
          },
        ]
      : [],
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(
    mod,
    mod.exports,
    p => (p === 'react-dom' ? { ...req('react-dom'), createPortal: node => node } : req(p)),
  );
  return mod.exports.YouTubePreviewDialog;
}

const layoutOut = await build({
  entryPoints: ['./src/components/youtubePreview.ts'],
  absWorkingDir: deps,
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
  logLevel: 'silent',
});
const layoutMod = { exports: {} };
new Function('module', 'exports', 'require', layoutOut.outputFiles[0].text)(layoutMod, layoutMod.exports, req);
const { getPreviewLayout } = layoutMod.exports;

const DefaultDialog = await loadDialog();
const UpNextEmptyDurationDialog = await loadDialog({ device: 'upnext', duration: '' });
const LongDurationDialog = await loadDialog({ device: 'upnext', duration: '1:02:15' });

const baseProps = {
  media: { id: 'm1', url: 'https://x/m.png', mediaType: 'image', prompt: 'p', createdAt: 1 },
  initialTitle: 'My video',
  currentIndex: 0,
  totalImages: 1,
  favoritesOnly: false,
  onNavigate() {},
  onClose() {},
  refreshSource: async () => 'https://x/m.png',
};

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
  const html = renderToStaticMarkup(React.createElement(DefaultDialog, baseProps));

  assert.match(html, /data-device="desktop"/);
  assert.match(html, /class="ytp-grid"/);
  assert.match(html, />Up next<\/button>/);
  assert.match(html, />Duration<input/);
  assert.match(html, /value="12:48"/);
});

test('YouTubePreviewDialog renders Up next watch layout without home grid and hides duplicate search icon', () => {
  const html = renderToStaticMarkup(React.createElement(UpNextEmptyDurationDialog, baseProps));

  assert.match(html, /data-device="upnext"/);
  assert.match(html, /class="ytp-watch"/);
  assert.match(html, /class="ytp-upnext-list"/);
  assert.doesNotMatch(html, /class="ytp-grid"/);
  assert.match(html, /168 × 95 px/);
  assert.match(html, /\[data-device=upnext\] \.ytp-masthead-end>svg:first-child\{display:none\}/);
});

test('YouTubePreviewDialog omits duration badge on selected card when duration is empty and shows custom duration when set', () => {
  const emptyHtml = renderToStaticMarkup(React.createElement(UpNextEmptyDurationDialog, baseProps));
  const selectedEmpty = emptyHtml.match(/<article[^>]*data-selected-thumbnail="true"[\s\S]*?<\/article>/)?.[0] || '';
  assert.ok(selectedEmpty.length > 0);
  assert.doesNotMatch(selectedEmpty, /class="ytp-duration"/);

  const longHtml = renderToStaticMarkup(React.createElement(LongDurationDialog, baseProps));
  const selectedLong = longHtml.match(/<article[^>]*data-selected-thumbnail="true"[\s\S]*?<\/article>/)?.[0] || '';
  assert.match(selectedLong, /<span class="ytp-duration">1:02:15<\/span>/);
});
