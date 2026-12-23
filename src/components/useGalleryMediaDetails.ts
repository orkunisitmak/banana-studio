import { useEffect, useRef, useState } from 'react';
import type { GeneratedMedia } from '../types';
import { getImageById } from '../services/storageService';

interface LoadedDetail { key: string; media: GeneratedMedia; indexed?: GeneratedMedia }

const LIVE_MEDIA_FIELDS = ['generationProvider', 'providerModel', 'url', 'thumbnailUrl', 'storagePath', 'thumbnailPath', 'syncStatus', 'imageOutputSize', 'imageRequestedSize', 'openaiImageOptions', 'nanoBanana3Options', 'nanoBanana3Result', 'seedreamOptions', 'seedreamResult', 'imageOperation', 'imageEditMarkup', 'imageQueue', 'magi2Mode', 'museVideo2Mode', 'happyWanOptions', 'falSeedanceOptions', 'falSeedanceResult', 'falQueueEndpoint', 'falEndpoint', 'h3MaxOptions', 'h3MaxMode', 'videoOutputDuration', 'imageModel', 'resolution', 'aspectRatio', 'imageEditProtection', 'imageEditSourceId', 'promptPreparation', 'generationCost', 'generationTime', 'generationStartedAt', 'generationCompletedAt', 'error', 'taskId'] as const;

/** The gallery index omits large prompt/reference fields. Polling that index
 * must not replace the hydrated record and make the details panel jump. */
export const useGalleryMediaDetails = (
  images: GeneratedMedia[], selectedId: string | null, ownerId?: string, accountId?: string,
) => {
  const [loaded, setLoaded] = useState<LoadedDetail | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = images.find(image => image.id === selectedId);
  const ownerKey = ownerId ? `admin:${ownerId}` : `self:${accountId || ''}`;
  const key = selectedId ? JSON.stringify([ownerKey, selectedId]) : null;
  const latestCurrent = useRef(current);
  latestCurrent.current = current;

  useEffect(() => {
    let active = true;
    if (!selectedId || !key) { setLoaded(null); setLoadingKey(null); return; }
    const indexed = latestCurrent.current;
    if (indexed?.isLoading || ['pending', 'processing'].includes(indexed?.status || '')) {
      setLoadingKey(null);
      return;
    }
    setLoadingKey(key);
    // A retry keeps its message, and the focused button in it, until the answer arrives.
    setFailedKey(failed => failed === key ? failed : null);
    getImageById(selectedId, ownerId)
      .then(media => {
        if (!active) return;
        if (media?.id === selectedId) setLoaded({ key, media, indexed });
        else setFailedKey(key);
      })
      .catch(() => { if (active) setFailedKey(key); })
      .finally(() => { if (active) setLoadingKey(null); });
    return () => { active = false; };
    // Object identity changes on every progress poll. Only selection, owner,
    // this record becoming ready and a retry can start another hydration request.
  }, [selectedId, key, ownerId, current?.isLoading, current?.status, attempt]);

  let selectedMedia: GeneratedMedia | null = loaded?.key === key ? loaded.media : current || null;
  if (selectedMedia && current && loaded?.key === key) {
    selectedMedia = {
      ...current, ...selectedMedia,
      ...(Object.prototype.hasOwnProperty.call(current, 'isFavorite') ? { isFavorite: current.isFavorite } : {}),
      ...(Object.prototype.hasOwnProperty.call(current, 'folderId') ? { folderId: current.folderId } : {}),
      ...(Object.prototype.hasOwnProperty.call(current, 'status') ? { status: current.status } : {}),
      ...(Object.prototype.hasOwnProperty.call(current, 'isLoading') ? { isLoading: current.isLoading } : {}),
    };
    for (const field of LIVE_MEDIA_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(current, field) && current[field] !== loaded.indexed?.[field]) {
        Object.assign(selectedMedia, { [field]: current[field] });
      }
    }
  }
  return {
    selectedMedia, loadingDetails: Boolean(key && loadingKey === key),
    detailsUnavailable: Boolean(key && failedKey === key && loaded?.key !== key),
    retryDetails: () => setAttempt(value => value + 1),
  };
};
