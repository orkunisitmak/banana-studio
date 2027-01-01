import React, { useEffect, useRef, useState } from 'react';
import { Folder as FolderIcon } from 'lucide-react';
import type { GeneratedMedia } from '../types';
import { getCountLabel } from '../lib/gallery/countLabel';
import { formatUsd } from '../lib/shared/formatUsd';
import { folderPreviewSourceKey, selectFolderPreviewTiles, type FolderPreviewSource } from './folderPreviews';

export const FolderCard: React.FC<{
  name: string;
  media: GeneratedMedia[];
  /** Direct media only; subfolders have their own count. */
  mediaCount: number;
  childFolderCount: number;
  /** Contents are still loading or failed to load, so no count does not mean empty. */
  isIncomplete?: boolean;
  cost: number;
  /** Set while something that can be dropped here is held over the card. */
  dropLabel?: string;
}> = ({ name, media, mediaCount, childFolderCount, isIncomplete, cost, dropLabel }) => {
  const [failedSources, setFailedSources] = useState<Set<string>>(() => new Set());
  const tiles = selectFolderPreviewTiles(media, failedSources);
  const contents = [
    mediaCount > 0 && getCountLabel(mediaCount, 'item', 'items'),
    childFolderCount > 0 && getCountLabel(childFolderCount, 'folder', 'folders'),
  ].filter(Boolean).join(' · ');

  return <div className="pr-folder-face">
    <div aria-hidden="true" className="pr-folder-cover" data-count={tiles.length}>
      {tiles.map(tile => {
        const sourceKey = folderPreviewSourceKey(tile.source);
        return <PreviewTile
          key={JSON.stringify([tile.id, sourceKey])}
          source={tile.source}
          isVideo={media.find(item => item.id === tile.id)?.mediaType === 'video'}
          onError={() => setFailedSources(previous => new Set(previous).add(sourceKey))}
        />;
      })}
      {!tiles.length && <FolderIcon strokeWidth={1.4} />}
    </div>
    <div className="pr-folder-text">
      <span title={name} className="pr-title pr-folder-name">{name}</span>
      {dropLabel ? <span className="pr-folder-drop">{dropLabel}</span> : <span className="pr-folder-meta">
        <span>{contents || (isIncomplete ? '\u00a0' : 'Empty')}</span>
        {cost > 0 && <span className="pr-folder-cost">{cost < .01 ? '' : '~'}{formatUsd(cost)}</span>}
      </span>}
    </div>
  </div>;
};

const PreviewTile: React.FC<{ source: FolderPreviewSource; isVideo: boolean; onError: () => void }> = ({ source, isVideo, onError }) => {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '350px' });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  const assetClass = `pr-folder-asset motion-safe:transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`;
  // The skeleton keeps every slot visible while video frames load well after the grid appears.
  return <div ref={container} className="pr-folder-tile">
    {!loaded && <div className={`absolute inset-0 bg-gradient-to-br from-royal-300/20 via-royal-500/20 to-royal-900/40 motion-safe:animate-pulse ${visible ? '' : '[animation-play-state:paused]'}`} />}
    {visible && (source.kind === 'image'
      ? <img src={source.src} alt="" draggable={false} decoding="async" className={assetClass} onLoad={() => setLoaded(true)} onError={onError} />
      : <video src={`${source.src.split('#')[0]}#t=0.1`} muted playsInline preload="auto" draggable={false} className={assetClass}
        onLoadedMetadata={event => {
          const video = event.currentTarget;
          if (Number.isFinite(video.duration) && video.duration > 0.2) video.currentTime = Math.min(1, video.duration * 0.1);
        }}
        onLoadedData={() => setLoaded(true)} onSeeked={() => setLoaded(true)} onError={onError} />)}
    {loaded && isVideo && <svg viewBox="0 0 12 12" fill="currentColor" className="pr-folder-play"><path d="M2.5 1.2v9.6L11 6z" /></svg>}
  </div>;
};
