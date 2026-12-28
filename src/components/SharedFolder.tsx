import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getGalleryCardStyle } from './galleryPresentation';
import { readSharedFolderPage, SharedFolderAccessError, type SharedFolderImage as SharedImage, type SharedFolderPage as SharedPage } from '../lib/gallery/folderShareResponse';

export function SharedFolder() {
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [page, setPage] = useState<SharedPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The link does not carry image sizes; most are 16:9, and each card takes its own shape once its image loads.
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<SharedImage | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const changed = () => {
      const next = window.location.hash.slice(1);
      if (next === token) return;
      controller.current?.abort();
      setPage(null); setSelected(null); setOpening(null); setError('');
      setToken(next);
    };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, [token]);
  const request = useCallback(async (args: { offset?: number; mediaId?: string }, signal?: AbortSignal): Promise<SharedPage> => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new SharedFolderAccessError('link');
    const response = await fetch('/api/shared-folder', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, ...args }), credentials: 'omit', cache: 'no-store', signal,
    });
    return readSharedFolderPage(response, args);
  }, [token]);
  const failed = useCallback((error: unknown, mediaId?: string) => {
    setError(error instanceof Error ? error.message : 'Unable to load images.');
    // Keep the current page for a transient failure, never for a revoked or expired link.
    if (!(error instanceof SharedFolderAccessError)) return;
    if (error.kind === 'link') setPage(null);
    else if (mediaId) setPage(previous => previous && ({
      ...previous,
      images: previous.images.filter(image => image.id !== mediaId),
      // Removing a row before the cursor shifts the next page back by one.
      nextOffset: previous.nextOffset === null ? null : previous.nextOffset - 1,
    }));
  }, []);
  const load = useCallback(async (offset = 0) => {
    controller.current?.abort();
    const operation = new AbortController(); controller.current = operation;
    nextFocus.current = offset ? grid.current?.childElementCount ?? null : null;
    setBusy(true); setError(''); setOpening(null); setSelected(null);
    try {
      const result = await request({ offset }, operation.signal);
      if (operation.signal.aborted) return;
      setPage(previous => {
        if (!offset || !previous) return result;
        const seen = new Set(previous.images.map(image => image.id));
        return { ...result, images: [...previous.images, ...result.images.filter(image => !seen.has(image.id))] };
      });
    } catch (error) {
      if (!operation.signal.aborted) failed(error);
    } finally { if (!operation.signal.aborted) setBusy(false); }
  }, [request, failed]);
  useEffect(() => {
    void load(); return () => controller.current?.abort();
  }, [load]);
  useEffect(() => {
    if (busy || nextFocus.current === null) return;
    const firstAdded = grid.current?.children[nextFocus.current];
    nextFocus.current = null;
    if (firstAdded instanceof HTMLButtonElement) firstAdded.focus();
  }, [busy, page]);
  useEffect(() => { if (selected) dialog.current?.showModal(); }, [selected]);
  const closePreview = () => {
    dialog.current?.close();
    setSelected(null);
  };
  const open = async (id: string) => {
    if (busy || opening) return;
    const operation = controller.current;
    setOpening(id); setError(''); setPreviewFailed(false);
    try {
      const result = await request({ mediaId: id }, operation?.signal);
      if (!operation?.signal.aborted) setSelected(result.images[0]);
    } catch (error) {
      if (!operation?.signal.aborted) failed(error, id);
    } finally { if (!operation?.signal.aborted) setOpening(null); }
  };
  return <main className="pr-shell shared-shell">
    <div className="shared-wrap">
      <header className="shared-header">
        <span className="shared-brand">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M27 3l-3 1 1 4C22 17 15 23 5 24l-2 2c11 6 27-3 25-18Z" />
            <path d="M5 26c10 1 19-6 22-16" />
          </svg>
          <span><span>ORK DIGITAL</span> BANANA</span>
        </span>
        <span className="shared-identity">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8" />
          </svg>
          Shared link
        </span>
        <button className="pr-secondary shared-action shared-refresh" aria-label="Refresh" title="Refresh" onClick={() => void load()} disabled={busy}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4M20 15a8.5 8.5 0 0 1-14 3l-3-4" />
          </svg>
          <span>Refresh</span>
        </button>
      </header>

      <div className="shared-heading">
        <div className="shared-title">
          <h1 className="pr-title">{page?.name || 'Shared folder'}</h1>
          {page && <sup>
            <span aria-hidden="true">{page.images.length}{page.nextOffset !== null && '+'}</span>
            <span className="shared-sr">{page.images.length} {page.images.length === 1 ? 'image' : 'images'} loaded{page.nextOffset !== null && ', more available'}</span>
          </sup>}
        </div>
        <p>View and download shared images</p>
      </div>

      {error && <div className="pr-panel shared-message shared-error">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v6m0 4h.01" />
        </svg>
        <span role="alert">{error}</span>
      </div>}
      {!busy && page && !page.images.length && page.nextOffset === null && <div className="pr-empty shared-empty">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 18V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
        <p>No completed images in this folder yet.</p>
      </div>}

      <div ref={grid} className="shared-grid" aria-busy={busy}>
        {page?.images.map((image, index) => <button
          className="shared-card" key={image.id} onClick={() => void open(image.id)}
          disabled={busy || (!!opening && opening !== image.id)} aria-disabled={opening === image.id || undefined}
          aria-haspopup="dialog" aria-label={`Open image ${index + 1}`} style={getGalleryCardStyle(ratios[image.id] ?? 16 / 9, 200)}
        >
          <img src={image.url} alt={`Shared image ${index + 1}`} referrerPolicy="no-referrer"
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
              if (naturalWidth && naturalHeight) setRatios(previous => ({ ...previous, [image.id]: naturalWidth / naturalHeight }));
            }} />
          <span className="shared-caption">{opening === image.id ? 'Opening…' : `Image ${index + 1}`}</span>
          {index === 0 && <span className="shared-inspect" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M6 18 18 6M7 6h11v11" /></svg>
          </span>}
        </button>)}
      </div>
      {opening && <span role="status" className="shared-sr">Opening…</span>}
      {busy && <p role="status" className="pr-panel shared-message shared-loading">Loading images…</p>}
      {page?.nextOffset != null && <button className="pr-secondary shared-action shared-more" disabled={busy} onClick={() => void load(page.nextOffset!)}>Load more</button>}
      <footer>Shared by its owner · Link access can be turned off at any time.</footer>
    </div>

    {selected && <dialog ref={dialog} className="shared-preview" aria-label="Image preview" onCancel={event => { event.preventDefault(); closePreview(); }}>
      <div className="shared-stage">
        {previewFailed
          ? <p role="alert">Unable to load this image.</p>
          : <img src={selected.url} alt="Shared image at full resolution" referrerPolicy="no-referrer" onError={() => setPreviewFailed(true)} />}
      </div>
      <div className="pr-panel shared-preview-actions">
        <div className="shared-preview-heading">
          <h2 className="pr-title">Image preview</h2>
          <button className="pr-secondary shared-action" onClick={closePreview} aria-label="Close image preview">Close</button>
        </div>
        <p>Open the original to save it. If access has expired, close this preview and open the image again.</p>
        <a className="pr-primary shared-action" href={selected.url} target="_blank" rel="noopener noreferrer">
          Open original / save
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M7 6h11v11" /></svg>
        </a>
      </div>
    </dialog>}
  </main>;
}
