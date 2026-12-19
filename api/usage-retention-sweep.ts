import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createServiceRoleClient } from './_lib/auth.js';

export const config = { maxDuration: 60 };

const DEFAULT_PROMPT_DAYS = 30;
const DEFAULT_RAW_DAYS = 400;
const DEFAULT_TASK_DAYS = 365;
const BATCH_SIZE = 5000;

const retentionDays = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 3650 ? parsed : fallback;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  const expected = process.env.CRON_SECRET ? Buffer.from(`Bearer ${process.env.CRON_SECRET}`) : null;
  const actual = Buffer.from(typeof req.headers?.authorization === 'string' ? req.headers.authorization : '');
  if (!expected || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    return res.status(503).json({ error: 'Production retention job only' });
  }
  const db = createServiceRoleClient();
  if (!db) return res.status(503).json({ error: 'Usage retention storage unavailable' });
  const promptDays = retentionDays(process.env.USAGE_PROMPT_RETENTION_DAYS, DEFAULT_PROMPT_DAYS);
  const rawDays = Math.max(promptDays, retentionDays(process.env.USAGE_RAW_RETENTION_DAYS, DEFAULT_RAW_DAYS));
  const taskDays = retentionDays(process.env.PROVIDER_TASK_RETENTION_DAYS, DEFAULT_TASK_DAYS);
  const { data, error } = await db.rpc('purge_usage_retention', {
    p_prompt_days: promptDays,
    p_raw_days: rawDays,
    p_task_days: taskDays,
    p_batch: BATCH_SIZE,
  });
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) {
    return res.status(503).json({ error: 'Usage retention sweep unavailable' });
  }
  return res.status(200).json(data);
}
