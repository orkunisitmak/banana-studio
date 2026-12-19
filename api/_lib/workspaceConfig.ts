import { validateCloudPublicConfig } from '../../src/lib/config/publicConfig.js';
import { serverImageBaseUrl, serverTextBaseUrl } from './assetBaseUrl.js';
export const getCloudWorkspaceConfig = (env = process.env) => validateCloudPublicConfig({
  mode: 'cloud', supabaseUrl: env.SUPABASE_URL,
  supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY,
  baseUrl: {
    image: serverImageBaseUrl(env),
    text: serverTextBaseUrl(env),
  },
});
