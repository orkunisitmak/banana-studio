import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, createUserScopedClient, requireAdmin } from './_lib/auth.js';
import { H3_MAX_ENDPOINTS } from '../src/lib/video/h3Max.js';
import { reconcileH3Usage } from './_lib/h3Usage.js';
import { isFalBillingEndpointId } from './_lib/falBillingCosts.js';
import { SEEDREAM_ENDPOINTS } from '../src/lib/images/seedream55.js';
import { NANO_BANANA_3_ALL_ENDPOINTS } from '../src/lib/images/nanoBanana3.js';
import { OMNI_ENDPOINTS } from '../src/lib/video/omniFlash.js';
import { HAPPY_WAN_ALL_ENDPOINTS } from '../src/lib/video/happyWan.js';
import { MUSE_VIDEO_2_ENDPOINTS } from '../src/lib/video/museVideo2.js';
import { FAL_SEEDANCE_ENDPOINTS } from '../src/lib/video/falSeedance25.js';

const EVOLINK_BASE = 'https://api.evolink.ai';
const FAL_PLATFORM_BASE = 'https://api.fal.ai';
const OPENAI_BASE = 'https://api.openai.com';
const EVOLINK_CREDITS_PER_USD = 68;
const FAL_IMAGE_ENDPOINTS = new Set([
  ...NANO_BANANA_3_ALL_ENDPOINTS,
  ...Object.values(SEEDREAM_ENDPOINTS),
  'fal-ai/nano-banana-pro',
  'fal-ai/nano-banana-pro/edit',
  'google/nano-banana-2.1',
  'google/nano-banana-2.1/edit',
  // Historical Nano Banana 2 jobs/billing remain available.
  'fal-ai/nano-banana-2',
  'fal-ai/nano-banana-2/edit',
  'openai/gpt-image-2',
  'openai/gpt-image-2/edit',
  // Include retired endpoints for historical billing as well as current routes.
  'openai/gpt-image-2.5/sunburst/text-to-image',
  'openai/gpt-image-2.5/sunburst/edit',
  'openai/gpt-image-2.6/sunburst/text-to-image',
  'openai/gpt-image-2.6/sunburst/edit',
  'openai/gpt-image-2.6/flare/text-to-image',
  'openai/gpt-image-2.6/flare/edit',
]);
const FAL_VIDEO_ENDPOINTS = new Set([
  ...Object.values(H3_MAX_ENDPOINTS),
  ...Object.values(OMNI_ENDPOINTS),
  ...HAPPY_WAN_ALL_ENDPOINTS,
  ...Object.values(MUSE_VIDEO_2_ENDPOINTS),
  // Historical billing reconciliation for retired Seedance 2.0 routes.
  'bytedance/seedance-2.0/text-to-video',
  'bytedance/seedance-2.0/image-to-video',
  'bytedance/seedance-2.0/reference-to-video',
  ...Object.values(FAL_SEEDANCE_ENDPOINTS),
  'fal-ai/workflow-utilities/scale-video',
  // Historical billing reconciliation only. Active H3 submissions are
  // Max-only in fal-h3-video.ts.
  'minimax/h3/text-to-video',
  'minimax/h3/image-to-video',
  'minimax/h3/reference-to-video',
  // Before Seedance 2.5 US, public fal jobs used these routes.
  'bytedance/seedance-2.5/text-to-video',
  'bytedance/seedance-2.5/image-to-video',
  'bytedance/seedance-2.5/reference-to-video',
]);
// fal bills all routed text models through its single chat endpoint.
const FAL_TEXT_ENDPOINT = 'openrouter/router/openai/v1/chat/completions';
const FAL_BILLING_ENDPOINTS = new Set([...FAL_IMAGE_ENDPOINTS, ...FAL_VIDEO_ENDPOINTS, FAL_TEXT_ENDPOINT]);
// fal's usage API accepts at most 50 endpoint IDs per request.
const FAL_USAGE_ENDPOINT_BATCH_SIZE = 50;
export const config = { maxDuration: 60 };

const numberOrNull = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const usagePeriod = (provider: string) => {
  const usageStart = process.env.PROVIDER_USAGE_START_DATE || '2025-01-01T00:00:00Z';
  const usageEnd = new Date().toISOString();
  if (!Number.isFinite(Date.parse(usageStart)) || Date.parse(usageStart) >= Date.parse(usageEnd)) {
    throw new UsageError('unavailable', `PROVIDER_USAGE_START_DATE must be a valid date before the current time. ${provider} totals are unavailable.`);
  }
  return { usageStart, usageEnd };
};

const loadEvoLinkUsage = async () => {
  const apiKey = process.env.EVOLINK_API_KEY;
  if (!apiKey) throw new Error('EVOLINK_API_KEY is not configured');

  const response = await fetch(`${EVOLINK_BASE}/v1/credits`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error('EvoLink usage could not be loaded. Retry shortly.'); });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new Error(`EvoLink credits request failed (${response.status})`);
  }

  const account = data?.data?.user || {};
  const token = data?.data?.token || {};
  const usedCredits = numberOrNull(account.used_credits);
  const remainingCredits = numberOrNull(account.remaining_credits);

  return {
    usedCredits,
    remainingCredits,
    usedUsdApprox: usedCredits == null ? null : usedCredits / EVOLINK_CREDITS_PER_USD,
    remainingUsdApprox: remainingCredits == null ? null : remainingCredits / EVOLINK_CREDITS_PER_USD,
    creditsPerUsd: EVOLINK_CREDITS_PER_USD,
    tokenUsedCredits: numberOrNull(token.used_credits),
  };
};

const loadFalUsage = async () => {
  // The BILLING preset (or the equivalent read permissions) is sufficient.
  // An existing legacy ADMIN key also works; never retry a rejected key.
  const normalizeKey = (key?: string) => key?.trim().replace(/^Key\s+/i, '').trim() || '';
  const explicitAdminKey = normalizeKey(process.env.FAL_ADMIN_KEY);
  const adminKey = explicitAdminKey || normalizeKey(process.env.FAL_KEY);
  if (!adminKey) throw new UsageError('needs_admin_key', 'fal.ai billing is unavailable. Add a BILLING preset key from fal.ai/dashboard/keys as the server-only FAL_ADMIN_KEY environment variable, then redeploy.');
  const { usageStart, usageEnd } = usagePeriod('fal.ai');
  const endpointList = [...FAL_BILLING_ENDPOINTS];
  const batches: string[][] = [];
  for (let offset = 0; offset < endpointList.length; offset += FAL_USAGE_ENDPOINT_BATCH_SIZE) {
    batches.push(endpointList.slice(offset, offset + FAL_USAGE_ENDPOINT_BATCH_SIZE));
  }

  const grouped = new Map<string, FalUsageRow>();
  const deadline = Date.now() + 45_000;
  // Keep a fixed end across batches and pages. Never present a truncated result as a total.
  // https://fal.ai/docs/platform-apis/v1/models/usage
  for (const batch of batches) {
    const batchSet = new Set(batch);
    const params = new URLSearchParams({
      start: usageStart,
      end: usageEnd,
      expand: 'summary',
      timeframe: 'month',
      bound_to_timeframe: 'false',
      endpoint_id: batch.join(','),
      limit: '100',
    });
    const cursors = new Set<string>();
    for (let page = 0; ; page++) {
      const remainingMs = deadline - Date.now();
      if (page >= 100 || remainingMs <= 0) throw new UsageError('unavailable', 'fal.ai usage could not be loaded completely. Totals are unavailable; retry shortly.');
      const response = await fetch(`${FAL_PLATFORM_BASE}/v1/models/usage?${params}`, {
        headers: { Authorization: `Key ${adminKey}` },
        signal: AbortSignal.timeout(Math.min(15_000, remainingMs)),
      }).catch(() => { throw new UsageError('unavailable', 'fal.ai usage could not be loaded. Totals are unavailable; retry shortly.'); });
      if (response.status === 403) {
        throw new UsageError(explicitAdminKey ? 'forbidden' : 'needs_admin_key', explicitAdminKey
          ? 'fal.ai denied billing access (403). FAL_ADMIN_KEY needs billing:usage:read, auth:keys:read and account:users:read in the intended workspace. Use the BILLING preset or these custom permissions.'
          : 'fal.ai denied billing access (403). Retain FAL_KEY for inference and add a separate BILLING preset key as the server-only FAL_ADMIN_KEY, then redeploy.');
      }
      if (response.status === 401) throw new UsageError('invalid_key', 'fal.ai rejected the billing key (401). Check that the configured server key is valid and has not been revoked.');
      if (!response.ok) throw new UsageError('unavailable', `fal.ai usage request failed (${response.status}). Totals are unavailable; retry shortly.`);
      const data = await response.json().catch(() => null);
      const payload = Array.isArray(data?.summary) ? data : data?.data;
      if (!Array.isArray(payload?.summary) || typeof payload.has_more !== 'boolean'
        || !(payload.next_cursor === null || (typeof payload.next_cursor === 'string' && payload.next_cursor.trim().length > 0))
        || payload.has_more !== (payload.next_cursor !== null)) {
        throw new UsageError('unavailable', 'fal.ai returned incomplete usage data. Totals are unavailable; retry shortly.');
      }
      for (const row of payload.summary) {
        const endpoint = row?.endpoint_id;
        if (!isFalBillingEndpointId(endpoint)) throw new UsageError('unavailable', 'fal.ai returned invalid usage records. Totals are unavailable.');
        if (!batchSet.has(endpoint)) continue;
        // cost_total is after discounts. `cost` is its legacy alias; never use
        // pre-discount cost_subtotal or coerce null/empty/missing costs to zero.
        const cost = numberOrNull(Object.hasOwn(row, 'cost_total') ? row.cost_total : row.cost);
        if (cost == null || cost < 0 || row.currency !== 'USD') throw new UsageError('unavailable', 'fal.ai returned usage without complete USD costs. Totals are unavailable.');
        const amount = numberOrNull(row.quantity);
        const quantity = amount != null && amount >= 0 ? amount : null;
        const unit = typeof row.unit === 'string' ? row.unit.trim() || null : null;
        const key = JSON.stringify([endpoint, unit]);
        const current = grouped.get(key);
        if (current) {
          current.costUsd += cost;
          current.quantity = current.quantity == null || quantity == null ? null : current.quantity + quantity;
        } else grouped.set(key, { endpoint, costUsd: cost, quantity, unit });
      }
      if (!payload.has_more) break;
      if (cursors.has(payload.next_cursor)) throw new UsageError('unavailable', 'fal.ai usage pagination repeated a page. Totals are unavailable; retry shortly.');
      cursors.add(payload.next_cursor);
      params.set('cursor', payload.next_cursor);
    }
  }
  const byEndpoint = [...grouped.values()];
  let imageActualCostUsd = 0, videoActualCostUsd = 0, textActualCostUsd = 0;
  let quantityUnit = byEndpoint[0]?.unit ?? null;
  let quantity: number | null = 0;
  for (const row of byEndpoint) {
    if (FAL_IMAGE_ENDPOINTS.has(row.endpoint)) imageActualCostUsd += row.costUsd;
    else if (FAL_VIDEO_ENDPOINTS.has(row.endpoint)) videoActualCostUsd += row.costUsd;
    else textActualCostUsd += row.costUsd;
    if (row.unit !== quantityUnit) quantityUnit = null;
    quantity = quantity == null || row.quantity == null ? null : quantity + row.quantity;
  }
  const actualCostUsd = imageActualCostUsd + videoActualCostUsd + textActualCostUsd;
  if (!Number.isFinite(actualCostUsd)) throw new UsageError('unavailable', 'fal.ai returned invalid usage totals. Totals are unavailable.');

  return {
    actualCostUsd,
    imageActualCostUsd, videoActualCostUsd, textActualCostUsd,
    // Seconds, images, megapixels, etc. are billing units, not request counts.
    quantity: quantityUnit ? quantity : null,
    quantityUnit,
    start: usageStart,
    end: usageEnd,
    scope: 'workspace_endpoints' as const,
    byEndpoint,
  };
};

const loadOpenAIUsage = async () => {
  // The Costs API needs an organization Admin key; the inference OPENAI_API_KEY
  // cannot read billing. https://developers.openai.com/cookbook/examples/completions_usage_api
  const adminKey = process.env.OPENAI_ADMIN_KEY?.trim() || '';
  if (!adminKey) throw new UsageError('needs_admin_key', 'OpenAI billing is unavailable. Add an Admin key from platform.openai.com → Settings → Organization → Admin keys as the server-only OPENAI_ADMIN_KEY environment variable, then redeploy.');
  const { usageStart, usageEnd } = usagePeriod('OpenAI');
  const projectId = process.env.OPENAI_PROJECT_ID?.trim() || '';
  const params = new URLSearchParams({
    start_time: String(Math.floor(Date.parse(usageStart) / 1000)),
    end_time: String(Math.floor(Date.parse(usageEnd) / 1000)),
    bucket_width: '1d',
    group_by: 'line_item',
    limit: '180',
  });
  // Without a project filter the report covers every project in the organization.
  if (projectId) params.append('project_ids', projectId);

  const totals = new Map<string, number>();
  const cursors = new Set<string>();
  const deadline = Date.now() + 45_000;
  // Keep a fixed end across pages. Never present a truncated result as a total.
  for (let page = 0; ; page++) {
    const remainingMs = deadline - Date.now();
    if (page >= 100 || remainingMs <= 0) throw new UsageError('unavailable', 'OpenAI costs could not be loaded completely. Totals are unavailable; retry shortly.');
    const response = await fetch(`${OPENAI_BASE}/v1/organization/costs?${params}`, {
      headers: { Authorization: `Bearer ${adminKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(Math.min(15_000, remainingMs)),
    }).catch(() => { throw new UsageError('unavailable', 'OpenAI costs could not be loaded. Totals are unavailable; retry shortly.'); });
    if (response.status === 401) throw new UsageError('invalid_key', 'OpenAI rejected the billing key (401). Check that OPENAI_ADMIN_KEY is a valid, unrevoked Admin key.');
    if (response.status === 403) throw new UsageError('forbidden', 'OpenAI denied billing access (403). OPENAI_ADMIN_KEY must be an organization Admin key with usage read access; a project API key cannot read costs.');
    if (!response.ok) throw new UsageError('unavailable', `OpenAI costs request failed (${response.status}). Totals are unavailable; retry shortly.`);
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data?.data) || typeof data.has_more !== 'boolean'
      || (data.has_more ? typeof data.next_page !== 'string' || !data.next_page.trim() : data.next_page != null)) {
      throw new UsageError('unavailable', 'OpenAI returned incomplete cost data. Totals are unavailable; retry shortly.');
    }
    for (const bucket of data.data) {
      if (!Array.isArray(bucket?.results)) throw new UsageError('unavailable', 'OpenAI returned invalid cost buckets. Totals are unavailable.');
      for (const result of bucket.results) {
        const value = numberOrNull(result?.amount?.value);
        if (value == null || String(result.amount.currency).toLowerCase() !== 'usd') {
          throw new UsageError('unavailable', 'OpenAI returned costs without complete USD amounts. Totals are unavailable.');
        }
        const lineItem = typeof result.line_item === 'string' && result.line_item.trim() ? result.line_item.trim() : 'Unspecified';
        totals.set(lineItem, (totals.get(lineItem) ?? 0) + value);
      }
    }
    if (!data.has_more) break;
    if (cursors.has(data.next_page)) throw new UsageError('unavailable', 'OpenAI cost pagination repeated a page. Totals are unavailable; retry shortly.');
    cursors.add(data.next_page);
    params.set('page', data.next_page);
  }
  const byLineItem = [...totals].map(([lineItem, costUsd]) => ({ lineItem, costUsd })).sort((a, b) => b.costUsd - a.costUsd);
  const actualCostUsd = byLineItem.reduce((sum, row) => sum + row.costUsd, 0);
  if (!Number.isFinite(actualCostUsd)) throw new UsageError('unavailable', 'OpenAI returned invalid cost totals. Totals are unavailable.');
  return {
    actualCostUsd,
    start: usageStart,
    end: usageEnd,
    scope: projectId ? 'project' as const : 'organization' as const,
    byLineItem,
  };
};

type UsageStatus = 'ok' | 'needs_admin_key' | 'forbidden' | 'invalid_key' | 'unavailable';
type FalUsageRow = { endpoint: string; costUsd: number; quantity: number | null; unit: string | null };
class UsageError extends Error {
  constructor(readonly code: Exclude<UsageStatus, 'ok'>, message: string) { super(message); }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const warnings: string[] = [];
  const normalizeKey = (key?: string) => key?.trim().replace(/^Key\s+/i, '').trim() || '';
  const billingKey = normalizeKey(process.env.FAL_ADMIN_KEY) || normalizeKey(process.env.FAL_KEY);
  const serviceDb = createServiceRoleClient();
  const loadAdmission = async () => {
    const { data, error } = await createUserScopedClient(req).rpc('get_request_admission_status');
    if (error) throw new Error(error.code === 'PGRST202' || error.code === '42883'
      ? 'Request admission status is not installed yet.' : 'Request admission status is unavailable.');
    return data;
  };
  const [evolinkResult, falResult, openaiResult, h3Result, admissionResult] = await Promise.allSettled([
    loadEvoLinkUsage(),
    loadFalUsage(),
    loadOpenAIUsage(),
    billingKey && serviceDb ? reconcileH3Usage(serviceDb, billingKey) : Promise.resolve(null),
    loadAdmission(),
  ]);

  const evolink = evolinkResult.status === 'fulfilled' ? evolinkResult.value : null;
  if (evolinkResult.status === 'rejected') warnings.push(evolinkResult.reason?.message || 'EvoLink usage unavailable');

  const fal = falResult.status === 'fulfilled' ? falResult.value : null;
  let falStatus: UsageStatus = 'ok';
  if (falResult.status === 'rejected') {
    falStatus = falResult.reason instanceof UsageError ? falResult.reason.code : 'unavailable';
    warnings.push(falResult.reason instanceof UsageError ? falResult.reason.message : 'fal.ai usage unavailable. Retry shortly.');
  }

  const openai = openaiResult.status === 'fulfilled' ? openaiResult.value : null;
  let openaiStatus: UsageStatus = 'ok';
  if (openaiResult.status === 'rejected') {
    openaiStatus = openaiResult.reason instanceof UsageError ? openaiResult.reason.code : 'unavailable';
    warnings.push(openaiResult.reason instanceof UsageError ? openaiResult.reason.message : 'OpenAI costs unavailable. Retry shortly.');
  }

  const h3Reconciliation = h3Result.status === 'fulfilled' ? h3Result.value : null;
  if (h3Reconciliation) warnings.push(...h3Reconciliation.warnings);
  else if (h3Result.status === 'rejected') warnings.push('H3 request billing could not be reconciled. Retry refresh.');

  const admission = admissionResult.status === 'fulfilled' ? admissionResult.value : null;
  if (admissionResult.status === 'rejected') warnings.push(admissionResult.reason?.message || 'Request admission status is unavailable.');
  return res.status(200).json({ evolink, fal, falStatus, openai, openaiStatus, h3Reconciliation, admission, warnings });
}
