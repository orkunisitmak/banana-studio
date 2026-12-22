import React, { useEffect, useRef, useState } from 'react';
import type { GeneratedMedia } from '../types';
import { folderPreviewSourceKey, selectFolderPreviewTiles, type FolderPreviewSource } from './folderPreviews';

export const FolderPreview: React.FC<{ media: GeneratedMedia[] }> = ({ media }) => {
  const [failedSources, setFailedSources] = useState<Set<string>>(() => new Set());
  if (!media.length) return null;
  const tiles = selectFolderPreviewTiles(media, failedSources);

  return <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-[46%] overflow-hidden p-2.5 sm:p-3">
    <div className="absolute inset-2.5 -rotate-[5deg] rounded-xl border border-royal-300/40 bg-gradient-to-br from-royal-500/60 to-royal-900/40 sm:inset-3" />
    <div className={`relative grid h-full min-h-0 gap-0.5 overflow-hidden rounded-xl border border-royal-300/40 border-t-royal-100/70 bg-[var(--pr-field)] p-0.5 shadow-lg shadow-black/30 transition-colors group-hover:border-royal-200/70 group-focus-within:border-royal-200/70 ${tiles.length < 2 ? 'grid-cols-1' : 'grid-cols-2'} ${tiles.length === 3 ? 'grid-rows-2' : 'grid-rows-1'}`}>
      {tiles.map((tile, index) => {
        const sourceKey = folderPreviewSourceKey(tile.source);
        return <PreviewTile
          key={JSON.stringify([tile.id, sourceKey])}
          source={tile.source}
          isVideo={media.find(item => item.id === tile.id)?.mediaType === 'video'}
          className={tiles.length === 3 && index === 0 ? 'row-span-2' : ''}
          onError={() => setFailedSources(previous => new Set(previous).add(sourceKey))}
        />;
      })}
      {!tiles.length && <div className="grid place-items-center rounded-[9px] border border-dashed border-royal-300/25 bg-royal-500/10 text-royal-300">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <circle cx="9" cy="9" r="1.5" />
          <path d="m4 18 4-4 3 3 5-6 5 5" />
        </svg>
      </div>}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,15,31,.58),transparent_36%,transparent_50%,rgba(9,15,31,.9)),linear-gradient(90deg,rgba(9,15,31,.44),transparent_65%)]" />
    </div>
  </div>;
};

const PreviewTile: React.FC<{
  source: FolderPreviewSource; isVideo: boolean; className: string; onError: () => void;
}> = ({ source, isVideo, className, onError }) => {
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

  const assetClass = `absolute inset-0 h-full w-full object-cover motion-safe:transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`;
  // Unloaded tiles stay invisible until their asset fades in. The skeleton keeps
  // every slot visible so all folder strips share identical geometry on mobile,
  // where video frames load well after the grid appears.
  return <div ref={container} className={`relative min-h-0 min-w-0 overflow-hidden rounded-[9px] bg-white/[0.04] ${className}`}>
    {!loaded && <div aria-hidden="true" className={`absolute inset-0 bg-gradient-to-br from-royal-300/20 via-royal-500/20 to-royal-900/40 motion-safe:animate-pulse ${visible ? '' : '[animation-play-state:paused]'}`} />}
    {visible && (source.kind === 'image'
      ? <img src={source.src} alt="" draggable={false} decoding="async" className={assetClass} onLoad={() => setLoaded(true)} onError={onError} />
      : <video src={`${source.src.split('#')[0]}#t=0.1`} muted playsInline preload="auto" draggable={false} className={assetClass}
        onLoadedMetadata={event => {
          const video = event.currentTarget;
          if (Number.isFinite(video.duration) && video.duration > 0.2) video.currentTime = Math.min(1, video.duration * 0.1);
        }}
        onLoadedData={() => setLoaded(true)} onSeeked={() => setLoaded(true)} onError={onError} />)}
    {loaded && isVideo && <span className="absolute left-1/2 top-1/2 grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/30 bg-black/55 text-white">
      <svg viewBox="0 0 12 12" fill="currentColor" className="h-2.5 w-2.5"><path d="M3 1.5v9L11 6z" /></svg>
    </span>}
  </div>;
};
