import type { SavedReferenceImage } from '../../types';
import { saveReferenceImage } from '../../services/storageService';
import { sniffMediaType } from '../gallery/mediaDownload';

/** React portal events bubble to the composer. Only claim OS file drags here. */
export function claimSavedFileDrag(event: Pick<DragEvent, 'dataTransfer' | 'preventDefault' | 'stopPropagation'>): boolean {
  const { types, items, files } = event.dataTransfer;
  if (types.some(type => type.startsWith('application/nanogen-'))) return false;
  if (!types.includes('Files') && !Array.from(items).some(item => item.kind === 'file') && !files.length) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export async function readSavedPhoto(file: Blob) {
  const mimeType = file.type || await sniffMediaType(file);
  if (!mimeType?.startsWith('image/') || !file.size || file.size > 20 * 1024 * 1024) throw new Error('Choose non-empty image files up to 20 MB each.');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reader.onabort = () => reject(new Error('Could not read photo.'));
    reader.readAsDataURL(file.type === mimeType ? file : file.slice(0, file.size, mimeType));
  });
  return { id: crypto.randomUUID(), data, mimeType };
}

/** Write each file separately: one bad file must not hide the successful saves. */
export async function saveDroppedReferences(files: File[], existing: readonly SavedReferenceImage[], publish: (image: SavedReferenceImage) => void, signal: AbortSignal) {
  const known = [...existing];
  const errors: string[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    try {
      const type = await sniffMediaType(file);
      if (type !== 'image/png' && type !== 'image/jpeg' && type !== 'image/webp') throw new Error('Choose a PNG, JPG or WebP reference image.');
      const photo = await readSavedPhoto(file.type === type ? file : file.slice(0, file.size, type));
      signal.throwIfAborted();
      // The storage service verifies duplicate ownership and current bytes before reusing a row.
      const saved = await saveReferenceImage({ ...photo, name: file.name.slice(0, 80), createdAt: Date.now() }, known);
      signal.throwIfAborted();
      if (!known.some(image => image.id === saved.id)) known.push(saved);
      publish(saved);
    } catch (error) {
      signal.throwIfAborted();
      errors.push(`${file.name}: ${error instanceof Error ? error.message : 'Could not save reference.'}`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}
