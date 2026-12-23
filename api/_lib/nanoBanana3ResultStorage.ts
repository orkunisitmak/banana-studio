import { createHash } from 'node:crypto';
import type { SupabaseClient as Client } from '@supabase/supabase-js';
import {
  getNanoBanana3EndpointMode,
  NANO_BANANA_3_MAX_LAYERS,
  NANO_BANANA_3_MAX_OBJECTS,
  NANO_BANANA_3_MODEL,
  NANO_BANANA_3_PERCEPTION_TASKS,
  type NanoBanana3Image,
  type NanoBanana3Mode,
  type NanoBanana3PerceptionTask,
  type NanoBanana3Result,
  type NanoBanana3SvgFile,
} from '../../src/lib/images/nanoBanana3.js';
import { fetchFalRequestCosts } from './falBillingCosts.js';
import { completeImageUsage, recordTaskUsage } from './taskUsage.js';
import { canonicalMediaUrl, completeGeneratedImage, imageSha256 } from './imageStorage.js';
import { readImageDimensions } from './imageDimensions.js';
import { isPassiveSvg } from './passiveSvg.js';
import { compositeProtectedEdit, EditSourceUnavailable, readEditSource } from './protectedImageEdit.js';

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_SVG_BYTES = 16 * 1024 * 1024;
const MAX_RESULTS_COUNT = Math.max(NANO_BANANA_3_MAX_OBJECTS, NANO_BANANA_3_MAX_LAYERS);

/** A completed Nano Banana 3 result cannot be archived; polling the provider again cannot fix it. */
export class NanoBanana3ArchiveRejected extends Error {}

// The provider handle is opaque, not a storage path component.
const prefixFor = (owner: string, task: string) =>
  `${owner}/nano-banana-3/${createHash('sha256').update(task).digest('hex')}/`;

const readGeneration = async (db: Client, owner: string, task: string, endpoint: string) => {
  const { data, error } = await db.from('generations').select('id,status,metadata,created_at,reference_images,prompt')
    .eq('user_id', owner).eq('task_id', task).eq('metadata->>falEndpoint', endpoint).eq('image_model', NANO_BANANA_3_MODEL).maybeSingle();
  if (error) throw new Error('Could not read the saved Nano Banana 3 generation.');
  return data;
};

function withSignedUrls(result: NanoBanana3Result, imageUrls: string[], svgUrl?: string): NanoBanana3Result {
  return {
    ...result,
    images: result.images.map((image, index) => ({ ...image, url: imageUrls[index] })),
    ...(result.svg && svgUrl ? { svg: { ...result.svg, url: svgUrl } } : {}),
  };
}

async function signResult(db: Client, rasterPaths: string[], svgPath: string | undefined, result: NanoBanana3Result): Promise<NanoBanana3Result> {
  const allPaths = svgPath ? [...rasterPaths, svgPath] : [...rasterPaths];
  if (!allPaths.length) return result;
  const { data, error } = await db.storage.from('media').createSignedUrls(allPaths, 15 * 60);
  const links = new Map((data ?? []).map(entry => [entry.path, entry.signedUrl]));
  if (error || allPaths.some(path => !links.get(path))) {
    throw new Error('Could not authorize the archived Nano Banana 3 files.');
  }
  return withSignedUrls(
    result,
    rasterPaths.map(path => links.get(path)!),
    svgPath ? links.get(svgPath) : undefined,
  );
}

/** Called after the route authorizes the provider task. A reconnect never dispatches generation. */
export async function readArchivedNanoBanana3Result(db: Client, owner: string, task: string, endpoint: string): Promise<NanoBanana3Result | null> {
  const row = await readGeneration(db, owner, task, endpoint);
  const result: NanoBanana3Result | undefined = row?.metadata?.nanoBanana3Result;
  if (row?.status !== 'completed' || !result) return null;
  if (!Array.isArray(result.images) || result.images.length > MAX_RESULTS_COUNT) {
    throw new Error('Invalid saved Nano Banana 3 manifest.');
  }
  const prefix = prefixFor(owner, task);
  const paths = result.images.map(({ url }, index) => {
    const ext = url.endsWith('.jpg') ? 'jpg' : url.endsWith('.webp') ? 'webp' : 'png';
    const path = `${prefix}${index}.${ext}`;
    if (!url.endsWith(`/object/authenticated/media/${path}`)) throw new Error('Invalid saved Nano Banana 3 image path.');
    return path;
  });
  let svgPath: string | undefined;
  if (result.svg?.url) {
    svgPath = `${prefix}vector.svg`;
    if (!result.svg.url.endsWith(`/object/authenticated/media/${svgPath}`)) throw new Error('Invalid saved Nano Banana 3 SVG path.');
  }
  if (!paths.length && !svgPath) throw new Error('Invalid saved Nano Banana 3 manifest.');
  return signResult(db, paths, svgPath, result);
}

async function fetchFalBytes(source: string, limit: number, inlinePattern: RegExp): Promise<Buffer> {
  if (source.startsWith('data:')) {
    const header = inlinePattern.exec(source);
    if (!header) throw new NanoBanana3ArchiveRejected('Invalid inline Nano Banana 3 output.');
    if (source.length - header[0].length > 4 * Math.ceil(limit / 3)) {
      throw new NanoBanana3ArchiveRejected('Nano Banana 3 output exceeds the storage limit.');
    }
    const payload = source.slice(header[0].length);
    if (!payload || payload.length % 4 === 1 || !/^[a-z\d+/]+={0,2}$/i.test(payload)) {
      throw new NanoBanana3ArchiveRejected('Invalid inline Nano Banana 3 output.');
    }
    const bytes = Buffer.from(payload, 'base64');
    if (bytes.length > limit) throw new NanoBanana3ArchiveRejected('Nano Banana 3 output exceeds the storage limit.');
    return bytes;
  }
  let url: URL;
  try { url = new URL(source); } catch { throw new NanoBanana3ArchiveRejected('Invalid Nano Banana 3 media location.'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !(url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media') || url.hostname === 'v3.fal.media' || url.hostname === 'v3b.fal.media'
        || (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/falserverless/')))) {
    throw new NanoBanana3ArchiveRejected('Unexpected Nano Banana 3 media host.');
  }
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (response.status === 410) throw new NanoBanana3ArchiveRejected('The completed Nano Banana 3 output is no longer available.');
  if (!response.ok) throw new Error('Could not retrieve a Nano Banana 3 output.');
  if (!response.body) throw new NanoBanana3ArchiveRejected('The completed Nano Banana 3 output was empty.');
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel().catch(() => {});
    throw new NanoBanana3ArchiveRejected('Nano Banana 3 output exceeds the storage limit.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > limit) throw new NanoBanana3ArchiveRejected('Nano Banana 3 output exceeds the storage limit.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks, size);
}

/** Never delete files on a failed lookup or while another row still owns the task. */
async function discardDeletedTask(db: Client, owner: string, task: string, paths?: string[]): Promise<never> {
  const { data, error } = await db.from('generations').select('id').eq('user_id', owner).eq('task_id', task).limit(1);
  if (error || !Array.isArray(data)) throw new Error('Could not confirm deletion of the Nano Banana 3 generation.');
  if (!data.length) {
    const prefix = prefixFor(owner, task);
    const keys = paths ?? [
      `${prefix}vector.svg`,
      ...Array.from({ length: MAX_RESULTS_COUNT }, (_, i) => [prefix + i + '.png', prefix + i + '.jpg', prefix + i + '.webp']).flat(),
    ];
    const { error: cleanupError } = await db.storage.from('media').remove(keys);
    if (cleanupError) throw new Error('Could not remove orphaned Nano Banana 3 outputs.');
  }
  throw new NanoBanana3ArchiveRejected('The saved Nano Banana 3 generation no longer owns this task.');
}

function detectRasterFormat(bytes: Buffer): { ext: 'png' | 'jpg' | 'webp'; mime: string; size: string } | null {
  const size = readImageDimensions(bytes);
  if (!size) return null;
  if (completeGeneratedImage(bytes, 'png')) return { ext: 'png', mime: 'image/png', size };
  if (completeGeneratedImage(bytes, 'jpg')) return { ext: 'jpg', mime: 'image/jpeg', size };
  if (completeGeneratedImage(bytes, 'webp')) return { ext: 'webp', mime: 'image/webp', size };
  return null;
}

function isSafeSvgPayload(bytes: Buffer): boolean {
  if (!bytes.length || bytes.length > MAX_SVG_BYTES || bytes.includes(0)) return false;
  const text = bytes.toString('utf8').trim();
  if (!/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)) return false;
  if (/<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:/i.test(text)) return false;
  return true;
}

function extractRawOutputs(mode: NanoBanana3Mode, raw: unknown): {
  rawImages: NanoBanana3Image[];
  rawSvg?: NanoBanana3SvgFile;
  task?: NanoBanana3PerceptionTask;
  description?: string;
  isLayers?: boolean;
} {
  if (!raw || typeof raw !== 'object') throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned an empty result.');
  const data = raw as Record<string, unknown>;
  const description = typeof data.description === 'string' && data.description.trim() ? data.description.trim() : undefined;

  if (mode === 'layer-decomposition') {
    const layers = data.layers;
    if (!Array.isArray(layers) || !layers.length || layers.length > NANO_BANANA_3_MAX_LAYERS
      || layers.some(item => typeof (item as NanoBanana3Image | undefined)?.url !== 'string')) {
      throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned an incomplete layer stack.');
    }
    return { rawImages: layers as NanoBanana3Image[], isLayers: true, description };
  }

  if (mode === 'dense-perception') {
    const image = data.image as NanoBanana3Image | undefined;
    if (typeof image?.url !== 'string' || !image.url) {
      throw new NanoBanana3ArchiveRejected('Nano Banana 3 did not return a dense perception map.');
    }
    const task = NANO_BANANA_3_PERCEPTION_TASKS.includes(data.task as NanoBanana3PerceptionTask)
      ? (data.task as NanoBanana3PerceptionTask)
      : undefined;
    return { rawImages: [image], task, description };
  }

  if (mode === 'svg-layering') {
    const svg = data.svg as NanoBanana3SvgFile | undefined;
    const preview = data.preview_image as NanoBanana3Image | null | undefined;
    if (typeof svg?.url !== 'string' || !svg.url) {
      throw new NanoBanana3ArchiveRejected('Nano Banana 3 did not return an SVG file.');
    }
    return {
      rawImages: typeof preview?.url === 'string' && preview.url ? [preview] : [],
      rawSvg: svg,
      description,
    };
  }

  const images = data.images;
  if (!Array.isArray(images) || !images.length || images.length > MAX_RESULTS_COUNT
    || images.some(item => typeof (item as NanoBanana3Image | undefined)?.url !== 'string' || !item.url)) {
    throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned an incomplete image list.');
  }
  return { rawImages: images as NanoBanana3Image[], description };
}

/** Archive Nano Banana 3 outputs (images, layers, cutouts, perception maps, and SVGs) to private storage before completing the row. */
export async function archiveNanoBanana3Result(
  db: Client,
  owner: string,
  task: string,
  endpoint: string,
  raw: unknown,
): Promise<NanoBanana3Result> {
  const mode = getNanoBanana3EndpointMode(endpoint);
  if (!mode) throw new NanoBanana3ArchiveRejected('Unsupported Nano Banana 3 endpoint.');

  const row = await readGeneration(db, owner, task, endpoint);
  if (row?.status === 'completed') {
    const saved = await readArchivedNanoBanana3Result(db, owner, task, endpoint);
    if (saved) return saved;
    throw new Error('Could not read the completed Nano Banana 3 manifest.');
  }
  if (!row) return discardDeletedTask(db, owner, task);
  // fal billed this task even if its result cannot be saved. The worker recorded
  // it at acceptance; this covers direct submissions and older tasks.
  await recordTaskUsage(db, { owner, taskKey: 'fal:' + task, action: 'generate', model: NANO_BANANA_3_MODEL, prompt: String(row.prompt || ''),
    fal: { requestId: task, generationId: row.id } });
  const extracted = extractRawOutputs(mode, raw);

  const bucket = db.storage.from('media');
  const prefix = prefixFor(owner, task);
  const paths: string[] = [];
  let svgPath: string | undefined;
  let originalSize: string | undefined;

  const protection = row.metadata?.imageEditProtection;
  let protectedSource: Awaited<ReturnType<typeof readEditSource>> | undefined;
  let providerOutputSha256: string | undefined;
  if (protection?.mode === 'region' && typeof protection.sourceUrl === 'string' && protection.region) {
    protectedSource = await readEditSource(db, protection.sourceUrl, owner).catch(error => {
      if (error instanceof EditSourceUnavailable) throw error;
      throw new NanoBanana3ArchiveRejected('The original image of this protected edit is no longer available, so the edit was not saved.');
    });
    if (protection.sourceSha256 && protectedSource.sha256 !== protection.sourceSha256) {
      throw new NanoBanana3ArchiveRejected('Protected edit source no longer matches.');
    }
  }

  const archiveRaster = async (_image: NanoBanana3Image, index: number) => {
    let bytes = await fetchFalBytes(extracted.rawImages[index].url, MAX_FILE_BYTES, /^data:image\/(?:jpeg|png|webp);base64,/i);
    if (protectedSource && protection?.region) {
      if (index === 0) providerOutputSha256 = imageSha256(bytes);
      // The same result always fails the same way. Asking the provider again cannot fix it.
      const composited = await compositeProtectedEdit(protectedSource, bytes, protection.region, true)
        .catch(error => { throw new NanoBanana3ArchiveRejected((error as Error).message); });
      bytes = Buffer.from(composited.bytes);
    }
    const format = detectRasterFormat(bytes);
    if (!format) throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned an invalid raster image.');
    if (mode === 'layer-decomposition' && index > 0 && format.ext !== 'png') {
      throw new NanoBanana3ArchiveRejected('Layer decomposition foreground layers must be PNG.');
    }
    const path = `${prefix}${index}.${format.ext}`;
    const { error } = await bucket.upload(path, bytes, { contentType: format.mime, upsert: true });
    if (error) throw new Error('Could not archive a Nano Banana 3 image. Reconnect to the saved task to retry.');
    paths[index] = path;
    if (index === 0) originalSize = format.size;
  };

  for (let i = 0; i < extracted.rawImages.length; i += 4) {
    await Promise.all(extracted.rawImages.slice(i, i + 4).map((image, j) => archiveRaster(image, i + j)));
  }

  let passiveSvg = false;
  if (extracted.rawSvg?.url) {
    const svgBytes = await fetchFalBytes(extracted.rawSvg.url, MAX_SVG_BYTES, /^data:image\/svg\+xml;base64,/i);
    if (!isSafeSvgPayload(svgBytes)) {
      throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned an unsafe or invalid SVG document.');
    }
    passiveSvg = isPassiveSvg(svgBytes);
    if (!originalSize) originalSize = readImageDimensions(svgBytes);
    svgPath = `${prefix}vector.svg`;
    const { error } = await bucket.upload(svgPath, svgBytes, {
      contentType: passiveSvg ? 'image/svg+xml' : 'application/octet-stream',
      upsert: true,
    });
    if (error) throw new Error('Could not archive the Nano Banana 3 SVG output. Reconnect to the saved task to retry.');
  }

  const primaryStoragePath = paths[0] || (passiveSvg ? svgPath : undefined);
  if (!primaryStoragePath) {
    throw new NanoBanana3ArchiveRejected('Nano Banana 3 returned no archivable primary preview.');
  }

  const baseResult: NanoBanana3Result = {
    mode,
    images: extracted.rawImages,
    ...(extracted.isLayers ? { isLayers: true } : {}),
    ...(extracted.rawSvg ? { svg: extracted.rawSvg } : {}),
    ...(extracted.task ? { task: extracted.task } : {}),
    ...(extracted.description ? { description: extracted.description } : {}),
  };

  const signed = await signResult(db, paths, svgPath, baseResult);
  const durable = withSignedUrls(
    baseResult,
    signed.images.map(image => canonicalMediaUrl(image.url)),
    signed.svg ? canonicalMediaUrl(signed.svg.url) : undefined,
  );

  if (durable.images.some(image => !image.url.includes('/object/authenticated/media/') || image.url.includes('?'))
    || (durable.svg && (!durable.svg.url.includes('/object/authenticated/media/') || durable.svg.url.includes('?')))) {
    throw new Error('Could not create durable private references for the Nano Banana 3 result.');
  }

  const primaryUrl = durable.images[0]?.url || durable.svg?.url || '';
  const actual = process.env.FAL_ADMIN_KEY
    ? (await fetchFalRequestCosts([task], process.env.FAL_ADMIN_KEY, { endpointIds: [endpoint] }).catch(() => null))?.get(task)
    : undefined;
  const completedAt = Date.now();
  const nextMetadata: Record<string, unknown> = {
    ...row.metadata,
    error: null,
    nanoBanana3Result: durable,
    ...(originalSize ? { imageOutputSize: originalSize } : {}),
    falEndpoint: endpoint,
    falRequestId: task,
    ...(actual != null ? { generationCost: { usd: actual, source: 'provider_actual' } } : {}),
    ...(protection?.mode === 'region' && extracted.rawImages.length ? { imageEditProtection: { ...protection, ...(providerOutputSha256 ? { providerOutputSha256 } : {}), preservedOutsideRegion: true } } : {}),
    generationStartedAt: row.metadata?.generationStartedAt ?? row.created_at,
    generationCompletedAt: completedAt,
  };

  const { data: updated, error } = await db.from('generations').update({
    status: 'completed',
    storage_path: primaryStoragePath,
    url: primaryUrl,
    metadata: nextMetadata,
  })
    .eq('id', row.id)
    .eq('user_id', owner)
    .eq('task_id', task)
    .eq('image_model', NANO_BANANA_3_MODEL)
    .eq('metadata->>falEndpoint', endpoint)
    .neq('status', 'completed')
    .select('id')
    .maybeSingle();

  if (error) throw new Error('Could not save the Nano Banana 3 result manifest. Reconnect to the saved task to retry.');
  if (!updated) {
    const winner = await readArchivedNanoBanana3Result(db, owner, task, endpoint);
    if (winner) return winner;
    return discardDeletedTask(db, owner, task, [...paths, ...(svgPath ? [svgPath] : [])]);
  }

  await completeImageUsage(db, owner, 'fal:' + task, Math.max(1, paths.length), { actual });
  return signed;
}
