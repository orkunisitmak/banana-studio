import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('src/App.tsx');
const gallery = read('src/components/Gallery.tsx');
const controls = read('src/components/Controls.tsx');

const lazyImport = name => `React.lazy(() => import('./${name}').then(module => ({ default: module.${name} })))`;

test('AdminPanel and AdminModelUsage load on demand after the admin opens the panel', () => {
  assert.ok(!app.includes("import { AdminPanel } from './components/AdminPanel'"));
  assert.ok(app.includes("const AdminPanel = React.lazy(() => import('./components/AdminPanel').then(module => ({ default: module.AdminPanel })));"));
  assert.match(app, /useEffect\(\(\) => \{ if \(isAdminPanelOpen\) setIsAdminPanelLoaded\(true\); \}, \[isAdminPanelOpen\]\);/);
  assert.match(app, /!isLocalWorkspace\(\) && userProfile\?\.role === 'admin' && isAdminPanelLoaded && \(\s*<LazyDialogErrorBoundary>\s*<React\.Suspense fallback=\{[\s\S]*?\}>\s*<AdminPanel\s+isOpen=\{isAdminPanelOpen\}/);
});

test('Gallery lazy-loads every secondary dialog and renders it through the existing boundary', () => {
  for (const name of ['GalleryImageEditor', 'ImageCompareDialog', 'YouTubePreviewDialog', 'FolderShareDialog', 'HelpCenter', 'GallerySearchDialog']) {
    assert.ok(!gallery.includes(`import { ${name} } from './${name}'`), `${name} must not be eagerly imported`);
    assert.ok(gallery.includes(`const ${name} = ${lazyImport(name)};`), `${name} must be a React.lazy component`);
  }
  assert.ok(gallery.includes('const searchDialog = isSearchOpen && <LazyDialogErrorBoundary><React.Suspense fallback={dialogLoading}><GallerySearchDialog'));
  assert.ok(gallery.includes('{isHelpCenterLoaded && <LazyDialogErrorBoundary><React.Suspense fallback={dialogLoading}><HelpCenter open={isHelpCenterOpen}'));
  assert.match(gallery, /\{sharingFolder && !isReadOnly && <LazyDialogErrorBoundary><React\.Suspense fallback=\{dialogLoading\}><FolderShareDialog/);
  assert.match(gallery, /\{comparisonIds && <LazyDialogErrorBoundary><React\.Suspense fallback=\{dialogLoading\}><ImageCompareDialog/);
  assert.match(gallery, /\{isYouTubePreviewOpen && selectedMedia && isComparableImage\(selectedMedia\) && <LazyDialogErrorBoundary><React\.Suspense fallback=\{dialogLoading\}><YouTubePreviewDialog/);
  assert.match(gallery, /<LazyDialogErrorBoundary inline>\s*<React\.Suspense fallback=\{[\s\S]*?\}>\s*<GalleryImageEditor/);
});

test('the composer lazy-loads the canvas edit area without changing its save contract', () => {
  assert.ok(!controls.includes("import { ImageEditArea } from './ImageEditArea'"));
  assert.ok(controls.includes(`const ImageEditArea = ${lazyImport('ImageEditArea')};`));
  assert.match(controls, /\{!isVideoMode && editAreaSourceId && config\.referenceImages\.find\(ref => ref\.id === editAreaSourceId\) && \(\s*<LazyDialogErrorBoundary>\s*<React\.Suspense fallback=\{[\s\S]*?\}>\s*<ImageEditArea\s+source=\{config\.referenceImages\.find\(ref => ref\.id === editAreaSourceId\)!\}\s+onClose=\{\(\) => setEditAreaSourceId\(null\)\}/);
  assert.match(controls, /onChange\(next\);\s*setEditAreaSourceId\(null\);\s*setGenerationError\(null\);/);
});

test('the canvas editor is only imported by lazy-loaded editing surfaces', () => {
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true })
    .map(file => `src/${file.replaceAll('\\', '/')}`)
    .filter(file => /\.(ts|tsx)$/.test(file));
  const importers = files.filter(file => /from ['"][^'"]*\/ImageEditCanvas['"]/.test(read(file)))
    .map(file => file.replace(/^src\/components\//, ''));
  assert.deepEqual(new Set(importers), new Set(['ImageEditArea.tsx', 'GalleryImageEditor.tsx']));
  assert.ok(!controls.includes("from './ImageEditCanvas'"));
});
