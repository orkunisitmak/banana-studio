import { buildMediaStorageUrl, normalizeAssetBaseUrl } from '../../src/lib/config/publicConfig.js';

const envBaseUrl = (names: string[], label: string, env: Record<string, string | undefined>): string | undefined => {
  for (const name of names) {
    if (env[name]?.trim()) return normalizeAssetBaseUrl(env[name], label);
  }
  return undefined;
};

export const serverImageBaseUrl = (env: Record<string, string | undefined> = process.env): string | undefined =>
  envBaseUrl(['ASSET_BASE_URL_IMAGE', 'IMAGE_BASE_URL', 'BASE_URL_IMAGE'], 'image base URL', env);

export const serverTextBaseUrl = (env: Record<string, string | undefined> = process.env): string | undefined =>
  envBaseUrl(['ASSET_BASE_URL_TEXT', 'TEXT_BASE_URL', 'BASE_URL_TEXT'], 'text base URL', env);

export const serverMediaUrl = (path: string, imageBaseUrl = serverImageBaseUrl()): string =>
  buildMediaStorageUrl(path, imageBaseUrl ? '' : new URL(process.env.SUPABASE_URL || '').origin, imageBaseUrl);
