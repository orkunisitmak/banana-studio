import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, FolderOpen, Globe2, ImagePlus, Loader2, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import type { ReferenceImage, SavedReferenceImage } from '../types';
import { saveReferenceImage } from '../services/storageService';
import { SavedVisibilityControl } from './SavedVisibilityControl';

const PAGE_SIZE = 4;

function ReferencePreview({ src, alt = '' }: { src: string; alt?: string }) {
  const [failed, setFailed] = useState<string>();
  return failed === src
    ? <span className="absolute inset-0 grid place-content-center text-center text-xs text-royal-200">Preview unavailable</span>
    : <img src={src} alt={alt} draggable={false} onError={() => setFailed(src)}
        className={`absolute inset-0 h-full w-full ${alt ? 'object-contain' : 'object-cover'}`} />;
}

export const SavedReferenceImages: React.FC<{
  images: SavedReferenceImage[];
  references: readonly ReferenceImage[];
  loadError: string | null;
  importing: boolean;
  onUpload: (files: File[]) => void;
  onAdd: (image: SavedReferenceImage) => void;
  onSaved: (image: SavedReferenceImage) => void;
  onRemove: (id: string) => Promise<void>;
  onDragStart: (event: React.DragEvent, image: SavedReferenceImage) => void;
  onDragEnd: (event: React.DragEvent) => void;
}> = ({ images, references, loadError, importing, onUpload, onAdd, onSaved, onRemove, onDragStart, onDragEnd }) => {
  const [editing, setEditing] = useState<SavedReferenceImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(images.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * PAGE_SIZE;
  const id = useId();
  const upload = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const returnTo = useRef<{ slot: number; edit: boolean } | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    setPage(previous => importing ? 0 : Math.min(previous, lastPage));
  }, [importing, lastPage]);

  // Restore the originating action, or the nearest surviving card after removal.
  useEffect(() => {
    if (busy || !returnTo.current || (editing && !error)) return;
    const { slot, edit } = returnTo.current;
    if (!editing) returnTo.current = null;
    if (document.activeElement !== document.body) return;
    const cards = grid.current?.children;
    const card = cards?.[Math.min(slot, cards.length - 1)];
    const action = edit ? card?.querySelector<HTMLButtonElement>('[data-edit]') : null;
    (alert.current ?? action ?? card?.querySelector('button') ?? upload.current)?.focus();
  }, [busy, editing, error]);
  const save = async () => {
    if (!editing || busy) return;
    setBusy(true); setError('');
    try {
      const saved = await saveReferenceImage(editing);
      if (mounted.current) { onSaved(saved); setEditing(null); }
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not save reference.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const remove = async (id: string) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await onRemove(id); }
    catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not remove reference.'); }
    finally { if (mounted.current) setBusy(false); }
  };
  const failure = error && <p ref={alert} role="alert" tabIndex={-1}
    className="flex gap-2 rounded-xl border border-red-300/25 bg-red-500/10 p-2.5 text-xs leading-5 text-red-200 [overflow-wrap:anywhere]">
    <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{error}
  </p>;

  return <div className="min-w-0 space-y-3 p-3 text-[var(--pr-text)]" role="group" aria-label="Saved reference images">
    {editing ? <>
      <div className="flex items-center gap-2">
        <button type="button" autoFocus aria-label="Back to saved images" disabled={busy}
          onClick={() => { setEditing(null); setError(''); }} className="pr-icon grid h-10 w-10 shrink-0 place-items-center">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <h3 className="pr-title text-base">Edit saved reference</h3>
      </div>
      <div className="relative h-28 overflow-hidden rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)]">
        <ReferencePreview src={editing.data} alt="Saved reference" />
      </div>
      <label className="pr-label block">Name
        <input aria-label="Saved reference name" value={editing.name || ''} maxLength={80} disabled={busy}
          onChange={event => setEditing({ ...editing, name: event.target.value })}
          className="pr-field mt-1.5 block min-h-11 w-full min-w-0 px-3 text-base focus-visible:ring-2 focus-visible:ring-royal-300 sm:text-sm" />
      </label>
      <SavedVisibilityControl isShared={editing.isShared === true} disabled={busy} onChange={isShared => setEditing({ ...editing, isShared })} />
      {failure}
      <button type="button" disabled={busy} aria-busy={busy} onClick={() => void save()}
        className="pr-primary flex min-h-11 w-full items-center justify-center gap-2 px-3 text-sm font-medium disabled:opacity-60">
        {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
        Save reference
      </button>
    </> : <>
      <label className={`relative flex min-h-14 items-center gap-2.5 rounded-2xl border border-dashed border-royal-300/50 bg-royal-500/10 p-2.5 focus-within:ring-2 focus-within:ring-royal-300 ${busy || importing ? 'cursor-wait' : 'cursor-pointer hover:bg-royal-500/20'}`}>
        <input ref={upload} className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp"
          aria-label="Upload images" aria-describedby={`${id}-upload`} disabled={busy} aria-disabled={importing}
          onClick={event => { if (importing) event.preventDefault(); }}
          onChange={event => {
            const files = Array.from<File>(event.target.files || []);
            event.target.value = '';
            if (files.length) { setError(''); onUpload(files); }
          }} />
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-royal-600 text-white">
          {importing ? <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" /> : <ImagePlus aria-hidden="true" className="h-4 w-4" />}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium">Upload images</span>
          <span id={`${id}-upload`} className="block text-xs leading-4 text-[var(--pr-muted)]">Drop image files here to save references</span>
        </span>
      </label>
      {failure}
      {lastPage > 0 && <div className="flex items-center justify-between gap-2 text-xs">
        <button type="button" aria-label="Previous saved images" aria-disabled={currentPage === 0} disabled={busy}
          onClick={() => currentPage > 0 && setPage(currentPage - 1)}
          className="pr-icon grid h-10 w-10 place-items-center aria-disabled:opacity-40">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <span aria-live="polite" aria-atomic="true" className="tabular-nums text-[var(--pr-muted)]">Page {currentPage + 1} of {lastPage + 1}</span>
        <button type="button" aria-label="Next saved images" aria-disabled={currentPage === lastPage} disabled={busy}
          onClick={() => currentPage < lastPage && setPage(currentPage + 1)}
          className="pr-icon grid h-10 w-10 place-items-center aria-disabled:opacity-40">
          <ArrowLeft aria-hidden="true" className="h-4 w-4 rotate-180" />
        </button>
      </div>}
      {images.length > 0 ? <div ref={grid} className="grid grid-cols-2 gap-2">
        {images.slice(start, start + PAGE_SIZE).map((image, slot) => {
          const name = image.name || start + slot + 1;
          const inDraft = references.some(reference => reference.data === image.data);
          const description = `${id}-scope-${slot}`;
          return <div key={image.id} className={`flex min-w-0 flex-col gap-1 rounded-2xl border bg-[var(--pr-field)] p-1 ${inDraft ? 'border-royal-300' : 'border-[var(--pr-line)]'}`}>
            <button type="button" disabled={busy} aria-disabled={inDraft} aria-label={`Add saved reference ${name}`}
              aria-describedby={description} title={inDraft ? `${name} · Already in draft` : `Add saved reference ${name}`}
              onClick={() => { if (!inDraft) onAdd(image); }} draggable={!busy}
              onDragStart={event => onDragStart(event, image)} onDragEnd={onDragEnd}
              className="relative min-h-28 w-full flex-1 overflow-hidden rounded-xl text-left text-white hover:ring-2 hover:ring-royal-300/70 focus-visible:ring-2 focus-visible:ring-royal-300">
              <ReferencePreview src={image.data} />
              <span className="pointer-events-none absolute inset-x-1.5 top-1.5 flex items-center justify-end gap-1">
                {image.isShared && <span title="All users" className="mr-auto inline-flex items-center gap-1 rounded-full bg-[#060d20]/90 px-1.5 py-1 text-[11px] font-medium leading-3 text-royal-100">
                  <Globe2 aria-hidden="true" className="h-3 w-3" />All users
                </span>}
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border border-white/25 ${inDraft ? 'bg-royal-600' : 'bg-[#060d20]/80'}`}>
                  {inDraft ? <Check aria-hidden="true" className="h-4 w-4" /> : <Plus aria-hidden="true" className="h-4 w-4" />}
                </span>
              </span>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/95 via-black/70 to-transparent px-2 pb-2 pt-4 text-xs font-medium">{name}</span>
            </button>
            <span id={description} className="sr-only">{image.isShared ? 'All users' : 'Only this account'}{inDraft && '. Already in draft.'}</span>
            {image.canEdit !== false && <div className="flex gap-1">
              <button type="button" data-edit disabled={busy} aria-label={`Edit saved reference ${name}`}
                onClick={() => { returnTo.current = { slot, edit: true }; setEditing(image); setError(''); }}
                className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full text-xs font-medium text-royal-200 hover:bg-royal-500/20">
                <Pencil aria-hidden="true" className="h-3.5 w-3.5" />Edit
              </button>
              <button type="button" disabled={busy} title={`Remove saved reference ${name}`} aria-label={`Remove saved reference ${name}`}
                onClick={() => { returnTo.current = { slot, edit: false }; void remove(image.id); }}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-red-300 hover:bg-red-500/15">
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>}
          </div>;
        })}
      </div> : !importing && <div className="pr-empty px-3 py-5 text-center">
        <FolderOpen aria-hidden="true" className="mx-auto mb-2 h-7 w-7 text-royal-300" />
        <p className="text-sm font-medium">{loadError ? 'Reopen Saved References to try again.' : 'No saved images yet'}</p>
        {!loadError && <p className="mt-1 text-xs text-[var(--pr-muted)]">PNG, JPG or WebP · Up to 20 MB each</p>}
      </div>}
      <p className="text-xs leading-4 text-[var(--pr-muted)]">You can also drag a draft reference onto the folder button to save it.</p>
    </>}
  </div>;
};
