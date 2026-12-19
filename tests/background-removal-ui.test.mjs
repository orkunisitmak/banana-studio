import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + 'package.json');
const { build } = req('esbuild');

globalThis.window = globalThis;
globalThis.location = { origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '', pathname: '/' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.__BANANA_STUDIO_CONFIG__ = { mode: 'local', userId: '00000000-0000-0000-0000-000000000000', sessionId: '00000000-0000-0000-0000-000000000000' };
globalThis.document = { body: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
req('react-dom').createPortal = node => node;

async function load(entry, patches = []) {
  const out = await build({
    entryPoints: [entry], absWorkingDir: root, bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [root + 'node_modules'], logLevel: 'silent',
    external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    plugins: [{
      name: 'background-removal-ui-fixture',
      setup(b) {
        if (patches.length) {
          b.onLoad({ filter: /\.tsx$/ }, async args => {
            const fs = await import('node:fs');
            let contents = fs.readFileSync(args.path, 'utf8');
            for (const [from, to] of patches) contents = contents.replace(from, to);
            return { contents, loader: 'tsx' };
          });
        }
      },
    }],
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);
  return mod.exports;
}

const { renderToStaticMarkup } = req('react-dom/server');
const React = req('react');
const { Gallery } = await load('./src/components/Gallery.tsx');
const { SavedReferenceImages } = await load('./src/components/SavedReferenceImages.tsx');

const item = (id, o = {}) => ({
  id, url: 'https://example.com/' + id + '.png', thumbnailUrl: 'https://example.com/' + id + '.png', prompt: 'a cat ' + id,
  aspectRatio: '1:1', resolution: '1K', imageModel: 'gemini-3-pro-image-preview', mediaType: 'image', createdAt: Date.now(), referenceImages: [], ...o,
});
const galleryProps = {
  images: [item('a')], currentFolderId: null, onFolderSelect() {}, selectedImageId: null, onImageSelect() {}, onClear() {},
  onUseAsReference() {}, onRecreate() {}, onDelete() {}, onDeleteMultiple() {}, onMove() {}, onToggleFavorite() {},
};

test('Gallery exposes a named Remove background action on completed image cards and in the detail panel', () => {
  const withoutAction = renderToStaticMarkup(React.createElement(Gallery, galleryProps));
  assert.doesNotMatch(withoutAction, /Remove background/);
  const cards = renderToStaticMarkup(React.createElement(Gallery, { ...galleryProps, onRemoveBackground: async () => {} }));
  assert.match(cards, /aria-label="Remove background from image a"/);
  assert.match(cards, /title="Remove background"/);
  const detail = renderToStaticMarkup(React.createElement(Gallery, { ...galleryProps, selectedImageId: 'a', onRemoveBackground: async () => {} }));
  assert.match(detail, /aria-label="Remove background from image a"/);
  assert.match(detail, /Remove background/);
});

test('Saved reference cards expose a named Remove background action', () => {
  const html = renderToStaticMarkup(React.createElement(SavedReferenceImages, {
    images: [{ id: 'r1', data: 'data:image/png;base64,AAAA', mimeType: 'image/png', name: 'Portrait', createdAt: 1, canEdit: true }],
    onAdd() {}, onSaved() {}, onRemove: async () => {}, onDragStart() {}, onDragEnd() {},
  }));
  assert.match(html, /aria-label="Remove background from saved reference Portrait"/);
  assert.match(html, /title="Remove background"/);
});

const { SavedPeople } = await load('./src/components/SavedPeople.tsx', [
  ["const [people, setPeople] = useState<SavedPersonSummary[]>([]);", "const [people, setPeople] = useState<SavedPersonSummary[]>([{ id: 'p1', name: 'Ada', isMe: false, createdAt: 1, updatedAt: 1, canEdit: true }]);"],
  ["const [covers, setCovers] = useState<Record<string, string>>({});", "const [covers, setCovers] = useState<Record<string, string>>({ p1: 'data:image/png;base64,AAAA' });"],
  ["const [coverState, setCoverState] = useState<'loading' | 'ready' | 'failed'>('loading');", "const [coverState, setCoverState] = useState<'loading' | 'ready' | 'failed'>('ready');"],
  ["const [loading, setLoading] = useState(true);", "const [loading, setLoading] = useState(false);"],
]);

test('Saved people portrait cards expose a named Remove background action', () => {
  const html = renderToStaticMarkup(React.createElement(SavedPeople, {
    references: [], gallery: [], onAdd() {}, onSaved() {},
  }));
  assert.match(html, /aria-label="Remove background from Ada"/);
  assert.match(html, /title="Remove background from Ada"/);
});
