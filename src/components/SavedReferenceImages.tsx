import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, FolderOpen, ImagePlus, Loader2, Plus, Trash2 } from 'lucide-react';
import type { ReferenceImage, SavedReferenceImage } from '../types';
import { saveReferenceImage } from '../services/storageService';
import { SavedReferenceTile } from './SavedReferenceTile';
import { SavedVisibilityControl } from './SavedVisibilityControl';

function ReferencePreview({ src, alt = '' }: { src: string; alt?: string }) {
  const [failed, setFailed] = useState<string>();
  return failed === src
    ? <span className="absolute inset-0 grid place-content-center text-center text-xs text-royal-200">Preview unavailable</span>
    : <img src={src} alt={alt} draggable={false} decoding="async" onError={() => setFailed(src)}
        className={alt ? 'absolute inset-0 h-full w-full object-contain' : undefined} />;
}

export const SavedReferenceImages: React.FC<{
  images: SavedReferenceImage[];
  references: readonly ReferenceImage[];
  /** Why the draft cannot take another image. */
  limit?: string;
  loadError: string | null;
  importing: boolean;
  onUpload: (files: File[]) => void;
  onAdd: (image: SavedReferenceImage) => void;
  onSaved: (image: SavedReferenceImage) => void;
  onRemove: (id: string) => Promise<void>;
  onDragStart: (event: React.DragEvent, image: SavedReferenceImage) => void;
  onDragEnd: (event: React.DragEvent) => void;
}> = ({ images, references, limit, loadError, importing, onUpload, onAdd, onSaved, onRemove, onDragStart, onDragEnd }) => {
  const [editing, setEditing] = useState<SavedReferenceImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const upload = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const returnTo = useRef<number | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Return to the edited card, or the nearest surviving one after removal.
  useEffect(() => {
    if (busy || returnTo.current === null || (editing && !error)) return;
    const slot = returnTo.current;
    if (!editing) returnTo.current = null;
    if (document.activeElement !== document.body) return;
    const cards = grid.current?.querySelectorAll('[data-saved]');
    const card = cards?.[Math.min(slot, cards.length - 1)];
    (alert.current ?? card?.querySelector<HTMLButtonElement>('[data-edit]') ?? card?.querySelector('button') ?? upload.current)?.focus();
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
  const remove = async () => {
    if (!editing || busy) return;
    setBusy(true); setError('');
    try {
      await onRemove(editing.id);
      if (mounted.current) setEditing(null);
    }
    catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not remove reference.'); }
    finally { if (mounted.current) setBusy(false); }
  };

  if (editing) return <div className="pr-library-view" role="group" aria-label="Saved reference images">
    <div className="flex items-center gap-3">
      <button type="button" autoFocus aria-label="Back to saved images" disabled={busy}
        onClick={() => { setEditing(null); setError(''); }} className="pr-icon grid h-11 w-11 shrink-0 place-items-center">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      </button>
      <h3 className="pr-title text-lg">Edit saved reference</h3>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
      <div className="relative h-[clamp(9rem,30dvh,18rem)] overflow-hidden rounded-[18px] border border-[var(--pr-line)] bg-[var(--pr-field)]">
        <ReferencePreview src={editing.data} alt="Saved reference" />
      </div>
      <div className="space-y-4">
        <label className="pr-label block">Name
          <input aria-label="Saved reference name" value={editing.name || ''} maxLength={80} disabled={busy}
            onChange={event => setEditing({ ...editing, name: event.target.value })}
            className="pr-field mt-1.5 block min-h-11 w-full min-w-0 px-3 text-base focus-visible:ring-2 focus-visible:ring-royal-300 sm:text-sm" />
        </label>
        <SavedVisibilityControl isShared={editing.isShared === true} disabled={busy} onChange={isShared => setEditing({ ...editing, isShared })} />
      </div>
    </div>
    <div className="pr-library-foot">
      {error && <p ref={alert} role="alert" tabIndex={-1} className="pr-library-alert flex gap-2">
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{error}
      </p>}
      <div className="pr-library-actions">
        <button type="button" disabled={busy} onClick={() => void remove()} className="pr-library-remove">
          <Trash2 aria-hidden="true" className="h-4 w-4" />Remove
        </button>
        <button type="button" disabled={busy} aria-busy={busy} onClick={() => void save()} className="pr-primary">
          {busy && <Loader2 aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}Save reference
        </button>
      </div>
    </div>
  </div>;

  return <div className="pr-library-view" role="group" aria-label="Saved reference images">
    <div ref={grid} className="pr-saved-grid">
      <label className="pr-saved-new" data-busy={importing || undefined}>
        <input ref={upload} className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp"
          aria-label="Upload images" aria-describedby={`${id}-upload`} aria-disabled={importing}
          onClick={event => { if (importing) event.preventDefault(); }}
          onChange={event => {
            const files = Array.from<File>(event.target.files || []);
            event.target.value = '';
            if (files.length) onUpload(files);
          }} />
        <span className="pr-saved-new-icon">
          {importing ? <Loader2 aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" /> : <ImagePlus aria-hidden="true" className="h-5 w-5" />}
        </span>
        {importing ? 'Saving…' : 'Upload images'}
        <small id={`${id}-upload`}><span className="pr-drop-hint">Drop files or browse</span><span className="pr-touch-hint">PNG, JPG or WebP</span></small>
      </label>
      {images.map((image, index) => {
        const name = image.name || String(index + 1);
        const inDraft = references.some(reference => reference.data === image.data);
        const blocked = inDraft || !!limit;
        const label = `Add saved reference ${name}`;
        return <SavedReferenceTile key={image.id} savedId={image.id} name={name} shared={image.isShared} active={inDraft}
          aria-label={label} aria-disabled={blocked} title={inDraft ? `${name} · Already in draft` : limit || label}
          mark={inDraft ? <Check aria-hidden="true" className="h-5 w-5" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
          onClick={() => { if (!blocked) onAdd(image); }}
          draggable onDragStart={event => onDragStart(event, image)} onDragEnd={onDragEnd}
          editLabel={`Edit saved reference ${name}`}
          onEdit={image.canEdit === false ? undefined : () => { returnTo.current = index; setEditing(image); setError(''); }}>
          <ReferencePreview src={image.data} />
        </SavedReferenceTile>;
      })}
    </div>
    {!images.length && !importing && <div className="pr-empty px-4 py-8 text-center">
      <FolderOpen aria-hidden="true" className="mx-auto mb-3 h-7 w-7 text-royal-300" />
      <p className="pr-title text-base text-[var(--pr-text)]">{loadError ? 'Reopen Saved References to try again.' : 'No saved images yet'}</p>
      {!loadError && <p className="mt-1 text-xs text-[var(--pr-muted)]">PNG, JPG or WebP · Up to 20 MB each</p>}
    </div>}
    <p className="pr-drop-hint text-xs text-[var(--pr-muted)]">You can also drag a draft reference onto the folder button to save it.</p>
    {limit && images.length > 0 && <div className="pr-library-foot"><p role="status" className="pr-library-note">{limit}</p></div>}
  </div>;
};
