import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const req = createRequire(import.meta.url);
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const out = await build({ entryPoints: [fileURLToPath(new URL('../src/components/HistoryPanel.tsx', import.meta.url))], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['react', 'lucide-react'], logLevel: 'silent' });
const mod = { exports: {} };
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, req);

const chips = image => [...renderToStaticMarkup(React.createElement(mod.exports.HistoryPanel, { images: [image], onSelect() {}, isOpen: true, onClose() {} })).matchAll(/font-mono[^>]*>([^<]+)</g)].map(m => m[1]);
const base = { id: 'm1', url: 'https://x/m', thumbnailUrl: 'https://x/t.jpg', prompt: 'p', isLoading: false };

test('History chips show a video\'s own quality and ratio, not the placeholder defaults', () => {
  assert.deepEqual(chips({ ...base, mediaType: 'video', aspectRatio: '16:9', resolution: '1K', videoAspectRatio: '9:16', videoQuality: '1080p' }), ['1080p', '9:16']);
});

test('History chips for an image still show its resolution and ratio', () => {
  assert.deepEqual(chips({ ...base, mediaType: 'image', aspectRatio: '3:4', resolution: '2K' }), ['2K', '3:4']);
});

test('History chips show Happy Wan label, provider, action and Source ratio on Edit/Extend', () => {
  const html = renderToStaticMarkup(React.createElement(mod.exports.HistoryPanel, {
    images: [{
      ...base, mediaType: 'video', videoModel: 'happy-wan', generationProvider: 'fal',
      videoOperation: 'extend', videoQuality: '1080p', videoAspectRatio: 'adaptive',
      falEndpoint: 'alibaba/happy-wan/extend-video',
    }],
    onSelect() {}, isOpen: true, onClose() {},
  }));
  assert.match(html, />Happy Wan</);
  assert.match(html, />fal\.ai</);
  assert.match(html, />Extend</);
  assert.match(html, />Source</);

  const primeHtml = renderToStaticMarkup(React.createElement(mod.exports.HistoryPanel, {
    images: [{
      ...base, mediaType: 'video', videoModel: 'happy-wan', generationProvider: 'fal',
      videoOperation: 'edit', videoQuality: '1080p', videoAspectRatio: 'adaptive',
      falEndpoint: 'alibaba/happy-wan/prime/edit-video',
    }],
    onSelect() {}, isOpen: true, onClose() {},
  }));
  assert.match(primeHtml, />Happy Wan Prime</);
  assert.match(primeHtml, />Video edit</);
  assert.match(primeHtml, />Source</);

  const primeMalformedHtml = renderToStaticMarkup(React.createElement(mod.exports.HistoryPanel, {
    images: [{
      ...base, mediaType: 'video', videoModel: 'happy-wan', generationProvider: 'fal',
      videoOperation: 'generate', videoQuality: '1080p', videoAspectRatio: 'adaptive',
      happyWanOptions: { enableSafetyChecker: true, tier: 'Prime' },
      falEndpoint: 'alibaba/happy-wan/prime/image-to-video',
    }],
    onSelect() {}, isOpen: true, onClose() {},
  }));
  assert.match(primeMalformedHtml, />Happy Wan Prime</);
  assert.match(primeMalformedHtml, />Image to video</);
});
