import type { GeneratedMedia } from '../../types';
import { createTaskDeadline, waitForTask } from '../shared/asyncTask';
import { readMediaDownloadBlob, originalDownloadExtension } from './mediaDownload';

export interface BatchDownloadFile { name: string; blob: Blob }

const RESPONSE_TIMEOUT_MS = 30_000;
const DOWNLOAD_CONCURRENCY = 4;

/** Keep the first matching row or archive entry, as a lookup in input order would. */
export const indexBatchItems = <T>(items: T[], key: (item: T) => string | undefined): Map<string, T> => {
  const byId = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    if (id !== undefined && !byId.has(id)) byId.set(id, item);
  }
  return byId;
};

/** Each worker takes the next selection as soon as its entire previous item settles. */
export const mapBatchItems = async <T>(
  ids: string[], concurrency: number, load: (id: string) => Promise<T>,
): Promise<T[]> => {
  const results: T[] = new Array(ids.length);
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const position = next++;
      results[position] = await load(ids[position]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(ids.length, Math.max(1, concurrency)) }, worker));
  return results;
};

/** Fetch every selected item on its own, so one failed download no longer
 * cancels the whole ZIP. Items missing from the loaded list count as failed.
 * Image URLs are signed for a limited time, so renew them first, as single
 * downloads do; keep the loaded URL if renewal fails or takes too long, so a
 * renewal that never answers cannot hold up the whole ZIP. */
export const collectBatchDownload = async (
  ids: string[], media: Pick<GeneratedMedia, 'id' | 'url' | 'mediaType' | 'seedreamResult' | 'nanoBanana3Result' | 'openaiImageOptions' | 'seedreamOptions' | 'nanoBanana3Options' | 'falSeedanceOptions'>[], fetcher: typeof fetch = fetch,
  refreshUrl: (url: string) => Promise<string> = async url => url, renewTimeoutMs = 10_000,
  responseTimeoutMs = RESPONSE_TIMEOUT_MS,
): Promise<{ files: BatchDownloadFile[]; failed: number }> => {
  const byId = indexBatchItems(media, item => item.id);
  const renew = async (source: string) => {
    const renewal = createTaskDeadline(renewTimeoutMs);
    try { return await waitForTask(refreshUrl(source), renewal.signal); }
    catch { return source; }
    finally { renewal.dispose(); }
  };
  const requestMedia = async (url: string) => {
    // Bound the wait for headers without imposing a deadline on large bodies.
    const request = createTaskDeadline(responseTimeoutMs);
    try {
      const response = await waitForTask(fetcher(url, { signal: request.signal }), request.signal);
      // The blob reader rejects HTTP errors without consuming their bodies.
      if (!response.ok) void response.body?.cancel().catch(() => {});
      return response;
    } finally {
      request.dispose();
    }
  };
  const collectItem = async (id: string): Promise<BatchDownloadFile[]> => {
    const item = byId.get(id);
    if (!item) throw new Error('This item is not available.');
    const load = async (source: string) => {
      if (!source?.trim()) throw new Error('This file is not available.');
      const video = item.mediaType === 'video';
      let response = await requestMedia(video ? source : await renew(source));
      // A video link can expire while queued behind other large downloads.
      if (video && (response.status === 400 || response.status === 401 || response.status === 403)) {
        const fresh = await renew(source);
        if (fresh !== source) response = await requestMedia(fresh);
      }
      const blob = await readMediaDownloadBlob(response);
      if (!blob.size) throw new Error('The download was empty.');
      return blob;
    };
    const nb3Result = item.nanoBanana3Result;
    if (nb3Result && (nb3Result.mode === 'svg-layering' || nb3Result.svg) && !nb3Result.svg?.url) {
      throw new Error('The vector file is missing.');
    }
    if (nb3Result && (nb3Result.images.length > 0 || nb3Result.svg?.url)) {
      const files: BatchDownloadFile[] = [], names: string[] = [];
      for (const [index, image] of nb3Result.images.entries()) {
        const blob = await load(image.url);
        const name = `${index}.${originalDownloadExtension(item, blob.type)}`;
        files.push({ name: `banana-${id}/${name}`, blob });
        names.push(name);
      }
      let svgName: string | undefined;
      if (nb3Result.svg?.url) {
        const svgBlob = await load(nb3Result.svg.url);
        svgName = 'vector.svg';
        files.push({ name: `banana-${id}/${svgName}`, blob: svgBlob });
      }
      const manifest = {
        mode: nb3Result.mode,
        isLayers: nb3Result.isLayers,
        task: nb3Result.task,
        description: nb3Result.description,
        images: nb3Result.images.map((image, i) => ({ ...image, url: names[i] })),
        ...(svgName && nb3Result.svg ? { svg: { ...nb3Result.svg, url: svgName } } : {}),
      };
      files.push({ name: `banana-${id}/manifest.json`, blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) });
      return files;
    }
    const result = item.seedreamResult;
    if (result?.layers && result.layers.length !== result.images.length) throw new Error('The layer list is incomplete.');
    if (!result?.images.length) {
      const blob = await load(item.url);
      return [{ name: `banana-${id}.${originalDownloadExtension(item, blob.type)}`, blob }];
    }
    const files: BatchDownloadFile[] = [], names: string[] = [];
    for (const [index, image] of result.images.entries()) {
      const blob = await load(image.url);
      const name = `${index}.${originalDownloadExtension(item, blob.type)}`;
      files.push({ name: `banana-${id}/${name}`, blob });
      names.push(name);
    }
    const manifest = { images: result.images.map((image, i) => ({ ...image, url: names[i] })),
      layers: result.layers?.map((layer, i) => ({ ...layer, image: { ...layer.image, url: names[i] } })) };
    files.push({ name: `banana-${id}/manifest.json`, blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) });
    return files;
  };

  let failed = 0;
  const groups = await mapBatchItems(ids, DOWNLOAD_CONCURRENCY, async id => {
    try {
      return await collectItem(id);
    } catch {
      // A failed layer or vector invalidates this item's whole group, not the ZIP.
      failed++;
      return [];
    }
  });
  return { files: groups.flat(), failed };
};

export const describeBatchDownloadFailure = (failed: number, total: number): string => failed >= total
  ? `${total === 1 ? 'The selected item could not' : `None of the ${total} selected items could`} be downloaded. Try again.`
  : `${failed} of ${total} items could not be downloaded. The ZIP contains the other ${total - failed}. Your selection is kept so you can try again.`;
