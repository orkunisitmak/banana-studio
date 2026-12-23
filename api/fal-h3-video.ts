import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireUser } from './_lib/auth.js';
import { startPaidRequest, type PaidRequest } from './_lib/openaiGuard.js';
import { prepareTaskRegistry, registerProviderTask, requireProviderTask } from './_lib/providerTasks.js';
import { persistFalFailure } from './_lib/videoTerminal.js';
import { isSubmittable, updateVideo, type VideoRow } from './_lib/videoClaim.js';
import { isUsageRecorded, recordTaskUsage, taskUsageId } from './_lib/taskUsage.js';
import { serverRecordsUsage } from '../src/lib/video/usageRecorder.js';
import { buildH3MaxInput, H3_MAX_ENDPOINTS } from '../src/lib/video/h3Max.js';
import { fetchFalRequestCosts } from './_lib/falBillingCosts.js';
import { recordH3Usage } from './_lib/h3Usage.js';
import { estimateH3MaxCost } from '../src/lib/video/h3MaxPricing.js';
import type { GenerationConfig } from '../src/types.js';
import { admitProvider } from './_lib/providerConfiguration.js';
import { buildOmniInput, estimateOmniCost, OMNI_ENDPOINTS, OMNI_MODEL, OMNI_QUEUE_APP } from '../src/lib/video/omniFlash.js';
import { buildHappyWanInput, estimateHappyWanCost, HAPPY_WAN_ALL_ENDPOINTS, HAPPY_WAN_MODEL, HAPPY_WAN_QUEUE_APP } from '../src/lib/video/happyWan.js';
import { buildMuseVideo2Input, estimateMuseVideo2Cost, MUSE_VIDEO_2_ENDPOINTS, MUSE_VIDEO_2_MODEL, MUSE_VIDEO_2_QUEUE_APP } from '../src/lib/video/museVideo2.js';
import type { H3MaxMode } from '../src/lib/video/h3Max.js';

const FAL_QUEUE_BASE = 'https://queue.fal.run';
const LEGACY_H3_QUEUE_APP = 'minimax/h3';
const LEGACY_H3_REFERENCE_ENDPOINT = 'minimax/h3/reference-to-video';
const H3_MAX_QUEUE_APP = 'minimax/h3-max';
// Lookup failures do not prove that an already accepted generation failed.
// 401/403 (a rotated or wrong key) and 404 (a lookup route miss) included:
// the client keeps the task recoverable instead of marking it failed.
const RETRYABLE_LOOKUP_STATUSES = new Set([401, 402, 403, 404, 408, 409, 425, 429]);

type PreparedVideo = { endpoint: string; mode: string; tier?: string; input: Record<string, unknown> };
const VIDEO_ROUTES = new Map<string, {
  parent: string;
  modeKey: string;
  buildInput: (body: VercelRequest['body']) => PreparedVideo;
}>([
  ['minimax-h3', { parent: H3_MAX_QUEUE_APP, modeKey: 'h3MaxMode', buildInput: buildH3MaxInput }],
  [OMNI_MODEL, { parent: OMNI_QUEUE_APP, modeKey: 'omniMode', buildInput: buildOmniInput }],
  [HAPPY_WAN_MODEL, { parent: HAPPY_WAN_QUEUE_APP, modeKey: 'happyWanMode', buildInput: buildHappyWanInput }],
  [MUSE_VIDEO_2_MODEL, { parent: MUSE_VIDEO_2_QUEUE_APP, modeKey: 'museVideo2Mode', buildInput: buildMuseVideo2Input }],
]);

const ALLOWED_QUEUE_ENDPOINTS = new Set<string>([
  H3_MAX_QUEUE_APP, ...Object.values(H3_MAX_ENDPOINTS),
  OMNI_QUEUE_APP, ...Object.values(OMNI_ENDPOINTS),
  HAPPY_WAN_QUEUE_APP, ...HAPPY_WAN_ALL_ENDPOINTS,
  MUSE_VIDEO_2_QUEUE_APP, ...Object.values(MUSE_VIDEO_2_ENDPOINTS),
  // Polling-only compatibility for generations submitted before Max-only routing.
  LEGACY_H3_QUEUE_APP, LEGACY_H3_REFERENCE_ENDPOINT,
]);

const queueEndpointFromFalUrl = (
  rawUrl: unknown,
  requestId: string,
  lifecycle: 'status' | 'response',
  submittedEndpoint: string, parent: string,
): string | undefined => {
  if (typeof rawUrl !== 'string') return undefined;
  try {
    const url = new URL(rawUrl);
    if (url.origin !== FAL_QUEUE_BASE || url.username || url.password) return undefined;
    const path = '/requests/' + encodeURIComponent(requestId);
    const suffix = lifecycle === 'response' && url.pathname.endsWith(path) ? path : path + '/' + lifecycle;
    if (!url.pathname.endsWith(suffix)) return undefined;
    const endpoint = url.pathname.slice(1, -suffix.length);
    return endpoint === submittedEndpoint || endpoint === parent ? endpoint : undefined;
  } catch {
    return undefined;
  }
};

const extractFalErrorMessage = (raw: unknown): string => {
  if (!raw) return 'fal.ai video generation failed';
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    const messages = raw
      .map((entry: any) => entry?.msg || entry?.message)
      .filter((message: unknown): message is string => typeof message === 'string' && message.length > 0);
    if (messages.length > 0) return messages.join(' • ');
  }
  if (typeof raw === 'object') {
    const value = raw as Record<string, any>;
    return extractFalErrorMessage(value.detail || value.error || value.message);
  }
  return 'fal.ai video generation failed';
};

const readJson = async (response: Response): Promise<any> => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`fal.ai returned a non-JSON response (${response.status}): ${text.slice(0, 160)}`);
  }
};

/** The published estimate the composer shows. Omni and Happy Wan requests carry no clip lengths,
 * so those come from the saved card; a needed but unknown length leaves the cost unknown. */
const estimateFalVideoUsd = (body: VercelRequest['body'], { mode, tier }: PreparedVideo, savedVideos: unknown): number | undefined => {
  if (body.videoModel === MUSE_VIDEO_2_MODEL) return estimateMuseVideo2Cost({ museVideo2Mode: mode, videoDuration: body.duration,
    referenceVideos: (body.videoDurations || []).map((duration: number) => ({ duration })) } as GenerationConfig)?.usd;
  const videoUrls = [...(body.videoUrl ? [body.videoUrl] : []), ...(body.videoUrls || [])];
  const draft = {
    videoOperation: ['edit','extend','upscale'].includes(mode) ? mode : 'generate', videoDuration: body.duration ?? -1,
    videoQuality: String(body.resolution).toLowerCase().replace('4k', '4K'), happyWanOptions: { tier }, referenceImages: [],
    referenceVideos: Array.isArray(savedVideos) && savedVideos.length === videoUrls.length ? savedVideos : videoUrls.map(() => ({})),
  } as unknown as GenerationConfig;
  return (body.videoModel === OMNI_MODEL ? estimateOmniCost(draft) : estimateHappyWanCost(draft))?.usd;
};

const getActualRequestCost = async (requestId: string, fallbackKey: string): Promise<number | undefined> => {
  const normalizeKey = (key?: string) => key?.trim().replace(/^Key\s+/i, '').trim() || '';
  const billingKey = normalizeKey(process.env.FAL_ADMIN_KEY) || normalizeKey(fallbackKey);
  try {
    return (await fetchFalRequestCosts([requestId], billingKey, { timeoutMs: 5000 })).get(requestId);
  } catch (error: any) {
    // A failed/incomplete billing read must never hold the completed video or
    // turn an unknown charge into zero. Reconciliation can fill it in later.
    console.warn(`fal billing lookup failed for ${requestId}:`, error?.message || error);
    return undefined;
  }
};


export const config = {
  api: {
    bodyParser: { sizeLimit: '1mb' },
  },
  maxDuration: 60,
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  return handleFalVideo(req, res);
}

/** Desktop prepares local media only for a newly admitted submission, never for an accepted task lookup. */
export async function handleFalVideo(req: VercelRequest, res: VercelResponse, prepareMedia?: (body: VercelRequest['body']) => Promise<VercelRequest['body']>) {
  applyCors(res);
  // Queue state changes behind the same request URL. Without an explicit
  // no-store policy Vercel/browser revalidation can turn later polls into 304
  // responses and leave the client replaying the first RUNNING payload even
  // after fal has completed the job.
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, max-age=0, must-revalidate');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  }
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  const apiKey = process.env.FAL_KEY || '';
  if (req.method === 'GET' && !apiKey) return res.status(500).json({ error: 'FAL_KEY not configured on server' });

  let guard: PaidRequest = null;
  try {
    if (req.method === 'POST') {
      let prepared: PreparedVideo;
      let body: VercelRequest['body'];
      try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        if (body.generationId !== undefined && (typeof body.generationId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(body.generationId))) throw new Error('A valid generation ID is required');
      } catch (error) {
        return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid fal.ai video request' });
      }
      const model = body.videoModel === undefined ? 'minimax-h3' : body.videoModel;
      const route = VIDEO_ROUTES.get(model);
      if (!route) return res.status(400).json({ error: 'Unsupported fal video model.' });
      const { parent, modeKey, buildInput } = route;
      const isH3 = model === 'minimax-h3';
      const registry = await prepareTaskRegistry(res);
      if (!registry) return;
      let pending: VideoRow | undefined;
      let galleryClaim: VideoRow | undefined;
      if (body.generationId) {
        const { data: saved, error: readError } = await registry.from('generations')
          .select('id,user_id,type,status,task_id,metadata').eq('id', body.generationId).eq('user_id', user.id).maybeSingle();
        if (readError) return res.status(503).json({ error: 'Saved generation access could not be verified. No provider request was sent.' });
        if (!saved || saved.user_id !== user.id || saved.type !== 'video') return res.status(404).json({ error: 'Saved video generation not found' });
        const metadata = saved.metadata && typeof saved.metadata === 'object' && !Array.isArray(saved.metadata) ? saved.metadata : {};
        if (metadata.videoModel && metadata.videoModel !== model) return res.status(409).json({ code: 'GENERATION_MODEL_MISMATCH', error: 'This saved task belongs to a different model or provider.' });
        if (metadata.generationProvider && metadata.generationProvider !== 'fal') return res.status(409).json({ error: 'This saved task belongs to a different model or provider.' });
        if (saved.task_id) {
          if (!await requireProviderTask(req, res, 'fal', saved.task_id)) return;
          const savedEndpoint = typeof metadata.falEndpoint === 'string' && ALLOWED_QUEUE_ENDPOINTS.has(metadata.falEndpoint) ? metadata.falEndpoint : parent;
          const savedQueueEndpoint = typeof metadata.falQueueEndpoint === 'string' && ALLOWED_QUEUE_ENDPOINTS.has(metadata.falQueueEndpoint) ? metadata.falQueueEndpoint : savedEndpoint;
          return res.status(200).json({ taskId: saved.task_id, endpoint: savedEndpoint, queueEndpoint: savedQueueEndpoint,
            ...(await isUsageRecorded(registry, user.id, metadata.videoUsageLogId) ? { usageRecorded: true } : {}) });
        }
        // Older fal submissions shared H3's claim marker regardless of the model.
        if (!isSubmittable(saved)) return res.status(409).json({
          code: 'GENERATION_SUBMITTING', error: 'This saved video was already submitted or its acceptance is uncertain. Do not submit again; check its saved task history and usage.',
        });
        pending = saved;
      }
      if (!await admitProvider(req, res, model, 'fal')) return;
      if (!apiKey) return res.status(500).json({ error: 'FAL_KEY not configured on server' });
      try {
        if (prepareMedia) body = await prepareMedia(body);
        prepared = buildInput(body);
      } catch (error) {
        return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid fal video request' });
      }
      const { endpoint, input, mode, tier } = prepared;
      const estimatedCostUsd = !isH3 ? estimateFalVideoUsd(body, prepared, pending?.metadata?.referenceVideos) : estimateH3MaxCost({
        h3MaxMode: mode as H3MaxMode, h3MaxOptions: body.options,
        videoAspectRatio: input.aspect_ratio,
        videoQuality: String(input.resolution || body.resolution || '768P'),
        videoDuration: Number(input.duration || body.duration) || 5,
        referenceImages: [
          ...(body.imageUrls || []).map((_: unknown, index: number) => ({ ...body.mediaMetadata?.images?.[index], id: 'request-image-' + index })),
          ...(mode === 'reference_to_video' && body.options?.startImageId && input.image_url ? [{ ...body.mediaMetadata?.startFrame, id: body.options.startImageId }] : []),
        ],
        referenceVideos: (body.videoUrls || []).map((_: unknown, index: number) => ({ ...body.mediaMetadata?.videos?.[index] })),
        referenceAudios: (body.audioUrls || []).map((_: unknown, index: number) => ({ ...body.mediaMetadata?.audios?.[index] })),
      } as GenerationConfig).usd;
      guard = await startPaidRequest(req, res, user, 'image', 'fal.ai', { model, usd: estimatedCostUsd });
      if (!guard) return;
      const startedKey = isH3 ? 'h3SubmissionStartedAt' : 'falSubmissionStartedAt', startedAt = Date.now();
      if (pending) {
        const claim = await updateVideo(registry, user.id, pending.id, { status: 'processing' }, {
          [startedKey]: startedAt, generationProvider: 'fal', videoModel: model, providerModel: endpoint, falEndpoint: endpoint,
          [modeKey]: mode, ...(model === HAPPY_WAN_MODEL && tier ? { happyWanTier: tier } : {}),
        }, isSubmittable);
        if (!claim.saved) await guard.finish('rejected');
        if (claim.error) return res.status(503).json({ error: 'The saved video could not be claimed. No provider request was sent.' });
        if (!claim.saved) return res.status(409).json({ code: 'GENERATION_SUBMITTING', error: 'This saved video is already being submitted. Check the existing task instead of submitting again.' });
        galleryClaim = claim.saved;
      }
      const ownsClaim = (row: VideoRow) => row.status === 'processing' && !row.task_id && row.metadata?.[startedKey] === startedAt;
      const response = await fetch(`${FAL_QUEUE_BASE}/${endpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Key ${apiKey}`,
          'Content-Type': 'application/json',
        },
        redirect: 'error', signal: AbortSignal.timeout(55_000),
        body: JSON.stringify(input),
      });
      if (!response.ok) await guard.finish('failed', null, response.status);
      const data = await readJson(response);
      if (!response.ok) {
        const error = extractFalErrorMessage(data?.detail ?? data?.error ?? data?.message ?? data);
        // A definitive provider rejection may finish the card. Keep the admission
        // marker: reusing this ID must never issue another billable submission.
        if (galleryClaim && response.status >= 400 && response.status < 500 && response.status !== 408) {
          await updateVideo(registry, user.id, galleryClaim.id, { status: 'failed' }, { error }, ownsClaim);
        }
        return res.status(response.status).json({ error });
      }
      if (typeof data?.request_id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(data.request_id)) {
        await guard.finish('failed', null, response.status);
        return res.status(502).json({ error: 'fal.ai response missing request_id' });
      }
      const usagePrompt = typeof body.prompt === 'string' ? body.prompt : '', usageKey = 'fal:' + data.request_id;
      // Accepted provider requests are logged on the server, independently of
      // the browser receiving this acknowledgement or remaining open.
      const records = isH3 || serverRecordsUsage(req);
      const linkUsage = guard.linkUsage;
      const recordUsage = async (unregistered = false) => isH3
        ? (await recordH3Usage(registry, { taskId: data.request_id, userId: user.id, mode: mode as H3MaxMode,
          prompt: usagePrompt, generationId: galleryClaim?.id, estimatedCostUsd, unregistered, linkUsage })).recorded
        : records && recordTaskUsage(registry, { owner: user.id, taskKey: usageKey, action: 'video_generate', prompt: usagePrompt, cost: estimatedCostUsd,
          model: `${model}${tier === 'prime' ? '-prime' : ''}-${mode.replace(/_/g, '-')}`, fal: { requestId: data.request_id, generationId: galleryClaim?.id }, linkUsage });
      try { await registerProviderTask(registry, 'fal', data.request_id, user.id); }
      catch (error) {
        // The task is billed even though it could not be registered, so its usage is still logged.
        await recordUsage(true);
        await guard.finish('completed', null, response.status);
        throw error;
      }
      // The REST submit response is authoritative for lifecycle routing. Some
      // model IDs submit at a sub-route while fal serves status/result from the
      // parent queue app, so do not reconstruct this path from the model ID.
      const queueEndpoint = queueEndpointFromFalUrl(data.status_url, data.request_id, 'status', endpoint, parent)
        || queueEndpointFromFalUrl(data.response_url, data.request_id, 'response', endpoint, parent)
        || parent;
      const linked = !galleryClaim || !!(await updateVideo(registry, user.id, galleryClaim.id, { task_id: data.request_id },
        { falQueueEndpoint: queueEndpoint, ...(isH3 || !records ? {} : { videoUsageLogId: taskUsageId(user.id, usageKey) }) }, ownsClaim)).saved;
      const receipt = { taskId: data.request_id, endpoint, queueEndpoint, ...(await recordUsage() ? { usageRecorded: true } : {}) };
      await guard.finish('completed', null, response.status);
      return linked ? res.status(200).json(receipt) : res.status(503).json({
        error: `fal.ai accepted this video, but its saved task could not be updated (Task: ${data.request_id}). Do not submit again; check task history or contact an administrator.`,
        ...receipt,
      });
    }

    const requestId = req.query.requestId as string;
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(requestId)) return res.status(400).json({ error: 'Valid requestId is required' });
    const requestedEndpoint = typeof req.query.endpoint === 'string' ? req.query.endpoint : H3_MAX_QUEUE_APP;
    if (!ALLOWED_QUEUE_ENDPOINTS.has(requestedEndpoint)) {
      return res.status(400).json({ error: 'Invalid fal.ai video queue endpoint' });
    }
    if (!await requireProviderTask(req, res, 'fal', requestId)) return;
    const fallbackQueueEndpoint = requestedEndpoint.split('/').slice(0, 2).join('/');
    const terminalFailure = async (providerState: string, message: string) => {
      const actualCostUsd = await getActualRequestCost(requestId, apiKey);
      const isH3 = fallbackQueueEndpoint === H3_MAX_QUEUE_APP || fallbackQueueEndpoint === LEGACY_H3_QUEUE_APP;
      await persistFalFailure(prepareTaskRegistry, user.id, requestId, providerState, message, actualCostUsd, isH3);
      return res.status(200).json({ status: providerState === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
        error: message, progress: 0, actualCostUsd,
      });
    };


    // Backward compatibility for tasks accepted before queueEndpoint was
    // persisted: try the submitted model route and its parent queue app. This
    // also recovers already-completed H3 Max cards that were polling the wrong
    // lifecycle route.
    const queueCandidates = fallbackQueueEndpoint && fallbackQueueEndpoint !== requestedEndpoint
      ? [requestedEndpoint, fallbackQueueEndpoint]
      : [requestedEndpoint];

    let selectedStatus: { endpoint: string; response: Response; data: any } | undefined;
    let lastStatusFailure: { response?: Response; data?: any; error?: Error } | undefined;
    for (const endpoint of queueCandidates) {
      const response = await fetch(
        `${FAL_QUEUE_BASE}/${endpoint}/requests/${encodeURIComponent(requestId)}/status`,
        {
          headers: { Authorization: `Key ${apiKey}` },
          redirect: 'error', signal: AbortSignal.timeout(45_000),
          cache: 'no-store',
        },
      );
      let data: any;
      try {
        data = await readJson(response);
      } catch (error: any) {
        lastStatusFailure = { response, error };
        continue;
      }
      if (!response.ok) {
        lastStatusFailure = { response, data };
        continue;
      }

      selectedStatus = { endpoint, response, data };
      if (data?.status === 'COMPLETED' || data?.status === 'ERROR' || data?.status === 'CANCELLED') {
        break;
      }
    }

    if (!selectedStatus) {
      if (lastStatusFailure?.error) throw lastStatusFailure.error;
      const statusResponse = lastStatusFailure?.response;
      const statusData = lastStatusFailure?.data;
      const message = extractFalErrorMessage(statusData?.detail ?? statusData?.error ?? statusData?.message ?? statusData);
      const after = statusResponse?.headers?.get('retry-after');
      if (statusResponse?.status === 429 && after && /^\d+$/.test(after)) res.setHeader('Retry-After', after);
      // A failed lookup is not a terminal provider task state.
      return res.status(statusResponse?.status || 502).json({ error: message, retryable: true });
    }

    const { endpoint: selectedQueueEndpoint, data: statusData } = selectedStatus;
    if (statusData?.status === 'COMPLETED') {
      // fal reports a failed request as COMPLETED with `error`; its result
      // route repeats the model's error status instead of returning a video.
      if (statusData?.error || statusData?.error_type) return terminalFailure(statusData.error_type === 'client_cancelled' ? 'CANCELLED' : 'ERROR', extractFalErrorMessage(statusData.error || statusData.error_type));
      const resultResponse = await fetch(
        // Match @fal-ai/client's queue.result() lifecycle route. The REST
        // submit payload may expose a convenience response_url ending in
        // /response, while the current JS client resolves results here.
        `${FAL_QUEUE_BASE}/${selectedQueueEndpoint}/requests/${encodeURIComponent(requestId)}`,
        {
          headers: { Authorization: `Key ${apiKey}` },
          redirect: 'error', signal: AbortSignal.timeout(45_000),
          cache: 'no-store',
        },
      );
      const resultData = await readJson(resultResponse);
      if (!resultResponse.ok) {
        const message = extractFalErrorMessage(resultData?.detail ?? resultData?.error ?? resultData?.message ?? resultData);
        if (RETRYABLE_LOOKUP_STATUSES.has(resultResponse.status)) {
          return res.status(resultResponse.status).json({ error: message, retryable: true });
        }
        if ([400, 422].includes(resultResponse.status)) return terminalFailure('RESULT_ERROR', message);
        return res.status(resultResponse.status).json({ error: message, retryable: true });
      }

      if (resultData?.error || resultData?.error_type) return terminalFailure('RESULT_ERROR', extractFalErrorMessage(resultData.error || resultData.error_type));
      const videoUrl = resultData?.video?.url || resultData?.data?.video?.url;
      if (typeof videoUrl !== 'string' || !/^https?:\/\//i.test(videoUrl)) {
        return res.status(502).json({ error: 'fal.ai completed the task without a video URL', retryable: true });
      }
      const actualCostUsd = await getActualRequestCost(requestId, apiKey);
      return res.status(200).json({
        status: 'SUCCEEDED',
        output: [videoUrl],
        progress: 1,
        expandedPrompt: resultData?.expanded_prompt || resultData?.data?.expanded_prompt || null,
        actualCostUsd,
        duration: resultData?.duration ?? resultData?.data?.duration ?? null,
      });
    }

    if (statusData?.status === 'ERROR' || statusData?.status === 'CANCELLED') {
      return terminalFailure(statusData.status, extractFalErrorMessage(
        statusData?.error_message ?? statusData?.detail ?? statusData?.error ?? statusData?.message,
      ));
    }

    return res.status(200).json({
      status: 'RUNNING',
      stage: statusData?.status || 'IN_QUEUE',
      progress: statusData?.status === 'IN_PROGRESS' ? 0.5 : 0.1,
    });
  } catch (error: any) {
    await guard?.finish('failed');
    console.error('fal.ai video error:', error.message);
    return res.status(500).json({ error: error.message || 'fal.ai video generation failed' });
  }
}
