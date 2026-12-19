/**
 * Reference images sent to /api/gemini-generate must fit within Vercel's
 * 4.5 MB serverless function body limit (combined across the whole request).
 * Brainstorm and image-generation flows can attach 5–10 references at once,
 * so each one is resized and re-encoded before upload. Opaque images use
 * JPEG; references with alpha (logos, cutouts, badges, stickers) are encoded
 * as WebP so the transparent background survives.
 *
 * The 1568 px cap matches the maximum side length the Gemini image models
 * actually use internally — anything larger gets downscaled by Google before
 * inference, so this transformation is lossless from the model's perspective.
 */

const MAX_DIMENSION = 1568;
const JPEG_QUALITY = 0.85;

const dataUrlToBase64 = (dataUrl: string): string =>
  dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : dataUrl;

const loadImage = (dataUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for compression'));
    img.src = dataUrl;
  });

const hasTransparency = (ctx: CanvasRenderingContext2D, width: number, height: number): boolean => {
  try {
    const pixels = ctx.getImageData(0, 0, width, height).data;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] < 255) return true;
    }
    return false;
  } catch {
    return false;
  }
};

const flattenOntoWhite = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
};

/**
 * Encode a drawn canvas as WebP preserving alpha when any pixel is
 * translucent, otherwise JPEG. Falls back to JPEG-on-white when the browser
 * cannot encode WebP.
 */
export const encodeCanvasImage = (
  canvas: HTMLCanvasElement,
  quality: number,
): { data: string; mimeType: string } => {
  const ctx = canvas.getContext('2d');
  const transparent = ctx ? hasTransparency(ctx, canvas.width, canvas.height) : false;
  if (transparent) {
    const webp = canvas.toDataURL('image/webp', quality);
    if (/^data:image\/webp[;,]/i.test(webp)) {
      return { data: dataUrlToBase64(webp), mimeType: 'image/webp' };
    }
    if (ctx) flattenOntoWhite(ctx, canvas.width, canvas.height);
  }
  return { data: dataUrlToBase64(canvas.toDataURL('image/jpeg', quality)), mimeType: 'image/jpeg' };
};

/**
 * Take a base64 string (without the `data:…;base64,` prefix), decode it,
 * downscale to fit MAX_DIMENSION on the longer side, and re-encode. Transparent
 * images become WebP; opaque images stay JPEG. Falls back to the input data on
 * any canvas / decoding error so the upload doesn't fail outright.
 */
export const compressBase64Image = async (
  rawBase64: string,
  inputMimeType: string,
  options?: { maxDimension?: number; quality?: number },
): Promise<{ data: string; mimeType: string }> => {
  if (!rawBase64) return { data: '', mimeType: inputMimeType || 'image/jpeg' };

  const maxDimension = options?.maxDimension ?? MAX_DIMENSION;
  const quality = options?.quality ?? JPEG_QUALITY;

  const dataUrl = rawBase64.startsWith('data:')
    ? rawBase64
    : `data:${inputMimeType || 'image/jpeg'};base64,${rawBase64}`;

  try {
    const img = await loadImage(dataUrl);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');

    ctx.drawImage(img, 0, 0, targetW, targetH);

    return encodeCanvasImage(canvas, quality);
  } catch (err) {
    console.warn('Image compression failed, sending original payload', err);
    const cleaned = dataUrlToBase64(rawBase64);
    return { data: cleaned, mimeType: inputMimeType || 'image/jpeg' };
  }
};
