/**
 * Reference images sent to /api/gemini-generate must fit within Vercel's
 * 4.5 MB serverless function body limit (combined across the whole request).
 * Brainstorm and image-generation flows can attach 5–10 references at once,
 * so each one is resized and re-encoded before upload.
 *
 * The 1568 px cap matches the maximum side length the Gemini image models
 * actually use internally — anything larger gets downscaled by Google before
 * inference, so this transformation is lossless from the model's perspective.
 */

const MAX_DIMENSION = 1568;
const JPEG_QUALITY = 0.85;

const loadImage = (dataUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for compression'));
    img.src = dataUrl;
  });

const stripDataUrl = (value: string): string => value.includes('base64,') ? value.split('base64,')[1] : value;

/**
 * Encode a drawn canvas as base64 without a prefix. JPEG has no alpha and turns
 * transparent pixels black, so a logo or cut-out is written as WebP; everything
 * else stays a small JPEG. The canvas is only ever a scratch copy.
 */
export const encodeCanvasImage = (canvas: HTMLCanvasElement, quality: number): { data: string; mimeType: string } => {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas context unavailable');
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let alpha = 3;
  while (alpha < pixels.length && pixels[alpha] === 255) alpha += 4;
  if (alpha < pixels.length) {
    const webp = canvas.toDataURL('image/webp', quality);
    // A browser without a WebP encoder silently returns PNG instead.
    if (webp.startsWith('data:image/webp')) return { data: stripDataUrl(webp), mimeType: 'image/webp' };
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  return { data: stripDataUrl(canvas.toDataURL('image/jpeg', quality)), mimeType: 'image/jpeg' };
};

/**
 * Take a base64 string (without the `data:…;base64,` prefix), decode it,
 * downscale to fit MAX_DIMENSION on the longer side, and re-encode it with
 * encodeCanvasImage. Always use the returned MIME type: on any canvas /
 * decoding error the input comes back unchanged so the upload doesn't fail.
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
    return { data: stripDataUrl(rawBase64), mimeType: inputMimeType || 'image/jpeg' };
  }
};
