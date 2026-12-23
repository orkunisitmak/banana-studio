import { supabase } from './authService';
import { createTaskDeadline, waitForTask } from '../lib/shared/asyncTask';

const YOUTUBE_PROXY_ENDPOINT = '/api/youtube';
const YOUTUBE_STATUS_ENDPOINT = '/api/youtube-status';

// --- Types ---

export interface YouTubeVideo {
  id: string;
  title: string;
  publishedAt: string;
  thumbnailUrl: string;
  viewCount: number;
  durationSeconds: number;
}

export interface YouTubeVideoInfo {
  id: string;
  title: string;
  description: string;
  tags: string[];
  channelTitle: string;
  publishedAt: string;
  thumbnailUrl: string;
  viewCount: number;
  durationSeconds: number;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  thumbnailUrl: string;
  uploadsPlaylistId: string;
}

export type InputType = { kind: 'video'; videoId: string } | { kind: 'channel'; raw: string } | null;

// --- Helpers ---

const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;
// Handles may use letters and digits of any script, plus _ - . and the middle dot.
const CHANNEL_NAME = /^[\p{L}\p{M}\p{N}_.·-]+$/u;
type ParsedInput = { type: 'video' | 'handle' | 'channelId' | 'username'; value: string };

const parseVideo = (id: string | undefined): ParsedInput | null =>
  id && VIDEO_ID.test(id) ? { type: 'video', value: id } : null;

const parseInput = (input: string): ParsedInput | null => {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Known YouTube hostnames are URLs, even without a scheme or path.
  const name = trimmed.replace(/^@/, '');
  if (CHANNEL_NAME.test(name) && (name !== trimmed || !/(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(name)))
    return { type: 'handle', value: `@${name}` };

  // URL silently removes embedded tabs/newlines and treats backslashes as path separators.
  if (/[\t\r\n\\]/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch { return null; }
  if (url.username || url.password || url.port) return null;

  const { hostname, pathname: p } = url;
  if (hostname === 'youtu.be' || hostname === 'www.youtu.be')
    return parseVideo(p.match(/^\/([^/]+)\/?$/)?.[1]);
  if (hostname === 'youtube-nocookie.com' || hostname === 'www.youtube-nocookie.com')
    return parseVideo(p.match(/^\/embed\/([^/]+)\/?$/)?.[1]);
  if (!/^(?:(?:www|m|music|gaming)\.)?youtube\.com$/.test(hostname)) return null;

  if (/^\/watch\/?$/.test(p)) {
    const ids = url.searchParams.getAll('v');
    return ids.length === 1 ? parseVideo(ids[0]) : null;
  }
  const video = p.match(/^\/(?:shorts|live|embed|v)\/([^/]+)\/?$/);
  if (video) return parseVideo(video[1]);

  // Browsers copy non-ASCII handles percent-encoded; the API expects the handle itself.
  const decode = (segment: string) => { try { return decodeURIComponent(segment); } catch { return segment; } };

  const handle = p.match(/^\/@([^/]+)/);
  if (handle) return { type: 'handle', value: `@${decode(handle[1])}` };

  const channel = p.match(/^\/channel\/(UC[a-zA-Z0-9_-]{22})(?:\/|$)/);
  if (channel) return { type: 'channelId', value: channel[1] };

  const user = p.match(/^\/(c|user)\/([^/]+)/);
  if (user) return { type: 'username', value: decode(user[2]) };

  // Incomplete routes must not fall through to a channel search for e.g. @embed.
  const custom = decode(p.match(/^\/([^/]+)\/?$/)?.[1] ?? '');
  if (CHANNEL_NAME.test(custom) && !['watch', 'feed', 'playlist', 'shorts', 'live', 'embed', 'v', 'channel', 'c', 'user', 'results'].includes(custom))
    return { type: 'handle', value: `@${custom}` };

  return null;
};

/** Detect whether the user typed a video URL or a channel reference. */
export const detectInputType = (input: string): InputType => {
  const parsed = parseInput(input);
  if (!parsed) return null;
  return parsed.type === 'video' ? { kind: 'video', videoId: parsed.value } : { kind: 'channel', raw: input };
};

// YouTube writes videos of a day or longer as P#DT#H#M#S (ISO 8601), and live streams as P0D.
const parseDuration = (iso: string): number => {
  const m = iso.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  return (
    parseInt(m[1] || '0') * 604800 +
    parseInt(m[2] || '0') * 86400 +
    parseInt(m[3] || '0') * 3600 +
    parseInt(m[4] || '0') * 60 +
    parseInt(m[5] || '0')
  );
};

const apiFetch = async (
  endpoint: string,
  params: Record<string, string>,
  options: { signal?: AbortSignal } = {},
): Promise<any> => {
  const task = createTaskDeadline(20_000, options.signal, 'YouTube lookup timed out. Please try again.');
  try {
    task.signal.throwIfAborted();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const { data } = await waitForTask(supabase.auth.getSession(), task.signal);
      const token = data?.session?.access_token;
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch { /* unauthenticated request will be rejected by the server */ }
    task.signal.throwIfAborted();

    const res = await waitForTask(fetch(YOUTUBE_PROXY_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint, params }),
      signal: task.signal,
    }), task.signal);

    let data: any;
    try {
      data = await waitForTask(res.json(), task.signal);
    } catch {
      task.signal.throwIfAborted();
      throw new Error(`YouTube proxy returned non-JSON response (${res.status})`);
    }

    if (!res.ok || data?.error) {
      throw new Error(data?.error || `YouTube API error (${res.status})`);
    }
    return data;
  } finally { task.dispose(); }
};

// --- Public API ---

/** Rejects without a valid answer (offline, no session): that says nothing about the server's API key. */
export const isYouTubeConfigured = async (): Promise<boolean> => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sign in to use YouTube.');
  const res = await fetch(YOUTUBE_STATUS_ENDPOINT, { cache: 'no-store', headers: { Authorization: `Bearer ${session.access_token}` } });
  const configured = res.ok ? (await res.json())?.configured : undefined;
  if (typeof configured !== 'boolean') throw new Error(`YouTube status is unavailable (${res.status})`);
  return configured;
};

export const resolveChannel = async (input: string): Promise<YouTubeChannel> => {
  const parsed = parseInput(input);
  if (!parsed || parsed.type === 'video') throw new Error('Invalid channel URL or handle');

  let data: any;

  if (parsed.type === 'channelId') {
    data = await apiFetch('channels', { part: 'snippet,contentDetails', id: parsed.value });
  } else if (parsed.type === 'handle') {
    data = await apiFetch('channels', { part: 'snippet,contentDetails', forHandle: parsed.value });
  } else {
    data = await apiFetch('channels', { part: 'snippet,contentDetails', forUsername: parsed.value });
  }

  if (!data.items?.length) {
    // A channel ID is exact: never substitute a search match for it. This also
    // stops the search result's own ID lookup from searching again.
    if (parsed.type === 'channelId') throw new Error('Channel not found');
    // Fallback: search for the channel (costs 100 quota units)
    const search = await apiFetch('search', {
      part: 'snippet',
      q: parsed.value.replace('@', ''),
      type: 'channel',
      maxResults: '1',
    });
    if (!search.items?.length) throw new Error('Channel not found');
    return resolveChannel(`https://youtube.com/channel/${search.items[0].snippet.channelId}`);
  }

  const ch = data.items[0];
  return {
    id: ch.id,
    title: ch.snippet.title,
    thumbnailUrl: ch.snippet.thumbnails?.default?.url || '',
    uploadsPlaylistId: ch.contentDetails?.relatedPlaylists?.uploads || '',
  };
};

/**
 * Fetch full metadata for a single video (title, description, tags, thumbnail).
 * Costs 2 API quota units (1 for videos.list).
 */
export const getVideoInfo = async (videoId: string, options: { signal?: AbortSignal } = {}): Promise<YouTubeVideoInfo> => {
  if (!VIDEO_ID.test(videoId)) throw new Error('Invalid YouTube video ID');
  const data = await apiFetch('videos', {
    part: 'snippet,contentDetails,statistics',
    id: videoId,
  }, options);

  if (!data.items?.length) throw new Error('Video not found');

  const v = data.items[0];
  return {
    id: v.id,
    title: v.snippet.title,
    description: v.snippet.description || '',
    tags: v.snippet.tags || [],
    channelTitle: v.snippet.channelTitle || '',
    publishedAt: v.snippet.publishedAt,
    thumbnailUrl:
      v.snippet.thumbnails?.maxres?.url ||
      v.snippet.thumbnails?.standard?.url ||
      v.snippet.thumbnails?.high?.url ||
      v.snippet.thumbnails?.medium?.url ||
      '',
    viewCount: parseInt(v.statistics?.viewCount || '0'),
    durationSeconds: parseDuration(v.contentDetails?.duration || ''),
  };
};

const fetchPlaylistPage = async (
  playlistId: string,
  maxResults: number,
  pageToken?: string
): Promise<{ videoIds: string[]; nextPageToken?: string }> => {
  const params: Record<string, string> = {
    part: 'contentDetails',
    playlistId,
    maxResults: String(maxResults),
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await apiFetch('playlistItems', params);
  return {
    videoIds: (data.items || []).map((i: any) => i.contentDetails.videoId),
    nextPageToken: data.nextPageToken,
  };
};

const fetchVideoDetails = async (ids: string[]): Promise<YouTubeVideo[]> => {
  if (!ids.length) return [];
  const videos: YouTubeVideo[] = [];

  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await apiFetch('videos', {
      part: 'snippet,contentDetails,statistics',
      id: chunk.join(','),
    });

    for (const v of data.items || []) {
      videos.push({
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        thumbnailUrl:
          v.snippet.thumbnails?.maxres?.url ||
          v.snippet.thumbnails?.standard?.url ||
          v.snippet.thumbnails?.high?.url ||
          v.snippet.thumbnails?.medium?.url ||
          '',
        viewCount: parseInt(v.statistics?.viewCount || '0'),
        durationSeconds: parseDuration(v.contentDetails?.duration || ''),
      });
    }
  }

  return videos;
};

/**
 * Top performing long-form videos from the last 365 days, sorted by views.
 * Reads uploads back to the one-year cutoff, 2 API quota units per 50 uploads (channels already resolved by caller).
 */
export const getTopPerformingVideos = async (
  uploadsPlaylistId: string,
  count: number = 10
): Promise<YouTubeVideo[]> => {
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 1);

  const videos: YouTubeVideo[] = [];
  let token: string | undefined;
  const MAX_PAGES = 40;

  // The uploads playlist is newest first, so stop at the first page that reaches past the cutoff.
  for (let page = 0; page < MAX_PAGES; page++) {
    const { videoIds, nextPageToken } = await fetchPlaylistPage(uploadsPlaylistId, 50, token);
    if (videoIds.length === 0) break;
    const details = await fetchVideoDetails(videoIds);
    videos.push(...details);
    token = nextPageToken;
    if (!token || details.some((v) => new Date(v.publishedAt) < cutoff)) break;
  }

  return videos
    .filter((v) => v.durationSeconds > 240 && new Date(v.publishedAt) >= cutoff)
    .sort((a, b) => b.viewCount - a.viewCount)
    .slice(0, count);
};

/**
 * Latest long-form videos sorted newest-first (for manual browsing/selection).
 * Fetches enough from the playlist to return `count` videos after filtering out Shorts.
 */
export const getLatestVideos = async (
  uploadsPlaylistId: string,
  count: number = 50
): Promise<YouTubeVideo[]> => {
  const longForm: YouTubeVideo[] = [];
  let token: string | undefined;
  const MAX_PAGES = 10;

  for (let page = 0; page < MAX_PAGES && longForm.length < count; page++) {
    const { videoIds, nextPageToken } = await fetchPlaylistPage(uploadsPlaylistId, 50, token);
    if (videoIds.length === 0) break;

    const details = await fetchVideoDetails(videoIds);
    for (const v of details) {
      if (v.durationSeconds > 240) longForm.push(v);
      if (longForm.length >= count) break;
    }

    token = nextPageToken;
    if (!token) break;
  }

  return longForm;
};

export const downloadThumbnail = async (url: string, options: { signal?: AbortSignal } = {}): Promise<string> => {
  const task = createTaskDeadline(20_000, options.signal, 'Thumbnail download timed out. Please try again.');
  try {
    task.signal.throwIfAborted();
    // Try fetch first (works when CORS headers are present)
    try {
      const res = await waitForTask(fetch(url, { signal: task.signal }), task.signal);
      if (!res.ok) throw new Error(`Thumbnail download failed (${res.status})`);
      const blob = await waitForTask(res.blob(), task.signal);
      if (!blob.size || !/^image\/(?:jpeg|png|webp)$/i.test(blob.type)) throw new Error('Thumbnail response was not an image');
      return await waitForTask(new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        const abort = () => reader.abort();
        const cleanup = () => task.signal.removeEventListener('abort', abort);
        task.signal.addEventListener('abort', abort, { once: true });
        reader.onloadend = cleanup;
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.onabort = () => reject(task.signal.reason || new DOMException('Cancelled', 'AbortError'));
        reader.readAsDataURL(blob);
      }), task.signal);
    } catch {
      task.signal.throwIfAborted();
      // Fallback: img + canvas
      return await waitForTask(new Promise<string>((resolve, reject) => {
        const img = new Image();
        const cleanup = () => {
          task.signal.removeEventListener('abort', abort);
          img.onload = null;
          img.onerror = null;
        };
        const abort = () => { cleanup(); img.src = ''; reject(task.signal.reason); };
        task.signal.addEventListener('abort', abort, { once: true });
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          cleanup();
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext('2d');
          if (!ctx) { reject(new Error('Canvas failed')); return; }
          ctx.drawImage(img, 0, 0);
          try { resolve(c.toDataURL('image/jpeg', 0.92)); }
          catch { reject(new Error('CORS blocked thumbnail download')); }
        };
        img.onerror = () => { cleanup(); reject(new Error('Failed to load thumbnail')); };
        img.src = url;
      }), task.signal);
    }
  } finally { task.dispose(); }
};

// --- Formatters ---

export const formatViewCount = (n: number): string => {
  // Each unit starts where toFixed(1) would round the smaller one up to 1000.0.
  if (n >= 999_950_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
};

export const formatDuration = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};
