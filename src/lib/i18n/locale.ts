import { dictionaries, en, type TranslationKey } from './dictionary.js';

export type Locale = 'en' | 'tr';
export const LOCALES: readonly Locale[] = ['en', 'tr'];
export const LOCALE_STORAGE_KEY = 'banana-studio.locale';
export const LOCALE_CHANGE_EVENT = 'banana-locale-changed';

type Listener = (locale: Locale) => void;
const listeners = new Set<Listener>();
let activeLocale: Locale | undefined;

export const normalizeLocale = (value: unknown): Locale | null => {
  if (typeof value !== 'string') return null;
  const tag = value.trim().toLowerCase().replace(/_/g, '-');
  if (!tag) return null;
  if (tag === 'tr' || tag.startsWith('tr-')) return 'tr';
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  return null;
};

export const detectBrowserLocale = (): Locale => {
  try {
    // Node exposes a navigator object too; only real DOM environments should
    // decide the default language from the browser's preferred languages.
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return 'en';
    const nav = typeof navigator === 'undefined' ? undefined : navigator;
    if (!nav) return 'en';
    const candidates = Array.isArray(nav.languages) && nav.languages.length > 0
      ? nav.languages
      : [nav.language].filter(Boolean);
    for (const candidate of candidates) {
      const locale = normalizeLocale(candidate);
      if (locale) return locale;
    }
  } catch { /* restricted environment */ }
  return 'en';
};

export const readStoredLocale = (): Locale | null => {
  try {
    if (typeof localStorage === 'undefined') return null;
    return normalizeLocale(localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
};

export const persistLocale = (locale: Locale): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch { /* private browsing or storage denial */ }
};

const applyDocumentLanguage = (locale: Locale): void => {
  try {
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = locale;
  } catch { /* document unavailable */ }
};

const notify = (locale: Locale): void => {
  for (const listener of [...listeners]) {
    try { listener(locale); } catch { /* a listener must not block others */ }
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event !== 'undefined') {
      window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT));
    }
  } catch { /* non-browser environment */ }
};

export const getLocale = (): Locale => {
  if (!activeLocale) {
    activeLocale = readStoredLocale() ?? detectBrowserLocale();
    applyDocumentLanguage(activeLocale);
  }
  return activeLocale;
};

export const setLocale = (value: unknown): Locale => {
  const next = normalizeLocale(value) ?? getLocale();
  const changed = next !== activeLocale;
  activeLocale = next;
  persistLocale(next);
  applyDocumentLanguage(next);
  if (changed) notify(next);
  return next;
};

export const resetLocaleForTests = (): void => {
  activeLocale = undefined;
  listeners.clear();
};

/** React components can subscribe; non-React callers can listen directly. */
export const subscribeLocale = (listener: Listener): (() => void) => {
  listeners.add(listener);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      const next = normalizeLocale(event.newValue);
      if (!next || next === activeLocale) return;
      activeLocale = next;
      applyDocumentLanguage(next);
      for (const registered of [...listeners]) {
        try { registered(next); } catch { /* isolate listener failures */ }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener?.('storage', onStorage);
    };
  }
  return () => { listeners.delete(listener); };
};

const interpolate = (template: string, vars?: Record<string, string | number>): string => {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match);
};

export const translate = (
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
  fallback?: string,
): string => {
  const dictionary = dictionaries[locale] as Record<string, string>;
  const template = dictionary?.[key] ?? (en as Record<string, string>)[key] ?? fallback ?? key;
  return interpolate(template, vars);
};

/** Translate with the active interface language (browser/client code). */
export const t = (
  key: TranslationKey,
  vars?: Record<string, string | number>,
  fallback?: string,
): string => translate(getLocale(), key, vars, fallback);

/** Parse the first supported language from an Accept-Language header. */
export const localeFromAcceptLanguage = (
  header: string | string[] | undefined | null,
  fallback: Locale = 'en',
): Locale => {
  const value = Array.isArray(header) ? header.join(',') : header;
  if (!value || typeof value !== 'string') return fallback;
  const entries = value.split(',')
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(';');
      let quality = 1;
      for (const param of params) {
        const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param);
        if (match) {
          const parsed = Number(match[1]);
          if (Number.isFinite(parsed)) quality = Math.max(0, Math.min(1, parsed));
        }
      }
      return { tag: normalizeLocale(tag), quality, index };
    })
    .filter((entry): entry is { tag: Locale; quality: number; index: number } => entry.tag !== null)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  return entries[0]?.tag ?? fallback;
};

interface LocaleRequestLike {
  headers?: Record<string, unknown> | { [key: string]: string | string[] | undefined };
  query?: Record<string, unknown>;
  body?: unknown;
}

const headerValue = (headers: LocaleRequestLike['headers'], name: string): string | string[] | undefined => {
  if (!headers) return undefined;
  const record = headers as Record<string, unknown>;
  const direct = record[name] ?? record[name.toLowerCase()] ?? record[name.toUpperCase()];
  if (typeof direct === 'string' || Array.isArray(direct)) return direct as string | string[];
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === name.toLowerCase() && (typeof value === 'string' || Array.isArray(value))) {
      return value as string | string[];
    }
  }
  return undefined;
};

/**
 * Resolve the locale of an API request. A body/query language parameter wins,
 * then Accept-Language, then the route's historical fallback language.
 */
export const resolveRequestLocale = (
  req: LocaleRequestLike | undefined | null,
  bodyLocale?: unknown,
  fallback: Locale = 'tr',
): Locale => {
  let body: Record<string, unknown> | undefined;
  try {
    const raw = req?.body;
    if (raw && typeof raw === 'object') body = raw as Record<string, unknown>;
  } catch {
    // Some runtimes parse the body lazily and throw on malformed JSON. Locale
    // resolution must not trigger that parse before authentication.
  }
  const query = req?.query;
  const explicit = normalizeLocale(bodyLocale)
    ?? normalizeLocale(body?.locale)
    ?? normalizeLocale(body?.language)
    ?? normalizeLocale(body?.lang)
    ?? normalizeLocale(query?.locale)
    ?? normalizeLocale(query?.language)
    ?? normalizeLocale(query?.lang);
  if (explicit) return explicit;
  const header = headerValue(req?.headers, 'accept-language') ?? headerValue(req?.headers, 'x-locale');
  return localeFromAcceptLanguage(header, fallback);
};

/** Headers to attach to client requests so server messages match the UI. */
export const localeHeaders = (locale: Locale = getLocale()): Record<string, string> => ({
  'Accept-Language': locale,
});

export type { TranslationKey };
