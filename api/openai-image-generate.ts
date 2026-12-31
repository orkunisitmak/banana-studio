import { randomUUID } from 'node:crypto';
import { admitProvider, chooseProvider, providerKey } from './_lib/providerConfiguration.js';
import { queueFalCostCheck } from './_lib/falCostChecks.js';
import { completeGeneratedImage } from './_lib/imageStorage.js';
import { PROVIDER_LABELS, type AIProvider } from '../src/lib/providers.js';
import { imageProviderModel, requestImage } from './_lib/imageProviders.js';
import { isReferenceUrl, providerImageUrl } from './_lib/providerMedia.js';
import { getPersonId, cleanPersonName } from '../src/lib/references/personReferences.js';
import { normalizePromptPreparation } from '../src/lib/prompts/promptPreparation.js';
import { normalizeYouTubeSource } from '../src/lib/youtube/youtubeSource.js';
import { isValidReferenceId } from '../src/lib/references/referenceImages.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, createServiceRoleClient, createUserScopedClient, requireUser, type AuthenticatedUser } from './_lib/auth.js';
import { calculateOpenAIImageCost, getOpenAIImageOptions, getOpenAIImageSize, validateOpenAIImageOptions, validateOpenAIImageSize, getOpenAIImageOutputError, NATIVE_IMAGE_JOB_MODELS, isOpenAIImageModel } from '../src/lib/images/openaiImage.js';
import { prepareSunburstGeneration, getSunburstEditIntent, moveEditSourceFirst, supportsWholeImageEdit } from '../src/lib/images/imagePrompting.js';
import { getRequestedImageOperation, resolveImageOperation } from '../src/lib/images/imageOperation.js';
import { EDIT_REGION_REQUIRED, isValidEditRegion, copyEditRegion, describeEditRegion } from '../src/lib/images/imageEditRegion.js';
import { readEditSource, compositeProtectedEdit, buildEditMarkup } from './_lib/protectedImageEdit.js';
import { readImageDimensions } from './_lib/imageDimensions.js';
import { saveGeneratedImage, readStoredImage, imageSha256, signedMediaUrl, canonicalMediaUrl } from './_lib/imageStorage.js';
import { startOpenAIRequest } from './_lib/openaiGuard.js';
import { estimateImageRequest } from './_lib/spendingEstimate.js';
import { openAIErrorMessage, safeOpenAIErrorCode, imageRateLimitDelay } from './_lib/openaiError.js';

// Match the existing deployment's 300-second function budget. No automatic
// retry of a billable request; the saved row can be recovered after a reload.
export const config = { maxDuration: 300 };
const isImageUrl = isReferenceUrl;
class SavedImageError extends Error {}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireUser(req, res);
  if (!user) return;
  return executeOpenAIImage(req,res,{ user,db:createUserScopedClient(req) });
}

type ImageExecutionContext = {
  user: AuthenticatedUser;
  db: any;
  guard?: { id:string; linkUsage?(usageLogId:string):Promise<void>; finish(outcome:'completed'|'failed'|'rejected',requestId?:string|null,status?:number):Promise<void> };
  dispatch?: (metadata:Record<string,unknown>)=>Promise<boolean>;
  deferRateLimit?: (seconds:number,requestId:string|null,reason:'rate'|'quota')=>Promise<boolean>;
};

/** Shared provider/storage pipeline. A durable worker supplies its server-owned
 * admission and must atomically mark dispatch immediately before the paid call. */
export async function executeOpenAIImage(req:VercelRequest,res:VercelResponse,context:ImageExecutionContext) {
  const { user,db } = context;

  let body: any;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Invalid request body' });
  const model = body.model;
  if (!NATIVE_IMAGE_JOB_MODELS.includes(model)) return res.status(400).json({ error: 'Unsupported image model' });
  if (typeof body.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(body.id)) return res.status(400).json({ error: 'Invalid generation ID' });
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 32000) return res.status(400).json({ error: 'Prompt must contain 1–32,000 characters.' });
  if (!['1:1', '4:3', '3:4', '16:9', '9:16'].includes(body.aspectRatio) || !['1K', '2K', '4K'].includes(body.resolution)) return res.status(400).json({ error: 'Invalid ratio or resolution.' });
  if (body.options != null && (typeof body.options !== 'object' || Array.isArray(body.options))) return res.status(400).json({ error: 'Invalid image options.' });
  let provider: AIProvider;
  try {
    const admitted = context.guard ? chooseProvider(model, body.provider ?? 'auto') : await admitProvider(req,res,model,body.provider);
    if (!admitted) return;
    provider = admitted;
  } catch (error) { return res.status(503).json({error:(error as Error).message}); }
  const key = providerKey(provider) || '';
  const options = getOpenAIImageOptions(isOpenAIImageModel(model) ? body.options : undefined,model);
  let size = getOpenAIImageSize({ ...body, openaiImageOptions: options });
  const optionError = validateOpenAIImageOptions(options,model) || validateOpenAIImageSize(size,options.outputFormat);
  if (optionError) return res.status(400).json({ error: optionError });
  const refs = body.referenceImages ?? [];
  if (!Array.isArray(refs) || refs.length > (isOpenAIImageModel(model) ? 16 : 14) || refs.some(r => !r || !isImageUrl(r.data))) return res.status(400).json({ error: 'Invalid reference images.' });
  if (refs.some(r => !isValidReferenceId(r.id)) || new Set(refs.map(r => r.id)).size !== refs.length) return res.status(400).json({ error: 'Reference image IDs must be valid and unique. No generation was submitted.' });
  const imageOperation = getRequestedImageOperation(body.imageOperation,refs);
  if (!imageOperation || refs.some(r => r.editScope != null && r.editScope !== 'image')) return res.status(400).json({error:'Invalid image action or edit scope.'});
  const outputError = getOpenAIImageOutputError(options,imageOperation,refs.length);
  if (outputError) return res.status(400).json({error:outputError});
  if (refs.some((r: any) => r.isEditSource != null && typeof r.isEditSource !== 'boolean')) return res.status(400).json({ error: 'Invalid edit source role.' });
  if (refs.some((r: any) => r.isThumbnailStyle != null && typeof r.isThumbnailStyle !== 'boolean')) return res.status(400).json({ error: 'Invalid thumbnail style role.' });
  if (refs.some((r: any) => r.editRegion != null && !isValidEditRegion(r.editRegion))) return res.status(400).json({ error: 'Invalid edit area.' });
  if (refs.some((r: any) => (r.personId != null && (!Number.isInteger(r.personId) || r.personId < 1 || r.personId > 9999)) || (r.personName != null && (typeof r.personName !== 'string' || r.personName.length > 40)))) return res.status(400).json({ error: 'Invalid person group or name.' });
  // Older open tabs must not silently submit an unmasked, billable replacement.
  if (body.maskUrl != null || body.mask != null || refs.some((r: any) => r.mask != null)) return res.status(400).json({ error: 'Inpaint has been removed. Refresh the app and submit a regular image edit.' });
  if (body.originalPrompt != null && (typeof body.originalPrompt !== 'string' || body.originalPrompt.length > 32000)) return res.status(400).json({ error: 'Invalid original prompt.' });
  if (body.imagePromptCategory != null && !['youtube_thumbnail', 'product_shot', 'portrait', 'social_media', 'custom', 'simple'].includes(body.imagePromptCategory)) return res.status(400).json({ error: 'Invalid image category.' });
  const storedPrompt = typeof body.displayPrompt === 'string' && body.displayPrompt.length <= 32000 ? body.displayPrompt : body.prompt;
  let safeRefs = refs.map((r) => ({
    id: r.id, data: r.data, mimeType: typeof r.mimeType === 'string' ? r.mimeType.slice(0, 100) : 'image/png',
    personId: getPersonId(r), personName: cleanPersonName(r.personName || '') || undefined,
    isSubjectImage: getPersonId(r) === 1, isSecondPerson: getPersonId(r) === 2, isDraftImage: !!r.isDraftImage, isVideoContext: !!r.isVideoContext, isEditSource: !!r.isEditSource, isThumbnailStyle: !!r.isThumbnailStyle,
    ...(r.editScope === 'image' ? {editScope:'image' as const} : {}),
    ...(r.editRegion ? { editRegion: copyEditRegion(r.editRegion) } : {}),
  }));
  try { safeRefs = resolveImageOperation({imageOperation,referenceImages:safeRefs}).referenceImages; }
  catch (error) { return res.status(400).json({error:(error as Error).message}); }
  if (!supportsWholeImageEdit(model) && safeRefs.some(ref => ref.editScope === 'image')) return res.status(400).json({error:'Draw an Edit area for this model.'});
  let generationPrompt: string;
  let generationReferences: ReturnType<typeof prepareSunburstGeneration>['referenceImages'];
  let protectedSource: Awaited<ReturnType<typeof readEditSource>> | undefined;
  let editReference: typeof safeRefs[number] | undefined;
  let markup: string | undefined;
  try {
    const settings = { ...body, imageModel: model, imageOperation, openaiImageOptions: options };
    const prepared = prepareSunburstGeneration(body.prompt, safeRefs, settings);
    generationPrompt = prepared.prompt;
    generationReferences = prepared.referenceImages;
    const edit = getSunburstEditIntent(body.prompt, safeRefs, settings);
    if (edit) {
      editReference = safeRefs[edit.sourceIndex!];
      // 2.6 treats the first input as the edit target (and applies markup to it).
      if (isOpenAIImageModel(model)) {
        const moved = moveEditSourceFirst(generationPrompt, generationReferences, generationReferences.indexOf(editReference));
        generationPrompt = moved.prompt;
        generationReferences = moved.referenceImages;
      }
    }
    if (edit && !edit.wholeImage) {
      if (!isValidEditRegion(editReference!.editRegion)) return res.status(400).json({ error: EDIT_REGION_REQUIRED });
      protectedSource = await readEditSource(db, editReference!.data, user.id);
      size = `${protectedSource.info.width}x${protectedSource.info.height}`;
      const sourceSizeError = isOpenAIImageModel(model) ? validateOpenAIImageSize(size) : null;
      if (sourceSizeError) return res.status(400).json({ error: `Protected edits use the source canvas (${size}). ${sourceSizeError}` });
      generationPrompt += '\n\n' + describeEditRegion(editReference!.editRegion!, protectedSource.info.width, protectedSource.info.height);
      if (isOpenAIImageModel(model)) markup = await buildEditMarkup(protectedSource, editReference!.editRegion!);
      if (markup) generationPrompt += '\n\nMARKUP\nThe markup layer outlines the edit areas in red on image 1. Apply the requested change only inside the red outline. The outline is a guide, not content: do not draw it, and leave no red marks in the finished image.';
    } else if (!edit && safeRefs.some(ref => ref.editRegion)) {
      return res.status(400).json({ error: 'Choose the reference with the selected Edit area.' });
    }
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid prompt references.' });
  }
  if (generationPrompt.length > 32000) return res.status(400).json({ error: 'Shorten the prompt to leave room for reference and canvas instructions (32,000 characters total).' });
  const guard = context.guard || await startOpenAIRequest(req, res, user, 'image', body.id, PROVIDER_LABELS[provider], estimateImageRequest({ ...body, provider, options }));
  if (!guard) return;
  let providerStatus: number | undefined;
  let providerErrorCode: string | undefined;
  let outcome: 'completed' | 'failed' | 'rejected' | 'unconfirmed' = 'rejected';
  let storedPath: string | undefined;
  // Keep references/settings and the result durable even if the browser closes.
  // An INSERT also makes duplicate submissions with the same ID fail before
  // OpenAI is charged; no upsert may take over another user's generation.
  const startedAt = Date.now();
  const metadata: Record<string, unknown> = { generationProvider: provider, providerModel: imageProviderModel(provider, body.model, generationReferences.length > 0), originalPrompt: body.originalPrompt, youtubeSource: normalizeYouTubeSource(body.youtubeSource),
    promptPreparation: normalizePromptPreparation(body.promptPreparation),
    imageOperation, ...(markup ? {imageEditMarkup:true} : {}),
    openaiImageOptions: !isOpenAIImageModel(model) ? undefined : protectedSource ? { ...options, size: 'custom', width: protectedSource.info.width, height: protectedSource.info.height } : options,
    openaiStartedAt: startedAt, generationStartedAt: startedAt,
    imagePromptCategory: body.imagePromptCategory, imageGenerationPrompt: generationPrompt,
    imageGenerationReferenceIds: generationReferences.map(ref => ref.id), imageRequestedSize: isOpenAIImageModel(model) || protectedSource ? size : `${body.resolution} · ${body.aspectRatio}`, openaiAuditId: guard.id };
  if (editReference?.id.startsWith('gallery-')) metadata.imageEditSourceId = editReference.id.slice(8);
  try {
    const { error: insertError } = context.dispatch ? { error:null } : await db.from('generations').insert({
      id: body.id, user_id: user.id, prompt: storedPrompt, url: '', type: 'image',
      aspect_ratio: body.aspectRatio, resolution: body.resolution, image_model: body.model,
      created_at: startedAt, folder_id: body.folderId || null, is_favorite: false,
      reference_images: safeRefs.map(ref => ({ ...ref, data: canonicalMediaUrl(ref.data) })), status: 'processing', metadata,
    });
    if (insertError) {
      await guard.finish('rejected');
      return res.status(insertError.code === '23505' ? 409 : 500).json({ error: `Could not create the saved generation. No ${PROVIDER_LABELS[provider]} request was sent.`,
        ...(insertError.code === '23505' ? { code: 'GENERATION_EXISTS' } : {}),
      });
    }

    const input: Record<string, unknown> = { resolution: body.resolution, aspect_ratio: body.aspectRatio,
      model: body.model, prompt: generationPrompt, n: 1, size, quality: options.quality,
      background: options.background, output_format: options.outputFormat, moderation: options.moderation,
      user: user.id,
    };
    if (isOpenAIImageModel(model)) {
      input.complexity = options.complexity || 'high';
      if (options.outputFormat === 'gif') {input.frame_count = options.gifFrameCount; input.frame_duration_ms = options.gifFrameDurationMs;}
      if (markup) input.markup = {image_url:markup};
    }
    // Let Sunburst use its default input fidelity for generation and edits.
    if (generationReferences.length) {
      try { input.images = await Promise.all(generationReferences.map(async ref => ({ image_url: await providerImageUrl(db, ref.data) }))); }
      catch { throw new SavedImageError('A reference image could not be prepared. Attach it again. No image request was sent.'); }
    }

    let dispatched = true;
    if (context.dispatch) {
      try { dispatched = await context.dispatch(metadata); }
      catch {
        // An ambiguous dispatch is not permission to send. Redelivery checks
        // the saved claim before either preparing again or observing it.
        return res.status(503).json({ code:'IMAGE_CLAIM_LOST', error:'The saved image job could not be marked as started. No provider request was sent. Try again.' });
      }
    }
    if (!dispatched) {
      return res.status(409).json({ code:'IMAGE_CLAIM_LOST', error:'The saved worker claim is no longer active. No provider request was sent.' });
    }
    outcome = 'failed';
    const response = await requestImage(provider, body.model, input, db, key, guard.id);
    providerStatus = response.status;
    const data = await response.json().catch(() => null);
    metadata.openaiRequestId = response.headers.get('x-request-id');
    if (provider === 'fal') { metadata.falEndpoint = metadata.providerModel; metadata.falRequestId = metadata.openaiRequestId; }
    if (!response.ok) {
      providerErrorCode = safeOpenAIErrorCode(data);
      const quotaWait = response.status===429 && providerErrorCode==='insufficient_quota' && data?.usage==null
        && (data?.data==null || Array.isArray(data.data)&&data.data.length===0);
      const retryAfter = provider === 'openai' ? (quotaWait ? 3600 : imageRateLimitDelay(response,data)) : null;
      if (retryAfter && context.deferRateLimit) {
        outcome = 'rejected';
        let deferred = false;
        try { deferred = await context.deferRateLimit(retryAfter,metadata.openaiRequestId as string|null,quotaWait?'quota':'rate'); }
        catch { /* Reconcile this same job if the deferral acknowledgement was lost. */ }
        // Finalize in finally, outside the provider error handler. Losing the
        // audit response must not turn a committed deferral into a failed card.
        return res.status(202).json({ code:deferred?'IMAGE_PROVIDER_RATE_WAIT':'IMAGE_PROVIDER_RATE_STATE_UNKNOWN',retryAfter });
      }
      metadata.openaiError = { status: response.status, ...(providerErrorCode ? { code: providerErrorCode } : {}) };
      const error = new Error(provider === 'openai' ? openAIErrorMessage(response.status, providerErrorCode) : `${PROVIDER_LABELS[provider]} rejected the image request (${response.status}). Check the prompt, references, model access and account credit.`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    const usd = provider === 'openai' ? calculateOpenAIImageCost(data?.usage) : typeof data?.usage?.cost === 'number' && Number.isFinite(data.usage.cost) && data.usage.cost >= 0 ? data.usage.cost : null;
    metadata.openaiUsage = data?.usage ?? null;
    metadata.generationCost = usd == null ? null : { usd, source: 'provider_usage' };
    // Log returned usage before storage, since a storage failure doesn't undo
    // the provider charge. Missing usage remains NULL, never a guessed price;
    // fal's actual charge is filled in later from its billing records.
    try {
      const usageLogId = randomUUID();
      await guard.linkUsage?.(usageLogId);
      const { error } = await db.from('usage_logs').insert({
        id: usageLogId, user_id: user.id, action: 'generate', model: body.model,
        prompt: storedPrompt.slice(0, 500), image_count: Array.isArray(data?.data) ? data.data.length : 0, estimated_cost: usd,
      });
      if (error) throw error;
      if (usd == null && typeof metadata.falRequestId === 'string' && metadata.falRequestId) {
        await queueFalCostCheck(context.dispatch ? db : createServiceRoleClient(), { usageLogId, userId: user.id, requestId: metadata.falRequestId, generationId: body.id });
      }
    } catch { metadata.usageLogError = 'Usage could not be recorded in the admin log.'; }
    const b64 = data?.data?.[0]?.b64_json;
    if (typeof b64 !== 'string' || !b64) throw new SavedImageError(`${PROVIDER_LABELS[provider]} returned no image. Check usage before generating again.`);
    const mime = data?.data?.[0]?.media_type;
    const returnedFormat = mime === 'image/svg+xml' ? 'svg' : mime?.split('/')[1] || data.output_format;
    const outputFormat = protectedSource ? 'png' : ['png','jpeg','webp','gif','svg'].includes(returnedFormat) ? returnedFormat : options.outputFormat;
    if (b64.length > 4 * Math.ceil(50 * 1024 * 1024 / 3)) throw new SavedImageError('The image exceeded the output size limit.');
    let imageBytes = Buffer.from(b64, 'base64');
    if ((outputFormat === 'svg' || outputFormat === 'gif') && options.outputFormat !== outputFormat) throw new SavedImageError('Provider returned an unexpected image format. It was not saved.');
    if (protectedSource && editReference?.editRegion) {
      const providerOutputSha256 = imageSha256(imageBytes);
      const result = await compositeProtectedEdit(protectedSource, imageBytes, editReference.editRegion, !isOpenAIImageModel(model))
        .catch(error => { throw new SavedImageError((error as Error).message); });
      imageBytes = result.bytes;
      metadata.imageEditProtection = { version: 1, sourceReferenceId: editReference.id, sourceSha256: protectedSource.sha256,
        sourceSize: size, region: editReference.editRegion, pixelRegion: result.bounds, preservedOutsideRegion: true, providerOutputSha256 };
    }
    if (!completeGeneratedImage(imageBytes, outputFormat)) throw new SavedImageError('Provider returned an incomplete or unsupported image. It was not saved.');
    // The requested size is not evidence of the returned file's size.
    metadata.imageOutputSize = readImageDimensions(imageBytes)
      || (typeof data.size === 'string' && /^[1-9]\d*x[1-9]\d*$/.test(data.size) ? data.size : undefined);
    const storagePath = `openai/${user.id}/${body.id}.${outputFormat === 'jpeg' ? 'jpg' : outputFormat}`;
    metadata.imageStoragePath = storagePath;
    metadata.imageOutputBytes = imageBytes.length;
    metadata.imageOutputSha256 = imageSha256(imageBytes);
    // This path belongs to the unique generation INSERT above. If an upload
    // succeeded but its response was lost, retrying these same bytes is safe.
    const uploadError = await saveGeneratedImage(upsert => db.storage.from('media').upload(storagePath, imageBytes, { contentType: outputFormat === 'svg' ? 'image/svg+xml' : 'image/' + outputFormat, upsert }));
    if (uploadError) {
      let recovered;
      try {
        recovered = await readStoredImage(db.storage.from('media'), storagePath, metadata.imageOutputSha256 as string, !!context.dispatch);
      } catch (error) {
        if (!context.dispatch) throw error;
        // Neither the upload nor the confirming read answered. Keep the
        // checksum for the worker to verify without another paid request.
        outcome = 'unconfirmed';
        return res.status(202).json({ code: 'IMAGE_STORAGE_STATE_UNKNOWN', metadata });
      }
      if (!recovered) {
        metadata.storageError = { status: uploadError.statusCode || uploadError.status || null, message: 'Image storage failed.' };
        console.warn('OpenAI image storage failed', body.id, { ...metadata.storageError as object, bytes: imageBytes.length, elapsedMs: Date.now() - startedAt });
        throw new SavedImageError(`${PROVIDER_LABELS[provider]} generated the image, but saving it failed. Usage has been recorded; retrying generation may incur another charge.`);
      }
    }
    storedPath = storagePath;
    // The worker commits via finish_image_job after its audit, preserving the
    // queue receipt and concurrent gallery edits. Only direct callers need a URL.
    const url = context.dispatch ? '' : await signedMediaUrl(db.storage.from('media'), storagePath);
    metadata.generationCompletedAt = Date.now();
    metadata.generationTime = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    outcome = 'completed';
    if (!context.dispatch) {
      const { error: saveError } = await db.from('generations').update({ status: 'completed', url: '', storage_path: storagePath, metadata }).eq('id', body.id).eq('user_id', user.id);
      if (saveError) metadata.persistenceWarning = 'Image stored; gallery metadata could not be updated.';
      await guard.finish('completed', typeof metadata.openaiRequestId === 'string' ? metadata.openaiRequestId : null, providerStatus);
    }
    // Return a compact URL rather than base64: high-quality PNGs exceed the
    // deployment's response-size limit. No credential is sent to the browser.
    return res.status(200).json({ id: body.id, url, storagePath, referenceImages: safeRefs, metadata });
  } catch (error: any) {
    if (storedPath) {
      // The billed image is already stored. A later signing or audit error must
      // not mark it failed and invite a second paid generation.
      console.warn('OpenAI image stored; finishing step failed', { id: body.id, auditId: guard.id });
      outcome = 'completed';
      metadata.generationCompletedAt ??= Date.now();
      metadata.generationTime ??= Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      if (!context.dispatch) await db.from('generations').update({ status: 'completed', url: '', storage_path: storedPath, metadata }).eq('id', body.id).eq('user_id', user.id);
      return res.status(200).json({ id: body.id, url: '', storagePath: storedPath, referenceImages: safeRefs, metadata });
    }
    const message = error?.name === 'TimeoutError'
      ? `${PROVIDER_LABELS[provider]} exceeded the request time limit. It may still have billed this request. Check usage before generating again.`
      : error instanceof SavedImageError ? error.message : provider === 'openai' ? openAIErrorMessage(error?.status, providerErrorCode) : `${PROVIDER_LABELS[provider]} could not finish the image. Check provider usage before submitting again.`;
    console.warn('OpenAI image request failed', { id: body.id, auditId: guard.id, status: providerStatus ?? null,
      code: providerErrorCode ?? null, elapsedMs: Date.now() - startedAt });
    // Never let an expired worker write over another claim's gallery row.
    if (!context.dispatch) {
      await db.from('generations').update({ status: 'failed', metadata: { ...metadata, error: message } }).eq('id', body.id).eq('user_id', user.id);
      await guard.finish(outcome === 'rejected' ? 'rejected' : 'failed', typeof metadata.openaiRequestId === 'string' ? metadata.openaiRequestId : null, providerStatus);
    }
    return res.status(error?.status >= 400 && error?.status <= 599 ? error.status : 502).json(context.dispatch ? { error: message, metadata } : { error: message });
  } finally {
    if (outcome !== 'unconfirmed') await guard.finish(outcome, typeof metadata.openaiRequestId === 'string' ? metadata.openaiRequestId : null, providerStatus);
  }
}
