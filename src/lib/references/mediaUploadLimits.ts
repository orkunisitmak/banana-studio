// Keep the client checks aligned with Supabase Storage's bucket limits.
export const MAX_VIDEO_UPLOAD_MB = 500;
export const MAX_VIDEO_UPLOAD_BYTES = MAX_VIDEO_UPLOAD_MB * 1024 * 1024;
export const MAX_MEDIA_UPLOAD_BYTES = MAX_VIDEO_UPLOAD_BYTES;
export const DEFAULT_STORAGE_QUOTA_BYTES = 20 * 1024 * 1024 * 1024;
export const MAX_STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024 * 1024;

export const ALLOWED_MEDIA_MIME_TYPES = [
  'application/octet-stream',
  'application/pdf',
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/svg+xml',
  'image/tiff',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'audio/aac',
  'audio/aiff',
  'audio/flac',
  'audio/mp3',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/vnd.wave',
  'audio/wav',
  'audio/wave',
  'audio/x-aiff',
  'audio/x-flac',
  'audio/x-m4a',
  'audio/x-wav',
] as const;

export const normalizeMediaMimeType = (value: string | null | undefined): string =>
  (value || '').split(';', 1)[0].trim().toLowerCase();

export const isAllowedMediaMimeType = (value: string | null | undefined): boolean => {
  const mime = normalizeMediaMimeType(value);
  return !mime || (ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(mime);
};

export const mediaUploadValidationError = (
  size: number,
  mimeType: string | null | undefined,
  label = 'File',
): string | null => {
  if (!isAllowedMediaMimeType(mimeType)) return 'This file type is not supported.';
  if (size > MAX_MEDIA_UPLOAD_BYTES) return `${label} is larger than the ${MAX_VIDEO_UPLOAD_MB} MB limit.`;
  return null;
};

export const formatStorageBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  const digits = index === 0 || Number.isInteger(value) ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[index]}`;
};

export type StorageQuotaSource = 'none' | 'workspace' | 'account' | 'exempt';

export interface StorageQuotaStatus {
  userId: string;
  usedBytes: number;
  limitBytes: number | null;
  workspaceLimitBytes: number | null;
  source: StorageQuotaSource;
  remainingBytes: number | null;
  blocked: boolean;
}

const byteAmount = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
};

export const normalizeStorageQuotaStatus = (value: unknown): StorageQuotaStatus => {
  const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const source = ['none', 'workspace', 'account', 'exempt'].includes(row.source as string) ? row.source as StorageQuotaSource : 'none';
  const usedBytes = byteAmount(row.usedBytes) ?? 0;
  const limitBytes = byteAmount(row.limitBytes);
  return {
    userId: typeof row.userId === 'string' ? row.userId : '',
    usedBytes,
    limitBytes,
    workspaceLimitBytes: byteAmount(row.workspaceLimitBytes),
    source,
    remainingBytes: limitBytes == null ? null : Math.max(0, limitBytes - usedBytes),
    blocked: limitBytes != null && usedBytes >= limitBytes,
  };
};

export const storageQuotaShare = (status: Pick<StorageQuotaStatus, 'limitBytes' | 'usedBytes'>): number | null =>
  status.limitBytes == null ? null : status.limitBytes === 0 ? 1 : Math.min(1, status.usedBytes / status.limitBytes);

export const storageQuotaUploadError = (
  status: Pick<StorageQuotaStatus, 'usedBytes' | 'limitBytes'>,
  uploadBytes: number,
): string | null => {
  const limit = status.limitBytes;
  if (limit == null) return null;
  const used = Math.max(0, Number(status.usedBytes) || 0);
  const next = used + Math.max(0, Number(uploadBytes) || 0);
  if (next <= limit) return null;
  return `Storage quota exceeded (${formatStorageBytes(next)} would exceed ${formatStorageBytes(limit)}; ${formatStorageBytes(used)} used). Remove media or raise the storage quota before uploading.`;
};

export const storageUploadErrorMessage = (message: string | null | undefined): string | null => {
  const text = message || '';
  if (/storage quota exceeded/i.test(text)) {
    return 'Storage quota exceeded. Remove media or raise the storage quota before uploading.';
  }
  if (/file type is not allowed|mime type|invalid mime/i.test(text)) {
    return 'This file type is not supported.';
  }
  if (/exceeds the .* byte storage limit|maximum allowed size|payload too large/i.test(text)) {
    return `This file is larger than the ${MAX_VIDEO_UPLOAD_MB} MB limit.`;
  }
  return null;
};

export const parseStorageQuotaGiBInput = (text: string): number | null | undefined => {
  const trimmed = text.trim().replace(/\s*(?:gib|gb)$/i, '');
  if (!trimmed) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(trimmed)) return undefined;
  const bytes = Math.round(Number(trimmed.replace(/,/g, '')) * 1024 ** 3);
  return Number.isSafeInteger(bytes) && bytes <= MAX_STORAGE_QUOTA_BYTES ? bytes : undefined;
};
