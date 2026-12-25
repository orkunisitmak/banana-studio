import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Mounts the real GalleryImageEditor with a minimal hook renderer (as in youtube-channel-ref.test.mjs)
// and checks that closing the editor focuses the Edit this image button that replaces it.
const react = `const R=()=>globalThis.__renderer;export const useState=v=>R().useState(v),useRef=v=>R().useRef(v),useEffect=(f,d)=>R().useEffect(f,d),useMemo=(f,d)=>R().useMemo(f,d);
  const h=(type,props,...children)=>({type,props:{...props,children}});export default {createElement:h,Fragment:'Fragment'};`;
const stubs = {
  react,
  'jsx-runtime': 'export const jsx=(type,props)=>({type,props}),jsxs=jsx,Fragment="Fragment";',
  'lucide-react': 'const i="i";export const AlertTriangle=i,ArrowRight=i,Check=i,Expand=i,Image=i,ImagePlus=i,Loader2=i,Pencil=i,RotateCcw=i,Sparkles=i,SquareDashedMousePointer=i,Wand2=i,X=i;',
  ProviderRoutingSettings: 'export const useProviderWorkspace=()=>({settings:{preferences:{},loading:false},route:{error:null,provider:"openai"}});',
  GalleryEditResults: 'export const GalleryEditResults=()=>null;',
  ImageEditCanvas: 'export const ImageEditCanvas=()=>null;',
  ImageEditComparison: 'export const ImageEditComparison=()=>null;',
  outpaintSource: 'export const renderOutpaintSource = async url => "data:image/png;base64," + btoa(url);',
  ControlDropdown: 'export const Dropdown=()=>null;',
  PromptComposerUI: 'const s="";export const ImageCountControl=()=>null,PROMPT_PANEL_CLASS=s,PROMPT_INPUT_CLASS=s,PROMPT_TEXTAREA_CLASS=s,PROMPT_TOOLBAR_CLASS=s,PROMPT_SETTINGS_CLASS=s,PROMPT_ACTIONS_CLASS=s,PROMPT_REVERT_CLASS=s,promptResizeClass=()=>s,promptEnhanceClass=()=>s,promptGenerateClass=()=>s;',
  geminiService: 'export const enhancePrompt=async()=>{throw new Error("unused")};',
};
const names = Object.keys(stubs).filter(name => !['react', 'jsx-runtime'].includes(name));
const compiled = await build({ entryPoints: ['src/components/GalleryImageEditor.tsx'], absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', logLevel: 'silent',
  loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  plugins: [{ name: 'fixture', setup(b) {
    const filter = new RegExp(`^(react|react/jsx-runtime|lucide-react)$|[\\\\/](${names.filter(n => n !== 'lucide-react').join('|')})$`);
    b.onResolve({ filter }, args => ({ path: args.path === 'react/jsx-runtime' ? 'jsx-runtime' : args.path.split(/[\\/]/).at(-1), namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', contents: stubs[args.path] }));
  } }] });
const { GalleryImageEditor } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const mount = props => {
  const slots = []; let cursor = 0, tree, effects;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  globalThis.__renderer = {
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = { v: typeof init === 'function' ? init() : init };
      return [slots[i].v, next => { slots[i].v = typeof next === 'function' ? next(slots[i].v) : next; }];
    },
    useRef(init) { const i = cursor++; if (!(i in slots)) slots[i] = { current: init }; return slots[i]; },
    useMemo(make, deps) { const i = cursor++; if (!(i in slots) || !same(slots[i].deps, deps)) slots[i] = { v: make(), deps }; return slots[i].v; },
    useEffect(run, deps) { const i = cursor++; const prev = slots[i]; if (!prev || !deps || !same(prev.deps, deps)) effects.push(() => { prev?.cleanup?.(); slots[i] = { deps, cleanup: run() }; }); },
  };
  const focused = [];
  const handlers = {};
  const walk = node => { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk);
    if (node.props) nodes.push(node.props);
    if (node.props?.['aria-label'] === 'Close image edit') handlers.close = node.props.onClick;
    if (node.props?.['data-gallery-image-editor'] !== undefined) handlers.keyDown = node.props.onKeyDown;
    if (node.props?.ref) node.props.ref.current = { focus: () => focused.push(node.props['aria-label']), scrollIntoView() {} }; walk(node.props?.children); };
  const nodes = [];
  const render = () => { cursor = 0; effects = []; nodes.length = 0; tree = GalleryImageEditor(props); walk(tree); effects.forEach(run => run()); };
  render();
  const find = predicate => nodes.find(predicate);
  const control = name => find(p => p['aria-label'] === name || (p.onClick && [p.children].flat().includes(name)));
  return { focused, handlers, find, control, canvas: () => find(p => p.onCanvasLoad), update: values => { Object.assign(props, values); render(); } };
};

test('closing the image editor focuses the Edit this image button', () => {
  globalThis.window = { innerWidth: 1200 };
  const image = { id: 'a', url: 'https://example.com/a.png', prompt: 'cat', mediaType: 'image' };
  const ui = mount({ image, images: [image], isEditing: false, onStart() {}, onGenerate: async () => [], onClose() {} });
  assert.deepEqual(ui.focused, [], 'mounting closed must not steal focus');
  ui.update({ isEditing: true });
  assert.deepEqual(ui.focused, [], 'opening without a selected area focuses nothing');
  ui.update({ isEditing: false });
  assert.deepEqual(ui.focused, ['Edit this image']);
});

test('the Close button and Escape both call onClose', () => {
  globalThis.window = { innerWidth: 1200 };
  const image = { id: 'a', url: 'https://example.com/a.png', prompt: 'cat', mediaType: 'image' };
  let closed = 0;
  const ui = mount({ image, images: [image], isEditing: true, onStart() {}, onGenerate: async () => [], onClose: () => { closed += 1; } });
  ui.handlers.close();
  assert.equal(closed, 1, 'Close button');
  ui.handlers.keyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(closed, 2, 'Escape');
});

const saved = { id: 'saved', mediaType: 'image', prompt: 'Scene', url: 'https://example.test/full.png?old', storagePath: 'full.png', thumbnailUrl: 'https://example.test/thumb.png' };
const square = { width: 1024, height: 1024 };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('a hidden canvas error can be retried in Whole image, and only explicit edits join its result strip', async () => {
  globalThis.window = { innerWidth: 1200 };
  const submitted = [];
  const renewed = 'https://example.test/full.png?renewed';
  const ui = mount({ image: saved, isEditing: true, refreshSource: async () => renewed,
    onGenerate: async config => { submitted.push(config); return ['job']; } });
  ui.control('Whole image').onClick();
  ui.update();
  ui.canvas().onCanvasError();
  ui.update();
  assert.ok(ui.find(p => p.role === 'alert'));
  await ui.control('Retry loading image').onClick();
  ui.update();
  assert.equal(ui.canvas().source.data, renewed);
  assert.equal(ui.control('Generate image edit'), undefined, 'a renewed URL alone does not establish the dimensions');
  ui.canvas().onCanvasLoad(square);
  ui.update();
  ui.control('Edit prompt').onChange({ target: { value: 'change the sky' } });
  ui.update();
  assert.equal(ui.control('Generate image edit').disabled, false);
  ui.control('Generate image edit').onClick();
  await flush();
  const [source] = submitted[0].referenceImages;
  assert.equal(source.data, renewed);
  assert.equal(source.editScope, 'image');
  assert.equal(source.editRegion, undefined);
  const job = { id: 'job', mediaType: 'image', referenceImages: [source], status: 'pending' };
  ui.update({ images: [
    job,
    { ...job, id: 'unselected', referenceImages: [{ ...source, editScope: undefined }] },
    { ...job, id: 'donor', referenceImages: [{ ...source, isEditSource: false }] },
  ] });
  assert.deepEqual(ui.find(p => p.jobs).jobs.map(item => item.id), ['job']);
});

test('a renewed link keeps a resized mask, but never reuses the old measurement or an obsolete retry', async () => {
  globalThis.window = { innerWidth: 1200 };
  let resolveRetry;
  const submitted = [];
  const ui = mount({ image: saved, isEditing: true, refreshSource: () => new Promise(resolve => { resolveRetry = resolve; }),
    onGenerate: async config => { submitted.push(config); return ['job']; } });
  const region = { x: .1, y: .2, width: .4, height: .5 };
  ui.canvas().onCanvasLoad(square);
  ui.canvas().onChange(region);
  ui.update();
  ui.control('Edit prompt').onChange({ target: { value: 'paint it blue' } });
  const resized = { ...region, width: .55 };
  ui.canvas().onChange(resized);
  ui.update();
  assert.equal(ui.control('Generate image edit').disabled, false);
  ui.canvas().onCanvasError();
  ui.update();
  const pending = ui.control('Retry loading image').onClick();
  const image = { ...saved, url: 'https://example.test/full.png?new' };
  ui.update({ image });
  assert.equal(ui.control('Generate image edit').disabled, true);
  ui.canvas().onCanvasLoad({ width: 1536, height: 1024 });
  resolveRetry('https://example.test/full.png?stale');
  await pending;
  ui.update();
  assert.equal(ui.canvas().source.data, image.url);
  const submit = { key: 'Enter', ctrlKey: true, preventDefault() {}, stopPropagation() {} };
  ui.handlers.keyDown({ ...submit, keyCode: 229 });
  assert.deepEqual(submitted, [], 'IME confirmation cannot queue a paid edit');
  ui.handlers.keyDown(submit);
  await flush();
  assert.equal(submitted[0].openaiImageOptions.width, 1536);
  assert.deepEqual(submitted[0].referenceImages[0].editRegion, resized);
  assert.equal(submitted[0].referenceImages[0].data, image.url);
  ui.update({ image: { ...image, url: 'https://example.test/other.png', storagePath: 'other.png' } });
  assert.equal(ui.canvas().region, undefined, 'a replacement file cannot inherit the old mask');
});

test('a renewed link leaves a loaded edit alone and is the one submitted; the prompt stays while a failed link reloads', async () => {
  globalThis.window = { innerWidth: 1200 };
  const submitted = [];
  const ui = mount({ image: saved, isEditing: true, onGenerate: async config => { submitted.push(config); return ['job']; } });
  ui.canvas().onCanvasLoad(square);
  ui.update();
  ui.control('Whole image').onClick();
  ui.update();
  ui.control('Edit prompt').onChange({ target: { value: 'make the jacket red' } });
  const renewed = { ...saved, url: 'https://example.test/full.png?new' };
  ui.update({ image: renewed });
  assert.equal(ui.canvas().source.data, saved.url, 'the loaded picture is not loaded again');
  assert.equal(ui.control('Generate image edit').disabled, false);
  ui.control('Generate image edit').onClick();
  await flush();
  assert.equal(submitted[0].referenceImages[0].data, renewed.url);
  ui.update();
  ui.find(p => p.alt === saved.prompt).onError();
  ui.update();
  assert.equal(ui.canvas().source.data, renewed.url);
  assert.equal(ui.find(p => p.role === 'alert'), undefined, 'a renewed link is tried before an error is shown');
  assert.equal(ui.control('Edit prompt').value, 'make the jacket red');
  assert.equal(ui.control('Generate image edit').disabled, true, 'the reloaded picture is measured first');
  ui.canvas().onCanvasLoad(square);
  ui.update();
  assert.equal(ui.control('Generate image edit').disabled, false);
});

test('closing during expansion cancels preparation; a later error retries only the current layout', async () => {
  globalThis.window = { innerWidth: 1200 };
  let finishFirst;
  const submitted = [];
  const requests = [
    () => new Promise(resolve => { finishFirst = resolve; }),
    async () => { throw new Error('Read failed'); },
    async () => 'current',
  ];
  const ui = mount({ image: saved, isEditing: true, refreshSource: () => requests.shift()(),
    onGenerate: async config => { submitted.push(config); return ['job']; } });
  ui.canvas().onCanvasLoad(square);
  ui.update();
  ui.control('Expand canvas').onClick();
  ui.update();
  ui.update({ isEditing: false });
  finishFirst('obsolete');
  await flush();
  ui.update({ isEditing: true });
  assert.equal(ui.control('Generate image edit'), undefined);
  ui.canvas().onCanvasLoad({ width: 1536, height: 1024 });
  ui.update();
  await flush();
  ui.update();
  assert.ok(ui.find(p => p.role === 'alert'));
  ui.control('Retry expansion').onClick();
  ui.update();
  await flush();
  ui.update();
  assert.equal(ui.find(p => p.role === 'alert'), undefined);
  const preview = ui.find(p => p.alt === 'Expanded canvas preview');
  assert.equal(ui.control('Generate image edit').disabled, false);
  ui.control('Generate image edit').onClick();
  await flush();
  const [source] = submitted[0].referenceImages;
  assert.equal(source.data, preview.src);
  assert.equal(source.editRegion.expandsCanvas, true);
  assert.deepEqual(source.editRegion.layers.map(layer => layer.id), ['expand-left', 'expand-right']);
  const result = { ...saved, id: 'job', imageEditSourceId: saved.id, referenceImages: [],
    imageEditProtection: { sourceReferenceId: source.id, region: source.editRegion, preservedOutsideRegion: true } };
  ui.update({ images: [result] });
  ui.find(p => p.jobs).onSelect('job');
  ui.update();
  assert.ok(ui.find(p => p['data-edit-result-preview'] !== undefined));
  assert.equal(ui.find(p => p.normalResult), undefined, 'a saved expanded result has no aligned comparison even when references are omitted');
});

test('with the details pane hidden the editor is unmounted on close, so the Gallery moves focus to the Details toggle first', async () => {
  const { readFileSync } = await import('node:fs');
  const gallery = readFileSync(new URL('../src/components/Gallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /<button ref=\{detailsToggleRef\} type="button" data-gallery-details-toggle/);
  assert.match(gallery, /onClose=\{\(\) => \{ if \(!isDetailsVisible\) detailsToggleRef\.current\?\.focus\(\{ preventScroll: true \}\); setEditingMediaId\(null\); \}\}/);
});

test('the prompt resize handle is a vertical slider whose value follows the arrow keys', () => {
  globalThis.window = { innerWidth: 1200, innerHeight: 900 };
  const ui = mount({ image: saved, isEditing: true, onGenerate: async () => [] });
  ui.control('Whole image').onClick();
  ui.canvas().onCanvasLoad(square);
  ui.update();
  const handle = () => ui.control('Resize edit prompt field');
  assert.equal(handle()?.role, 'slider');
  assert.equal(handle()['aria-orientation'], 'vertical');
  assert.deepEqual([handle()['aria-valuemin'], handle()['aria-valuenow'], handle()['aria-valuemax']], [96, 96, 600]);
  const press = (key, times = 1, max = 600) => {
    for (let i = 0; i < times; i++) {
      handle().onKeyDown({ key, preventDefault() {}, stopPropagation() {} });
      ui.update();
      const height = handle()['aria-valuenow'];
      assert.ok(height >= 96 && height <= max, `${height} is outside 96-${max} after press ${i + 1}`);
      assert.equal(ui.control('Edit prompt').style.height, `${height}px`);
    }
    return handle()['aria-valuenow'];
  };
  assert.equal(press('ArrowUp'), 120);
  assert.equal(press('ArrowUp', 30), 600, 'the height stays within the announced maximum');
  assert.equal(press('ArrowDown'), 576);
  assert.equal(press('ArrowDown', 30), 96, 'the height stays within the announced minimum');
  globalThis.window.innerHeight = 700;
  assert.equal(press('ArrowUp', 30, 420), 420, 'a short screen stops it earlier');
});
