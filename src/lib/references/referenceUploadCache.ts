import { createTaskDeadline, waitForTask } from '../shared/asyncTask';
import { MediaAccessError } from './mediaAccess';

type UploadReference = (data: string, mime: string, prefix: string, expectedUserId: string) => Promise<string | null>;

const REFERENCE_WINDOW_MS = 5 * 60_000;
type ReferenceDeadline = { signal: AbortSignal; check: () => void };
type PendingReference = { task: ReferenceDeadline; result: Promise<string> };

/** Share preparation within a batch without retaining image bytes in the completed cache. */
export const createReferenceUploader = (
  upload: UploadReference,
  refreshUrl: (url: string) => Promise<string> = async url => url,
) => {
  const active = new Map<string, Map<string, PendingReference>>();
  const uploads = new Map<string, { expires: number; url: string }>();
  const encoder = new TextEncoder();

  const prepare = async (
    data: string, mime: string, prefix: string, expectedUserId: string, scope: string, task: ReferenceDeadline,
  ) => {
    const { signal } = task;
    // After sleep, a dependency can settle before the browser runs overdue timers.
    const checkDeadline = () => { task.check(); signal.throwIfAborted(); };
    // The desktop workspace serves stored media from its own http://127.0.0.1 origin.
    const origin = globalThis.location?.origin;
    if (data.startsWith('https://') || (origin?.startsWith('http') && data.startsWith(`${origin}/storage/v1/`))) {
      const url = await waitForTask(refreshUrl(data), signal);
      checkDeadline();
      return url;
    }

    const digest = await waitForTask(crypto.subtle.digest('SHA-256', encoder.encode(data)), signal);
    checkDeadline();
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const key = scope + hash;
    const now = Date.now();
    for (const [id, entry] of uploads) if (entry.expires <= now) uploads.delete(id);
    const cached = uploads.get(key);
    if (cached) {
      try {
        const refreshed = await waitForTask(refreshUrl(cached.url), signal);
        checkDeadline();
        cached.url = refreshed;
        return refreshed;
      } catch (error) {
        // A failed permission check must not become an upload. Only restore
        // a missing object when the caller supplied its original bytes.
        if (!(error instanceof MediaAccessError) || !error.missing) throw error;
        checkDeadline();
        uploads.delete(key);
      }
    }

    const url = await waitForTask(upload(data, mime, prefix, expectedUserId), signal);
    checkDeadline();
    if (!url) throw new Error('Could not upload a reference image. No provider request was sent.');
    if (uploads.size >= 48) uploads.delete(uploads.keys().next().value!);
    uploads.set(key, { url, expires: Date.now() + REFERENCE_WINDOW_MS });
    return url;
  };

  return (data: string, mime: string, prefix: string, userScope: string): Promise<string> => {
    const scope = JSON.stringify([userScope, mime, prefix]);
    const requests = active.get(scope) ?? new Map<string, PendingReference>();
    const existing = requests.get(data);
    if (existing) {
      existing.task.check();
      if (!existing.task.signal.aborted) return existing.result;
    }

    // Keep pending work separate from capacity eviction and bound its lifetime.
    const task = createTaskDeadline(REFERENCE_WINDOW_MS, undefined, 'Reference image preparation timed out.');
    const result = prepare(data, mime, prefix, userScope, scope, task).finally(() => {
      task.dispose();
      if (requests.get(data)?.task !== task) return;
      requests.delete(data);
      if (!requests.size) active.delete(scope);
    });
    if (!requests.size) active.set(scope, requests);
    requests.set(data, { task, result });
    return result;
  };
};
