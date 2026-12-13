interface GalleryItem {
  id: string;
  mediaType?: string;
}

const BRAINSTORM_ID = /^(brainstorm-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})-(0|[1-9]\d*)$/i;

/** Keep each Brainstorm batch at its first visible position, with its original
 * numeric card order. Call after filtering and before pagination so hidden
 * siblings stay hidden and a page boundary cannot interleave a batch.
 * Ordinary cards retain their relative order; input objects are unchanged. */
export const groupBrainstormImages = <T extends GalleryItem>(images: readonly T[]): T[] => {
  const batches = new Map<string, Array<{ image: T; index: number }>>();
  const ordered: T[] = [];
  // Only the suffix starting at the first batch needs to wait for later siblings.
  let pending: Array<T | string> | undefined;

  for (const image of images) {
    const match = image.mediaType == null || image.mediaType === 'image'
      ? image.id.match(BRAINSTORM_ID)
      : null;
    const index = match ? Number(match[2]) : NaN;
    if (!match || !Number.isSafeInteger(index)) {
      (pending ?? ordered).push(image);
      continue;
    }

    const batchId = match[1].toLowerCase();
    let batch = batches.get(batchId);
    if (!batch) {
      batch = [];
      batches.set(batchId, batch);
      pending ??= [];
      pending.push(batchId);
    }
    batch.push({ image, index });
  }

  if (!pending) return ordered;
  for (const entry of pending) {
    if (typeof entry !== 'string') {
      ordered.push(entry);
      continue;
    }
    const batch = batches.get(entry)!;
    batch.sort((a, b) => a.index - b.index);
    for (const item of batch) ordered.push(item.image);
  }
  return ordered;
};
