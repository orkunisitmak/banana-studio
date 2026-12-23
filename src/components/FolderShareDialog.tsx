import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, Copy, ExternalLink, Link, Loader2, X } from 'lucide-react';
import type { Folder } from '../types';
import { manageFolderShare, type FolderShareStatus } from '../services/folderShareService';

/** A change goes on after its window closes. The next window waits for it, or it would read the state before it. */
const runningChanges = new Map<string, Promise<unknown>>();

export const FolderShareDialog: React.FC<{ folder: Folder; onClose: () => void }> = ({ folder, onClose }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<FolderShareStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'blocked'>('idle');
  const url = status?.active && status.token ? `${window.location.origin}/share.html#${status.token}` : '';
  useEffect(() => {
    dialog.current?.showModal();
    let cancelled = false;
    Promise.resolve(runningChanges.get(folder.id)).then(() => manageFolderShare(folder.id, 'status')).then(value => { if (!cancelled) setStatus(value); })
      .catch(error => { if (!cancelled) setError(error.message); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [folder.id]);
  const update = async (action: 'status' | 'create' | 'revoke') => {
    setBusy(true); setError(''); setCopyState('idle');
    const request = manageFolderShare(folder.id, action);
    if (action !== 'status') runningChanges.set(folder.id, request.catch(() => {}).finally(() => { runningChanges.delete(folder.id); }));
    try { setStatus(await request); }
    catch (error) { setError(error instanceof Error ? error.message : 'Sharing could not be updated.'); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopyState('copied'); }
    catch { setCopyState('blocked'); }
  };
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose}
    aria-labelledby="folder-share-title" aria-describedby="folder-share-scope folder-share-limits"
    className="pr-popover m-auto max-h-[calc(100dvh_-_2rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto overscroll-contain p-4 text-[color:var(--pr-text)] backdrop:bg-[#030916]/80 sm:p-6">
    <header className="flex items-start gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-royal-300/30 bg-gradient-to-br from-royal-400/30 to-royal-600/15 text-royal-200">
        <Link aria-hidden="true" className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="folder-share-title" className="pr-title text-xl">Share folder</h2>
        <p className="mt-0.5 text-sm text-royal-300 [overflow-wrap:anywhere]">{folder.name}</p>
      </div>
      <button aria-label="Close sharing" onClick={onClose} className="pr-icon grid h-11 w-11 shrink-0 place-items-center">
        <X aria-hidden="true" className="h-5 w-5" />
      </button>
    </header>

    <p id="folder-share-scope" className="mt-5 text-sm leading-relaxed">Anyone with the link can view and download this folder’s images without signing in. New images added here will also be shared.</p>
    <p id="folder-share-limits" className="mt-2 text-xs leading-relaxed text-[color:var(--pr-muted)]">Subfolders, videos, prompts and reference photos are excluded. Links expire after 30 days.</p>

    <div className="mt-5 space-y-3 rounded-2xl border border-royal-300/20 bg-gradient-to-br from-royal-500/10 to-black/20 p-3 sm:p-4">
      {status && <div role="status" aria-busy={busy} className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
            : <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status.active ? 'bg-emerald-300 ring-4 ring-emerald-400/10' : 'bg-gray-400'}`} />}
          {status.active ? 'Link sharing is on' : 'Link sharing is off'}
        </p>
        {status.active && status.expiresAt && <span className="pr-chip inline-flex items-center gap-1.5 px-2.5 py-1 text-xs">
          <Clock aria-hidden="true" className="h-3.5 w-3.5" />
          <time dateTime={status.expiresAt}>Expires {new Date(status.expiresAt).toLocaleDateString()}</time>
        </span>}
      </div>}
      {!status && busy && <p role="status" className="flex items-center gap-2 text-sm text-[color:var(--pr-muted)]">
        <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />Checking sharing&hellip;
      </p>}

      {(error || copyState === 'blocked') && <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300/25 bg-red-500/10 p-3 text-sm text-red-200">
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          {error && <p>{error}</p>}
          {copyState === 'blocked' && <p>Copy was blocked. Select the link below and copy it manually.</p>}
        </div>
      </div>}

      {url && <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <input aria-label="Folder share URL" readOnly value={url} onFocus={event => event.target.select()} autoComplete="off" spellCheck={false}
          className="pr-field col-span-2 min-h-11 w-full min-w-0 px-3 py-2 text-base sm:col-span-1 sm:text-sm" />
        <button onClick={copy} disabled={busy} aria-live="polite" className="pr-primary flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {copyState === 'copied' ? <><Check aria-hidden="true" className="h-4 w-4" />Copied</> : <><Copy aria-hidden="true" className="h-4 w-4" />Copy</>}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label="Open shared folder" title="Open shared folder" className="pr-icon grid h-11 w-11 place-items-center">
          <ExternalLink aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>}
      {status?.active && !url && <button disabled={busy} onClick={() => void update('status')} className="pr-primary min-h-11 w-full px-4 py-2 text-sm font-semibold disabled:opacity-50">Load share link</button>}
      {!status && !busy && <button onClick={() => void update('status')} className="pr-primary min-h-11 w-full px-4 py-2 text-sm font-semibold">Retry</button>}

      {status && <div className={status.active ? 'grid gap-2 border-t border-[var(--pr-line)] pt-3 sm:grid-cols-2' : 'grid'}>
        <button disabled={busy} onClick={() => void update('create')} className={`${status.active ? 'pr-secondary' : 'pr-primary'} min-h-11 px-3 py-2 text-sm font-semibold disabled:opacity-50`}>
          {status.active ? 'Create new link' : 'Create share link'}
        </button>
        {status.active && <button disabled={busy} onClick={() => void update('revoke')} aria-describedby="folder-share-revocation"
          className="min-h-11 rounded-full border border-red-300/30 px-3 py-2 text-sm font-medium text-red-200 hover:bg-red-500/10 disabled:opacity-50">Turn off sharing</button>}
      </div>}
    </div>
    {status?.active && <p id="folder-share-revocation" className="mt-4 text-xs leading-relaxed text-[color:var(--pr-muted)]">Turning sharing off blocks new access. Already issued image URLs may work for up to one minute. Downloaded copies cannot be recalled.</p>}
  </dialog>;
};
