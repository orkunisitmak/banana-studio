import { BrainstormTextToggle } from './BrainstormTextToggle';

import { submitOnEnter } from './submitOnEnter';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Youtube, Loader2, X, Search, TrendingUp, Clock, Check, Eye, Download, AlertCircle, Sparkles } from 'lucide-react';
import {
  isYouTubeConfigured,
  detectInputType,
  resolveChannel,
  getVideoInfo,
  getTopPerformingVideos,
  getLatestVideos,
  downloadThumbnail,
  formatViewCount,
  formatDuration,
  YouTubeChannel,
  YouTubeVideo,
  YouTubeVideoInfo,
} from '../services/youtubeService';
import { analyzeYouTubeVideo } from '../services/youtubeBriefService';
import { getPersonGroups } from '../lib/references/personReferences';
import type { PersonGroupDefinition, ReferenceImage } from '../types';
import type { YouTubeBrainstormPreparation } from '../lib/youtube/youtubeBrainstorm';
import { normalizeSearch } from './gallerySearch';
import { getCountLabel } from '../lib/gallery/countLabel';
import { createTaskDeadline, waitForTask } from '../lib/shared/asyncTask';
import type { TextTaskStage } from '../services/geminiClient';

interface YouTubeChannelRefProps {
  onAddReferences: (images: ReferenceImage[]) => void;
  onPrepareBrainstorm: (prepared: YouTubeBrainstormPreparation) => void;
  analysisDisabledReason?: string | null;
  brainstormNoText?: boolean;
  onBrainstormNoTextChange?: (value: boolean) => void;

  referenceImages?: ReferenceImage[];
  personGroups?: PersonGroupDefinition[];
  draftKey: string;
  remainingSlots: number;
  /** Hides the open panel while Create is hidden; its running request continues. */
  hidden?: boolean;
}

type Mode = 'input' | 'top' | 'browse' | 'video';

const publicationDate = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });

function VideoCover({ video }: { video: YouTubeVideo }) {
  return (
    <span className="relative block aspect-video w-full overflow-hidden rounded-xl bg-[var(--pr-field)] ring-1 ring-inset ring-white/10">
      {video.thumbnailUrl && <img src={video.thumbnailUrl} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />}
      <span className="absolute bottom-1 right-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
        {formatDuration(video.durationSeconds)}
      </span>
    </span>
  );
}

function VideoStats({ video }: { video: YouTubeVideo }) {
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--pr-muted)]">
      <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" aria-hidden="true" />{formatViewCount(video.viewCount)}</span>
      <time dateTime={video.publishedAt}>{publicationDate.format(new Date(video.publishedAt))}</time>
    </span>
  );
}

const alertStyle = 'rounded-2xl border border-red-300/25 bg-red-500/10 p-3 text-sm leading-relaxed text-red-200';
const actionStyle = 'pr-primary flex min-h-11 w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const secondaryStyle = 'pr-secondary inline-flex min-h-10 items-center justify-center px-4 py-2 text-xs font-medium disabled:opacity-50';
const routeStyle = 'flex w-full items-center gap-3 rounded-2xl border border-[var(--pr-line)] bg-white/[0.04] p-3 text-left transition-colors hover:border-royal-300/50 hover:bg-royal-500/15 sm:p-4';
const BRIEF_STAGE_LABELS: Record<'cover' | TextTaskStage, string> = {
  cover: 'Downloading cover…', preparing: 'Preparing video…', connecting: 'Connecting…',
  generating: 'Analyzing video…', finishing: 'Preparing brief…',
};

export const YouTubeChannelRef: React.FC<YouTubeChannelRefProps> = ({
  onAddReferences,
  onPrepareBrainstorm,
  analysisDisabledReason, brainstormNoText, onBrainstormNoTextChange,

  referenceImages = [],
  personGroups = [],
  draftKey,
  remainingSlots,
  hidden = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const shown = isOpen && !hidden;
  const [inputUrl, setInputUrl] = useState('');
  const [channel, setChannel] = useState<YouTubeChannel | null>(null);
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>('input');
  const [isLoading, setIsLoading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Browse search filter
  const [browseSearch, setBrowseSearch] = useState('');

  // Video brief state
  const [videoInfo, setVideoInfo] = useState<YouTubeVideoInfo | null>(null);
  const [preparedVideo, setPreparedVideo] = useState<YouTubeBrainstormPreparation | null>(null);
  const [isGeneratingBrief, setIsGeneratingBrief] = useState(false);
  const [briefStage, setBriefStage] = useState<'cover' | TextTaskStage>('cover');
  const [briefElapsed, setBriefElapsed] = useState(0);
  const [selectedPersonIds, setSelectedPersonIds] = useState<number[]>([]);
  const people = useMemo(() => getPersonGroups(referenceImages.filter(ref => !ref.isVideoContext), personGroups)
    .filter(group => group.images.length), [referenceImages, personGroups]);
  const analysisBlock = useRef(analysisDisabledReason);
  analysisBlock.current = analysisDisabledReason;

  const requestRef = useRef<AbortController | null>(null);
  // Only the latest Top/Browse request may apply its list; reset() also invalidates it.
  const listRequest = useRef(0);
  const previousDraftKey = useRef(draftKey);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (previousDraftKey.current === draftKey) return;
    previousDraftKey.current = draftKey;
    // Link lookups and channel lists do not depend on the draft, so they continue.
    if (isGeneratingBrief || isDownloading) {
      requestRef.current?.abort();
      requestRef.current = null;
    }
    // This runs on every keystroke. Queued no-op resets add up while typing fast
    // until React stops with "Maximum update depth", so reset only what is set.
    if (isGeneratingBrief) setIsGeneratingBrief(false);
    if (isDownloading) {
      setIsDownloading(false);
      setDownloadError('Your prompt or people changed. Add the thumbnails again.');
    }
    if (preparedVideo) setPreparedVideo(null);
    const everyone = people.map(group => group.id);
    if (everyone.join() !== selectedPersonIds.join()) setSelectedPersonIds(everyone);
    if (mode === 'video') setError('Your prompt or people changed. Prepare Brainstorm again with the current selection.');
  }, [draftKey]);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [availability, setAvailability] = useState<'ready' | 'missing' | 'unreachable' | 'checking'>('ready');
  const configured = availability === 'ready';
  const configRequest = useRef(0);

  // Opening must not discard the first check, so only a newer check wins.
  const checkAvailability = async () => {
    const request = ++configRequest.current;
    let next: typeof availability = 'unreachable';
    try { next = await isYouTubeConfigured() ? 'ready' : 'missing'; }
    catch { /* No answer is shown as such, with a Retry button. */ }
    if (configRequest.current === request) setAvailability(next);
  };

  // A failed check (no session yet, network error) or a key added after launch
  // must not stick: check again on each open while YouTube is not ready.
  useEffect(() => {
    if (configRequest.current && (!isOpen || configured)) return;
    void checkAvailability();
  }, [isOpen, configured]);

  // Use the whole visible viewport, not the space on one side of the composer.
  // Listening only to the visual viewport keeps list scrolling out of React.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!shown || !overlay) return;
    const viewport = window.visualViewport;
    const fit = () => {
      if (!viewport) return;
      Object.assign(overlay.style, {
        left: viewport.offsetLeft + 'px',
        top: viewport.offsetTop + 'px',
        width: viewport.width + 'px',
        height: viewport.height + 'px',
      });
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    const overflow = document.body.style.overflow;
    const siblings = Array.from(document.body.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node !== overlay);
    const inert = siblings.map(node => node.inert);
    siblings.forEach(node => { node.inert = true; });
    document.body.style.overflow = 'hidden';
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      document.body.style.overflow = overflow;
      siblings.forEach((node, i) => { node.inert = inert[i]; });
    };
  }, [shown]);

  useEffect(() => {
    const panel = dropdownRef.current;
    if (!panel) return;
    if (contentRef.current) contentRef.current.scrollTop = 0;
    (panel.querySelector<HTMLElement>('[data-yt-entry]') ?? panel).focus({ preventScroll: true });
  }, [shown, configured, mode, channel]);

  const reviewing = !!preparedVideo;
  useEffect(() => {
    dropdownRef.current?.querySelector<HTMLElement>('[data-yt-feedback]')?.focus();
  }, [isGeneratingBrief, reviewing, isDownloading, error, downloadError]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!shown || e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      const panel = dropdownRef.current;
      if (e.key !== 'Tab' || !panel) return;
      const controls = panel.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel || !panel.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      if (shown) buttonRef.current?.focus({ preventScroll: true });
    };
  }, [shown]);

  const reset = (nextChannel: YouTubeChannel | null = null) => {
    listRequest.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
    setIsLoading(false);
    setIsGeneratingBrief(false);
    setIsDownloading(false);
    setChannel(nextChannel);
    setVideos([]);
    setSelectedIds(new Set());
    setMode('input');
    setError(null);
    setDownloadError(null);
    setVideoInfo(null);
    setPreparedVideo(null);
    setBrowseSearch('');
  };

  const close = () => { setIsOpen(false); reset(); };

  // --- Unified lookup: detects video vs channel ---
  const handleLookup = async () => {
    if (!inputUrl.trim() || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    setIsLoading(true);
    setError(null);

    const detected = detectInputType(inputUrl);

    if (!detected) {
      setError('Could not recognize this URL. Paste a channel or video link.');
      setIsLoading(false);
      requestRef.current = null;
      return;
    }

    try {
      if (detected.kind === 'video') {
        const info = await getVideoInfo(detected.videoId, { signal: request.signal });
        if (request.signal.aborted) return;
        setVideoInfo(info);
        setMode('video');
      } else {
        const ch = await resolveChannel(detected.raw);
        if (request.signal.aborted) return;
        setChannel(ch);
      }
    } catch (err: any) {
      if (!request.signal.aborted) setError(err.message || 'Lookup failed');
    } finally {
      if (requestRef.current === request) { requestRef.current = null; setIsLoading(false); }
    }
  };

  // --- Video brief flow ---
  const applyPreparedVideo = (prepared: YouTubeBrainstormPreparation) => {
    onPrepareBrainstorm(prepared);
    close();
  };

  const handlePrepareBrainstorm = async () => {
    if (!videoInfo || requestRef.current || analysisBlock.current) return;
    const request = new AbortController();
    requestRef.current = request;
    const expectedDraftKey = draftKey;
    const cast = [...selectedPersonIds];
    setError(null);
    setPreparedVideo(null);
    setIsGeneratingBrief(true);
    setBriefStage('cover');
    setBriefElapsed(0);
    // Own the entire preparation, including cover decoding and dependencies
    // that may never settle. Resume checks also cover suspended mobile timers.
    const task = createTaskDeadline(570_000, request.signal, 'Video preparation timed out. Your prompt and people are unchanged. Try again.');
    const startedAt = Date.now();
    const updateProgress = () => {
      task.check();
      if (requestRef.current === request && !task.signal.aborted) setBriefElapsed(Math.floor((Date.now() - startedAt) / 1000));
    };
    const timer = setInterval(updateProgress, 1000);
    window.addEventListener('pageshow', updateProgress);
    document.addEventListener('visibilitychange', updateProgress);
    try {
      const thumbnailData = await waitForTask(downloadThumbnail(videoInfo.thumbnailUrl, { signal: task.signal }), task.signal);
      task.check();
      task.signal.throwIfAborted();
      if (analysisBlock.current) throw new Error(analysisBlock.current);

      const analysis = await waitForTask(analyzeYouTubeVideo(videoInfo, thumbnailData, {
        brainstormNoText,
        signal: task.signal,
        onStage: stage => {
          task.check();
          if (requestRef.current === request && !task.signal.aborted) setBriefStage(stage);
        },
      }), task.signal);
      task.check();
      task.signal.throwIfAborted();
      const prepared: YouTubeBrainstormPreparation = { video: videoInfo, analysis, selectedPersonIds: cast, expectedDraftKey };
      if (analysis.source !== 'video') throw new Error('Video content could not be analyzed. Please try again or choose another public video.');
      if (analysis.warning) setPreparedVideo(prepared);
      else applyPreparedVideo(prepared);
    } catch (err: any) {
      if (!request.signal.aborted) setError(err.message || 'Could not prepare Brainstorm. Try again.');
    } finally {
      task.dispose();
      clearInterval(timer);
      window.removeEventListener('pageshow', updateProgress);
      document.removeEventListener('visibilitychange', updateProgress);
      if (requestRef.current === request) { requestRef.current = null; setIsGeneratingBrief(false); }
    }
  };

  const cancelRequest = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setIsGeneratingBrief(false);
    setIsDownloading(false);
    setError(null);
  };

  // --- Channel flow ---
  const handleLoadTopVideos = async () => {
    if (!channel) return;
    setMode('top');
    setIsLoading(true);
    setError(null);
    setVideos([]);
    setSelectedIds(new Set());
    const request = ++listRequest.current;

    try {
      const vids = await getTopPerformingVideos(channel.uploadsPlaylistId, 10);
      if (listRequest.current !== request) return;
      setVideos(vids);
      // References may have been added while the list loaded; use the current capacity.
      setSelectedIds(new Set(vids.slice(0, maxSelectableRef.current).map((v) => v.id)));
    } catch (err: any) {
      if (listRequest.current === request) setError(err.message || 'Failed to load videos');
    } finally {
      if (listRequest.current === request) setIsLoading(false);
    }
  };

  const handleLoadLatestVideos = async () => {
    if (!channel) return;
    setMode('browse');
    setIsLoading(true);
    setError(null);
    setVideos([]);
    setSelectedIds(new Set());
    const request = ++listRequest.current;

    try {
      const vids = await getLatestVideos(channel.uploadsPlaylistId, 150);
      if (listRequest.current !== request) return;
      setVideos(vids);
    } catch (err: any) {
      if (listRequest.current === request) setError(err.message || 'Failed to load videos');
    } finally {
      if (listRequest.current === request) setIsLoading(false);
    }
  };

  const toggleVideoSelection = useCallback(
    (id: string) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          if (next.size >= 10 || next.size >= remainingSlots) return prev;
          next.add(id);
        }
        return next;
      });
    },
    [remainingSlots]
  );

  const handleConfirm = async () => {
    if (selectedIds.size === 0 || !maxSelectable || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;

    setIsDownloading(true);
    setDownloadProgress(0);
    setDownloadError(null);

    try {
      // Preselected Top videos and retries can exceed the slots left in the draft.
      const selected = videos.filter((v) => selectedIds.has(v.id)).slice(0, maxSelectable);
      const results: ReferenceImage[] = [];
      const failed: string[] = [];
      let done = 0;

      for (const video of selected) {
        try {
          const data = await downloadThumbnail(video.thumbnailUrl, { signal: request.signal });
          if (request.signal.aborted) return;
          results.push({
            id: Math.random().toString(36).substr(2, 9),
            data,
            mimeType: 'image/jpeg',
            isThumbnailStyle: true,
          });
        } catch (err) {
          if (request.signal.aborted) return;
          console.warn(`Failed to download thumbnail for ${video.id}`, err);
          failed.push(video.id);
        }
        done++;
        setDownloadProgress(Math.round((done / selected.length) * 100));
      }

      if (results.length > 0) {
        onAddReferences(results);
      }

      if (failed.length > 0) {
        // Keep the dialog open with only the failed videos selected, so they can be retried.
        // Slots may have been used during the download: re-select only what still fits.
        const retry = failed.slice(0, maxSelectableRef.current);
        setSelectedIds(new Set(retry));
        const summary = `${failed.length} of ${selected.length} thumbnail${selected.length !== 1 ? 's' : ''} could not be downloaded.`;
        setDownloadError(retry.length ? `${summary} Try again.` : `${summary} No reference slots are free to retry.`);
        return;
      }
      setIsOpen(false);
      reset();
    } finally {
      // Closing/reopening may already have started a different operation.
      if (requestRef.current === request) { requestRef.current = null; setIsDownloading(false); }
    }
  };

  const maxSelectable = Math.max(0, Math.min(10, remainingSlots));
  const maxSelectableRef = useRef(maxSelectable);
  maxSelectableRef.current = maxSelectable;
  // Free slots can shrink while the dialog is open (paste, drop, a partial add).
  useEffect(() => {
    setSelectedIds(prev => prev.size > maxSelectable ? new Set([...prev].slice(0, maxSelectable)) : prev);
  }, [maxSelectable]);

  const filteredVideos = useMemo(() => {
    const query = normalizeSearch(browseSearch);
    return query ? videos.filter(video => normalizeSearch(video.title).includes(query)) : videos;
  }, [browseSearch, videos]);

  // Updating the progress bar must not rebuild up to 150 episodes.
  const rows = useMemo(() => filteredVideos.map(video => {
    const selected = selectedIds.has(video.id);
    return (
      <button
        key={video.id}
        type="button"
        onClick={() => toggleVideoSelection(video.id)}
        aria-pressed={selected}
        disabled={isDownloading || (!selected && selectedIds.size >= maxSelectable)}
        className="pr-choice grid w-full grid-cols-[34%_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-[var(--pr-line)] bg-white/[0.025] p-2 text-left transition-colors enabled:hover:border-royal-300/50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="relative">
          <VideoCover video={video} />
          <span className={`absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border ${selected ? 'border-royal-300 bg-royal-600 text-white' : 'border-white/60 bg-black/50'}`}>
            {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          </span>
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-medium leading-snug sm:text-sm">{video.title}</span>
          <VideoStats video={video} />
        </span>
      </button>
    );
  }), [filteredVideos, selectedIds, maxSelectable, isDownloading, toggleVideoSelection]);

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          if (isOpen) close();
          else { reset(); setSelectedPersonIds(people.map(group => group.id)); setIsOpen(true); }
        }}
        className="pr-add"
        title="YouTube Channel or Video"
      >
        <Youtube className="h-[18px] w-[18px]" aria-hidden="true" />
        <span>YT</span>
      </button>

      {shown && createPortal(
        <div
          ref={overlayRef}
          className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden overscroll-none bg-[#030817]/70 pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] pt-[max(12px,env(safe-area-inset-top))]"
          onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) close(); }}
        >
          <div
            ref={dropdownRef}
            role="dialog"
            aria-modal="true"
            aria-label={mode === 'video' ? 'YouTube video brief' : 'YouTube reference'}
            tabIndex={-1}
            className="pr-popover custom-scrollbar flex max-h-[min(100%,46rem)] w-full min-w-0 max-w-[33rem] flex-col overflow-y-auto overscroll-contain text-[var(--pr-text)] [overflow-wrap:anywhere]"
          >
            <div className="flex shrink-0 items-center gap-3 border-b border-[var(--pr-line)] px-4 py-3 sm:px-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-royal-500/20 text-royal-300 ring-1 ring-inset ring-royal-300/25">
                <Youtube className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="pr-title min-w-0 flex-1 text-lg leading-tight sm:text-xl">
                {mode === 'video' ? 'Video → Brainstorm' : 'YouTube Ref'}
              </h2>
              <button type="button" onClick={close} aria-label="Close YouTube reference" className="pr-icon flex h-10 w-10 shrink-0 items-center justify-center">
                <X className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>

            <div ref={contentRef} className="custom-scrollbar min-h-24 space-y-4 overflow-y-auto p-4 sm:p-5">
              {!configured ? (
                <div role="status" className="pr-empty p-5 text-center">
                  <AlertCircle className="mx-auto mb-3 h-7 w-7 text-amber-300" aria-hidden="true" />
                  {availability === 'missing' ? <>
                    <p className="text-sm font-medium">YouTube API key not configured</p>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--pr-muted)]">
                      Set <code className="text-royal-300">YOUTUBE_API_KEY</code> in your server environment
                    </p>
                  </> : <>
                    <p className="text-sm font-medium">YouTube could not be reached</p>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--pr-muted)]">Check your connection or sign in again, then retry.</p>
                    <button type="button" onClick={() => { setAvailability('checking'); void checkAvailability(); }} className={`${secondaryStyle} mt-4`}>
                      {availability === 'checking' ? 'Checking…' : 'Retry'}
                    </button>
                  </>}
                </div>
              ) : (
                <>
                  {mode === 'input' && !channel && (
                    <div className="space-y-3">
                      <label className="pr-label block" htmlFor="youtube-reference-url">YouTube Channel or Video</label>
                      <div className="flex items-stretch gap-2">
                        <input
                          id="youtube-reference-url"
                          data-yt-entry
                          type="text"
                          value={inputUrl}
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          enterKeyHint="search"
                          aria-invalid={!!error}
                          onChange={event => { reset(); setInputUrl(event.target.value); }}
                          onKeyDown={submitOnEnter(handleLookup)}
                          placeholder="@handle, channel URL, or video URL"
                          className="pr-field min-w-0 flex-1 px-3 py-3 text-base sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleLookup}
                          aria-label="Look up YouTube link"
                          aria-busy={isLoading}
                          disabled={isLoading || !inputUrl.trim()}
                          className="pr-primary flex min-h-12 w-12 shrink-0 items-center justify-center disabled:opacity-50"
                        >
                          {isLoading ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" /> : <Search className="h-5 w-5" />}
                        </button>
                      </div>
                      {error && <p role="alert" className={alertStyle}>{error}</p>}
                      <p className="text-[13px] leading-relaxed text-[var(--pr-muted)]">
                        Add your people from Saved References, then paste a <strong className="font-medium text-royal-200">video</strong> to prepare thumbnail ideas. No brief needed. Channel links still let you browse covers.
                      </p>
                    </div>
                  )}

                  {mode === 'video' && videoInfo && (
                    <>
                      <div className="space-y-3 rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)] p-3">
                        <div className="grid items-start gap-3 min-[420px]:grid-cols-[38%_minmax(0,1fr)]">
                          <VideoCover video={videoInfo} />
                          <div className="min-w-0">
                            <h3 tabIndex={-1} data-yt-entry className="text-sm font-semibold leading-snug">{videoInfo.title}</h3>
                            <p className="mt-1 text-[13px] text-royal-300">{videoInfo.channelTitle}</p>
                            <VideoStats video={videoInfo} />
                          </div>
                        </div>
                        <button type="button" onClick={() => reset()} className={secondaryStyle}>Use a different URL</button>
                      </div>

                      <section className="space-y-2">
                        <h3 className="pr-label">People in each thumbnail</h3>
                        {people.length ? (
                          <div className="grid gap-2 min-[460px]:grid-cols-2">
                            {people.map(group => {
                              const included = selectedPersonIds.includes(group.id);
                              return (
                                <button
                                  key={group.id}
                                  type="button"
                                  aria-label={`Include ${group.label}`}
                                  aria-pressed={included}
                                  disabled={isGeneratingBrief || !!analysisDisabledReason}
                                  onClick={() => {
                                    const ids = included ? selectedPersonIds.filter(id => id !== group.id) : [...selectedPersonIds, group.id];
                                    setSelectedPersonIds(ids);
                                    setPreparedVideo(previous => previous ? { ...previous, selectedPersonIds: ids } : null);
                                  }}
                                  className="pr-choice flex min-h-11 min-w-0 items-center gap-2 rounded-2xl border border-[var(--pr-line)] bg-white/[0.035] p-2.5 text-left text-sm enabled:hover:border-royal-300/50 disabled:opacity-60"
                                >
                                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${included ? 'border-royal-300 bg-royal-600 text-white' : 'border-royal-300/40'}`}>
                                    {included && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                                  </span>
                                  <span className="min-w-0 flex-1 font-medium">{group.label}</span>
                                  <span className="text-xs text-[var(--pr-muted)]">{getCountLabel(group.images.length, 'photo', 'photos')}</span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-[13px] leading-relaxed text-[var(--pr-muted)]">Add saved people or assign reference photos for consistent faces. You can also prepare ideas without selected people.</p>
                        )}
                      </section>
                      {onBrainstormNoTextChange && <BrainstormTextToggle noText={brainstormNoText} onChange={onBrainstormNoTextChange} />}

                      <div className="space-y-3 border-t border-[var(--pr-line)] pt-4">
                        {error && <p role="alert" data-yt-feedback tabIndex={-1} className={alertStyle}>{error}</p>}
                        {!isGeneratingBrief && analysisDisabledReason && (
                          <p role="status" className="rounded-2xl border border-amber-300/25 bg-amber-400/10 p-3 text-sm text-amber-200">{analysisDisabledReason}</p>
                        )}
                        {preparedVideo ? (
                          <>
                            <div role="alert" data-yt-feedback tabIndex={-1} className="rounded-2xl border border-amber-300/25 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-200">
                              {preparedVideo.analysis.warning}
                            </div>
                            <label className="pr-label block" htmlFor="youtube-video-brief">Video brief</label>
                            <textarea id="youtube-video-brief" aria-label="Video brief" rows={6}
                              value={preparedVideo.analysis.brief}
                              onChange={event => setPreparedVideo({ ...preparedVideo, analysis: { ...preparedVideo.analysis, brief: event.target.value } })}
                              className="pr-field block w-full resize-y px-3 py-2.5 text-base leading-relaxed sm:text-sm" />
                            <label className="pr-label block" htmlFor="youtube-thumbnail-promise">Primary thumbnail promise</label>
                            <textarea id="youtube-thumbnail-promise" aria-label="Primary thumbnail promise" rows={3}
                              value={preparedVideo.analysis.premise || ''}
                              onChange={event => setPreparedVideo({ ...preparedVideo, analysis: { ...preparedVideo.analysis, premise: event.target.value } })}
                              className="pr-field block w-full resize-y px-3 py-2.5 text-base leading-relaxed sm:text-sm" />
                            <p className="text-xs leading-relaxed text-[var(--pr-muted)]">Only this promise goes into the creative brief. Keep the necessary verified prices, ratings and units here.</p>
                            <button type="button" onClick={() => { try { applyPreparedVideo(preparedVideo); } catch (err) { setError(err instanceof Error ? err.message : 'Could not use this brief.'); } }}
                              disabled={!preparedVideo.analysis.brief.trim() || !preparedVideo.analysis.premise?.trim()}
                              className={actionStyle}>
                              Use analyzed brief
                            </button>
                            <button type="button" disabled={!!analysisDisabledReason} onClick={handlePrepareBrainstorm} className={`${secondaryStyle} w-full`}>Try video analysis again</button>
                          </>
                        ) : isGeneratingBrief ? (
                          <div data-yt-feedback tabIndex={-1} className="space-y-3 rounded-2xl border border-royal-300/25 bg-royal-500/10 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button type="button" disabled className="inline-flex min-w-0 items-center gap-2 text-left text-sm font-medium text-royal-200">
                                <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />
                                <span role="status">{BRIEF_STAGE_LABELS[briefStage]}</span>
                              </button>
                              <span role="timer" aria-label="Elapsed preparation time" className="pr-chip shrink-0 px-2.5 py-1 font-mono text-xs tabular-nums">{Math.floor(briefElapsed / 60)}:{String(briefElapsed % 60).padStart(2, '0')}</span>
                            </div>
                            <button type="button" onClick={cancelRequest} className={`${secondaryStyle} w-full`}>Cancel preparation</button>
                          </div>
                        ) : (
                          <button type="button" data-yt-feedback onClick={handlePrepareBrainstorm} disabled={!!analysisDisabledReason} className={actionStyle}>
                            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                            Analyze full video
                          </button>
                        )}
                        <p className="text-xs leading-relaxed text-[var(--pr-muted)]">
                          {isGeneratingBrief
                            ? briefElapsed >= 30
                              ? 'Full-video analysis can take a few minutes. Cancel stops waiting and keeps your video and people selected.'
                              : 'Preparing a brief from the full video and its original cover. Your current prompt stays unchanged until it is ready.'
                            : 'Brainstorm receives the title, primary promise and selected people. The original cover is used for analysis only. Older series covers can be added separately as optional style references. Video analysis is billed separately.'}
                        </p>
                      </div>
                    </>
                  )}

                  {channel && mode !== 'video' && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      {channel.thumbnailUrl && <img src={channel.thumbnailUrl} className="h-10 w-10 shrink-0 rounded-full bg-[var(--pr-field)] ring-1 ring-white/15" alt="" />}
                      <h3 tabIndex={-1} data-yt-entry className="min-w-0 flex-1 text-base font-semibold leading-tight">{channel.title}</h3>
                      <button type="button" onClick={() => reset()} className={secondaryStyle}>Change</button>
                    </div>
                  )}

                  {channel && mode === 'input' && (
                    <div className="space-y-2.5">
                      <button type="button" onClick={handleLoadTopVideos} className={routeStyle}>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-royal-600/30 text-royal-200">
                          <TrendingUp className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">Top Performing</span>
                          <span className="mt-1 block text-xs leading-relaxed text-[var(--pr-muted)]">Auto-grab top 10 most-viewed from last year (long-form)</span>
                        </span>
                      </button>
                      <button type="button" onClick={handleLoadLatestVideos} className={routeStyle}>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-royal-300/15 text-royal-200">
                          <Clock className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">Browse &amp; Pick</span>
                          <span className="mt-1 block text-xs leading-relaxed text-[var(--pr-muted)]">Choose videos manually (latest first, up to {maxSelectable})</span>
                        </span>
                      </button>
                    </div>
                  )}

                  {(mode === 'top' || mode === 'browse') && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pr-line)] pt-3">
                        <h3 className="pr-label">{mode === 'top' ? 'Top Performing' : 'Latest Videos'}{!isLoading && !error && ` (${filteredVideos.length})`}</h3>
                        {!!videos.length && <span role="status" className="pr-chip px-2.5 py-1 text-xs tabular-nums">{selectedIds.size}/{maxSelectable} selected</span>}
                        <button type="button" onClick={() => reset(channel)} className="min-h-9 px-1 text-xs font-medium text-royal-300 hover:text-white">Go back</button>
                      </div>
                      {isLoading ? (
                        <div role="status" className="pr-empty p-5 text-center">
                          <Loader2 className="mx-auto mb-3 h-6 w-6 text-royal-300 motion-safe:animate-spin" aria-hidden="true" />
                          <p className="text-sm font-medium">{mode === 'top' ? 'Finding top performing videos...' : 'Loading videos...'}</p>
                          <p className="mt-1 text-xs text-[var(--pr-muted)]">This may take a few seconds</p>
                        </div>
                      ) : !videos.length ? (
                        error ? (
                          <div className="space-y-3">
                            <p role="alert" data-yt-feedback tabIndex={-1} className={alertStyle}>{error}</p>
                            <button type="button" className={secondaryStyle} onClick={mode === 'top' ? handleLoadTopVideos : handleLoadLatestVideos}>Try again</button>
                          </div>
                        ) : (
                          <p role="status" className="pr-empty p-5 text-center text-sm text-[var(--pr-muted)]">
                            {mode === 'top' ? 'No videos longer than 4 minutes in the last year.' : 'No videos longer than 4 minutes found.'}
                          </p>
                        )
                      ) : (
                        <>
                          {mode === 'browse' && (
                            <label className="pr-field flex min-h-11 items-center gap-2 px-3 py-2 focus-within:ring-2 focus-within:ring-[var(--pr-focus)]">
                              <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-300" />
                              <input
                                type="text"
                                value={browseSearch}
                                onChange={event => setBrowseSearch(event.target.value)}
                                placeholder="Search by title..."
                                aria-label="Search by title..."
                                className="min-w-0 flex-1 bg-transparent text-base placeholder:text-[var(--pr-muted)] sm:text-sm"
                              />
                            </label>
                          )}
                          {!maxSelectable && <p role="status" className="text-sm text-amber-200">No reference slots are free.</p>}
                          {rows.length ? (
                            <div className="space-y-2" onKeyDown={event => {
                              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                              if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                              const choices = event.currentTarget.querySelectorAll('button:enabled') as NodeListOf<HTMLButtonElement>;
                              const current = Array.prototype.indexOf.call(choices, event.target);
                              if (current < 0) return;
                              event.preventDefault();
                              const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1);
                              choices[next]?.focus();
                            }}>
                              {rows}
                            </div>
                          ) : (
                            <p role="status" className="pr-empty p-5 text-center text-sm text-[var(--pr-muted)]">No matches found</p>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {configured && !isLoading && videos.length > 0 && (
              <div className="shrink-0 space-y-3 border-t border-[var(--pr-line)] bg-royal-950/30 p-3 sm:px-5 sm:py-4">
                {downloadError && !isDownloading && <p role="alert" data-yt-feedback tabIndex={-1} className={alertStyle}>{downloadError}</p>}
                {isDownloading ? (
                  <div data-yt-feedback tabIndex={-1} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span role="status" className="text-xs tabular-nums text-[var(--pr-muted)]">Downloading thumbnails... {downloadProgress}%</span>
                      <button type="button" onClick={cancelRequest} className={secondaryStyle}>Cancel download</button>
                    </div>
                    <div role="progressbar" aria-label="Downloading thumbnails" aria-valuenow={downloadProgress} className="h-1.5 overflow-hidden rounded-full bg-[var(--pr-field)]">
                      <div className="h-full rounded-full bg-royal-400 motion-safe:transition-[width]" style={{ width: `${downloadProgress}%` }} />
                    </div>
                  </div>
                ) : (
                  <button type="button" data-yt-feedback onClick={handleConfirm} disabled={!selectedIds.size || !maxSelectable} className={actionStyle}>
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Add {selectedIds.size} Thumbnail{selectedIds.size !== 1 ? 's' : ''} as References</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
