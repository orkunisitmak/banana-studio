import { supabase } from './authService';
import {
  formatStorageBytes,
  normalizeStorageQuotaStatus,
  type StorageQuotaStatus,
} from '../lib/references/mediaUploadLimits';

export type { StorageQuotaStatus };
export type StorageQuotaMode = 'inherit' | 'limit' | 'exempt';
export interface AccountStorageQuota extends StorageQuotaStatus {
  email: string | null;
  displayName: string | null;
  role: string;
}

export const formatQuotaBytes = formatStorageBytes;

const failure = (error: { code?: string } | null, fallback: string) =>
  new Error(error?.code === '42501'
    ? 'You do not have permission to change storage quotas.'
    : error?.code === '22023'
      ? 'Enter a storage quota between 0 and 1,024 GB.'
      : fallback);

export async function loadStorageQuotaStatus(): Promise<StorageQuotaStatus> {
  const { data, error } = await supabase.rpc('get_storage_quota_status');
  if (error) throw failure(error, 'Storage usage could not be loaded. Try again.');
  return normalizeStorageQuotaStatus(data);
}

export async function loadWorkspaceStorageQuota(): Promise<AccountStorageQuota[]> {
  const { data, error } = await supabase.rpc('get_workspace_storage_quota');
  if (error) throw failure(error, 'Account storage usage could not be loaded. Try again.');
  return (Array.isArray(data) ? data : []).map(row => ({
    ...normalizeStorageQuotaStatus(row),
    email: typeof row?.email === 'string' ? row.email : null,
    displayName: typeof row?.displayName === 'string' ? row.displayName : null,
    role: typeof row?.role === 'string' ? row.role : 'user',
  }));
}

async function setStorageQuota(args: {
  p_scope: 'workspace' | 'account';
  p_user_id: string | null;
  p_mode: string;
  p_limit_bytes: number | null;
}) {
  const { data, error } = await supabase.rpc('set_storage_quota', args);
  if (error) throw failure(error, 'The storage quota could not be saved. Try again.');
  return normalizeStorageQuotaStatus(data);
}

export const saveWorkspaceStorageQuota = (limitBytes: number | null) =>
  setStorageQuota({
    p_scope: 'workspace',
    p_user_id: null,
    p_mode: limitBytes == null ? 'none' : 'limit',
    p_limit_bytes: limitBytes,
  });

export const saveAccountStorageQuota = (userId: string, mode: StorageQuotaMode, limitBytes: number | null) =>
  setStorageQuota({
    p_scope: 'account',
    p_user_id: userId,
    p_mode: mode,
    p_limit_bytes: mode === 'limit' ? limitBytes : null,
  });
