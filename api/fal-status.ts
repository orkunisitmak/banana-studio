import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, requireUser } from './_lib/auth.js';
import { requireProviderTask } from './_lib/providerTasks.js';

import { SEEDREAM_ENDPOINTS, isSeedreamEndpoint } from '../src/lib/images/seedream55.js';
import { isNanoBanana3Endpoint, NANO_BANANA_3_ALL_ENDPOINTS } from '../src/lib/images/nanoBanana3.js';
import { OMNI_ENDPOINTS } from '../src/lib/video/omniFlash.js';
import { HAPPY_WAN_ALL_ENDPOINTS } from '../src/lib/video/happyWan.js';
import { MUSE_VIDEO_2_ENDPOINTS, MUSE_VIDEO_2_QUEUE_APP } from '../src/lib/video/museVideo2.js';
import { readFalImageStatus } from './_lib/falImageStatus.js';

export const config = { maxDuration: 300 };

const ALLOWED_ENDPOINTS = new Set([
  'openai/gpt-image-2',
  'openai/gpt-image-2/edit',
  'fal-ai/nano-banana-pro',
  'fal-ai/nano-banana-pro/edit',
  'google/nano-banana-2.1',
  'google/nano-banana-2.1/edit',
  ...NANO_BANANA_3_ALL_ENDPOINTS,
  ...Object.values(SEEDREAM_ENDPOINTS),
  ...['2.5/sunburst','2.6/sunburst','2.6/flare'].flatMap(model => ['text-to-image','edit'].map(action => 'openai/gpt-image-' + model + '/' + action)),
  // Historical Nano Banana 2 jobs/billing remain available.
  'fal-ai/nano-banana-2',
  'fal-ai/nano-banana-2/edit',
  // Video routes are normally polled via /api/fal-h3-video.
  ...Object.values(OMNI_ENDPOINTS),
  ...HAPPY_WAN_ALL_ENDPOINTS,
  MUSE_VIDEO_2_QUEUE_APP, ...Object.values(MUSE_VIDEO_2_ENDPOINTS),
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control','no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const user = await requireUser(req, res);
  if (!user) return;

  const requestId = req.query.requestId as string;
  const endpoint = req.query.endpoint as string;
  if (!requestId) return res.status(400).json({ error: 'requestId is required' });
  if (!endpoint || !ALLOWED_ENDPOINTS.has(endpoint)) {
    return res.status(400).json({ error: 'invalid endpoint' });
  }
  if (!await requireProviderTask(req, res, 'fal', requestId)) return;

  // The task owner is verified above. Archive like the worker does: a member's own client
  // cannot queue the cost check, and its files would be missing from shared folders.
  const archive = isSeedreamEndpoint(endpoint) || isNanoBanana3Endpoint(endpoint);
  const db = archive ? createServiceRoleClient() : null;
  if (archive && !db) return res.status(503).json({ error: 'Image archiving is not configured. The saved task is retained; contact an administrator.' });
  try {
    const {http, body} = await readFalImageStatus(endpoint, requestId, process.env.FAL_KEY, user.id, db);
    return res.status(http).json(body);
  } catch (error: any) {
    console.error('fal status error:', error.message);
    return res.status(500).json({ error: error.message || 'Failed to check fal task status' });
  }
}
