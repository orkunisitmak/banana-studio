import { randomUUID } from 'node:crypto';
import { providerImageData } from './providerMedia.js';
import { decodeRaster, encodeRasterPNG } from './rasterCodec.js';
import { resizePixels } from '../../src/lib/images/resizePixels.js';
import { punchEditSelection } from '../../src/lib/images/imageEditPixels.js';
import { editRegionPixels, isValidEditRegion, type ImageEditRegion } from '../../src/lib/images/imageEditRegion.js';
import { buildImageGraph, comfyOrigin, comfyWorkflow, ComfyError, queueComfyPrompt, readComfyFile, uploadComfyImage, waitForComfyFile } from './comfyui.js';

const MAX_OUTPUT = 50 * 1024 * 1024;
const TARGET_PIXELS = 1024 * 1024;
const MAX_UPSCALE = 4;

export interface Box { left: number; top: number; width: number; height: number }

/** The selection plus surrounding context, so the model sees what the new
 * content must blend into. Half the selection's size on each side, at least
 * 48 px, clipped to the image. */
export const localEditCrop = (selection: Box, width: number, height: number): Box => {
  const pad = Math.max(48, Math.round(Math.max(selection.width, selection.height) / 2));
  const left = Math.max(0, selection.left - pad), top = Math.max(0, selection.top - pad);
  const right = Math.min(width, selection.left + selection.width + pad), bottom = Math.min(height, selection.top + selection.height + pad);
  return { left, top, width: right - left, height: bottom - top };
};

/** Work at about one megapixel in multiples of 8: a small selection is
 * enlarged (up to 4×) so the model draws it with full detail. */
export const localEditCanvas = (width: number, height: number) => {
  const scale = Math.min(MAX_UPSCALE, Math.sqrt(TARGET_PIXELS / (width * height)));
  return { width: Math.max(64, Math.round(width * scale / 8) * 8), height: Math.max(64, Math.round(height * scale / 8) * 8) };
};

const cropPixels = (data: Uint8Array | Uint8ClampedArray, width: number, box: Box) => {
  const out = new Uint8Array(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) out.set(data.subarray(((box.top + y) * width + box.left) * 4, ((box.top + y) * width + box.left + box.width) * 4), y * box.width * 4);
  return out;
};
/** Nearest-neighbour alpha, so the mask stays exactly where it was drawn. */
const resizeAlpha = (data: Uint8Array, width: number, height: number, targetWidth: number, targetHeight: number) => {
  const out = new Uint8Array(targetWidth * targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / targetHeight));
    for (let x = 0; x < targetWidth; x++) out[y * targetWidth + x] = data[(sy * width + Math.min(width - 1, Math.floor((x + 0.5) * width / targetWidth))) * 4 + 3];
  }
  return out;
};
const opaque = (data: Uint8Array | Uint8ClampedArray) => {
  const out = new Uint8Array(data);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
};

/** Crop around the selection, enlarge it, and mark the selection transparent.
 * Pixels are resized while fully opaque: resizing transparent pixels would
 * blacken the colour the model is meant to continue. */
export function prepareLocalEdit(source: Uint8Array | Uint8ClampedArray, width: number, height: number, region: ImageEditRegion) {
  const crop = localEditCrop(editRegionPixels(region, width, height), width, height);
  const canvas = localEditCanvas(crop.width, crop.height);
  const punched = punchEditSelection(source, width, height, region);
  const colour = resizePixels(cropPixels(opaque(source), width, crop), crop.width, crop.height, canvas.width, canvas.height);
  const alpha = resizeAlpha(cropPixels(punched, width, crop), crop.width, crop.height, canvas.width, canvas.height);
  for (let i = 0; i < alpha.length; i++) colour[i * 4 + 3] = alpha[i];
  const scale = canvas.width / crop.width, selection = editRegionPixels(region, width, height);
  // Fade changes out over the selection's rim, keeping a large enough core
  // for small selections to change at all.
  const shrink = Math.min(24, Math.round(Math.min(selection.width, selection.height) * scale * 0.15));
  return { crop, canvas, pixels: colour, scale, shrink, blur: Math.min(31, Math.max(3, shrink + 7)) };
}

/** Scale the generated crop back and place it into the untouched source. The
 * protected composite afterwards keeps every pixel outside the selection. */
export function stitchLocalEdit(source: Uint8Array | Uint8ClampedArray, width: number, generated: Uint8Array, generatedWidth: number, generatedHeight: number, crop: Box) {
  const patch = resizePixels(opaque(generated), generatedWidth, generatedHeight, crop.width, crop.height);
  const out = opaque(source);
  for (let y = 0; y < crop.height; y++) out.set(patch.subarray(y * crop.width * 4, (y + 1) * crop.width * 4), ((crop.top + y) * width + crop.left) * 4);
  return out;
}

const toBytes = (data: Uint8Array | Uint8ClampedArray) => new Uint8Array(data.buffer, data.byteOffset, data.length);

/** One local generation through ComfyUI. Free, so no billing guard applies;
 * the image job queue still owns the deadline and the saved result. */
export async function requestComfyImage(input: Record<string, any>, db: unknown, signal: AbortSignal): Promise<Response> {
  const origin = comfyOrigin(), workflow = comfyWorkflow('image');
  if (!origin || !workflow) throw new ComfyError('Start ComfyUI and choose a local image model in AI settings → Local models.', 503);
  const edit = input.local_edit as { index: number; region: ImageEditRegion } | undefined;
  let prepared: { source: Uint8Array; width: number; height: number; crop: Box } | undefined;
  let init: Parameters<typeof buildImageGraph>[0]['init'];
  if (edit) {
    const source = input.images?.[edit.index]?.image_url;
    if (typeof source !== 'string' || !isValidEditRegion(edit.region)) throw new ComfyError('The edit source could not be prepared for ComfyUI.', 400);
    const data = await providerImageData(db, source);
    const match = data.match(/^data:image\/(?:png|jpeg|webp);base64,(.+)$/s);
    if (!match) throw new ComfyError('The edit source could not be prepared for ComfyUI.', 400);
    const decoded = await decodeRaster(Buffer.from(match[1], 'base64'));
    const { width, height } = decoded.info;
    const local = prepareLocalEdit(decoded.data, width, height, edit.region);
    const png = await encodeRasterPNG(local.pixels, local.canvas.width, local.canvas.height);
    init = { image: await uploadComfyImage(origin, png, `banana-edit-${randomUUID()}.png`), ...local.canvas, shrink: local.shrink, blur: local.blur };
    prepared = { source: toBytes(decoded.data), width, height, crop: local.crop };
  }
  const id = await queueComfyPrompt(origin, buildImageGraph({ workflow, prompt: input.prompt, aspectRatio: input.aspect_ratio, init }));
  const file = await waitForComfyFile(origin, id, signal);
  let bytes = await readComfyFile(origin, file, MAX_OUTPUT);
  if (prepared) {
    const generated = await decodeRaster(bytes);
    const stitched = stitchLocalEdit(prepared.source, prepared.width, toBytes(generated.data), generated.info.width, generated.info.height, prepared.crop);
    bytes = Buffer.from(await encodeRasterPNG(stitched, prepared.width, prepared.height));
  }
  return Response.json({ data: [{ b64_json: bytes.toString('base64'), media_type: 'image/png' }], output_format: 'png', usage: { cost: 0 } },
    { headers: { 'x-request-id': id } });
}
