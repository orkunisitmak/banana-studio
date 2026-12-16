import type { GeneratedMedia } from '../../types';

// A later page may renew private links or fill one that could not be signed.
// Never attach a link from another file, even when the visible URL is empty.
const renewLinks = (visible: GeneratedMedia, row: GeneratedMedia): GeneratedMedia => {
  const sameFile = visible.storagePath ? visible.storagePath === row.storagePath : !visible.url || visible.url === row.url;
  if (!sameFile) return visible;
  const sameThumbnail = visible.thumbnailPath ? visible.thumbnailPath === row.thumbnailPath : !visible.thumbnailUrl;
  const url = row.url || visible.url;
  const thumbnailUrl = (sameThumbnail && row.thumbnailUrl) || visible.thumbnailUrl;
  if (url === visible.url && thumbnailUrl === visible.thumbnailUrl) return visible;
  const renewed = { ...visible, url, thumbnailUrl };
  // A newly filled private link needs its file identity for the next renewal.
  if (!visible.url && row.url && row.storagePath) renewed.storagePath = row.storagePath;
  if (!visible.thumbnailUrl && thumbnailUrl && row.thumbnailPath) renewed.thumbnailPath = row.thumbnailPath;
  return renewed;
};

/** Renew only links in the current gallery. Keep local jobs, progress and edits intact. */
export function renewGalleryLinks(current: GeneratedMedia[], refreshed: GeneratedMedia[]): GeneratedMedia[] {
  if (!current.length || !refreshed.length) return current;
  const byId = new Map<string, GeneratedMedia>();
  for (const row of refreshed) byId.set(row.id, row);
  let next: GeneratedMedia[] | undefined;
  for (let i = 0; i < current.length; i++) {
    const row = byId.get(current[i].id);
    if (!row) continue;
    const renewed = renewLinks(current[i], row);
    if (renewed === current[i]) continue;
    next ??= current.slice();
    next[i] = renewed;
  }
  return next ?? current;
}

export interface GalleryResumePlan {
  select(current: GeneratedMedia[], owned: ReadonlySet<string>): GeneratedMedia[];
}

/** A boot read authorizes recovery only for its existing jobs. Select the
 * surviving cards after the merge, not the older rows from the read. */
export function planGalleryResume(
  loaded: GeneratedMedia[], startedAt: number, eligible: (item: GeneratedMedia) => boolean,
): GalleryResumePlan | null {
  const ids = new Set<string>();
  for (const row of loaded) if (row.createdAt < startedAt && eligible(row)) ids.add(row.id);
  if (!ids.size) return null;
  return {
    select(current, owned) {
      const remaining = new Set(ids);
      return current.filter(item => remaining.delete(item.id) && item.createdAt < startedAt && !owned.has(item.id)
        && item.videoProgress == null && item.imageProgress == null && eligible(item));
    },
  };
}

/** New jobs keep their live state. Earlier pages keep the user's edits and
 * deletions even when the cumulative snapshot repeats an older copy. */
export const mergeLoadedGalleryHistory = (
  current: GeneratedMedia[], loaded: GeneratedMedia[], startedAt: number, delivered?: ReadonlySet<string>,
): GeneratedMedia[] => {
  const shown = new Map<string, GeneratedMedia | null>();
  let merged: GeneratedMedia[] | undefined;
  let count = 0;
  const append = (item: GeneratedMedia) => {
    shown.set(item.id, null); // Already emitted; skip any further copies.
    // The final read often repeats the last page. Only copy when something changes.
    if (!merged && current[count] !== item) merged = current.slice(0, count);
    merged?.push(item);
    count++;
  };

  for (const item of current) {
    if (item.createdAt >= startedAt) {
      // A stale duplicate seen earlier must not displace a live job.
      if (shown.get(item.id) !== null) append(item);
    } else if (!shown.has(item.id)) shown.set(item.id, item);
  }
  for (const row of loaded) {
    const visible = shown.get(row.id);
    if (visible === null || (!visible && delivered?.has(row.id))) continue;
    append(visible ? renewLinks(visible, row) : row);
  }
  return merged ?? (count === current.length ? current : current.slice(0, count));
};
