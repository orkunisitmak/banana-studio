import type { GeneratedMedia } from '../../types';
import { indexBatchItems, mapBatchItems, type BatchDownloadFile } from './batchDownload';

export interface BatchManifestEntry {
  id: string;
  file: string | null;
  /** 'record' when the full row was loaded, 'index' when only the gallery index record was available. */
  source: 'record' | 'index';
  mediaType: GeneratedMedia['mediaType'];
  createdAt: string;
  prompt: string;
  originalPrompt?: string;
  providerPrompt?: string;
  provider?: string;
  model?: string;
  aspectRatio?: string;
  resolution?: string;
  videoDuration?: number;
  costUsd?: number;
  references: string[];
}

/** Resolves to `fallback` if `work` rejects or has not settled within `ms`. */
export const settleWithin = <T,>(work: Promise<T>, ms: number, fallback: T): Promise<T> => new Promise(resolve => {
  const timer = setTimeout(() => resolve(fallback), ms);
  work.then(resolve, () => resolve(fallback)).finally(() => clearTimeout(timer));
});

export const MANIFEST_VERSION = 1;
/** Per-item bound on the detail load; a slow or hanging read falls back to the index record. */
export const DETAIL_LOAD_TIMEOUT_MS = 10_000;
/** Detail loads run a few at a time so a large selection does not open one request per item at once. */
export const DETAIL_LOAD_CONCURRENCY = 4;

export interface ManifestMedia { media: GeneratedMedia; source: 'record' | 'index' }

/** Gallery index records omit reference_images and other detail-only
 * fields, so load the full record for each item and keep the index record
 * only when that load fails. */
export const loadManifestMedia = async (
  ids: string[], index: GeneratedMedia[], load: (id: string) => Promise<GeneratedMedia | null>,
  { timeoutMs = DETAIL_LOAD_TIMEOUT_MS, concurrency = DETAIL_LOAD_CONCURRENCY } = {},
): Promise<ManifestMedia[]> => {
  let fallbackById: Map<string, GeneratedMedia> | undefined;
  const results = await mapBatchItems<ManifestMedia | undefined>(ids, concurrency, async id => {
    const record = await settleWithin(load(id), timeoutMs, null);
    if (!record || (record.status === 'completed' && !record.url && record.storagePath)) {
      fallbackById ??= indexBatchItems(index, item => item.id);
      const shown = fallbackById.get(id);
      if (!record) return shown ? { media: shown, source: 'index' } : undefined;
      // A detail read can succeed without signing the file. Keep its metadata
      // and use the displayed link only for the very same completed object.
      if (shown?.url && shown.storagePath === record.storagePath) {
        return { media: { ...record, url: shown.url }, source: 'record' };
      }
    }
    return { media: record, source: 'record' };
  });
  return results.filter((item): item is ManifestMedia => !!item);
};

const timestamp = (value: number): string => Number.isFinite(value) ? new Date(value).toISOString() : '';

/** Describe the selected items next to their ZIP file names. Only reference
 * names are listed: media URLs are signed and never belong in an export. */
export const buildBatchManifest = (
  ids: string[], media: (GeneratedMedia | ManifestMedia)[], files: Pick<BatchDownloadFile, 'name'>[],
): string => {
  const entries = indexBatchItems(media, entry => 'media' in entry ? entry.media.id : entry.id);
  // IDs may contain dots. Strip only the last extension and ignore nested assets.
  const archived = indexBatchItems(files, file => /^banana-([^/]+)(?:\.[^./]+|\/manifest\.json)$/.exec(file.name)?.[1]);
  const items: BatchManifestEntry[] = [];
  for (const id of ids) {
    const found = entries.get(id);
    if (!found) continue;
    const item = 'media' in found ? found.media : found;
    items.push({
      id,
      file: archived.get(id)?.name ?? null,
      source: 'media' in found ? found.source : 'index',
      mediaType: item.mediaType,
      createdAt: timestamp(item.createdAt),
      prompt: item.prompt,
      originalPrompt: item.originalPrompt,
      providerPrompt: item.imageGenerationPrompt ?? item.providerExpandedPrompt,
      provider: item.generationProvider,
      model: item.providerModel ?? item.imageModel ?? item.videoModel,
      aspectRatio: item.mediaType === 'video' ? item.videoAspectRatio : item.aspectRatio,
      resolution: item.mediaType === 'video' ? item.videoQuality : item.resolution,
      videoDuration: item.videoOutputDuration ?? item.videoDuration,
      costUsd: item.generationCost?.usd,
      references: [
        ...(item.referenceImages || []).map(reference => reference.personName || reference.id),
        ...(item.referenceVideos || []).map(reference => reference.id),
        ...(item.referenceAudios || []).map(reference => reference.name || reference.id),
      ],
    });
  }
  return JSON.stringify({ version: MANIFEST_VERSION, exportedAt: new Date().toISOString(), items }, null, 2);
};
