import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createUserScopedClient, requireUser } from './_lib/auth.js';
import { startPaidRequest, type PaidRequest } from './_lib/openaiGuard.js';
import { admitProvider, missingProviderMessage, providerKey } from './_lib/providerConfiguration.js';
import { prepareTaskRegistry, registerProviderTask } from './_lib/providerTasks.js';
import { isReferenceUrl, providerImageUrl } from './_lib/providerMedia.js';
import { recordBackgroundRemovalUsage } from './_lib/backgroundRemovalUsage.js';
import {
  BACKGROUND_REMOVAL_ENDPOINT,
  BACKGROUND_REMOVAL_MODEL,
} from '../src/lib/images/backgroundRemoval.js';

const FAL_QUEUE_BASE = 'https://queue.fal.run';

interface BackgroundRemovalRequest {
  imageUrl?: unknown;
}

export const config = {
  api: {
    bodyParser: { sizeLimit: '1mb' },
  },
  maxDuration: 60,
};

const readErrorMessage = (data: any): string => {
  const detail = data?.detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry: any) => entry?.msg || entry?.message)
      .filter((message: unknown): message is string => typeof message === 'string' && message.length > 0);
    if (messages.length) return messages.join(' • ');
  }
  if (typeof detail === 'string' && detail) return detail;
  if (typeof data?.error?.message === 'string') return data.error.message;
  if (typeof data?.error === 'string') return data.error;
  if (typeof data?.message === 'string') return data.message;
  return 'fal.ai rejected the background removal request.';
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const user = await requireUser(req, res);
  if (!user) return;

  const apiKey = providerKey('fal');
  if (!apiKey) {
    return res.status(503).json({
      code: 'PROVIDER_ADMISSION_REJECTED',
      providerRequestSent: false,
      error: missingProviderMessage('fal.ai', 'FAL_KEY'),
    });
  }

  let body: BackgroundRemovalRequest;
  try {
    body = typeof req.body === 'string' ? (JSON.parse(req.body) as BackgroundRemovalRequest) : (req.body as BackgroundRemovalRequest);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl.trim() : '';
  if (!imageUrl || imageUrl.length > 8192 || !isReferenceUrl(imageUrl)) {
    return res.status(400).json({ error: 'A valid source image URL is required.' });
  }

  let acceptedTaskId: string | undefined;
  let guard: PaidRequest = null;
  try {
    const registry = await prepareTaskRegistry(res);
    if (!registry) return;
    if (!await admitProvider(req, res, BACKGROUND_REMOVAL_MODEL, 'fal')) return;
    const db = createUserScopedClient(req);
    let providerUrl: string;
    try {
      providerUrl = await providerImageUrl(db, imageUrl);
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'The source image could not be prepared for background removal.' });
    }
    guard = await startPaidRequest(req, res, user, 'image', 'fal.ai');
    if (!guard) return;

    const response = await fetch(`${FAL_QUEUE_BASE}/${BACKGROUND_REMOVAL_ENDPOINT}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'X-Fal-No-Retry': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ image_url: providerUrl, output_format: 'png' }),
    });

    const text = await response.text().catch(() => '');
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      await guard.finish('failed', null, response.status);
      return res.status(502).json({ error: `fal.ai returned non-JSON response (${response.status}): ${text.slice(0, 160)}` });
    }

    if (!response.ok) {
      await guard.finish('failed', null, response.status);
      return res.status(response.status).json({ error: readErrorMessage(data) });
    }

    if (typeof data?.request_id !== 'string' || !data.request_id || data.request_id.length > 200) {
      await guard.finish('failed', null, response.status);
      return res.status(502).json({ error: 'fal.ai response missing request_id' });
    }

    acceptedTaskId = data.request_id;
    await guard.finish('completed', acceptedTaskId, response.status);
    await registerProviderTask(registry, 'fal', acceptedTaskId, user.id);
    await recordBackgroundRemovalUsage(registry, { userId: user.id, taskId: acceptedTaskId });

    return res.status(200).json({ requestId: acceptedTaskId, endpoint: BACKGROUND_REMOVAL_ENDPOINT });
  } catch (error: any) {
    if (!acceptedTaskId) await guard?.finish('failed').catch(() => {});
    console.error('fal background removal error:', error.message);
    return res.status(500).json({
      error: error.message || 'Background removal failed',
      ...(acceptedTaskId ? { taskId: acceptedTaskId } : {}),
    });
  }
}
