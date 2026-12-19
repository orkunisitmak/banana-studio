import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const req = createRequire(root + '/package.json');
const { build } = req('esbuild');

async function loadModule(entry) {
  const out = await build({
    entryPoints: [entry],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}

const dictionary = await loadModule('src/lib/i18n/dictionary.ts');
const locale = await loadModule('src/lib/i18n/locale.ts');

const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test('English and Turkish dictionaries expose identical, non-empty keys and placeholders', () => {
  const enKeys = Object.keys(dictionary.en).sort();
  const trKeys = Object.keys(dictionary.tr).sort();
  assert.deepEqual(trKeys, enKeys);
  for (const key of enKeys) {
    assert.equal(typeof dictionary.en[key], 'string', `en.${key}`);
    assert.equal(typeof dictionary.tr[key], 'string', `tr.${key}`);
    assert.ok(dictionary.en[key].trim().length > 0, `en.${key} is empty`);
    assert.ok(dictionary.tr[key].trim().length > 0, `tr.${key} is empty`);
    assert.deepEqual(placeholders(dictionary.tr[key]), placeholders(dictionary.en[key]), `placeholders differ for ${key}`);
  }
});

test('previously hardcoded Turkish timeout and session messages are localized in both languages', () => {
  assert.equal(dictionary.en['error.session.verifyTimeout'], 'Session verification timed out. Refresh the page and try again.');
  assert.equal(dictionary.tr['error.session.verifyTimeout'], 'Oturum doğrulama süresi aşıldı. Sayfayı yenileyip yeniden dene.');
  assert.match(dictionary.en['server.gemini.timeout'], /Gemini response timed out/);
  assert.match(dictionary.tr['server.gemini.timeout'], /Gemini yanıt süresi aşıldı/);
  assert.match(dictionary.en['server.text.timeout'], /Model response timed out/);
  assert.match(dictionary.tr['server.text.timeout'], /Model yanıt süresi aşıldı/);
  assert.match(dictionary.en['server.text.modelIncomplete'].replace('{model}', 'GPT-6.3 Astra'), /^GPT-6\.3 Astra response could not be completed/);
  assert.match(dictionary.tr['server.text.modelIncomplete'].replace('{model}', 'GPT-6.3 Astra'), /^GPT-6\.3 Astra yanıtı tamamlanamadı/);
});

test('locale resolution honors Accept-Language quality order, request parameters, and fallbacks', () => {
  assert.equal(locale.localeFromAcceptLanguage('tr-TR,tr;q=0.9,en;q=0.8'), 'tr');
  assert.equal(locale.localeFromAcceptLanguage('en-US,en;q=0.9,tr;q=0.8'), 'en');
  assert.equal(locale.localeFromAcceptLanguage('de-DE,fr;q=0.9'), 'en');
  assert.equal(locale.localeFromAcceptLanguage('de-DE', 'tr'), 'tr');
  assert.equal(locale.localeFromAcceptLanguage('en;q=0.4,tr;q=0.9'), 'tr');
  assert.equal(locale.resolveRequestLocale({ headers: { 'accept-language': 'en-GB' } }, undefined, 'tr'), 'en');
  assert.equal(locale.resolveRequestLocale({ headers: { 'Accept-Language': 'tr-TR' } }, undefined, 'en'), 'tr');
  assert.equal(locale.resolveRequestLocale({ headers: { 'accept-language': 'en' }, body: { locale: 'tr' } }), 'tr');
  assert.equal(locale.resolveRequestLocale({ headers: { 'accept-language': 'tr' }, query: { lang: 'en' } }), 'en');
  assert.equal(locale.resolveRequestLocale({ headers: { 'accept-language': 'en' } }, 'tr'), 'tr');
  assert.equal(locale.resolveRequestLocale({ headers: { 'accept-language': 'de' } }, undefined, 'tr'), 'tr');
});

test('locale resolution does not trigger a lazy request body parse', () => {
  const request = { headers: { 'accept-language': 'en' } };
  Object.defineProperty(request, 'body', { get() { throw new Error('Invalid JSON'); } });
  assert.equal(locale.resolveRequestLocale(request, undefined, 'tr'), 'en');
});

test('language preference persists in localStorage and survives a reload', () => {
  const entries = new Map();
  const previous = { localStorage: globalThis.localStorage, document: globalThis.document, navigator: globalThis.navigator };
  const documentStub = { documentElement: { lang: '' }, createElement() { return {}; } };
  const navigatorStub = { language: 'tr-TR', languages: ['tr-TR', 'en'] };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
    },
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentStub });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigatorStub });

  try {
    locale.resetLocaleForTests();
    assert.equal(locale.getLocale(), 'tr', 'browser language is used when nothing is stored');
    const seen = [];
    const unsubscribe = locale.subscribeLocale(value => seen.push(value));
    assert.equal(locale.setLocale('en'), 'en');
    assert.deepEqual(seen, ['en']);
    assert.equal(entries.get(locale.LOCALE_STORAGE_KEY), 'en');
    assert.equal(documentStub.documentElement.lang, 'en');
    assert.deepEqual(locale.localeHeaders(), { 'Accept-Language': 'en' });
    unsubscribe();

    // Simulate a page reload: the module cache is gone, but storage remains.
    locale.resetLocaleForTests();
    assert.equal(locale.getLocale(), 'en');
  } finally {
    locale.resetLocaleForTests();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, { configurable: true, value });
    }
  }
});

test('an invalid stored locale falls back to browser detection', () => {
  const previous = { localStorage: globalThis.localStorage, document: globalThis.document, navigator: globalThis.navigator };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => key === locale.LOCALE_STORAGE_KEY ? 'de-DE' : null, setItem() {} },
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { lang: '' }, createElement() { return {}; } } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language: 'en-US', languages: ['en-US'] } });
  try {
    locale.resetLocaleForTests();
    assert.equal(locale.getLocale(), 'en');
  } finally {
    locale.resetLocaleForTests();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else Object.defineProperty(globalThis, key, { configurable: true, value });
    }
  }
});

// Real API handler with only auth and the spend ledger stubbed.
const stubbed = /(auth|openaiGuard)\.js$/;
const out = await build({
  entryPoints: ['api/anthropic-text-generate.ts'],
  absWorkingDir: root,
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
  plugins: [{
    name: 'stubs',
    setup(b) {
      b.onResolve({ filter: stubbed }, a => ({ path: a.path.match(stubbed)[1], namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({
        contents: a.path === 'auth'
          ? 'export const applyCors=()=>{};export const requireUser=async()=>({id:"u1"});export const createUserScopedClient=()=>({rpc:()=>({abortSignal:async()=>({data:{"claude-opus-5.5":"anthropic"}})}),from:()=>({insert:()=>({abortSignal:async()=>({error:null})})})});'
          : 'export const startOpenAIRequest=async()=>({id:"g1",finish:async()=>{}});',
        loader: 'js',
      }));
    },
  }],
});
const handler = (await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))).default;
const call = async (headers, body) => {
  const res = {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
    on() {}, off() {},
  };
  await handler({ method: 'POST', headers, body }, res);
  return res;
};
const brief = extra => ({
  model: 'claude-opus-5.5',
  reasoningEffort: 'high',
  contents: { parts: [{ text: 'a brief' }] },
  usageContext: { action: 'enhance', prompt: 'p' },
  ...extra,
});

test('real server route selects its error language from Accept-Language', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const english = await call({ 'accept-language': 'en-US,en;q=0.9' }, brief());
    const turkish = await call({ 'accept-language': 'tr-TR,tr;q=0.9' }, brief());
    assert.equal(english.code, 503);
    assert.equal(turkish.code, 503);
    assert.equal(english.body.error, dictionary.en['server.text.anthropicKeyMissing']);
    assert.equal(turkish.body.error, dictionary.tr['server.text.anthropicKeyMissing']);
  } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  }
});

test('real server route accepts a language parameter in the request body', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
  try {
    const english = await call({}, brief({ locale: 'en', reasoningEffort: 'extreme' }));
    const turkish = await call({ 'accept-language': 'en' }, brief({ locale: 'tr', reasoningEffort: 'extreme' }));
    assert.equal(english.code, 400);
    assert.equal(turkish.code, 400);
    assert.equal(english.body.error, dictionary.en['server.text.unsupportedThinking']);
    assert.equal(turkish.body.error, dictionary.tr['server.text.unsupportedThinking']);
  } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  }
});
