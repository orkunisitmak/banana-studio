import { supabase } from './authService';
import { uploadBase64ToPublicUrl, uploadBlobToPublicUrl } from './storageService';
import { fetchImageAsDataUrl, pollImageTask } from './falImageService';
import { BACKGROUND_REMOVAL_ENDPOINT } from '../lib/images/backgroundRemoval';

export interface BackgroundRemovalSource {
  data: string;
  mimeType?: string;
}

const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch { /* unauthenticated; the proxy will reject */ }
  return headers;
};

export const resolveBackgroundRemovalSource = async (source: BackgroundRemovalSource): Promise<string> => {
  const data = typeof source?.data === 'string' ? source.data.trim() : '';
  if (!data) throw new Error('This image has no pixel data to remove its background from.');
  if (data.startsWith('data:image/')) {
    const url = await uploadBase64ToPublicUrl(data, source.mimeType || 'image/png', 'cutout');
    if (!url) throw new Error('The image could not be uploaded for background removal.');
    return url;
  }
  if (data.startsWith('blob:')) {
    const response = await fetch(data);
    if (!response.ok) throw new Error('The image could not be read for background removal.');
    const blob = await response.blob();
    const url = await uploadBlobToPublicUrl(blob, blob.type || source.mimeType || 'image/png', 'cutout', 'png');
    if (!url) throw new Error('The image could not be uploaded for background removal.');
    return url;
  }
  if (/^https?:\/\//i.test(data)) return data;
  throw new Error('This image cannot be used for background removal.');
};

const submitBackgroundRemoval = async (imageUrl: string): Promise<{ requestId: string; endpoint: string }> => {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/fal-remove-background', {
    method: 'POST',
    headers,
    body: JSON.stringify({ imageUrl }),
  });

  const text = await res.text().catch(() => '');
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response (${res.status}): ${text.slice(0, 120)}`);
  }

  if (!res.ok) throw new Error(data?.error || 'Failed to start background removal');
  if (typeof data?.requestId !== 'string' || !data.requestId) throw new Error('No request ID returned');
  return { requestId: data.requestId, endpoint: data.endpoint || BACKGROUND_REMOVAL_ENDPOINT };
};

const inFlight = new Map<string, Promise<string>>();

export const removeBackground = (
  source: BackgroundRemovalSource,
  onProgress?: (progress: number) => void,
): Promise<string> => {
  const key = source?.data;
  if (typeof key !== 'string' || !key) return Promise.reject(new Error('This image has no pixel data to remove its background from.'));
  const active = inFlight.get(key);
  if (active) return active;

  const task = (async () => {
    const imageUrl = await resolveBackgroundRemovalSource(source);
    const { requestId, endpoint } = await submitBackgroundRemoval(imageUrl);
    const urls = await pollImageTask(requestId, endpoint, onProgress);
    if (!urls.length) throw new Error('Background removal returned no image.');
    const dataUrl = await fetchImageAsDataUrl(urls[0]);
    if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('Background removal did not return a PNG image.');
    return dataUrl;
  })();

  inFlight.set(key, task);
  void task.finally(() => { if (inFlight.get(key) === task) inFlight.delete(key); }).catch(() => {});
  return task;
};
