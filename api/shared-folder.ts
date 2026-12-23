import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash } from 'node:crypto';
import { createServiceRoleClient } from './_lib/auth.js';

const URL_LIFETIME_SECONDS = 60;
const PAGE_SIZE = 48;
const MAX_OFFSET = 1_000_000;
type SharedRow = { id: string; storagePath: string; thumbnailPath: string | null };

const unavailableLink = (res: VercelResponse) =>
  res.status(404).json({ error: 'This share link is unavailable or expired.' });

/** Intentional public capability endpoint. Never accepts a caller-supplied storage path/URL. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const { token, offset = 0, mediaId } = req.body || {};
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return unavailableLink(res);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_OFFSET
    || (mediaId !== undefined && (typeof mediaId !== 'string' || !mediaId.length || mediaId.length > 128))) {
    return res.status(400).json({ error: 'Invalid request' });
  }
  try {
    const db = createServiceRoleClient();
    if (!db) return res.status(503).json({ error: 'Shared folder is temporarily unavailable.' });
    const { data, error } = await db.rpc('resolve_folder_share', {
      p_token_hash: createHash('sha256').update(token).digest('hex'),
      p_offset: mediaId ? 0 : offset, p_media_id: mediaId || null,
    });
    if (error) throw error;
    if (!data) return unavailableLink(res);
    const expiresAt = Date.parse(data.expiresAt);
    const ttl = Math.min(URL_LIFETIME_SECONDS, Math.floor((expiresAt - Date.now()) / 1000));
    if (!Number.isFinite(ttl) || ttl < 1) return unavailableLink(res);
    if (data.images.length === 0) {
      if (mediaId) return res.status(404).json({ error: 'This image is no longer available in the shared folder.' });
      return res.status(200).json({ name: data.name, images: [], nextOffset: null });
    }

    // End the penultimate page at the resolver's last legal offset, without skipping or repeating images.
    let limit = mediaId ? 1 : PAGE_SIZE;
    let nextOffset: number | null = null;
    if (!mediaId && data.images.length > PAGE_SIZE && offset < MAX_OFFSET) {
      limit = Math.min(PAGE_SIZE, MAX_OFFSET - offset);
      nextOffset = offset + limit;
    }
    const rows: SharedRow[] = data.images.length > limit ? data.images.slice(0, limit) : data.images;
    // Only paths that passed the database's current folder + trusted storage ownership checks.
    const paths = rows.map(row => mediaId ? row.storagePath : row.thumbnailPath || row.storagePath);
    const signed = await db.storage.from('media').createSignedUrls([...new Set(paths)], ttl);
    if (Date.now() >= expiresAt) return unavailableLink(res);
    if (signed.error || !signed.data) throw new Error('Media unavailable');
    const urls = new Map<string, string>();
    for (const entry of signed.data) {
      if (entry.error || !entry.path || !entry.signedUrl) throw new Error('Media unavailable');
      // The page shows an SVG through <img>, which never runs scripts. Opened
      // directly it downloads, so it is not rendered as a document either.
      urls.set(entry.path, entry.path.endsWith('.svg') ? `${entry.signedUrl}&download=` : entry.signedUrl);
    }
    // Allowlist the public response. Do not spread private database rows into it.
    const images = rows.map((row, index) => {
      const url = urls.get(paths[index]);
      if (!url) throw new Error('Media unavailable');
      return { id: row.id, url };
    });
    return res.status(200).json({ name: data.name, images, nextOffset });
  } catch {
    return res.status(503).json({ error: 'Shared folder is temporarily unavailable. Please try again.' });
  }
}
