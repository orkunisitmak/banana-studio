export type AssetKind = 'image' | 'text';
export type AssetBaseUrls = { image?: string; text?: string };
export type CloudPublicConfig = { mode: 'cloud'; supabaseUrl: string; supabasePublishableKey: string; baseUrl?: AssetBaseUrls };
export type MediaPathMatch = { matched: false } | { matched: true; path: string | null };

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const MEDIA_STORAGE_PATH = /^\/storage\/v1\/(?:object|render\/image)\/(?:public|sign|authenticated)\/media\/(.+)$/;

export const isSafeAssetPath = (path: string): boolean =>
  Boolean(path) && !path.split('/').some(part => !part || part === '.' || part === '..');

export const parseAssetPath = (encodedPath: string): string | undefined => {
  try {
    const path = decodeURIComponent(encodedPath);
    return isSafeAssetPath(path) ? path : undefined;
  } catch {
    return undefined;
  }
};

export const normalizeAssetBaseUrl = (value: unknown, label = 'asset base URL'): string | undefined => {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw new Error(`Invalid ${label}.`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}.`);
  }
  const local = LOCAL_HOSTNAMES.has(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    || url.username || url.password || url.search || url.hash) {
    throw new Error(`Use a credential-free HTTPS ${label} without a query or fragment.`);
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (path.split('/').some(part => part === '.' || part === '..')) throw new Error(`Invalid ${label}.`);
  return `${url.origin}${path}`;
};

export const normalizeAssetBaseUrls = (value: unknown): AssetBaseUrls | undefined => {
  if (value == null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid asset base URL configuration.');
  const input = value as Record<string, unknown>;
  const image = normalizeAssetBaseUrl(input.image, 'image base URL');
  const text = normalizeAssetBaseUrl(input.text, 'text base URL');
  if (!image && !text) return undefined;
  return { ...(image ? { image } : {}), ...(text ? { text } : {}) };
};

export const buildAssetUrl = (baseUrl: string | undefined, path: string): string | undefined => {
  if (!baseUrl) return undefined;
  if (!isSafeAssetPath(path)) throw new Error('Invalid asset path.');
  return `${baseUrl}/${path.split('/').map(encodeURIComponent).join('/')}`;
};

export const buildMediaStorageUrl = (
  path: string,
  projectOrigin: string,
  imageBaseUrl?: string,
): string => {
  if (!isSafeAssetPath(path)) throw new Error('Invalid asset path.');
  if (imageBaseUrl) return buildAssetUrl(imageBaseUrl, path)!;
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${projectOrigin}/storage/v1/object/authenticated/media/${encoded}`;
};

export const matchMediaStoragePath = (
  value: string,
  projectUrl: string,
  imageBaseUrl?: string,
): MediaPathMatch => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { matched: false };
  }
  if (url.username || url.password) return { matched: false };
  try {
    const project = new URL(projectUrl);
    if (url.origin === project.origin) {
      const match = url.pathname.match(MEDIA_STORAGE_PATH);
      if (match) return { matched: true, path: parseAssetPath(match[1]) ?? null };
    }
  } catch { /* A missing project URL cannot match a workspace media path. */ }
  if (imageBaseUrl) {
    try {
      const base = new URL(imageBaseUrl);
      if (url.origin !== base.origin) return { matched: false };
      const basePath = base.pathname === '/' ? '' : base.pathname.replace(/\/+$/, '');
      if (basePath && !url.pathname.startsWith(`${basePath}/`)) return { matched: false };
      const encoded = basePath ? url.pathname.slice(basePath.length + 1) : url.pathname.replace(/^\/+/, '');
      return { matched: true, path: parseAssetPath(encoded) ?? null };
    } catch {
      return { matched: false };
    }
  }
  return { matched: false };
};

export const configuredAssetBaseUrl = (kind: AssetKind): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  const config = (window as typeof window & { __BANANA_STUDIO_CONFIG__?: { baseUrl?: AssetBaseUrls } }).__BANANA_STUDIO_CONFIG__;
  const value = config?.baseUrl?.[kind];
  return typeof value === 'string' && value ? value : undefined;
};

export const resolveAssetUrl = (kind: AssetKind, path: string, fallbackBaseUrl?: string): string => {
  const baseUrl = configuredAssetBaseUrl(kind) ?? fallbackBaseUrl;
  if (!baseUrl) throw new Error(`No ${kind} asset base URL is configured.`);
  return buildAssetUrl(baseUrl, path)!;
};

/** Provider and service-role credentials are never public configuration. */
export const validateCloudPublicConfig = (value: unknown): CloudPublicConfig => {
  const input = value as Partial<CloudPublicConfig> | null;
  if (!input || input.mode !== 'cloud' || typeof input.supabaseUrl !== 'string' || typeof input.supabasePublishableKey !== 'string') throw new Error('Workspace configuration is incomplete.');
  const url = new URL(input.supabaseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Use the HTTPS URL of your own Supabase project.');
  const key = input.supabasePublishableKey;
  let allowed = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (!allowed) {
    try { const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); allowed = key.split('.').length === 3 && payload.role === 'anon'; }
    catch { /* Never accept a secret or malformed value as public configuration. */ }
  }
  if (!allowed) throw new Error('Configure a Supabase publishable or legacy anon key, never a secret or service-role key.');
  const baseUrl = normalizeAssetBaseUrls(input.baseUrl);
  return { mode: 'cloud', supabaseUrl: url.origin, supabasePublishableKey: key, ...(baseUrl ? { baseUrl } : {}) };
};
