import { sniffMediaType } from '../gallery/mediaDownload';

export const getMediaMimeType = (file: Pick<Blob, 'type'>, name?: string): string => {
  // Pickers may report recognized media as generic binary. Infer those files
  // from their known extension before sending MIME-restricted Storage uploads.
  const type = file.type?.split(';', 1)[0].trim().toLowerCase();
  // Ogg audio pickers can report the container type instead of audio/ogg.
  // Only normalize known audio extensions; do not relabel video/unknown Ogg.
  if (type === 'application/ogg' && /\.(ogg|oga)$/i.test(name || '')) return 'audio/ogg';
  if (type && type !== 'application/octet-stream') return type;
  if (name) {
    const ext = name.split('.').pop()?.toLowerCase();
    switch (ext) {
        case 'png': return 'image/png';
        case 'gif': return 'image/gif';
        case 'jpg':
        case 'jpeg': return 'image/jpeg';
        case 'webp': return 'image/webp';
        case 'avif': return 'image/avif';
        case 'bmp': return 'image/bmp';
        case 'tif':
        case 'tiff': return 'image/tiff';
        case 'heic': return 'image/heic';
        case 'heif': return 'image/heif';
        case 'mp4': return 'video/mp4';
        case 'mov': return 'video/quicktime';
        case 'webm': return 'video/webm';
        case 'ogg':
        case 'oga': return 'audio/ogg';
        case 'aac': return 'audio/aac';
        case 'm4a': return 'audio/mp4';
        case 'mp3': return 'audio/mpeg';
        case 'wav': return 'audio/wav';
        case 'flac': return 'audio/flac';
        case 'aif':
        case 'aiff': return 'audio/aiff';
    }
  }
  return 'application/octet-stream';
};

// Reference metadata can be more specific than a generic picker data URL.
// Legacy references have no filename, so infer only recognizable image bytes.
export const normalizeReferenceImageBlob = async (blob: Blob, mimeType = blob.type): Promise<Blob> => {
  let contentType = (mimeType || '').split(';', 1)[0].trim().toLowerCase();
  if (!contentType || contentType === 'application/octet-stream') {
    const detected = await sniffMediaType(blob);
    if (!detected?.startsWith('image/')) throw new Error('Reference image type could not be recognized. Attach the image again.');
    contentType = detected;
  }
  if (!/^image\/[a-z0-9.+-]+$/i.test(contentType)) throw new Error(`Unsupported reference image type: ${contentType}. Attach an image again.`);
  return blob.type === contentType ? blob : blob.slice(0, blob.size, contentType);
};
