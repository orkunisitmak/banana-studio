import {
  IMAGINEART_BASE_URL,
  describeImagineArtFailure,
  extractImagineArtOutputs,
  type ImagineArtStatusReport,
} from '../../src/lib/images/imagineArt.js';

const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export class ImagineArtError extends Error {
  constructor(message: string, readonly status?: number, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = 'ImagineArtError';
  }
}

const parseRetryAfter = (response: Response): number | undefined => {
  const value = response.headers.get('retry-after');
  if (!value || !/^\d+$/.test(value.trim())) return undefined;
  const seconds = Number(value.trim());
  return seconds > 0 ? Math.min(seconds, 3600) : undefined;
};

const readJson = async (response: Response): Promise<unknown> => {
  const text = await response.text().catch(() => '');
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { __invalidJson: true, text }; }
};

export interface ImagineArtSubmission {
  id: string;
  status: number;
}

export const submitImagineArtImage = async (
  apiKey: string,
  request: { model: string; input: Record<string, unknown> },
  signal: AbortSignal = AbortSignal.timeout(45_000),
): Promise<ImagineArtSubmission> => {
  const response = await fetch(`${IMAGINEART_BASE_URL}/image/generate`, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    const invalid = payload && typeof payload === 'object' && '__invalidJson' in payload;
    const message = invalid
      ? `ImagineArt returned non-JSON response (${response.status}).`
      : describeImagineArtFailure(payload, `ImagineArt rejected the image request (${response.status}).`);
    throw new ImagineArtError(message, response.status, parseRetryAfter(response));
  }
  const record = payload && typeof payload === 'object' ? payload as Record<string, any> : null;
  const id = record?.data?.id;
  if (record?.status !== 'success' || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(id)) {
    throw new ImagineArtError('ImagineArt did not return a task ID. Check provider usage before retrying.', response.status);
  }
  return { id, status: response.status };
};

export const readImagineArtImageStatus = async (
  apiKey: string,
  taskId: string,
  signal: AbortSignal = AbortSignal.timeout(30_000),
): Promise<ImagineArtStatusReport> => {
  let response: Response;
  try {
    response = await fetch(`${IMAGINEART_BASE_URL}/generations/${encodeURIComponent(taskId)}/status`, {
      redirect: 'error',
      signal,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch {
    return { http: 502, body: { retryable: true, error: 'ImagineArt status check failed. The accepted task ID was retained.' } };
  }
  const retryAfterSeconds = parseRetryAfter(response);
  const payload = await readJson(response);
  if (response.status === 429) {
    return { http: 429, retryAfterSeconds, body: { retryable: true, error: 'ImagineArt status checks are rate limited.' } };
  }
  if (!response.ok) {
    const invalid = payload && typeof payload === 'object' && '__invalidJson' in payload;
    const message = invalid
      ? `ImagineArt returned non-JSON response (${response.status}).`
      : describeImagineArtFailure(payload, `ImagineArt status check failed (${response.status}).`);
    return {
      http: response.status,
      retryAfterSeconds,
      body: { retryable: response.status >= 500 || response.status === 402, requestId: taskId, error: message },
    };
  }
  const record = payload && typeof payload === 'object' ? payload as Record<string, any> : null;
  const data = record?.data && typeof record.data === 'object' ? record.data as Record<string, any> : null;
  if (record?.status !== 'success' || !data) {
    const invalid = payload && typeof payload === 'object' && '__invalidJson' in payload;
    return {
      http: 502,
      body: {
        retryable: !invalid,
        requestId: taskId,
        error: invalid ? 'ImagineArt returned an invalid status response.' : describeImagineArtFailure(payload, 'ImagineArt returned an invalid task status response.'),
      },
    };
  }
  if (typeof data.id === 'string' && data.id !== taskId) {
    return { http: 502, body: { retryable: true, requestId: taskId, error: 'ImagineArt returned a status for a different task.' } };
  }
  const status = String(data.status || '').toLowerCase();
  const credits = typeof data.credits === 'number' && Number.isFinite(data.credits) && data.credits >= 0 ? data.credits : null;
  if (status === 'completed') {
    const output = extractImagineArtOutputs(data);
    if (!output.length) {
      return {
        http: 200,
        body: { status: 'FAILED', requestId: taskId, credits, error: 'ImagineArt reported completion without an image. Check provider usage before generating again.' },
      };
    }
    return { http: 200, body: { status: 'SUCCEEDED', progress: 1, output, credits, requestId: taskId } };
  }
  if (status === 'failed') {
    return {
      http: 200,
      body: {
        status: 'FAILED',
        progress: 0,
        requestId: taskId,
        credits,
        error: `${describeImagineArtFailure(payload, 'ImagineArt could not generate the image.')} The accepted task ID was retained; no new generation was submitted.`,
      },
    };
  }
  if (status === 'pending') return { http: 200, body: { status: 'RUNNING', progress: 0.1, requestId: taskId } };
  if (status === 'processing') return { http: 200, body: { status: 'RUNNING', progress: 0.5, requestId: taskId } };
  return { http: 502, body: { retryable: true, requestId: taskId, error: 'ImagineArt returned an unrecognized task status.' } };
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const uploadImagineArtDataUrl = async (
  apiKey: string,
  dataUrl: string,
  options: { signal?: AbortSignal; pollIntervalMs?: number; maxPolls?: number } = {},
): Promise<string> => {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/is.exec(dataUrl);
  if (!match) throw new ImagineArtError('ImagineArt references must be PNG, JPEG or WebP images.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) throw new ImagineArtError('ImagineArt references must be at most 20 MB.');
  const signal = options.signal ?? AbortSignal.timeout(120_000);
  const authorization = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
  const begin = await fetch(`${IMAGINEART_BASE_URL}/assets/files/uploads`, {
    method: 'POST', redirect: 'error', signal, headers: authorization,
    body: JSON.stringify({ content_type: match[1], content_length: bytes.length }),
  });
  const beginPayload = await readJson(begin);
  const upload = beginPayload && typeof beginPayload === 'object' ? beginPayload as Record<string, any> : null;
  const id = upload?.data?.id;
  const uploadUrl = upload?.data?.upload_url;
  if (!begin.ok || upload?.status !== 'success' || typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,200}$/.test(id) || typeof uploadUrl !== 'string') {
    throw new ImagineArtError(describeImagineArtFailure(beginPayload, 'ImagineArt could not prepare a reference upload.'), begin.status);
  }
  let target: URL;
  try { target = new URL(uploadUrl); } catch { throw new ImagineArtError('ImagineArt returned an invalid upload URL.'); }
  if (target.protocol !== 'https:' || target.username || target.password) throw new ImagineArtError('ImagineArt returned an invalid upload URL.');
  const put = await fetch(target, {
    method: 'PUT', redirect: 'error', signal,
    headers: { 'Content-Type': match[1] },
    body: bytes,
  });
  if (!put.ok) throw new ImagineArtError(`ImagineArt reference upload failed (${put.status}).`, put.status);
  const maxPolls = options.maxPolls ?? 30;
  const interval = options.pollIntervalMs ?? 2000;
  for (let attempt = 0; attempt < maxPolls; attempt++) {
    const response = await fetch(`${IMAGINEART_BASE_URL}/assets/files/${encodeURIComponent(id)}/status`, {
      redirect: 'error', signal, cache: 'no-store', headers: { Authorization: `Bearer ${apiKey}` },
    });
    const payload = await readJson(response);
    const data = payload && typeof payload === 'object' ? (payload as Record<string, any>).data : null;
    const state = String(data?.status || '').toLowerCase();
    if (response.ok && state === 'finished') return `https://asset.imagine.art/processed/${id}`;
    if (response.ok && state === 'error') throw new ImagineArtError('ImagineArt could not process the reference upload.', response.status);
    if (!response.ok && response.status !== 500) {
      throw new ImagineArtError(describeImagineArtFailure(payload, `ImagineArt reference upload status failed (${response.status}).`), response.status);
    }
    if (attempt < maxPolls - 1) await sleep(interval);
  }
  throw new ImagineArtError('ImagineArt reference upload did not finish in time.');
};

export const downloadImagineArtImage = async (source: string, signal: AbortSignal = AbortSignal.timeout(60_000)): Promise<Buffer> => {
  let url: URL;
  try { url = new URL(source); } catch { throw new ImagineArtError('ImagineArt returned an invalid image location.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new ImagineArtError('ImagineArt returned an unsupported image location.');
  }
  const response = await fetch(url, { redirect: 'error', signal });
  if (response.status === 410) throw new ImagineArtError('The completed ImagineArt image is no longer available.');
  if (!response.ok) throw new ImagineArtError(`Could not retrieve the ImagineArt image (${response.status}).`);
  if (!response.body) throw new ImagineArtError('The completed ImagineArt image was empty.');
  if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    await response.body.cancel().catch(() => {});
    throw new ImagineArtError('ImagineArt output exceeds the storage limit.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_IMAGE_BYTES) throw new ImagineArtError('ImagineArt output exceeds the storage limit.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks, total);
};
